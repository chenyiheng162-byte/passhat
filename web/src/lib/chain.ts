import { createPublicClient, http, type Address } from 'viem';
import { bscTestnet, hardhat } from 'viem/chains';

import deployments from '../deployments.json';

export type Deployment = {
  usdc: Address; cusdc: Address; factory: Address; fromBlock: number;
  /** A fund to show visitors, written by scripts/scenario.mjs. */
  demoFund?: Address;
};

const all = deployments as unknown as Record<string, Deployment>;
/** Local chain only in development, and only when asked for with VITE_CHAIN=local. */
export const isLocal = import.meta.env.DEV && import.meta.env.VITE_CHAIN === 'local';
export const chain = isLocal ? hardhat : bscTestnet;
export const rpcUrl: string =
  import.meta.env.VITE_RPC_URL ?? (isLocal ? 'http://127.0.0.1:8546' : 'https://bsc-testnet.publicnode.com');
export const deployment: Deployment | undefined = all[String(chain.id)];

export const publicClient = createPublicClient({
  chain,
  transport: http(rpcUrl),
  pollingInterval: isLocal ? 300 : 2500,
  batch: { multicall: !isLocal },
});

const explorer = 'https://testnet.bscscan.com';
export const addressUrl = (a: string) => `${explorer}/address/${a}`;
export const txUrl = (h: string) => `${explorer}/tx/${h}`;
