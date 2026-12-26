// A bare import so TypeScript AUGMENTS "@waitron/shared" rather than redeclaring it.
import "@waitron/shared";

declare module "@waitron/shared" {
  interface ErrorParams {
    "handover.return_refused": { reason: string };
    "node.read_only": Record<string, never>;
    "node.operation_page_required": Record<string, never>;
    "module.operation_invalid": { module: string };
    /** `reason` is our own English description; it names at most an override's key, a module's
     * name or a file name a module declares in code, never a value from the file. */
    "module.config_invalid": { reason: string };
    "module.config_unknown": { module: string };
    "module.mandatory_not_disableable": { module: string };
    /** Venue provisioning was attempted while a `provision-only` module is disabled. */
    "module.provision_only_disabled": { module: string };
    /** `module` requires `requires`, which is absent from the set being migrated. */
    "module.dependency_missing": { module: string; requires: string };
    /** `modules` names the members of the dependency graph that could not be ordered. */
    "module.dependency_cycle": { modules: readonly string[] };
    /** `module` requires `dependency` at `required`; `dependency` is at `actual`. */
    "module.incompatible_version": {
      module: string;
      dependency: string;
      required: string;
      actual: string;
    };
    /** `module`'s requirement on `dependency` is not a valid semver range. */
    "module.requires_invalid": { module: string; dependency: string; range: string };
    /** `module` lists `table` in `startAgainDeletable`, but its own classification does not mark
     * that table append-only. */
    "module.start_again_deletable_invalid": { module: string; table: string };
    /** `module` names no set to hold its tables (`no_set`), or both its own set and a `tablesIn`
     * (`two_sets`); its `tablesIn` names a module absent from the list (`host_missing`) or one with
     * no set of its own (`host_has_no_set`); or it has no set yet carries a classification
     * (`classified_without_set`). */
    "module.set_ownership_invalid": {
      module: string;
      reason: "no_set" | "two_sets" | "host_missing" | "host_has_no_set" | "classified_without_set";
    };
    /** "No regime" is itself a module, never an empty slot. */
    "module.fiscal_slot_empty": Record<string, never>;
    "module.fiscal_slot_ambiguous": { candidates: readonly string[] };
    /** More than one enabled module offers `provisioning.throwawayAllocation`. */
    "module.throwaway_allocation_ambiguous": { candidates: readonly string[] };
    /** The node's stamped filing module (`stamped`) is not the enabled slot's id (`enabled`): a node
     * provisioned under one regime must not boot under another. */
    "module.fiscal_slot_mismatch": { stamped: string; enabled: string };
    "module.venue_service_empty": Record<string, never>;
    "module.venue_service_ambiguous": { candidates: readonly string[] };
    /** `module`'s handover summary could not be read from the copy. */
    "handover.summary_failed": { module: string };
    /** `module`'s check of a received copy could not finish; it did not find the copy broken. */
    "handover.copy_check_failed": { module: string };
  }
}
