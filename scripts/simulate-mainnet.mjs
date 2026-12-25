// Would the same contracts start on BNB mainnet? Deploys the factory and creates a fund there with eth_simulateV1. Sends
// nothing and needs no key. The constructor already uses Zama's coprocessor and access contract, at the mainnet addresses
// that ship in its Solidity library. Handing in is not covered: that needs envelopes attested by Zama's mainnet relayer
// and a confidential token there.
import { writeFileSync } from 'node:fs';
import { createPublicClient, encodeDeployData, encodeFunctionData, getAddress, getContractAddress, http, keccak256, parseEther, toHex } from 'viem';
import { bsc } from 'viem/chains';

import { artifact } from './lib.mjs';

const client = createPublicClient({ chain: bsc, transport: http(process.env.BSC_RPC ?? 'https://bsc-rpc.publicnode.com') });
// Ordinary USDC, standing in for a confidential token: at this point the fund only asks it for its decimals.
const TOKEN = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';
const ZAMA = { '0xf54F39596A0CADd7b6f3611053e710CC334f5bc9': 'access contract', '0x2bD8708Aab9DE5D65f52E351893878e4D6a0db25': 'coprocessor' };
const who = Array.from({ length: 3 }, (_, i) => getAddress(`0x${keccak256(toHex(`passhat simulation ${i}`)).slice(26)}`));
const [first] = who;
const factoryArt = artifact('PasshatFactory');
const factory = getContractAddress({ from: first, nonce: BigInt(await client.getTransactionCount({ address: first })) });
const terms = { maxAsk: 500, seasonCap: 1000, roundsPerSeason: 12, quorum: 3, roundLength: 60 };

const [block] = await client.simulateBlocks({
  blocks: [{
    stateOverrides: [{ address: first, balance: parseEther('1') }],
    calls: [
      { account: first, data: encodeDeployData({ abi: factoryArt.abi, bytecode: factoryArt.bytecode, args: [TOKEN] }) },
      { account: first, to: factory, data: encodeFunctionData({ abi: factoryArt.abi, functionName: 'create', args: ['Simulated', who, terms] }) },
    ],
  }],
});
const calls = block.calls.map((c, i) => ({
  call: ['deploy factory', 'create fund'][i], status: c.status, gas: Number(c.gasUsed),
  zama: [...new Set((c.logs ?? []).map((l) => ZAMA[getAddress(l.address)]).filter(Boolean))],
}));
for (const c of calls) console.log(c.call.padEnd(16), c.status, c.gas, c.zama.length ? `logs from Zama's ${c.zama.join(' and ')}` : '');
const ok = calls.every((c) => c.status === 'success') && calls[1].zama.length === 2;
if (ok) {
  writeFileSync(new URL('../docs/evidence/simulated-mainnet-start.json', import.meta.url), `${JSON.stringify({
    what: 'eth_simulateV1 against BNB mainnet (chain 56); nothing was sent. Ordinary USDC stands in for a confidential token.',
    date: new Date().toISOString(), block: Number(block.number), calls,
  }, null, 2)}\n`);
}
console.log(ok ? 'both steps succeeded' : 'FAILED');
process.exit(ok ? 0 : 1);
