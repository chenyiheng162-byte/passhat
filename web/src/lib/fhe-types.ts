import type { Address, Hex } from 'viem';

/** The few FHE operations the app needs, so the local test chain and public networks share one UI. */
export interface Fhe {
  /** One envelope: base units given, whole tokens asked for. */
  sealEnvelope(fund: Address, user: Address, give: bigint, ask: number): Promise<{ give: Hex; ask: Hex; proof: Hex }>;
  sealAmount(token: Address, user: Address, amount: bigint): Promise<{ amount: Hex; proof: Hex }>;
  /** Decrypts values the connected wallet may read. Asks for one signature, never a transaction. */
  decryptMine(items: { handle: Hex; contract: Address }[]): Promise<Record<Hex, bigint>>;
  /** Decrypts values a contract has made public, with the KMS signatures that prove them. */
  decryptPublic(handles: Hex[]): Promise<{ values: bigint[]; proof: Hex }>;
  dispose(): void;
}
