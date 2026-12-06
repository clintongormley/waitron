import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { readHistoryNodes } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { computeCategorySales, currentBusinessDay, resolveVenueClock } from "@waitron/reporting";
import { nodeId as brandNodeId } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { readFindBill } from "./find-bill-bills.js";
import type { TransactionRow } from "./find-bill-types.js";
import {
  adminTillCookie,
  makeFullInvoice,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import { parkOrder } from "./working-order-open.js";

// The A1885 Route A plan's Task 5b: what Find a bill and the reports read once a correction of the
// table's ticket gave money back from the deposit's payment (§1's example).
let advanceVenue: AdvanceVenue;
let counter: ZoneOffers;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    counter = await inTx(advanceVenue.venue, (tx) => offerProducts(tx, { zone: "counter" }));
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    await inTx(advanceVenue.venue, async (tx) => {
      adminCookie = await adminTillCookie(tx, advanceVenue.venue);
      await setReceiptContact(tx, "dining@example.test");
    });
  },
});

const venue = () => advanceVenue.venue;
const {
  exampleTable,
  advance,
  payRest,
  restId,
  giveBack,
  pressBody,
  numberOf,
  correctivesAgainst,
} = advanceBills(() => advanceVenue);

async function read(path: string) {
  const answer = await send(venue().app, venue().cookie, "GET", path);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json;
}

/** A counter order of the named dishes, placed and its dishes sent: Find a bill's Bills tab lists
 * it once paid until it is handed over, which a seated party's settled bill never is. */
async function placedAtCounter(...names: string[]): Promise<string> {
  const id = randomUUID();
  const lines = await inTx(venue(), async (tx) => {
    const picked = [];
    for (const name of names) {
      const [product] = await tx.all<{ id: string }>(
        sql`select id from products where name = ${name}`,
      );
      picked.push({ menuItemId: counter.offerFor(product!.id), quantity: "1" });
    }
    return picked;
  });
  await parkOrder({ db: venue().db }, venue().cfg, {
    id,
    lines,
    zoneId: counter.zoneId,
    operatorId: venue().operatorId,
  });
  await placeOrder(
    {
      admission: testTradingAdmission(),
      db: venue().db,
      backend: venue().backend,
      clock: venue().clock,
    },
    venue().cfg,
    id,
    venue().operatorId,
  );
  return id;
}

/** The transactions Find a bill lists today for `saleIds`, as number, type and amount. */
async function listedFor(...saleIds: string[]) {
  const page = (await read("/api/transactions")) as { rows: TransactionRow[] };
  return page.rows
    .filter((row) => saleIds.includes(row.saleId))
    .map((row) => [row.invoiceNumber, row.type, row.amount])
    .sort();
}

/** Category sales' gross and its payments-on-account row's, in cents, over the days around today. */
function categoryFigures() {
  return inTx(venue(), async (tx) => {
    const nodeId = brandNodeId(venue().cfg.nodeId);
    const clock = await resolveVenueClock(tx, nodeId);
    const day = new Date(`${currentBusinessDay(clock)}T00:00:00Z`);
    const shifted = (days: number) =>
      new Date(day.getTime() + days * 86_400_000).toISOString().slice(0, 10);
    const report = await computeCategorySales(tx, {
      nodeIds: await readHistoryNodes(tx, nodeId),
      fromBusinessDay: shifted(-1),
      toBusinessDay: shifted(1),
      timeZone: clock.timeZone,
      dayCutover: clock.dayCutover,
      cutoverChanges: clock.cutoverChanges,
      mode: "at_time_of_sale",
    });
    const cents = (gross: string | undefined) => Math.round(Number(gross ?? "0") * 100);
    return {
      gross: cents(report.gross),
      paymentsOnAccount: cents(
        report.tree.find((row) => row.kind === "payments_on_account")?.gross,
      ),
    };
  });
}

describe("§1's example, €55.00 given back on the table's ticket", () => {
  it("Find a bill's Bills tab reads a counter bill as €16.50 kept of its €71.50, owing nothing, what its Pay window reads as received", async () => {
    const billId = await placedAtCounter("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    await advance(billId, "22.00");
    await payRest(billId, "49.50");
    await giveBack(await restId(billId), "55.00");

    const row = await inTx(venue(), (tx) => readFindBill(tx, billId));
    const balance = await inTx(venue(), (tx) => readBillBalance(tx, billId));
    expect([row.total, row.paid, row.stillOwed, balance.received]).toEqual([
      "71.50",
      "16.50",
      "0.00",
      "16.50",
    ]);
  });

  it("Find a bill's Transactions tab lists the €5.50 given back from the deposit's payment under the table's ticket, beside its €49.50", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    await giveBack(saleId, "55.00");

    const rows = await listedFor(saleId, advanceId);
    const table = await numberOf(saleId);
    expect(rows.filter(([, type]) => type === "refund")).toEqual([
      [table, "refund", "-49.50"],
      [table, "refund", "-5.50"],
    ]);
  });

  it("the table's ticket made a full invoice first: Find a bill lists both refunds of €55.00 back on it under the ticket it was made from, as it lists the ticket's own", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);
    const given = await send(
      venue().app,
      adminCookie,
      "POST",
      `/api/transactions/${invoiceSaleId}/give-back`,
      await pressBody(invoiceSaleId, "55.00"),
    );
    expect(given.status, JSON.stringify(given.json)).toBe(200);

    const rows = await listedFor(saleId, advanceId, invoiceSaleId);
    const table = await numberOf(saleId);
    expect(rows.filter(([, type]) => type === "refund")).toEqual([
      [table, "refund", "-49.50"],
      [table, "refund", "-5.50"],
    ]);
  });

  it("Find a bill on the deposit still says it was taken off by the table's ticket, and lists the deposit and its credit to zero", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    await giveBack(saleId, "55.00");
    const [credit] = await correctivesAgainst(advanceId);

    const receipt = await read(`/api/transactions/${advanceId}/receipt`);
    expect({
      takenOffBy: receipt.takenOffBy,
      listed: await listedFor(advanceId, credit!.id),
    }).toEqual({
      takenOffBy: { saleId, invoiceNumber: await numberOf(saleId) },
      listed: [
        [await numberOf(advanceId), "sale", "22.00"],
        [await numberOf(credit!.id), "correction", "-22.00"],
      ],
    });
  });

  it("category sales count the dishes kept, €16.50, and the deposit, its deduction and their correctives net to nothing", async () => {
    const before = await categoryFigures();
    const { saleId } = await exampleTable("cash");
    await giveBack(saleId, "55.00");

    const after = await categoryFigures();
    expect({
      gross: after.gross - before.gross,
      paymentsOnAccount: after.paymentsOnAccount - before.paymentsOnAccount,
    }).toEqual({ gross: 1650, paymentsOnAccount: 0 });
  });
});
