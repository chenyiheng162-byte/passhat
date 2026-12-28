import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toFunctionSelector, type Hex } from 'viem';

import { factoryAbi, fundAbi, wrapperAbi } from '../web/src/lib/abi.ts';
import { canReturn, GRACE } from '../web/src/lib/phase.ts';
import { payouts } from '../web/src/lib/rules.ts';
import { setup, TERMS, USDC } from './helpers.ts';

// The local chain sometimes reports a custom error by its selector only.
const selectors = new Map([...fundAbi, ...factoryAbi, ...wrapperAbi].flatMap((x) => x.type !== 'error' ? []
  : [[x.name as string, toFunctionSelector(`${x.name}(${(x.inputs as readonly { type: string }[]).map((i) => i.type).join()})`)]]));
const fails = (p: Promise<unknown>, name: string) => assert.rejects(p, (e: Error) => {
  assert.match(e.message, new RegExp(`${name}|return data: ${selectors.get(name) ?? 'unknown error name'}`));
  return true;
});

describe('Passhat', () => {
  it('pays every ask in full when the hat covers them', async () => {
    const f = await setup();
    await f.ready();
    assert.deepEqual(await f.playRound([[200, 0], [100, 0], [0, 120], [0, 0], [50, 30]]), [0, 0, 120, 0, 30]);
    const balances = await Promise.all(f.members.map((m) => f.balance(m.account.address)));
    assert.deepEqual(balances, [800, 900, 1120, 1000, 980]);
    assert.equal(await f.balance(f.fund.address), 200); // the rest waits for the next round
  });

  it('meets small asks first when the hat is short, and carries the remainder over', async () => {
    const f = await setup();
    await f.ready();
    // 100 for asks of 20, 90 and 300: 20 in full, then 40 each.
    assert.deepEqual(await f.playRound([[100, 0], [0, 20], [0, 90], [0, 300], [0, 0]]), [0, 20, 40, 40, 0]);
    assert.deepEqual(await f.playRound([[1.5, 0], [0, 5], [0, 5], [0, 0], [0, 0]]), [0, 0, 0, 0, 0]);
    assert.deepEqual(await f.playRound([[0.5, 0], [0, 5], [0, 5], [0, 0], [0, 0]]), [0, 1, 1, 0, 0]);
    assert.equal(await f.balance(f.fund.address), 0);
  });

  it('agrees with the plain-number rule the web app uses', async () => {
    const f = await setup(6, { seasonCap: 1_000_000, roundsPerSeason: 100, quorum: 6 });
    await f.ready(5000);
    let n = 11;
    const rnd = (k: number) => (n = (n * 48271) % 2147483647) % k;
    let hat = 0;
    for (let round = 0; round < 6; round++) {
      const env = f.members.map((): [number, number] => [rnd(3) ? 0 : rnd(400), rnd(2) ? 0 : rnd(700)]);
      hat += env.reduce((s, [g]) => s + g, 0);
      const expected = payouts(env.map(([, a]) => a), hat, TERMS.maxAsk);
      assert.deepEqual(await f.playRound(env), expected);
      hat -= expected.reduce((s, p) => s + p, 0);
      assert.equal(await f.balance(f.fund.address), hat);
    }
  });

  it('cuts asks to the round limit and to what is left of the season, then starts again', async () => {
    const f = await setup(3);
    await f.ready(9000);
    assert.deepEqual(await f.playRound([[5000, 0], [0, 4_000_000_000], [0, 0]]), [0, 500, 0]);
    assert.deepEqual(await f.playRound([[0, 0], [0, 500], [0, 0]]), [0, 300, 0]);
    assert.deepEqual(await f.playRound([[0, 0], [0, 500], [0, 0]]), [0, 0, 0]);
    assert.deepEqual(await f.playRound([[0, 0], [0, 500], [0, 0]]), [0, 0, 0]);
    assert.equal(await f.fund.read.season(), 2n);
    assert.deepEqual(await f.playRound([[0, 0], [0, 500], [0, 0]]), [0, 500, 0]);
  });

  it('moves zero, and still counts the ask, when a member promises more than they hold', async () => {
    const f = await setup(3);
    await f.ready(100);
    assert.deepEqual(await f.playRound([[60, 0], [101, 25], [0, 0]]), [0, 25, 0]);
    assert.equal(await f.balance(f.members[1]!.account.address), 125);
    assert.equal(await f.balance(f.fund.address), 35);
  });

  // Gas depends a little on how many handed in before you, which is public. So each person hands in at the same place in
  // every play, with something else inside.
  async function plays(contents: [number, number][]) {
    const out = [];
    for (let shift = 0; shift < contents.length; shift++) {
      const f = await setup(4, { quorum: 4 });
      await f.ready();
      const receipts = [];
      for (const [i, m] of f.members.entries()) receipts.push(await f.handIn(m, ...contents[(i + shift) % 4]!));
      await f.deadline();
      const work = await f.settle();
      const rows = await f.fund.read.envelopesOf([1n]);
      assert.ok(rows.every((r) => BigInt(r.paid as Hex) !== 0n));
      assert.equal(new Set(rows.map((r) => r.paid)).size, 4); // two payouts of zero still have different handles
      const logs = [...receipts, ...work].map((r) => r.logs.map((l) => [l.address, l.topics[0], l.topics.length, l.data.length]));
      out.push({ logs, gas: receipts.map((r) => Number(r.gasUsed)) });
    }
    return out;
  }

  it('leaves the same logs for a giver, an asker, a bystander and someone who promised too much', async () => {
    const seen = await plays([[90, 0], [0, 80], [0, 0], [5000, 0]]);
    for (const p of seen) assert.deepEqual(p.logs, seen[0]!.logs);
  });

  it('costs the same to hand in whatever the numbers are', async () => {
    // Only numbers above zero here: the mock stores cleartexts, and storing a zero is cheaper. Real ciphertexts do not
    // have that problem; scripts/compare-testnet.mjs checks zeros against the live contracts.
    const seen = await plays([[90, 1], [1, 80], [30, 30], [700, 500]]);
    const spread = Math.max(...seen[0]!.gas.map((_, i) => {
      const column = seen.map((p) => p.gas[i]!);
      return Math.max(...column) - Math.min(...column);
    }));
    console.log(`      gas differs by at most ${spread}`);
    assert.ok(spread < 500, JSON.stringify(seen.map((p) => p.gas)));
  });

  it('lets a member decrypt their own envelope and nobody else’s', async () => {
    const f = await setup(3);
    await f.ready();
    await f.playRound([[70, 0], [0, 40], [0, 0]]);
    const [giver, asker] = await f.fund.read.envelopesOf([1n]);
    const acl = await f.viem.getContractAt('IAclProbe', '0x50157CFfD6bBFA2DECe204a89ec419c23ef5755D');
    const [g, a, b] = f.members.map((m) => m.account.address);
    const may = (h: unknown, who: string) => acl.read.isAllowed([h as Hex, who as Hex]);
    for (const h of [asker!.give, asker!.ask, asker!.paid]) {
      assert.equal(await may(h, a!), true);
      assert.equal(await may(h, g!), false);
      assert.equal(await may(h, b!), false);
      assert.equal(await may(h, f.outsider.account.address), false);
    }
    assert.equal(await may(giver!.give, g!), true);
    assert.equal(await may(giver!.give, a!), false);
  });

  it('fits Zama’s limits with 16 members and the highest limit', async () => {
    const f = await setup(16, { maxAsk: 1023, seasonCap: 1023, quorum: 16 });
    await f.ready();
    for (const [i, m] of f.members.entries()) await f.handIn(m, i < 4 ? 400 : 0, i < 4 ? 0 : 1023);
    await f.deadline();
    const receipts = await f.settle();
    assert.equal(receipts.length, 1 + 5 + 4);
    assert.deepEqual(await f.paid(1), [0, 0, 0, 0, ...Array(12).fill(133)]);
    console.log('      16 members: most gas in one step', Math.max(...receipts.map((r) => Number(r.gasUsed))));
  });

  it('refuses outsiders, second envelopes, late envelopes and wallets that never held the token', async () => {
    const f = await setup(4);
    await f.ready();
    await fails(f.handIn(f.outsider, 0, 10), 'NotMember');
    await f.handIn(f.members[0]!, 10, 0);
    await fails(f.handIn(f.members[0]!, 10, 0), 'AlreadyHanded');
    await fails(f.fund.write.advance(), 'NotYet');
    await f.handIn(f.members[1]!, 0, 0);
    await f.deadline(5);
    await fails(f.fund.write.advance(), 'NotYet'); // no quorum yet: stays open past the deadline
    await f.handIn(f.members[2]!, 0, 10);
    await fails(f.handIn(f.members[3]!, 0, 0), 'RoundOver');
    await f.settle();
    assert.deepEqual(await f.paid(1), [0, 0, 10]);

    const g = await setup(3);
    await g.allow(g.members[0]!);
    await fails(g.handIn(g.members[0]!, 0, 10), 'NeverHeldToken');
    await g.shield(g.members[0]!, 1);
    await g.handIn(g.members[0]!, 0, 10);
    await g.shield(g.members[1]!, 1);
    await fails(g.handIn(g.members[1]!, 0, 0), 'ERC7984UnauthorizedSpender');
  });

  it('rejects an envelope sealed for someone else', async () => {
    const f = await setup(3);
    await f.ready();
    const sealed = await f.seal(f.members[0]!, 1, 0);
    await assert.rejects(f.fund.write.handIn(sealed, { account: f.members[1]!.account }));
  });

  it('sends every envelope back when a quorum never comes', async () => {
    const f = await setup(4);
    await f.ready();
    await f.donate(f.members[3]!, 7);
    await f.handIn(f.members[0]!, 300, 0);
    await f.handIn(f.members[1]!, 0, 50);
    await f.deadline(6 * 86_400);
    await fails(f.fund.write.returnEnvelopes(), 'NotYet');
    await f.deadline(7 * 86_400);
    await f.fund.write.returnEnvelopes();
    await fails(f.fund.write.returnEnvelopes(), 'WrongPhase');
    await f.settle();
    assert.equal(await f.balance(f.members[0]!.account.address), 1000);
    assert.equal(await f.balance(f.members[1]!.account.address), 1000);
    assert.equal(await f.balance(f.fund.address), 7);
    assert.equal(await f.fund.read.settledRounds(), 0n);
    assert.deepEqual(await f.playRound([[0, 0], [0, 50], [0, 0]]), [0, 7, 0]);
  });

  it('publishes proven totals only once three more rounds are finished', async () => {
    const f = await setup(3);
    await f.ready();
    await f.playRound([[100, 0], [0, 30], [0, 0]]);
    await f.playRound([[0, 0], [0, 10], [0, 0]]);
    await fails(f.fund.write.askReport(), 'ReportTooSoon');
    await f.playRound([[5, 0], [0, 0], [0, 0]]);
    await f.handIn(f.members[0]!, 77, 0); // belongs to round 4: must not show
    await f.fund.write.askReport();
    await fails(f.fund.write.askReport(), 'ReportTooSoon');
    const handles = await f.fund.read.reportHandles();
    const out = await f.fhevm.client.decryptPublicValuesWithSignatures({ encryptedValues: handles as never });
    const values = (out.clearValues as unknown as { value: bigint }[]).map((v) => BigInt(v.value));
    const proof = out.checkSignaturesArgs.decryptionProof as Hex;
    assert.deepEqual(values, [USDC(105), USDC(40)]);
    await assert.rejects(f.fund.write.publishReport([values[0]!, values[1]! + 1n, proof]));
    await f.fund.write.publishReport([values[0]!, values[1]!, proof]);
    assert.equal(await f.fund.read.reportedPaid(), USDC(40));
    await fails(f.fund.write.publishReport([values[0]!, values[1]!, proof]), 'NoReport');
  });

  it('splits the hat equally when most members vote to close', async () => {
    const f = await setup(5);
    await f.ready();
    await fails(f.fund.write.voteToClose({ account: f.outsider.account }), 'NotMember');
    await f.fund.write.voteToClose({ account: f.members[0]!.account });
    await fails(f.fund.write.voteToClose({ account: f.members[0]!.account }), 'AlreadyVoted');
    await f.fund.write.voteToClose({ account: f.members[1]!.account });
    await f.playRound([[60, 0], [0, 10], [0, 0]]); // two of five: carries on
    assert.equal(await f.fund.read.round(), 2n);
    await f.fund.write.voteToClose({ account: f.members[4]!.account });
    await f.playRound([[0, 0], [0, 20], [0, 0]]);
    assert.equal(await f.fund.read.phase(), 4);
    assert.equal(await f.balance(f.members[3]!.account.address), 1006);
    assert.equal(await f.balance(f.members[1]!.account.address), 1036);
    assert.equal(await f.balance(f.fund.address), 0);
    await fails(f.fund.write.advance(), 'WrongPhase');
  });

  // Zama's confidential USDC can block an address and can be paused. One refused transfer must not lock everyone's money.
  it('skips a member the token has blocked, and pays everyone else', async () => {
    const f = await setup(4, {}, 'BlockingWrapper');
    await f.ready();
    const token = await f.viem.getContractAt('BlockingWrapper', f.cusdc.address);
    const [a, b, c, d] = f.members.map((m) => m.account.address) as [Hex, Hex, Hex, Hex];
    for (const [i, [g, k]] of ([[100, 0], [0, 30], [0, 40], [0, 0]] as const).entries()) await f.handIn(f.members[i]!, g, k);
    await token.write.setBlocked([b, true]);
    await f.deadline();
    await f.settle();
    assert.deepEqual(await f.paid(1), [0, 0, 40, 0]);
    assert.equal(BigInt((await f.fund.read.envelopesOf([1n]))[1]!.paid as Hex), 0n);
    assert.equal(BigInt((await f.fund.read.drawnBy([b]))[0] as Hex), 0n); // not counted against their season
    assert.equal(await f.balance(f.fund.address), 60);

    // Sending envelopes back: the blocked member's gift stays in the hat.
    await token.write.setBlocked([b, false]);
    await f.handIn(f.members[0]!, 10, 0);
    await f.handIn(f.members[1]!, 20, 0);
    await token.write.setBlocked([b, true]);
    await f.deadline(7 * 86_400);
    await f.fund.write.returnEnvelopes();
    await f.settle();
    assert.equal(await f.balance(a), 900);
    assert.equal(await f.balance(f.fund.address), 80);

    // Closing: the others still get their shares.
    for (const m of [0, 2, 3]) await f.fund.write.voteToClose({ account: f.members[m]!.account });
    await f.handIn(f.members[0]!, 0, 0);
    await f.handIn(f.members[2]!, 0, 0);
    await f.handIn(f.members[3]!, 0, 0);
    await f.deadline();
    await f.settle();
    assert.equal(await f.fund.read.phase(), 4);
    assert.deepEqual([await f.balance(a), await f.balance(b), await f.balance(c), await f.balance(d)], [920, 980, 1060, 1020]);
  });

  it('waits while the token is paused, then carries on', async () => {
    const f = await setup(3, {}, 'BlockingWrapper');
    await f.ready();
    const token = await f.viem.getContractAt('BlockingWrapper', f.cusdc.address);
    await f.handIn(f.members[0]!, 50, 0);
    await f.handIn(f.members[1]!, 0, 20);
    await f.handIn(f.members[2]!, 0, 0);
    await f.deadline();
    await token.write.setPaused([true]);
    await assert.rejects(f.settle());
    assert.equal(await f.fund.read.phase(), 2);
    await token.write.setPaused([false]);
    await f.settle();
    assert.deepEqual(await f.paid(1), [0, 20, 0]);
  });

  it('takes no envelope, gift or send-back while a round is being worked out', async () => {
    const f = await setup(3);
    await f.ready();
    for (const m of f.members) await f.handIn(m, 10, 0);
    await f.deadline(7 * 86_400);
    await fails(f.fund.write.returnEnvelopes(), 'QuorumReached'); // late, but the round can still be paid out
    await f.fund.write.advance();
    assert.equal(await f.fund.read.phase(), 1);
    await fails(f.handIn(f.members[0]!, 1, 0), 'WrongPhase');
    await fails(f.donate(f.members[0]!, 1), 'WrongPhase');
    await fails(f.fund.write.returnEnvelopes(), 'WrongPhase');
  });

  it('ends a round nobody handed in to, and can close the fund that way', async () => {
    const f = await setup(3);
    await f.ready();
    await f.donate(f.members[0]!, 9);
    await f.deadline(7 * 86_400);
    await f.fund.write.returnEnvelopes();
    assert.deepEqual([await f.fund.read.round(), await f.fund.read.phase()], [2n, 0]);
    assert.equal(await f.fund.read.settledRounds(), 0n);
    await fails(f.fund.write.publishReport([0n, 0n, '0x']), 'NoReport');

    for (const m of [0, 1]) await f.fund.write.voteToClose({ account: f.members[m]!.account });
    await f.deadline(7 * 86_400);
    await f.fund.write.returnEnvelopes();
    assert.equal(await f.fund.read.phase(), 3);
    await fails(f.fund.write.voteToClose({ account: f.members[2]!.account }), 'WrongPhase');
    await f.fund.write.advance();
    assert.equal(await f.fund.read.phase(), 4);
    assert.equal(await f.balance(f.members[1]!.account.address), 1003);
    await fails(f.fund.write.voteToClose({ account: f.members[2]!.account }), 'WrongPhase');
  });

  it('checks members and terms at creation', async () => {
    const f = await setup(3);
    const [a, b, c] = f.members.map((m) => m.account.address) as [Hex, Hex, Hex];
    const make = (m: Hex[], t = {}) => f.factory.write.create(['x', m, { ...TERMS, ...t }]);
    await fails(make([a, b]), 'BadTerms');
    await fails(make([a, b, b]), 'BadMember');
    await fails(make([a, b, c], { quorum: 2 }), 'BadTerms');
    await fails(make([a, b, c], { quorum: 4 }), 'BadTerms');
    await fails(make([a, b, c], { maxAsk: 1024, seasonCap: 2000 }), 'BadTerms');
    await fails(make([a, b, c], { seasonCap: 499 }), 'BadTerms');
    await fails(make([a, b, c], { roundLength: 59 }), 'BadTerms');
    await fails(make([a, b, c], { maxAsk: 0 }), 'BadTerms');
    await fails(make([a, b, c], { roundsPerSeason: 0 }), 'BadTerms');
    const many = Array.from({ length: 17 }, (_, i) => `0x${(i + 1).toString(16).padStart(40, '0')}` as Hex);
    await fails(make(many), 'BadTerms');
    await fails(make([a, b, '0x0000000000000000000000000000000000000000']), 'BadMember');
    assert.equal(await f.factory.read.isFund([f.fund.address]), true);
  });
});

describe('the send-back button', () => {
  it('is offered only while the round is open, short of its quorum and a week late', () => {
    const late = 1000 + GRACE;
    assert.equal(canReturn('Open', 2, 3, 1000, late), true);
    assert.equal(canReturn('Open', 2, 3, 1000, late - 1), false);
    assert.equal(canReturn('Open', 3, 3, 1000, late), false);
    // a fund that closed after a returned round still shows that round, late and short of envelopes
    for (const phase of ['Leveling', 'Paying', 'Sharing', 'Closed']) assert.equal(canReturn(phase, 0, 3, 1000, late), false, phase);
  });
});
