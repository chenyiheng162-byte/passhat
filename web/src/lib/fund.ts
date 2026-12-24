import type { Address, Hex } from 'viem';

import { factoryAbi, fundAbi, wrapperAbi } from './abi.ts';
import { deployment, publicClient } from './chain.ts';

export const PHASES = ['Open', 'Leveling', 'Paying', 'Sharing', 'Closed'] as const;
export type Envelope = { round: number; member: Address; give: Hex; ask: Hex; paid: Hex };
export class NotAFund extends Error {}
export type Fund = Awaited<ReturnType<typeof loadFund>>;

export async function loadFund(address: Address) {
  // A member lets the fund move their tokens, so a link must not be able to put some other contract on this page.
  const ours = await publicClient.readContract({ address: deployment!.factory, abi: factoryAbi, functionName: 'isFund', args: [address] });
  if (!ours) throw new NotAFund();
  const read = <T>(functionName: string, args: unknown[] = []) =>
    publicClient.readContract({ address, abi: fundAbi, functionName, args } as never) as Promise<T>;
  const [name, terms, members, phase, returning, round, closesAt, settledRounds, reportAskedAt, reportedAt, reportedGiven, reportedPaid, closeVotes, season] =
    await Promise.all([
      read<string>('name'), read<{ maxAsk: number; seasonCap: number; roundsPerSeason: number; quorum: number; roundLength: number }>('terms'),
      read<readonly Address[]>('members'), read<number>('phase'), read<boolean>('returning'), read<bigint>('round'), read<bigint>('closesAt'),
      read<bigint>('settledRounds'), read<bigint>('reportAskedAt'), read<bigint>('reportedAt'), read<bigint>('reportedGiven'), read<bigint>('reportedPaid'),
      read<bigint>('closeVotes'), read<bigint>('season'),
    ]);
  // The current round and the three before it are enough for the page.
  const numbers = Array.from({ length: Math.min(4, Number(round)) }, (_, i) => Number(round) - i);
  const envelopes = (await Promise.all(numbers.map(async (n) =>
    (await read<readonly Omit<Envelope, 'round'>[]>('envelopesOf', [BigInt(n)])).map((e) => ({ ...e, round: n }))))).flat();
  return {
    address, name, terms, members, phase: PHASES[phase]!, returning, round: Number(round), closesAt: Number(closesAt),
    settledRounds: Number(settledRounds), reportAskedAt: Number(reportAskedAt), reportedAt: Number(reportedAt), reportedGiven, reportedPaid,
    closeVotes: Number(closeVotes), season: Number(season), envelopes,
  };
}

export async function loadMine(fund: Address, me: Address) {
  const cusdc = deployment!.cusdc;
  const [balance, approved, voted] = await Promise.all([
    publicClient.readContract({ address: cusdc, abi: wrapperAbi, functionName: 'confidentialBalanceOf', args: [me] }),
    publicClient.readContract({ address: cusdc, abi: wrapperAbi, functionName: 'isOperator', args: [me, fund] }),
    publicClient.readContract({ address: fund, abi: fundAbi, functionName: 'votedToClose', args: [me] }),
  ]);
  return { balance: balance as Hex, held: BigInt(balance as Hex) !== 0n, approved, voted };
}
