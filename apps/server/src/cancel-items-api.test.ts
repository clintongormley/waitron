import { insertPartyBill } from "./parties.js";
import { expectClosedByButton, expectStillOpen } from "./testing/exactly-paid-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adjustments } from "@waitron/adjustments";
import {
  billPayments,
  refunds,
  deviceProfiles,
  devices,
  lineServiceCancellations,
  orderDrafts,
  orderEvents,
  parties,
  printJobs,
  saleLines,
  sales,
  serviceCommands,
  tenders,
  ticketItems,
  workingOrderLines,
  workingOrders,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createPinThrottle } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { listDepartments, setProfileServiceAccess } from "@waitron/venue-service";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { storePrepayMadeHere } from "./made-here.js";
import { saveDraft } from "./order-drafts.js";
import {
  billWith,
  inTx,
  PINS,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { cashPayment, fiscalRecordCount, send } from "./testing/bill-venue.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { cancelItemHttp, cancelItemsRequest, settleCancelledCash } from "./testing/cancel-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { setMadeHere } from "./testing/made-here-fixture.js";
import { serveLine } from "./testing/serve-line.js";
import { createZone } from "./testing/service-zone.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  watchDerivationsAndLock,
  watchedDerivationCount,
  watchedOrder,
} from "./testing/watched-scrypt.js";
import { mountTillApi } from "./till-api.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";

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
async function sent(names: string[], release: "fire" | "hold" = "fire") {
  const lines: RoundLine[] = names.map((name) => ({ name }));
  const bill = await billWith(venue, lines, { release });
  return { ...bill, ids: (await dishesOf(bill.billId)).map(({ id }) => id) };
}

function dishesOf(billId: string) {
  return venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
}

async function start(...lineIds: string[]) {
  for (const lineId of lineIds) {
    const [ticket] = await venue.db
      .select()
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, lineId));
    await inTx(venue, (tx) => advanceTicketItem(tx, ticket!.id, "preparing"));
  }
}

/** Adds one held portion of each name to the bill; answers their line ids. */
async function hold(bill: { partyId: string; billId: string }, ...names: string[]) {
  const known = new Set((await dishesOf(bill.billId)).map(({ id }) => id));
  await inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      groups: [
        {
          lines: names.map((name) => ({ menuItemId: venue.item(name), quantity: "1" })),
          release: "hold",
        },
      ],
      operatorId: venue.staffId,
      billId: bill.billId,
    }),
  );
  return (await dishesOf(bill.billId)).map(({ id }) => id).filter((id) => !known.has(id));
}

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

async function contribute(billId: string, amount: string, ownReceipt = false) {
  const path = `/api/working-orders/${billId}/payments`;
  const body = await observedPaymentBody(venue.db, path, {
    submissionId: randomUUID(),
    ownReceipt,
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
  });
  const paid = await send(venue.app, venue.cookie.staff, "POST", path, body);
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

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

type Ask = Awaited<ReturnType<typeof cancelItemsRequest>>;
const ask = (
  billId: string,
  dishes: Parameters<typeof cancelItemsRequest>[2],
  overrides?: Record<string, unknown>,
) => cancelItemsRequest(venue.db, billId, dishes, overrides);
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
    tickets: await venue.db.select().from(ticketItems).orderBy(ticketItems.id),
    cancellations: await venue.db
      .select()
      .from(lineServiceCancellations)
      .orderBy(lineServiceCancellations.lineId),
    adjustments: await venue.db.select().from(adjustments).orderBy(adjustments.id),
    commands: await venue.db.select().from(serviceCommands).orderBy(serviceCommands.id),
    drafts: await venue.db.select().from(orderDrafts).orderBy(orderDrafts.id),
    events: await venue.db.select().from(orderEvents).orderBy(orderEvents.id),
    jobs: await venue.db.select().from(printJobs).orderBy(printJobs.id),
    sales: await venue.db.select().from(sales).orderBy(sales.id),
    saleLines: await venue.db.select().from(saleLines).orderBy(saleLines.id),
    tenders: await venue.db.select().from(tenders).orderBy(tenders.id),
    payments: await venue.db.select().from(billPayments).orderBy(billPayments.id),
    refunds: await venue.db.select().from(refunds).orderBy(refunds.id),
    records: fiscalRecordCount(venue),
  };
}

async function stateOf({ billId, partyId }: { billId: string; partyId: string }) {
  const now = await everything();
  const bill = now.bills.find(({ id }) => id === billId)!;
  return {
    status: bill.status,
    revisions: {
      revision: now.parties.find(({ id }) => id === partyId)!.revision,
      billRevision: bill.revision,
    },
    dishes: now.lines
      .filter((line) => line.workingOrderId === billId)
      .sort((a, b) => a.lineNo - b.lineNo)
      .map(({ name }) => name),
    records: now.adjustments
      .filter((row) => row.workingOrderId === billId)
      .sort((a, b) => a.lineName!.localeCompare(b.lineName!)),
    sales: now.sales.filter((sale) => sale.workingOrderId === billId),
  };
}

describe("cancelling several sent dishes of one bill", () => {
  it("takes two started dishes' charges off under one reason and one PIN", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    const [pizza, burger] = bill.ids;
    await start(pizza!, burger!);
    const before = await everything();
    const request = await ask(bill.billId, [pizza!, burger!], {
      reasonId: venue.reasonId.houseVoid,
      note: "changed their minds",
      approver: manager(),
    });
    const answer = await post(request);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const after = await stateOf(bill);
    expect(answer.json).toEqual(after.revisions);
    expect(after.revisions.billRevision).toBeGreaterThan(bill.revision);
    expect(after.dishes).toEqual(["Water"]);
    expect(after.records).toMatchObject(
      ["Burger", "Pizza"].map((lineName) => ({
        lineName,
        action: "cancel",
        reasonId: venue.reasonId.houseVoid,
        approvedBy: venue.managerId,
        requestedBy: venue.staffId,
        note: "changed their minds",
        chargeKept: false,
      })),
    );
    const jobs = (await everything()).jobs.filter(
      ({ id }) => !before.jobs.some((job) => job.id === id),
    );
    expect(jobs).toHaveLength(2);
  });

  it("records a never-fired dish separately beside a started and a fired one", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    const [pizza, burger] = bill.ids;
    const [salad] = await hold(bill, "Salad");
    await start(pizza!);
    const answer = await post(
      await ask(bill.billId, [salad!, burger!, pizza!], {
        preparationStarted: true,
        reasonId: venue.reasonId.houseVoid,
        approver: manager(),
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const after = await stateOf(bill);
    expect(after.dishes).toEqual(["Water"]);
    expect(after.records).toMatchObject([
      { lineName: "Burger", preparationStarted: true, approvedBy: venue.managerId },
      { lineName: "Pizza", preparationStarted: true, approvedBy: venue.managerId },
      {
        lineName: "Salad",
        preparationStarted: false,
        approvedBy: null,
        reasonId: venue.reasonId.houseVoid,
      },
    ]);
    expect(after.records).toHaveLength(3);
    expect(answer.json).toEqual(after.revisions);
  });

  it("takes dishes off without a reason or a record while the kitchen has started none", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    const answer = await post(await ask(bill.billId, bill.ids.slice(0, 2)));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const after = await stateOf(bill);
    expect(after.dishes).toEqual(["Water"]);
    expect(after.records).toEqual([]);
  });

  it.each([false, true])("keeps every dish charged (with a reason: %s)", async (reasoned) => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    const named = bill.ids.slice(0, 2);
    await start(...named);
    const lines = await dishesOf(bill.billId);
    const answer = await post(
      await ask(bill.billId, named, {
        outcome: "keep_charge",
        ...(reasoned ? { reasonId: venue.reasonId.houseVoid } : {}),
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const charged = (rows: typeof lines) =>
      rows.map(({ name, quantity, lineTotal }) => ({ name, quantity, lineTotal }));
    expect(charged(await dishesOf(bill.billId))).toEqual(charged(lines));
    const now = await everything();
    // One whole portion cancelled of each: none is left to serve.
    for (const lineId of named)
      expect(now.cancellations.filter((row) => row.lineId === lineId)).toMatchObject([
        { quantity: 1000 },
      ]);
    const after = await stateOf(bill);
    expect(answer.json).toEqual(after.revisions);
    expect(after.records).toMatchObject(
      ["Burger", "Pizza"].map((lineName) => ({
        lineName,
        chargeKept: true,
        reasonId: reasoned ? venue.reasonId.houseVoid : null,
      })),
    );
  });

  it("removes two unstarted dishes below a guest advance without keeping their charges", async () => {
    const { billId, ids, partyId } = await sent(["Pizza", "Burger", "Water"]);
    await contribute(billId, "10.00", true);
    const before = await everything();
    const selected = ids.slice(0, 2);
    for (const dishes of [[ids[0]!], selected]) {
      expect(await post(await ask(billId, dishes, { outcome: "keep_charge" }))).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "outcome" } },
      });
    }
    expect(await everything()).toEqual(before);
    const answer = await post(await ask(billId, selected));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await stateOf({ billId, partyId })).toMatchObject({
      status: "open",
      dishes: ["Water"],
      records: [],
    });
    const after = await everything();
    expect(after.payments).toEqual(before.payments);
    expect(after.records).toBe(before.records);
  });

  it("reopens a paid bill once for two removals and corrects once at Close after the refund", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    await start(...bill.ids);
    expect((await cashPayment(venue, venue.cookie.staff, bill.billId, "23.00")).status).toBe(200);
    const request = await ask(bill.billId, bill.ids.slice(0, 2), {
      reasonId: venue.reasonId.houseVoid,
      approver: manager(),
    });
    const before = await everything();
    const answer = await post(request);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await stateOf(bill)).toMatchObject({
      status: "open",
      records: [1200, 900].map((reduction) => ({
        reduction,
        chargeKept: false,
        approvedBy: venue.managerId,
        requestedBy: venue.staffId,
      })),
    });
    expect(await post(request)).toEqual(answer);
    expect(
      (await inTx(venue, (tx) => readBillBalance(tx, bill.billId, { now: null }))).overpaid,
    ).toBe("21.00");
    expect(
      venue.db.all(sql`select id from bill_reopenings where working_order_id = ${bill.billId}`),
    ).toHaveLength(1);
    const after = await everything();
    expect(after.sales).toEqual(before.sales);
    expect(after.payments).toEqual(before.payments);
    expect(after.refunds).toEqual(before.refunds);
    expect(after.records).toEqual(before.records);
    expect(await settleCancelledCash(venue, bill.billId, "21.00")).toEqual([{ total: -2100 }]);
  });

  it("credits the entire receipt once when the last paid dishes come off", async () => {
    const bill = await sent(["Pizza", "Burger"]);
    expect((await cashPayment(venue, venue.cookie.staff, bill.billId, "21.00")).status).toBe(200);
    const request = await ask(bill.billId, bill.ids, { reasonId: venue.reasonId.houseVoid });
    const answer = await post(request);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await settleCancelledCash(venue, bill.billId, "21.00")).toEqual([{ total: -2100 }]);
    const settled = await everything();
    expect(await post(request)).toEqual(answer);
    expect(await everything()).toEqual(settled);
  });

  it("keeps the last served portion when removing a row and another dish", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "2" }, { name: "Pizza" }]);
    const [a, b, pizza] = (await dishesOf(bill.billId)).map(({ id }) => id);
    await start(a!, b!, pizza!);
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, bill.billId, 2));
    const answer = await post(
      await ask(bill.billId, [[a!, b!], pizza!], {
        reasonId: venue.reasonId.houseVoid,
        approver: manager(),
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect((await dishesOf(bill.billId)).map((row) => [row.id, row.lineTotal])).toEqual([
      [b, 1200],
    ]);
  });

  it.each(["keep_charge", "remove_charge"])(
    "refuses a served member of an open selection (%s)",
    async (outcome) => {
      const bill = await sent(["Pizza", "Burger"]);
      await start(...bill.ids);
      await inTx(venue, (tx) => serveLine(tx, venue.cfg, bill.billId, 2));
      const request = await ask(bill.billId, bill.ids, {
        outcome,
        reasonId: venue.reasonId.houseVoid,
        approver: manager(),
      });
      const before = await everything();
      expect(await post(request)).toMatchObject({
        status: 409,
        json: { code: "ticket.already_served" },
      });
      expect(await everything()).toEqual(before);
    },
  );

  async function paidBurgers(served: number) {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "2" }, { name: "Pizza" }]);
    const [a, b, pizza] = (await dishesOf(bill.billId)).map(({ id }) => id);
    await start(a!, b!, pizza!);
    expect((await cashPayment(venue, venue.cookie.staff, bill.billId, "33.00")).status).toBe(200);
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, bill.billId, served));
    return { bill, a, b, pizza };
  }

  it.each(["single", "selected"])(
    "removes the unserved burger even when the last portion was served (%s)",
    async (route) => {
      const { bill, a, b, pizza } = await paidBurgers(2);
      const options = { reasonId: venue.reasonId.houseVoid, approver: manager() };
      const answer =
        route === "single"
          ? await cancelItemHttp(venue.db, venue.app, venue.cookie.staff, bill.billId, 1, "1", {
              ...options,
              outcome: "remove_charge",
              lineIds: [a!, b!],
            })
          : await post(await ask(bill.billId, [[a!, b!], pizza!], options));
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect((await dishesOf(bill.billId)).map((row) => [row.id, row.lineTotal])).toEqual([
        [a, 0],
        [b, 1200],
        [pizza, route === "single" ? 900 : 0],
      ]);
    },
  );

  it("keeps the paid charges and cancels only the remaining portions once", async () => {
    const { bill, a, b, pizza } = await paidBurgers(1);
    const request = await ask(bill.billId, [[a!, b!], pizza!], { outcome: "keep_charge" });
    const before = await everything();
    const answer = await post(request);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await stateOf(bill)).toMatchObject({
      status: "settled",
      records: [
        { lineName: "Burger", quantity: 1000, chargeKept: true },
        { lineName: "Pizza", quantity: 1000, chargeKept: true },
      ],
    });
    const after = await everything();
    expect(
      after.cancellations
        .filter((row) => [a, b, pizza].includes(row.lineId))
        .map((row) => row.lineId)
        .sort(),
    ).toEqual([b, pizza].sort());
    expect(after.sales).toEqual(before.sales);
    expect(after.payments).toEqual(before.payments);
    expect(after.refunds).toEqual(before.refunds);
    expect(after.records).toEqual(before.records);
    expect(await post(request)).toEqual(answer);
    expect(await everything()).toEqual(after);
  });

  it("refuses to keep the charge when one dish was never fired, changing nothing", async () => {
    const bill = await sent(["Pizza"]);
    const [salad] = await hold(bill, "Salad");
    await start(bill.ids[0]!);
    const request = await ask(bill.billId, [bill.ids[0]!, salad!], { outcome: "keep_charge" });
    const before = await everything();
    const answer = await post(request);
    expect(answer).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "outcome" } },
    });
    expect(await everything()).toEqual(before);
  });

  it("cancels none when the second dish changed since it was read", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    const request = await ask(bill.billId, bill.ids.slice(0, 2), {
      reasonId: venue.reasonId.houseVoid,
      approver: manager(),
    });
    await start(bill.ids[1]!);
    const before = await everything();
    const answer = await post(request);
    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "tab.cancel_context_changed",
      params: { context: { stage: "started" } },
    });
    expect(await everything()).toEqual(before);
  });

  it("cancels a row of portions beside a single dish, with one record each", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "3" }, { name: "Pizza" }]);
    const [a, b, c, pizza] = (await dishesOf(bill.billId)).map(({ id }) => id);
    await start(a!, pizza!);
    const answer = await post(
      await ask(bill.billId, [[a!, b!, c!], pizza!], {
        reasonId: venue.reasonId.houseVoid,
        approver: manager(),
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const after = await stateOf(bill);
    expect(after.dishes).toEqual([]);
    expect(after.records).toMatchObject([
      { lineName: "Burger", quantity: 3000 },
      { lineName: "Pizza", quantity: 1000 },
    ]);
    expect(after.records).toHaveLength(2);
  });

  it("cancels a row in the place of its first portion, whichever portion the request goes by", async () => {
    for (const first of [true, false]) {
      const bill = await sent(["Burger", "Pizza", "Burger", "Water"]);
      const [burger, pizza, again] = bill.ids;
      await start(burger!, pizza!, again!);
      const row = first ? [burger!, again!] : [again!, burger!];
      const answer = await post(
        await ask(bill.billId, [row, pizza!], {
          reasonId: venue.reasonId.houseVoid,
          approver: manager(),
        }),
      );
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const recorded = await venue.db
        .select({ lineId: adjustments.lineId, quantity: adjustments.quantity })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, bill.billId))
        .orderBy(sql`rowid`);
      expect(recorded, `going by the ${first ? "first" : "second"} Burger`).toEqual([
        { lineId: burger, quantity: 2000 },
        { lineId: pizza, quantity: 1000 },
      ]);
    }
  });

  it("cancels only what is left of a row and leaves out its dishes already cancelled", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "3" }, { name: "Pizza" }]);
    const [a, b, c, pizza] = (await dishesOf(bill.billId)).map(({ id }) => id);
    await start(a!, b!, c!, pizza!);
    const kept = await post(await ask(bill.billId, [a!], { outcome: "keep_charge" }));
    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    const answer = await post(
      await ask(bill.billId, [[a!, b!, c!], pizza!], { outcome: "keep_charge" }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect((await stateOf(bill)).records).toMatchObject([
      { lineName: "Burger", quantity: 1000 },
      { lineName: "Burger", quantity: 2000 },
      { lineName: "Pizza", quantity: 1000 },
    ]);
  });
});

describe("a request that leaves the bill paid in full", () => {
  it("leaves the bill open without asking, then the button issues one invoice, and replays", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    await contribute(bill.billId, "2.00");
    const request = await ask(bill.billId, bill.ids.slice(0, 2));
    const before = await everything();
    const cancelled = await post(request);
    await expectStillOpen(venue, bill.billId, cancelled);
    expect(cancelled.json).toMatchObject((await stateOf(bill)).revisions);

    const closed = await expectClosedByButton(venue, venue.cookie.staff, bill.billId, cancelled);
    expect(closed.json).toHaveProperty("invoice.total", "2.00");
    const after = await stateOf(bill);
    expect(after.status).toBe("settled");
    expect(after.sales).toMatchObject([{ total: 200 }]);
    const now = await everything();
    expect(now.records).toBe(before.records + 1);

    expect(await post(request)).toEqual(cancelled);
    expect(await everything()).toEqual(now);
  });

  it("judges a bill that is fully paid only between two dishes on where it ends", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    // What is left once the Pizza is off and the Burger is not.
    await contribute(bill.billId, "14.00");
    const answer = await post(await ask(bill.billId, bill.ids.slice(0, 2)));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).not.toHaveProperty("invoice");
    const after = await stateOf(bill);
    expect(after).toMatchObject({ status: "open", sales: [] });
  });

  it("never asks and never issues when the charges are kept", async () => {
    const partPaid = await sent(["Pizza", "Burger", "Water"]);
    const paidUp = await sent(["Pizza", "Burger", "Water"]);
    await contribute(partPaid.billId, "2.00");
    // Money that covers the bill without having issued it, which removing a charge would complete.
    await venue.db.insert(billPayments).values({
      workingOrderId: paidUp.billId,
      submissionId: randomUUID(),
      fingerprint: "fixture",
      kind: "contribution",
      method: "cash",
      applied: 2300,
      tendered: 2300,
      state: "received",
      requestedBy: venue.staffId,
      source: "device",
      deviceId: venue.deviceId,
      receivedAt: new Date().toISOString(),
    });
    for (const bill of [partPaid, paidUp]) {
      const dishes = bill.ids.slice(0, 2);
      await start(...dishes);
      const answer = await post(await ask(bill.billId, dishes, { outcome: "keep_charge" }));
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(answer.json).not.toHaveProperty("invoice");
      expect(await stateOf(bill)).toMatchObject({ status: "open", sales: [] });
    }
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
      const request = await ask(bill.billId, [pizza!, burger!], {
        reasonId: venue.reasonId.houseVoid,
        approver: manager(),
      });
      const first = await post(request);
      const closed = await expectClosedByButton(venue, venue.cookie.staff, bill.billId, first);
      expect(closed.json).toMatchObject({ invoice: { total: "2.00" } });
      expect(first.json).toMatchObject({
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
  it("answers the same and cancels nothing more, whatever order it lists the dishes in", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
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
    const bill = await billWith(venue, [{ name: "Burger", quantity: "3" }, { name: "Pizza" }]);
    const [a, b, c, pizza] = (await dishesOf(bill.billId)).map(({ id }) => id);
    const request = await ask(bill.billId, [[a!, b!, c!], pizza!]);
    const first = await post(request);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const before = await everything();
    const [row, ...others] = request.body.dishes as object[];
    const dishes = [{ ...row, lineIds: [c, a, b] }, ...others];
    expect(await post({ ...request, body: { ...request.body, dishes } })).toEqual(first);
    expect(await everything()).toEqual(before);
  });

  it("answers the same whichever portion of a row it goes by", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "2" }, { name: "Pizza" }]);
    const [a, b, pizza] = (await dishesOf(bill.billId)).map(({ id }) => id);
    const request = await ask(bill.billId, [[a!, b!], pizza!]);
    const first = await post(request);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const before = await everything();
    const [row, ...others] = request.body.dishes as object[];
    const dishes = [{ ...row, lineId: b, lineIds: [b, a] }, ...others];
    expect(await post({ ...request, body: { ...request.body, dishes } })).toEqual(first);
    expect(await everything()).toEqual(before);
  });

  it("is answered while the box waits for a restart, though a fresh request is refused", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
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

  it("refuses the id with another list of dishes", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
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
  /** The first dish comes off without a PIN; the second was started, so it needs one. */
  async function secondNeedsApproval(overrides: object) {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    await start(bill.ids[1]!);
    const request = await ask(bill.billId, bill.ids.slice(0, 2), {
      reasonId: venue.reasonId.houseVoid,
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
    expect((await stateOf(bill)).records).toMatchObject([
      { lineName: "Burger", approvedBy: venue.managerId },
      { lineName: "Pizza", approvedBy: null },
    ]);
    expect(JSON.stringify((await everything()).commands)).not.toContain(`"${PINS.manager}"`);
  });

  it("is worked out once for two started dishes", async () => {
    const bill = await sent(["Pizza", "Burger"]);
    await start(...bill.ids);
    const request = await ask(bill.billId, bill.ids, {
      reasonId: venue.reasonId.houseVoid,
      approver: manager(),
    });
    watchDerivationsAndLock(venue.db, PINS.manager, anotherWriter);
    expect((await post(request)).status).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(watchedDerivationCount()).toBe(1);
  });

  it("is not worked out when the charges are kept", async () => {
    const bill = await sent(["Pizza", "Burger"]);
    await start(...bill.ids);
    const keeping = await ask(bill.billId, bill.ids, {
      outcome: "keep_charge",
      approver: manager(),
    });
    watchDerivationsAndLock(venue.db, PINS.manager);
    expect((await post(keeping)).status).toBe(200);
    expect(watchedDerivationCount()).toBe(0);
    expect(await watchedOrder()).toEqual([]);
  });

  it("is refused when missing, cancelling nothing", async () => {
    const { request } = await secondNeedsApproval({});
    const before = await everything();
    const answer = await post(request);
    expect(answer.status).toBe(403);
    expect(answer.json).toMatchObject({ code: "adjustment.approval_required" });
    expect(await everything()).toEqual(before);
  });

  it("counts one wrong attempt a request, however many dishes it covers", async () => {
    const bill = await sent(["Pizza", "Burger"]);
    await start(...bill.ids);
    const wrong = await ask(bill.billId, bill.ids, {
      reasonId: venue.reasonId.houseVoid,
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

  it.each(["keep_charge", "remove_charge"])(
    "refuses the whole paid selection if a dish has already been served (%s)",
    async (outcome) => {
      const bill = await sent(["Pizza", "Burger"]);
      await start(...bill.ids);
      expect((await cashPayment(venue, venue.cookie.staff, bill.billId, "21.00")).status).toBe(200);
      await inTx(venue, (tx) => serveLine(tx, venue.cfg, bill.billId, 2));
      const request = await ask(bill.billId, bill.ids, {
        outcome,
        reasonId: venue.reasonId.houseVoid,
        approver: manager(),
      });
      const before = await everything();
      expect(await post(request)).toMatchObject({
        status: 400,
        json: { code: "adjustment.quantity_invalid" },
      });
      expect(await everything()).toEqual(before);
    },
  );

  it("refuses a dish on the party's other bill", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    const path = `/api/bills/${bill.billId}/move-dishes`;
    const moved = await send(venue.app, venue.cookie.staff, "POST", path, {
      ...((await observedBillActionBody(venue.db, path, { toBillId: null })) as object),
      partyId: bill.partyId,
      expectedPartyRevision: (await stateOf(bill)).revisions.revision,
      lineIds: [bill.ids[1]],
    });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    const request = await ask(bill.billId, bill.ids.slice(0, 2));
    const before = await everything();
    expect(await post(request)).toEqual({
      status: 400,
      json: {
        code: "tab.line_not_found",
        params: { tabId: bill.billId, lineId: bill.ids[1] },
      },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses a bill of another party", async () => {
    const bill = await sent(["Pizza", "Burger"]);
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
    const bill = await sent(["Pizza", "Burger"]);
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
    expect(await post({ path, body })).toEqual({
      status: 409,
      json: { code: "bill.other_party", params: { workingOrderId: elsewhere.billId } },
    });
    const missing = {
      ...body,
      expectedEdit: { ...(body.expectedEdit as object), billId: nowhere },
    };
    expect(await post({ path, body: missing })).toEqual({
      status: 409,
      json: { code: "tab.not_open", params: { tabId: nowhere } },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses a line named twice, on its own or within a row", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "2" }, { name: "Pizza" }]);
    const [a, b, pizza] = (await dishesOf(bill.billId)).map(({ id }) => id);
    const twice = await ask(bill.billId, [pizza!, pizza!]);
    const inRow = await ask(bill.billId, [[a!, b!], b!]);
    const before = await everything();
    expect(await post(twice)).toEqual(badRequest("dishes"));
    expect(await post(inRow)).toEqual(badRequest("dishes"));
    expect(await everything()).toEqual(before);
  });

  it("refuses a row that leaves out the line it goes by", async () => {
    const bill = await billWith(venue, [{ name: "Burger", quantity: "3" }, { name: "Pizza" }]);
    const [a, b, c] = (await dishesOf(bill.billId)).map(({ id }) => id);
    const request = await ask(bill.billId, [[a!, b!, c!]]);
    const [row] = request.body.dishes as object[];
    const before = await everything();
    const dishes = [{ ...row, lineIds: [b, c] }];
    expect(await post({ ...request, body: { ...request.body, dishes } })).toEqual(
      badRequest("lineIds"),
    );
    expect(await everything()).toEqual(before);
  });

  it.each(["draft", "copy", "only", "spare"])(
    "removing every dish leaves the right bill open: %s",
    async (kind) => {
      const bill = await sent(["Pizza", "Burger"]);
      if (kind !== "only") await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, bill.partyId));
      if (kind === "draft") await draftBy(venue.staffId, bill);
      if (kind === "copy")
        await venue.db
          .update(workingOrders)
          .set({ beforeRestore: true })
          .where(eq(workingOrders.id, bill.billId));
      const before = await everything();
      const answer = await post(await ask(bill.billId, bill.ids));
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(await stateOf(bill)).toMatchObject({
        status: kind === "spare" ? "abandoned" : "open",
        dishes: [],
      });
      expect((await everything()).drafts).toEqual(before.drafts);
    },
  );

  it("refuses while a colleague is editing the bill", async () => {
    const bill = await sent(["Pizza", "Burger"]);
    const { edit } = await draftBy(venue.managerId, bill);
    const request = await ask(bill.billId, bill.ids);
    const before = await everything();
    expect(await post(request)).toMatchObject({
      status: 409,
      json: {
        code: "draft.taken_over",
        params: { billId: bill.billId, ownerId: venue.managerId, edit },
      },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses an observation of who is editing the bill that is out of date", async () => {
    const bill = await sent(["Pizza", "Burger"]);
    const expectedEdit = await inTx(venue, (tx) => readBillEditState(tx, bill.billId));
    const { edit } = await draftBy(venue.staffId, bill);
    const request = await ask(bill.billId, bill.ids, { expectedEdit });
    const before = await everything();
    expect(await post(request)).toMatchObject({
      status: 409,
      json: { code: "draft.out_of_date", params: { billId: bill.billId, edit } },
    });
    expect(await everything()).toEqual(before);
  });

  it("cancels none when the second dish's reason needs a note", async () => {
    const bill = await sent(["Pizza", "Burger", "Water"]);
    await start(bill.ids[1]!);
    const request = await ask(bill.billId, bill.ids.slice(0, 2), {
      reasonId: venue.reasonId.mistake,
      approver: manager(),
    });
    const before = await everything();
    expect(await post(request)).toMatchObject({
      status: 400,
      json: { code: "adjustment.note_required" },
    });
    expect(await everything()).toEqual(before);
  });

  it("refuses 0 or 101 dishes, and lets 100 past the count check", async () => {
    const bill = await sent(["Pizza"]);
    const request = await ask(bill.billId, bill.ids);
    const [{ expectedContext }] = request.body.dishes as [{ expectedContext: unknown }];
    const of = (count: number) => ({
      ...request,
      body: {
        ...request.body,
        dishes: Array.from({ length: count }, () => ({ lineId: randomUUID(), expectedContext })),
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

  it("needs a reason when preparation started, even for dishes never fired", async () => {
    const bill = await sent(["Pizza", "Burger"], "hold");
    const flagged = await ask(bill.billId, bill.ids, { preparationStarted: true });
    const fired = await sent(["Pizza", "Burger"]);
    await start(fired.ids[1]!);
    const started = await ask(fired.billId, fired.ids);
    const before = await everything();
    expect(await post(flagged)).toEqual(badRequest("reasonId"));
    expect(await post(started)).toEqual(badRequest("reasonId"));
    expect(await everything()).toEqual(before);
  });

  it("refuses a party or bill revision that is not the current one", async () => {
    const bill = await sent(["Pizza", "Burger"]);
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
    const bill = await sent(["Pizza", "Burger"]);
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
    const bill = await sent(["Pizza", "Burger"]);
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
