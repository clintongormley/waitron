import { expect, it } from "vitest";
import { savePackRecord, withTransaction } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { recoveryPackAlertSource } from "./recovery-pack-alert.js";

const venue = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const MADE_AT = Date.parse("2026-12-29T09:00:00.000Z");
const MINUTE = 60_000;

const alertsAt = async (ms: number) =>
  (await recoveryPackAlertSource.read({ tx: venue.db as never, now: new Date(ms) })).map(
    ({ code }) => code,
  );
const pend = (record: Parameters<typeof savePackRecord>[1]) =>
  withTransaction(venue.db, (tx) => savePackRecord(tx, record, undefined, true));
const pack = (madeBy: string | null) => ({
  ...{ number: 1, masterKeyPack: 1, cloudQr: false, madeBy },
  madeAt: new Date(MADE_AT).toISOString(),
});
const RAISED = ["backup.recovery_pack_not_received"];

it("holds back for five minutes after a person made the pack, whose key is still on the screen", async () => {
  await pend(pack(await seedPerson(venue.db)));
  expect(await alertsAt(MADE_AT)).toEqual([]);
  expect(await alertsAt(MADE_AT + 5 * MINUTE - 1)).toEqual([]);
  expect(await alertsAt(MADE_AT + 5 * MINUTE)).toEqual(RAISED);
});

it("stands at once where the pack's time is in the future", async () => {
  await pend(pack(await seedPerson(venue.db)));
  expect(await alertsAt(MADE_AT - 1)).toEqual(RAISED);
});

it("stands at once for setup's own pack, and for a mark without a pack", async () => {
  await pend(pack(null));
  expect(await alertsAt(MADE_AT)).toEqual(RAISED);
  await pend({ pending: true });
  expect(await alertsAt(MADE_AT)).toEqual(RAISED);
});
