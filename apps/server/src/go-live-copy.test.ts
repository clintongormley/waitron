import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { nodes, readSettings, readStreamId, venueCredentials, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { PAYMENTS_SETTINGS } from "@waitron/payments";
import { planVenue } from "@waitron/provisioning";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { BACKUP_SETTINGS } from "./backup-settings-document.js";
import { copyVenueForGoLive } from "./go-live-copy.js";
import { ALL_MODULES } from "./modules.js";
import { readStreamSettings, writeStreamSettings } from "./stream-host.js";
import { storeArchivePart } from "./testing/backup-settings.js";
import { practiceRequest, practiceVenue } from "./testing/practice-export.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

async function goLive(initialAdministratorId: string) {
  const [practice] = await source.db.select({ id: nodes.id }).from(nodes);
  return applyVenue(planVenue(practiceRequest(), ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    initialAdministratorId,
    beforeCommit: (tx, { nodeId }) =>
      copyVenueForGoLive({ venue: source.db, node: source.node }, tx, {
        practiceNodeId: practice!.id,
        liveNodeId: nodeId!,
        sessionId: randomUUID(),
        today: "2026-12-26",
        now: new Date("2026-12-26T12:00:00Z"),
      }),
  });
}

it("live's saved settings have Stripe off and a backup schedule without Cloud", async () => {
  const { administrator } = await practiceVenue(source);
  const archive = { cloud: true, enabled: true, destinations: [{ id: "stick" }] };
  await withTransaction(source.db, (tx) => storeArchivePart(tx, archive));

  await goLive(administrator);

  const { doc: payments } = await readSettings(target.db, PAYMENTS_SETTINGS);
  expect(payments.providers).toEqual({ stripe: false });
  const { doc: backup } = await readSettings(target.db, BACKUP_SETTINGS);
  expect(backup.archive).toMatchObject({ enabled: true, destinations: [{ id: "stick" }] });
  expect(backup.archive).not.toHaveProperty("cloud");
  expect(await readStreamId(target.db)).toBeNull();
});

it("live reads its continuous copy's settings, under an id of its own", async () => {
  const { administrator } = await practiceVenue(source);
  const bucket = { region: "eu-west-1", bucket: "copies", prefix: "", accessKeyId: "AKIAX" };
  await withTransaction(source.db, (tx) =>
    writeStreamSettings(tx, ring, { ...bucket, secretAccessKey: "stream-secret" }, null),
  );
  await goLive(administrator);

  const practice = await readStreamSettings(source.db, ring);
  const live = await readStreamSettings(target.db, ring);
  expect(live!.bucket).toEqual(practice!.bucket);
  expect(live!.streamId).not.toBe(practice!.streamId);
});

it("refuses a venue that already holds a login, and leaves that login there", async () => {
  const { administrator } = await practiceVenue(source);
  const [ciphertext, authTag, iv] = [Buffer.alloc(16), Buffer.alloc(16), Buffer.alloc(12)];
  await target.db
    .insert(venueCredentials)
    .values({ purpose: "fiscal.aeat", ciphertext, iv, authTag, keyVersion: 1 });

  await expect(goLive(administrator)).rejects.toMatchObject({
    code: "setup.request_invalid",
    params: { field: "venue_credentials" },
  });
  const held = await target.db.select({ purpose: venueCredentials.purpose }).from(venueCredentials);
  expect(held).toEqual([{ purpose: "fiscal.aeat" }]);
});
