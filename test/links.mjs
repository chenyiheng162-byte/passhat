// Link existence: README/web GitHub blob/tree paths and README relative links must exist in the repo.
// Run with: node --test test/links.mjs  (also part of `npm test`, which CI runs)
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { missingLinks, repoLinkPaths } from '../scripts/links.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const exists = (path) => existsSync(new URL(path, root));

function webSources(dir = 'web/src') {
  return readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return webSources(path);
    return /\.(tsx?|css|html)$/.test(entry.name) ? [{ name: path, text: read(path) }] : [];
  });
}

test('every repo link in the README and web app points at a path that exists', () => {
  const sources = [
    { name: 'README.md', text: read('README.md'), relativeBase: '' },
    { name: 'NOTICE.md', text: read('NOTICE.md'), relativeBase: '' },
    ...webSources(),
  ];
  assert.deepEqual(missingLinks(sources, exists), []);
});

test('a github blob/tree link to a missing path is caught (negative case)', () => {
  const text = [
    'see https://github.com/chenyiheng162-byte/passhat/blob/main/docs/no-such-file.md',
    'and https://github.com/chenyiheng162-byte/passhat/tree/main/web/src',
    'and [gone](docs/also-missing.md) but [here](README.md)',
  ].join('\n');
  assert.deepEqual(repoLinkPaths(text), ['docs/no-such-file.md', 'web/src']);
  assert.deepEqual(missingLinks([{ name: 'fake.md', text, relativeBase: '' }], exists), [
    'fake.md: github link to missing path docs/no-such-file.md',
    'fake.md: relative link to missing path docs/also-missing.md',
  ]);
});
