// Creates throwaway BSC-testnet wallets in .secrets/wallets.json (git-ignored, mode 600).
// Prints addresses only. Never reuse these keys anywhere with real funds.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const file = new URL('../.secrets/wallets.json', import.meta.url);
const roles = ['deployer', 'ada', 'ben', 'cleo', 'dov'];

export function loadWallets(from = file) {
  if (!existsSync(from)) {
    throw new Error('No test wallets yet. Run `node scripts/wallets.mjs` first, then give them some tBNB.');
  }
  const keys = JSON.parse(readFileSync(from, 'utf8'));
  return Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, privateKeyToAccount(v)]));
}

if (process.argv[1]?.endsWith('wallets.mjs')) {
  if (!existsSync(file)) {
    mkdirSync(new URL('.', file), { recursive: true, mode: 0o700 });
    writeFileSync(file, JSON.stringify(Object.fromEntries(roles.map((r) => [r, generatePrivateKey()]))), { mode: 0o600 });
    chmodSync(file, 0o600);
  }
  for (const [role, account] of Object.entries(loadWallets())) console.log(role.padEnd(9), account.address);
}
