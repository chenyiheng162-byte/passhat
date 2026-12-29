// Copy assertions: the words on the page and in the README are part of the product here, because the
// privacy claim is only as honest as its boundaries. These checks keep the stated download size, the
// testnet-only boundary, the units and the operating costs from drifting apart again.
// Run with: node --test test/copy.mjs  (also part of `npm test`, which CI runs)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const readme = read('README.md');
const sealYours = read('web/src/components/SealYours.tsx');

test('first-seal download is stated as about 13 MB in total, not just the 4.6 MB of key material', () => {
  // The page says "about 13 MB the first time"; the README must say the same, and must not present
  // 4.6 MB (the key material alone) as the whole download.
  assert.match(sealYours, /about 13 MB the first time/);
  assert.match(readme, /downloads about 13 MB in total/);
  assert.match(readme, /4\.6 MB of key material/);
  assert.doesNotMatch(readme, /downloads 4\.6 MB/);
});

const home = read('web/src/components/Home.tsx');
const practice = read('web/src/components/Practice.tsx');
const run = read('web/src/components/Run.tsx');

test('the first screen states the boundary before anyone starts', () => {
  assert.match(home, /BNB testnet with test tokens only/);
  assert.match(home, /not been audited/);
  assert.match(home, /creating or joining a fund does/); // a wallet
  assert.match(home, /Member addresses and who handed in an envelope are public/);
  assert.match(home, /whether someone asked for help/);
  assert.match(home, /rests on Zama’s\s+key-management network/);
});

test('practice amounts carry their unit (whole test USDC, as in the contract)', () => {
  assert.match(readme, /ask for 200 test USDC and get 120 test USDC/);
  assert.match(practice, /whole test USDC/);
  assert.match(practice, /You received \$\{yours\} test USDC/);
  assert.doesNotMatch(practice, /You received \$\{yours\}\./);
});

test('the demo reveal is labelled as the author’s scripted wallets', () => {
  assert.match(run, /Who gave and who asked\? \(the author’s scripted wallets, opened for this demo\)/);
});

const how = read('web/src/components/How.tsx');

test('the How page explains advance(), gas and the fixed membership', () => {
  assert.match(how, /anyone — member or not — calls/);
  assert.match(how, /advance\(\)/);
  assert.match(how, /Whoever sends each/);
  assert.match(how, /pays its gas; the hat does not reimburse/);
  // README numbers: 10.8 million gas for round 1 (five members); 24 work-out-and-pay
  // transactions across the example fund's three rounds, not per round.
  assert.match(readme, /Round 1 on testnet took 10\.8 million gas for five members/);
  assert.match(how, /round 1 for five members took 10\.8 million gas/);
  assert.match(how, /three rounds, working out and paying took 24 transactions in total/);
  assert.match(how, /3 to 16 members, chosen when it is created/);
  assert.match(how, /loses their key/);
  assert.match(how, /asks and payouts are whole test USDC/);
  assert.match(how, /remainder stays in the hat/);
  // Closing shares are split in base units (FHE.div(_hat, members)), so they need not be whole.
  assert.match(how, /a share can have a fraction/);
  assert.doesNotMatch(how, /dust below one test USDC/);
});

const sealYoursState = read('web/src/components/SealYours.tsx');

test('changing the envelope after sealing marks the sealed result stale', () => {
  assert.match(sealYoursState, /sameEnvelope\(mine\.what, envelope\)/);
  assert.match(sealYoursState, /You changed your envelope above/);
  assert.match(sealYoursState, /Seal again to try the new one/);
  // The copy refusal must not reuse a stale envelope, and re-sealing clears its old error.
  assert.match(sealYoursState, /disabled=\{trial\.running \|\| !mine\?\.sealed \|\| !mine\.other \|\| stale\}/);
  assert.match(sealYoursState, /trial\.clear\(\)/);
  assert.match(sealYoursState, /Give \$\{e\.give\} test USDC, ask for \$\{e\.ask\} test USDC/);
});

test('seal labels keep USDC uppercase mid-sentence', () => {
  assert.match(sealYoursState, /saysLower/);
  assert.doesNotMatch(sealYoursState, /toLowerCase\(\)/);
});

test('the practice round caps an ask where the live example fund does', () => {
  // The sealed dry run is tried on the example fund, which silently cuts a larger ask to its maxAsk.
  const demo = JSON.parse(read('web/src/deployments.json'));
  const progress = JSON.parse(read('docs/evidence/progress-97.json'));
  assert.equal(JSON.stringify(demo).includes(progress.fund), true);
  assert.match(practice, new RegExp(`const MAX_ASK = ${progress.terms.maxAsk};`));
});

test('a finished unwrap says what came out, and says so when that was nothing', async () => {
  const { cashedOut } = await import('../web/src/lib/format.ts');
  assert.match(cashedOut(0n), /^Nothing was turned into USDC/);
  assert.equal(cashedOut(100_000_000n), '100.00 ordinary USDC was sent to your wallet.');
});

test('a decimal comma is refused, never read as a ten times larger amount', async () => {
  const { parseUsd } = await import('../web/src/lib/format.ts');
  for (const bad of ['1,5', '10,50', '1,00', '1 5', '12,3456', '1,000 000', '1.0000001', '.5', '', '0,500', '0 500', '00,001']) assert.equal(parseUsd(bad), undefined, bad);
  for (const [text, units] of [['0', 0n], [' 5 ', 5_000_000n], ['1,000', 1_000_000_000n], ['1 000.5', 1_000_500_000n], ['1,234,567.25', 1_234_567_250_000n], ['1000', 1_000_000_000n]]) {
    assert.equal(parseUsd(text), units, text);
  }
});

test('amounts fit the unsigned 64-bit field used for both giving and cashing out', async () => {
  const { parseUsd, usd } = await import('../web/src/lib/format.ts');
  assert.equal(usd((1n << 64n) - 1n), '18,446,744,073,709.551615');
  assert.equal(usd(1n), '0.000001');
  assert.equal(usd(1_000_500_000n), '1,000.50');
  assert.equal(parseUsd('18,446,744,073,709.551615'), (1n << 64n) - 1n);
  assert.equal(parseUsd('18446744073709.551616'), undefined);
  assert.equal(parseUsd('1'.repeat(1000)), undefined);
});

test('a transaction cancelled or swapped out in the wallet is not taken for done; a sped-up one is', async () => {
  const { createPublicClient, custom, toHex } = await import('viem');
  const { bscTestnet } = await import('viem/chains');
  const { mined } = await import('../web/src/lib/mined.ts');
  const { errorText } = await import('../web/src/lib/format.ts');
  const me = `0x${'11'.repeat(20)}`, fund = `0x${'22'.repeat(20)}`;
  const ours = `0x${'aa'.repeat(32)}`, theirs = `0x${'bb'.repeat(32)}`;
  const tx = (hash, to, input, gasPrice = 1) => ({ hash, from: me, to, input, value: '0x0', nonce: '0x7', gas: '0x5208', gasPrice: toHex(gasPrice), type: '0x0', blockNumber: null, blockHash: null, transactionIndex: null, v: '0x0', r: '0x0', s: '0x0' });
  // A scripted node: what we sent is gone and another transaction with its nonce was mined. No network.
  const wait = (other) => mined(createPublicClient({ chain: bscTestnet, pollingInterval: 10, transport: custom({ request: async ({ method, params }) => {
    if (method === 'eth_blockNumber') return '0x10';
    if (method === 'eth_getTransactionByHash') return tx(ours, fund, '0x1234');
    if (method === 'eth_getBlockByNumber') return { number: '0x10', transactions: [{ ...other, blockNumber: '0x10' }] };
    if (method === 'eth_getTransactionReceipt') return params[0] === ours ? null
      : { transactionHash: theirs, status: '0x1', blockNumber: '0x10', logs: [], from: me, to: other.to, type: '0x0', gasUsed: '0x1', cumulativeGasUsed: '0x1', effectiveGasPrice: '0x1', transactionIndex: '0x0' };
    throw new Error(method);
  } }) }), ours);
  for (const other of [tx(theirs, me, '0x', 2), tx(theirs, fund, '0x9999', 2)]) {
    await assert.rejects(wait(other), (error) => /cancelled or replaced in your wallet/.test(errorText(error)));
  }
  // The sped-up one is the one on chain: the page must link to it and read its logs, not the hash that was sent.
  assert.equal(await wait(tx(theirs, fund, '0x1234', 2)), theirs);
});

test('a refusal by the fund contract is said in words, not just "reverted"', async () => {
  const { createPublicClient, custom, encodeErrorResult } = await import('viem');
  const { fundAbi } = await import('../web/src/lib/abi.ts');
  const { errorText } = await import('../web/src/lib/format.ts');
  // A scripted node that refuses the gas estimate, as the chain does before the wallet is asked to sign. No network.
  const refuse = async (errorName, args) => {
    const data = encodeErrorResult({ abi: fundAbi, errorName, args });
    const client = createPublicClient({ transport: custom({ request: async () => { throw Object.assign(new Error('execution reverted'), { code: 3, data }); } }, { retryCount: 0 }) });
    const error = await client.estimateContractGas({ account: `0x${'11'.repeat(20)}`, address: `0x${'22'.repeat(20)}`, abi: fundAbi, functionName: 'advance' }).catch((e) => e);
    return errorText(error);
  };
  // Every refusal a member can run into has its own sentence. The rest of the errors are not reachable from a button.
  const unreachable = ['InvalidKMSSignatures', 'ReentrancyGuardReentrantCall', 'SenderNotAllowedToUseHandle', 'ZamaProtocolUnsupported'];
  for (const { name, inputs } of fundAbi.filter((x) => x.type === 'error' && !unreachable.includes(x.name))) {
    const args = inputs.map((i) => (i.type === 'address' ? `0x${'33'.repeat(20)}` : 0));
    assert.doesNotMatch(await refuse(name, args.length ? args : undefined), /reverted/, name);
  }
  assert.match(await refuse('RoundOver'), /This round is over/);
});

test('a script run before any test wallet exists says which command makes them', async () => {
  const { loadWallets } = await import('../scripts/wallets.mjs');
  assert.throws(() => loadWallets(new URL('no-such-wallets.json', import.meta.url)), /node scripts\/wallets\.mjs/);
});

test('working out a round reads again when the node drops one answer', async () => {
  const { again } = await import('../web/src/lib/again.ts');
  const flaky = (failures) => { let calls = 0; return async () => { if (++calls <= failures) throw new Error('no answer'); return calls; }; };
  assert.equal(await again(flaky(2), 4, 0), 3);
  await assert.rejects(again(flaky(4), 4, 0), /no answer/);
  assert.match(read('web/src/components/FundPage.tsx'), /state = await again\(refresh\)\) \{/);
});

test('a fund name with nowhere to break does not widen a phone page', () => {
  assert.match(read('web/src/styles.css'), /^h1 \{[^}]*overflow-wrap: anywhere;/m);
});
