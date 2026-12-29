/**
 * Read, and read again if the node does not answer. Between the transactions of one step, a single dropped
 * answer must not end the step, least of all after the last transaction is already on chain.
 */
export async function again<T>(read: () => Promise<T>, tries = 4, pause = 2000): Promise<T> {
  for (let left = tries; ; ) {
    try {
      return await read();
    } catch (error) {
      if (--left <= 0) throw error;
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
}
