export const testWalletKey = 'passhat.testWallet';

export function testWalletState(site = window) {
  try {
    return site.localStorage.getItem(testWalletKey) === null ? 'new' : 'saved';
  } catch {
    return 'blocked';
  }
}

export async function copyAddress(address: string, browser = navigator) {
  try {
    await browser.clipboard.writeText(address);
    return 'Address copied';
  } catch {
    return 'Could not copy';
  }
}

type AccountEvents = {
  on?: (event: 'accountsChanged', listener: (accounts: string[]) => void) => void;
  removeListener?: (event: 'accountsChanged', listener: (accounts: string[]) => void) => void;
};

/** Calls `onGone` once the browser wallet's selected account is no longer the connected one. */
export function followAccount(provider: AccountEvents | undefined, address: string, onGone: () => void) {
  const listener = (accounts: string[]) => {
    if (accounts[0]?.toLowerCase() !== address.toLowerCase()) onGone();
  };
  provider?.on?.('accountsChanged', listener);
  return () => provider?.removeListener?.('accountsChanged', listener);
}
