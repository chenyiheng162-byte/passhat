import { network } from 'hardhat';
import { parseEventLogs, type Address, type Hex } from 'viem';

export const USDC = (n: number) => BigInt(Math.round(n * 1e6));
export const TERMS = { maxAsk: 500, seasonCap: 800, roundsPerSeason: 4, quorum: 3, roundLength: 3600 };

export async function setup(memberCount = 5, terms: Partial<typeof TERMS> = {}, wrapper: 'ConfidentialWrapper' | 'BlockingWrapper' = 'ConfidentialWrapper') {
  const connection = await network.create();
  const { viem, fhevm, networkHelpers } = connection;
  const wallets = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const usdc = await viem.deployContract('MockUSDC');
  const cusdc = await viem.deployContract(wrapper as 'ConfidentialWrapper', [usdc.address]);
  const factory = await viem.deployContract('PasshatFactory', [cusdc.address]);
  const members = wallets.slice(0, memberCount);
  const outsider = wallets[memberCount]!;
  type Wallet = (typeof wallets)[number];

  const hash = await factory.write.create(['Friday crew', members.map((m) => m.account.address), { ...TERMS, ...terms }]);
  const { logs } = await publicClient.getTransactionReceipt({ hash });
  const [created] = parseEventLogs({ abi: factory.abi, logs, eventName: 'FundCreated' });
  const fund = await viem.getContractAt('Passhat', created!.args.fund);

  async function shield(w: Wallet, amount: number) {
    await usdc.write.mint([w.account.address, USDC(amount)]);
    await usdc.write.approve([cusdc.address, USDC(amount)], { account: w.account });
    await cusdc.write.wrap([w.account.address, USDC(amount)], { account: w.account });
  }
  const allow = (w: Wallet) => cusdc.write.setOperator([fund.address, 2 ** 40], { account: w.account });

  async function seal(w: Wallet, give: number, ask: number) {
    const input = await fhevm.client.encryptValues({
      values: [{ type: 'euint64', value: USDC(give) }, { type: 'euint32', value: ask }],
      contractAddress: fund.address,
      userAddress: w.account.address,
    });
    const [g, a] = input.encryptedValues as unknown as [Hex, Hex];
    return [g, a, input.inputProof as Hex] as const;
  }
  async function handIn(w: Wallet, give: number, ask: number) {
    const tx = await fund.write.handIn(await seal(w, give, ask), { account: w.account });
    return publicClient.getTransactionReceipt({ hash: tx });
  }
  async function donate(w: Wallet, amount: number) {
    const input = await fhevm.client.encryptValues({
      values: [{ type: 'euint64', value: USDC(amount) }], contractAddress: fund.address, userAddress: w.account.address,
    });
    const [g] = input.encryptedValues as unknown as [Hex];
    await fund.write.donate([g, input.inputProof as Hex], { account: w.account });
  }
  const deadline = async (extra = 0) =>
    networkHelpers.time.increaseTo(Number(await fund.read.closesAt()) + extra);

  /** Work the round out, called by someone who is not a member. */
  async function settle() {
    const before = await fund.read.round();
    const receipts = [];
    for (let i = 0; i < 60; i++) {
      const tx = await fund.write.advance({ account: outsider.account });
      receipts.push(await publicClient.getTransactionReceipt({ hash: tx }));
      if ((await fund.read.round()) !== before || (await fund.read.phase()) === 4) return receipts;
    }
    throw new Error('the round never finished');
  }

  /** Reads the cleartext behind a handle, bypassing the access list. Test-only. */
  const peek64 = async (h: Hex) => (BigInt(h) === 0n ? 0n : BigInt(await fhevm.cleartextDb.readUint64({ euint64: h })));
  const balance = async (a: Address) => Number(await peek64((await cusdc.read.confidentialBalanceOf([a])) as Hex)) / 1e6;
  const paid = async (round: number) => {
    const rows = await fund.read.envelopesOf([BigInt(round)]);
    return Promise.all(rows.map(async (r) => Number(await peek64(r.paid as Hex)) / 1e6));
  };
  /** Everyone shields `each`, approves the fund, and hands in [give, ask]. */
  async function ready(each = 1000) {
    for (const m of members) { await shield(m, each); await allow(m); }
  }
  async function playRound(envelopes: [number, number][]) {
    const round = Number(await fund.read.round());
    for (const [i, [g, a]] of envelopes.entries()) await handIn(members[i]!, g, a);
    await deadline();
    await settle();
    return paid(round);
  }
  return {
    viem, fhevm, publicClient, usdc, cusdc, factory, fund, members, outsider, shield, allow, seal, handIn, donate,
    deadline, settle, peek64, balance, paid, ready, playRound,
  };
}
