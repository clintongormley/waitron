import {
  ensureStreamId,
  readSettings,
  saveSettings,
  type Database,
  type NodeDatabase,
  type Transaction,
} from "@waitron/db";
import { enabledModules } from "@waitron/module";
import {
  assertImportedDayStart,
  boxBundle,
  copyVenue,
  type GoLiveCopy,
} from "@waitron/provisioning";
import { normalisePrefix } from "@waitron/shared";
import { schemaVersionsByModule } from "./backup-manifest.js";
import { BACKUP_SETTINGS } from "./backup-settings-document.js";
import { readPreparation, type PracticeCloud } from "./go-live-preparation.js";
import { GO_LIVE_DOCUMENTS } from "./go-live-settings.js";
import { readModuleConfig } from "./module-config.js";
import { ALL_MODULES } from "./modules.js";

type Practice = { readonly venue: Database; readonly node: NodeDatabase };

async function partsOf(source: Practice) {
  // The tables of a module practice switched off may not exist.
  const modules = enabledModules(ALL_MODULES, await readModuleConfig(source.venue));
  return {
    modules,
    documents: GO_LIVE_DOCUMENTS,
    versions: await schemaVersionsByModule(source, modules),
  };
}

export async function assertPracticeDayStart(
  source: Practice,
  copy: GoLiveCopy,
  dayCutover: string,
) {
  const parts = await partsOf(source);
  const bundle = await source.venue.withReadTransaction((tx) => boxBundle(tx, copy, false, parts));
  assertImportedDayStart(bundle, dayCutover);
}

/** Copies the practice venue in `source` into the live one `target` is making. */
export async function copyVenueForGoLive(
  source: Practice,
  target: Transaction,
  copy: GoLiveCopy,
  cloud?: PracticeCloud,
): Promise<void> {
  await copyVenue(source.venue, target, copy, {
    ...(await partsOf(source)),
    preparation: cloud && ((tx) => readPreparation(tx, cloud, "live")),
  });
  const { doc, revision } = await readSettings(target, BACKUP_SETTINGS);
  if (doc.stream === null) return;
  // One folder holds one venue's continuous copy, and practice's is in the folder it brings. Saving a
  // folder in the Dashboard refuses a leading space, so the slash stays.
  const prefix = `/${normalisePrefix(doc.stream.prefix)}${await ensureStreamId(target)}`;
  await saveSettings(target, BACKUP_SETTINGS, {
    doc: { ...doc, stream: { ...doc.stream, prefix } },
    expectedRevision: revision,
    personId: null,
  });
}
