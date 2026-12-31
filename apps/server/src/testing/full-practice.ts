import { bookingSlot } from "@waitron/bookings/testing/booking-slot.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { bookings } from "@waitron/bookings";
import { loadKeyRing, putCredential, PURPOSES, sealText, type Purpose } from "@waitron/credentials";
import * as db from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { seedDeviceProfiles, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import type { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { verifactuIdentities } from "@waitron/fiscal-verifactu";
import { sha256Hex } from "@waitron/handover";
import { hashDeviceToken, issueAccountAction, loginWithPin } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { CAPABILITY_FLAGS } from "@waitron/layouts";
import { cardReaders, payments } from "@waitron/payments";
import { nodeId as brandNodeId, type SeriesCodes } from "@waitron/shared";
import { deleteDevice } from "../device-delete.js";
import { tableCodes } from "../guest-visit.js";
import { freshFiscalIds, insertFiscalRecord, insertFiscalSale } from "./fiscal-fixtures.js";
import { fixturePasswordHash, fixturePinHash } from "./known-secret-hashes.js";
import { practiceVenue } from "./practice-export.js";

export const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const at = "2026-12-20T10:00:00.000Z";
const [id, hash] = [randomUUID, hashDeviceToken];
export const PEOPLE = { lewis: id(), eva: id() };
export const SESSIONS = { ann: id(), lewis: id() };
/** `old` is deleted, and so is `gone`, whose profile is deleted too. */
export const TILLS = { bar: id(), hall: id(), old: id(), gone: id() };
export const PROFILES = { bar: id(), gone: id() };
export const READERS = { bar: id(), lost: id(), stripe: id() };
export const PRINTERS = { belt: id(), lost: id(), polling: id(), office: id() };
export const AGENTS = { here: id(), secondBox: id() };
/** Secrets as typed or held by whoever uses them. */
export const TYPED = {
  ...{ pin: "73918264", password: "another password", totp: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP" },
  ...{ recovery: "ABCD-1234-EF56-7890", session: id(), lewisSession: id() },
  ...{ till: "typed-till-key", agent: "typed agent key", poll: "typed poll key" },
};
export const LOGINS = Object.entries(PURPOSES).map(([purpose, fields]) => ({
  purpose: purpose as Purpose,
  value: Object.fromEntries(fields.map((field) => [field, `typed ${purpose} ${field}`])),
}));

/** A practice venue in use: people, tills, printers, readers and one of every secret, and beside
 * them a row of each kind that must not reach the live venue. */
export async function fullPractice(
  source: ReturnType<typeof useVenueDb>,
  codes?: Partial<SeriesCodes>,
) {
  const { administrator } = await practiceVenue(source, codes);
  const [node] = await source.db.select().from(db.nodes);
  const [zone] = await source.db.select().from(db.floorZones);
  const [series] = await source.db.select().from(db.invoiceSeries);
  const [sif] = await source.db.select().from(verifactuIdentities);
  const fiscal = freshFiscalIds({ nodeId: node!.id, seriesId: series!.id, sifId: sif!.id });
  await insertFiscalSale(source.db, fiscal);
  await insertFiscalRecord(source.db, fiscal);
  return db.withTransaction(source.db, async (tx) => {
    const [nodeId, zoneId] = [brandNodeId(node!.id), zone!.id];
    const cfg = { nodeId, locale: "en", invoiceLocales: ["es-ES"], simplifiedInvoiceLimit: null };
    await seedPersons(tx, [
      {
        ...{ id: PEOPLE.lewis, displayName: "Lewis", role: "manager", email: "lewis@example.test" },
        ...{ pendingEmail: "lewis.new@example.test", googleSubject: "google subject of Lewis" },
        ...{
          pinHash: fixturePinHash(TYPED.pin),
          passwordHash: fixturePasswordHash(TYPED.password),
        },
        totpSecret: sealText({ current: ring.current }, "totp", TYPED.totp),
      },
      { id: PEOPLE.eva, displayName: "Eva", email: "eva@example.test", status: "pending" },
    ]);

    await tx.insert(db.printAgents).values([
      { id: AGENTS.here, name: "This box", nodeId, tokenHash: hash(TYPED.agent) },
      { id: AGENTS.secondBox, name: "Second box", nodeId: id(), tokenHash: hash("second box") },
    ]);
    const belt = { transport: "usb", portable: true } as const;
    const polling = { transport: "cloud_poll", pollTokenHash: hash(TYPED.poll) } as const;
    await tx.insert(db.printers).values([
      { ...belt, id: PRINTERS.belt, name: "Belt", localKey: "1" },
      { ...belt, id: PRINTERS.lost, name: "Lost belt", localKey: "2" },
      { ...polling, id: PRINTERS.polling, name: "Polling", pollId: "3" },
    ]);
    await insertA4Printer(tx, { id: PRINTERS.office, agentId: AGENTS.secondBox });
    const pos = { formFactor: "pos", capabilities: [...CAPABILITY_FLAGS] } as const;
    const lists = {
      cardReaders: { ids: [READERS.bar, READERS.stripe], defaultId: READERS.stripe },
      printerLists: { receipt: { ids: [PRINTERS.belt], defaultId: null } },
    };
    await seedDeviceProfiles(tx, [
      { ...pos, ...lists, id: PROFILES.bar, name: "Bar" },
      { ...pos, id: PROFILES.gone, name: "Gone" },
    ]);
    const paired = { deviceProfileId: PROFILES.bar, tokenHash: hash(TYPED.till) };
    const chosen = { cardReaderId: READERS.bar, receiptPrinterId: PRINTERS.belt };
    await tx.insert(db.devices).values([
      { ...paired, ...chosen, id: TILLS.bar, label: "Bar" },
      { ...paired, id: TILLS.hall, label: "Hall", cardReaderId: READERS.stripe },
      { ...paired, id: TILLS.old, label: "Old" },
      { ...paired, id: TILLS.gone, label: "Gone", deviceProfileId: PROFILES.gone },
    ]);
    const sumup = { id: READERS.bar, provider: "sumup", providerRef: "1", name: "Bar reader" };
    await tx.insert(cardReaders).values([
      { ...sumup, heldByDeviceId: TILLS.bar },
      { ...sumup, id: READERS.lost, providerRef: "2" },
      { ...sumup, id: READERS.stripe, provider: "stripe", heldByDeviceId: TILLS.hall },
    ]);

    for (const login of LOGINS) await putCredential(tx, ring, { ...login, personId: null });
    const lewis = { personId: PEOPLE.lewis };
    await tx.insert(db.webauthnCredentials).values({
      ...lewis,
      ...{ credentialId: "passkey id of Lewis", publicKey: "passkey key of Lewis" },
    });
    const codeHash = sha256Hex(TYPED.recovery.replaceAll("-", ""));
    await tx.insert(db.recoveryCodes).values({ ...lewis, codeHash });
    await tx.insert(db.dashboardSessions).values([
      { id: SESSIONS.ann, personId: administrator, tokenHash: sha256Hex(TYPED.session) },
      { id: SESSIONS.lewis, ...lewis, tokenHash: sha256Hex(TYPED.lewisSession) },
    ]);
    await issueAccountAction(tx, { ...lewis, purpose: "password_reset", keyRing: ring });
    const eva = { personId: PEOPLE.eva, purpose: "invitation", keyRing: ring } as const;
    const { code: invitation } = await issueAccountAction(tx, eva);
    const tableId = id();
    await tx
      .insert(db.diningTables)
      .values({ id: tableId, zoneId, label: "Terrace 1", shortName: "T1" });
    const [tableCode] = [...(await tableCodes(tx, ring, new Set([tableId]))).values()];

    // What stays behind.
    await tx.insert(payments).values({
      ...{ workingOrderId: (await seedWorkingOrder(tx)).id, provider: "sumup", paymentRef: "1" },
      ...{ source: "device", deviceId: TILLS.bar, amount: 1000, state: "captured" },
    });
    await tx.insert(bookings).values({
      ...(await bookingSlot(tx, "2026-12-31", "20:00:00")),
      contactName: "Guest",
      ...{ partySize: 2, createdBy: PEOPLE.lewis },
    });
    const printerId = PRINTERS.polling;
    await tx.insert(db.printJobs).values({ printerId, payload: new Uint8Array([1]) });
    await tx.insert(db.outgoingMail).values({
      ...{ ...lewis, seq: 1, kind: "box_alert", dedupeKey: "practice" },
      ...{ nextAttemptAt: at, notAfter: "9999-01-01T00:00:00.000Z" },
    });
    await loginWithPin(tx, { ...lewis, deviceId: TILLS.bar, pin: TYPED.pin });
    const cloud = { venueId: id(), installationId: id(), origin: "https://cloud.example.test" };
    const box = {
      ...{ cloudVenueId: cloud.venueId, streamId: id() },
      preparation: { ...cloud, nodeId, remoteAccess: false, cloudBackups: false, menus: [] },
      bankAccount: { iban: "ES9121000418450200051332", bankName: null },
    };
    await db.saveVenueFields(tx, box, null);
    await tx.update(db.taxpayer).set({ legalName: "Practice name" });

    await deleteDevice(tx, cfg, TILLS.old);
    await deleteDevice(tx, cfg, TILLS.gone);
    // Deleting a till clears what names it, so the links to one that stays behind are made by hand.
    for (const link of [
      sql`update device_profiles set retired_at = ${at} where id = ${PROFILES.gone}`,
      sql`update departments set order_device_ids = json_array(${TILLS.gone}, ${TILLS.bar}) where id = (select department_id from floor_zones where id = ${zoneId})`,
      sql`update floor_zones set order_device_ids = json_array(${TILLS.gone}) where id = ${zoneId}`,
      sql`update card_readers set held_by_device_id = ${TILLS.gone} where id = ${READERS.lost}`,
      sql`update printers set held_by_device_id = ${TILLS.gone}, held_at = ${at}
        where id = ${PRINTERS.lost}`,
      sql`update printers set held_by_device_id = ${TILLS.bar}, held_at = ${at}
        where id = ${PRINTERS.belt}`,
    ])
      await tx.execute(link);
    return { administrator, cfg, zoneId, tableCode: tableCode!, invitation };
  });
}
