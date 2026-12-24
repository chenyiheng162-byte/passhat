import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ceiling, payouts } from '../web/src/lib/rules.ts';

/** Slow and obvious: hand out one token at a time to whoever has the least and still wants more. */
function oneByOne(asks: number[], hat: number): number[] {
  const got = asks.map(() => 0);
  for (;;) {
    const hungry = asks.flatMap((a, i) => (got[i]! < a ? [i] : []));
    if (!hungry.length) return got;
    const least = Math.min(...hungry.map((i) => got[i]!));
    const turn = hungry.filter((i) => got[i] === least);
    if (turn.length > hat) return got; // a last partial lap stays in the hat
    for (const i of turn) { got[i]!++; hat--; }
  }
}
const seeded = (n: number) => () => ((n = (n * 48271) % 2147483647) / 2147483647);

describe('payout rule', () => {
  it('matches handing out one token at a time, on 3,000 random rounds', () => {
    const rnd = seeded(7);
    for (let t = 0; t < 3000; t++) {
      const max = 1 + Math.floor(rnd() * 60);
      const asks = Array.from({ length: 3 + Math.floor(rnd() * 6) }, () => (rnd() < 0.4 ? 0 : Math.floor(rnd() * (max + 1))));
      const hat = Math.floor(rnd() * 150);
      assert.deepEqual(payouts(asks, hat, max), oneByOne(asks, hat), JSON.stringify({ asks, hat, max }));
    }
  });

  it('never rewards asking for a different amount than you need', () => {
    // Exhaustive for three members, asks 0..6 and hats 0..14.
    const distance = (need: number, got: number) => Math.abs(need - got);
    for (let hat = 0; hat <= 14; hat++) {
      for (let need = 0; need <= 6; need++) {
        for (let b = 0; b <= 6; b++) {
          for (let c = 0; c <= 6; c++) {
            const honest = distance(need, payouts([need, b, c], hat, 6)[0]!);
            for (let said = 0; said <= 6; said++) {
              assert.ok(honest <= distance(need, payouts([said, b, c], hat, 6)[0]!));
            }
          }
        }
      }
    }
  });

  it('pays everyone in full when the hat is big enough', () => {
    assert.equal(ceiling([0, 0, 0], 0, 500), 511);
    assert.deepEqual(payouts([120, 0, 45], 165, 500), [120, 0, 45]);
    assert.deepEqual(payouts([120, 0, 45], 0, 500), [0, 0, 0]);
  });
});
