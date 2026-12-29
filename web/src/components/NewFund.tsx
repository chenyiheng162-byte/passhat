import { useState, type FormEvent } from 'react';
import { isAddress, parseEventLogs, zeroAddress, type Address } from 'viem';

import { factoryAbi } from '../lib/abi.ts';
import { deployment, publicClient } from '../lib/chain.ts';
import { write } from '../lib/tx.ts';
import type { Connected } from '../lib/wallet.ts';
import { TaskView } from './TaskView.tsx';
import { useTask } from './useTask.ts';

const LENGTHS = [['10 minutes, to try it out', 600], ['A week', 604_800], ['30 days', 2_592_000]] as const;

export function NewFund({ wallet, connect }: { wallet?: Connected; connect: () => void }) {
  const [name, setName] = useState('');
  const [people, setPeople] = useState('');
  const [maxAsk, setMaxAsk] = useState('300');
  const [cap, setCap] = useState('900');
  const [length, setLength] = useState<number>(LENGTHS[2][1]);
  const { task, run, running } = useTask();
  if (!deployment) return <main className="prose"><h1>Start a fund</h1><p className="notice">Passhat is not deployed to BNB testnet yet. The practice round on the front page works without it.</p></main>;

  const list = people.split(/[\s,;]+/).filter(Boolean);
  const bad = list.find((a) => !isAddress(a));
  const m = Number(maxAsk);
  const c = Number(cap);
  const problem = !name.trim() ? 'Give it a name.' : bad ? `Not an address: ${bad.slice(0, 20)}`
    : list.includes(zeroAddress) ? 'The all-zero address cannot be a member.'
    : new Set(list.map((a) => a.toLowerCase())).size !== list.length ? 'An address is in the list twice.'
      : list.length < 3 || list.length > 16 ? `Add 3 to 16 members. You have ${list.length}.`
        : !(Number.isInteger(m) && m >= 1 && m <= 1023) ? 'The limit per round is a whole number from 1 to 1023.'
          : !(Number.isInteger(c) && c >= m && c < 2 ** 32) ? 'The limit per season is a whole number, no lower than the limit per round and at most 4,294,967,295.' : '';

  const quorum = Math.max(3, Math.ceil(list.length * 0.6));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (problem || !wallet) return;
    void run('create', [['Create the fund', async () => {
      const tx = await write(wallet, {
        address: deployment!.factory, abi: factoryAbi, functionName: 'create',
        args: [name.trim(), list as Address[], { maxAsk: m, seasonCap: c, roundsPerSeason: 12, quorum, roundLength: length }],
      });
      const { logs } = await publicClient.waitForTransactionReceipt({ hash: tx });
      const [made] = parseEventLogs({ abi: factoryAbi, logs, eventName: 'FundCreated' });
      location.hash = `#/fund/${made!.args.fund}`;
      return tx;
    }]]);
  };
  return (
    <main className="prose">
      <h1>Start a fund</h1>
      <p>None of this can be changed later, by you or anyone else.</p>
      <form className="card" onSubmit={submit}>
        <label htmlFor="name">Name<input id="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label htmlFor="people">Members’ addresses, one per line
          <textarea id="people" rows={6} spellCheck={false} value={people} onChange={(e) => setPeople(e.target.value)} />
        </label>
        {wallet && !list.some((a) => a.toLowerCase() === wallet.address.toLowerCase()) && (
          <button type="button" className="quiet" onClick={() => setPeople(`${people.trim()}\n${wallet.address}`.trim())}>Add my address</button>
        )}
        <div className="two">
          <label htmlFor="max">Most per person, per round<input id="max" inputMode="numeric" value={maxAsk} onChange={(e) => setMaxAsk(e.target.value)} /></label>
          <label htmlFor="cap">Most per person, per 12 rounds<input id="cap" inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} /></label>
        </div>
        <label htmlFor="length">A round lasts
          <select id="length" value={length} onChange={(e) => setLength(Number(e.target.value))}>{LENGTHS.map(([l, s]) => <option key={s} value={s}>{l}</option>)}</select>
        </label>
        {!problem && <p className="fine">A round needs {quorum} of {list.length} envelopes before it can be worked out. Ask everyone to hand one in, even an empty one: that is what hides the people who ask.</p>}
        {(name || people) && problem && <p className="fine">{problem}</p>}
        {wallet ? <button disabled={running || !!problem}>Create the fund</button> : <button type="button" onClick={connect}>Connect wallet</button>}
        <TaskView task={task} />
      </form>
    </main>
  );
}
