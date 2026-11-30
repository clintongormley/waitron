import type { Transaction } from "@waitron/db";
import type { NodeId, StarterStaffLanguage } from "@waitron/shared";
import type { InitialSetupContribution } from "./initial-setup.js";
import type { ModuleOperationInput } from "./operation-input.js";
import type { ModuleOperationPreparation } from "./operation-preparation.js";

/** These identities come from rows the host inserted or read. */
export interface ProvisionedNode {
  readonly nodeId: NodeId;
}

/** A per-node seed: what a module establishes for a freshly created (or reimaged) node. */
export interface NodeSeed {
  /** One line for the operator's plan summary. Names the effect, not the mechanism. */
  readonly summary: string;
  /** Runs INSIDE the caller's provisioning transaction, after the core rows exist. Returns a one-line
   * report of what it established. Re-running for an existing node is the module's call to define,
   * never an error here. */
  run(
    tx: Transaction,
    node: ProvisionedNode,
    operation?: ModuleOperationInput,
    options?: { readonly staffLanguage?: StarterStaffLanguage },
  ): Promise<string>;
  /** A filing seed may own series creation. Resolve its active references after setup and on
   * retries, without activating again; reject requested bases that differ from the allocation. */
  readonly series?: {
    /** The node's live series as the bases an operator configures, without anything the module
     * added to the codes it created. */
    bases(
      tx: Transaction,
      node: ProvisionedNode,
    ): Promise<readonly { readonly code: string; readonly purpose: string }[]>;
    resolve(
      tx: Transaction,
      node: ProvisionedNode,
      bases: readonly { readonly code: string; readonly purpose: string }[],
    ): Promise<readonly { readonly id: string; readonly code: string; readonly purpose: string }[]>;
  };
}

/** One module's line in a provisioning run's summary: the report its `NodeSeed.run` returned. */
export interface SeedReport {
  readonly module: string;
  readonly report: string;
}

export interface StandbyReservation {
  /** Module-owned, opaque to the carrier, JSON-serialisable (it rides the mirror bundle). */
  readonly state: unknown;
  /** The standby's invoice series, codes derived disjoint from the primary's by the module; the
   * carrier inserts them. */
  readonly series?: readonly { readonly code: string; readonly purpose: string }[];
}

/** Standby support: the primary reserves, the mirror establishes. Declared together — a module that
 * reserves state must know how to establish it. */
export interface StandbyProvisioning {
  /** When activation owns the series, neither reservation nor adoption may open scaffold series. */
  readonly series?: "on-activation";
  /** Primary side, inside the bundle-minting transaction. */
  reserve(
    tx: Transaction,
    primary: ProvisionedNode,
    standby?: ProvisionedNode,
    operation?: ModuleOperationInput,
  ): Promise<StandbyReservation>;
  /** Mirror side, inside the adopt transaction, after the standby's own node row exists. `state` is
   * wire input the module validates before writing anything. */
  establish(
    tx: Transaction,
    standby: ProvisionedNode,
    state: unknown,
    operation?: ModuleOperationInput,
  ): Promise<void>;
  /** Runs in the role-change transaction, before the host checks the trading series. */
  activate?(
    tx: Transaction,
    standby: ProvisionedNode,
    operation?: ModuleOperationInput,
  ): Promise<void>;
}

/** A module's own preproduction-only allocation, for a venue set up with none supplied. */
export interface ThrowawayAllocation {
  /** Refuses, with the implementing module's own code, unless `environments` is non-empty and
   * every entry is exactly "preproduction", before any key is made. */
  prepare(request: {
    /** Every environment the venue is known by; all must be preproduction. */
    readonly environments: readonly ("production" | "preproduction")[];
    readonly taxId: string;
    readonly bases: readonly { readonly code: string; readonly purpose: string }[];
    readonly nodeId: string;
    readonly administratorId: string;
  }): {
    /** The operation binding's event id. */
    readonly eventId: string;
    /** The operation binding's source id. */
    readonly sourceId: string;
    /** The module's operation input. */
    readonly input: unknown;
    /** Replaces the module's `operations` for this one setup. */
    readonly operations: ModuleOperationPreparation;
  };
}

export interface ModuleProvisioning {
  readonly initialSetup?: InitialSetupContribution;
  readonly seed?: NodeSeed;
  readonly standby?: StandbyProvisioning;
  readonly throwawayAllocation?: ThrowawayAllocation;
}
