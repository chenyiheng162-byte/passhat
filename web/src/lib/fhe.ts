import { createWalletClient, http, type WalletClient } from 'viem';

import { chain, isLocal, publicClient, rpcUrl } from './chain.ts';
import type { Fhe } from './fhe-types.ts';

const cache = new Map<string, Promise<Fhe>>();

/** Starts the downloads sealing needs, so they are there by the time the visitor gets to it. */
export async function warmUp(): Promise<void> {
  if (isLocal) return;
  await (await import('./fhe-keys.ts')).loadKeys();
}
export async function warmUpPercent(): Promise<number> {
  return isLocal ? 100 : (await import('./fhe-keys.ts')).keysPercent();
}

/** One FHE client per account, created on first use because it pulls in several MB of WASM. */
export function fheFor(wallet?: WalletClient): Promise<Fhe> {
  const key = wallet?.account?.address ?? 'public';
  let fhe = cache.get(key);
  if (!fhe) {
    fhe = create(wallet);
    fhe.catch(() => cache.delete(key));
    cache.set(key, fhe);
  }
  return fhe;
}

/** Drops the client that has no account, so that the next try starts afresh. */
export function forgetPublic() {
  void cache.get('public')?.then((fhe) => fhe.dispose()).catch(() => undefined);
  cache.delete('public');
}

async function create(wallet?: WalletClient): Promise<Fhe> {
  if (import.meta.env.DEV && isLocal) {
    const { createLocalFhe } = await import('./fhe-local.ts');
    return createLocalFhe(publicClient as never, wallet);
  }
  const [{ createZamaFhe }, { MemoryStorage }, { web }] = await Promise.all([
    import('./fhe-zama.ts'),
    import('@zama-fhe/sdk'),
    import('@zama-fhe/sdk/web'),
  ]);
  // Permits and their transport keys stay in memory: closing the tab forgets them.
  // The SDK always wants a wallet client. Public decryption works with one that has no account.
  const signer = wallet ?? createWalletClient({ chain, transport: http(rpcUrl) });
  return createZamaFhe({
    rpc: rpcUrl, publicClient: publicClient as never, wallet: signer, storage: new MemoryStorage(), relayer: web(),
  });
}
