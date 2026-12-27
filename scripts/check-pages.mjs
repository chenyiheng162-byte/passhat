// Opens the built web app (or a published copy: node scripts/check-pages.mjs https://...) in headless Chrome at desktop
// and phone width, plays the practice round, and checks that the other pages render. LIVE=1 also seals the
// visitor's envelope with Zama's testnet, tries it on the live example fund, provokes both refusals, reads who may
// decrypt the example fund's envelopes, and has Zama open its two totals. The first seal downloads 4.6 MB from Zama, which can take minutes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

import { open, sleep } from './browser.mjs';

const given = process.argv[2];
const APP = given ?? 'http://127.0.0.1:5202/';
let server;
if (!given) {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5202', '--strictPort'], { cwd: new URL('../web/', import.meta.url), stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { if (await fetch(APP).then(() => true, () => false)) break; await sleep(500); }
}
const none = '0x0000000000000000000000000000000000000001';
let page;
let code = 1;
try {
  for (const width of [1280, 375]) {
    page = await open({ app: APP, rpcUrl: APP, address: none, width, height: 800 });
    const fits = async (what) => assert.ok(await page.js('document.documentElement.scrollWidth <= innerWidth'), `${what} is wider than ${width}px`);
    const shot = async (name) => { if (process.env.SHOTS) await page.shot(`${process.env.SHOTS}/${name}-${width}.png`); };
    await page.go('');
    await page.seen('Ask for help without anyone knowing you asked.');
    await fits('home');
    await shot('home');
    const outside = () => page.js(`document.querySelector('.row-of-envelopes').innerText`);
    // The two choices must leave the public side identical.
    await page.click('Seal and hand in');
    await page.click('Pass the hat');
    await page.seen('You received 120 test USDC.');
    const asked = await outside();
    await page.click('Peek inside');
    await page.seen('up to a ceiling of 120 test USDC');
    await fits('practice');
    await shot('peek');
    await page.js(`document.querySelectorAll('input[name=choice]')[1].click()`);
    await page.click('Seal and hand in');
    await page.click('Pass the hat');
    await page.seen('You received a sealed 0 test USDC.');
    assert.equal(await outside(), asked);
    await page.click('Next: seal it for real');
    assert.equal(await page.js('document.activeElement.id'), 'seal-title', 'Next should move keyboard focus to the sealing section');
    // Changing the amount after a result must clear that result, not leave it describing old numbers.
    await page.js(`(() => { const i = document.querySelector('#practice-amount'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '55'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await page.seen('Seal and hand in');
    assert.ok(!(await page.js(`document.body.innerText.includes('You received a sealed 0')`)), 'stale practice result still shown after changing the amount');
    const updatedSeal = 'Seal “give 55 test USDC, ask for 0 test USDC”';
    await page.seen(updatedSeal);
    if (process.env.LIVE) {
      // Works before anything is sealed.
      await page.click('Open another member’s ask');
      await page.seen('stays shut: only that member may open it.', 60_000);
      const t = Date.now();
      const sealed = `document.body.innerText.includes('The live contract took your envelope')`;
      for (let tries = 1; ; tries++) {
        await page.click(updatedSeal);
        await page.waitFor(`${sealed} || !!document.querySelector('.task .error')`, 'the sealed envelope', 420_000);
        if (await page.js(sealed)) break;
        console.log(`    try ${tries}: ${await page.js(`document.querySelector('.task .error').innerText`)}`);
        assert.ok(tries < 3, 'three tries and no sealed envelope');
      }
      console.log(`ok  a real envelope, accepted by the live contract in a dry run after ${((Date.now() - t) / 1000).toFixed(1)} s`);
      await page.click('Reuse your envelope as someone else');
      await page.seen('reverted with InvalidSigner', 60_000);
      console.log('ok  both refusals');
      await page.seen('same shape, same size', 420_000);
      await fits('sealed');
      await shot('sealed');
      await page.click('Check the example fund');
      await page.seen('open to anyone: 0');
      await page.seen('to their owner: 45');
      await page.seen('to other members: 0');
      await page.seen('given 365.00', 240_000);
      await page.seen('paid 330.00');
      await shot('checked');
      await fits('live check');
      console.log('ok  45 numbers open to their owners only, and Zama opens the two totals');
    }
    for (const [hash, text] of [['#/how', 'What it does not protect'], ['#/run', 'Does the gas give anyone away?']]) {
      await page.go(hash);
      await page.seen(text);
      await fits(hash);
      await shot(hash.slice(2));
    }
    // A browser that blocks storage can still show the practice round and connect an injected wallet.
    await page.go('#/');
    await page.seen('Try a round');
    await page.js(`Object.defineProperty(window, 'localStorage', { get() { throw new Error('Blocked'); } }); true`);
    await page.click('Connect wallet');
    await page.seen('Site storage is unavailable');
    await page.click('Simulated wallet');
    await page.waitFor(`!!document.querySelector('.wallet button[title]')`, 'the wallet');
    await page.js(`Object.defineProperty(navigator, 'clipboard', { value: undefined }); document.querySelector('.wallet button[title]').click()`);
    await page.seen('Could not copy');
    await fits('wallet');
    assert.deepEqual(page.errors, []);
    await page.close();
    page = undefined;
    console.log(`ok  ${width}px`);
  }
  code = 0;
} catch (e) {
  console.log('FAIL', e.message);
} finally {
  await page?.close();
  server?.kill();
}
process.exit(code);
