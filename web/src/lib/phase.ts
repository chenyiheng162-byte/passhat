import { duration } from './format.ts';

/** How long the contract waits after the deadline before envelopes can be sent back (`GRACE`). */
export const GRACE = 7 * 86_400;

/**
 * Would `returnEnvelopes` be accepted now? Only while the round is still open: a fund that is paying, sharing or closed
 * can also show a late round with too few envelopes, and the contract refuses the call there.
 */
export function canReturn(phase: string, envelopes: number, quorum: number, closesAt: number, now: number): boolean {
  return phase === 'Open' && envelopes < quorum && now >= closesAt + GRACE;
}

/**
 * Would `handIn` be accepted now? An open round takes envelopes until its time is up, and after that only while the
 * quorum is still missing.
 */
export function takesEnvelopes(phase: string, envelopes: number, quorum: number, closesAt: number, now: number): boolean {
  return phase === 'Open' && (now < closesAt || envelopes < quorum);
}

/**
 * The round card after the deadline when the quorum is missing. The round goes on taking envelopes, and a week after the
 * deadline anyone can also end it (`returnEnvelopes`), which is how a fund that will never reach its quorum moves on.
 */
export function shortOfQuorum(envelopes: number, quorum: number, closesAt: number, now: number): string {
  const missing = `${quorum - envelopes} more needed`;
  const back = envelopes ? 'send the envelopes back' : 'end the round';
  return now >= closesAt + GRACE
    ? `Time is up, and ${missing}. Anyone can now ${back}. Until someone does, envelopes are still taken.`
    : `Time is up, but ${missing}. It stays open for them, and in ${duration(closesAt + GRACE - now)} anyone can ${back} instead.`;
}
