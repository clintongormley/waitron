import { existsSync } from "node:fs";
import { join } from "node:path";
import { VENUE_WAL_FILE } from "@waitron/store";
import { BACKUP_SETTINGS, cloudBackupEnabled } from "./backup-settings-document.js";
import { openVenueDatabase, readSettings } from "@waitron/db";
import { manifestSets } from "@waitron/migrations";
import { assertNotAhead as assertDatabaseNotAhead } from "@waitron/provisioning";

export async function assertNotAhead(
  venueDir: string,
  migrationsRoot: string,
  cloudRehearsal = false,
): Promise<void> {
  const hadLog = cloudRehearsal && existsSync(join(venueDir, VENUE_WAL_FILE));
  let keepVenueWal = false;
  const store = await openVenueDatabase(venueDir);
  try {
    await assertDatabaseNotAhead(store, manifestSets(), migrationsRoot);
    if (hadLog) {
      // Before migrations even the settings table may be missing.
      const saved = await readSettings(store.venue, BACKUP_SETTINGS).catch(() => undefined);
      keepVenueWal = saved?.doc.stream === null && cloudBackupEnabled(saved.doc);
    }
  } finally {
    await store.close({ keepVenueWal });
  }
}
