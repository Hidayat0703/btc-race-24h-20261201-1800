import { createInterface } from 'node:readline';
import { ReboundTrail } from './strategy.ts';
import type { Hello, Batch } from './strategy.ts';

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
let bot: ReboundTrail | undefined;
let expectedSeq = 0;
let finished = false;

try {
  for await (const line of lines) {
    if (Buffer.byteLength(line) > 1_048_576) throw new Error('Input exceeds the protocol limit');
    if (!line.trim()) continue;
    const message = JSON.parse(line);
    if (message.type === 'hello') {
      if (bot) throw new Error('Duplicate hello');
      bot = new ReboundTrail(message as Hello);
    } else if (message.type === 'batch') {
      if (!bot || message.seq !== expectedSeq++) throw new Error('Out-of-order batch');
      const reply = JSON.stringify(bot.reply(message as Batch));
      if (Buffer.byteLength(reply) > 65_536) throw new Error('Reply exceeds the protocol limit');
      if (!process.stdout.write(reply + '\n')) {
        await new Promise<void>(resolve => process.stdout.once('drain', resolve));
      }
    } else if (message.type === 'done') {
      if (!bot || message.seq !== expectedSeq) throw new Error('Out-of-order done');
      finished = true;
      break;
    } else throw new Error('Unknown harness message');
  }
  if (!finished) throw new Error('Input ended before done');
} finally {
  lines.close();
  process.stdin.destroy();
}
