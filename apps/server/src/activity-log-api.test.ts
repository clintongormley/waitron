import { createMenu, addProductToMenu } from "@waitron/menu";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import {
  seedKitchenStation,
  seedDevice,
  seedPerson,
  seedVenue,
  seedWorkingOrder,
  seedZone,
} from "@waitron/db/testing/seed.js";
import {
  CORE_MIGRATIONS,
  activityLog,
  drawerOpens,
  printers,
  staffRoles,
  products,
  parties,
  partyTables,
  persons,
  recordActivity,
  roles,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { BUILT_IN_LABEL, PERSON_ROLE_NAMES } from "@waitron/shared";
import { ensureBuiltInRoles, withPassiveManagementRead } from "@waitron/identity";
import { openManagementSession } from "@waitron/identity/test/fixtures.js";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { createTable } from "./testing/live-table.js";
import { mountManagementApi } from "./management-api.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function fixture(permission: "person.admin" | "report.view" = "person.admin") {
  await seedVenue(suite.db, { timeZone: "Europe/Madrid", dayCutover: "06:00:00" });
  const { personId, token } = await openManagementSession(suite.db);
  const { manager } = await withTransaction(suite.db, ensureBuiltInRoles);
  await suite.db
    .update(roles)
    .set({ permissions: [permission] })
    .where(eq(roles.id, manager));
  await suite.db.update(persons).set({ displayName: "Ana Ruiz" }).where(eq(persons.id, personId));
  const app = new Hono();
  mountManagementApi(
    app,
    {
      db: suite.db,
      cfg: { nodeId: crypto.randomUUID() },
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
    },
    () => {},
  );
  const get = (query = "", signedIn = true) =>
    app.request("/management-api/activity-log?" + query, {
      headers: signedIn ? { cookie: `waitron_management_session=${token}` } : {},
    });
  return { get, personId, manager };
}

it("requires a session and Manage staff permissions even for a report reader", async () => {
  const { get } = await fixture("report.view");
  expect((await get("", false)).status).toBe(401);
  const refused = await get();
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({
    error: { code: "authorization.not_permitted", params: { permission: "person.admin" } },
  });
});

it("extends the session on searches but not automatic refreshes", async ({ onTestFinished }) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { get } = await fixture();
  const start = Date.now();
  vi.setSystemTime(start + 20 * 60000);
  expect((await get("search=Ana")).status).toBe(200);
  vi.setSystemTime(start + 35 * 60000);
  expect((await withPassiveManagementRead(() => get())).status).toBe(200);
  vi.setSystemTime(start + 51 * 60000);
  expect((await get()).status).toBe(401);
});

it("allows person.admin alone and neither sends nor searches private download fields", async () => {
  const { get, personId } = await fixture();
  const entry = await withTransaction(suite.db, (tx) =>
    recordActivity(tx, {
      kind: "backup.downloaded",
      personId,
      subjectId: "privatebox",
      data: { bytes: 78654321 },
    }),
  );
  const response = await get("group=downloads");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    page: 0,
    total: 1,
    people: [{ id: personId, name: "Ana Ruiz" }],
    rows: [
      {
        id: entry.id,
        at: entry.at.toISOString(),
        who: "Ana Ruiz",
        sentence: "Downloaded a backup",
      },
    ],
  });
  for (const search of ["privatebox", "78654321"]) {
    expect(await (await get("group=downloads&search=" + search)).json()).toMatchObject({
      total: 0,
      rows: [],
    });
  }
});

it("refuses unknown, repeated and malformed query values", async () => {
  const { get } = await fixture();
  for (const query of [
    "raw=yes",
    "page=1&page=2",
    "page=-1",
    "page=9007199254740991",
    "locale=xx",
    "group=private",
    "who=invalid",
  ]) {
    expect((await get(query)).status, query).toBe(400);
  }
});

it("searches Spanish words before paging, with newest insert first on ties and a rolling cutoff", async () => {
  const { get, personId } = await fixture();
  const at = new Date(Date.now() - 60000);
  const ids = await withTransaction(suite.db, async (tx) => {
    const ids: string[] = [];
    for (let i = 0; i < 52; i++) {
      const saved = await recordActivity(tx, {
        kind: "backup.downloaded",
        personId,
        subjectId: "box",
        data: { bytes: i },
        at: i === 0 ? new Date(at.getTime() - 30 * 86400000) : at,
      });
      ids.push(saved.id);
    }
    return ids;
  });
  const query = "locale=es-ES&search=copia&who=" + personId;
  const response = await get(query);
  expect(response.status).toBe(200);
  const first = await response.json();
  expect(first.total).toBe(51);
  expect(first.rows).toHaveLength(50);
  expect(first.rows[0]).toMatchObject({ id: ids[51], sentence: "Copia de seguridad descargada" });
  const last = await (await get(query + "&page=1")).json();
  expect(await (await get(query + "&page=2")).json()).toEqual(last);
  expect(last.page).toBe(1);
  expect(last.rows).toEqual([expect.objectContaining({ id: ids[1] })]);
  expect((await (await get("locale=en-GB&search=copia")).json()).total).toBe(0);
});

it("uses the venue cutover for today and both ends of a range, within retention", async ({
  onTestFinished,
}) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  vi.setSystemTime(new Date("2027-01-03T02:00:00Z"));
  const { get, personId } = await fixture();
  const ids = await withTransaction(suite.db, async (tx) => {
    const ids: string[] = [];
    for (const stamp of [
      "2026-12-01T10:00",
      "2027-01-01T05:00",
      "2027-01-02T04:59",
      "2027-01-02T05:00",
      "2027-01-03T01:00",
    ]) {
      const entry = await recordActivity(tx, {
        kind: "backup.downloaded",
        personId,
        subjectId: "box",
        data: { bytes: 11 },
        at: new Date(stamp + ":00Z"),
      });
      ids.push(entry.id);
    }
    return ids;
  });
  async function downloads(query: string) {
    const res = await get("group=downloads&" + query);
    expect(res.status, query).toBe(200);
    return (await res.json()).rows.map((row: { id: string }) => row.id);
  }
  const quietDay = await get("from=2026-12-30&to=2026-12-30&who=" + personId);
  expect(await quietDay.json()).toMatchObject({
    total: 0,
    people: [{ id: personId, name: "Ana Ruiz" }],
  });
  expect(await downloads("period=today")).toEqual([ids[4], ids[3]]);
  expect(await downloads("from=2027-01-01&to=2027-01-01")).toEqual([ids[2], ids[1]]);
  expect(await downloads("from=2026-12-01&to=2027-01-02")).toEqual(ids.slice(1).reverse());
  for (const query of [
    "from=2027-01-01",
    "to=2027-01-01",
    "from=2027-01-03&to=2027-01-02",
    "from=2026-12-32&to=2027-01-03",
    "period=today&from=2027-01-01&to=2027-01-01",
    "period=forever",
  ]) {
    expect((await get(query)).status, query).toBe(400);
  }
});

it("shows backup settings and removal separately, excluding archive saves and unknown kinds from choices and counts", async () => {
  const { get, personId } = await fixture();
  await withTransaction(suite.db, async (tx) => {
    await recordActivity(tx, {
      kind: "credentials.saved",
      subjectId: "backup.archive",
      personId,
      data: { keyVersion: 7 },
    });
    await recordActivity(tx, {
      kind: "settings.saved",
      subjectId: "backup",
      personId,
      data: { revision: 7 },
    });
    await recordActivity(tx, {
      kind: "credentials.removed",
      subjectId: "backup.archive",
      personId,
      data: { keyVersion: 7 },
    });
    const omitted = [
      "future.private",
      "menu.deleted",
      "photo.deleted",
      "product.deleted",
      "handover.old_box_data_downloaded",
    ];
    for (const kind of omitted)
      await tx.insert(activityLog).values({
        at: new Date(),
        kind,
        subjectKind: "settings",
        subjectId: "backup",
        personId: null,
        data: { secret: "private" },
      });
  });
  const result = await (await get("group=settings")).json();
  expect(result).toEqual({
    page: 0,
    total: 2,
    people: [{ id: personId, name: "Ana Ruiz" }],
    rows: [
      {
        id: expect.any(String),
        at: expect.any(String),
        who: "Ana Ruiz",
        sentence: "Removed the connection to the backup storage",
      },
      {
        id: expect.any(String),
        at: expect.any(String),
        who: "Ana Ruiz",
        sentence: "Saved settings: Backups",
      },
    ],
  });
  expect((await (await get("search=private")).json()).total).toBe(0);
  expect((await (await get("who=box")).json()).total).toBe(0);
});

it("searches the displayed login method and names the person signed out by the box", async () => {
  const { get, personId } = await fixture();
  await withTransaction(suite.db, (tx) =>
    recordActivity(tx, {
      kind: "dashboard.signed_out",
      subjectId: personId,
      personId: null,
      data: { reason: "break_glass" },
    }),
  );
  expect((await (await get("group=logins&search=password")).json()).rows).toMatchObject([
    { who: "Ana Ruiz", sentence: "Logged in to the Dashboard", detail: "With a password" },
  ]);
  await suite.db.update(persons).set({ displayName: "Anonymous" }).where(eq(persons.id, personId));
  const filtered = await (await get("who=box&search=anonymous")).json();
  expect(filtered.people).toContainEqual({ id: personId, name: "Anonymous" });
  expect(filtered.rows).toMatchObject([
    { who: "The box", sentence: "Logged Anonymous out of the Dashboard" },
  ]);
  expect((await (await get("search=Ruiz")).json()).total).toBe(0);
});

it("searches current service names and credits only a separate approver", async () => {
  const { get, personId } = await fixture();
  const subjectId = await seedKitchenStation(suite.db, { name: "Grill", isDefault: false });
  const sendsTo = await seedKitchenStation(suite.db, { name: "Kitchen", isDefault: false });
  const authorizedBy = await seedPerson(suite.db, { displayName: "Jo" });
  const zone = await seedZone(suite.db, { name: "Terrace" });
  const businessDay = "2027-01-01";
  await withTransaction(suite.db, async (tx) => {
    await recordActivity(tx, {
      kind: "station.closed_for_day",
      personId,
      subjectId,
      data: { businessDay, sendsTo, authorizedBy },
    });
    await recordActivity(tx, {
      kind: "station.reopened",
      personId,
      subjectId,
      data: { businessDay, sendsTo: null, authorizedBy: personId },
    });
    await recordActivity(tx, {
      kind: "zone.closed_action_confirmed",
      personId,
      subjectId: zone.id,
      data: { closesAt: "23:00" },
    });
  });
  const result = await (await get("group=service")).json();
  expect(result).toMatchObject({
    total: 3,
    people: [{ id: personId, name: "Ana Ruiz" }],
    rows: [
      { sentence: "Carried on in Terrace after it closed at 23:00" },
      { sentence: "Reopened Grill" },
      {
        sentence: "Closed Grill for the day",
        detail: "Its tickets go to Kitchen · Approved by Jo",
      },
    ],
  });
  expect(result.rows[1]).not.toHaveProperty("detail");
  for (const locale of ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"]) {
    const { rows } = await (await get("group=service&locale=" + locale)).json();
    expect(rows.map((row: { sentence: string }) => row.sentence)).toEqual([
      expect.stringMatching(/^.+ Terrace /),
      expect.stringMatching(/^.+ Grill /),
      expect.stringMatching(/^.+ Grill /),
    ]);
  }
  await suite.db
    .update(persons)
    .set({ displayName: "Anonymous" })
    .where(eq(persons.id, authorizedBy));
  expect(await (await get("group=service&search=anonymous")).json()).toMatchObject({
    total: 1,
    rows: [{ detail: "Its tickets go to Kitchen · Approved by Anonymous" }],
  });
});

it("separates guest phone answers from staff and shows only counts and table or counter order", async () => {
  const { get, personId } = await fixture();
  const zone = await seedZone(suite.db, { name: "Garden" });
  const partyId = crypto.randomUUID();
  await withTransaction(suite.db, async (tx) => {
    const table = await createTable(tx, { zoneId: zone.id, label: "Table 5" });
    await tx.insert(parties).values({ id: partyId, openedBy: personId, name: "Private" });
    await tx.insert(partyTables).values({ partyId, tableId: table.id });
    const order = await seedWorkingOrder(tx, { orderNumber: 214 });
    const kind = "party.allergy_answered";
    await recordActivity(tx, {
      kind,
      personId: null,
      subjectId: partyId,
      data: { customer: true, answer: "allergies", guestCount: 1 },
    });
    await recordActivity(tx, {
      kind,
      personId,
      subjectId: order.id,
      data: { answer: "none", guestCount: 0 },
    });
  });
  const guest = await (await get("group=service&who=guest")).json();
  expect(guest.rows).toMatchObject([
    {
      who: "Guest",
      sentence: "Recorded allergies for 1 guest: Table 5",
      detail: "On their own phone",
    },
  ]);
  expect(guest.people).toContainEqual({ id: "guest", name: "Guest" });
  expect((await (await get("who=box")).json()).total).toBe(0);
  expect((await (await get("group=service&who=" + personId)).json()).rows).toMatchObject([
    { who: "Ana Ruiz", sentence: "Recorded no allergies: order\u00a0214" },
  ]);
  expect((await (await get("search=Private")).json()).total).toBe(0);
});

it("distinguishes translated roles and links only subjects the reader may open", async () => {
  const { get, personId, manager } = await fixture();
  const data = { name: "Chef" };
  const [role] = await suite.db.insert(staffRoles).values(data).returning();
  const name = PERSON_ROLE_NAMES.manager["ca-ES"];
  const qualifier = BUILT_IN_LABEL["ca-ES"].toLowerCase();
  await suite.db.insert(roles).values({ name, nameFolded: name.toLowerCase() });
  await withTransaction(suite.db, async (tx) => {
    await recordActivity(tx, { kind: "job_role.created", personId, subjectId: role!.id, data });
    await recordActivity(tx, {
      kind: "access_role.member_added",
      personId,
      subjectId: personId,
      data: { roleId: manager, builtInKey: "manager", name: null },
    });
  });
  const targets = async () => {
    const { rows } = await (await get("group=staff")).json();
    return rows.map((row: { target?: unknown }) => row.target);
  };
  expect(await targets()).toEqual([undefined, undefined]);
  const permissions = ["person.admin", "person.manage", "schedule.manage"];
  await suite.db.update(roles).set({ permissions }).where(eq(roles.id, manager));
  expect(await targets()).toEqual([
    { kind: "person", id: personId },
    { kind: "job_role", id: role!.id },
  ]);
  const hiddenAt = new Date().toISOString();
  await suite.db.update(staffRoles).set({ hiddenAt }).where(eq(staffRoles.id, role!.id));
  expect((await targets())[1]).toBeUndefined();
  expect(await (await get("locale=ca-ES&group=staff&search=" + qualifier)).json()).toMatchObject({
    rows: [{ sentence: expect.stringContaining(name + " (" + qualifier + ")") }],
  });
});

it("finds added and removed permissions by the label staff see, never by the stored key", async () => {
  const { get, personId, manager } = await fixture();
  await withTransaction(suite.db, async (tx) => {
    for (const kind of [
      "access_role.permission_added",
      "access_role.permission_removed",
    ] as const) {
      await recordActivity(tx, {
        kind,
        personId,
        subjectId: manager,
        data: { permission: "sale.refund" },
      });
    }
  });
  const sentence = "Changed the role Manager";
  expect((await (await get("group=staff&search=refunds")).json()).rows).toMatchObject([
    {
      sentence,
      detail: "Removed: Give cash refunds",
      target: { kind: "access_role", id: manager },
    },
    { sentence, detail: "Added: Give cash refunds" },
  ]);
  expect((await (await get("search=sale.refund")).json()).total).toBe(0);
});

it("shows staff product names and both menu start times in the venue time zone", async () => {
  const { get, personId, manager } = await fixture();
  const id = await withTransaction(suite.db, async (tx) => {
    const [product] = await tx
      .insert(products)
      .values({
        unitPrice: 100,
        name: "Lemonade",
        customerName: { "en-GB": "Fresh lemonade" },
        kitchenName: "Lemon",
      })
      .returning();
    const menu = await createMenu(tx, { name: "Winter menu" });
    await addProductToMenu(tx, { menuId: menu.id, productId: product!.id });
    const version = await publishWorkingMenu(tx, menu.id);
    await recordActivity(tx, {
      kind: "product.takeaway_vat_corrected",
      personId,
      subjectId: product!.id,
      data: { from: "2026-12-01", rate: "10.00", recordingId: "private" },
    });
    await recordActivity(tx, {
      kind: "menu_edition.rescheduled",
      personId,
      subjectId: version,
      data: { from: "2027-01-02T07:00:00Z", to: "2027-01-03T07:00:00Z" },
    });
    return product!.id;
  });
  const result = await (await get("group=products")).json();
  expect(result.rows[1]).not.toHaveProperty("target");
  await suite.db
    .update(roles)
    .set({ permissions: ["person.admin", "menu.manage"] })
    .where(eq(roles.id, manager));
  const read = async () => (await get("group=products&search=lemonade")).json();
  expect((await read()).rows[0].target).toEqual({ kind: "product", id });
  await suite.db.update(products).set({ active: false }).where(eq(products.id, id));
  const deleted = (await read()).rows[0];
  expect(deleted.sentence).toBe(result.rows[1].sentence);
  expect(deleted).not.toHaveProperty("target");
  expect(result).toMatchObject({
    total: 2,
    rows: [
      { sentence: "Moved the start of Winter menu from 2 Jan 2027 08:00 to 3 Jan 2027 08:00" },
      { sentence: "Corrected the takeaway VAT of Lemonade to 10% from 1 Dec 2026" },
    ],
  });
});

it("finds a size by its parent product's staff name", async () => {
  const { get, personId, manager } = await fixture();
  const parentId = await withTransaction(suite.db, async (tx) => {
    const [parent] = await tx
      .insert(products)
      .values({ name: "Lemonade", unitPrice: 100 })
      .returning();
    const [size] = await tx
      .insert(products)
      .values({ name: "Large", parentId: parent!.id, unitPrice: 200 })
      .returning();
    await recordActivity(tx, {
      kind: "product.takeaway_vat_corrected",
      personId,
      subjectId: size!.id,
      data: { from: "2026-12-01", rate: "10.00", recordingId: "private" },
    });
    return parent!.id;
  });
  const permissions = ["person.admin", "menu.manage"];
  await suite.db.update(roles).set({ permissions }).where(eq(roles.id, manager));
  const read = async () => (await (await get("search=lemonade")).json()).rows;
  expect(await read()).toMatchObject([
    { sentence: "Corrected the takeaway VAT of Lemonade (Large) to 10% from 1 Dec 2026" },
  ]);
  expect((await read())[0].target.kind).toBe("product");
  await suite.db.update(products).set({ active: false }).where(eq(products.id, parentId));
  expect((await read())[0]).not.toHaveProperty("target");
});

it("links a previous day's closed order only for a report reader", async () => {
  const { get, personId, manager } = await fixture();
  const openedAt = new Date(Date.now() - 3 * 86400000).toISOString();
  const partyId = crypto.randomUUID();
  await suite.db.insert(parties).values({ id: partyId, openedBy: personId });
  const { id } = await seedWorkingOrder(suite.db, {
    partyId,
    openedAt,
    settledAt: openedAt,
    status: "settled",
  });
  await withTransaction(suite.db, (tx) =>
    recordActivity(tx, {
      kind: "bill.tip_used",
      personId,
      subjectId: id,
      data: { amount: "2.00", payments: [] },
    }),
  );
  const row = async () => (await (await get("group=orders")).json()).rows[0];
  expect(await row()).not.toHaveProperty("target");
  const permissions = ["person.admin", "report.view"];
  await suite.db.update(roles).set({ permissions }).where(eq(roles.id, manager));
  expect((await row()).target).toEqual({ kind: "working_order", id });
});

it("names the giver in the detail without attributing the invoice to them or the box", async () => {
  const { get, personId } = await fixture();
  const approvedBy = await seedPerson(suite.db, { displayName: "Jo" });
  const { id: subjectId } = await seedWorkingOrder(suite.db, { orderNumber: 214 });
  const discount = {
    discountId: "discount",
    on: { kind: "bill", targetName: null },
    action: "discount_percent",
    percentBp: 1000,
    amount: null,
    approvedBy,
  } as const;
  const given = {
    ...discount,
    takes: "3.00",
    requestedBy: personId,
    reasonId: "wait",
    reasonName: "Long wait",
  };
  await withTransaction(suite.db, async (tx) => {
    for (const event of [
      { kind: "discount.written_as_it_stood", data: { ...given, why: "cut_down" } },
      { kind: "discount.given", data: { ...given, replaces: null } },
      {
        kind: "discount.removed",
        data: { ...discount, on: { kind: "dish", targetName: "Cake for Morgan" }, left: null },
      },
      {
        kind: "discount.removed",
        data: {
          ...discount,
          action: "discount_amount",
          amount: "5.00",
          percentBp: null,
          on: { kind: "dish", targetName: "Cake for Morgan" },
          left: "2.00",
        },
      },
      {
        kind: "order.custom_item_added",
        data: { unitPriceGross: "12.00", authorizedBy: approvedBy, lineId: "line" },
      },
      {
        kind: "discount.given",
        data: {
          ...given,
          action: "comp",
          percentBp: null,
          replaces: null,
          on: { kind: "dish", targetName: "Coffee" },
        },
      },
      {
        kind: "discount.given",
        data: {
          ...given,
          action: "discount_amount",
          percentBp: null,
          amount: "5.00",
          replaces: null,
          on: { kind: "dish", targetName: "Cake for Morgan" },
        },
      },
      { kind: "bill.tip_used", data: { amount: "2.00", payments: [] } },
      { kind: "bill.overpaid_kept_as_tip", data: { amount: "3.00", payments: [] } },
    ] as const)
      await recordActivity(tx, { ...event, personId, subjectId });
  });
  const list = async (filters: string) => (await get("group=orders&" + filters)).json();
  expect((await list("search=Morgan")).total).toBe(0);
  const result = await list("search=order+214");
  expect(result.rows[0].target).toEqual({ kind: "working_order", id: subjectId });
  expect(result.rows).toMatchObject([
    { sentence: "Kept €3.00 overpaid as tip: order\u00a0214" },
    { sentence: "Used €2.00 of the tip to pay the bill: order\u00a0214" },
    { sentence: "Gave a €5.00 discount: order\u00a0214" },
    { sentence: "Given free, €3.00: order\u00a0214" },
    { sentence: "Added an item not on the menu, €12.00: order\u00a0214", detail: "Approved by Jo" },
    { sentence: "Lowered a discount to €2.00: order\u00a0214" },
    { sentence: "Removed a 10% discount: order\u00a0214", detail: "Approved by Jo" },
    {
      sentence: "Gave a 10% discount: order\u00a0214",
      detail: "Reason: Long wait · Approved by Jo",
    },
    {
      who: "",
      sentence: "Discount invoiced although it no longer matched: order\u00a0214",
      detail: "Given by Ana Ruiz · Approved by Jo",
    },
  ]);
  expect(result.people).toEqual([{ id: personId, name: "Ana Ruiz" }]);
  expect((await list("who=" + personId)).total).toBe(8);
  expect((await list("search=given+by+ana")).rows).toEqual([result.rows[3], result.rows[8]]);
});

it("mixes manual and test openings with activity, excluding payments and expired openings", async () => {
  const { get, personId } = await fixture();
  const { deviceId } = await seedDevice(suite.db);
  const printerId = crypto.randomUUID();
  await suite.db
    .insert(printers)
    .values({ id: printerId, name: "Bar", transport: "cloud_poll", pollId: "bar" });
  const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);
  await suite.db.insert(drawerOpens).values([
    { personId, deviceId, reason: "manual", openedAt: ago(60) },
    { personId, deviceId, reason: "cash_sale", openedAt: ago(45) },
    { personId, printerId, reason: "calibration", openedAt: ago(20) },
    { personId, deviceId, reason: "manual", openedAt: ago(31 * 86400) },
  ]);
  await withTransaction(suite.db, (tx) =>
    recordActivity(tx, {
      kind: "backup.downloaded",
      personId,
      subjectId: "box",
      data: { bytes: 2 },
      at: ago(30),
    }),
  );
  const result = await (await get("who=" + personId)).json();
  expect(result.rows).toMatchObject([
    { sentence: "Logged in to the Dashboard" },
    { sentence: "Opened the cash drawer", detail: "Printer test", who: "Ana Ruiz" },
    { sentence: "Downloaded a backup" },
    { sentence: "Opened the cash drawer", detail: "Without a sale or refund", who: "Ana Ruiz" },
  ]);
  expect((await (await get("group=orders&search=printer")).json()).total).toBe(1);
});

it("shows price changes with the product link only for menu managers", async () => {
  const { get, personId, manager } = await fixture();
  const [item] = await suite.db
    .insert(products)
    .values({ name: "Tea", unitPrice: 250 })
    .returning();
  const id = item!.id;
  await withTransaction(suite.db, (tx) =>
    recordActivity(tx, {
      kind: "product.price_changed",
      personId,
      subjectId: id,
      data: { from: "1.00", to: "2.50" },
    }),
  );
  const read = async () => (await (await get("group=products&search=Tea")).json()).rows[0];
  expect(await read()).toEqual(
    expect.objectContaining({
      sentence: "Changed the price of Tea",
      detail: "€1.00 → €2.50",
      who: "Ana Ruiz",
    }),
  );
  expect(await read()).not.toHaveProperty("target");
  await suite.db
    .update(roles)
    .set({ permissions: ["person.admin", "menu.manage"] })
    .where(eq(roles.id, manager));
  expect((await read()).target).toEqual({ kind: "product", id });
  for (const context of [{ menuId: "menu" }, { extraId: "list" }]) {
    await withTransaction(suite.db, (tx) =>
      recordActivity(tx, {
        kind: "product.price_changed",
        personId,
        subjectId: id,
        data: { ...context, menuName: "Lunch", from: "2.00", to: "3.00" },
      }),
    );
  }
  const { rows } = await (await get("group=products&search=Lunch")).json();
  expect(rows).toHaveLength(2);
  for (const row of rows) expect(row).not.toHaveProperty("target");
});
