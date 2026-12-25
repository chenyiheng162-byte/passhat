import { useState } from 'react';
import { parseAbi, type Address, type Hex } from 'viem';

import { fundAbi } from '../lib/abi.ts';
import { addressUrl, publicClient } from '../lib/chain.ts';
import { fheFor } from '../lib/fhe.ts';
import { usd } from '../lib/format.ts';
import { TaskView } from './TaskView.tsx';
import { useTask } from './useTask.ts';

const aclAbi = parseAbi([
  'function isAllowedForDecryption(bytes32 handle) view returns (bool)',
  'function persistAllowed(bytes32 handle, address account) view returns (bool)',
]);
/** The rounds our scripted wallets played, and the ones the first report covers. */
const ROUNDS = [1n, 2n, 3n];

type Access = { total: number; open: number; own: number; others: number };
type Totals = { rounds: number; given: bigint; paid: bigint };

/**
 * For a visitor with no wallet. Reads from Zama's access contract who may decrypt each number in the example fund's
 * envelopes, then has Zama's network decrypt the two totals the fund made public. Read only.
 */
export function CheckLive({ fund }: { fund: Address }) {
  const [access, setAccess] = useState<Access>();
  const [totals, setTotals] = useState<Totals>();
  const { task, run, running } = useTask();
  const read = <T,>(functionName: string, args: unknown[] = []) =>
    publicClient.readContract({ address: fund, abi: fundAbi, functionName, args } as never) as Promise<T>;

  const go = () => {
    setAccess(undefined);
    setTotals(undefined);
    void run('live', [
      ['Read who may decrypt each number, from Zama’s access contract', async () => {
        const { bscTestnet } = await import('@zama-fhe/sdk/chains');
        const acl = { address: bscTestnet.aclContractAddress as Address, abi: aclAbi } as const;
        const [members, ...rounds] = await Promise.all([
          read<readonly Address[]>('members'),
          ...ROUNDS.map((r) => read<readonly { member: Address; give: Hex; ask: Hex; paid: Hex }[]>('envelopesOf', [r])),
        ]);
        const numbers = rounds.flat().flatMap((e) => [e.give, e.ask, e.paid].map((handle) => ({ handle, owner: e.member })));
        const rows = await Promise.all(numbers.map(async ({ handle, owner }) => {
          const [open, ...may] = await Promise.all([
            publicClient.readContract({ ...acl, functionName: 'isAllowedForDecryption', args: [handle] }),
            ...members.map((m) => publicClient.readContract({ ...acl, functionName: 'persistAllowed', args: [handle, m] })),
          ]);
          return { open, own: may[members.indexOf(owner)] === true, others: members.some((m, i) => m !== owner && may[i]) };
        }));
        const count = (key: 'open' | 'own' | 'others') => rows.filter((r) => r[key]).length;
        setAccess({ total: rows.length, open: count('open'), own: count('own'), others: count('others') });
      }],
      ['Ask Zama’s network to decrypt the fund’s two totals', async () => {
        const [rounds, handles] = await Promise.all([read<bigint>('reportAskedAt'), read<readonly Hex[]>('reportHandles')]);
        const { values } = await (await fheFor()).decryptPublic([...handles]);
        setTotals({ rounds: Number(rounds), given: values[0]!, paid: values[1]! });
      }],
    ]);
  };

  return (
    <section className="split" aria-labelledby="live-title">
      <div>
        <h2 id="live-title">Check it on the live network</h2>
        <p>
          Our <a href={addressUrl(fund)} target="_blank" rel="noreferrer">example fund</a> on BNB testnet has run three rounds with
          five wallets of ours. See who may decrypt what was in the envelopes, then have Zama’s network open the only two
          numbers the fund made public. No wallet, and nothing goes to the chain.
        </p>
        <button className="secondary" disabled={running} onClick={go}>Check the example fund</button>
        <TaskView task={task} wallet={false} />
      </div>
      <div className="pair">
        <dl className={access ? 'mono' : 'mono waiting'}>
          <dt>{access ? `${access.total} numbers in the envelopes` : 'Numbers in the envelopes'}</dt>
          <dd>{access ? `open to anyone: ${access.open}` : 'not checked yet'}</dd>
          <dd>{access ? `to their owner: ${access.own}` : '\u00a0'}</dd>
          <dd>{access ? `to other members: ${access.others}` : '\u00a0'}</dd>
        </dl>
        <dl className={totals ? 'mono' : 'mono waiting'}>
          <dt>The fund’s totals</dt>
          <dd>{totals ? `given ${usd(totals.given)}` : 'not opened yet'}</dd>
          <dd>{totals ? `paid ${usd(totals.paid)}` : '\u00a0'}</dd>
          <dd>{totals ? `rounds 1 to ${totals.rounds}` : '\u00a0'}</dd>
        </dl>
        {access && (
          <p className="fine">
            The numbers are what each member gave, asked for and got. The fund contract may calculate with all of them, and the
            token contract with the gifts and payouts. The fund has no function that opens a member’s number.
          </p>
        )}
      </div>
    </section>
  );
}
