// One simulated round with MEMBERS envelopes (default 3) on live BSC-testnet state. See simulation.mjs.
import { writeFileSync } from 'node:fs';
import { dispose, play } from './simulation.mjs';

const count = Number(process.env.MEMBERS ?? 3);
// The first gives 50, the second asks for 40, the third asks for 90, the rest hand in empty envelopes.
const contents = Array.from({ length: count }, (_, i) => [[50, 0], [0, 40], [0, 90]][i] ?? [0, 0]);
// BLOCKED=1: the token's owner blocks the second member before the payout. The round has to finish without them.
const blocked = process.env.BLOCKED ? 1 : undefined;
const { block, ok: ran, calls, skipped } = await play(contents, blocked);
const ok = ran && skipped === (blocked === undefined ? 0 : 1);
for (const c of calls) console.log(c.call.padEnd(28), c.status, String(c.gas).padStart(9), c.error ?? '');
writeFileSync(new URL(`../docs/evidence/simulated-${count}-members${blocked === undefined ? '' : '-one-blocked'}.json`, import.meta.url), `${JSON.stringify({
  what: 'eth_simulateV1 against BSC testnet; nothing was sent', date: new Date().toISOString(), block, paymentsSkipped: skipped,
  calls: calls.map(({ call, status, gas }) => ({ call, status, gas })),
}, null, 2)}\n`);
console.log(ok ? 'every step succeeded' : 'FAILED');
dispose();
process.exit(ok ? 0 : 1);
