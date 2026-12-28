import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import * as aeat from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeDailyClose } from "@waitron/reporting";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { keptClosedByBox } from "./closed-by-box.js";
import { listOrders } from "./orders-list.js";
import { seatedWithOneHeld } from "./testing/added-dish.js";
import { provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import * as venues from "./testing/bill-venue.js";
import * as cancels from "./testing/cancel-bill.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { sentCounterOrder, storeCash } from "./testing/exactly-paid-fixture.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import { personHolding } from "./testing/session-holding.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import * as bills from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let av: AdvanceVenue, zoneId: string;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    av = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set
      capabilities = json_insert(capabilities, '$[#]', 'print-receipt') where name = 'Counter till'`);
    const offers = { zone: "counter", orderStart: "counter" } as const;
    ({ zoneId } = await venues.inTx(av.venue, (tx) => offerProducts(tx, offers)));
  },
});
const v = () => av.venue;
const inTx = <T>(work: Parameters<typeof venues.inTx<T>>[1]) => venues.inTx(v(), work);
const settled = settledBillSteps(v);
afterEach(async () => {
  await inTx((tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  vi.useRealTimers();
});

const at = (day: number, hour: number) => vi.setSystemTime(new Date(Date.UTC(2027, 0, day, hour)));
const all = <T>(q: ReturnType<typeof sql>) => v().db.all<T>(q);
const send = (method: "GET" | "POST", path: string, body?: object) =>
  venues.send(v().app, v().cookie, method, path, body);
const PIN = () => ({ personId: v().adminId, pin: "1234" });
const must = (a: { status: number; json: Record<string, unknown> }) => {
  expect(a.status, JSON.stringify(a.json)).toBe(200);
  return a.json;
};
const orderOf = (bill: string) =>
  all<{ party: string; status: string }>(
    sql`select party_id as party, status from working_orders where id = ${bill}`,
  )[0]!;

async function closeDay(day: number) {
  at(day, 5);
  expect(await newDayCloseJob(v(), { at: new Date() }).pass()).toBeNull();
}
/** The bill is made at noon on the 12th; the box closes it at 05:00 on the 13th. */
async function closedByTheBox(make: () => Promise<string>) {
  at(12, 12);
  const bill = await make();
  await closeDay(13);
  at(13, 9);
  return bill;
}
const allSent = async () => (await venues.seatedWith(v(), "Octopus", "Croquettes")).tabId;
const withHeld = async () => (await seatedWithOneHeld(v(), ["Octopus"], "Croquettes")).tabId;
const counterOrder = async () => {
  const id = await sentCounterOrder(v(), zoneId, [TORTE]);
  const { db, backend, clock, cfg, operatorId } = v();
  const deps = { db, backend, clock, admission: testTradingAdmission() };
  await issueOrderInvoice(deps, cfg, id, operatorId);
  return id;
};
const printed = (make: () => Promise<string>) => async () => {
  const bill = await make();
  must(await bills.printBill(v(), { partyId: orderOf(bill).party }, bill, true));
  return bill;
};
/** What the bill and every bill reopened from it filed, in order, in cents. */
const filed = (bill: string) =>
  all<{ total: number; voided: number; voids: number }>(sql`
    with recursive bills(id) as (select ${bill}
        union select w.id from working_orders w join bills on w.reopened_from = bills.id),
      f(id) as (select id from sales where working_order_id in (select id from bills)
        union select s.id from sales s join f on s.corrects_sale_id = f.id)
    select total, (select count(*) from sale_voids where sale_id = s.id) as voided,
      (select count(*) - 1 from verifactu_records where sale_id = s.id) as voids
    from sales s where id in (select id from f) order by rowid`).map(({ total, voided, voids }) =>
    voided + voids === 0 ? total : `${total} annulled ${voided === voids ? voids : "wrongly"}`,
  );
/** What Find a bill's unpaid bills say the bill owes, and how it stands in Orders under Closed by the
 * box on the 12th. */
async function stands(bill: string) {
  const query = "q=&page=0&sort=openedAt&direction=descending&owed=true";
  const rows = must(await send("GET", `/api/bills?${query}`)).rows as Record<string, string>[];
  const list = await inTx(async (tx) => {
    const night = { from: "2027-01-12", to: "2027-01-12", ...(await readVenueClock(tx)) };
    const asked = { ids: [bill], limit: 9, scope: "all", status: "all", credited: false } as const;
    const shown = { ...asked, displayOrderTotal: true };
    return listOrders(tx, { ...shown, ...keptClosedByBox(night) });
  });
  const owes = rows.find((row) => row.workingOrderId === bill)?.stillOwed;
  return [owes, ...list.rows.map(({ status, total }) => `${status} ${total}`)];
}
const findBill = async (bill: string) => must(await send("GET", `/api/bills/${bill}`));
const cancel = (bill: string) => cancels.cancelBillOnTill(v(), bill, { override: PIN() });
describe("cancelling a bill the box left unpaid", () => {
  it.each([
    ["printed, all sent", printed(allSent), "30.00", "voided 30.00", ["3000 annulled 1"]],
    ["printed, a dish held", printed(withHeld), "20.00", "cancelled 0.00", [3000, -1000, -2000]],
    ["a printed Counter order", counterOrder, "18.00", "voided 18.00", ["1800 annulled 1"]],
  ])("%s: annuls or credits the receipt once", async (_name, make, owes, inOrders, after) => {
    const bill = await closedByTheBox(make);
    expect(await stands(bill)).toEqual([owes, `left_without_paying ${owes}`]);
    expect(await findBill(bill)).toHaveProperty("cancellable");
    expect(await cancel(bill)).toMatchObject({ status: 200, view: { ending: "cancel" } });
    expect(await stands(bill)).toEqual([undefined, inOrders]);
    expect((await cancel(bill)).status).toBe(409);
    expect(filed(bill)).toEqual(after);
    expect(orderOf(bill).status).toBe("abandoned");
  });

  it("credits one never printed, once the 5.00 paid on it is given back", async () => {
    let paid = "";
    const bill = await closedByTheBox(async () => {
      const made = await allSent();
      paid = await storeCash(v(), made, "5.00");
      return made;
    });
    expect(filed(bill)).toEqual([3000]);
    expect(await findBill(bill)).not.toHaveProperty("cancellable");
    await venues.refundCashAsManager(v(), bill, paid, "5.00");
    expect(await findBill(bill)).toHaveProperty("cancellable");
    must(await cancel(bill));
    expect(filed(bill)).toEqual([3000, -3000]);
  });

  it("is not offered, and refused, while a card tip is still on it", async () => {
    let paid = "";
    const bill = await closedByTheBox(async () => {
      const made = await printed(allSent)();
      paid = await venues.takeContribution(v(), made, "5.00", { method: "card", tip: "1.00" });
      return made;
    });
    must(await venues.refundAsManager(v(), bill, paid, "5.00"));
    expect(await findBill(bill)).not.toHaveProperty("cancellable");
    const code = "bill.payments_received";
    expect(await cancel(bill)).toMatchObject({ status: 409, json: { code } });
    must(await venues.refundAsManager(v(), bill, paid, "0.00", { tip: "1.00" }));
    expect(await findBill(bill)).toHaveProperty("cancellable");
    must(await cancel(bill));
    expect(filed(bill)).toEqual([3000, -3000]);
  });

  it("annuls it once from two tills at once, and for a request sent twice", async () => {
    const bill = await closedByTheBox(printed(allSent));
    const path = cancels.closeWithoutPayingPath(bill);
    const { shown } = must(await send("GET", path));
    const request = () => cancels.cancelBillRequest(v().db, bill, shown, PIN());
    const [one, two] = [await request(), await request()];
    const sent = await Promise.all([one, two, one].map((body) => send("POST", path, body)));
    expect(sent.map(({ status }) => status)).toEqual([200, 409, 200]);
    expect(filed(bill)).toEqual(["3000 annulled 1"]);
  });

  it("needs the right to cancel a receipt, or the PIN of somebody who has it", async () => {
    const bill = await closedByTheBox(printed(allSent));
    const pin = { pinHash: fixturePinHash("5555") };
    const personId = await personHolding(v().db, ["till.operate"], pin);
    const { deviceId } = v().cfg.origin as { deviceId: string };
    const { token } = await inTx((tx) => loginWithPin(tx, { deviceId, personId, pin: "5555" }));
    const till = { ...v(), cookie: await sessionCookieForTest(v().db, token) };
    const alone = await cancels.cancelBillOnTill(till, bill);
    expect(alone).toMatchObject({ status: 403, view: { needs: ["sale.void"] } });
    expect(filed(bill)).toEqual([3000]);
    must(await cancels.cancelBillOnTill(till, bill, { override: PIN() }));
    expect(filed(bill)).toEqual(["3000 annulled 1"]);
  });

  it("changes only the day it is cancelled on", async () => {
    const clock = await inTx(readVenueClock);
    const read = (businessDay: string) =>
      inTx((tx) => computeDailyClose(tx, { ...clock, businessDay }));
    const days = () => Promise.all(["2027-01-12", "2027-01-13", "2027-01-14"].map(read));
    const bill = await closedByTheBox(printed(allSent));
    at(14, 9);
    const [d12, d13, d14] = await days();
    must(await cancel(bill));
    const [e12, e13, e14] = await days();
    expect([e12, e13]).toEqual([d12, d13]);
    expect(Number(e14!.vat.grossTotal)).toBe(Number(d14!.vat.grossTotal) - 30);
  });

  it.each([
    ["waiting to be sent", aeat.waitingToBeSent],
    ["refused", (db: never, id: string) => aeat.refusedByAeat(db, id, "1100")],
    ["refused as in the future", (db: never, id: string) => aeat.refusedByAeat(db, id)],
    ["held behind a refused one", aeat.heldFromSending],
    ["accepted", aeat.acceptedByAeat],
  ] as const)("credits what is left while the box's correction is %s", async (_name, leave) => {
    const bill = await closedByTheBox(printed(withHeld));
    const [receipt, correction] = all<{ id: string }>(sql`select s.id from sales s join sales o
      on o.id in (s.id, s.corrects_sale_id) where o.working_order_id = ${bill} order by s.rowid`);
    await aeat.acceptedByAeat(v().db, receipt!.id);
    await leave(v().db as never, correction!.id);
    must(await cancel(bill));
    expect(filed(bill)).toEqual([3000, -1000, -2000]);
  });

  const pay = (bill: string, amount: string) =>
    venues.takeContribution(v(), bill, amount, { method: "cash" });
  const none = (bill: string) => Promise.resolve(bill);
  const serve = async (bill: string) =>
    must(await bills.serve(v(), { partyId: orderOf(bill).party }, bill, "Octopus"));
  const record = async (bill: string) =>
    must((await settled.leaveUnpaid(orderOf(bill).party, bill)) as never);

  it.each([
    ["paid later", none, (bill: string) => pay(bill, "30.00"), "bill.nothing_outstanding"],
    ["part paid later", none, (bill: string) => pay(bill, "5.00"), "bill.payments_received"],
    ["part paid before", (bill: string) => pay(bill, "5.00"), none, "bill.payments_received"],
    ["with a dish served", serve, none, "bill.nothing_outstanding"],
    ["a person recorded", record, none, "bill.nothing_outstanding"],
  ])("refuses one %s", async (_name, before, after, code) => {
    const bill = await closedByTheBox(async () => {
      const made = await printed(allSent)();
      await before(made);
      return made;
    });
    await after(bill);
    const found = await send("GET", `/api/bills/${bill}`);
    expect(found.json).not.toHaveProperty("cancellable");
    expect(await cancel(bill)).toMatchObject({ status: 409, json: { code } });
    expect(filed(bill)).toEqual([3000]);
  });
});
