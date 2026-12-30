import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { canReturn, GRACE, shortOfQuorum, takesEnvelopes } from '../web/src/lib/phase.ts';
import { ceiling, payouts, sameEnvelope, wholeAmount } from '../web/src/lib/rules.ts';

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

describe('practice envelope state', () => {
  it('clamps the amount box to whole tokens the seal button can promise', () => {
    assert.equal(wholeAmount(200, 500), 200);
    assert.equal(wholeAmount(9999, 500), 500);
    assert.equal(wholeAmount(-5, 500), 0);
    assert.equal(wholeAmount(200.9, 500), 200);
    assert.equal(wholeAmount(Number.NaN, 500), 0);
  });

  it('knows when a sealed envelope no longer matches the filled-in one', () => {
    assert.ok(sameEnvelope({ give: 0, ask: 200 }, { give: 0, ask: 200 }));
    assert.ok(!sameEnvelope({ give: 0, ask: 200 }, { give: 0, ask: 55 }));
    assert.ok(!sameEnvelope({ give: 0, ask: 200 }, { give: 40, ask: 0 }));
  });
});

describe('a round that missed its quorum', () => {
  const closesAt = 1_000_000;

  it('says when it can be ended, and does not promise to wait for ever', () => {
    const early = shortOfQuorum(2, 3, closesAt, closesAt + 86_400);
    assert.equal(early, 'Time is up, but 1 more needed. It stays open for them, and in 6d 0h anyone can send the envelopes back instead.');
    assert.ok(!canReturn('Open', 2, 3, closesAt, closesAt + 86_400));
  });

  it('takes envelopes after the deadline only while the quorum is missing', () => {
    assert.ok(takesEnvelopes('Open', 3, 3, closesAt, closesAt - 1));
    assert.ok(takesEnvelopes('Open', 2, 3, closesAt, closesAt));
    assert.ok(!takesEnvelopes('Open', 3, 3, closesAt, closesAt));
    assert.ok(!takesEnvelopes('Paying', 0, 3, closesAt, closesAt - 1));
  });

  it('offers to end it once the week is over, with or without envelopes', () => {
    const late = closesAt + GRACE;
    assert.ok(canReturn('Open', 0, 3, closesAt, late));
    assert.match(shortOfQuorum(0, 3, closesAt, late), /3 more needed\. Anyone can now end the round\./);
    assert.match(shortOfQuorum(1, 3, closesAt, late), /Anyone can now send the envelopes back\./);
    assert.ok(!canReturn('Paying', 1, 3, closesAt, late));
  });
});
