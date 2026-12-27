import { useEffect, useState } from 'react';
import { BaseError, ContractFunctionRevertedError, parseAbi, type Address, type Hex } from 'viem';

import { fundAbi } from '../lib/abi.ts';
import { addressUrl, deployment, isLocal, publicClient } from '../lib/chain.ts';
import { fheFor, forgetPublic, warmUp, warmUpPercent } from '../lib/fhe.ts';
import { short } from '../lib/format.ts';
import { sameEnvelope } from '../lib/rules.ts';
import type { Envelope } from './Practice.tsx';
import { TaskView } from './TaskView.tsx';
import { useTask } from './useTask.ts';

const NOBODY: Address = '0x000000000000000000000000000000000000dEaD';
// Zama's input verifier reverts with this when an envelope is not the sender's own.
const abi = [...fundAbi, ...parseAbi(['error InvalidSigner(address signer)'])] as const;
type Sealed = { give: Hex; ask: Hex; proof: Hex };
type Refusal = { text: string; by: string };

const says = (e: Envelope) => `Give ${e.give} test USDC, ask for ${e.ask} test USDC`;
/** Mid-sentence form: only the first letter drops, so USDC stays USDC. */
const saysLower = (e: Envelope) => says(e).replace(/^G/, 'g');
const opposite = (e: Envelope): Envelope => (e.give ? { give: 0, ask: e.give } : e.ask ? { give: e.ask, ask: 0 } : { give: 0, ask: 200 });

/** The name of the custom error a dry run ended with, if it was the contract that refused. */
function refusedWith(error: unknown): string | undefined {
  const reverted = error instanceof BaseError ? error.walk((e) => e instanceof ContractFunctionRevertedError) : null;
  return reverted instanceof ContractFunctionRevertedError ? reverted.data?.errorName : undefined;
}

/** True only for Zama's own "not allowed" answer, so that a network problem never passes for a refusal. */
function notPublic(error: unknown): boolean {
  for (let e = error as { message?: string; cause?: unknown } | undefined, n = 0; e && n < 6; e = e.cause as typeof e, n++) {
    if (e.message?.includes('is not allowed for public decryption')) return true;
  }
  return false;
}

/**
 * The visitor's own practice envelope, really encrypted, then tried on the live example fund with eth_call. A visitor is
 * not a member, so the dry run borrows the address of one of our test members. No key is involved and nothing is sent.
 */
export function SealYours({ envelope }: { envelope: Envelope }) {
  const fund = isLocal ? undefined : deployment?.demoFund;
  const [mine, setMine] = useState<{ what: Envelope; as: Address; other?: Address; sealed?: Sealed; accepted?: boolean }>();
  const [twin, setTwin] = useState<Sealed>();
  const [refusals, setRefusals] = useState<{ open?: Refusal; copy?: Refusal }>({});
  const seal = useTask();
  const trial = useTask();
  const [seconds, setSeconds] = useState(0);
  const [loaded, setLoaded] = useState(100);
  useEffect(() => {
    if (!seal.running) return;
    setSeconds(0);
    const t = setInterval(() => { setSeconds((s) => s + 1); void warmUpPercent().then(setLoaded); }, 1000);
    return () => clearInterval(t);
  }, [seal.running]);

  const read = <T,>(functionName: string, args: unknown[] = []) =>
    publicClient.readContract({ address: fund!, abi: fundAbi, functionName, args } as never) as Promise<T>;
  const dryRun = (account: Address, s: Sealed) =>
    publicClient.simulateContract({ account, address: fund!, abi, functionName: 'handIn', args: [s.give, s.ask, s.proof] });
  // Now and then a call to the testnet never returns. The visitor gets the button back instead of an endless wait.
  const encrypt = async (as: Address, e: Envelope): Promise<Sealed> => {
    let timer = 0;
    const late = new Promise<never>((_, no) => {
      timer = window.setTimeout(() => {
        forgetPublic();
        no(new Error('No answer after 90 seconds. Nothing is lost: press the button again.'));
      }, 90_000);
    });
    try {
      const sealing = (await fheFor()).sealEnvelope(fund ?? NOBODY, as, BigInt(e.give) * 1_000_000n, e.ask);
      return await Promise.race([sealing, late]);
    } finally {
      clearTimeout(timer);
    }
  };

  const go = () => {
    const what = envelope;
    let as = NOBODY;
    let other: Address | undefined;
    let sealed: Sealed;
    setMine(undefined);
    setTwin(undefined);
    setRefusals((r) => ({ open: r.open }));
    trial.clear();
    void seal.run('seal', [
      ['Load the encryption library and Zama’s public key (about 13 MB the first time)', async () => {
        if (fund) {
          const [members, round] = await Promise.all([read<readonly Address[]>('members'), read<bigint>('round')]);
          const handed = (await read<readonly { member: Address }[]>('envelopesOf', [round])).map((e) => e.member);
          const free = members.filter((m) => !handed.includes(m));
          as = free.at(-1) ?? members[0]!;
          other = members.find((m) => m !== as);
        }
        setMine({ what, as, other });
        await Promise.all([fheFor(), warmUp()]);
      }],
      ['Encrypt your two numbers in this tab, and have Zama’s testnet check the proof', async () => {
        sealed = await encrypt(as, what);
        setMine({ what, as, other, sealed });
      }],
      ...(fund ? [['Dry run: hand it to the live fund contract', async () => {
        await dryRun(as, sealed);
        setMine({ what, as, other, sealed, accepted: true });
      }] as [string, () => Promise<void>]] : []),
      [`Seal the opposite, “${saysLower(opposite(what))}”, to compare`, async () => setTwin(await encrypt(as, opposite(what)))],
    ]);
  };

  const openAsk = () => void trial.run('open', [['Ask Zama to open a member’s ask from round 1', async () => {
    const [first] = await read<readonly { member: Address; ask: Hex }[]>('envelopesOf', [1n]);
    const fhe = await fheFor();
    try {
      await fhe.decryptPublic([first!.ask]);
    } catch (error) {
      if (!notPublic(error)) throw error;
      setRefusals((r) => ({ ...r, open: {
        text: `Refused. ${short(first!.member)}’s ask in round 1 stays shut: only that member may open it.`,
        by: `Zama’s access contract does not list ${short(first!.ask)} for public decryption.`,
      } }));
      return;
    }
    throw new Error('Zama opened it. That should not happen: please report it.');
  }]]);

  const copyIt = () => void trial.run('copy', [['Hand in your envelope from another member’s address', async () => {
    try {
      await dryRun(mine!.other!, mine!.sealed!);
    } catch (error) {
      if (refusedWith(error) !== 'InvalidSigner') throw error;
      setRefusals((r) => ({ ...r, copy: {
        text: `Refused. It was sealed for ${short(mine!.as)}, so ${short(mine!.other!)} cannot hand it in.`,
        by: 'The live contract reverted with InvalidSigner: the proof is tied to one member and one fund.',
      } }));
      return;
    }
    throw new Error('The contract took a copied envelope. That should not happen: please report it.');
  }]]);

  const card = (title: string, what: string, s: Sealed | undefined, waiting = 'not sealed yet') => (
    <dl className={s ? 'mono' : 'mono waiting'}>
      <dt>{title}</dt>
      <dd className="plain">{what}</dd>
      <dd>give&nbsp; {s ? short(s.give) : waiting}</dd>
      <dd>ask&nbsp;&nbsp; {s ? short(s.ask) : waiting}</dd>
      <dd>proof {s ? `${(s.proof.length - 2) / 2} bytes` : waiting}</dd>
    </dl>
  );
  const shown = mine?.what ?? envelope;
  // The visitor changed the practice envelope after sealing: the cards, the acceptance and the
  // copy refusal below are about the old numbers, and must not pass for the new ones.
  const stale = mine !== undefined && !sameEnvelope(mine.what, envelope);
  return (
    <section className="split" aria-labelledby="seal-title">
      <div>
        <h2 id="seal-title" tabIndex={-1}>Now seal yours for real</h2>
        <p>
          {fund
            ? <>Your browser encrypts the envelope you filled in above with the Zama Protocol. Then our <a href={addressUrl(fund)} target="_blank" rel="noreferrer">example fund</a> on
              BNB testnet gets it as a dry run: the live contract checks it like any other, but nothing is signed, sent or stored. No wallet needed.</>
            : 'Your browser encrypts the envelope you filled in above. Nothing goes to the chain.'}
        </p>
        <button disabled={seal.running} onClick={go}>{seal.running ? seal.task?.steps[0]?.state === 'doing' && loaded < 100 ? `Loading, ${loaded}%` : `Sealing, ${seconds}s` : `Seal “${saysLower(envelope)}”`}</button>
        <TaskView task={seal.task} wallet={false} />
        {fund && seal.task?.error && (
          <p className="fine">Meanwhile, <a href="#/run">three rounds recorded on BNB testnet</a> show the whole path, with a link to every transaction.</p>
        )}
        {stale && (
          <p className="notice" role="status">
            You changed your envelope above. The sealed copy {mine?.accepted ? 'and its acceptance are' : 'is'} for
            “{saysLower(mine!.what)}”, not for “{saysLower(envelope)}”. Seal again to try the new one.
          </p>
        )}
        {mine?.accepted && (
          <p className="answer" role="status">
            <b>Accepted.</b> The live contract took your envelope and saw only the encrypted numbers.
            <span className="fine"> A visitor is not a member, so the dry run used the address of one of our test members, {short(mine.as)}.</span>
          </p>
        )}
      </div>
      <div className="pair">
        {card('Yours', says(shown), mine?.sealed, seal.running ? 'sealing…' : undefined)}
        {card('The opposite', says(opposite(shown)), twin, seal.running && mine?.sealed ? 'sealing…' : undefined)}
        {mine?.sealed && twin && (
          <p className="fine">
            {isLocal
              ? 'Local test chain: nothing here is really encrypted.'
              : mine.sealed.proof.length === twin.proof.length
                ? 'The top line is what you typed and never leaves this tab. The rest is all the contract gets: same shape, same size, different every time you seal.'
                : 'The proofs differ in size this time. Please report it: they are meant to match.'}
          </p>
        )}
        {fund && (
          <div className="refuse">
            <h3>Two things that should fail</h3>
            <div className="buttons">
              <button className="secondary" disabled={trial.running} onClick={openAsk}>Open another member’s ask</button>
              <button className="secondary" disabled={trial.running || !mine?.sealed || !mine.other || stale} onClick={copyIt}>Reuse your envelope as someone else</button>
            </div>
            {!mine?.sealed && <p className="fine">The first works right away. The second needs your sealed envelope.</p>}
            {stale && mine?.sealed && <p className="fine">Seal the changed envelope first, then the second can reuse it.</p>}
            {(trial.running || trial.task?.error) && <TaskView task={trial.task} wallet={false} />}
            {[refusals.open, refusals.copy].map((r) => r && <p key={r.by} className="refused" role="status"><b>{r.text}</b> <span className="fine">{r.by}</span></p>)}
          </div>
        )}
      </div>
    </section>
  );
}
