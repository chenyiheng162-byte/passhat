// Five scripted wallets play three rounds, then publish a report. Writes web/src/run.json, which the web app shows.
// Stop and run it again at any time: it reads the chain and goes on from where it was.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { formatUnits, parseEventLogs } from 'viem';

import { accounts, artifact, chain, deployments, erc20Abi, isLocal, link, makeFhe, publicClient, saveDeployment, send, testClient, wasSent } from './lib.mjs';

if (!deployments()[chain.id]?.factory) {
  console.error(`No Passhat deployment for chain ${chain.id} in web/src/deployments.json. Run \`npm run ${isLocal ? 'deploy:local' : 'deploy:testnet'}\` first.`);
  process.exit(1);
}

const wrapperAbi = artifact('mocks/ConfidentialWrapper', 'ConfidentialWrapper').abi;
const fundAbi = artifact('Passhat').abi;
const factoryAbi = artifact('PasshatFactory').abi;
const people = accounts();
const names = Object.keys(people);
const terms = { maxAsk: 300, seasonCap: 900, roundsPerSeason: 12, quorum: names.length, roundLength: isLocal ? 3600 : 300 };
// [give, ask] for each wallet, in the order above.
const PLAN = [
  [[90, 0], [0, 60], [60, 0], [0, 200], [30, 0]],
  [[0, 0], [20, 0], [100, 0], [0, 45], [0, 80]],
  [[40, 0], [0, 0], [0, 30], [0, 0], [25, 0]],
];
const units = (v) => formatUnits(BigInt(v), 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const d = deployments()[chain.id];
const progressFile = new URL(`../docs/evidence/progress-${chain.id}.json`, import.meta.url);
let run = existsSync(progressFile) ? JSON.parse(readFileSync(progressFile, 'utf8')) : undefined;
if ((isLocal && !process.env.RESUME) || !run || run.factory !== d.factory) {
  run = { factory: d.factory, chainId: chain.id, date: new Date().toISOString().slice(0, 10), rounds: [], opened: [], terms: { maxAsk: terms.maxAsk, seasonCap: terms.seasonCap, quorum: terms.quorum } };
}
const save = () => writeFileSync(progressFile, `${JSON.stringify(run, null, 2)}\n`);

/** Zama's testnet can take from seconds to hours. Say so, and keep the progress. */
async function decrypted(what, action, minutes = Number(process.env.WAIT_MINUTES ?? 20)) {
  const start = Date.now();
  for (;;) {
    try {
      const value = await action();
      return { value, waited: Math.round((Date.now() - start) / 1000) };
    } catch (e) {
      const waited = Math.round((Date.now() - start) / 1000);
      if (isLocal || waited > minutes * 60) {
        console.log(`${what}: not decrypted after ${waited} s (${e.message.split('\n')[0]}). Run this again later.`);
        publish();
        process.exit(2);
      }
      console.log(`${what}: waiting for Zama, ${waited} s`);
      await sleep(15_000);
    }
  }
}

const read = (functionName, args = []) => publicClient.readContract({ address: run.fund, abi: fundAbi, functionName, args });
if (!run.fund) {
  const r = await send(people.deployer, { address: d.factory, abi: factoryAbi, functionName: 'create', args: ['Friday crew', names.map((n) => people[n].address), terms] });
  run.fund = parseEventLogs({ abi: factoryAbi, logs: r.logs, eventName: 'FundCreated' })[0].args.fund;
  save();
  console.log('fund', run.fund, link(r.transactionHash));
}
const need = 300_000_000n;
for (const n of names) {
  const a = people[n];
  if (BigInt(await publicClient.readContract({ address: d.cusdc, abi: wrapperAbi, functionName: 'confidentialBalanceOf', args: [a.address] })) === 0n || !run[`funded_${n}`]) {
    await send(a, { address: d.usdc, abi: erc20Abi, functionName: 'mint', args: [a.address, need] });
    await send(a, { address: d.usdc, abi: erc20Abi, functionName: 'approve', args: [d.cusdc, need] });
    await send(a, { address: d.cusdc, abi: wrapperAbi, functionName: 'wrap', args: [a.address, need] });
    run[`funded_${n}`] = true;
    save();
  }
  if (!(await publicClient.readContract({ address: d.cusdc, abi: wrapperAbi, functionName: 'isOperator', args: [a.address, run.fund] }))) {
    await send(a, { address: d.cusdc, abi: wrapperAbi, functionName: 'setOperator', args: [run.fund, Math.floor(Date.now() / 1000) + 365 * 86_400] });
  }
}

// A transaction whose receipt never arrived last time: its hash was saved before the wait.
if (run.pending) {
  const { round, list, entry } = run.pending;
  const sent = await wasSent(entry.tx).catch((e) => {
    console.error(`Could not ask the node about ${entry.tx} (${e.shortMessage ?? e.name}). It stays in the progress file. Run this again later.`);
    process.exit(2);
  });
  if (sent) {
    const r = await publicClient.waitForTransactionReceipt({ hash: entry.tx, timeout: 180_000 });
    if (r.status === 'success') run.rounds[round - 1][list].push({ ...entry, gas: Number(r.gasUsed) });
  }
  delete run.pending;
  save();
}

while ((await read('settledRounds')) < BigInt(PLAN.length)) {
  const round = Number(await read('round'));
  run.rounds[round - 1] ??= { round, envelopes: [], work: [] };
  const record = run.rounds[round - 1];
  const track = async (list, entry, account, request) => {
    const r = await send(account, request, (tx) => { run.pending = { round, list, entry: { ...entry, tx } }; save(); });
    record[list].push({ ...entry, tx: r.transactionHash, gas: Number(r.gasUsed) });
    delete run.pending;
    save();
    return r;
  };
  if ((await read('phase')) === 0) {
    const already = (await read('envelopesOf', [BigInt(round)])).map((e) => e.member);
    for (const [i, n] of names.entries()) {
      const a = people[n];
      if (already.includes(a.address)) continue;
      const [give, ask] = PLAN[round - 1][i];
      const fhe = await makeFhe(a);
      const s = await fhe.sealEnvelope(run.fund, a.address, BigInt(give) * 1_000_000n, ask);
      fhe.dispose();
      const r = await track('envelopes', { who: n, member: a.address }, a, { address: run.fund, abi: fundAbi, functionName: 'handIn', args: [s.give, s.ask, s.proof] });
      console.log(`round ${round}: ${n} handed in, gas ${r.gasUsed}`, link(r.transactionHash));
    }
    const closesAt = await read('closesAt');
    if (isLocal) { await testClient.setNextBlockTimestamp({ timestamp: closesAt }); await testClient.mine({ blocks: 1 }); }
    while ((await publicClient.getBlock()).timestamp < closesAt) await sleep(5000);
  }
  // Anyone can call this. Here the first member does.
  while (Number(await read('round')) === round) {
    const what = ['closed', 'searched', 'paid'][await read('phase')];
    await track('work', { what }, people.deployer, { address: run.fund, abi: fundAbi, functionName: 'advance' });
  }
  console.log(`round ${round}: worked out in ${record.work.length} transactions`);
}

/** What the web app shows. Called before the decryptions too, so a slow testnet does not hide the transactions. */
function publish() {
  const { factory: _f, ...shown } = run;
  const clean = Object.fromEntries(Object.entries(shown).filter(([k]) => !k.startsWith('funded_') && k !== 'pending'));
  if (!run.report) clean.note = 'Every transaction below is on chain. Some values are still waiting for Zama’s testnet to decrypt them, so they are missing here.';
  writeFileSync(new URL('../web/src/run.json', import.meta.url), `${JSON.stringify(clean, null, 2)}\n`);
  saveDeployment({ demoFund: run.fund });
}

for (const { round, envelopes } of run.rounds) {
  const chainRows = await read('envelopesOf', [BigInt(round)]);
  for (const e of envelopes) {
    const row = chainRows.find((x) => x.member === e.member);
    Object.assign(e, { give: row.give, ask: row.ask, paid: row.paid });
  }
}
publish();
for (const { round, envelopes } of run.rounds) {
  for (const e of envelopes) {
    if (run.opened.some((o) => o.round === round && o.who === e.who)) continue;
    const fhe = await makeFhe(people[e.who]);
    const { value } = await decrypted(`${e.who}, round ${round}`, () => fhe.decryptMine([e.give, e.ask, e.paid].map((handle) => ({ handle, contract: run.fund }))));
    fhe.dispose();
    run.opened.push({ round, who: e.who, give: units(value[e.give]), ask: Number(value[e.ask]), paid: units(value[e.paid]) });
    save();
  }
}
if (!run.report) {
  if ((await read('reportAskedAt')) < 3n) await send(people.deployer, { address: run.fund, abi: fundAbi, functionName: 'askReport' });
  const fhe = await makeFhe(people.deployer);
  const handles = await read('reportHandles');
  const { value, waited } = await decrypted('report', () => fhe.decryptPublic([...handles]));
  fhe.dispose();
  const r = await send(people.deployer, { address: run.fund, abi: fundAbi, functionName: 'publishReport', args: [...value.values, value.proof] });
  run.report = { given: units(value.values[0]), paid: units(value.values[1]), tx: r.transactionHash, waited };
  save();
}
publish();
console.table(run.opened);
console.log('report', run.report);
process.exit(0);
