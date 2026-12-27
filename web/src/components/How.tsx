export function How() {
  return (
    <main className="prose">
      <h1>How it works</h1>
      <ol className="steps">
        <li><b>Everyone hands in one envelope.</b> It holds two encrypted numbers: what you give and what you ask for. The transaction has the same shape and cost whichever you fill in (<a href="#/run">measured here</a>).</li>
        <li><b>The contract works on the ciphertext.</b> If the hat covers every ask, all are paid in full. If it does not, the contract searches for the highest ceiling the hat can afford, and pays each ask up to that ceiling. Nobody ever decrypts the ceiling.</li>
        <li><b>Everyone gets a transfer.</b> Givers and empty envelopes receive an encrypted zero, so being paid does not single you out.</li>
      </ol>
      <h2>Why the ceiling is fair</h2>
      <p>With 100 test USDC in the hat and asks of 20, 90 and 300 test USDC, the payouts are 20, 40 and 40 test USDC. The smallest need is met in full. Asking for more than you need can never bring you closer to what you need, so there is no reason to inflate.</p>
      <h2>Who can see what</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th></th><th>You</th><th>Other members</th><th>The public</th></tr></thead>
          <tbody>
            <tr><th>What you gave, asked and got</th><td>Yes</td><td>No</td><td>No</td></tr>
            <tr><th>How much is in the hat</th><td>Through reports, or your share at closing</td><td>Through reports, or their share at closing</td><td>Through reports</td></tr>
            <tr><th>That you handed in an envelope</th><td>Yes</td><td>Yes</td><td>Yes</td></tr>
            <tr><th>Who the members are</th><td>Addresses</td><td>Addresses</td><td>Addresses</td></tr>
          </tbody>
        </table>
      </div>
      <p>After three finished rounds, anyone can ask for a report: total given and total paid out, signed by Zama’s key network and checked by the contract. It never covers fewer than three new rounds.</p>
      <h2>What it does not protect</h2>
      <ul>
        <li>Turning confidential dollars back into ordinary ones shows the amount and your address. Do it later, in a round number, or pay with them directly.</li>
        <li>If your ask is only partly met, you learn that the hat ran out and at what ceiling.</li>
        <li>In a group of three, the other two can guess well. The more members who hand in every round, the better it hides you.</li>
        <li>If everyone else compares notes, a report can show them your part of the total.</li>
        <li>It cannot stop pressure. You can always show someone your own numbers, so someone can demand to see them.</li>
        <li>The confidential USDC belongs to Zama, who can upgrade it, pause it or block an address. If it blocks a member, the round goes on without them and their payout stays in the hat.</li>
        <li>Nobody checks whether a need is real. The limits per round and season cap what one person can take.</li>
        <li>Privacy rests on Zama’s key network not colluding to decrypt. This contract has not been audited. Use test tokens.</li>
      </ul>
      <h2>Running a round: who presses what, and who pays the gas</h2>
      <ul>
        <li><b>Handing in:</b> each member sends their own envelope and pays that transaction’s gas.</li>
        <li><b>Working it out:</b> after the deadline, anyone — member or not — calls <span className="mono">advance()</span> again and again until the round is paid. The fund page’s “Work it out” button does this, one wallet request per step. Whoever sends each <span className="mono">advance()</span> pays its gas; the hat does not reimburse them, so a group should agree beforehand who drives a round, or take turns.</li>
        <li><b>What it cost in the example:</b> round 1 for five members took 10.8 million gas in total on BNB testnet (about 0.95 million per envelope, and 6.1 million to work it out and pay). Across the example fund’s three rounds, working out and paying took 24 transactions in total. Bigger groups and higher limits mean more steps.</li>
        <li><b>Members are fixed:</b> a fund has 3 to 16 members, chosen when it is created, and nobody can be added, removed or replaced. A member who loses their key cannot hand in or open their numbers; the group’s way out is to vote to close the fund and start another. The split happens when the current round ends; if the round can no longer reach its quorum, anyone can end it a week after its deadline.</li>
        <li><b>Whole tokens only:</b> asks and payouts are whole test USDC in a round, and any remainder stays in the hat for later rounds. When a fund closes, the hat is split into equal shares down to the millionth of a test USDC, so a share can have a fraction and the division leaves less than 0.000001 test USDC per member behind.</li>
      </ul>
      <h2>Could it run on mainnet?</h2>
      <p>The contracts need no change: in a read-only simulation the same bytecode starts a fund on BNB mainnet, using Zama’s contracts there. A round for five members took 10.8 million gas on testnet, about 0.00054 BNB at 0.05 gwei, without Zama’s own fees. Still missing before real money: Zama opening its BNB mainnet, a confidential dollar there, and an audit.</p>
    </main>
  );
}
