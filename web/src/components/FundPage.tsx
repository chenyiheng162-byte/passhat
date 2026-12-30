import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { parseAbi, type Address, type Hex } from 'viem';

import { fundAbi, wrapperAbi } from '../lib/abi.ts';
import { again } from '../lib/again.ts';
import { addressUrl, deployment, publicClient } from '../lib/chain.ts';
import { fheFor } from '../lib/fhe.ts';
import { duration, parseUsd, cashedOut, short, usd } from '../lib/format.ts';
import { loadFund, loadMine, NotAFund, type Fund } from '../lib/fund.ts';
import { canReturn, shortOfQuorum, takesEnvelopes } from '../lib/phase.ts';
import { whenReady, write } from '../lib/tx.ts';
import { finishUnwrap, requestUnwrap } from '../lib/unwrap.ts';
import type { Connected } from '../lib/wallet.ts';
import { TaskView } from './TaskView.tsx';
import { useNow } from './useNow.ts';
import { useTask } from './useTask.ts';

const usdcAbi = parseAbi(['function mint(address,uint256)', 'function approve(address,uint256) returns (bool)']);
const YEAR = 365 * 86_400;
type Props = { address: Address; wallet?: Connected; connect: () => void };

export function FundPage({ address, wallet, connect }: Props) {
  const [fund, setFund] = useState<Fund>();
  const [mine, setMine] = useState<Awaited<ReturnType<typeof loadMine>>>();
  const [missing, setMissing] = useState<'unread' | 'foreign'>();
  const me = wallet?.address;
  const refresh = useCallback(async () => {
    const next = await loadFund(address);
    setFund(next);
    setMissing(undefined);
    setMine(me ? await loadMine(address, me) : undefined);
    return next;
  }, [address, me]);
  useEffect(() => {
    let first = true;
    const go = () => refresh().then(() => (first = false), (e) => { console.warn(e); if (first) setMissing(e instanceof NotAFund ? 'foreign' : 'unread'); });
    void go();
    const t = setInterval(go, 8000);
    return () => clearInterval(t);
  }, [refresh]);

  if (!fund) return <main className="prose"><p>{missing === 'foreign' ? 'This address is not a fund made by Passhat. Do not let it touch your tokens.'
    : missing ? 'This fund could not be read. Check the address, or try again in a moment.' : 'Reading the fund…'}</p></main>;
  const isMember = !!me && fund.members.some((m) => m.toLowerCase() === me.toLowerCase());
  const props = { fund, refresh, wallet, connect, mine };
  return (
    <main>
      <header className="fund-head">
        <h1>{fund.name}</h1>
        <p className="fine">
          Up to {fund.terms.maxAsk} USDC each per round and {fund.terms.seasonCap} per season of {fund.terms.roundsPerSeason} rounds.{' '}
          <a className="mono" href={addressUrl(address)} target="_blank" rel="noreferrer">{short(address)}</a>
        </p>
      </header>
      <div className="fund">
        <Round {...props} />
        <div className="side">
          {!wallet && <section className="card"><h2>Your envelope</h2><p>Connect a member’s wallet to hand one in.</p><button onClick={connect}>Connect wallet</button></section>}
          {wallet && !isMember && <section className="card"><h2>Your envelope</h2><p>This wallet is not a member, so it cannot hand one in. Anyone can move the round along.</p></section>}
          {wallet && isMember && mine && <MyEnvelope {...props} wallet={wallet} mine={mine} />}
          {wallet && isMember && mine && <MyMoney {...props} wallet={wallet} mine={mine} />}
        </div>
      </div>
      <div className="lower">
        <Report {...props} />
        {isMember && wallet && mine && <Close {...props} wallet={wallet} mine={mine} />}
      </div>
    </main>
  );
}

/** Refresh after a transaction that went through. A node that does not answer must not mark that step as failed. */
const reload = (refresh: () => Promise<unknown>) => refresh().catch((e) => void console.warn('Could not refresh:', e));

type Inner = { fund: Fund; refresh: () => Promise<Fund>; wallet?: Connected; connect: () => void };
type Member = Inner & { wallet: Connected; mine: Awaited<ReturnType<typeof loadMine>> };

function Round({ fund, refresh, wallet, connect }: Inner) {
  const now = useNow();
  const { task, run, running } = useTask();
  const current = fund.envelopes.filter((e) => e.round === fund.round);
  const last = fund.envelopes.filter((e) => e.round === fund.round - 1);
  const enough = current.length >= fund.terms.quorum;
  const over = now >= fund.closesAt;
  const stale = canReturn(fund.phase, current.length, fund.terms.quorum, fund.closesAt, now);
  const busy = fund.phase !== 'Open' && fund.phase !== 'Closed';
  const ready = busy || (fund.phase === 'Open' && over && enough);

  const work = () => void run('work', [['Work it out: search for the ceiling, then send every transfer. One wallet request per step', async () => {
    let tx: Hex | undefined;
    for (let state = await again(refresh), start = state.round; state.round === start && state.phase !== 'Closed'; state = await again(refresh)) {
      tx = await write(wallet!, { address: fund.address, abi: fundAbi, functionName: 'advance' });
    }
    return tx;
  }]]);
  const giveBack = () => void run('return', [[current.length ? 'Send every envelope back' : 'End the round', async () => {
    const tx = await write(wallet!, { address: fund.address, abi: fundAbi, functionName: 'returnEnvelopes' });
    await reload(refresh);
    return tx;
  }]]);

  return (
    <section className="card">
      <h2>{fund.phase === 'Closed' ? 'Closed' : `Round ${fund.round}`}</h2>
      <p>
        {fund.phase === 'Open' && !over && `Taking envelopes for another ${duration(fund.closesAt - now)}.`}
        {fund.phase === 'Open' && over && enough && 'Time is up. The round can be worked out now.'}
        {fund.phase === 'Open' && over && !enough && shortOfQuorum(current.length, fund.terms.quorum, fund.closesAt, now)}
        {fund.phase === 'Leveling' && 'Working out what the hat can afford, on ciphertext.'}
        {fund.phase === 'Paying' && (fund.returning ? 'Sending the envelopes back.' : 'Sending every envelope a transfer.')}
        {fund.phase === 'Sharing' && 'The members voted to close. Sending equal shares.'}
        {fund.phase === 'Closed' && 'The members voted to close, and the hat was split equally.'}
      </p>
      <ul className="members">
        {fund.members.map((m) => {
          const e = current.find((x) => x.member === m);
          const was = last.find((x) => x.member === m);
          return (
            <li key={m} className={e ? 'in' : ''}>
              <span className="mono">{short(m)}{wallet?.address.toLowerCase() === m.toLowerCase() && ' (you)'}</span>
              <span>{e ? 'Handed in' : fund.phase === 'Open' ? 'Not yet' : 'No envelope'}</span>
              <span className="fine">{was && BigInt(was.paid) !== 0n ? 'Got last round’s transfer' : ''}</span>
            </li>
          );
        })}
      </ul>
      {ready && (wallet
        ? <button disabled={running} onClick={work}>{busy ? 'Continue the round' : 'Work out the round'}</button>
        : <button onClick={connect}>Connect any wallet to work it out</button>)}
      {stale && (wallet
        ? <button className="secondary" disabled={running} onClick={giveBack}>{current.length ? 'Send the envelopes back' : 'End the round'}</button>
        : <button className="secondary" onClick={connect}>Connect any wallet to {current.length ? 'send them back' : 'end the round'}</button>)}
      <TaskView task={task} />
    </section>
  );
}

const amountHint = 'Enter 0 to 18,446,744,073,709.551615 USDC. Use a dot for decimals and at most six decimal places.';

function MyEnvelope({ fund, refresh, wallet, mine }: Member) {
  const [give, setGive] = useState('0');
  const [ask, setAsk] = useState('0');
  const [opened, setOpened] = useState<Record<Hex, bigint>>({});
  const { task, run, running } = useTask();
  const handed = fund.envelopes.some((e) => e.round === fund.round && same(e.member, wallet.address));
  const all = fund.envelopes.filter((e) => same(e.member, wallet.address));
  const count = fund.envelopes.filter((e) => e.round === fund.round).length;
  const taking = takesEnvelopes(fund.phase, count, fund.terms.quorum, fund.closesAt, useNow());
  const g = parseUsd(give);
  const a = /^\d+$/.test(ask.trim()) ? Number(ask) : undefined;
  const problem = g === undefined ? amountHint : a === undefined ? 'Ask for a whole number, or 0.'
    : a > fund.terms.maxAsk ? `The most anyone can ask for is ${fund.terms.maxAsk}.` : '';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (problem) return;
    void run('hand', [
      ...(mine.approved ? [] : [['Let the fund collect what is in your envelopes. Every member does this, givers or not', () =>
        write(wallet, { address: deployment!.cusdc, abi: wrapperAbi, functionName: 'setOperator', args: [fund.address, Math.floor(Date.now() / 1000) + YEAR] })] as [string, () => Promise<Hex>]]),
      ['Seal both numbers in this browser and hand the envelope in', async () => {
        const sealed = await (await fheFor(wallet.client)).sealEnvelope(fund.address, wallet.address, g!, a!);
        const tx = await write(wallet, { address: fund.address, abi: fundAbi, functionName: 'handIn', args: [sealed.give, sealed.ask, sealed.proof] });
        await reload(refresh);
        return tx;
      }],
    ]);
  };
  const open = () => void run('open', [['Decrypt your own envelopes. One signature, no transaction', async () => {
    const items = all.flatMap((e) => [e.give, e.ask, e.paid]).filter((h) => BigInt(h) !== 0n && opened[h] === undefined)
      .map((handle) => ({ handle, contract: fund.address }));
    const fhe = await fheFor(wallet.client);
    const values = await whenReady(() => fhe.decryptMine(items));
    setOpened((o) => ({ ...o, ...values }));
  }]]);
  // No payout handle in a round that is over: the token had blocked this address, so the fund skipped it.
  const show = (h: Hex, money: boolean, over = false) => BigInt(h) === 0n ? (over ? 'not sent' : 'not yet') : opened[h] === undefined ? 'sealed' : money ? usd(opened[h]!) : String(opened[h]);

  return (
    <section className="card">
      <h2>Your envelope</h2>
      {fund.phase === 'Open' && !handed && !taking && <p>This round takes no more envelopes: its time is up and enough are in. Once it is worked out, you can hand in for the next one.</p>}
      {fund.phase === 'Open' && !handed && !mine.held && <GetTokens wallet={wallet} refresh={refresh} />}
      {taking && !handed && mine.held && (
        <form onSubmit={submit}>
          <div className="two">
            <label htmlFor="give">Give<input id="give" inputMode="decimal" autoComplete="off" value={give} onChange={(e) => setGive(e.target.value)} /></label>
            <label htmlFor="ask">Ask for<input id="ask" inputMode="numeric" autoComplete="off" value={ask} onChange={(e) => setAsk(e.target.value)} /></label>
          </div>
          <p className="fine">{problem || 'Nobody can see either number, or tell which one you filled in. Two zeros are fine and help hide the others. If you give more than you hold, nothing is taken.'}</p>
          <button disabled={running || !!problem}>Seal and hand in</button>
        </form>
      )}
      {handed && <p>Handed in for round {fund.round}.</p>}
      {all.length > 0 && (
        <>
          <div className="table-wrap">
            <table id="mine">
              <thead><tr><th>Round</th><th>Gave</th><th>Asked</th><th>Got</th></tr></thead>
              <tbody>{all.map((e) => (
                <tr key={e.round}><th>{e.round}</th><td>{show(e.give, true)}</td><td>{show(e.ask, false)}</td><td>{show(e.paid, true, e.round < fund.round || fund.phase === 'Closed')}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <button className="secondary" disabled={running} onClick={open}>Open mine</button>
        </>
      )}
      <TaskView task={task} />
    </section>
  );
}

function GetTokens({ wallet, refresh }: { wallet: Connected; refresh: () => Promise<unknown> }) {
  const { task, run, running } = useTask();
  const amount = 500_000_000n;
  const { usdc, cusdc } = deployment!;
  const go = () => void run('tokens', [
    ['Mint 500 test USDC', () => write(wallet, { address: usdc, abi: usdcAbi, functionName: 'mint', args: [wallet.address, amount] })],
    ['Allow the wrapper to take it', () => write(wallet, { address: usdc, abi: usdcAbi, functionName: 'approve', args: [cusdc, amount] })],
    ['Turn it into confidential USDC', async () => {
      const tx = await write(wallet, { address: cusdc, abi: wrapperAbi, functionName: 'wrap', args: [wallet.address, amount] });
      await reload(refresh);
      return tx;
    }],
  ]);
  return (
    <>
      <p>First get some confidential USDC, even if you plan to ask. Otherwise everyone could see that you had nothing to give.</p>
      <button disabled={running} onClick={go}>Get 500 test USDC</button>
      <TaskView task={task} />
    </>
  );
}

function MyMoney({ wallet, mine, refresh }: Member) {
  const [seen, setSeen] = useState<{ handle: Hex; value: bigint }>();
  const [amount, setAmount] = useState('');
  const [moved, setMoved] = useState<bigint>();
  const { task, run, running, clear } = useTask();
  if (!mine.held) return null;
  const cusdc = deployment!.cusdc;
  const value = parseUsd(amount);
  const show = () => void run('balance', [['Decrypt your balance. One signature, no transaction', async () => {
    const fhe = await fheFor(wallet.client);
    const out = await whenReady(() => fhe.decryptMine([{ handle: mine.balance, contract: cusdc }]));
    setSeen({ handle: mine.balance, value: out[mine.balance]! });
  }]]);
  const cashOut = () => {
    let pending: Hex | undefined;
    setMoved(undefined);
    void run('cash', [
    ['Ask the wrapper to turn it back into ordinary USDC, or pick up an earlier request', async () => {
      const { timestamp } = await publicClient.getBlock();
      const { id, tx } = await requestUnwrap(cusdc, wallet.address, Number(timestamp) - 86_400, async () => {
        const sealed = await (await fheFor(wallet.client)).sealAmount(cusdc, wallet.address, value!);
        return write(wallet, { address: cusdc, abi: wrapperAbi, functionName: 'unwrap', args: [wallet.address, wallet.address, sealed.amount, sealed.proof] });
      });
      pending = id;
      return tx;
    }],
    ['Wait for Zama to decrypt the amount, then collect', async () => {
      const { tx, moved } = await finishUnwrap(wallet, cusdc, wallet.address, pending!);
      setMoved(moved);
      await reload(refresh);
      return tx;
    }],
    ]);
  };
  return (
    <section className="card">
      <h2>Your confidential USDC</h2>
      <p className="figure">{seen?.handle === mine.balance ? usd(seen.value) : seen ? 'Changed since you looked' : 'Sealed'}</p>
      <button className="secondary" disabled={running} onClick={show}>Show my balance</button>
      <details>
        <summary>Turn it into ordinary USDC</summary>
        <p className="fine">This shows the amount and your address to everyone. Doing it right after a round for the exact amount you got would give you away.</p>
        <label htmlFor="cash">Amount
          <input id="cash" inputMode="decimal" autoComplete="off" value={amount}
            readOnly={running && task?.name === 'cash'}
            onChange={(e) => {
              setAmount(e.target.value);
              setMoved(undefined);
              if (task?.name === 'cash') clear();
            }} />
        </label>
        {amount.trim() !== '' && value === undefined && <p className="fine">{amountHint}</p>}
        <button className="secondary" disabled={running || !value} onClick={cashOut}>Turn into USDC</button>
      </details>
      <TaskView task={task} />
      {moved !== undefined && <p className={moved === 0n ? 'notice' : 'fine'} role="status">{cashedOut(moved)}</p>}
    </section>
  );
}

function Report({ fund, refresh, wallet, connect }: Inner) {
  const { task, run, running } = useTask();
  const pending = fund.reportAskedAt !== fund.reportedAt;
  const next = fund.reportAskedAt + 3;
  const ask = () => void run('ask', [['Make the two totals public', async () => {
    const tx = await write(wallet!, { address: fund.address, abi: fundAbi, functionName: 'askReport' });
    await reload(refresh);
    return tx;
  }]]);
  const publish = () => void run('publish', [['Wait for Zama’s signed answer, then let the contract check it', async () => {
    const handles = (await publicClient.readContract({ address: fund.address, abi: fundAbi, functionName: 'reportHandles' })) as unknown as Hex[];
    const fhe = await fheFor(wallet!.client);
    const { values, proof } = await whenReady(() => fhe.decryptPublic([...handles]));
    const tx = await write(wallet!, { address: fund.address, abi: fundAbi, functionName: 'publishReport', args: [values[0]!, values[1]!, proof] });
    await reload(refresh);
    return tx;
  }]]);
  return (
    <section className="card">
      <h2>Is the fund working?</h2>
      {fund.reportedAt > 0
        ? <p>Over the first {fund.reportedAt} finished rounds, <b>{usd(fund.reportedGiven)}</b> was given and <b>{usd(fund.reportedPaid)}</b> was paid out.</p>
        : <p>After three finished rounds, anyone can publish two totals: given and paid out. Finished so far: {fund.settledRounds}.</p>}
      {pending && <p className="notice">The totals for the first {fund.reportAskedAt} finished rounds are waiting for Zama’s network to decrypt them. That usually takes seconds, but its testnet can fall behind for a long time. You can leave and come back.</p>}
      {!wallet && (pending || fund.settledRounds >= next) && <button className="secondary" onClick={connect}>Connect any wallet to publish</button>}
      {wallet && pending && <button className="secondary" disabled={running} onClick={publish}>Check and publish</button>}
      {wallet && fund.settledRounds >= next && <button className="secondary" disabled={running} onClick={ask}>Ask for a report</button>}
      <TaskView task={task} />
    </section>
  );
}

function Close({ fund, refresh, wallet, mine }: Member) {
  const { task, run, running } = useTask();
  if (fund.phase === 'Closed' || fund.phase === 'Sharing') return null;
  const needed = Math.floor(fund.members.length / 2) + 1;
  return (
    <section className="card">
      <h2>End the fund</h2>
      <p>If {needed} members vote to close, the hat is split equally when the round ends. Votes are public. So far: {fund.closeVotes}.</p>
      <button className="secondary" disabled={running || mine.voted} onClick={() => void run('vote', [['Vote to close', async () => {
        const tx = await write(wallet, { address: fund.address, abi: fundAbi, functionName: 'voteToClose' });
        await reload(refresh);
        return tx;
      }]])}>{mine.voted ? 'You voted to close' : 'Vote to close'}</button>
      <TaskView task={task} />
    </section>
  );
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
