import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adjustments, readAdjustmentSettings, saveAdjustmentSettings } from "@waitron/adjustments";
import {
  activityLog,
  billDiscounts,
  billPayments,
  deviceProfiles,
  devices,
  parties,
  sales,
  serviceCommands,
  workingOrderLines,
  workingOrders,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createPinThrottle } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, subtractDecimal } from "@waitron/shared";
import { listDepartments, setProfileServiceAccess } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { storePrepayMadeHere } from "./made-here.js";
import { saveDraft } from "./order-drafts.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import {
  billWith,
  inTx,
  PINS,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";
import { cashPayment, fiscalRecordCount, send } from "./testing/bill-venue.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { discountItemsRequest, previewOf } from "./testing/discount-items.js";
import { setMadeHere } from "./testing/made-here-fixture.js";
import { createZone } from "./testing/service-zone.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  watchDerivationsAndLock,
  watchedDerivationCount,
  watchedOrder,
} from "./testing/watched-scrypt.js";
import { mountTillApi } from "./till-api.js";
import type { TillApiDeps } from "./till-api-deps.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

let venue: AdjustmentVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});
afterEach(async () => {
  await watchedOrder();
  vi.restoreAllMocks();
});

const manager = () => ({ personId: venue.managerId, pin: PINS.manager });

/** A seated bill holding `names`, one portion each, and those dishes' line ids in order. */
async function sent(names: string[]) {
  const bill = await billWith(
    venue,
    names.map((name) => ({ name })),
  );
  return { ...bill, ids: (await dishesOf(bill.billId)).map(({ id }) => id) };
}

function dishesOf(billId: string) {
  return venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
}

async function contribute(billId: string, amount: string, ownReceipt = false) {
  const path = `/api/working-orders/${billId}/payments`;
  const body = await observedPaymentBody(venue.db, path, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
    ...(ownReceipt ? { ownReceipt } : {}),
  });
  const paid = await send(venue.app, venue.cookie.staff, "POST", path, body);
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

const balanceOf = async (billId: string) =>
  (await send(venue.app, venue.cookie.staff, "GET", `/api/working-orders/${billId}/payments`)).json;

async function deviceProfile() {
  const [row] = await venue.db
    .select({ profile: deviceProfiles })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(eq(devices.id, venue.deviceId));
  return row!.profile;
}

const setCapabilities = (capabilities: (typeof deviceProfiles.$inferSelect)["capabilities"]) =>
  inTx(venue, async (tx) => {
    const { id } = await deviceProfile();
    await tx.update(deviceProfiles).set({ capabilities }).where(eq(deviceProfiles.id, id));
  });

/** Saves a draft on the bill as `personId`, who then holds its editing. */
async function draftBy(personId: string, { partyId, billId }: { partyId: string; billId: string }) {
  return inTx(venue, async (tx) =>
    saveDraft(tx, partyId, personId, {
      billId,
      expectedEdit: await readBillEditState(tx, billId),
      draftId: null,
      revision: 0,
      lines: [{ menuItemId: venue.item("Bread"), quantity: "1" }],
    }),
  );
}

type Ask = Awaited<ReturnType<typeof discountItemsRequest>>;
const ask = (
  billId: string,
  dishes: Parameters<typeof discountItemsRequest>[2],
  overrides?: Record<string, unknown>,
) =>
  discountItemsRequest(venue.db, billId, dishes, {
    reasonId: venue.reasonId.house,
    ...overrides,
  });
const post = ({ path, body }: Ask, cookie = venue.cookie.staff, app = venue.app) =>
  send(app, cookie, "POST", path, body);

/** The till API over the same venue, with a setting of its own. */
function appWith(own: Partial<TillApiDeps>) {
  const app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
      cfg: venue.cfg,
      venueLocale: venue.venueLocale,
      secureCookies: false,
      ...own,
    },
    () => {},
  );
  return app;
}

async function everything() {
  return {
    bills: await venue.db.select().from(workingOrders).orderBy(workingOrders.id),
    lines: await venue.db.select().from(workingOrderLines).orderBy(workingOrderLines.id),
    parties: await venue.db.select().from(parties).orderBy(parties.id),
    held: await venue.db.select().from(billDiscounts).orderBy(billDiscounts.id),
    activity: await venue.db.select().from(activityLog).orderBy(activityLog.id),
    adjustments: await venue.db.select().from(adjustments).orderBy(adjustments.id),
    commands: await venue.db.select().from(serviceCommands).orderBy(serviceCommands.id),
    sales: await venue.db.select().from(sales).orderBy(sales.id),
    payments: await venue.db.select().from(billPayments).orderBy(billPayments.id),
    records: fiscalRecordCount(venue),
  };
}

/** The bill's status and revisions, and each discount held on its dishes by dish name. */
async function stateOf({ billId, partyId }: { billId: string; partyId: string }) {
  const [bill] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  const [party] = await venue.db.select().from(parties).where(eq(parties.id, partyId));
  const held = await venue.db
    .select({
      name: workingOrderLines.name,
      action: billDiscounts.action,
      percentBp: billDiscounts.percentBp,
      reasonId: billDiscounts.reasonId,
      requestedBy: billDiscounts.requestedBy,
      approvedBy: billDiscounts.approvedBy,
    })
    .from(billDiscounts)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, billDiscounts.lineId))
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  const given = await venue.db
    .select({ personId: activityLog.personId, data: activityLog.data })
    .from(activityLog)
    .where(and(eq(activityLog.kind, "discount.given"), eq(activityLog.subjectId, billId)))
    .orderBy(sql`rowid`);
  return {
    status: bill!.status,
    revisions: { revision: party!.revision, billRevision: bill!.revision },
    held,
    given: given.map(({ personId, data }) => ({ personId, ...(data as object) })),
    sales: await venue.db.select().from(sales).where(eq(sales.workingOrderId, billId)),
  };
}

const saveSettings = (maxBillComp: string | null) =>
  inTx(venue, async (tx) =>
    saveAdjustmentSettings(
      tx,
      { maxBillComp: maxBillComp === null ? null : decimal(maxBillComp) },
      { expectedRevision: (await readAdjustmentSettings(tx)).revision, personId: null },
    ),
  );

describe("giving several sent dishes a discount", () => {
  it("judges a reason's limit on every dish of the request together", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    const [steak, burger] = bill.ids;
    const alone = await ask(bill.billId, [steak!], { reasonId: venue.reasonId.complaint });
    const before = await everything();
    const unapproved = await ask(bill.billId, [steak!, burger!], {
      reasonId: venue.reasonId.complaint,
    });
    const refused = await post(unapproved);
    expect(refused.status).toBe(403);
    expect(refused.json).toMatchObject({
      code: "adjustment.approval_required",
      params: { approval: "limit" },
    });
    expect(await everything()).toEqual(before);
    // One dish on its own is under the limit and needs no one.
    expect((await post({ ...alone })).status).toBe(200);
  });

  it("gives both under the manager's PIN, naming him only on the dish past the limit", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    const [steak, burger] = bill.ids;
    const request = await ask(bill.billId, [burger!, steak!], {
      reasonId: venue.reasonId.complaint,
      note: "cold",
      approver: manager(),
    });
    const answer = await post(request);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const after = await stateOf(bill);
    expect(answer.json).toEqual(after.revisions);
    expect(after.revisions.billRevision).toBeGreaterThan(bill.revision);
    const common = {
      action: "comp",
      reasonId: venue.reasonId.complaint,
      requestedBy: venue.staffId,
    };
    expect(after.held).toEqual([
      { name: "Steak", percentBp: null, ...common, approvedBy: null },
      { name: "Burger", percentBp: null, ...common, approvedBy: venue.managerId },
    ]);
    expect(after.given).toMatchObject([
      {
        personId: venue.staffId,
        on: { kind: "dish", targetName: "Steak" },
        action: "comp",
        takes: "25.00",
        reasonId: venue.reasonId.complaint,
        requestedBy: venue.staffId,
        approvedBy: null,
      },
      {
        personId: venue.staffId,
        on: { kind: "dish", targetName: "Burger" },
        takes: "12.00",
        approvedBy: venue.managerId,
      },
    ]);
    expect(await balanceOf(bill.billId)).toMatchObject({ total: "2.00" });
  });

  it("gives a row in the place of its first portion, whichever portion the request goes by", async () => {
    for (const first of [true, false]) {
      const bill = await sent(["Burger", "Steak", "Burger", "Water"]);
      const [burger, steak, again] = bill.ids;
      const row = first ? [burger!, again!] : [again!, burger!];
      const answer = await post(
        await ask(bill.billId, [row, steak!], {
          reasonId: venue.reasonId.complaint,
          approver: manager(),
        }),
      );
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      // The row's 24.00 first, under the reason's 30.00; the Steak after it goes past it.
      expect(
        (await stateOf(bill)).held.map(({ name, approvedBy }) => [name, approvedBy]),
        `going by the ${first ? "first" : "second"} Burger`,
      ).toEqual([
        ["Burger", null],
        ["Steak", venue.managerId],
        ["Burger", null],
      ]);
    }
  });

  it("judges the bill's limit on every dish of the request together", async () => {
    await saveSettings("20.00");
    try {
      const bill = await sent(["Burger", "Fish", "Water"]);
      const request = await ask(bill.billId, bill.ids.slice(0, 2));
      const before = await everything();
      const refused = await post(request);
      expect(refused.status).toBe(403);
      expect(refused.json).toMatchObject({
        code: "adjustment.approval_required",
        params: { approval: "limit" },
      });
      expect(await everything()).toEqual(before);
      const approved = await post({
        ...request,
        body: { ...request.body, approver: manager() },
      });
      expect(approved.status, JSON.stringify(approved.json)).toBe(200);
      expect((await stateOf(bill)).held.map(({ approvedBy }) => approvedBy)).toEqual([
        null,
        venue.managerId,
      ]);
    } finally {
      await saveSettings(null);
    }
  });

  it("gives every dish a percentage, one held discount for each portion of a row", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "2" }, { name: "Steak" }]);
    const [a, b, steak] = (await dishesOf(bill.billId)).map(({ id }) => id);
    const answer = await post(
      await ask(bill.billId, [[a!, b!], steak!], { action: "discount_percent", percentBp: 1000 }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const after = await stateOf(bill);
    expect(after.held).toMatchObject(
      ["Burger", "Burger", "Steak"].map((name) => ({
        name,
        action: "discount_percent",
        percentBp: 1000,
        approvedBy: null,
      })),
    );
    expect(after.given).toMatchObject([
      { action: "discount_percent", percentBp: 1000, takes: "2.40" },
      { action: "discount_percent", percentBp: 1000, takes: "2.50" },
    ]);
    expect(await balanceOf(bill.billId)).toMatchObject({ total: "44.10" });
  });

  it("gives none when the second dish would leave less than an advance", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    await contribute(bill.billId, "10.00", true);
    const request = await ask(bill.billId, bill.ids.slice(0, 2));
    const before = await everything();
    expect(await post(request)).toEqual({
      status: 409,
      json: {
        code: "bill.below_advances",
        params: { workingOrderId: bill.billId, advances: "10.00", excess: "8.00" },
      },
    });
    expect(await everything()).toEqual(before);
  });
});

describe("a request that pays the bill off", () => {
  it("issues one invoice after the last dish, and only one when repeated", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    await contribute(bill.billId, "25.00");
    const request = await ask(bill.billId, bill.ids.slice(1));
    const records = fiscalRecordCount(venue);
    const answer = await post(request);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toHaveProperty("invoice.total", "25.00");
    const after = await stateOf(bill);
    expect(after.status).toBe("settled");
    expect(after.sales).toMatchObject([{ total: 2500 }]);
    expect(answer.json).toMatchObject(after.revisions);
    expect(fiscalRecordCount(venue)).toBe(records + 1);
    const now = await everything();
    expect(await post(request)).toEqual(answer);
    expect(await everything()).toEqual(now);
  });

  it("judges a bill paid off only between two dishes on where it ends", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    // What is left once the Burger is Free and the Water is not.
    await contribute(bill.billId, "27.00");
    const answer = await post(await ask(bill.billId, [bill.ids[2]!, bill.ids[1]!]));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).not.toHaveProperty("invoice");
    expect(await stateOf(bill)).toMatchObject({ status: "open", sales: [] });
    expect(await balanceOf(bill.billId)).toMatchObject({ total: "25.00", overpaid: "2.00" });
  });

  it("issues one 0.00 invoice when every dish of an unpaid bill is Free", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const answer = await post(await ask(bill.billId, bill.ids));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toHaveProperty("invoice.total", "0.00");
    expect(await stateOf(bill)).toMatchObject({ status: "settled", sales: [{ total: 0 }] });
    expect(fiscalRecordCount(venue, bill.billId)).toBe(1);
  });

  it("answers what the paying device made here, also when the request is repeated", async () => {
    await inTx(venue, (tx) => setMadeHere(tx, venue.deviceId, [venue.stationId]));
    try {
      const bill = await billWith(
        { ...venue, cfg: { ...venue.cfg, sendingDeviceId: venue.deviceId } },
        [{ name: "Pizza" }, { name: "Burger" }, { name: "Water" }],
        { release: "hold" },
      );
      const [pizza, burger, water] = (await dishesOf(bill.billId)).map(({ id }) => id);
      await inTx(venue, (tx) => storePrepayMadeHere(tx, bill.billId, [water!]));
      await contribute(bill.billId, "2.00");
      const request = await ask(bill.billId, [pizza!, burger!]);
      const first = await post(request);
      expect(first.status, JSON.stringify(first.json)).toBe(200);
      expect(first.json).toMatchObject({
        invoice: { total: "2.00" },
        madeHere: [{ lineId: water, quantity: "1.000", name: "Water" }],
      });
      const before = await everything();
      expect(await post(request)).toEqual(first);
      expect(await everything()).toEqual(before);
    } finally {
      await inTx(venue, (tx) => setMadeHere(tx, venue.deviceId, []));
    }
  });
});

describe("a repeated request", () => {
  it("answers the same and gives nothing more, whatever order it lists the dishes in", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    const request = await ask(bill.billId, bill.ids.slice(0, 2));
    const first = await post(request);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const before = await everything();
    expect(await post(request)).toEqual(first);
    const dishes = [...(request.body.dishes as unknown[])].reverse();
    expect(await post({ ...request, body: { ...request.body, dishes } })).toEqual(first);
    expect(await everything()).toEqual(before);
  });

  it("answers the same whatever order it lists a row's portions in", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "3" }, { name: "Steak" }]);
    const [a, b, c, steak] = (await dishesOf(bill.billId)).map(({ id }) => id);
    const request = await ask(bill.billId, [[a!, b!, c!], steak!]);
    const first = await post(request);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const before = await everything();
    const [row, ...others] = request.body.dishes as object[];
    const dishes = [{ ...row, lineIds: [c, a, b] }, ...others];
    expect(await post({ ...request, body: { ...request.body, dishes } })).toEqual(first);
    expect(await everything()).toEqual(before);
  });

  it("answers the same whichever portion of a row it goes by", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "2" }, { name: "Steak" }]);
    const [a, b, steak] = (await dishesOf(bill.billId)).map(({ id }) => id);
    const request = await ask(bill.billId, [[a!, b!], steak!]);
    const first = await post(request);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const before = await everything();
    const [row, ...others] = request.body.dishes as object[];
    const dishes = [{ ...row, lineId: b, lineIds: [b, a] }, ...others];
    expect(await post({ ...request, body: { ...request.body, dishes } })).toEqual(first);
    expect(await everything()).toEqual(before);
  });

  it("refuses a resend whose row leaves out the line it goes by", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "2" }, { name: "Steak" }]);
    const [a, b, steak] = (await dishesOf(bill.billId)).map(({ id }) => id);
    const request = await ask(bill.billId, [[a!, b!], steak!]);
    const first = await post(request);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const before = await everything();
    const [row, ...others] = request.body.dishes as object[];
    const dishes = [{ ...row, lineId: steak, lineIds: [a, b] }, ...others];
    expect(await post({ ...request, body: { ...request.body, dishes } })).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "lineIds" } },
    });
    expect(await everything()).toEqual(before);
  });

  it("is answered while the box waits for a restart, though a fresh request is refused", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    const admission = testTradingAdmission();
    const app = appWith({ admission });
    const request = await ask(bill.billId, bill.ids.slice(0, 2));
    const first = await post(request, venue.cookie.staff, app);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const fresh = await ask(bill.billId, [bill.ids[2]!]);
    const before = await everything();
    admission.requireRestart();
    expect(await post(request, venue.cookie.staff, app)).toEqual(first);
    expect(await post(fresh, venue.cookie.staff, app)).toEqual({
      status: 409,
      json: { code: "venue.time_zone_not_ready", params: { reason: "restart_required" } },
    });
    expect(await everything()).toEqual(before);
  });

  it("writes one replay record for the request, not one per dish", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    const request = await ask(bill.billId, bill.ids);
    const before = (await everything()).commands.length;
    expect((await post(request)).status).toBe(200);
    expect((await everything()).commands.slice(before)).toMatchObject([
      { kind: "adjustment.discount-items", submissionId: request.body.submissionId },
    ]);
  });

  it("refuses a dish of another bill or a stale bill revision as such while trading is refused", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const elsewhere = await sent(["Water"]);
    const admission = testTradingAdmission();
    const app = appWith({ admission });
    const request = await ask(bill.billId, bill.ids);
    const before = await everything();
    admission.requireRestart();
    const asking = (body: Record<string, unknown>) =>
      post({ ...request, body: { ...request.body, ...body } }, venue.cookie.staff, app);
    expect(await asking({ dishes: [{ lineId: elsewhere.ids[0] }] })).toEqual({
      status: 400,
      json: {
        code: "tab.line_not_found",
        params: { tabId: bill.billId, lineId: elsewhere.ids[0] },
      },
    });
    const { billRevision } = (await stateOf(bill)).revisions;
    expect(await asking({ expectedBillRevision: billRevision + 1 })).toMatchObject({
      status: 409,
      json: { code: "working_order.out_of_date" },
    });
    // Refused before any dish is given: the complaint reason's limit needs an approver, none sent.
    for (const body of [{}, { reasonId: venue.reasonId.complaint }])
      expect(await asking(body), JSON.stringify(body)).toEqual({
        status: 409,
        json: { code: "venue.time_zone_not_ready", params: { reason: "restart_required" } },
      });
    expect(await everything()).toEqual(before);
  });

  it("refuses the id with another list of dishes", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    const request = await ask(bill.billId, bill.ids.slice(0, 2));
    expect((await post(request)).status).toBe(200);
    const other = await ask(bill.billId, [bill.ids[2]!], {
      submissionId: request.body.submissionId,
    });
    const before = await everything();
    expect(await post(other)).toEqual({
      status: 409,
      json: {
        code: "submission.id_reused",
        params: { submissionId: request.body.submissionId },
      },
    });
    expect(await everything()).toEqual(before);
  });
});

describe("the approver's PIN", () => {
  /** The Burger is under the complaint limit alone; the Steak after it goes past it. */
  async function secondNeedsApproval(overrides: object) {
    const bill = await sent(["Burger", "Steak", "Water"]);
    const request = await ask(bill.billId, bill.ids.slice(0, 2), {
      reasonId: venue.reasonId.complaint,
      ...overrides,
    });
    return { bill, request };
  }
  const anotherWriter = () => withTransaction(venue.db, (tx) => tx.execute(sql`select 1`));

  it("is worked out once, outside the write lock, when only the second dish needs it", async () => {
    const { bill, request } = await secondNeedsApproval({ approver: manager() });
    watchDerivationsAndLock(venue.db, PINS.manager, anotherWriter);
    const answer = await post(request);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(watchedDerivationCount()).toBe(1);
    expect((await stateOf(bill)).held).toMatchObject([
      { name: "Burger", approvedBy: null },
      { name: "Steak", approvedBy: venue.managerId },
    ]);
    expect(JSON.stringify((await everything()).commands)).not.toContain(`"${PINS.manager}"`);
  });

  it("is not worked out ahead for an operator who may approve discounts", async () => {
    const bill = await sent(["Burger", "Steak"]);
    const request = await ask(bill.billId, bill.ids, {
      reasonId: venue.reasonId.complaint,
      approver: manager(),
    });
    watchDerivationsAndLock(venue.db, PINS.manager);
    expect((await post(request, venue.cookie.manager)).status).toBe(200);
    expect(watchedDerivationCount()).toBe(0);
  });

  it("counts one wrong attempt a request, however many dishes need it", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    // Past the reason's 50% floor, each dish needs the PIN whatever the others do.
    const pastFloor = {
      reasonId: venue.reasonId.staffMeal,
      action: "discount_percent",
      percentBp: 6000,
    };
    for (const dish of bill.ids.slice(0, 2))
      expect((await post(previewOf(await ask(bill.billId, [dish], pastFloor)))).json).toMatchObject(
        {
          needsApproval: { by: "limit" },
        },
      );
    const wrong = await ask(bill.billId, bill.ids.slice(0, 2), {
      ...pastFloor,
      approver: { personId: venue.managerId, pin: "9999" },
    });
    const app = appWith({ pinThrottle: createPinThrottle({ now: () => 1_000_000 }) });
    const before = await everything();
    // Four wrong attempts are let through and the fifth request is not.
    for (let i = 0; i < 4; i++) {
      const answer = await post(wrong, venue.cookie.staff, app);
      expect(answer.status).toBe(401);
      expect(answer.json).toMatchObject({ code: "pin.invalid" });
    }
    const right = { ...wrong, body: { ...wrong.body, approver: manager() } };
    const refused = await post(right, venue.cookie.staff, app);
    expect(refused.status).toBe(429);
    expect(refused.json).toMatchObject({ code: "pin.throttled" });
    expect(await everything()).toEqual(before);
  });

  it("does not outlast the device's permission to take orders", async () => {
    const { request } = await secondNeedsApproval({ approver: manager() });
    const { capabilities } = await deviceProfile();
    const before = await everything();
    watchDerivationsAndLock(venue.db, PINS.manager, () => setCapabilities([]));
    try {
      expect(await post(request)).toEqual({
        status: 403,
        json: { code: "device.forbidden_action", params: { action: "take-orders" } },
      });
      expect(await watchedOrder()).toEqual(["writer", "derived"]);
      expect(await everything()).toEqual(before);
    } finally {
      await setCapabilities(capabilities);
    }
  });
});

describe("a request refused whole", () => {
  const badRequest = (field: string) => ({
    status: 400,
    json: { code: "management.request_invalid", params: { field } },
  });

  it("refuses a settled bill", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const paid = await cashPayment(venue, venue.cookie.staff, bill.billId, "37.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const request = await ask(bill.billId, bill.ids);
    const before = await everything();
    expect(await post(request)).toEqual({
      status: 409,
      json: { code: "tab.not_open", params: { tabId: bill.billId } },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses a printed bill not yet paid", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const request = await ask(bill.billId, bill.ids);
    const { capabilities } = await deviceProfile();
    await setCapabilities([...(capabilities as string[]), "print-receipt"]);
    const receiptPrinter = (printerId: string | null) =>
      venue.db
        .update(devices)
        .set({ receiptPrinterId: printerId })
        .where(eq(devices.id, venue.deviceId));
    await receiptPrinter(venue.printerId);
    const printed = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/parties/${bill.partyId}/end-meal`,
      {
        billId: bill.billId,
        expectedPartyRevision: request.body.expectedPartyRevision,
        expectedEdits: [request.body.expectedEdit],
        submissionId: randomUUID(),
        printAnyway: true,
      },
    );
    await setCapabilities(capabilities);
    await receiptPrinter(null);
    expect(printed.status, JSON.stringify(printed.json)).toBe(200);
    expect(await stateOf(bill)).toMatchObject({ status: "placed", sales: [{ total: 3700 }] });
    const again = await ask(bill.billId, bill.ids);
    const before = await everything();
    expect(await post(again)).toEqual({
      status: 409,
      json: { code: "tab.not_open", params: { tabId: bill.billId } },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses a bill of another party", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const elsewhere = await sent(["Water"]);
    const theirs = await ask(elsewhere.billId, elsewhere.ids);
    const request = {
      path: (await ask(bill.billId, bill.ids)).path,
      body: {
        ...theirs.body,
        expectedPartyRevision: (await stateOf(bill)).revisions.revision,
      },
    };
    const before = await everything();
    expect(await post(request)).toEqual({
      status: 409,
      json: { code: "bill.other_party", params: { workingOrderId: elsewhere.billId } },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses another party's settled bill as another party's, and a bill id naming no bill", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const elsewhere = await sent(["Water"]);
    const theirs = await ask(elsewhere.billId, elsewhere.ids);
    const paid = await cashPayment(venue, venue.cookie.staff, elsewhere.billId, "2.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const path = (await ask(bill.billId, bill.ids)).path;
    const body: Record<string, unknown> = {
      ...theirs.body,
      expectedPartyRevision: (await stateOf(bill)).revisions.revision,
    };
    const nowhere = randomUUID();
    const before = await everything();
    for (const request of [{ path, body }, previewOf({ path, body })]) {
      expect(await post(request)).toEqual({
        status: 409,
        json: { code: "bill.other_party", params: { workingOrderId: elsewhere.billId } },
      });
      const missing = {
        ...request,
        body: {
          ...request.body,
          expectedEdit: { ...(body.expectedEdit as object), billId: nowhere },
        },
      };
      expect(await post(missing)).toEqual({
        status: 409,
        json: { code: "tab.not_open", params: { tabId: nowhere } },
      });
    }
    expect(await everything()).toEqual(before);
  });

  it("refuses a dish of another bill and an extra", async () => {
    const bill = await billWith(venue, [{ name: "Pizza", olives: 1 }, { name: "Steak" }]);
    const lines = await dishesOf(bill.billId);
    const olives = lines.find(({ parentLineId }) => parentLineId !== null)!.id;
    const steak = lines.find(({ name }) => name === "Steak")!.id;
    const elsewhere = await sent(["Water"]);
    const before = await everything();
    for (const lineId of [elsewhere.ids[0]!, olives]) {
      const request = await ask(bill.billId, [steak, lineId]);
      for (const sent of [request, previewOf(request)]) {
        expect(await post(sent)).toEqual({
          status: 400,
          json: { code: "tab.line_not_found", params: { tabId: bill.billId, lineId } },
        });
      }
    }
    expect(await everything()).toEqual(before);
  });

  it("refuses a line named twice, on its own or within a row", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "2" }, { name: "Steak" }]);
    const [a, b, steak] = (await dishesOf(bill.billId)).map(({ id }) => id);
    const twice = await ask(bill.billId, [steak!, steak!]);
    const inRow = await ask(bill.billId, [[a!, b!], b!]);
    const before = await everything();
    expect(await post(twice)).toEqual(badRequest("dishes"));
    expect(await post(inRow)).toEqual(badRequest("dishes"));
    expect(await everything()).toEqual(before);
  });

  it("refuses a row that leaves out the line it goes by", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "3" }, { name: "Steak" }]);
    const [a, b, c] = (await dishesOf(bill.billId)).map(({ id }) => id);
    const request = await ask(bill.billId, [[a!, b!, c!]]);
    const before = await everything();
    const dishes = [{ lineId: a, lineIds: [b, c] }];
    expect(await post({ ...request, body: { ...request.body, dishes } })).toEqual(
      badRequest("lineIds"),
    );
    expect(await everything()).toEqual(before);
  });

  it("refuses while a colleague is editing the bill, saving or previewing", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const { edit } = await draftBy(venue.managerId, bill);
    const request = await ask(bill.billId, bill.ids);
    const before = await everything();
    for (const sent of [request, previewOf(request)]) {
      expect(await post(sent)).toMatchObject({
        status: 409,
        json: {
          code: "draft.taken_over",
          params: { billId: bill.billId, ownerId: venue.managerId, edit },
        },
      });
    }
    expect(await everything()).toEqual(before);
  });

  it("refuses an observation of who is editing the bill that is out of date, saving or previewing", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const expectedEdit = await inTx(venue, (tx) => readBillEditState(tx, bill.billId));
    const { edit } = await draftBy(venue.staffId, bill);
    const request = await ask(bill.billId, bill.ids, { expectedEdit });
    const before = await everything();
    for (const sent of [request, previewOf(request)]) {
      expect(await post(sent)).toMatchObject({
        status: 409,
        json: { code: "draft.out_of_date", params: { billId: bill.billId, edit } },
      });
    }
    expect(await everything()).toEqual(before);
  });

  it("refuses 0 or 101 dishes, and lets 100 past the count check", async () => {
    const bill = await sent(["Steak"]);
    const request = await ask(bill.billId, bill.ids);
    const of = (count: number) => ({
      ...request,
      body: {
        ...request.body,
        dishes: Array.from({ length: count }, () => ({ lineId: randomUUID() })),
      },
    });
    const before = await everything();
    expect(await post(of(0))).toEqual(badRequest("dishes"));
    expect(await post(of(101))).toEqual(badRequest("dishes"));
    expect((await post(of(100))).json).toMatchObject({ code: "tab.line_not_found" });
    expect(await post({ ...request, body: { ...request.body, dishes: "all" } })).toEqual(
      badRequest("dishes"),
    );
    expect(await everything()).toEqual(before);
  });

  it.each([
    [{ action: "discount_amount", amount: "1.00" }, "action"],
    [{ action: "discount_percent" }, "percentBp"],
    [{ action: "discount_percent", percentBp: 0 }, "percentBp"],
    [{ action: "comp", percentBp: 1000 }, "percentBp"],
    [{ reasonId: undefined }, "reasonId"],
  ])("refuses the terms %j", async (terms, field) => {
    const bill = await sent(["Steak", "Burger"]);
    const request = await ask(bill.billId, bill.ids, terms);
    const before = await everything();
    expect(await post(request)).toEqual(badRequest(field));
    expect(await everything()).toEqual(before);
  });

  it("refuses 100% under a reason that does not offer Free", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const request = await ask(bill.billId, bill.ids, {
      reasonId: venue.reasonId.staffMeal,
      action: "discount_percent",
      percentBp: 10000,
    });
    const before = await everything();
    expect(await post(request)).toEqual({
      status: 409,
      json: { code: "adjustment.free_not_allowed", params: {} },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses a party or bill revision that is not the current one", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const request = await ask(bill.billId, bill.ids);
    const { revision, billRevision } = (await stateOf(bill)).revisions;
    const before = await everything();
    const withRevision = (field: string, value: number) =>
      post({ ...request, body: { ...request.body, [field]: value } });
    expect(await withRevision("expectedPartyRevision", revision + 1)).toEqual({
      status: 409,
      json: { code: "party.out_of_date", params: { partyId: bill.partyId, revision } },
    });
    expect(await withRevision("expectedBillRevision", billRevision + 1)).toEqual({
      status: 409,
      json: {
        code: "working_order.out_of_date",
        params: { workingOrderId: bill.billId, revision: billRevision },
      },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses a device whose profile cannot take orders, and admits it again", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const request = await ask(bill.billId, bill.ids);
    const { capabilities } = await deviceProfile();
    const before = await everything();
    await setCapabilities([]);
    try {
      expect(await post(request)).toEqual({
        status: 403,
        json: { code: "device.forbidden_action", params: { action: "take-orders" } },
      });
      expect(await everything()).toEqual(before);
    } finally {
      await setCapabilities(capabilities);
    }
    expect((await post(request)).status).toBe(200);
  });

  it("refuses a table outside the device's zones, and admits it once allowed", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const request = await ask(bill.billId, bill.ids);
    const { id } = await deviceProfile();
    const [department] = await listDepartments(venue.db);
    const elsewhere = await inTx(venue, (tx) =>
      createZone(tx, { name: `Elsewhere-${randomUUID()}` }),
    );
    const before = await everything();
    const allow = (zoneId: string | null) =>
      inTx(venue, (tx) =>
        setProfileServiceAccess(tx, id, {
          departmentId: zoneId === null ? null : department!.id,
          allowedZoneIds: zoneId === null ? null : [zoneId],
          startingZoneId: zoneId,
        }),
      );
    await allow(elsewhere.id);
    try {
      const refused = await post(request);
      expect(refused.json).toMatchObject({ code: "service_zone.not_allowed" });
      expect(await everything()).toEqual(before);
    } finally {
      await allow(null);
    }
    expect((await post(request)).status).toBe(200);
  });
});

describe("previewing several dishes' discount", () => {
  const preview = (request: Ask) => post(previewOf(request));
  const totalOf = (billId: string) => inTx(venue, (tx) => storedOrderTotal(tx, billId));

  /** Previews `request`, which must leave everything as it was, then saves `save` and answers the
   * preview with the bill's stored total before and after the save. */
  async function previewThenSave(billId: string, request: Ask, save: Ask = request) {
    const before = await everything();
    const totalBefore = await totalOf(billId);
    const previewed = await preview(request);
    expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
    expect(await everything()).toEqual(before);
    const saved = await post(save);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const totalAfter = await totalOf(billId);
    expect(previewed.json).toMatchObject({
      reduction: subtractDecimal(totalBefore, totalAfter),
      billTotal: { before: totalBefore, after: totalAfter },
    });
    return previewed.json as { reduction: string; needsApproval: unknown };
  }

  it("asks for no one for each dish alone, and for the manager for both under a reason's limit", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    const [steak, burger] = bill.ids;
    const reason = { reasonId: venue.reasonId.complaint };
    const before = await everything();
    for (const dish of [steak!, burger!]) {
      const alone = await preview(await ask(bill.billId, [dish], reason));
      expect(alone.status, JSON.stringify(alone.json)).toBe(200);
      expect(alone.json).toMatchObject({ needsApproval: null });
    }
    const together = await preview(await ask(bill.billId, [steak!, burger!], reason));
    expect(together).toEqual({
      status: 200,
      json: {
        reduction: "37.00",
        billTotal: { before: "39.00", after: "2.00" },
        needsApproval: {
          by: "limit",
          permission: "adjustment.approve",
          limit: { kind: "reason", amount: "30.00", percentBp: null },
        },
      },
    });
    expect(await everything()).toEqual(before);
  });

  it("matches what the save does under a reason's limit", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    const request = await ask(bill.billId, bill.ids.slice(0, 2), {
      reasonId: venue.reasonId.complaint,
    });
    const approved = { ...request, body: { ...request.body, approver: manager() } };
    const previewed = await previewThenSave(bill.billId, request, approved);
    expect(previewed.reduction).toBe("37.00");
  });

  it("asks for the manager under the bill's limit, and matches what the save does", async () => {
    await saveSettings("20.00");
    try {
      const bill = await sent(["Burger", "Fish", "Water"]);
      const request = await ask(bill.billId, bill.ids.slice(0, 2));
      const approved = { ...request, body: { ...request.body, approver: manager() } };
      const previewed = await previewThenSave(bill.billId, request, approved);
      expect(previewed.needsApproval).toMatchObject({ by: "limit", limit: { kind: "bill" } });
    } finally {
      await saveSettings(null);
    }
  });

  it("asks for the first approval in line order when two dishes need different ones", async () => {
    await saveSettings("20.00");
    try {
      // 60% off: the Burger is past the reason's 50% floor, and the Steak after it also past
      // the bill's 20.00 limit, which names the bill instead.
      const bill = await sent(["Burger", "Steak", "Water"]);
      const [burger, steak] = bill.ids;
      const request = await ask(bill.billId, [steak!, burger!], {
        reasonId: venue.reasonId.staffMeal,
        action: "discount_percent",
        percentBp: 6000,
      });
      const approved = { ...request, body: { ...request.body, approver: manager() } };
      const previewed = await previewThenSave(bill.billId, request, approved);
      expect(previewed.needsApproval).toEqual({
        by: "limit",
        permission: "adjustment.approve",
        limit: { kind: "reason", amount: null, percentBp: 5000 },
      });
    } finally {
      await saveSettings(null);
    }
  });

  it("asks for the row's approval in the place of its first portion, whichever portion it goes by", async () => {
    await saveSettings("14.50");
    try {
      for (const first of [true, false]) {
        // 60% off: each dish is past the reason's 50% floor; the row's 14.40 first stays under
        // the bill's 14.50, where the Steak's 15.00 first would not.
        const bill = await sent(["Burger", "Steak", "Burger", "Water"]);
        const [burger, steak, again] = bill.ids;
        const row = first ? [burger!, again!] : [again!, burger!];
        const previewed = await preview(
          await ask(bill.billId, [row, steak!], {
            reasonId: venue.reasonId.staffMeal,
            action: "discount_percent",
            percentBp: 6000,
          }),
        );
        expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
        expect(previewed.json, `going by the ${first ? "first" : "second"} Burger`).toMatchObject({
          reduction: "29.40",
          needsApproval: { by: "limit", limit: { kind: "reason", percentBp: 5000 } },
        });
      }
    } finally {
      await saveSettings(null);
    }
  });

  it("tells no one watching for commits, where the save it previews does", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    const request = await ask(bill.billId, bill.ids.slice(0, 2));
    const commitsOf = async (sent: Promise<{ status: number }>) => {
      let heard = 0;
      const stop = venue.db.onCommit(() => (heard += 1));
      try {
        expect((await sent).status).toBe(200);
      } finally {
        stop();
      }
      return heard;
    };
    // The device's first request of the test also notes when it was last seen.
    expect((await preview(request)).status).toBe(200);
    expect([await commitsOf(preview(request)), await commitsOf(post(request))]).toEqual([0, 1]);
  });

  it("matches the save on a bill paid off only between two dishes", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    await contribute(bill.billId, "27.00");
    const previewed = await previewThenSave(
      bill.billId,
      await ask(bill.billId, [bill.ids[2]!, bill.ids[1]!]),
    );
    expect(previewed).toMatchObject({ reduction: "14.00", needsApproval: null });
    expect(await stateOf(bill)).toMatchObject({ status: "open", sales: [] });
  });

  it("matches the save that pays the bill off and issues its invoice", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    await contribute(bill.billId, "25.00");
    const previewed = await previewThenSave(bill.billId, await ask(bill.billId, bill.ids.slice(1)));
    expect(previewed.reduction).toBe("14.00");
    expect(await stateOf(bill)).toMatchObject({ status: "settled", sales: [{ total: 2500 }] });
  });

  it("refuses the second dish leaving less than an advance, writing nothing", async () => {
    const bill = await sent(["Steak", "Burger", "Water"]);
    await contribute(bill.billId, "10.00", true);
    const request = await ask(bill.billId, bill.ids.slice(0, 2));
    const before = await everything();
    expect(await preview(request)).toEqual({
      status: 409,
      json: {
        code: "bill.below_advances",
        params: { workingOrderId: bill.billId, advances: "10.00", excess: "8.00" },
      },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses a bill of another party and a settled bill", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const elsewhere = await sent(["Water"]);
    const theirs = await ask(elsewhere.billId, elsewhere.ids);
    const request = {
      path: (await ask(bill.billId, bill.ids)).path,
      body: { ...theirs.body, expectedPartyRevision: (await stateOf(bill)).revisions.revision },
    };
    const paid = await cashPayment(venue, venue.cookie.staff, bill.billId, "37.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const settled = await ask(bill.billId, bill.ids);
    const before = await everything();
    expect(await preview(request)).toEqual({
      status: 409,
      json: { code: "bill.other_party", params: { workingOrderId: elsewhere.billId } },
    });
    expect(await preview(settled)).toEqual({
      status: 409,
      json: { code: "tab.not_open", params: { tabId: bill.billId } },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses 0 or 101 dishes", async () => {
    const bill = await sent(["Steak"]);
    const request = await ask(bill.billId, bill.ids);
    const of = (count: number) => ({
      ...request,
      body: {
        ...request.body,
        dishes: Array.from({ length: count }, () => ({ lineId: randomUUID() })),
      },
    });
    const refused = {
      status: 400,
      json: { code: "management.request_invalid", params: { field: "dishes" } },
    };
    expect(await preview(of(0))).toEqual(refused);
    expect(await preview(of(101))).toEqual(refused);
    expect((await preview(of(100))).json).toMatchObject({ code: "tab.line_not_found" });
  });

  it("refuses a table outside the device's zones, and answers once allowed", async () => {
    const bill = await sent(["Steak", "Burger"]);
    const request = await ask(bill.billId, bill.ids);
    const { id } = await deviceProfile();
    const [department] = await listDepartments(venue.db);
    const elsewhere = await inTx(venue, (tx) =>
      createZone(tx, { name: `Elsewhere-${randomUUID()}` }),
    );
    const allow = (zoneId: string | null) =>
      inTx(venue, (tx) =>
        setProfileServiceAccess(tx, id, {
          departmentId: zoneId === null ? null : department!.id,
          allowedZoneIds: zoneId === null ? null : [zoneId],
          startingZoneId: zoneId,
        }),
      );
    await allow(elsewhere.id);
    try {
      expect((await preview(request)).json).toMatchObject({ code: "service_zone.not_allowed" });
    } finally {
      await allow(null);
    }
    expect((await preview(request)).status).toBe(200);
  });
});
