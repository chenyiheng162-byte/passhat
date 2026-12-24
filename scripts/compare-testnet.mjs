// Does the public trace give away what is in an envelope? Plays the same round four times on live BSC-testnet state, with
// the contents moved one place along each time, and compares gas and logs place by place. The local mock cannot answer
// this: it stores cleartexts, and storing a zero costs less gas.
import { writeFileSync } from 'node:fs';
import { dispose, play } from './simulation.mjs';

// A giver, an asker, an empty envelope, and someone who promises more than the 100 they hold.
const contents = [[50, 0], [0, 40], [0, 0], [500, 0]];
const plays = [];
for (let shift = 0; shift < contents.length; shift++) {
  const order = contents.map((_, i) => contents[(i + shift) % contents.length]);
  const result = await play(order);
  if (!result.ok) { console.log(result.calls.filter((c) => c.status !== 'success')); process.exit(1); }
  plays.push(result);
}
const from = plays[0].calls.findIndex((c) => c.call.startsWith('hand in'));
const rows = plays[0].calls.slice(from).map((_, k) => {
  const same = plays.map((p) => p.calls[from + k]);
  const gas = same.map((c) => c.gas);
  return {
    step: same[0].call.startsWith('hand in') ? `envelope ${k + 1}` : same[0].call, gas, spread: Math.max(...gas) - Math.min(...gas),
    sameLogs: same.every((c) => JSON.stringify(c.logs) === JSON.stringify(same[0].logs)), logs: same[0].logs.length,
  };
});
console.table(rows.map((r) => ({ ...r, gas: r.gas.join(' ') })));
writeFileSync(new URL('../docs/evidence/same-trace-testnet.json', import.meta.url), `${JSON.stringify({
  what: 'The same round four times with eth_simulateV1 on BSC testnet, contents rotated; nothing was sent', date: new Date().toISOString(),
  contents: contents.map(([give, ask]) => ({ give, ask })), block: plays[0].block, rows,
}, null, 2)}\n`);
// Proofs and handles are random bytes, and a zero byte of calldata costs 12 gas less.
const ok = rows.every((r) => r.sameLogs && r.logs > 0 && r.spread < 500);
console.log(ok ? 'nothing in gas or logs depends on the contents' : 'FAILED: the trace differs');
dispose();
process.exit(ok ? 0 : 1);
