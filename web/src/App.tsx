import { useEffect, useState } from 'react';
import { isAddress } from 'viem';

import { deployment, isLocal } from './lib/chain.ts';
import type { Connected } from './lib/wallet.ts';
import { FundPage } from './components/FundPage.tsx';
import { Home } from './components/Home.tsx';
import { How } from './components/How.tsx';
import { NewFund } from './components/NewFund.tsx';
import { Run } from './components/Run.tsx';
import { WalletButton } from './components/WalletButton.tsx';

export function App() {
  const [hash, setHash] = useState(location.hash);
  const [wallet, setWallet] = useState<Connected>();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const go = () => { setHash(location.hash); scrollTo(0, 0); };
    addEventListener('hashchange', go);
    return () => removeEventListener('hashchange', go);
  }, []);
  const [page = '', arg = ''] = hash.replace(/^#\/?/, '').split('/');
  const connect = () => setOpen(true);
  const link = (to: string, text: string) => <a href={`#/${to}`} aria-current={page === to ? 'page' : undefined}>{text}</a>;
  return (
    <>
      <header className="top">
        <a className="mark" href="#/">
          <svg viewBox="0 0 32 24" aria-hidden="true"><path d="M7 16C7 6 9 3 16 3s9 3 9 13z" /><path className="band" d="M7 12h18v4H7z" /><path d="M1 16h30c0 4-6 6-15 6S1 20 1 16z" /></svg>
          Passhat
        </a>
        <nav>{link('how', 'How it works')}{link('run', 'A full round')}{deployment && link('new', 'Start a fund')}</nav>
        {deployment && <WalletButton wallet={wallet} open={open} setOpen={setOpen} onChange={setWallet} />}
      </header>
      {page === 'how' ? <How />
        : page === 'run' ? <Run />
          : page === 'new' ? <NewFund wallet={wallet} connect={connect} />
            : page === 'fund' && isAddress(arg) && deployment ? <FundPage key={arg} address={arg} wallet={wallet} connect={connect} />
              : <Home />}
      <footer>
        {isLocal ? 'Local test chain with mock encryption.' : 'BNB testnet, test tokens only. Not audited.'} Encryption by the Zama Protocol.
      </footer>
    </>
  );
}
