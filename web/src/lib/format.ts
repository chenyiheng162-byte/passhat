import { formatUnits, parseUnits } from 'viem';

export const USDC_DECIMALS = 6;

export function usd(v: bigint): string {
  // Group the whole part as text. A floating-point conversion can lose millionths.
  const [whole, fraction = ''] = formatUnits(v, USDC_DECIMALS).split('.');
  return `${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction.padEnd(2, '0')}`;
}

/** What a finished unwrap did. The token does not revert when asked for more than the holder has: it moves 0. */
export const cashedOut = (moved: bigint) => moved === 0n
  ? 'Nothing was turned into USDC: that request was for more than your confidential balance, so nothing was taken from it.'
  : `${usd(moved)} ordinary USDC was sent to your wallet.`;
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** A comma or space counts only as a thousands separator: "1,5" must be refused, not read as 15, and "0,500" not as 500. */
export function parseUsd(text: string): bigint | undefined {
  const typed = text.trim();
  if (!/^(\d+|[1-9]\d{0,2}(,\d{3})+|[1-9]\d{0,2}( \d{3})+)(\.\d{1,6})?$/.test(typed)) return undefined;
  // Both give and unwrap are sealed as euint64, in millionths of a token.
  const units = parseUnits(typed.replace(/[, ]/g, ''), USDC_DECIMALS);
  return units < (1n << 64n) ? units : undefined;
}

export function duration(seconds: number): string {
  if (seconds <= 0) return '0s';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/** Did a service fail to answer, as opposed to a contract or a wallet saying no? Names the one that did, if it can. */
function offline(error: unknown): string | undefined {
  const parts: string[] = [];
  for (let e = error as { message?: string; cause?: unknown } | undefined, n = 0; e && n < 6; e = e.cause as typeof e, n++) parts.push(e.message ?? '');
  const all = parts.join('\n');
  if (!/failed to fetch|fetch \S+ failed|load failed|networkerror|http request failed|http error|request took too long/i.test(all)) return undefined;
  return /publicnode|bnbchain/i.test(all) ? 'BNB testnet’s public node' : /zama|status: \d/i.test(all) ? 'Zama’s testnet' : 'The testnet';
}

export function errorText(error: unknown): string {
  const e = error as { shortMessage?: string; message?: string; code?: number; cause?: { code?: number } };
  if (e.code === 4001 || e.cause?.code === 4001) return 'You declined the request in your wallet. Nothing was sent.';
  const text = e.shortMessage ?? e.message ?? String(error);
  if (/insufficient funds|exceeds the balance/i.test(text)) {
    return 'This wallet has no tBNB for gas. Get some from a BSC testnet faucet (docs.bnbchain.org lists them), then try again.';
  }
  const silent = offline(error);
  if (silent) return `${silent} is not answering right now, or your connection dropped. Press the button again in a minute.`;
  return text.split('\n')[0]!.slice(0, 280);
}
