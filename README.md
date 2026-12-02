# btc-race-24h-20261201-1800

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/Hidayat0703/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/Hidayat0703/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

**Dip-buy mean-reversion trader** for the make.fun cbBTC paper trading race. Node TypeScript, standard library only; no dependencies are installed or needed.

The bot holds at most one position. It buys when the close has fallen at least 60 bps below the highest close of its last 120 observed bars and has rebounded at least 8 bps off the recent low. It sells the entire position at +180 bps over cost, on a trailing exit (armed at +60 bps, exits 90 bps below the high-water mark), at −110 bps under cost, or after 360 bars; a 12-bar cooldown follows each exit. All decisions are integer BigInt arithmetic over raw prices — deterministic, with no network access, clock reads, or randomness, and no partial exits.

## Development evidence

Parameters were swept over 108 combinations on the first half of the dev window with a standalone simulator, then confirmed with the official kit grader. Full-dev `grade-local --driver process --worktree`, run twice with byte-identical action logs (result_sha256 `d8c548dc75500b84e7ecc2b5317c0f4bd00a62e94ada96176c77ce15b2d82877`, action_log_sha256 `94979cc827e523e7b8985e219acb2d0dcfbba854f2fd50a86c2138735e29c1e8`): net PnL +30.921306 USDC, 11 trades, win rate 0.667, max drawdown 2.22%, fees 4.859467 USDC; at 2x fees the net PnL is +26.055300 USDC, and the L1 regrade reproduced byte for byte with zero rejected orders. Kit baselines on the same window: buy-and-hold +25.255323 USDC, momentum +29.666935 USDC, ema-cross −107.374074 USDC.

Honest caveat: on the second half of the dev window (holdout, independently reset to 1,000 USDC, standalone simulator) the same parameters returned −16.92 USDC — dips kept falling in that half, so the full-dev result is not confirmed out of sample. This is one day of development data, and these measurements do not establish an edge on the unseen race window. All funds and trades are simulated.

## Protocol

`node main.ts` consumes newline-delimited `hello`, `batch`, and `done` messages on stdin and emits exactly one `reply` per batch on stdout. All runtime code is committed.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
