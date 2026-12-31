import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { invoiceSeries, sales, withTransaction } from "@waitron/db";
import { seedDevice, seedNode } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VERIFACTU_HANDOVER } from "@waitron/fiscal-verifactu/src/handover-summary.js";
import { returnedInvoices } from "@waitron/fiscal-verifactu/src/returned-invoices.js";
import { copyReturnFiscalMetadata } from "@waitron/fiscal-verifactu/src/testing/returned-invoice.js";
import { startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import type { CanonicalValue } from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ReturnedRecordsOwner } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { cancelsWhatItCorrects } from "./corrective-to-zero.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { mountReportApi } from "./report-api.js";
import { advanceBills, printed, spanish } from "./testing/advance-bills.js";
import { seatedWith } from "./testing/bill-venue.js";
import { cancelLine } from "./testing/cancel-line.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import {
  billlessSale,
  charge,
  credit,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { takeOver } from "./testing/taken-over.js";
import { TORTE } from "./testing/venue-dessert.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

const migrations = migrationOptionsFor(manifestSets(), null);
const old = useVenueDb({ migrations });
const current = useVenueDb({ migrations });
const seat = VERIFACTU_HANDOVER.returnRecords!;

/** Sends the batches to a main box that holds the venue's settings, boxes, series and installations,
 * and none of its sales. */
async function receive(
  sender: string,
  batches: readonly CanonicalValue[],
  owner: ReturnedRecordsOwner,
  now = new Date("2026-10-16T09:00:00.000Z"),
) {
  await copyReturnFiscalMetadata(old.db, current.db, [
    "taxpayer",
    "settings",
    "day_cutover_changes",
  ]);
  await seedDevice(current.db);
  for (const batch of batches)
    expect(
      await withTransaction(current.db, (tx) => seat.receive(tx, sender, batch, now, owner)),
    ).toBe(true);
}

async function returnOwn(nodeId: string, now?: Date) {
  const batches = await withTransaction(old.db, (tx) => seat.read(tx, nodeId));
  await receive(nodeId, batches, { own: {} }, now);
}

/** Every box's records, sent by a later box that held them. */
async function returnOthers() {
  const sender = await seedNode(old.db);
  const destinationNodeId = await seedNode(old.db);
  const batches = await withTransaction(old.db, (tx) =>
    seat.readOthers!(tx, sender, destinationNodeId, []),
  );
  await receive(sender, batches!, { others: { destinationNodeId } });
}

const at = (venue: OrderVenue, time: string): OrderVenue => ({
  ...venue,
  clock: clockAtIso(`2026-10-15T${time}:00.000Z`),
});

/** Each corrective's invoice number and the type the till's Find a bill gives it. */
async function findABillNames(): Promise<Record<string, string>> {
  const page = await withTransaction(current.db, (tx) =>
    readFindTransactions(
      tx,
      parseTransactionsQuery(new URLSearchParams({ preset: "any", type: "corrective" })),
    ),
  );
  return Object.fromEntries(page.rows.map((row) => [row.invoiceNumber, row.type]));
}

/** The invoice numbers the dashboard's returned invoices report marks as a cancellation. */
async function dashboardCancellations(nodeId: string): Promise<string[]> {
  const token = await withTransaction(current.db, async (tx) => {
    const [person] = await seedPersons(tx, { displayName: "Report reader", role: "admin" });
    return (await startManagementSession(tx, { method: "password", personId: person!.id })).token;
  });
  const app = new Hono();
  mountReportApi(
    app,
    { db: current.db, cfg: { nodeId }, venueLocale: "en-GB", returnedInvoices },
    () => {},
  );
  const answer = await app.request("/management-api/reports/returned-invoices", {
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}` },
  });
  expect(answer.status).toBe(200);
  const { rows } = (await answer.json()) as {
    rows: { invoiceNumber: string; cancellation?: true }[];
  };
  return rows.filter((row) => row.cancellation).map((row) => row.invoiceNumber);
}

/** The receipt's correctives as the old box holds them, in the order it wrote them. */
function correctivesOf(bill: string) {
  return old.db
    .select({
      id: sales.id,
      number: sql<string>`${invoiceSeries.code} || '/' || ${sales.invoiceNumber}`,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(
      sql`${sales.correctsSaleId} = (select id from sales receipt where receipt.working_order_id = ${bill})`,
    )
    .orderBy(sql`${sales}.rowid`);
}

/** What this box calls `correctives`: each one's type in Find a bill, and the numbers the dashboard's
 * report and the till's ticket call a cancellation. */
async function namesHere(nodeId: string, correctives: { id: string; number: string }[]) {
  const till: string[] = [];
  for (const { id, number } of correctives)
    if (await withTransaction(current.db, (tx) => cancelsWhatItCorrects(tx, id))) till.push(number);
  return {
    findABill: await findABillNames(),
    dashboard: await dashboardCancellations(nodeId),
    till,
  };
}

it("names a give-back of all but what an advance paid by the receipt's total, its lines having stayed on the box that filed it", async () => {
  const venue = await provisionOrderVenue(old.db);
  const bills = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  const { tabId } = await seatedWith(venue, TORTE);
  await bills.advance(tabId, "5.00");
  await bills.payRest(tabId, "13.00");
  await credit(venue, tabId, "11.82", "-13.00");
  await returnOwn(venue.cfg.nodeId, new Date());

  const correctives = await correctivesOf(tabId);
  const { number } = correctives[0]!;
  expect(await namesHere(venue.cfg.nodeId, correctives)).toEqual({
    findABill: { [number]: "cancellation" },
    dashboard: [number],
    till: [number],
  });
});

it("names a give-back of a whole meal an advance paid for, which came back at 0.00 without its lines, a cancellation", async () => {
  const venue = await provisionOrderVenue(old.db);
  const bills = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  const { tabId } = await seatedWith(venue, TORTE, "Small beer");
  const advance = await bills.advance(tabId, "18.00");
  await withTransaction(old.db, (tx) => cancelLine(tx, venue.cfg, tabId, 2));
  const closed = await pressClose(venue, venue.cookie, tabId);
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
  const receipt = await bills.restId(tabId);
  await bills.giveBack(receipt, "18.00");
  await returnOwn(venue.cfg.nodeId, new Date());

  const correctives = await correctivesOf(tabId);
  expect(correctives).toHaveLength(1);
  const { id, number } = correctives[0]!;
  expect(
    current.db
      .get(sql`select total, (select count(*) from sale_lines l where l.sale_id = s.id) as lines
      from sales s where s.id = ${id}`),
  ).toEqual({ total: 0, lines: 0 });
  const names = await namesHere(venue.cfg.nodeId, correctives);
  expect(names.findABill[number]).toBe("cancellation");
  expect(names.dashboard).toContain(number);
  expect(names.till).toEqual([number]);
  const paper = await withTransaction(current.db, (tx) =>
    readTransactionReceipt(venue.backend, tx, venue.cfg, id),
  );
  expect(printed(paper)).toContain(spanish.correctsInvoiceInFull);

  const listed = (type?: string) =>
    withTransaction(current.db, (tx) =>
      readFindTransactions(
        tx,
        parseTransactionsQuery(new URLSearchParams({ preset: "any", ...(type && { type }) })),
      ),
    );
  expect((await listed()).rows.find((row) => row.saleId === receipt)).toMatchObject({
    type: "sale",
    cancelled: true,
  });
  expect((await listed("cancelled")).rows.map((row) => row.saleId).sort()).toEqual(
    [advance, receipt].sort(),
  );
  expect((await listed("paid")).rows.map((row) => row.saleId)).not.toContain(receipt);
});

describe.each([
  { name: "one box, its clock back between the two", times: ["12:30", "12:10"], boxes: 1 },
  {
    name: "two boxes, the first one's clock back after another sale",
    earlierSale: "12:45",
    times: ["12:20", "12:30"],
    boxes: 2,
  },
  { name: "two boxes, the second one's clock behind", times: ["12:30", "12:10"], boxes: 2 },
])("a receipt's two correctives returned from $name", ({ earlierSale, times, boxes }) => {
  it.each([
    {
      name: "a part give-back and then the rest",
      first: (venue: OrderVenue, bill: string) => credit(venue, bill, "0.91", "-1.00"),
      rest: (venue: OrderVenue, bill: string) => credit(venue, bill, "1.82", "-2.00"),
    },
    {
      name: "two filed by differences",
      first: (venue: OrderVenue, bill: string) =>
        charge(venue, bill, "0.91", "1.00", { onDish: true }),
      rest: (venue: OrderVenue, bill: string) => credit(venue, bill, "3.64", "-4.00"),
    },
  ])(
    "are accepted, and only the second is named a cancellation: $name",
    async ({ first, rest }) => {
      const venue = await provisionOrderVenue(old.db);
      const firstBox = venue.cfg.nodeId;
      const bill = await placedIssuedBill(at(venue, "12:00"), "Small beer");
      if (earlierSale !== undefined) await billlessSale(at(venue, earlierSale));
      await first(at(venue, times[0]!), bill);
      if (boxes === 2) await takeOver(venue);
      await rest(at(venue, times[1]!), bill);
      if (boxes === 2) await returnOthers();
      else await returnOwn(firstBox);

      const correctives = await correctivesOf(bill);
      const [earlier, later] = correctives.map(({ number }) => number);
      expect(await namesHere(firstBox, correctives)).toEqual({
        findABill: { [earlier!]: "correction", [later!]: "cancellation" },
        dashboard: [later],
        till: [later],
      });
    },
  );
});
