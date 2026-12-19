import { randomUUID } from "node:crypto";
import { withFoldedPersonKeys } from "@waitron/db";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import * as api from "./index.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { persons } from "./schema/identity/persons.js";
import { settings } from "./schema/settings.js";
import * as seeds from "./testing/seed.js";
import { useVenueDb } from "./testing/venue-db.js";
import { withTransaction } from "./tenancy.js";

const doc = {
  cloudVenueId: null,
  streamId: null,
  name: "Harbour restaurant",
  fiscalTerritory: "ES-common",
  addressLine1: "1 Main Street",
  addressLine2: null,
  postalCode: "10001",
  city: "Harbour",
  province: "Coast",
  invoiceLocales: ["en", "es"],
  contentLanguages: null,
  defaultContentLanguage: null,
  holidayArea: null,
  privacyNoticeUrl: null,
  privacyEmail: null,
  bankAccount: null,
  staffLanguage: null,
};

describe("the venue document", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  it("keeps the preparation source bound to a node and distinct printed paths", () => {
    const menu = { id: randomUUID(), address: "lunch", published: true, online: true };
    const source = {
      origin: "https://cloud.example.test",
      venueId: randomUUID(),
      installationId: randomUUID(),
      remoteAccess: true,
      cloudBackups: false,
      menus: [menu],
    };
    const saved = { ...source, nodeId: randomUUID(), menus: [{ ...menu, hash: "a".repeat(64) }] };
    expect(api.isPreparationSource({ ...saved, menus: [menu] }, true)).toBe(false);
    expect(api.isPreparationSource({ ...source, menus: saved.menus })).toBe(false);
    expect(
      api.isPreparationSource({ ...saved, menus: [{ ...menu, hash: "x".repeat(64) }] }, true),
    ).toBe(false);
    expect(api.VENUE_SETTINGS.parse({ ...doc, preparation: saved })).toEqual({
      ok: true,
      doc: { ...doc, preparation: saved },
    });
    expect(api.VENUE_SETTINGS.parse({ ...doc, preparation: source })).toEqual({
      ok: false,
      field: "preparation",
    });
    expect(api.isPreparationSource({ ...saved, nodeId: "invalid" }, true)).toBe(false);
    for (const entry of [
      menu,
      { ...menu, online: false, address: null },
      { ...menu, online: false, published: false },
    ])
      expect(api.isPreparationSource({ ...source, menus: [entry] })).toBe(true);
    for (const invalid of [
      { ...source, origin: "http://cloud.example.test" },
      { ...source, origin: source.origin + "/" },
      { ...source, code: "secret" },
      { ...source, menus: [menu, { ...menu, address: "dinner" }] },
      { ...source, menus: [menu, { ...menu, id: randomUUID() }] },
      { ...source, menus: [{ ...menu, address: null }] },
      { ...source, menus: [{ ...menu, published: false }] },
    ])
      expect(api.isPreparationSource(invalid)).toBe(false);
  });

  it("parses a venue without an operation description", () => {
    const without = doc;
    expect(api.VENUE_SETTINGS.parse(without)).toEqual({ ok: true, doc: without });
  });

  it("declares a non-transferring core document with invalid defaults", () => {
    expect(api.VENUE_SETTINGS).toMatchObject({ module: "venue", version: 1, transfers: false });
    expect(api.VENUE_SETTINGS.defaults()).toEqual({
      cloudVenueId: null,
      streamId: null,
      name: "",
      fiscalTerritory: "ES-common",
      addressLine1: null,
      addressLine2: null,
      postalCode: null,
      city: null,
      province: null,
      invoiceLocales: ["es"],
      contentLanguages: null,
      defaultContentLanguage: null,
      holidayArea: null,
      privacyNoticeUrl: null,
      privacyEmail: null,
      bankAccount: null,
      staffLanguage: null,
    });
    expect(api.VENUE_SETTINGS.parse(api.VENUE_SETTINGS.defaults())).toEqual({
      ok: false,
      field: "name",
    });
  });

  it("reads a document saved without a bank account as having none", () => {
    const { bankAccount: _none, ...older } = doc;
    void _none;
    expect(api.VENUE_SETTINGS.parse(older)).toEqual({ ok: true, doc });
  });

  it("parses a stored bank account and refuses one that is not stored as saved", () => {
    const iban = "ES9121000418450200051332";
    for (const bankAccount of [
      { iban, bankName: "Openbank" },
      { iban, bankName: null },
      { iban, bankName: "Banco ".repeat(200).trim() },
    ])
      expect(api.VENUE_SETTINGS.parse({ ...doc, bankAccount })).toEqual({
        ok: true,
        doc: { ...doc, bankAccount },
      });
    for (const bankAccount of [
      "ES9121000418450200051332",
      [],
      {},
      { iban, bankName: "Openbank", swift: "X" },
      { iban: "ES91 2100 0418 4502 0005 1332", bankName: null },
      { iban: "es9121000418450200051332", bankName: null },
      { iban: "ES91210004184502000513", bankName: null },
      { iban: 7, bankName: null },
      { iban, bankName: "  " },
      { iban, bankName: 7 },
      { iban },
    ])
      expect(api.VENUE_SETTINGS.parse({ ...doc, bankAccount })).toEqual({
        ok: false,
        field: "bankAccount",
      });
  });

  it("reads a stored IBAN whose format is valid but whose checksum is not, leaving the checksum to saving", () => {
    const bankAccount = { iban: "ES9121000418450200051333", bankName: null };
    expect(api.VENUE_SETTINGS.parse({ ...doc, bankAccount })).toEqual({
      ok: true,
      doc: { ...doc, bankAccount },
    });
  });

  it("reads a stored IBAN that its country's format refuses, leaving that check to saving", () => {
    for (const iban of ["DE5137040044053201300", "ES08A1000418450200051332"]) {
      const bankAccount = { iban, bankName: null };
      expect(api.VENUE_SETTINGS.parse({ ...doc, bankAccount })).toEqual({
        ok: true,
        doc: { ...doc, bankAccount },
      });
    }
  });

  it("parses a trimmed name and refuses each malformed field", () => {
    expect(api.VENUE_SETTINGS.parse({ ...doc, name: "  Harbour restaurant  " })).toEqual({
      ok: true,
      doc,
    });
    for (const name of ["", "  ", null, 5])
      expect(api.VENUE_SETTINGS.parse({ ...doc, name })).toEqual({ ok: false, field: "name" });
    for (const field of ["addressLine1", "addressLine2", "postalCode", "city", "province"])
      expect(api.VENUE_SETTINGS.parse({ ...doc, [field]: 42 })).toEqual({ ok: false, field });
    for (const value of [null, [], "venue"])
      expect(api.VENUE_SETTINGS.parse(value)).toEqual({ ok: false, field: "doc" });
    expect(api.VENUE_SETTINGS.parse({ ...doc, extra: true })).toEqual({
      ok: false,
      field: "extra",
    });
  });

  it.each(["privacyNoticeUrl", "privacyEmail"] as const)(
    "checks the required privacy field %s",
    (field) => {
      for (const value of [undefined, 42, "invalid", ""]) {
        expect(api.VENUE_SETTINGS.parse({ ...doc, [field]: value })).toEqual({ ok: false, field });
      }
      const privacy = {
        privacyNoticeUrl: "https://example.test/privacy",
        privacyEmail: "privacy@example.test",
      };
      expect(api.VENUE_SETTINGS.parse({ ...doc, ...privacy })).toEqual({
        ok: true,
        doc: { ...doc, ...privacy },
      });
    },
  );

  it.each([[], ["es", "ca", "en"], ["es", "es"], [""], "es"].map((value) => [value]))(
    "refuses invalid receipt languages %j",
    (invoiceLocales) => {
      const result = api.VENUE_SETTINGS.parse({ ...doc, invoiceLocales });
      expect(result).toEqual({ ok: false, field: "invoiceLocales" });
    },
  );

  it("parses the optional content languages and holiday area", () => {
    const fields = {
      contentLanguages: ["en", "fr"],
      defaultContentLanguage: "fr",
      holidayArea: { country: "ZZ", provinceCode: "30", cityKey: "villa real", areaKey: "isle-a" },
    };
    expect(api.VENUE_SETTINGS.parse({ ...doc, ...fields })).toEqual({
      ok: true,
      doc: { ...doc, ...fields },
    });
  });

  it.each([
    { contentLanguages: [], defaultContentLanguage: "en" },
    { contentLanguages: ["en", "en"], defaultContentLanguage: "en" },
    { contentLanguages: ["en"], defaultContentLanguage: "fr" },
    { contentLanguages: ["en"], defaultContentLanguage: null },
    { contentLanguages: null, defaultContentLanguage: "en" },
    {
      contentLanguages: Array.from({ length: 201 }, (_, i) => `language-${i}`),
      defaultContentLanguage: "language-0",
    },
  ])("refuses an invalid content-language policy %j", (fields) => {
    const result = api.VENUE_SETTINGS.parse({ ...doc, ...fields });
    expect(result).toEqual({ ok: false, field: "contentLanguages" });
  });

  it.each([
    {},
    [],
    "area",
    { country: "ZZ", provinceCode: "30", cityKey: "", areaKey: null },
    { country: "ZZ", provinceCode: "30", cityKey: "villa real", areaKey: 5 },
  ])("refuses an invalid holiday area %j", (holidayArea) => {
    const result = api.VENUE_SETTINGS.parse({ ...doc, holidayArea });
    expect(result).toEqual({ ok: false, field: "holidayArea" });
  });

  it("stores Cloud and stream identities as nullable venue document fields", () => {
    const identities = {
      cloudVenueId: "11111111-1111-4111-8111-111111111111",
      streamId: "22222222-2222-4222-8222-222222222222",
    };
    expect(api.VENUE_SETTINGS.parse({ ...doc, ...identities })).toEqual({
      ok: true,
      doc: { ...doc, ...identities },
    });
    for (const field of ["cloudVenueId", "streamId"])
      for (const value of [42, [], ""])
        expect(api.VENUE_SETTINGS.parse({ ...doc, [field]: value })).toEqual({
          ok: false,
          field,
        });
  });

  it("reads a venue document saved without a working language as having none", () => {
    const stored: Record<string, unknown> = { ...doc };
    delete stored.staffLanguage;
    expect(api.VENUE_SETTINGS.parse(stored)).toEqual({ ok: true, doc });
  });

  it("keeps a saved working language and refuses one that is not a starter language", () => {
    expect(api.VENUE_SETTINGS.parse({ ...doc, staffLanguage: "ca-ES-valencia" })).toEqual({
      ok: true,
      doc: { ...doc, staffLanguage: "ca-ES-valencia" },
    });
    for (const value of ["fr", "", 42, "ES"])
      expect(api.VENUE_SETTINGS.parse({ ...doc, staffLanguage: value })).toEqual({
        ok: false,
        field: "staffLanguage",
      });
  });

  it("reads the saved working language, or none", async () => {
    await seedVenueSettings(suite.db);
    expect(await api.readVenueStaffLanguage(suite.db)).toBeNull();
    await withTransaction(suite.db, (tx) => api.saveVenueFields(tx, { staffLanguage: "gl" }, null));
    expect(await api.readVenueStaffLanguage(suite.db)).toBe("gl");
  });

  it("reads an existing venue document without identities as not connected", () => {
    const stored: Record<string, unknown> = { ...doc };
    delete stored.cloudVenueId;
    delete stored.streamId;
    expect(api.VENUE_SETTINGS.parse(stored)).toEqual({ ok: true, doc });
  });

  it("makes one stream identity and keeps it across unrelated venue saves", async () => {
    await seedVenueSettings(suite.db);
    expect(await api.readStreamId(suite.db)).toBeNull();
    const id = await withTransaction(suite.db, api.ensureStreamId);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    await withTransaction(suite.db, (tx) =>
      api.saveVenueFields(tx, { name: "Renamed venue" }, null),
    );
    expect(await withTransaction(suite.db, api.ensureStreamId)).toBe(id);
    expect(await api.readStreamId(suite.db)).toBe(id);
  });

  it("reads Cloud's venue identity back from the venue document", async () => {
    await seedVenueSettings(suite.db);
    expect(await api.readCloudVenueId(suite.db)).toBeNull();
    const id = "33333333-3333-4333-8333-333333333333";
    await withTransaction(suite.db, (tx) => api.saveCloudVenueId(tx, id));
    expect(await api.readCloudVenueId(suite.db)).toBe(id);
    expect((await api.readVenueSettings(suite.db)).doc.cloudVenueId).toBe(id);
  });

  it("forgets Cloud's venue identity and keeps the rest of the venue document", async () => {
    await seedVenueSettings(suite.db);
    await withTransaction(suite.db, (tx) =>
      api.saveCloudVenueId(tx, "33333333-3333-4333-8333-333333333333"),
    );
    const before = (await api.readVenueSettings(suite.db)).doc;
    await withTransaction(suite.db, (tx) =>
      api.saveVenueFields(tx, { skippedMenus: ["Lunch"] }, null),
    );
    expect((await api.readVenueSettings(suite.db)).doc.skippedMenus).toEqual(["Lunch"]);
    await withTransaction(suite.db, api.forgetCloudVenueId);
    expect(await api.readCloudVenueId(suite.db)).toBeNull();
    expect((await api.readVenueSettings(suite.db)).doc).toEqual({ ...before, cloudVenueId: null });
  });

  it("refuses a missing venue document", async () => {
    await expect(withTransaction(suite.db, api.readVenue)).rejects.toMatchObject({
      code: "venue.not_found",
      params: {},
    });
  });

  it("merges document fields with the remaining venue fields and reads place in the clock query", async () => {
    await withTransaction(suite.db, (tx) => api.createVenueSettings(tx, doc, null));
    await seeds.seedBusinessDay(suite.db, { timeZone: "Europe/London", dayCutover: "04:00:00" });
    expect(await withTransaction(suite.db, api.readVenue)).toEqual({
      name: doc.name,
      addressLine1: doc.addressLine1,
      addressLine2: doc.addressLine2,
      postalCode: doc.postalCode,
      city: doc.city,
      province: doc.province,
      invoiceLocales: ["en", "es"],
      fiscalTerritory: "ES-common",
      timeZone: "Europe/London",
      dayCutover: "04:00:00",
    });
    expect((await withTransaction(suite.db, api.readVenueClockAndPlace)).place).toEqual({
      province: "Coast",
      city: "Harbour",
      holidayArea: null,
    });
  });

  it("reads receipt languages from the document without other venue settings", async () => {
    await withTransaction(suite.db, (tx) => api.createVenueSettings(tx, doc, null));
    expect(await api.readVenueInvoiceLocales(suite.db)).toEqual(["en", "es"]);
  });

  it("keeps unspecified fields and records the saver and next revision", async () => {
    const [person] = await suite.db
      .insert(persons)
      .values(withFoldedPersonKeys({ displayName: "Owner" }))
      .returning();
    await withTransaction(suite.db, (tx) => api.createVenueSettings(tx, doc, null));
    await withTransaction(suite.db, (tx) =>
      api.saveVenueFields(tx, { name: "New name" }, person!.id),
    );
    expect(await withTransaction(suite.db, api.readVenueSettings)).toEqual({
      doc: { ...doc, name: "New name" },
      revision: 2,
    });
    expect((await suite.db.select().from(settings))[0]!.updatedBy).toBe(person!.id);
    await expect(
      withTransaction(suite.db, (tx) => api.createVenueSettings(tx, doc, null)),
    ).rejects.toMatchObject({
      code: "settings.out_of_date",
      params: { module: "venue", revision: 2 },
    });
  });

  it("creates a seed once, then overwrites only explicit fields", async () => {
    await seeds.seedVenueSettings(suite.db);
    expect(await api.readVenueSettings(suite.db)).toEqual({
      doc: {
        cloudVenueId: null,
        streamId: null,
        name: "Test venue",
        fiscalTerritory: "ES-common",
        addressLine1: null,
        addressLine2: null,
        postalCode: null,
        city: null,
        province: null,
        invoiceLocales: ["es"],
        contentLanguages: null,
        defaultContentLanguage: null,
        holidayArea: null,
        privacyNoticeUrl: null,
        privacyEmail: null,
        bankAccount: null,
        staffLanguage: null,
      },
      revision: 1,
    });
    await seeds.seedVenueSettings(suite.db, doc);
    await seeds.seedVenueSettings(suite.db, { name: "Renamed" });
    expect(await api.readVenueSettings(suite.db)).toEqual({
      doc: { ...doc, name: "Renamed" },
      revision: 3,
    });
  });

  it("the joined clock read refuses the same invalid document version as the settings reader", async () => {
    await withTransaction(suite.db, (tx) => api.createVenueSettings(tx, doc, null));
    await suite.db.update(settings).set({ version: 2 }).where(eq(settings.module, "venue"));
    for (const read of [api.readVenueSettings, api.readVenueClockAndPlace])
      await expect(withTransaction<unknown>(suite.db, read)).rejects.toMatchObject({
        code: "settings.invalid",
        params: { module: "venue", field: "version", version: 2 },
      });
  });
});

describe("the business-day document", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  it("keeps an invalid zone as stored so the repair can read it", async () => {
    await withTransaction(suite.db, (tx) =>
      api.saveSettings(tx, api.BUSINESS_DAY_SETTINGS, {
        doc: { timeZone: "Europe/Nowhere" },
        expectedRevision: 0,
        personId: null,
      }),
    );
    expect(await api.readSettings(suite.db, api.BUSINESS_DAY_SETTINGS)).toEqual({
      doc: { timeZone: "Europe/Nowhere" },
      revision: 1,
    });
    expect(api.BUSINESS_DAY_SETTINGS.parse({ timeZone: null })).toEqual({
      ok: false,
      field: "timeZone",
    });
  });

  it("reads the zone and territory from the documents", async () => {
    await withTransaction(suite.db, async (tx) => {
      await api.createVenueSettings(tx, { ...doc, fiscalTerritory: "ES-canary" }, null);
      await api.saveSettings(tx, api.BUSINESS_DAY_SETTINGS, {
        doc: { timeZone: "Atlantic/Canary" },
        expectedRevision: 0,
        personId: null,
      });
    });
    await suite.db
      .insert(api.dayCutoverChanges)
      .values({ effectiveBusinessDay: "2000-01-01", dayCutover: "06:00:00" });
    expect(await withTransaction(suite.db, api.readVenue)).toMatchObject({
      timeZone: "Atlantic/Canary",
      fiscalTerritory: "ES-canary",
    });
  });

  it("refuses a venue with no business-day document", async () => {
    await withTransaction(suite.db, (tx) => api.createVenueSettings(tx, doc, null));
    for (const read of [api.readVenue, api.readVenueClock])
      await expect(withTransaction<unknown>(suite.db, read)).rejects.toMatchObject({
        code: "venue.not_found",
        params: {},
      });
  });

  it("reads the business-day revision from its document", async () => {
    await withTransaction(suite.db, async (tx) => {
      await api.saveSettings(tx, api.BUSINESS_DAY_SETTINGS, {
        doc: { timeZone: "Europe/London" },
        expectedRevision: 0,
        personId: null,
      });
      await api.saveSettings(tx, api.BUSINESS_DAY_SETTINGS, {
        doc: { timeZone: "Europe/London" },
        expectedRevision: 1,
        personId: null,
      });
    });
    expect(await api.readBusinessDayRevision(suite.db)).toBe(2);
  });

  it("uses the first day-start row as the base and later rows as ordered changes", async () => {
    await withTransaction(suite.db, async (tx) => {
      await api.createVenueSettings(tx, doc, null);
      await api.saveSettings(tx, api.BUSINESS_DAY_SETTINGS, {
        doc: { timeZone: "Europe/London" },
        expectedRevision: 0,
        personId: null,
      });
      await tx.run(sql`insert into day_cutover_changes (effective_business_day, day_cutover)
        values ('2026-12-01', '05:00:00'), ('2000-01-01', '06:00:00')`);
    });
    expect(await withTransaction(suite.db, api.readVenueClock)).toEqual({
      timeZone: "Europe/London",
      dayCutover: "06:00",
      cutoverChanges: [{ effectiveBusinessDay: "2026-12-01", dayCutover: "05:00" }],
    });
    await suite.db.run(sql`delete from day_cutover_changes`);
    await expect(withTransaction(suite.db, api.readVenueClock)).rejects.toMatchObject({
      code: "venue.not_found",
    });
  });

  it("the clock fixture replaces only an explicit cutover and keeps the document revision", async () => {
    await seeds.seedVenue(suite.db);
    await seeds.seedBusinessDay(suite.db, { dayCutover: "04:30" });
    await seeds.seedBusinessDay(suite.db);
    expect((await api.readVenueClock(suite.db)).dayCutover).toBe("04:30");
    expect(await api.readBusinessDayRevision(suite.db)).toBe(1);
  });

  it("refuses an empty fiscal territory", () => {
    expect(api.VENUE_SETTINGS.parse({ ...doc, fiscalTerritory: "" })).toEqual({
      ok: false,
      field: "fiscalTerritory",
    });
  });
});
