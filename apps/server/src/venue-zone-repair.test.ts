import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  BUSINESS_DAY_SETTINGS,
  readSettings,
  CORE_MIGRATIONS,
  incidents,
  settings as businessDaySettingsTable,
  dayCutoverChanges,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { startManagementSession } from "@waitron/identity";
import {
  ZONE_REPAIR_ALERT_CLAIM,
  confirmVenueZone,
  readVenueZoneRepair,
} from "./venue-zone-repair.js";
import { createAlertRegistry, readHandledAlerts, readOpenAlerts } from "./alerts.js";
import * as zoneContext from "./venue-zone-context.js";
import { TradingAdmission } from "./trading-admission.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
const AT = new Date("2026-10-14T23:30:00.000Z");
const RAW = "Invalid/Zone?token=private-invalid-value";
let scope: { nodeId: string };
let token: string;
let actor: string;
const body = { timeZone: "Europe/Madrid", expectedClockRevision: 1, confirmed: true };
beforeEach(async () => {
  await seedVenue(suite.db, {
    name: "Counter",
    province: "Madrid",
    timeZone: RAW,
    dayCutover: "06:00:00",
    invoiceLocales: ["en-GB"],
  });
  scope = { nodeId: await seedNode(suite.db) };
  const [person] = await seedPersons(suite.db, { displayName: "Manager", role: "manager" });
  actor = person!.id;
  token = (
    await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: actor }),
    )
  ).token;
});
const confirm = (input: unknown = body) =>
  withTransaction(suite.db, (tx) => confirmVenueZone(tx, scope, token, input, AT));
const read = () =>
  withTransaction(suite.db, (tx) =>
    readVenueZoneRepair(tx, scope, token, new TradingAdmission().snapshot(), AT),
  );
const snapshot = () => ({
  venueState: suite.db.all<Record<string, unknown>>(
    sql`select json_extract(v.doc, '$.fiscalTerritory') as fiscal_territory, json_extract(b.doc, '$.timeZone') as time_zone, c.day_cutover from (select doc from settings where module = 'venue') v join settings b on b.module = 'business_day' join day_cutover_changes c on c.effective_business_day = '2000-01-01'`,
  ),
  settings: suite.db.all<Record<string, unknown>>(
    sql`select * from settings where module = 'business_day'`,
  ),
  cutovers: suite.db.all<Record<string, unknown>>(sql`select * from day_cutover_changes`),
  incidents: suite.db.all<Record<string, unknown>>(sql`select * from incidents`),
  orders: suite.db.all<Record<string, unknown>>(sql`select * from working_orders`),
});

describe("atomic unusable-zone confirmation", () => {
  it.each([" Europe/Madrid", "Europe/Madrid "])(
    "repairs unreadable saved %j, but not from a padded confirmation",
    async (timeZone) => {
      await suite.db.run(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${timeZone}) where module = 'business_day'`,
      );
      expect(await read()).toMatchObject({ category: "invalid", eligible: true });
      const before = snapshot();
      await expect(confirm({ ...body, timeZone: " Europe/Madrid " })).rejects.toMatchObject({
        code: "venue.time_zone_invalid",
        params: { reason: "country" },
      });
      expect(snapshot()).toEqual(before);
      expect(await confirm()).toEqual({
        repaired: true,
        clockRevision: 2,
        admission: "restart_required",
      });
      const after = snapshot();
      expect(after.venueState).toEqual(
        before.venueState.map((row) => ({ ...row, time_zone: "Europe/Madrid" })),
      );
      expect(after.cutovers).toEqual(before.cutovers);
      expect(after.orders).toEqual(before.orders);
      expect(after.incidents).toHaveLength(1);
    },
  );
  it("commits only the canonical zone, the next revision and one immediately handled warning", async () => {
    await suite.db.insert(dayCutoverChanges).values([
      { effectiveBusinessDay: "2026-09-01", dayCutover: "05:00:00" },
      { effectiveBusinessDay: "2026-11-01", dayCutover: "07:00:00" },
    ]);
    await seedWorkingOrder(suite.db, { source: "operator_script", orderNumber: 1 });
    const before = snapshot();
    const result = await confirm();
    expect(result).toEqual({ repaired: true, clockRevision: 2, admission: "restart_required" });
    const after = snapshot();
    expect(after.venueState).toEqual(
      before.venueState.map((row) => ({ ...row, time_zone: "Europe/Madrid" })),
    );
    expect(after.cutovers).toEqual(before.cutovers);
    expect(after.orders).toEqual(before.orders);
    expect(
      await suite.db
        .select({ revision: businessDaySettingsTable.revision })
        .from(businessDaySettingsTable)
        .where(eq(businessDaySettingsTable.module, "business_day")),
    ).toEqual([{ revision: 2 }]);
    expect(await suite.db.select().from(incidents)).toEqual([
      {
        id: expect.any(String),
        source: "dashboard",
        deviceId: null,
        saleId: null,
        workingOrderId: null,
        code: "venue.time_zone_repaired",
        severity: "warning",
        detectedAt: AT.toISOString(),
        releaseVersion: null,
        acknowledgedAt: AT.toISOString(),
        acknowledgedBy: actor,
        acknowledgedNote: null,
        params: {
          nodeId: scope.nodeId,
          timeZone: "Europe/Madrid",
          previousRevision: 1,
          clockRevision: 2,
          oldCategory: "invalid",
          oldFingerprint: createHash("sha256").update(RAW).digest("hex"),
        },
      },
    ]);
    expect(JSON.stringify(after.incidents)).not.toContain(RAW);
  });
  it.each(["", "   "])("repairs missing %j without inventing an old zone", async (timeZone) => {
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${timeZone}) where module = 'business_day'`,
    );
    await confirm();
    expect((await suite.db.select().from(incidents))[0]!.params).toMatchObject({
      oldCategory: "missing",
      oldFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(
      suite.db.all<{ timeZone: string }>(
        sql`select json_extract(doc, '$.timeZone') as timeZone from settings where module = 'business_day'`,
      )[0]!.timeZone,
    ).toBe("Europe/Madrid");
  });
  it("refuses an alias of the zone it named, and saves that zone", async () => {
    await suite.db.execute(sql`update taxpayer set country = 'GB'`);
    const before = snapshot();
    await expect(confirm({ ...body, timeZone: "GB" })).rejects.toMatchObject({
      code: "venue.time_zone_invalid",
      params: { reason: "country" },
    });
    expect(snapshot()).toEqual(before);
    await confirm({ ...body, timeZone: "Europe/London" });
    expect(
      suite.db.all<{ timeZone: string }>(
        sql`select json_extract(doc, '$.timeZone') as timeZone from settings where module = 'business_day'`,
      )[0]!.timeZone,
    ).toBe("Europe/London");
  });
  it.each(["Europe/Madrid", "US/Eastern", "Europe/London"])(
    "refuses valid saved %s even with order history",
    async (timeZone) => {
      await suite.db.run(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${timeZone}) where module = 'business_day'`,
      );
      await seedWorkingOrder(suite.db, { source: "operator_script", orderNumber: 1 });
      const before = snapshot();
      await expect(confirm()).rejects.toMatchObject({
        code: "venue.time_zone_repair_not_needed",
        params: {},
      });
      expect(snapshot()).toEqual(before);
    },
  );
  it.each(["Atlantic/Canary", "Europe/London", "Invalid/Zone", "+02:00", ""])(
    "refuses %j for a Madrid venue",
    async (timeZone) => {
      const before = snapshot();
      await expect(confirm({ ...body, timeZone })).rejects.toMatchObject({
        code: "venue.time_zone_invalid",
        params: { reason: "country" },
      });
      expect(snapshot()).toEqual(before);
    },
  );
  it("compares the revision again while the saved zone is still invalid", async () => {
    await suite.db
      .update(businessDaySettingsTable)
      .set({ revision: 4 })
      .where(eq(businessDaySettingsTable.module, "business_day"));
    const before = snapshot();
    await expect(confirm()).rejects.toMatchObject({
      code: "venue.business_day_changed",
      params: {},
    });
    expect(snapshot()).toEqual(before);
    expect(await confirm({ ...body, expectedClockRevision: 4 })).toMatchObject({
      clockRevision: 5,
    });
  });
  it("serializes competing confirmations and refuses a lost-response retry without another event", async () => {
    const results = await Promise.allSettled([confirm(), confirm()]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toEqual([
      {
        status: "rejected",
        reason: expect.objectContaining({ code: "venue.time_zone_repair_not_needed" }),
      },
    ]);
    await expect(confirm()).rejects.toMatchObject({ code: "venue.time_zone_repair_not_needed" });
    expect(await suite.db.select().from(incidents)).toHaveLength(1);
    expect(
      (
        await suite.db
          .select({ revision: businessDaySettingsTable.revision })
          .from(businessDaySettingsTable)
          .where(eq(businessDaySettingsTable.module, "business_day"))
      )[0]!.revision,
    ).toBe(2);
  });
  it("refuses a stale confirmation after a later corruption rather than recording a second success", async () => {
    await confirm();
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Invalid/Again"}) where module = 'business_day'`,
    );
    const before = snapshot();
    await expect(confirm()).rejects.toMatchObject({ code: "venue.business_day_changed" });
    expect(snapshot()).toEqual(before);
    expect(await suite.db.select().from(incidents)).toHaveLength(1);
  });
  it("records a distinct handled event for a later independent corruption", async () => {
    await confirm();
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Invalid/Again"}) where module = 'business_day'`,
    );
    await confirm({ ...body, expectedClockRevision: 2 });
    const rows = await suite.db.select().from(incidents);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.params.clockRevision).sort()).toEqual([2, 3]);
    expect(
      rows.every((row) => row.acknowledgedAt === AT.toISOString() && row.acknowledgedBy === actor),
    ).toBe(true);
  });
  it("rolls back the zone and revision when audit insertion is refused", async () => {
    await suite.db.execute(
      sql`create trigger refuse_zone_audit before insert on incidents begin select raise(abort, 'audit refused'); end`,
    );
    try {
      const before = snapshot();
      await expect(confirm()).rejects.toThrow("audit refused");
      expect(snapshot()).toEqual(before);
    } finally {
      await suite.db.execute(sql`drop trigger refuse_zone_audit`);
    }
  });
  it("keeps malformed retained cutovers as an independent refusal", async () => {
    await suite.db.run(sql`pragma ignore_check_constraints = on`);
    try {
      await seedBusinessDay(suite.db, { dayCutover: "bad" });
    } finally {
      await suite.db.run(sql`pragma ignore_check_constraints = off`);
    }
    const before = snapshot();
    await expect(confirm()).rejects.toMatchObject({
      code: "business_day.clock_invalid",
      params: { reason: "invalid_cutover" },
    });
    expect(snapshot()).toEqual(before);
  });
  it.each(["staff", "supervisor"] as const)(
    "reauthorizes a direct %s caller for both reads and writes",
    async (role) => {
      await setBuiltInRoleForTest(suite.db, actor, role);
      const before = snapshot();
      await expect(read()).rejects.toMatchObject({ code: "authorization.not_permitted" });
      await expect(confirm()).rejects.toMatchObject({ code: "authorization.not_permitted" });
      expect(snapshot()).toEqual(before);
    },
  );
  it("reads the zone to confirm and an independently computed Madrid preview", async () => {
    const before = snapshot();
    expect(await read()).toEqual({
      category: "invalid",
      eligible: true,
      clockRevision: 1,
      suggestion: "Europe/Madrid",
      admission: { state: "unchecked" },
      preview: {
        civilDate: "2026-10-15",
        timeOfDay: "01:30:00",
        businessDay: "2026-10-14",
        dayCutover: "06:00",
      },
    });
    expect(snapshot()).toEqual(before);
  });
  it("exposes the handled incident only through the venue configuration claim", async () => {
    await confirm();
    const deps = {
      registry: createAlertRegistry({ claims: [ZONE_REPAIR_ALERT_CLAIM], sources: [] }),
      now: AT,
      log: () => {},
    };
    const visible = await withTransaction(suite.db, (tx) =>
      readHandledAlerts(tx, deps, new Set(["venue.configure"])),
    );
    expect(visible).toEqual([
      expect.objectContaining({
        code: "venue.time_zone_repaired",
        area: "venue",
        handledBy: "Manager",
        handledAt: AT.toISOString(),
        params: expect.objectContaining({ timeZone: "Europe/Madrid" }),
      }),
    ]);
    expect(
      await withTransaction(suite.db, (tx) =>
        readHandledAlerts(tx, deps, new Set(["venue.view", "system.manage"])),
      ),
    ).toEqual([]);
    expect(
      await withTransaction(suite.db, (tx) =>
        readOpenAlerts(tx, deps, new Set(["venue.configure"])),
      ),
    ).toEqual([]);
  });
  it("names and confirms only the saved province's zone", async () => {
    await seedVenueSettings(suite.db, { province: " 35 " });
    expect(await read()).toMatchObject({
      suggestion: "Atlantic/Canary",
      eligible: true,
      preview: { timeOfDay: "00:30:00" },
    });
    expect(
      suite.db.all<{ timeZone: string }>(
        sql`select json_extract(doc, '$.timeZone') as timeZone from settings where module = 'business_day'`,
      )[0]!.timeZone,
    ).toBe(RAW);
    await expect(confirm()).rejects.toMatchObject({ code: "venue.time_zone_invalid" });
    await confirm({ ...body, timeZone: "Atlantic/Canary" });
    expect((await readSettings(suite.db, BUSINESS_DAY_SETTINGS)).doc.timeZone).toBe(
      "Atlantic/Canary",
    );
  });
  it.each([null, "Unknown legacy province"])(
    "falls back to the country's zone for province %j",
    async (province) => {
      await seedVenueSettings(suite.db, { province });
      expect(await read()).toMatchObject({
        suggestion: "Europe/Madrid",
        preview: { timeOfDay: "01:30:00" },
      });
      expect(await confirm()).toMatchObject({ repaired: true });
    },
  );
  it("still answers, without a preview, when the saved day starts are damaged", async () => {
    await suite.db
      .insert(dayCutoverChanges)
      .values({ effectiveBusinessDay: "2026-02-30", dayCutover: "05:00:00" });
    const view = await read();
    expect(view).toMatchObject({
      category: "invalid",
      eligible: true,
      suggestion: "Europe/Madrid",
    });
    expect(view).not.toHaveProperty("preview");
  });
  it("surfaces a programming error while building the preview", async () => {
    const failure = new TypeError("broken preview");
    const broken = vi.spyOn(zoneContext, "validateRetainedZoneClock").mockImplementation(() => {
      throw failure;
    });
    try {
      await expect(read()).rejects.toBe(failure);
    } finally {
      broken.mockRestore();
    }
  });
  it("still answers, without a preview, after a successful save", async () => {
    await confirm();
    const view = await read();
    expect(view).toMatchObject({
      category: "valid",
      eligible: false,
      clockRevision: 2,
    });
    expect(view).not.toHaveProperty("preview");
  });
  it("names no zone and shows no preview for an unknown stored country", async () => {
    await suite.db.execute(sql`update taxpayer set country = 'ZZ'`);
    const before = snapshot();
    const view = await read();
    expect(view).toMatchObject({
      category: "invalid",
      eligible: true,
      suggestion: null,
    });
    expect(view).not.toHaveProperty("preview");
    await expect(confirm()).rejects.toMatchObject({
      code: "venue.time_zone_invalid",
      params: { reason: "country" },
    });
    expect(snapshot()).toEqual(before);
  });
  it("names the pack's default when no province was saved without silently saving it", async () => {
    await suite.db.execute(sql`update taxpayer set country = 'GB'`);
    await seedVenueSettings(suite.db, { province: null });
    const before = snapshot();
    expect(await read()).toMatchObject({
      suggestion: "Europe/London",
      eligible: true,
    });
    expect(snapshot()).toEqual(before);
  });
  it("shows a valid alias as ineligible and never exposes raw invalid text", async () => {
    expect(JSON.stringify(await read())).not.toContain(RAW);
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"US/Eastern"}) where module = 'business_day'`,
    );
    expect(await read()).toMatchObject({ category: "valid", eligible: false });
  });
});

it("the zone repair returns the saved document revision", async () => {
  expect(await confirm({ ...body, expectedClockRevision: 1 })).toEqual({
    repaired: true,
    clockRevision: 2,
    admission: "restart_required",
  });
  expect(await readSettings(suite.db, BUSINESS_DAY_SETTINGS)).toEqual({
    doc: { timeZone: "Europe/Madrid" },
    revision: 2,
  });
});
