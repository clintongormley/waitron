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
import { advanceBills } from "./testing/advance-bills.js";
import { seatedWith } from "./testing/bill-venue.js";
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

/** What Find a bill, the dashboard's report and the till's ticket on this box call the corrective. */
async function namesHere(nodeId: string, { id, number }: { id: string; number: string }) {
  return {
    findABill: (await findABillNames())[number],
    dashboard: (await dashboardCancellations(nodeId)).includes(number),
    till: await withTransaction(current.db, (tx) => cancelsWhatItCorrects(tx, id)),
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

  const [giveBack] = await correctivesOf(tabId);
  const names = await namesHere(venue.cfg.nodeId, giveBack!);
  expect(names).toEqual({ findABill: "cancellation", dashboard: true, till: true });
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

      const [earlier, later] = await correctivesOf(bill);
      expect
        .soft(await findABillNames())
        .toEqual({ [earlier!.number]: "correction", [later!.number]: "cancellation" });
      expect.soft(await dashboardCancellations(firstBox)).toEqual([later!.number]);
      for (const [corrective, cancels] of [
        [earlier!, false],
        [later!, true],
      ] as const)
        expect
          .soft(await withTransaction(current.db, (tx) => cancelsWhatItCorrects(tx, corrective.id)))
          .toBe(cancels);
    },
  );
});
