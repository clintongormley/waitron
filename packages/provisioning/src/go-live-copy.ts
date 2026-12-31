import {
  readTaxpayer,
  readVenueStaffLanguage,
  saveVenueFields,
  venueCredentials,
  type Database,
  type PreparationSource,
  type Transaction,
} from "@waitron/db";
import type { WaitronModule } from "@waitron/module";
import { AppError } from "@waitron/shared";
import {
  buildConfigurationBundle,
  restrictedPermissions,
  importConfigurationTables,
  type BoxBundle,
} from "./configuration-transfer.js";
import { boxScope, type GoLiveDocument } from "./go-live-scope.js";
import "./errors.js";

export interface GoLiveCopy {
  readonly practiceNodeId: string;
  readonly liveNodeId: string;
  /** The dashboard session of the person going live. */
  readonly sessionId: string;
  /** yyyy-mm-dd, in the venue's time zone. */
  readonly today: string;
  readonly now: Date;
}

export interface GoLiveParts {
  readonly preparation?: (tx: Transaction) => Promise<PreparationSource>;
  readonly modules: readonly WaitronModule[];
  readonly documents: readonly GoLiveDocument[];
  readonly versions: Record<string, number>;
  /** Moves the opening hours to live's start of day. */
  readonly moveHours?: (bundle: BoxBundle) => BoxBundle;
}

const scopeOf = (copy: GoLiveCopy, sameTaxpayer: boolean, parts: GoLiveParts) =>
  boxScope(parts.modules, parts.documents, { ...copy, sameTaxpayer });

/** A document practice never saved is changed as practice reads it, by its defaults. */
function changedSettings(
  settings: BoxBundle["settings"],
  copy: GoLiveCopy,
  sameTaxpayer: boolean,
  documents: readonly GoLiveDocument[],
): BoxBundle["settings"] {
  const changed = { ...settings };
  for (const { definition, change } of documents) {
    if (change === undefined) continue;
    const { module, version } = definition;
    const doc = change(settings[module]?.doc ?? definition.defaults(), { ...copy, sameTaxpayer });
    if (doc === undefined) delete changed[module];
    else changed[module] = { version, doc };
  }
  return changed;
}

/** What live receives from practice, read in the caller's transaction. */
export async function boxBundle(
  source: Transaction,
  copy: GoLiveCopy,
  sameTaxpayer: boolean,
  parts: GoLiveParts,
): Promise<BoxBundle> {
  // No `sourceOperatorId`: the import would leave that person out.
  const modules = scopeOf(copy, sameTaxpayer, parts);
  const bundle = await buildConfigurationBundle(
    source,
    { nodeId: copy.practiceNodeId },
    modules,
    copy.now,
    parts.versions,
    restrictedPermissions(modules),
  );
  const box: BoxBundle = {
    ...bundle,
    ...(parts.preparation && { preparation: await parts.preparation(source) }),
    settings: changedSettings(bundle.settings, copy, sameTaxpayer, parts.documents),
    tables: {
      ...bundle.tables,
      // Another box's agent comes because its printers name it. Live's chart does not list that box,
      // so its key would still be accepted.
      print_agents: bundle.tables.print_agents!.map((agent) => {
        if (agent.node_id === null) return agent;
        return agent.node_id === copy.practiceNodeId
          ? { ...agent, node_id: copy.liveNodeId }
          : { ...agent, active: false };
      }),
    },
    neverAFile: true,
  };
  return parts.moveHours?.(box) ?? box;
}

/** Copies practice's setup, sign-ins and pairings into live, inside the transaction that makes live. */
export async function copyVenue(
  source: Database,
  target: Transaction,
  copy: GoLiveCopy,
  parts: GoLiveParts,
): Promise<void> {
  // The import empties each table it fills, so a login saved before the copy would be lost.
  const held = await target.select({ purpose: venueCredentials.purpose }).from(venueCredentials);
  if (held.length > 0) throw new AppError("setup.request_invalid", { field: "venue_credentials" });
  const live = await readTaxpayer(target);
  const { sameTaxpayer, bundle, staffLanguage } = await source.withReadTransaction(async (tx) => {
    const practice = await readTaxpayer(tx);
    const sameTaxpayer =
      practice !== null && practice.country === live?.country && practice.taxId === live.taxId;
    return {
      sameTaxpayer,
      bundle: await boxBundle(tx, copy, sameTaxpayer, parts),
      staffLanguage: await readVenueStaffLanguage(tx),
    };
  });
  await importConfigurationTables(
    target,
    bundle,
    scopeOf(copy, sameTaxpayer, parts),
    parts.versions,
    copy.liveNodeId,
    { box: true },
  );
  await saveVenueFields(target, { staffLanguage }, null);
}
