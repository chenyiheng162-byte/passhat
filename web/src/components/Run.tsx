import trace from '../../../docs/evidence/same-trace-testnet.json';
import recorded from '../run.json';
import { addressUrl, txUrl } from '../lib/chain.ts';
import { short } from '../lib/format.ts';

export type Row = { who: string; member: string; tx: string; gas: number; give: string; ask: string; paid: string };
export type RunData = {
  chainId: number; date: string; fund: string; terms: { maxAsk: number; seasonCap: number; quorum: number };
  rounds: { round: number; envelopes: Row[]; work: { what: string; tx: string; gas: number }[] }[];
  report?: { given: string; paid: string; tx: string; waited: number };
  /** The scripted wallets' own decryptions, published by us for the demo. */
  opened: { round: number; who: string; give: string; ask: number; paid: string }[];
  note?: string;
};
const data = recorded as unknown as RunData | null;

export function Run() {
  if (!data) return <main className="prose"><h1>A full round</h1><p>No run has been recorded yet.</p></main>;
  const live = data.chainId === 97;
  const tx = (h: string) => (live ? <a className="mono" href={txUrl(h)} target="_blank" rel="noreferrer">{short(h)}</a> : <span className="mono">{short(h)}</span>);
  return (
    <main className="prose wide">
      <h1>A full round, as the chain saw it</h1>
      {live
        ? <p>Recorded on BNB testnet on {data.date}. Every wallet is ours, moved by a script. Fund <a className="mono" href={addressUrl(data.fund)} target="_blank" rel="noreferrer">{short(data.fund)}</a>.</p>
        : <p className="notice">Recorded on {data.date} on a local test chain with Zama’s official mock, so there is no explorer to check it on and the values were not really encrypted. The contracts are the real ones. Gas varies here because the mock stores plain numbers, and a zero is cheaper to store. See the table at the end for the live contracts.</p>}
      {data.note && <p className="notice">{data.note}</p>}
      {data.rounds.map((r) => (
        <section key={r.round}>
          <h2>Round {r.round}</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Member</th><th>Envelope</th><th>Gas</th><th>Give</th><th>Ask</th><th>Paid out</th></tr></thead>
              <tbody>
                {r.envelopes.map((e) => (
                  <tr key={e.tx}>
                    <th className="mono">{short(e.member)}</th><td>{tx(e.tx)}</td><td className="mono">{e.gas.toLocaleString('en-US')}</td>
                    <td className="mono" title={e.give}>{short(e.give)}</td><td className="mono" title={e.ask}>{short(e.ask)}</td><td className="mono" title={e.paid}>{short(e.paid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fine">Then {r.work.length} transactions worked it out, sent by the first wallet, though anyone can send them: {r.work.map((w, i) => <span key={w.tx}>{i > 0 && ', '}{w.what} {tx(w.tx)}</span>)}.</p>
          <details>
            <summary>Who gave and who asked? (the author’s scripted wallets, opened for this demo)</summary>
            <p className="fine">{data.opened.some((o) => o.round === r.round)
              ? 'You cannot tell from the table. Each wallet decrypted its own envelope for this demo:'
              : 'You cannot tell from the table. The wallets asked Zama’s network to decrypt their own envelopes and are still waiting.'}</p>
            <ul>
              {data.opened.filter((o) => o.round === r.round).map((o) => (
                <li key={o.who}><span className="mono">{short(r.envelopes.find((e) => e.who === o.who)!.member)}</span>: gave {o.give} test USDC, asked for {o.ask} test USDC, got {o.paid} test USDC</li>
              ))}
            </ul>
          </details>
        </section>
      ))}
      {data.report && (
        <section>
          <h2>Report after round 3</h2>
          <p>Given in total: {data.report.given} test USDC. Paid out in total: {data.report.paid} test USDC. {live && 'Zama’s testnet was hours behind after these rounds, so this came later.'} The contract checked the signatures: {tx(data.report.tx)}</p>
        </section>
      )}
      <SameTrace />
    </main>
  );
}

const KINDS = ['Gives 50', 'Asks for 40', 'Empty', 'Promises 500, holds 100'];

/** docs/evidence/same-trace-testnet.json: the contents move one place along in each play. */
function SameTrace() {
  const envelopes = trace.rows.filter((r) => r.step.startsWith('envelope'));
  const rest = trace.rows.filter((r) => !r.step.startsWith('envelope'));
  return (
    <section>
      <h2>Does the gas give anyone away?</h2>
      <p>
        We played the same round four times against the live state of BNB testnet, moving the contents one place along each time.
        This was a simulation (<span className="mono">eth_simulateV1</span>), so nothing was sent, but the envelopes were sealed
        by Zama’s testnet and the token and encryption contracts are the live ones.
      </p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Handed in</th>{KINDS.map((k) => <th key={k}>{k}</th>)}</tr></thead>
          <tbody>
            {envelopes.map((r, place) => (
              <tr key={r.step}>
                <th>{['First', 'Second', 'Third', 'Fourth'][place]}</th>
                {KINDS.map((k, kind) => <td key={k} className="mono">{r.gas[(kind - place + 4) % 4]!.toLocaleString('en-US')}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fine">
        Read across a row. The largest gap is {Math.max(...envelopes.map((r) => r.spread))} gas, which comes from random bytes in the proofs:
        a zero byte is cheaper to send. The {rest.length} transactions that work the round out and pay cost {rest.every((r) => r.spread === 0) ? 'exactly the same every time' : `the same to within ${Math.max(...rest.map((r) => r.spread))} gas`},
        and every step wrote logs of the same kind, number and size.
      </p>
    </section>
  );
}
