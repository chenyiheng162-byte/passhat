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

/** Plain words for the fund's own refusals. viem's short message only says that the call "reverted". */
const REFUSALS: Record<string, string> = {
  AlreadyHanded: 'This address has already handed in an envelope this round.',
  AlreadyVoted: 'This address has already voted.',
  BadMember: 'The contract refused one of the member addresses.',
  BadTerms: 'The contract refused these limits. Check the number of members and the amounts.',
  NeverHeldToken: 'This wallet has never held confidential USDC. Get some first, or everyone could see you had nothing to give.',
  NoReport: 'No report is waiting. Someone else may have published it already.',
  NotMember: 'This wallet is not a member of this fund.',
  NotYet: 'Not yet: the contract is still waiting for the deadline to pass or for more envelopes.',
  QuorumReached: 'Enough envelopes are in now, so this round is worked out, not sent back.',
  ReportTooSoon: 'A new report needs three more finished rounds than the last one.',
  RoundOver: 'This round is over: its time is up and enough envelopes are in. Work it out, then hand in for the next one.',
  WrongPhase: 'The fund has moved on to another stage, perhaps because someone else pressed first. Wait a few seconds for the page to update.',
};

/** The name of the contract's custom error behind `error`, if there is one. */
function refusal(error: unknown): string | undefined {
  for (let e = error as { data?: { errorName?: string }; cause?: unknown } | undefined, n = 0; e && n < 6; e = e.cause as typeof e, n++) {
    const name = e.data?.errorName;
    if (name && Object.hasOwn(REFUSALS, name)) return REFUSALS[name];
  }
  return undefined;
}

export function errorText(error: unknown): string {
  const e = error as { shortMessage?: string; message?: string; code?: number; cause?: { code?: number } };
  if (e.code === 4001 || e.cause?.code === 4001) return 'You declined the request in your wallet. Nothing was sent.';
  const refused = refusal(error);
  if (refused) return refused;
  const text = e.shortMessage ?? e.message ?? String(error);
  if (/insufficient funds|exceeds the balance/i.test(text)) {
    return 'This wallet has no tBNB for gas. Get some from a BSC testnet faucet (docs.bnbchain.org lists them), then try again.';
  }
  const silent = offline(error);
  if (silent) return `${silent} is not answering right now, or your connection dropped. Press the button again in a minute.`;
  return text.split('\n')[0]!.slice(0, 280);
}
