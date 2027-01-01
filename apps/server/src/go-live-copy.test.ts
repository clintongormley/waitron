import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { generateSync } from "otplib";
import { expect, it } from "vitest";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { tryGetCredential } from "@waitron/credentials";
import {
  devices,
  floorPlanSets,
  floorZones,
  menus,
  readSettings,
  readStreamId,
  readVenueSettings,
  readVenueStaffLanguage,
  saveSettings,
  saveVenueFields,
  translationSources,
  units,
  venueCredentials,
  withTransaction,
  type Database,
} from "@waitron/db";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { migratedTableNames, useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  loginManager,
  loginWithPin,
  resolveManagementSession,
  verifyPersonCredential,
} from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  createMenu,
  createProduct,
  addProductToMenu,
  previewMenu,
  saveMenuStructure,
  publishMenu,
  updateProduct,
} from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { PAYMENTS_SETTINGS } from "@waitron/payments";
import { boxBundle } from "@waitron/provisioning";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { nodeId as brandNodeId } from "@waitron/shared";
import {
  beforeWaitron,
  contractRevisions,
  employmentTerms,
  WORKFORCE_SETTINGS,
  employments,
  personLimits,
  ruleProfiles,
  ruleProfileVersions,
} from "@waitron/workforce";
import { schemaVersionsByModule } from "./backup-manifest.js";
import { BACKUP_SETTINGS } from "./backup-settings-document.js";
import { mountConfigurationExportApi } from "./configuration-export-api.js";
import { decodeConfigurationBundle } from "./configuration-transfer.js";
import { readDeviceEquipment } from "./device-equipment.js";
import { DEVICE_COOKIE, tryReadDevice } from "./device-session.js";
import { readLayout, saveLayout } from "./floor-plan.js";
import { GO_LIVE_DOCUMENTS } from "./go-live-settings.js";
import { openVisit, tableCodes } from "./guest-visit.js";
import {
  acceptDeviceJoinRequest,
  createJoinRequest,
  provenDisabledDevice,
} from "./join-requests.js";
import { readModuleConfig, writeModuleConfig } from "./module-config.js";
import { ALL_MODULES } from "./modules.js";
import { readStreamSettings, writeStreamSettings } from "./stream-host.js";
import { addTableType, changeTableType, deleteTableType, listTableTypes } from "./table-types.js";
import { storeArchivePart } from "./testing/backup-settings.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import {
  AGENTS,
  fullPractice,
  LOGINS,
  PEOPLE,
  PRINTERS,
  PROFILES,
  READERS,
  ring,
  SESSIONS,
  TILLS,
  TYPED,
} from "./testing/full-practice.js";
import { goLive as copyPractice, nightHours } from "./testing/go-live.js";
import { missingIds, rowsIn } from "./testing/missing-ids.js";
import { practiceVenue } from "./testing/practice-export.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const OFF = ["payments", "workforce-es"];
const neverInstalled = useVenueDb({
  migrations: migrationOptionsFor(
    manifestSets().filter(({ name }) => !OFF.includes(name)),
    null,
  ),
});
const today = { today: "2026-12-26", now: new Date("2026-12-26T12:00:00Z") };

const goLive = (administrator: string, sessionId?: string, taxId?: string) =>
  copyPractice(source, target, administrator, { ...today, sessionId, taxId });

async function wentLive(taxId?: string) {
  const practice = await fullPractice(source);
  const { nodeId } = await goLive(practice.administrator, SESSIONS.ann, taxId);
  return { ...practice, liveNodeId: brandNodeId(nodeId!) };
}

const row = (db: Database, table: string, id: string) =>
  rowsIn(db, table).find((held) => held.id === id)!;
const column = (db: Database, table: string, name: string) =>
  rowsIn(db, table).map((held) => held[name]);
const deviceOf = async (db: Database, till: string) => {
  const app = new Hono().get("/", async (c) => c.json(await tryReadDevice({ db }, c)));
  const cookie = `${DEVICE_COOKIE}=${till}.${TYPED.till}`;
  return (await app.request("/", { headers: { cookie } })).json();
};
const inHand = async (db: Database) =>
  (await readDeviceEquipment(db, TILLS.bar)).roles.map(({ resolved }) => resolved?.id);

it("keeps the printed menu on its published price and carries Cloud choices to the Live box", async () => {
  const { administrator } = await practiceVenue(source);
  const cloud = {
    origin: "https://cloud.example.test",
    venueId: randomUUID(),
    installationId: randomUUID(),
    remoteAccess: true,
  };
  const id = await withTransaction(source.db, async (tx) => {
    await storeArchivePart(tx, { cloud: true, enabled: true, destinations: [] });
    const { id } = await createMenu(tx, { name: "Lunch" });
    const soup = await createProduct(tx, {
      name: "Soup",
      categoryId: null,
      unitId: null,
      unitPrice: "5.00",
    });
    await addProductToMenu(tx, { menuId: id, productId: soup.id });
    await publishMenu(tx, id, (await previewMenu(tx, id)).hash, administrator);
    await tx
      .update(menus)
      .set({ onlineEnabled: true, onlineAddress: "lunch" })
      .where(sql`${menus.id} = ${id}`);
    await updateProduct(tx, soup.id, { unitPrice: "7.25" });
    return id;
  });
  const { nodeId } = await copyPractice(source, target, administrator, { ...today, cloud });
  expect((await readVenueSettings(target.db)).doc.preparation).toMatchObject({
    ...cloud,
    nodeId,
    cloudBackups: true,
    menus: [{ id, address: "lunch", online: true, published: true }],
  });
  expect((await withTransaction(target.db, (tx) => previewMenu(tx, id))).changes).toContainEqual(
    expect.objectContaining({ kind: "price_changed", from: "5.00", to: "7.25" }),
  );
});

it("live's saved settings have Stripe off and a backup schedule without Cloud", async () => {
  const { administrator } = await practiceVenue(source);
  const archive = { cloud: true, enabled: true, destinations: [{ id: "stick" }] };
  await withTransaction(source.db, async (tx) => {
    await storeArchivePart(tx, archive);
    await saveVenueFields(tx, { staffLanguage: "ca" }, null);
  });

  await goLive(administrator);

  const { doc: payments } = await readSettings(target.db, PAYMENTS_SETTINGS);
  expect(payments.providers).toEqual({ stripe: false });
  const { doc: backup } = await readSettings(target.db, BACKUP_SETTINGS);
  expect(backup.archive).toMatchObject({ enabled: true, destinations: [{ id: "stick" }] });
  expect(backup.archive).not.toHaveProperty("cloud");
  expect(await readStreamId(target.db)).toBeNull();
  expect(await readVenueStaffLanguage(target.db)).toBe("ca");
});

it.each([
  ["", "/"],
  ["/copies/bar/", "/copies/bar/"],
  ["/ bar/", "/ bar/"],
])("live's continuous copy has a folder of its own inside practice's: %j", async (prefix, root) => {
  const { administrator } = await practiceVenue(source);
  const bucket = { region: "eu-west-1", bucket: "copies", prefix, accessKeyId: "AKIAX" };
  await withTransaction(source.db, (tx) =>
    writeStreamSettings(tx, ring, { ...bucket, secretAccessKey: "stream-secret" }, null),
  );
  await goLive(administrator);

  const practice = await readStreamSettings(source.db, ring);
  const live = await readStreamSettings(target.db, ring);
  expect(live!.streamId).not.toBe(practice!.streamId);
  expect(live!.bucket).toEqual({ ...practice!.bucket, prefix: `${root}${live!.streamId}` });
});

it("refuses a different start even when the hours could split", async () => {
  const { administrator } = await practiceVenue(source);
  await nightHours(source.db);
  await expect(
    copyPractice(source, target, administrator, { ...today, dayCutover: "03:00" }),
  ).rejects.toMatchObject({ code: "setup.request_invalid", params: { field: "dayCutover" } });
});

it("keeps overnight hours on their original day", async () => {
  const { administrator } = await practiceVenue(source);
  await nightHours(source.db);
  await goLive(administrator);
  const nights = rowsIn(target.db, "opening_hours").filter(({ kind }) => kind === "closed");
  const time = (value: unknown) => String(value).slice(0, 5);
  const read = nights.map((n) => `${n.weekday} ${time(n.starts_at)} ${time(n.ends_at)}`);
  expect([...new Set(read)].sort()).toEqual(["5 20:00 05:00"]);
});

const switchedOff = { overrides: new Map(OFF.map((name) => [name, false])) };
const switchOff = (db: Database) => writeModuleConfig(db, switchedOff, null);

it("copies a practice venue that never installed a module it has switched off", async () => {
  const { administrator } = await practiceVenue(neverInstalled);
  await switchOff(neverInstalled.db);
  await withTransaction(neverInstalled.db, async (tx) => {
    await seedDeviceProfiles(tx, [{ id: PROFILES.bar, name: "Bar", formFactor: "pos" }]);
    const till = { label: "Bar", deviceProfileId: PROFILES.bar, tokenHash: "hash" };
    await tx.insert(devices).values({ ...till, id: TILLS.bar, cardReaderId: READERS.bar });
  });
  await copyPractice(neverInstalled, target, administrator, today);
  expect(await readModuleConfig(target.db)).toEqual(switchedOff);
  expect(row(target.db, "devices", TILLS.bar).card_reader_id).toBeNull();
});

it("brings a switched-off module's settings, none of its rows and no id naming one", async () => {
  const { administrator } = await fullPractice(source);
  await switchOff(source.db);
  await withTransaction(source.db, async (tx) => {
    const { doc, revision: expectedRevision } = await readSettings(tx, PAYMENTS_SETTINGS);
    const tips = { doc: { ...doc, tipsEnabled: true }, expectedRevision, personId: null };
    await saveSettings(tx, PAYMENTS_SETTINGS, tips);
  });
  await goLive(administrator);
  expect(await readModuleConfig(target.db)).toEqual(switchedOff);
  expect((await readSettings(target.db, PAYMENTS_SETTINGS)).doc.tipsEnabled).toBe(true);
  expect(rowsIn(target.db, "card_readers")).toEqual([]);
  expect(missingIds(migratedTableNames(source.db), source.db, target.db)).toEqual([]);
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

it("keeps every till paired, and its reader and portable printer in hand", async () => {
  await wentLive();
  const paired = await deviceOf(source.db, TILLS.bar);
  expect(paired).toMatchObject({ deviceId: TILLS.bar });
  expect(await deviceOf(target.db, TILLS.bar)).toEqual(paired);
  const held = await inHand(source.db);
  expect(held).toEqual(expect.arrayContaining([PRINTERS.belt, READERS.bar]));
  expect(await inHand(target.db)).toEqual(held);
});

it("everyone signs in as before, and only the person going live is still signed in", async () => {
  const { administrator } = await wentLive();
  const lewis = { personId: PEOPLE.lewis };
  await withTransaction(target.db, async (tx) => {
    await verifyPersonCredential(tx, administrator, "1234");
    await loginWithPin(tx, { ...lewis, deviceId: TILLS.bar, pin: TYPED.pin });
    const login = { email: "lewis@example.test", password: TYPED.password, totpKeyRing: ring };
    for (const factor of [
      { totp: generateSync({ secret: TYPED.totp }) },
      { recoveryCode: TYPED.recovery },
    ])
      expect(await loginManager(tx, { ...login, ...factor })).toMatchObject(lewis);
    const ann = await resolveManagementSession(tx, TYPED.session);
    expect(ann.personId).toBe(administrator);
    const required = { code: "management_session.required" };
    await expect(resolveManagementSession(tx, TYPED.lewisSession)).rejects.toMatchObject(required);
  });
  const passkeys = rowsIn(source.db, "webauthn_credentials");
  expect(passkeys).toHaveLength(1);
  expect(rowsIn(target.db, "webauthn_credentials")).toEqual(passkeys);
});

it("a sealed login opens with this box's key and with no other", async () => {
  await wentLive();
  const other = { current: { version: 1, key: Buffer.alloc(32, 8) } };
  const coming = LOGINS.filter(({ purpose }) => !/stripe|aeat/.test(purpose));
  const purposes = coming.map(({ purpose }) => purpose);
  expect(column(target.db, "venue_credentials", "purpose").sort()).toEqual(purposes.sort());
  for (const { purpose, value } of coming) {
    expect(await tryGetCredential(target.db, ring, { purpose })).toEqual(value);
    await expect(tryGetCredential(target.db, other, { purpose })).rejects.toMatchObject({
      code: "credentials.decrypt_failed",
      params: { purpose },
    });
  }
});

it("a code printed in practice opens on live, and printing again gives the same code", async () => {
  const { tableCode } = await wentLive();
  await withTransaction(target.db, async (tx) => {
    const visit = await openVisit(tx, ring, tableCode, today.now.getTime());
    expect(visit).toMatchObject({ generation: 1 });
    expect([...(await tableCodes(tx, ring, false)).values()]).toEqual([tableCode]);
  });
});

it("leaves Stripe behind, and no till still names its reader, while SumUp's come", async () => {
  await wentLive();
  const naming = (db: Database) => [
    JSON.parse(String(row(db, "device_profiles", PROFILES.bar).card_readers)),
    row(db, "devices", TILLS.hall).card_reader_id,
  ];
  const { bar, stripe, lost } = READERS;
  expect(naming(source.db)).toEqual([{ ids: [bar, stripe], defaultId: stripe }, stripe]);
  expect(naming(target.db)).toEqual([{ ids: [bar], defaultId: null }, null]);
  expect(column(target.db, "card_readers", "id").sort()).toEqual([bar, lost].sort());
});

it("with another tax ID, leaves the money behind and keeps the tills paired", async () => {
  await wentLive("B87654323");
  const bank = async (db: Database) => (await readVenueSettings(db)).doc.bankAccount;
  expect(await bank(source.db)).not.toBeNull();
  expect(await bank(target.db)).toBeNull();
  expect(column(target.db, "venue_credentials", "purpose")).not.toContain("payments.sumup");
  expect(rowsIn(target.db, "card_readers")).toEqual([]);
  expect(row(target.db, "devices", TILLS.bar).card_reader_id).toBeNull();
  const { card_readers: list } = row(target.db, "device_profiles", PROFILES.bar);
  expect(JSON.parse(String(list))).toEqual({ ids: [], defaultId: null });
  const { providers } = (await readSettings(target.db, PAYMENTS_SETTINGS)).doc;
  expect(providers).toEqual({ stripe: false, sumup: false });
  expect(await deviceOf(target.db, TILLS.bar)).toMatchObject({ deviceId: TILLS.bar });
});

it("leaves sales, bookings, queues and the box's own identity behind", async () => {
  await wentLive();
  for (const table of [
    ...["sales", "verifactu_records", "working_orders", "payments", "bookings"],
    ...["print_jobs", "outgoing_mail", "till_sessions"],
  ]) {
    expect(rowsIn(source.db, table), table).not.toEqual([]);
    expect(rowsIn(target.db, table), table).toEqual([]);
  }
  for (const table of ["nodes", "invoice_series", "verifactu_identities"]) {
    const [practice, live] = [column(source.db, table, "id"), column(target.db, table, "id")];
    expect([practice.length, live.length], table).not.toContain(0);
    expect(live.filter((id) => practice.includes(id))).toEqual([]);
  }
  const own = async (db: Database) => {
    const { cloudVenueId, streamId, preparation } = (await readVenueSettings(db)).doc;
    const { pending_email: pending } = row(db, "persons", PEOPLE.lewis);
    return [cloudVenueId, streamId, preparation ?? null, pending];
  };
  expect(await own(source.db)).not.toContain(null);
  expect(await own(target.db)).toEqual([null, null, null, null]);
  const names = [source, target].map(({ db }) => column(db, "taxpayer", "legal_name"));
  expect(names).toEqual([["Practice name"], ["Casa Delgado SL"]]);
  const actions = [source, target].map(({ db }) => column(db, "account_actions", "purpose").sort());
  expect(actions).toEqual([["invitation", "password_reset"], ["invitation"]]);
});

it("points this box's agent at live, and switches off another box's, whose printer comes", async () => {
  const { liveNodeId } = await wentLive();
  const here = { node_id: liveNodeId, active: 1 };
  expect(row(target.db, "print_agents", AGENTS.here)).toMatchObject(here);
  expect(row(source.db, "print_agents", AGENTS.secondBox).active).toBe(1);
  expect(row(target.db, "print_agents", AGENTS.secondBox).active).toBe(0);
  const printer = { agent_id: AGENTS.secondBox, active: 1 };
  expect(row(target.db, "printers", PRINTERS.office)).toMatchObject(printer);
  expect(row(target.db, "printers", PRINTERS.polling).active).toBe(1);
});

it("a till deleted in practice is refused, and comes back under its own id when accepted", async () => {
  const { cfg, liveNodeId: nodeId } = await wentLive();
  const [here, till] = [
    { ...cfg, nodeId },
    { label: "Old", profileId: PROFILES.bar },
  ];
  expect(row(target.db, "devices", TILLS.old).active).toBe(0);
  expect(await deviceOf(target.db, TILLS.old)).toBeNull();
  const proof = { id: TILLS.old, token: TYPED.till };
  const returning = await provenDisabledDevice(target.db, here, proof);
  await withTransaction(target.db, async (tx) => {
    const ask = { kind: "device", label: "Old", returning } as const;
    const { joinId } = await createJoinRequest(tx, here, ask);
    const { deviceId } = await acceptDeviceJoinRequest(tx, here, joinId, till);
    expect(deviceId).toBe(TILLS.old);
  });
  expect(row(target.db, "devices", TILLS.old).active).toBe(1);
});

it("a zone, a printer and a reader still come when the till they name does not", async () => {
  const { zoneId } = await wentLive();
  const naming = (db: Database) => [
    row(db, "floor_zones", zoneId).order_device_ids,
    row(db, "printers", PRINTERS.lost).held_by_device_id,
    row(db, "card_readers", READERS.lost).held_by_device_id,
  ];
  expect(naming(source.db)).toEqual([JSON.stringify([TILLS.gone]), TILLS.gone, TILLS.gone]);
  expect(naming(target.db)).toEqual(["[]", null, null]);
  const departmentId = row(target.db, "floor_zones", zoneId).department_id as string;
  expect(row(target.db, "departments", departmentId).order_device_ids).toBe(
    JSON.stringify([TILLS.bar]),
  );
});

it("only reads practice, and leaves no id naming a row that did not come", async () => {
  const { administrator } = await fullPractice(source);
  const tables = migratedTableNames(source.db);
  const everything = () => tables.map((table) => [table, rowsIn(source.db, table)]);
  const before = everything();
  await goLive(administrator, SESSIONS.ann);
  expect(everything()).toEqual(before);
  expect(target.db.all(sql`pragma foreign_key_check`)).toEqual([]);
  expect(missingIds(tables, source.db, target.db)).toEqual([]);
});

it("keeps the old names beside a translation that is out of date", async () => {
  const { administrator } = await practiceVenue(source);
  await source.db.insert(units).values({
    staffName: "Tray",
    staffAbbreviation: "tr",
    name: { es: "ES one", en: "EN one" },
    abbreviation: {},
    precision: 0,
  });
  await source.db
    .update(units)
    .set({ name: { es: "ES two", en: "EN one" } })
    .where(sql`staff_name = 'Tray'`);
  await withTransaction(source.db, async (tx) => {
    const holder = await createMenu(tx, { name: "Holder" });
    const child = await createMenu(tx, { name: "Child", names: { es: "ES child" } });
    const overrides = { names: { es: "ES folder", en: "EN folder" } };
    const rows = [
      {
        id: randomUUID(),
        kind: "include" as const,
        menuId: child.id,
        folder: { showAsFolder: true, overrides },
      },
    ];
    await saveMenuStructure(tx, holder.id, { rows, prices: [] });
    await saveMenuStructure(tx, holder.id, { rows, prices: [] });
  });
  const notesIn = (db: Database) =>
    db
      .select()
      .from(translationSources)
      .orderBy(translationSources.itemId, translationSources.language);
  const practice = await notesIn(source.db);
  expect(practice.map(({ kind, language }) => `${kind} ${language}`).sort()).toEqual([
    "included_menu en",
    "included_menu es",
    "unit en",
  ]);
  await goLive(administrator);
  expect(await notesIn(target.db)).toEqual(practice);
});

it("keeps the venue's table types and the type each table was given", async () => {
  const { administrator } = await practiceVenue(source);
  const [zone] = await source.db.select().from(floorZones);
  const departmentId = zone!.departmentId!;
  const typesIn = (db: Database) => withTransaction(db, (tx) => listTableTypes(tx, departmentId));
  const [two, four] = await typesIn(source.db);
  await source.db.update(floorZones).set({ orderStart: "table" });
  const [set] = await source.db
    .insert(floorPlanSets)
    .values({ departmentId, name: "Everyday", isDefault: true })
    .returning();
  const at = { setId: set!.id, zoneId: zone!.id };
  const planIn = (db: Database) => withTransaction(db, (tx) => readLayout(tx, at));
  const booth = await withTransaction(source.db, async (tx) => {
    await changeTableType(tx, two!.id, { name: "Bistro", seats: 3, lostPerSide: 1 }, today.now);
    await deleteTableType(tx, four!.id);
    const added = await addTableType(tx, departmentId, { name: "Booth", seats: 5, lostPerSide: 2 });
    const table = { fixed: false, placement: null, partKeys: [] };
    await saveLayout(
      tx,
      [],
      at,
      {
        revision: (await readLayout(tx, at)).revision,
        tables: [
          { ...table, key: "a", label: "Booth 1", seats: 5, typeId: added.id },
          { ...table, key: "b", label: "Loose 1", seats: 7 },
        ],
      },
      today.now,
    );
    return added.id;
  });

  await goLive(administrator);

  const types = await typesIn(target.db);
  expect(types.map((type) => [type.name, type.seats, type.lostPerSide, type.tables])).toEqual([
    ["Bistro", 3, 1, 0],
    ["Booth", 5, 2, 1],
    [expect.any(String), 6, 1, 0],
  ]);
  expect(types).toEqual(await typesIn(source.db));
  const plan = await planIn(target.db);
  expect(plan.tables.map(({ label, seats, typeId }) => [label, seats, typeId])).toEqual([
    ["Booth 1", 5, booth],
    ["Loose 1", 7, undefined],
  ]);
  expect(plan).toEqual(await planIn(source.db));
});

it("contracts and rules still name who recorded them, and a person's save count goes on", async () => {
  const { administrator } = await practiceVenue(source);
  const [luke] = await seedPersons(source.db, { displayName: "Luke", status: "suspended" });
  const recorded = { startsOn: "2026-01-01", createdByPersonId: luke!.id };
  const { profileStart: figures } = NEUTRAL_WORK_RULES;
  await withTransaction(source.db, async (tx) => {
    const kitchen = { name: "Kitchen", nameFolded: "kitchen" };
    const [profile] = await tx.insert(ruleProfiles).values(kitchen).returning();
    const profileId = profile!.id;
    await tx.insert(ruleProfileVersions).values({ ...recorded, profileId, figures });
    const [contract] = await tx
      .insert(employments)
      .values({
        personId: administrator,
        startDate: recorded.startsOn,
      })
      .returning();
    const hours = { fullTime: true, minutesPerWeek: 2400 };
    const pay = {
      payUnit: "month" as const,
      payAmount: 150000,
      paymentsPerYear: 14,
      extraHourPay: 1800,
      socialSecurityRate: 3150,
      payToCheck: true,
    };
    const terms = { ...recorded, ...hours, ...pay, employmentId: contract!.id, profileId };
    await tx.insert(employmentTerms).values(terms);
    const before = { employmentId: contract!.id, workedMinutes: 9600, createdByPersonId: luke!.id };
    await tx.insert(beforeWaitron).values(before);
    const limit = { kind: "cannot" as const, weekdays: [2] };
    await tx
      .insert(personLimits)
      .values({ ...limit, personId: administrator, createdByPersonId: luke!.id });
    const { doc, revision } = await readSettings(tx, WORKFORCE_SETTINGS);
    await saveSettings(tx, WORKFORCE_SETTINGS, {
      doc: { ...doc, socialSecurityBasisPoints: 3150 },
      expectedRevision: revision,
      personId: administrator,
    });
    await tx.insert(contractRevisions).values({ personId: administrator, revision: 3 });
  });

  await goLive(administrator);

  expect((await readSettings(target.db, WORKFORCE_SETTINGS)).doc.socialSecurityBasisPoints).toBe(
    3150,
  );
  for (const table of [
    "rule_profile_versions",
    "employment_terms",
    "before_waitron",
    "person_limits",
  ])
    expect(column(target.db, table, "created_by_person_id"), table).toEqual([luke!.id]);
  expect(rowsIn(target.db, "contract_revisions")).toEqual([
    { person_id: administrator, revision: 3 },
  ]);
  expect(rowsIn(target.db, "employment_terms")).toEqual([
    expect.objectContaining({
      pay_unit: "month",
      pay_amount: 150000,
      payments_per_year: 14,
      extra_hour_pay: 1800,
      social_security_rate: 3150,
      pay_to_check: 1,
    }),
  ]);
});

it("leaves no venue after a copy cut off half way, and then copies again", async () => {
  const { administrator } = await fullPractice(source);
  target.db.run(sql`create trigger cut_off before insert on devices
    begin select raise(abort, 'cut off half way'); end`);
  try {
    await expect(goLive(administrator)).rejects.toThrow("cut off half way");
  } finally {
    target.db.run(sql`drop trigger cut_off`);
  }
  for (const table of migratedTableNames(target.db))
    expect(rowsIn(target.db, table), table).toEqual([]);
  await goLive(administrator);
  expect(column(target.db, "devices", "id")).toContain(TILLS.bar);
});

/** Each column holding a secret as the box keeps it: its check value, or sealed. */
const SECRETS = {
  persons: ["pin_hash", "password_hash", "totp_secret", "google_subject"],
  webauthn_credentials: ["credential_id", "public_key"],
  ...{ recovery_codes: ["code_hash"], account_actions: ["code_hash"] },
  ...{ dashboard_sessions: ["token_hash"], devices: ["token_hash"], print_agents: ["token_hash"] },
  ...{ printers: ["poll_token_hash"], dining_tables: ["order_code_hash"] },
  venue_credentials: ["ciphertext"],
};

it("a file from a box holding one of every secret contains none of them", async () => {
  const { cfg, tableCode, invitation } = await fullPractice(source);
  const stored = Object.entries(SECRETS).flatMap(([table, columns]) =>
    columns.flatMap((name) => {
      const values = column(source.db, table, name).filter((value) => value !== null);
      expect(values, `${table}.${name}`).not.toEqual([]);
      return values.map((value) => ({ name: `${table}.${name}`, value }));
    }),
  );
  const missing = (text: string) =>
    stored.filter(({ value }) =>
      value instanceof Uint8Array
        ? !(["hex", "base64"] as const).some((as) => text.includes(Buffer.from(value).toString(as)))
        : !text.includes(String(value)),
    );

  const both = { venue: source.db, node: source.node };
  const versions = await schemaVersionsByModule(both, ALL_MODULES);
  const app = new Hono();
  const deps = { db: source.db, cfg, modules: ALL_MODULES, moduleVersions: versions };
  mountConfigurationExportApi(app, deps, () => {});
  await withTransaction(source.db, (tx) => setFreshManagementSignIn(tx, TYPED.session));
  const cookie = `${MANAGEMENT_COOKIE}=${TYPED.session}`;
  const response = await app.request("/management-api/configuration-export", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ passphrase: "a strong passphrase" }),
  });
  expect(response.status).toBe(200);
  const download = new Uint8Array(await response.arrayBuffer());
  const file = JSON.stringify(decodeConfigurationBundle(download, "a strong passphrase"));
  expect(file).toContain("lewis@example.test");
  expect(missing(file)).toEqual(stored);
  // Six digits could turn up inside an id, so the invitation's code is looked for as a whole value.
  const typed = [...Object.values(TYPED), tableCode, `"${invitation}"`];
  for (const secret of [...typed, ...LOGINS.flatMap(({ value }) => Object.values(value))])
    expect(file).not.toContain(secret);

  const ids = { practiceNodeId: cfg.nodeId, liveNodeId: randomUUID(), sessionId: SESSIONS.ann };
  const parts = { modules: ALL_MODULES, documents: GO_LIVE_DOCUMENTS, versions };
  const box = JSON.stringify(await boxBundle(source.db, { ...ids, ...today }, true, parts));
  expect(missing(box).map(({ name }) => name)).toEqual([
    ...["account_actions.code_hash", "dashboard_sessions.token_hash"],
    ...["venue_credentials.ciphertext", "venue_credentials.ciphertext"],
  ]);
});
