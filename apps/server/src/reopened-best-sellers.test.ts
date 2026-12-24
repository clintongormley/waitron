import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeTopSellers, resolveVenueClock } from "@waitron/reporting";
import { decimalToCents, decimal } from "@waitron/shared";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { send } from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import {
  correctedBills,
  setupCorrectedBills,
  type Bill,
  type CorrectedBillVenue,
} from "./testing/corrected-bills.js";
import { commandFor, inTx } from "./testing/party-venue.js";
import { compSpecLine, discountSpecLine, specLineId } from "./testing/set-menu-spec-fixture.js";
import { readOrderRevision } from "./working-order-context.js";

// Best sellers counts the dishes a reopened bill was closed with, however often it was closed.
let corrected: CorrectedBillVenue;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    corrected = await setupCorrectedBills(db);
  },
});

const steps = correctedBills(() => corrected);
const venue = () => corrected.venue;

/** A bill of a case with the receipt or invoice its give-backs name. */
interface Sold extends Bill {
  saleId: string;
}
type Step = (bill: Sold) => Promise<unknown>;

/** The portions and net cents reported by staff name. */
async function reported(): Promise<Map<string, { count: number; net: number }>> {
  const year = venue().clock.now().instant.getFullYear();
  const top = await inTx(venue(), async (tx) =>
    computeTopSellers(tx, {
      ...(await resolveVenueClock(tx, venue().cfg.nodeId)),
      nodeIds: [venue().cfg.nodeId],
      fromBusinessDay: `${year - 1}-01-01`,
      toBusinessDay: `${year + 1}-12-31`,
      limit: 100,
    }),
  );
  return new Map(
    top.map(({ name, quantity, total }) => [
      name,
      { count: Number(quantity), net: decimalToCents(decimal(total)) },
    ]),
  );
}

const lineOf = (bill: Bill, name: string, nth?: number) =>
  specLineId(corrected.spec, bill.tabId, name, nth);

const off =
  (percent: number, name?: string, nth?: number): Step =>
  async (bill) =>
    discountSpecLine(
      corrected.spec,
      bill.tabId,
      name === undefined ? null : await lineOf(bill, name, nth),
      percent * 100,
    );
const free =
  (name: string): Step =>
  async (bill) =>
    compSpecLine(corrected.spec, bill.tabId, await lineOf(bill, name));
const add =
  (name: string): Step =>
  (bill) =>
    steps.order(bill, [{ name, quantity: "1" }]);
const cancel =
  (name: string, nth = 0): Step =>
  async (bill) => {
    const id = await lineOf(bill, name, nth);
    const [line] = venue().db.all<{ lineNo: number }>(
      sql`select line_no as lineNo from working_order_lines where id = ${id}`,
    );
    const answer = await cancelItemHttp(
      venue().db,
      corrected.app,
      corrected.cookie,
      bill.tabId,
      line!.lineNo,
      undefined,
      {
        reasonId: await inTx(venue(), cancelReasonId),
        preparationStarted: false,
        closeConfirmed: true,
      },
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  };
const fullInvoice: Step = async (bill) => {
  bill.saleId = await steps.makeFullInvoice(bill.saleId);
};

/** Closes the bill by Print, unless a payment closed it. */
async function close(bill: Bill) {
  if (!steps.stateOf(bill).reopened) return;
  const answer = await send(
    corrected.app,
    corrected.cookie,
    "POST",
    `/api/working-orders/${bill.tabId}/close-reopened`,
    {
      how: "print",
      expectedRevision: await inTx(venue(), (tx) => readOrderRevision(tx, bill.tabId)),
    },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

/** What Best sellers gained over the bill of `dishes`, `first` done before it is paid, `closed` on
 * its receipt, and `then` once it is reopened. */
async function sold(
  dishes: [string, string][],
  { first = [], closed = [], then }: { first?: Step[]; closed?: Step[]; then: Step[] },
): Promise<string> {
  const before = await reported();
  const bill: Sold = {
    ...(await steps.bill(dishes.map(([name, quantity]) => ({ name, quantity })))),
    saleId: "",
  };
  for (const step of first) await step(bill);
  await steps.payRest(bill);
  const [own] = venue().db.all<{ id: string }>(
    sql`select id from sales where working_order_id = ${bill.tabId}`,
  );
  bill.saleId = own!.id;
  for (const step of closed) await step(bill);
  await steps.reopen(bill);
  for (const step of then) await step(bill);
  await close(bill);
  return [...(await reported())]
    .map(([name, now]) => ({
      name,
      count: now.count - (before.get(name)?.count ?? 0),
      net: now.net - (before.get(name)?.net ?? 0),
    }))
    .filter(({ count, net }) => count !== 0 || net !== 0)
    .map(({ name, count, net }) => `${name} ${count} ${(net / 100).toFixed(2)}`)
    .sort()
    .join(", ");
}

type Case = [string, [string, string][], Parameters<typeof sold>[1], string];
const PAELLAS: [string, string][] = [["Paella", "2"]];

it.each<Case>([
  [
    "25% kept and another added",
    PAELLAS,
    { first: [off(25)], then: [add("Paella")] },
    "Paella 3 40.91",
  ],
  [
    "one swapped for a Tarta",
    PAELLAS,
    { then: [cancel("Paella"), add("Tarta")] },
    "Paella 1 18.18, Tarta 1 13.64",
  ],
  [
    "the paid Paella cancelled on a full invoice beside a free one",
    [
      ["Paella", "1"],
      ["Paella", "1"],
      ["Water", "1"],
    ],
    { first: [free("Paella")], closed: [fullInvoice], then: [cancel("Paella", 1)] },
    "Paella 1 0.00, Water 1 1.82",
  ],
  [
    "a Water at full price cancelled beside three at half",
    [["Water", "4"]],
    {
      first: [0, 1, 2].map((nth) => off(50, "Water", nth)),
      closed: [fullInvoice],
      then: [cancel("Water", 3)],
    },
    "Water 3 2.73",
  ],
])("counts the dishes left after %s", async (_, dishes, what, expected) => {
  expect(await sold(dishes, what)).toBe(expected);
});

it("counts a set menu at 50% off and another added as two", async () => {
  const daily: [string, string][] = [
    ["Soup", "1"],
    ["Ham", "1"],
  ];
  const then = [add("Soup"), add("Ham")];
  expect(await sold(daily, { first: [off(50, "Daily menu")], then })).toContain(
    "Daily menu 2 19.09, Ham 2 4.09",
  );
});

it("counts a discounted Paella moved from another reopened bill once, at its new price", async () => {
  const before = await reported();
  const [from, to] = [
    await steps.bill([
      { name: "Paella", quantity: "1" },
      { name: "Water", quantity: "1" },
    ]),
    await steps.bill([{ name: "Paella", quantity: "1" }]),
  ];
  await discountSpecLine(corrected.spec, from.tabId, null, 2500);
  for (const bill of [from, to]) {
    await steps.payRest(bill);
    await steps.reopen(bill);
  }
  await steps.removeDiscounts(from);
  const paella = await lineOf(from, "Paella");
  const command = await commandFor(venue(), from.partyId);
  const { billId } = await inTx(venue(), (tx) =>
    moveDishes(tx, venue().cfg, from.tabId, null, [paella], command),
  );
  await steps.payRest({ ...from, tabId: billId });
  for (const bill of [from, to]) await close(bill);
  const after = await reported();
  expect(after.get("Paella")!.count - (before.get("Paella")?.count ?? 0)).toBe(2);
});
