// Plays a whole round against live BSC-testnet state with eth_simulateV1: deploy, fund the members, hand in, close, search
// for the ceiling, pay. Sends nothing and needs no key or tBNB. The envelopes are encrypted and attested by Zama's real
// testnet relayer, so this checks the proofs, the token, the access list and the compute limits of the live protocol.
// It cannot decrypt: simulated ciphertexts never reach Zama's coprocessor.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createWalletClient, encodeDeployData, encodeEventTopics, encodeFunctionData, getAddress, getContractAddress, http, keccak256, parseAbi, parseEther, toHex } from 'viem';

import { artifact, chain, CUSDC, publicClient, RPC, USDC } from './lib.mjs';
import { createZamaFhe } from '../web/src/lib/fhe-zama.ts';
import { MemoryStorage } from '../web/node_modules/@zama-fhe/sdk/dist/esm/index.js';
import { node } from '../web/node_modules/@zama-fhe/sdk/dist/esm/node/index.js';

const factoryArt = artifact('PasshatFactory');
const fundAbi = artifact('Passhat').abi;
const [skippedTopic] = encodeEventTopics({ abi: fundAbi, eventName: 'PaymentSkipped' });
/** Addresses nobody holds a key for. */
export const people = (count) =>
  Array.from({ length: count }, (_, i) => getAddress(`0x${keccak256(toHex(`passhat simulation ${i}`)).slice(26)}`));
const [first] = people(1);
const factory = getContractAddress({ from: first, nonce: BigInt(await publicClient.getTransactionCount({ address: first })) });
const fund = getContractAddress({ from: factory, nonce: 1n });

const fhe = createZamaFhe({
  rpc: RPC, publicClient, wallet: createWalletClient({ chain, transport: http(RPC) }), storage: new MemoryStorage(), relayer: node(),
});
export const dispose = () => fhe.dispose();

// Attested envelopes can be used again in a simulation, so an interrupted run does not start over.
const cacheDir = new URL('../cache/sealed/', import.meta.url);
mkdirSync(cacheDir, { recursive: true });
export async function seal(who, give, ask) {
  const file = new URL(`${fund}-${who}-${give}-${ask}.json`, cacheDir);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const t0 = Date.now();
  const s = await fhe.sealEnvelope(fund, who, BigInt(give) * 1_000_000n, ask);
  writeFileSync(file, JSON.stringify(s));
  console.log(`give ${give}, ask ${ask}: encrypted and attested in ${Date.now() - t0} ms, proof ${(s.proof.length - 2) / 2} bytes`);
  return s;
}

const erc20 = parseAbi(['function mint(address,uint256)', 'function approve(address,uint256)']);
const c7984 = parseAbi(['function wrap(address,uint256)', 'function setOperator(address,uint48)', 'function owner() view returns (address)', 'function blockUser(address)']);

/**
 * One round. `contents` is [give, ask] per member, in order. Everyone starts with 100 confidential USDC.
 * With `blocked`, the token's real owner blocks that member after the envelopes are in.
 */
export async function play(contents, blocked) {
  const members = people(contents.length);
  const labels = ['deploy factory'];
  const call = (label, account, to, abi, functionName, args = []) => {
    labels.push(label);
    return { account, to, data: encodeFunctionData({ abi, functionName, args }) };
  };
  const start = [
    { account: first, data: encodeDeployData({ abi: factoryArt.abi, bytecode: factoryArt.bytecode, args: [CUSDC] }) },
    call('create fund', first, factory, factoryArt.abi, 'create', ['Simulated', members, { maxAsk: 1023, seasonCap: 1023, roundsPerSeason: 12, quorum: members.length, roundLength: 60 }]),
  ];
  const setup = members.map((who) => [
    call('mint', who, USDC, erc20, 'mint', [who, 100_000_000n]),
    call('approve', who, USDC, erc20, 'approve', [CUSDC, 100_000_000n]),
    call('wrap', who, CUSDC, c7984, 'wrap', [who, 100_000_000n]),
    call('set operator', who, CUSDC, c7984, 'setOperator', [fund, 2 ** 40]),
  ]);
  const hand = [];
  for (const [i, [give, ask]] of contents.entries()) {
    const s = await seal(members[i], give, ask);
    hand.push(call(`hand in (give ${give}, ask ${ask})`, members[i], fund, fundAbi, 'handIn', [s.give, s.ask, s.proof]));
  }
  const owner = await publicClient.readContract({ address: CUSDC, abi: c7984, functionName: 'owner' });
  if (blocked !== undefined) hand.push(call('token owner blocks a member', owner, CUSDC, c7984, 'blockUser', [members[blocked]]));
  const steps = 1 + 5 + Math.ceil(members.length / 4);
  const work = Array.from({ length: steps }, (_, i) => call(i === 0 ? 'close round' : i <= 5 ? 'search ceiling' : 'pay', first, fund, fundAbi, 'advance'));

  const { timestamp } = await publicClient.getBlock();
  const block = (calls, after) => ({ calls, blockOverrides: { time: timestamp + BigInt(after) } });
  const blocks = await publicClient.simulateBlocks({
    blocks: [
      { ...block(start, 10), stateOverrides: [...members, owner].map((address) => ({ address, balance: parseEther('10') })) },
      ...setup.map((calls, i) => block(calls, 11 + i)),
      ...hand.map((c, i) => block([c], 30 + i)),
      ...work.map((c, i) => block([c], 100 + i)),
    ],
  });
  const calls = blocks.flatMap((b) => b.calls).map((r, i) => ({
    call: labels[i], status: r.status, gas: Number(r.gasUsed), error: r.error && (r.error.shortMessage ?? r.error.message),
    // What the logs look like from outside, leaving out the values themselves.
    logs: (r.logs ?? []).map((l) => `${l.address} ${l.topics[0]} ${l.topics.length} ${l.data.length}`),
  }));
  const skipped = blocks.flatMap((b) => b.calls).flatMap((r) => r.logs ?? []).filter((l) => l.topics[0] === skippedTopic).length;
  return { skipped, block: Number(blocks[0].number), ok: calls.length === labels.length && calls.every((c) => c.status === 'success'), calls };
}
