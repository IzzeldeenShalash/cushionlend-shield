declare module "virtual:contracts-index" {
  import type { Schemas } from "./features/contracts/plutus-data";
  export type ContractKind = "Core" | "Module" | "Authority" | "Standard";
  export type OutRef = { txHash: string; outputIndex: number };
  export type ContractEntry = {
    id: string;
    name: string;
    kind: ContractKind;
    lane: "native" | "programmable";
    role: string;
    hash: string;
    reference: OutRef | null;
    /** The transaction that created the script: its reference output, else genesis. */
    origin: string;
    address: string | null;
    blueprint: "shield" | "cip113";
    validator: string;
    purposes: string[];
    parameters: string[];
    /** Unapplied compiled size in bytes; null without a built blueprint. */
    size: number | null;
    source: string | null;
    version: string;
    verified: boolean;
  };
  const index: {
    network: string;
    protocolVersion: number;
    compiler: { name: string; version: string } | null;
    plutusVersion: string | null;
    cip113: { repository: string | null; commit: string | null } | null;
    digests: {
      blueprint: boolean | null;
      abi: boolean | null;
      cip113: boolean | null;
    };
    release: {
      passed: boolean;
      commit: string;
      command: string;
    } | null;
    abi: {
      roots: { spend: string; mint: string };
      schemas: Schemas;
    } | null;
    contracts: ContractEntry[];
    genesis: Record<
      "params" | "registry" | "template" | "issuance",
      OutRef
    > | null;
    nativeAnchor: OutRef;
  };
  export default index;
}
