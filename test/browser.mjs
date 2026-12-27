// Unit tests for finding Chrome (scripts/browser.mjs): check:pages must work on a plain Linux box,
// in a root container, and with Playwright's Chromium cache, not only where /usr/bin/google-chrome exists.
// Run with: node --test test/browser.mjs  (also part of `npm test`, which CI runs)
import assert from 'node:assert/strict';
import test from 'node:test';

import { chromeArgs, chromeCandidates, findChrome } from '../scripts/browser.mjs';

test('CHROME= wins over every detected path', () => {
  assert.deepEqual(chromeCandidates({ env: { CHROME: '/opt/my/chrome' } }), ['/opt/my/chrome']);
  assert.equal(findChrome({ env: { CHROME: '/opt/my/chrome' }, exists: () => true }), '/opt/my/chrome');
});

test('Linux system paths are probed', () => {
  const found = findChrome({
    env: {}, home: '/home/nobody', readdir: () => { throw new Error('no cache'); },
    exists: (path) => path === '/usr/bin/chromium-browser',
  });
  assert.equal(found, '/usr/bin/chromium-browser');
});

test('Playwright cache is probed, newest build first', () => {
  const home = '/home/tester';
  const readdir = (root) => {
    if (root === `${home}/.cache/ms-playwright`) return ['chromium-1140', 'chromium-1200', 'ffmpeg-1011'];
    throw new Error('missing');
  };
  const candidates = chromeCandidates({ env: {}, home, readdir });
  const playwright = candidates.filter((path) => path.includes('ms-playwright'));
  assert.equal(playwright[0], `${home}/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome`);
  const found = findChrome({
    env: {}, home, readdir,
    exists: (path) => path === `${home}/.cache/ms-playwright/chromium-1140/chrome-linux64/chrome`,
  });
  assert.equal(found, `${home}/.cache/ms-playwright/chromium-1140/chrome-linux64/chrome`);
});

test('no Chrome anywhere gives undefined, so the caller can say how to set CHROME=', () => {
  assert.equal(findChrome({ env: {}, home: '/home/nobody', readdir: () => [], exists: () => false }), undefined);
});

test('root gets --no-sandbox, a normal user does not, CHROME_NO_SANDBOX=1 forces it', () => {
  assert.ok(chromeArgs({ env: {}, uid: 0 }).includes('--no-sandbox'));
  assert.ok(!chromeArgs({ env: {}, uid: 1000 }).includes('--no-sandbox'));
  assert.ok(chromeArgs({ env: { CHROME_NO_SANDBOX: '1' }, uid: 1000 }).includes('--no-sandbox'));
});

test('a blocked storage getter or read leaves browsing and browser wallets available', async () => {
  const { testWalletState } = await import('../web/src/lib/wallet-browser.ts');
  const denied = () => { throw new Error('Site storage disabled'); };
  assert.equal(testWalletState({ get localStorage() { return denied(); } }), 'blocked');
  assert.equal(testWalletState({ localStorage: { getItem: denied } }), 'blocked');
  const site = (value) => ({ localStorage: { getItem: (key) => key === 'passhat.testWallet' ? value : null } });
  assert.equal(testWalletState(site(null)), 'new');
  assert.equal(testWalletState(site('present')), 'saved');
});

test('copying the address reports missing, blocked and working clipboards', async () => {
  const { copyAddress } = await import('../web/src/lib/wallet-browser.ts');
  const denied = () => { throw new Error('Clipboard disabled'); };
  assert.equal(await copyAddress('address', {}), 'Could not copy');
  assert.equal(await copyAddress('address', { get clipboard() { return denied(); } }), 'Could not copy');
  assert.equal(await copyAddress('address', { clipboard: { writeText: async () => denied() } }), 'Could not copy');
  const copied = [];
  assert.equal(await copyAddress('address', { clipboard: { writeText: async (s) => copied.push(s) } }), 'Address copied');
  assert.deepEqual(copied, ['address']);
});

test('switching or removing the account in the wallet is noticed, and the listener is removed', async () => {
  const { followAccount } = await import('../web/src/lib/wallet-browser.ts');
  const listeners = new Set();
  const provider = { on: (_, f) => listeners.add(f), removeListener: (_, f) => listeners.delete(f) };
  const emit = (accounts) => listeners.forEach((f) => f(accounts));
  let gone = 0;
  const stop = followAccount(provider, '0xAbC', () => gone++);
  emit(['0xabc']); // same account, other capitals
  assert.equal(gone, 0);
  emit(['0xdef']);
  emit([]);
  assert.equal(gone, 2);
  stop();
  assert.equal(listeners.size, 0);
  followAccount(undefined, '0xabc', () => gone++)(); // the test wallet has no provider
});
