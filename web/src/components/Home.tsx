import { useState } from 'react';

import { deployment, isLocal } from '../lib/chain.ts';
import { CheckLive } from './CheckLive.tsx';
import { FIRST, Practice } from './Practice.tsx';
import { SealYours } from './SealYours.tsx';

export function Home() {
  const [envelope, setEnvelope] = useState(FIRST);
  return (
    <main>
      <header className="hero">
        <h1>Ask for help without anyone knowing you asked.</h1>
        <p className="lead">
          Passhat is a hardship fund for a team, a family or a club. Once a round, everyone hands in an envelope that looks the
          same. Some hold money, some ask for money, some are empty. The contract adds them up without opening them.
        </p>
        <p className="notice">
          Before you start: this runs on BNB testnet with test tokens only, and it has not been audited. Looking around
          needs no wallet; creating or joining a fund does. Member addresses and who handed in an envelope are public —
          what stays hidden is each amount and whether someone asked for help. That privacy rests on Zama’s
          key-management network and coprocessors not colluding to decrypt.
        </p>
      </header>
      <Practice onChange={setEnvelope} />
      <SealYours envelope={envelope} />
      {!isLocal && deployment?.demoFund && <CheckLive fund={deployment.demoFund} />}
      <section className="split">
        <div>
          <h2>Use it with your group</h2>
          <p>Three to sixteen people. The members and limits are fixed when the fund is created, and nobody can withdraw the hat, not even the person who set it up.</p>
        </div>
        <div className="actions">
          {deployment
            ? <><a className="button" href="#/new">Start a fund</a>{deployment.demoFund && <a href={`#/fund/${deployment.demoFund}`}>Look at an example fund</a>}</>
            : <p className="notice">Not deployed to BNB testnet yet, so funds cannot be created from this page. The practice round and the real encryption above work.</p>}
          <a href="#/run">See a full round, transaction by transaction</a>
        </div>
      </section>
    </main>
  );
}
