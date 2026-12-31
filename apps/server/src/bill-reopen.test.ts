import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { billReopenings } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { discountRowsHeldOn } from "./testing/bill-discounts.js";
import {
  fiscalRecordCount,
  inTx,
  seatedWith,
  send,
  statusOf,
  type Answer,
} from "./testing/bill-venue.js";
import {
  CANCEL_REASON,
  cancelItemHttp,
  COMP_BILL_REASON,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { changeThenPress } from "./testing/exactly-paid-fixture.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  balanceOf,
  billRevisionOf,
  dishesOf,
  finishTable,
  payInCash,
  printed,
  reopenInPlace,
  revisionOf,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
    // Print the bill prints on the till's receipt printer, which the venue's till profile allows.
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

type Party = { partyId: string; tabId: string };

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

function filed() {
  const [row] = venue.db.all<{ sales: number }>(sql`select count(*) as sales from sales`);
  return { sales: row!.sales, records: fiscalRecordCount(venue) };
}

function openReopenings(billId: string) {
  return venue.db.all(
    sql`select id from bill_reopenings where working_order_id = ${billId} and closed_at is null`,
  );
}

async function dish(billId: string, name: string) {
  return (await dishesOf(venue, billId)).find((row) => row.name === name)!;
}

function adjust(billId: string, body: Record<string, unknown>): Promise<Answer> {
  return inTx(venue, (tx) => readBillEditState(tx, billId)).then(async (expectedEdit) =>
    send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
      submissionId: randomUUID(),
      expectedRevision: await billRevisionOf(venue, billId),
      expectedEdit,
      note: null,
      ...body,
    }),
  );
}

async function tenPercentOff(billId: string): Promise<Answer> {
  return adjust(billId, {
    lineId: null,
    reasonId: await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON)),
    action: "discount_percent",
    percentBp: 1000,
  });
}

async function cancelAll(billId: string, name: string): Promise<Answer> {
  return cancelItemHttp(
    venue.db,
    venue.app,
    venue.supervisorTill,
    billId,
    (await dish(billId, name)).lineNo,
    "1",
    { reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)) },
  );
}

async function reopenedPaidInClosedParty(...names: string[]): Promise<Party> {
  const party = await printed(venue, await seatedWith(venue, ...names));
  await payInCash(venue, party.tabId, await inTx(venue, (tx) => storedOrderTotal(tx, party.tabId)));
  await finishTable(venue, party);
  ok(await reopenInPlace(venue, party.tabId));
  return party;
}

describe("a reopened bill", () => {
  it("is priced at its live lines, not its receipt, by its balance read", async () => {
    const party = await printed(venue, await seatedWith(venue, TORTE, "Croquettes"));
    ok(await reopenInPlace(venue, party.tabId));
    seedUnserved(venue, party.tabId, 2);
    ok(await cancelAll(party.tabId, "Croquettes"));

    const balance = await balanceOf(venue, party.tabId);

    expect(balance.json).toMatchObject({ total: "18.00", outstanding: "18.00" });
  });

  it("is priced at its live lines less a discount given while reopened, by its balance read", async () => {
    const party = await printed(venue, await seatedWith(venue, TORTE, "Croquettes"));
    ok(await reopenInPlace(venue, party.tabId));
    ok(await tenPercentOff(party.tabId));

    const balance = await balanceOf(venue, party.tabId);

    expect(balance.json).toMatchObject({ total: "25.20", outstanding: "25.20" });
  });

  it("files one substitution at the button once a discount leaves it exactly paid", async () => {
    const party = await printed(venue, await seatedWith(venue, TORTE, "Croquettes"));
    await payInCash(venue, party.tabId, "25.20");
    ok(await reopenInPlace(venue, party.tabId));
    const before = filed();

    ok(await changeThenPress(venue, party.tabId, () => tenPercentOff(party.tabId)));

    expect((await balanceOf(venue, party.tabId)).json).toMatchObject({
      total: "25.20",
      outstanding: "0.00",
    });
    expect(filed()).toEqual({ sales: before.sales + 1, records: before.records + 1 });
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(openReopenings(party.tabId)).toHaveLength(0);
  });

  it("paid in full in a closed party, takes a discount, its removal, a cancelled dish and a moved dish", async () => {
    const party = await reopenedPaidInClosedParty(TORTE, "Croquettes", "Steak");

    ok(await tenPercentOff(party.tabId));
    seedUnserved(venue, party.tabId, 2);
    ok(await cancelAll(party.tabId, "Croquettes"));
    const [given] = await inTx(venue, (tx) => discountRowsHeldOn(tx, party.tabId));
    ok(
      await send(
        venue.app,
        venue.cookie,
        "DELETE",
        `/api/working-orders/${party.tabId}/discounts/${given!.id}`,
        {
          submissionId: randomUUID(),
          expectedRevision: await billRevisionOf(venue, party.tabId),
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
        },
      ),
    );
    expect(await inTx(venue, (tx) => discountRowsHeldOn(tx, party.tabId))).toEqual([]);

    const steak = await dish(party.tabId, "Steak");
    const path = `/api/bills/${party.tabId}/move-dishes`;
    ok(
      await send(venue.app, venue.cookie, "POST", path, {
        ...((await observedBillActionBody(venue.db, path, { toBillId: null })) as object),
        toBillId: null,
        partyId: party.partyId,
        expectedPartyRevision: revisionOf(venue, party.partyId),
        lineIds: [steak.id],
      }),
    );
    expect((await dishesOf(venue, party.tabId)).map((row) => row.id)).not.toContain(steak.id);
    expect(await statusOf(venue, party.tabId)).toBe("open");
    expect(
      await inTx(venue, (tx) =>
        tx.select().from(billReopenings).where(eq(billReopenings.workingOrderId, party.tabId)),
      ),
    ).toEqual([expect.objectContaining({ closedAt: null })]);
  });
});
