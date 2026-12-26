import {
  ensureStreamId,
  readSettings,
  type Database,
  type NodeDatabase,
  type Transaction,
} from "@waitron/db";
import { copyVenue, type GoLiveCopy } from "@waitron/provisioning";
import { schemaVersionsByModule } from "./backup-manifest.js";
import { BACKUP_SETTINGS } from "./backup-settings-document.js";
import { GO_LIVE_DOCUMENTS } from "./go-live-settings.js";
import { ALL_MODULES } from "./modules.js";

/** Copies the practice venue in `source` into the live one `target` is making. */
export async function copyVenueForGoLive(
  source: { readonly venue: Database; readonly node: NodeDatabase },
  target: Transaction,
  copy: GoLiveCopy,
): Promise<void> {
  await copyVenue(source.venue, target, copy, {
    modules: ALL_MODULES,
    documents: GO_LIVE_DOCUMENTS,
    versions: await schemaVersionsByModule(source, ALL_MODULES),
  });
  // Practice's id stays behind, so the two venues' copies never mix in one bucket.
  if ((await readSettings(target, BACKUP_SETTINGS)).doc.stream !== null)
    await ensureStreamId(target);
}
