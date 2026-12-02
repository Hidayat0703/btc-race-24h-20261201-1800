export interface Hello {
  type: 'hello';
  protocol: string;
  symbols: { symbol: string; price_scale: number; qty_scale: number }[];
  capital: { quote_scale: number; quote_units: string };
  fees: { fee_bps: number; slippage_bps: number; min_notional_quote_units: string };
  warmup_bars?: number;
}

export interface Bar {
  symbol: string;
  t: number;
  c: string;
  c_depth: string[];
}

export interface Batch {
  type: 'batch';
  seq: number;
  t: number;
  bars: Bar[];
  fills: { side: string; status: string; symbol: string }[];
  account: {
    cash_quote_units: string;
    equity_quote_units: string;
    positions: { symbol: string; qty: string; cost_quote_units: string }[];
  };
}

export interface Parameters {
  lookback: number;
  dipBps: number;
  reboundBps: number;
  targetBps: number;
  trailBps: number;
  armBps: number;
  stopBps: number;
  maxHold: number;
  cooldown: number;
}

export const PARAMETERS: Readonly<Parameters> = Object.freeze({
  lookback: 120,
  dipBps: 60,
  reboundBps: 8,
  targetBps: 180,
  trailBps: 90,
  armBps: 60,
  stopBps: 110,
  maxHold: 360,
  cooldown: 12,
});

const BPS = 10_000n;
const min = (a: bigint, b: bigint) => a < b ? a : b;

/** One confirmed pullback, one position, one complete exit. */
export class ReboundTrail {
  private readonly symbol: string;
  private readonly priceDenominator: bigint;
  private readonly quoteFactor: bigint;
  private readonly fee: bigint;
  private readonly slip: bigint;
  private readonly minimum: bigint;
  private readonly warmup: number;
  private readonly p: Readonly<Parameters>;
  private readonly closes: bigint[] = [];
  private entrySeq = -1;
  private exitSeq = -1_000_000;
  private highWater = 0n;
  private accountPeak: bigint;
  private halted = false;
  private wasHolding = false;

  constructor(hello: Hello, p: Readonly<Parameters> = PARAMETERS) {
    this.p = p;
    if (hello.protocol !== 'agent-fun/bars-replay/v1') throw new Error('Unsupported protocol');
    const asset = hello.symbols.find(s => s.symbol === 'CBBTC');
    if (!asset) throw new Error('CBBTC is absent from the universe');
    this.symbol = asset.symbol;
    this.priceDenominator = 10n ** BigInt(asset.price_scale + asset.qty_scale);
    this.quoteFactor = 10n ** BigInt(hello.capital.quote_scale);
    this.fee = BigInt(hello.fees.fee_bps);
    this.slip = BigInt(hello.fees.slippage_bps);
    this.minimum = BigInt(hello.fees.min_notional_quote_units);
    this.warmup = hello.warmup_bars ?? 0;
    this.accountPeak = BigInt(hello.capital.quote_units);
  }

  private value(qty: bigint, price: bigint): bigint {
    return qty * price * this.quoteFactor / this.priceDenominator;
  }

  /** Estimate a full exit at the observed close, including every known cost. */
  private liquidation(qty: bigint, close: bigint, depths: readonly bigint[]): bigint {
    const worth = this.value(qty, close);
    const product = depths.reduce((a, d) => a * d, 1n);
    const reciprocal = depths.reduce((a, _d, i) =>
      a + depths.reduce((v, d, j) => i === j ? v : v * d, 1n), 0n);
    const denominator = this.quoteFactor * product;
    const impact = denominator + worth * 1_000_000n * reciprocal;
    const price = close * (BPS - this.slip) * denominator / (BPS * impact);
    return this.value(qty, price > 0n ? price : 1n) * (BPS - this.fee) / BPS;
  }

  reply(batch: Batch) {
    const orders: Record<string, string | number>[] = [];
    const bar = batch.bars.find(b => b.symbol === this.symbol);
    if (!bar) return { type: 'reply', seq: batch.seq, orders };
    const close = BigInt(bar.c);
    const depths = bar.c_depth.map(BigInt);
    this.closes.push(close);
    if (this.closes.length > this.p.lookback) this.closes.shift();

    const equity = BigInt(batch.account.equity_quote_units);
    if (equity > this.accountPeak) this.accountPeak = equity;
    if (equity * BPS < this.accountPeak * 9_200n) this.halted = true;
    const position = batch.account.positions.find(s => s.symbol === this.symbol && BigInt(s.qty) > 0n);
    if (position && !this.wasHolding) {
      this.entrySeq = batch.seq;
      this.highWater = close;
    }
    if (!position && this.wasHolding) this.exitSeq = batch.seq;
    this.wasHolding = Boolean(position);

    if (position) {
      if (close > this.highWater) this.highWater = close;
      const qty = BigInt(position.qty);
      const cost = BigInt(position.cost_quote_units);
      const proceeds = this.liquidation(qty, close, depths);
      const peakProceeds = this.liquidation(qty, this.highWater, depths);
      const takeProfit = proceeds * BPS >= cost * (BPS + BigInt(this.p.targetBps));
      const stop = proceeds * BPS <= cost * (BPS - BigInt(this.p.stopBps));
      const armed = peakProceeds * BPS >= cost * (BPS + BigInt(this.p.armBps));
      const trailing = armed && close * BPS <= this.highWater * (BPS - BigInt(this.p.trailBps));
      const expired = batch.seq - this.entrySeq >= this.p.maxHold;
      if (takeProfit || stop || trailing || expired || this.halted) {
        orders.push({ side: 'sell', client_id: `exit-${batch.seq}`, symbol: this.symbol,
          qty: qty.toString(), max_slippage_bps: 10_000 });
      }
    } else if (!this.halted && batch.seq >= this.warmup &&
      this.closes.length >= this.p.lookback && batch.seq - this.exitSeq >= this.p.cooldown) {
      const high = this.closes.reduce((a, v) => v > a ? v : a);
      const recentLow = this.closes.slice(-12).reduce((a, v) => v < a ? v : a);
      const dipped = close * BPS <= high * (BPS - BigInt(this.p.dipBps));
      const rebounded = close * BPS >= recentLow * (BPS + BigInt(this.p.reboundBps));
      if (dipped && rebounded) {
        const cash = BigInt(batch.account.cash_quote_units);
        let spend = min(cash, equity * 9_800n / BPS);
        // Limit each side's estimated impact to 20 bps at the last observed depth.
        const product = depths.reduce((a, d) => a * d, 1n);
        const reciprocal = depths.reduce((a, _d, i) =>
          a + depths.reduce((v, d, j) => i === j ? v : v * d, 1n), 0n);
        spend = min(spend, 20n * product * this.quoteFactor / (BPS * 1_000_000n * reciprocal));
        if (spend >= this.minimum) orders.push({ side: 'buy', client_id: `entry-${batch.seq}`,
          symbol: this.symbol, notional_quote_units: spend.toString(), max_slippage_bps: 80 });
      }
    }
    return { type: 'reply', seq: batch.seq, orders };
  }
}
