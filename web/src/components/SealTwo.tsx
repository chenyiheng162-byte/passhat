import { useEffect, useState } from 'react';
import type { Address, Hex } from 'viem';

import { deployment, isLocal } from '../lib/chain.ts';
import { fheFor } from '../lib/fhe.ts';
import { short } from '../lib/format.ts';
import { TaskView } from './TaskView.tsx';
import { useTask } from './useTask.ts';

// Proofs are tied to a sender and a contract. Nobody holds this sender's key, so these envelopes can never be used.
const NOBODY: Address = '0x000000000000000000000000000000000000dEaD';
type Sealed = { give: Hex; ask: Hex; proof: Hex };

/** Real encryption for a visitor with no wallet. Nothing goes to the chain. */
export function SealTwo() {
  const [out, setOut] = useState<{ giver?: Sealed; asker?: Sealed }>({});
  const { task, run, running } = useTask();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  const fund = deployment?.demoFund ?? NOBODY;

  const go = () => {
    setOut({});
    void run('seal', [
      ['Load the encryption library (about 8 MB the first time)', async () => void (await fheFor())],
      ['Seal “give 50, ask for 0”', async () => {
        const giver = await (await fheFor()).sealEnvelope(fund, NOBODY, 50_000_000n, 0);
        setOut((o) => ({ ...o, giver }));
      }],
      ['Seal “give 0, ask for 50”', async () => {
        const asker = await (await fheFor()).sealEnvelope(fund, NOBODY, 0n, 50);
        setOut((o) => ({ ...o, asker }));
      }],
    ]);
  };
  const rows = [['Gives 50', out.giver], ['Asks for 50', out.asker]] as const;
  return (
    <section className="split" aria-labelledby="seal-title">
      <div>
        <h2 id="seal-title">Now with real encryption</h2>
        <p>
          Your browser encrypts two opposite envelopes with the Zama Protocol, and Zama’s testnet checks them. Compare what
          comes out. No wallet needed, and nothing goes to the chain.
        </p>
        <button className="secondary" disabled={running} onClick={go}>{running ? `Sealing, ${seconds}s` : 'Seal two real envelopes'}</button>
        <TaskView task={task} />
      </div>
      <div className="pair">
        {rows.map(([label, e]) => (
          <dl key={label} className={e ? 'mono' : 'mono waiting'}>
            <dt>{label}</dt>
            <dd>give&nbsp; {e ? short(e.give) : 'not sealed yet'}</dd>
            <dd>ask&nbsp;&nbsp; {e ? short(e.ask) : 'not sealed yet'}</dd>
            <dd>proof {e ? `${(e.proof.length - 2) / 2} bytes` : 'not sealed yet'}</dd>
          </dl>
        ))}
        {out.giver && out.asker && (
          <p className="fine">
            {isLocal
              ? 'Local test chain: nothing here is really encrypted.'
              : out.giver.proof.length === out.asker.proof.length
                ? 'Same shape, same size. The values are random-looking and differ every time you seal.'
                : 'The proofs differ in size this time. Please report it: they are meant to match.'}
          </p>
        )}
      </div>
    </section>
  );
}
