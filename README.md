# Passhat

**Ask for help without anyone knowing you asked.**

Passhat is a hardship fund for a team, a family or a club, built with the Zama Protocol for BNB Chain. Once a round,
every member hands in an envelope with two encrypted numbers: what they give and what they ask for. Some hold money,
some ask for it, some are empty. From outside they look the same, and so do the transfers that come back.

People in a group often know a fund exists and still do not use it, because asking means being seen to ask. Hiding only
the amount does not fix that. Passhat hides whether you asked at all.

## Try it

Open the [web page](https://chenyiheng162-byte.github.io/passhat/). No wallet needed.

1. **Play a practice round.** You ask for 200 test USDC and get 120 test USDC, because the hat was short. It runs in your tab with invented
   people and the same payout rule as the contract. Then give instead, and see that the others' view stays the same.
2. **Seal your envelope for real.** Your browser encrypts those numbers with the Zama Protocol, and the live fund contract
   on BNB testnet accepts them in a dry run (`eth_call`: nothing is signed, sent or stored). A visitor is not a member, so
   the dry run borrows the address of one of our test members. It also seals the opposite envelope, to compare. The first
   time, the browser downloads about 13 MB in total: the encryption library, plus 4.6 MB of key material from Zama.
   The button shows how far it is.
3. **See two refusals.** Ask Zama to open another member's ask: its access contract says no. Hand in your envelope from
   another member's address: the contract reverts with `InvalidSigner`.

Below that, "Check it on the live network" looks at our example fund on BNB testnet, with no wallet. It reads Zama's
access contract for all 45 numbers in the 15 envelopes (given, asked, paid out): none may be decrypted by the public, and
each one only by the member it belongs to, out of the five. The fund contract may calculate with all of them and
the token contract with the gifts and payouts, but the fund has no function that opens a member's number. Then Zama's network decrypts the two
totals the fund did make public: 365 test USDC given and 330 test USDC paid out over rounds 1 to 3.

## How a round works

1. **Hand in.** `handIn(give, ask, proof)` moves the encrypted gift with `confidentialTransferFrom` and stores the
   encrypted ask, cut to the public limits per round and per season. A gift of zero follows the same path.
2. **Work it out.** Anyone calls `advance()` until the round is done. If the hat covers every ask, all are paid in full.
   If not, the contract finds the highest whole ceiling `L` for which the sum of `min(ask, L)` fits, by binary search on
   ciphertext. `L` is never decrypted.
3. **Pay everyone.** Every envelope gets one ERC-7984 transfer of `min(ask, L)`, which is an encrypted zero for people
   who asked for nothing. Members do not claim, because only people who were owed something would bother to.

Small asks are met first: 100 test USDC in the hat with asks of 20, 90 and 300 test USDC pays 20, 40 and 40 test USDC. This is the uniform rule from
economics. Within a round, asking for a different amount than you need never brings you closer to it; `test/rules.ts`
checks that exhaustively for small cases. The season limit can still make people save an ask for later.

## Where FHE does the work

| Operation | Why it has to be encrypted |
|---|---|
| Sum of capped asks, compared with the hat | Reading any one ask would show who asked |
| Choosing the next ceiling (`FHE.select`) | A public branch would reveal how short the hat is |
| Season limit per member | A public count would show who has been helped before |
| Transfer to everyone | Only the member can tell a zero from a payout |

The round itself never waits for a decryption. Members decrypt their own envelope when they like. The only public
decryption is the report: total given and total paid out, after at least three new finished rounds, with the KMS
signatures checked in the contract.

## Who controls it

Nobody controls the fund: it has no owner and no upgrade. Members and limits are fixed at creation. If a quorum never comes, anyone can
send that round's envelopes back after a week. If more than half the members vote to close, the hat is split equally
when the round ends. A member lets the fund collect from them, so the web app only opens funds made by its own factory.

The token is a different matter. Zama runs the confidential USDC and can upgrade it, pause it or block an address. A
paused token stops the round until it is unpaused. A blocked member is skipped and the money stays in the hat, so one
blocked address cannot lock up everyone else's. We found this by reading the live token: our first version would have
stuck. `npm run simulate:blocked` replays it on live testnet state, with the token's real owner doing the blocking.

## Who can decrypt what

| Value | Who |
|---|---|
| Your gift, ask, payout and season count | You |
| Ceiling | Never decrypted. A member whose ask was cut can tell it from their own payout |
| Hat, running totals | Nobody, unless a report or a closing share reveals them |
| Totals in a report | Everyone, after three new finished rounds |

## Status

Done:

- Deployed to BNB testnet (chain 97): factory [`0x9e42fa03b64bf39ed9b80fffa6c77d98b3a9a4c9`](https://testnet.bscscan.com/address/0x9e42fa03b64bf39ed9b80fffa6c77d98b3a9a4c9), example fund [`0xc7dAdf23022Edd3Abe3C828d4AA7b1AFe71c2E53`](https://testnet.bscscan.com/address/0xc7dAdf23022Edd3Abe3C828d4AA7b1AFe71c2E53).
- Three rounds on that fund with five scripted wallets, all ours: 15 envelopes handed in, and every round was worked out
  and paid on chain. All transactions are listed on the web app's "full round" page and in
  `docs/evidence/progress-97.json`.
- Decryption on the public testnet. Each of the five wallets opened its own envelopes, and the fund's report was
  [asked for](https://testnet.bscscan.com/tx/0xd98cab8a8c1d10261d84d49f8b6d5126c9c7c9ffd5ba46d9b0c9d8c747f78286) and [published](https://testnet.bscscan.com/tx/0x2608ad55efa2cae8f50876ea590db31475ddaaffd1beec960c90b2ea52aaed00): over the three rounds members gave
  **365 test USDC** and **330 test USDC** was paid out, with Zama's signatures checked in the contract. Zama's testnet gateway did not answer
  for several hours after the rounds; decryption went through on 2026-12-25 (UTC). The fund has had 41 transactions from
  members: 15 envelopes, 24 to work the rounds out and pay, 2 for the report.
- One cash-out on the public testnet: a member wallet [asked](https://testnet.bscscan.com/tx/0x49e0ab5230d14ef5f0a9786af7b5eceb996490cf51724223d1da7de07cf2be84) to turn 10 confidential USDC back, Zama decrypted
  the amount, and the wrapper [paid out ordinary test USDC](https://testnet.bscscan.com/tx/0x3306630e2ba12b19f6e8d317c026b706cca3957d3954af211d5115d66697e502). See `docs/evidence/cashout-97.json`.
- Contracts, with tests on Zama's official Hardhat plugin (mock encryption), including 16 members at the highest limit.
- The same round played four times against live BSC testnet state with the contents moved one place along each time: a
  giver, an asker, an empty envelope and someone who promises more than they hold. Handing in differs by at most 48 gas,
  which is random proof bytes; working out and paying cost the same; the logs have the same kind, number and size. See
  `docs/evidence/same-trace-testnet.json` and `npm run compare:testnet`. The local mock cannot show this, because it stores
  plain numbers and a zero costs less to store.
- A whole round played with `eth_simulateV1` against live BSC testnet state, using envelopes that Zama's testnet relayer
  attested and the confidential USDC Zama runs there. Done with 3 members and with the full 16. Nothing was sent. Results are in `docs/evidence/`.
- The same with the token's owner blocking a member halfway: the round finishes, and one payment is skipped.
- Web app: practice round, real encryption with a dry run on the live fund, two refusals, creating and using a fund, reports, cashing out.

Not done:

- Closing a fund has only run on a local chain with mock encryption.
- The web app's wallet buttons (create, hand in, work out, open, report, cash out, close) have been clicked only on a local chain. On the
  public testnet a script did these steps with the same contracts and Zama's SDK.
- No audit. Test tokens only.

## Towards mainnet

Zama's Protocol is open to developers on BNB testnet, with BNB mainnet announced for 2027. What that means here:

- **The contracts need no change.** They pick Zama's addresses by chain id, and BNB mainnet is in the list. In a read-only
  simulation on BNB mainnet the same bytecode deploys, creates a fund, and gets its first encrypted number from Zama's
  coprocessor there (`npm run simulate:mainnet`, `docs/evidence/simulated-mainnet-start.json`). Ordinary USDC stood in for the
  confidential token, and handing in was not part of it: that needs Zama's mainnet relayer.
- **It is cheap to run.** Round 1 on testnet took 10.8 million gas for five members: about 0.95 million for each envelope and 6.1 million
  to work it out and pay. At 0.05 gwei, the price a BNB mainnet node quoted on 2026-12-25, that is about 0.00054 BNB for the whole group. Zama's own fees
  are not in that number.
- **To switch the app over**: deploy the factory with the mainnet confidential USDC, and change the chain in
  `web/src/lib/chain.ts`, `fhe-zama.ts` and `fhe-keys.ts` and the addresses in `web/src/deployments.json`.
- **Before real money**: an audit, the wallet buttons and closing a fund tried on the public testnet, and a first group with low limits.

## Limits

- Member addresses are public, and so is whether each one handed in an envelope. If only people in need turn up, the
  envelopes hide nothing: `quorum` sets the minimum.
- Every member must have held confidential USDC once, and must approve the fund. The contract insists on both, because a
  wallet that never held any would visibly have nothing to give. Its history of ordinary USDC is still public.
- Turning confidential USDC back into ordinary USDC shows the amount and the address.
- A member whose ask is cut learns the ceiling, and so that the hat ran out.
- It cannot stop pressure. Members can prove their own numbers to someone, so someone can demand to see them.
- If the token blocks the fund's own address, the hat is stuck. A blocked member's share of a closing fund stays behind too.
- If all other members share their numbers, a report shows them what the last one put in and took out over those rounds.
- Nobody checks whether a need is real. Limits per round and season cap the damage.
- Asks and payouts are whole tokens. The remainder stays in the hat. After closing, the hat is split in base units (millionths of a token), so less than one base unit per member stays.
- 3 to 16 members. A member who loses their key cannot be replaced; the group would close the fund and start another.
- Privacy depends on Zama's key management network and coprocessors. When its testnet is behind, the app says it is
  waiting and lets you come back; it never shows a guessed value.

## Run it

Node 22.23.4 or newer.

```bash
npm ci && npm --prefix web ci
npm run compile
npm test
npm run web:build && npm run check:pages   # headless Chrome, 1280 and 375 px
CHROME=/path/to/chrome npm run check:pages # if Chrome is not in a usual place (see below)
LIVE=1 npm run check:pages                 # also seals, tries both refusals and checks the example fund on testnet (read-only, a few minutes)
npm run check:web                          # clicks a member's whole path on a local chain
npm run simulate:testnet                   # read-only, against live BSC testnet
npm run simulate:blocked                   # the same, with one member blocked by the token
npm run simulate:mainnet                   # read-only: do the contracts start on BNB mainnet?
npm run compare:testnet                    # read-only; 16 envelopes, 10 to 20 minutes
```

`check:pages` and `check:web` look for Chrome in the usual places (including Playwright's cache under
`~/.cache/ms-playwright`); set `CHROME=/path/to/chrome` to point at a specific binary. Running as root adds
`--no-sandbox` automatically (`CHROME_NO_SANDBOX=1` forces it for other users). If Chrome fails to start, the
error includes what Chrome printed.

Local app: `npm run chain`, then in another terminal `npm run deploy:local`, `npm run demo:local`, `npm run web:local`.

Testnet: `node scripts/wallets.mjs` makes throwaway wallets in the git-ignored `.secrets/`. Fund them with tBNB, then run
`npm run deploy:testnet` and `npm run demo:testnet`. The second one can be stopped and run again, which matters when
decryption is slow.

## Use of AI

An AI assistant (Claude) wrote most of the code, tests and text, under the direction of the submitter. Some web and
script plumbing (wallet connection, FHE client setup, headless browser driver) is reused from our earlier project Sotto.

MIT license. See `NOTICE.md` for third-party code.
