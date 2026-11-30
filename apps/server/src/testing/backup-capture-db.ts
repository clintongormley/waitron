import { CORE_MIGRATIONS } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { beforeAll } from "vitest";
import { mintMasterKey } from "./master-key.js";
import { HELD_MASTER_KEY } from "./recovery-key.js";

export function useBackupCaptureDb() {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], resetPerTest: false });
  beforeAll(async () => {
    await mintMasterKey(suite.db, { bytes: HELD_MASTER_KEY });
  });
  return suite;
}
