export type AssemblyKind =
  | "assembly"
  | "storage_unit"
  | "gate"
  | "turret"
  | "network_node";
export type AssemblyState = "online" | "offline" | "unknown";
export type AssemblyAction = "online" | "offline";
export type SuiNetwork = "localnet" | "devnet" | "testnet" | "mainnet";

export const FEATURE_PACKAGES = [
  "npc",
  "catapult",
  "smartIndustry",
  "transponder",
  "assemblyAccess",
] as const;

export type FeaturePackageName = (typeof FEATURE_PACKAGES)[number];

/**
 * A package's transaction target can change after an upgrade while its Move
 * types keep the address at which they were originally published.
 */
export interface MovePackageBinding {
  packageId: string;
  typeOrigin: string;
  registryId: string;
}

export interface WorldPackageBinding {
  packageId: string;
  typeOrigin: string;
  objectRegistryId: string;
  adminAclId: string;
  energyConfigId: string;
  fuelConfigId: string;
}

export type FeaturePackageBindings = Record<
  FeaturePackageName,
  MovePackageBinding
>;

export interface AssemblyConfig {
  network: SuiNetwork;
  rpcUrl: string;
  chainId?: string;
  world: WorldPackageBinding;
  features: FeaturePackageBindings;
  defaultObjectId?: string;
  defaultItemId?: string;
  defaultTenant?: string;
}

export interface OwnerCapRef {
  objectId: string;
  version: string;
  digest: string;
}

export interface ConnectedAssembly {
  id: string;
  kind: Exclude<AssemblyKind, "network_node">;
  name: string;
  state: AssemblyState;
  networkNodeId?: string;
}

/** Observed chain state. Never mutate this to represent an unconfirmed action. */
export interface AssemblySnapshot {
  id: string;
  itemId?: string;
  tenant?: string;
  kind: AssemblyKind;
  name: string;
  state: AssemblyState;
  ownerCapId: string;
  ownerCapRef: OwnerCapRef;
  characterId: string;
  ownerAddress: string;
  ownerName?: string;
  networkNodeId?: string;
  networkNodeState?: AssemblyState;
  connectedAssemblies: ConnectedAssembly[];
  observedAt: string;
}

export const ASSEMBLY_TYPES: Record<AssemblyKind, string> = {
  assembly: "assembly::Assembly",
  storage_unit: "storage_unit::StorageUnit",
  gate: "gate::Gate",
  turret: "turret::Turret",
  network_node: "network_node::NetworkNode",
};
