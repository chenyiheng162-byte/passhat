// Running the demo before deploying should say what to do, not fail with a TypeError.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('../web/src/deployments.json', import.meta.url);
const deployed = existsSync(file) && JSON.parse(readFileSync(file, 'utf8'))[31337];

test('demo:local without a deployment asks for deploy:local', { skip: deployed && 'a local deployment is recorded' }, () => {
  const r = spawnSync(process.execPath, ['scripts/scenario.mjs'], { cwd: new URL('..', import.meta.url), env: { ...process.env, CHAIN: 'local' }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /npm run deploy:local/);
  assert.doesNotMatch(r.stderr, /TypeError/);
});
