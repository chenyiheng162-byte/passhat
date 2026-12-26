/** How long the contract waits after the deadline before envelopes can be sent back (`GRACE`). */
export const GRACE = 7 * 86_400;

/**
 * Would `returnEnvelopes` be accepted now? Only while the round is still open: a fund that is paying, sharing or closed
 * can also show a late round with too few envelopes, and the contract refuses the call there.
 */
export function canReturn(phase: string, envelopes: number, quorum: number, closesAt: number, now: number): boolean {
  return phase === 'Open' && envelopes < quorum && now >= closesAt + GRACE;
}
