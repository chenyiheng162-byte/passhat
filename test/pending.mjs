// A resumed demo must not forget a transaction just because the node could not be asked about it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TransactionNotFoundError } from 'viem';

import { wasSent } from '../scripts/lib.mjs';

const hash = `0x${'11'.repeat(32)}`;
const client = (getTransaction) => ({ getTransaction });

test('wasSent is true for a known transaction and false for an unknown one', async () => {
  assert.equal(await wasSent(hash, client(async () => ({ hash }))), true);
  assert.equal(await wasSent(hash, client(async () => { throw new TransactionNotFoundError({ hash }); })), false);
});

test('a node error is not read as "never sent"', async () => {
  await assert.rejects(wasSent(hash, client(async () => { throw new Error('fetch failed'); })), /fetch failed/);
});
