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
