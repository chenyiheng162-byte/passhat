// The payout rule of contracts/Passhat.sol in plain numbers. The practice round in the web app runs this, and
// test/rules.ts checks it against the contract and against a slow, obvious version.

/** The highest whole-number ceiling at which every min(ask, ceiling) still fits in the hat. */
export function ceiling(asks: number[], hat: number, maxAsk: number): number {
  let level = 0;
  for (let bit = Math.floor(Math.log2(maxAsk)); bit >= 0; bit--) {
    const candidate = level + 2 ** bit;
    if (asks.reduce((sum, a) => sum + Math.min(a, candidate), 0) <= hat) level = candidate;
  }
  return level;
}

export function payouts(asks: number[], hat: number, maxAsk: number): number[] {
  const cut = asks.map((a) => Math.min(a, maxAsk));
  const level = ceiling(cut, hat, maxAsk);
  return cut.map((a) => Math.min(a, level));
}

/** The practice amount as the contract would take it: whole tokens, 0..max. NaN (empty box) is 0. */
export function wholeAmount(amount: number, max: number): number {
  return Math.min(max, Math.max(0, Math.floor(amount) || 0));
}

/** Is a sealed envelope still the one the visitor has filled in? If not, its result is stale. */
export function sameEnvelope(a: { give: number; ask: number }, b: { give: number; ask: number }): boolean {
  return a.give === b.give && a.ask === b.ask;
}
