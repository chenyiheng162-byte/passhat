/**
 * Wait until a transaction of ours is mined, and throw unless it did what was asked. For a transaction cancelled or
 * swapped out in the wallet, viem answers with the other one's receipt, which reads as success. Only a speed-up is still ours.
 * Returns the hash that was mined, which after a speed-up is not the one that was sent.
 */
export async function mined(
  client: { waitForTransactionReceipt: (args: never) => Promise<{ status: string; transactionHash: `0x${string}` }> },
  hash: `0x${string}`,
): Promise<`0x${string}`> {
  let other = false;
  const receipt = await client.waitForTransactionReceipt({
    hash,
    timeout: 180_000,
    onReplaced: (r: { reason: string }) => { other = r.reason !== 'repriced'; },
  } as never);
  if (other) throw new Error('The transaction was cancelled or replaced in your wallet, so this step was not done.');
  if (receipt.status !== 'success') throw new Error('The transaction was mined but reverted.');
  return receipt.transactionHash;
}
