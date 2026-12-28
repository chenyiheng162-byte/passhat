/**
 * Wait until a transaction of ours is mined, and throw unless it did what was asked. For a transaction cancelled or
 * swapped out in the wallet, viem answers with the other one's receipt, which reads as success. Only a speed-up is still ours.
 */
export async function mined(
  client: { waitForTransactionReceipt: (args: never) => Promise<{ status: string }> },
  hash: `0x${string}`,
): Promise<void> {
  let other = false;
  const receipt = await client.waitForTransactionReceipt({
    hash,
    timeout: 180_000,
    onReplaced: (r: { reason: string }) => { other = r.reason !== 'repriced'; },
  } as never);
  if (other) throw new Error('The transaction was cancelled or replaced in your wallet, so this step was not done.');
  if (receipt.status !== 'success') throw new Error('The transaction was mined but reverted.');
}
