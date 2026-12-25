// Zama's public key and proof parameters, about 4.6 MB from its own storage. The SDK fetches them when it first seals,
// which is most of the wait on a slow line. Fetching them while the visitor plays the practice round puts them in the
// browser's cache, where the SDK finds them.
import { bscTestnet } from '@zama-fhe/sdk/chains';

type KeyUrl = { response: { fheKeyInfo: { fhePublicKey: { urls: string[] } }[]; crs: Record<string, { urls: string[] }> } };
let started: Promise<void> | undefined;
let share = 0;
const relayer = bscTestnet.relayerUrl.replace(/\/v\d+\/?$/, '').replace(/\/$/, '');

/** Percent of the download that has arrived. */
export const keysPercent = () => Math.floor(share * 100);

/** Never rejects: if this fails, the SDK fetches them itself and reports what went wrong. */
export function loadKeys(): Promise<void> {
  started ??= download().catch((error) => {
    console.info('Could not fetch Zama’s key early:', error);
    started = undefined;
  });
  return started;
}

async function download() {
  // Gives up when nothing has arrived for a while, not after a fixed time: a slow line is fine, a dead one is not.
  const quiet = new AbortController();
  let timer = 0;
  const alive = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => quiet.abort(new Error('nothing arrived for 30 seconds')), 30_000);
  };
  alive();
  try {
    await fetchAll(quiet.signal, alive);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAll(signal: AbortSignal, alive: () => void) {
  const { response } = await (await fetch(`${relayer}/v2/keyurl`, { signal })).json() as KeyUrl;
  const urls = [response.fheKeyInfo[0]!.fhePublicKey.urls[0]!, ...Object.values(response.crs).map((c) => c.urls[0]!)];
  const files = await Promise.all(urls.map((url) => fetch(url, { signal })));
  const total = files.reduce((sum, f) => sum + Number(f.headers.get('content-length') ?? 0), 0);
  let got = 0;
  await Promise.all(files.map(async (file) => {
    if (!file.ok || !file.body) throw new Error(`Zama’s storage answered ${file.status}`);
    const reader = file.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      alive();
      got += part.value.length;
      if (total) share = Math.min(1, got / total);
    }
  }));
}
