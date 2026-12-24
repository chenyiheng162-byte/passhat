// Public-network FHE backend, on top of the official @zama-fhe/sdk.
import { ZamaSDK, type GenericStorage } from '@zama-fhe/sdk';
import { bscTestnet, type FheChain } from '@zama-fhe/sdk/chains';
import { createConfig } from '@zama-fhe/sdk/viem';
import type { Hex, PublicClient, WalletClient } from 'viem';

import type { Fhe } from './fhe-types.ts';

type Relayers = Parameters<typeof createConfig>[0]['relayers'];

export function createZamaFhe(options: {
  rpc: string;
  publicClient: PublicClient;
  wallet?: WalletClient;
  storage: GenericStorage;
  relayer: NonNullable<Relayers>[number];
}): Fhe {
  const chain = { ...bscTestnet, network: options.rpc } as FheChain;
  const sdk = new ZamaSDK(
    createConfig({
      chains: [chain],
      publicClient: options.publicClient as never,
      walletClient: options.wallet as never,
      storage: options.storage,
      telemetry: 'off',
      relayers: { [chain.id]: options.relayer } as never,
    }),
  );
  return {
    async sealEnvelope(fund, user, give, ask) {
      const out = await sdk.encrypt({
        values: [{ type: 'euint64', value: give }, { type: 'euint32', value: BigInt(ask) }],
        contractAddress: fund,
        userAddress: user,
      });
      return { give: out.encryptedValues[0] as Hex, ask: out.encryptedValues[1] as Hex, proof: out.inputProof as Hex };
    },
    async sealAmount(token, user, amount) {
      const out = await sdk.encrypt({ values: [{ type: 'euint64', value: amount }], contractAddress: token, userAddress: user });
      return { amount: out.encryptedValues[0] as Hex, proof: out.inputProof as Hex };
    },
    async decryptMine(items) {
      const out = await sdk.decryption.decryptValues(
        items.map((i) => ({ encryptedValue: i.handle, contractAddress: i.contract })),
      );
      return Object.fromEntries(items.map((i) => [i.handle, BigInt(out[i.handle] as bigint)]));
    },
    async decryptPublic(handles) {
      const out = await sdk.decryption.decryptPublicValues(handles);
      return { values: handles.map((h) => BigInt(out.clearValues[h] as bigint)), proof: out.decryptionProof as Hex };
    },
    dispose: () => sdk.dispose(),
  };
}
