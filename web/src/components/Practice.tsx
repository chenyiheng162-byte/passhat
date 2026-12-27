import { useEffect, useState } from 'react';

import { warmUp } from '../lib/fhe.ts';
import { ceiling, payouts, wholeAmount } from '../lib/rules.ts';

const MAX = 500;
/** The most one member can ask for per round in the live example fund, which the sealed dry run is tried on. */
const MAX_ASK = 300;
/** The other five, invented for the practice round. */
const OTHERS = [
  { name: 'Omar', give: 90, ask: 0 },
  { name: 'Priya', give: 0, ask: 60 },
  { name: 'Jonas', give: 60, ask: 0 },
  { name: 'Lucía', give: 0, ask: 0 },
  { name: 'Tomek', give: 30, ask: 0 },
];
type Choice = 'ask' | 'give' | 'empty';
export type Envelope = { give: number; ask: number };
export const FIRST: Envelope = { give: 0, ask: 200 };

/** `onChange` hands the visitor's envelope to the real encryption below. */
export function Practice({ onChange }: { onChange: (envelope: Envelope) => void }) {
  const [choice, setChoice] = useState<Choice>('ask');
  const [amount, setAmount] = useState(FIRST.ask);
  const [stage, setStage] = useState<'fill' | 'handed' | 'paid'>('fill');
  const [peek, setPeek] = useState(false);

  const max = choice === 'ask' ? MAX_ASK : MAX;
  const value = wholeAmount(amount, max);
  const you = { name: 'You', give: choice === 'give' ? value : 0, ask: choice === 'ask' ? value : 0 };
  useEffect(() => onChange({ give: you.give, ask: you.ask }), [onChange, you.give, you.ask]);
  const people = [OTHERS[0]!, OTHERS[1]!, you, OTHERS[2]!, OTHERS[3]!, OTHERS[4]!];
  const hat = people.reduce((s, p) => s + p.give, 0);
  const asks = people.map((p) => p.ask);
  const paid = payouts(asks, hat, MAX_ASK);
  const yours = paid[2]!;
  const short = asks.reduce((a, b) => a + b, 0) > hat;
  const pick = (c: Choice) => { setChoice(c); setAmount(c === 'ask' ? FIRST.ask : 40); setStage('fill'); setPeek(false); };

  return (
    <section className="practice" aria-labelledby="practice-title">
      <div className="practice-head">
        <h2 id="practice-title">Try a round</h2>
        <p className="fine">Practice, in this tab, with invented people: no wallet, no chain, no encryption yet. Same payout rule as the contract.</p>
      </div>
      <div className="practice-body">
        <form className="slip" onSubmit={(e) => { e.preventDefault(); void warmUp(); setStage(stage === 'fill' ? 'handed' : 'paid'); }}>
          <p className="slip-title">Your envelope this month</p>
          <div className="segmented" role="radiogroup" aria-label="What goes in">
            {([['ask', 'Ask for help'], ['give', 'Put money in'], ['empty', 'Leave it empty']] as const).map(([c, label]) => (
              <label key={c} className={choice === c ? 'on' : ''}>
                <input type="radio" name="choice" checked={choice === c} onChange={() => pick(c)} />{label}
              </label>
            ))}
          </div>
          {choice !== 'empty' && (
            <label htmlFor="practice-amount">
              {choice === 'ask' ? `How much do you need? (whole test USDC, up to ${MAX_ASK})` : 'How much do you give? (whole test USDC)'}
              <input
                id="practice-amount" type="number" min={0} max={max} step={1} value={Number.isNaN(amount) ? '' : amount}
                onChange={(e) => { setAmount(e.target.valueAsNumber); setStage('fill'); setPeek(false); }}
                onBlur={() => setAmount(value)}
              />
            </label>
          )}
          {stage === 'fill' && <button>Seal and hand in</button>}
          {stage === 'handed' && <button>Pass the hat</button>}
          {stage === 'paid' && (
            <div className="answer" role="status">
              <b>{yours > 0 ? `You received ${yours} test USDC.` : 'You received a sealed 0 test USDC.'}</b>{' '}
              {choice === 'ask' && yours < value && `The hat held ${hat} test USDC, less than everyone asked for. Smaller asks are met first.`}
              {choice === 'ask' && yours === value && yours > 0 && 'That is all you asked for, and nobody knows you asked.'}
              {choice === 'give' && 'Everyone gets a transfer, so yours looks like everyone else’s.'}
              {choice === 'empty' && 'Your empty envelope helped too: it hides the people who asked.'}
              {choice === 'ask' && value === FIRST.ask && <> <a href="#/run">Round 1 on BNB testnet</a> had the same gifts and asks, and paid {yours} test USDC too.</>}
            </div>
          )}
          {stage === 'paid' && (
            <button type="button" onClick={() => {
              const title = document.getElementById('seal-title');
              title?.focus({ preventScroll: true });
              title?.scrollIntoView({ behavior: 'smooth' });
            }}>Next: seal it for real</button>
          )}
        </form>

        <div className="seen">
          <p className="slip-title">{peek ? 'Inside the envelopes' : 'What everyone else can see'}</p>
          <ul className={peek ? 'row-of-envelopes open' : 'row-of-envelopes'}>
            {people.map((p, i) => {
              const inHand = p !== you || stage !== 'fill';
              return (
                <li key={p.name} className={inHand ? 'in' : ''}>
                  <EnvelopeIcon open={peek} />
                  <b>{p.name}</b>
                  {!peek && <span>{!inHand ? 'not yet' : stage === 'paid' ? 'handed in, got a transfer' : 'handed in'}</span>}
                  {peek && <span>{p.give ? `gave ${p.give} test USDC` : p.ask ? `asked ${p.ask} test USDC, got ${paid[i]} test USDC` : 'empty'}</span>}
                </li>
              );
            })}
          </ul>
          {!peek && (
            <p className="fine">
              {stage === 'paid'
                ? 'Six envelopes in, six transfers out, and no amounts. Change what is in yours and try again: this side stays the same.'
                : 'Every envelope holds two numbers, one to give and one to ask. In a real fund both are encrypted, so they all look alike.'}
            </p>
          )}
          {peek && (
            <p className="fine">
              The hat held {hat} test USDC. {short
                ? `Asks came to ${asks.reduce((a, b) => a + b, 0)} test USDC, so everyone was met up to a ceiling of ${ceiling(asks, hat, MAX_ASK)} test USDC.`
                : 'That covered every ask, and the rest waits for next month.'} In a real fund nobody can open this view.
            </p>
          )}
          {stage === 'paid' && (
            <button className="secondary" onClick={() => setPeek(!peek)}>{peek ? 'Close the envelopes' : 'Peek inside (practice only)'}</button>
          )}
        </div>
      </div>
    </section>
  );
}

export function EnvelopeIcon({ open }: { open?: boolean }) {
  return (
    <svg viewBox="0 0 64 44" aria-hidden="true" className="envelope">
      <rect x="1" y="1" width="62" height="42" rx="3" />
      <path d={open ? 'M1 4 32 -14 63 4M1 42 26 20h12l25 22' : 'M1 4l31 22L63 4M1 42l23-22M63 42 40 20'} />
    </svg>
  );
}
