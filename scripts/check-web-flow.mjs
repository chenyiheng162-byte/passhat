// Clicks a member's whole path in headless Chrome with a simulated injected wallet: create a fund, get tokens, hand in,
// work the round out, open the envelope, publish a report, cash out, vote. Local chain, Zama's mock encryption.
// Needs `npm run compile`; starts and stops its own chain and web server, and puts deployments.json back.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { mnemonicToAccount } from 'viem/accounts';

process.env.CHAIN = 'local';
const { artifact, deploy, deployments, erc20Abi, makeFhe, publicClient, send } = await import('./lib.mjs');
const { open, rpc, sleep } = await import('./browser.mjs');

const RPC = 'http://127.0.0.1:8546';
const APP = 'http://127.0.0.1:5201/';
const root = new URL('..', import.meta.url);
const deploymentsFile = new URL('web/src/deployments.json', root);
const before = readFileSync(deploymentsFile, 'utf8');
const children = [];
const start = (cwd, args, env = {}) => children.push(spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: 'ignore' }));
const cleanup = () => { children.forEach((c) => c.kill()); writeFileSync(deploymentsFile, before); };
for (const signal of ['SIGINT', 'SIGTERM', 'SIGALRM']) process.on(signal, () => { cleanup(); process.exit(1); });
const up = async (probe, what) => {
  for (let i = 0; i < 240; i++) { if (await probe().then(() => true, () => false)) return; await sleep(500); }
  throw new Error(`${what} did not start`);
};
const wrapperAbi = artifact('mocks/ConfidentialWrapper', 'ConfidentialWrapper').abi;
const fundAbi = artifact('Passhat').abi;
const account = (i) => mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex: i });
const [me, second, third] = [account(10), account(11), account(12)];

let page;
let code = 1;
try {
  for (const url of [RPC, APP]) if (await fetch(url).then(() => true, () => false)) throw new Error(`${url} is already in use`);
  start(root, ['node_modules/hardhat/dist/src/cli.js', 'node', '--network', 'hardhatMainnet', '--port', '8546']);
  await up(() => rpc(RPC, 'eth_chainId'), 'the local chain');
  execFileSync(process.execPath, ['scripts/deploy.mjs'], { cwd: root, env: process.env, stdio: 'ignore', timeout: 180_000 });
  start(new URL('web/', root), ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5201', '--strictPort'], { VITE_CHAIN: 'local' });
  await up(() => fetch(APP), 'the web server');
  const d = deployments()[31337];

  page = await open({ app: APP, rpcUrl: RPC, address: me.address });
  await page.go('#/new');
  await page.connect();
  const fill = (selector, text) => page.type(selector, text);
  await fill('#name', 'Friday crew');
  await fill('#people', [me, second, third].map((a) => a.address).join(' '));
  await page.click('Create the fund');
  await page.waitFor(`location.hash.startsWith('#/fund/0x')`, 'the fund page');
  const fund = await page.js(`location.hash.split('/')[2]`);
  console.log('ok  create a fund');

  // The same contract deployed by hand stands in for a look-alike sent round as a link.
  const stray = await deploy(second, artifact('Passhat'), [d.cusdc, 'Friday crew', [me, second, third].map((a) => a.address), { maxAsk: 300, seasonCap: 900, roundsPerSeason: 12, quorum: 3, roundLength: 600 }]);
  await page.go(`#/fund/${stray.contractAddress}`);
  await page.seen('not a fund made by Passhat');
  await page.go(`#/fund/${fund}`);
  console.log('ok  refuse a contract the factory did not make');

  const other = async (a, give, ask) => {
    if (!(await publicClient.readContract({ address: d.cusdc, abi: wrapperAbi, functionName: 'isOperator', args: [a.address, fund] }))) {
      await send(a, { address: d.usdc, abi: erc20Abi, functionName: 'mint', args: [a.address, 500_000_000n] });
      await send(a, { address: d.usdc, abi: erc20Abi, functionName: 'approve', args: [d.cusdc, 500_000_000n] });
      await send(a, { address: d.cusdc, abi: wrapperAbi, functionName: 'wrap', args: [a.address, 500_000_000n] });
      await send(a, { address: d.cusdc, abi: wrapperAbi, functionName: 'setOperator', args: [fund, 2 ** 40] });
    }
    const s = await (await makeFhe(a)).sealEnvelope(fund, a.address, BigInt(give) * 1_000_000n, ask);
    await send(a, { address: fund, abi: fundAbi, functionName: 'handIn', args: [s.give, s.ask, s.proof] });
  };
  const later = async () => { await rpc(RPC, 'evm_increaseTime', [2_592_100]); await rpc(RPC, 'evm_mine'); };
  const settled = (n) => page.waitFor(`document.querySelector('.fund h2').innerText === 'Round ${n + 1}'`, `round ${n} to finish`);

  await page.click('Get 500 test USDC');
  await page.waitFor(`!!document.querySelector('#ask')`, 'the envelope form');
  await fill('#give', '0');
  await fill('#ask', '301');
  await page.seen('The most anyone can ask for is 300.');
  await fill('#ask', '120');
  await page.click('Seal and hand in');
  await page.seen('Handed in for round 1.');
  await other(second, 70, 0);
  await other(third, 10, 15);
  await later();
  await page.seen('Time is up. The round can be worked out now.');
  await page.click('Work out the round');
  await settled(1);
  await page.click('Open mine');
  // 80 in the hat, asks of 120 and 15: 15 in full, 65 for the bigger ask.
  await page.waitFor(`document.querySelector('#mine tbody')?.innerText.replace(/\\s+/g, ' ').includes('0.00 120 65.00')`, 'the opened envelope');
  console.log('ok  hand in, work out, open');

  for (const round of [2, 3]) {
    await page.waitFor(`!!document.querySelector('#ask')`, 'the form');
    await fill('#give', '5');
    await fill('#ask', '0');
    await page.click('Seal and hand in');
    await page.seen(`Handed in for round ${round}.`);
    await other(second, 0, 0);
    await other(third, 0, 3);
    await later();
    await page.click('Work out the round');
    await settled(round);
  }
  await page.click('Ask for a report');
  await page.seen('waiting for Zama’s network');
  await page.click('Check and publish');
  await page.seen('finished rounds, 90.00 was given and 86.00 was paid out');
  console.log('ok  publish a report');

  await page.click('Show my balance');
  await page.seen('555.00');
  await page.js(`[...document.querySelectorAll('details')].forEach((x) => (x.open = true))`);
  await fill('#cash', '18446744073709.551616');
  await page.seen('18,446,744,073,709.551615');
  assert.equal(await page.has('Turn into USDC'), false);
  await fill('#cash', '100');
  await page.click('Turn into USDC');
  await page.waitFor(`document.querySelectorAll('.task li.done').length >= 2 && ![...document.querySelectorAll('.task li')].some((l) => l.className !== 'done')`, 'cashing out');
  assert.equal(await publicClient.readContract({ address: d.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [me.address] }), 100_000_000n);
  await page.seen('100.00 ordinary USDC was sent to your wallet');
  console.log('ok  cash out');

  // More than the balance: the token moves 0 without reverting, so the page has to say so.
  await fill('#cash', '100000');
  assert.equal(await page.js(`document.body.innerText.includes('100.00 ordinary USDC was sent')`), false);
  await page.click('Turn into USDC');
  await page.seen('Nothing was turned into USDC');
  assert.equal(await publicClient.readContract({ address: d.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [me.address] }), 100_000_000n);
  console.log('ok  cash out more than held');

  await page.click('Vote to close');
  await page.seen('You voted to close');
  assert.deepEqual(page.errors, []);
  if (process.env.SHOTS) await page.shot(`${process.env.SHOTS}/fund.png`);
  code = 0;
} catch (e) {
  console.log('FAIL', e.message);
} finally {
  await page?.close();
  cleanup();
}
process.exit(code);
