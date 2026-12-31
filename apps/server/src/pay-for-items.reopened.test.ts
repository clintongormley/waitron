import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, decimalToCents } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { holdTenPercent } from "./testing/bill-discounts.js";
import {
  cashPayment,
  inTx,
  seatedWith,
  send,
  statusOf,
  type Answer,
} from "./testing/bill-venue.js";
import {
  CANCEL_REASON,
  COMP_BILL_REASON,
  cancelItemHttp,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { credit, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
  },
});

type Party = { partyId: string; tabId: string };

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

async function lineOf(billId: string, name: string): Promise<string> {
  return (await fixture.dishesOf(venue, billId)).find(
    (line) => line.name === name && line.parentLineId === null,
  )!.id;
}

async function dishNames(billId: string): Promise<string[]> {
  return (await fixture.dishesOf(venue, billId))
    .filter((line) => line.parentLineId === null)
    .map((line) => line.name);
}

/** A party with the dishes served and its bill printed, unpaid, then reopened in place. */
async function printedAndReopened(...names: string[]): Promise<Party & { receiptId: string }> {
  const party = await fixture.printed(venue, await seatedWith(venue, ...names));
  const { id: receiptId } = await fixture.invoiceOf(venue, party.tabId);
  ok(await fixture.reopenInPlace(venue, party.tabId));
  return { ...party, receiptId };
}

/** Pay for items, in cash, of all of each line in `lineIds`. */
async function payForItems(party: Party, lineIds: string[], amount: string): Promise<Answer> {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${party.tabId}/item-payments`, {
    submissionId: randomUUID(),
    picks: lineIds.map((lineId) => ({ lineId })),
    method: "cash",
    partyId: party.partyId,
    expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, party.tabId))],
    tendered: amount,
    applied: amount,
    tip: "0.00",
  });
}

describe("Pay for items on a reopened bill", () => {
  it("files the first bill's substitution, then the new bill's receipt", async () => {
    const party = await printedAndReopened(TORTE, "Octopus");
    const before = fixture.lastSaleRowid(venue);

    const paid = await payForItems(party, [await lineOf(party.tabId, "Octopus")], "20.00");

    ok(paid);
    const itemsBill = paid.json.billId as string;
    expect(fixture.salesSince(venue, before)).toEqual([
      [null, party.receiptId, -2000],
      [itemsBill, null, 2000],
    ]);
    expect(fixture.reopeningsOf(venue, party.tabId)).toEqual(["split"]);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(await dishNames(party.tabId)).toEqual(["Torte"]);
    expect(await statusOf(venue, itemsBill)).toBe("settled");
    expect(await dishNames(itemsBill)).toEqual(["Octopus"]);
    expect(paid.json.sourceBalance).toMatchObject({
      workingOrderId: party.tabId,
      status: "placed",
      outstanding: "18.00",
    });
  });
});

describe("Pay for items on a printed bill a reopening took a dish wholly off", () => {
  /** Torte, Octopus and Croquettes printed; reopened, and the Croquettes taken wholly off and kept
   * on the bill at no charge. */
  async function reopenedWithoutCroquettes(): Promise<Party & { receiptId: string }> {
    const party = await printedAndReopened(TORTE, "Octopus", "Croquettes");
    const croquettes = (await fixture.dishesOf(venue, party.tabId)).find(
      (line) => line.name === "Croquettes",
    )!;
    seedUnserved(venue, party.tabId, croquettes.lineNo);
    ok(
      await cancelItemHttp(
        venue.db,
        venue.app,
        venue.supervisorTill,
        party.tabId,
        croquettes.lineNo,
        "1",
        { reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)) },
      ),
    );
    return party;
  }

  /** {@link reopenedWithoutCroquettes}, printed again. */
  async function printedWithoutCroquettes(): Promise<Party & { receiptId: string }> {
    const party = await reopenedWithoutCroquettes();
    ok(await fixture.printReopened(venue, party.tabId));
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    return party;
  }

  const received = (billId: string) =>
    venue.db.all<{ applied: number }>(
      sql`select applied from bill_payments where working_order_id = ${billId} and state = 'received'`,
    );

  // The dish taken off is worth 10.00, so a total that still held it would differ in every case.
  it.each([
    { discount: "no discount", percent: false, whole: "38.00", octopus: "20.00", rest: "18.00" },
    {
      discount: "10% off the bill",
      percent: true,
      whole: "34.20",
      octopus: "18.00",
      rest: "16.20",
    },
  ])(
    "with $discount, the whole bill is every dish left, paid once, and one dish paid leaves exactly the rest",
    async ({ percent, whole, octopus, rest }) => {
      const reopened = async () => {
        const party = await reopenedWithoutCroquettes();
        if (percent) {
          const reason = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
          await holdTenPercent(venue, reason, party.tabId);
        }
        return party;
      };
      const outstanding = async (billId: string) =>
        (await fixture.balanceOf(venue, billId)).json.outstanding;

      const atOnce = await reopened();
      expect(await outstanding(atOnce.tabId)).toBe(whole);
      ok(await cashPayment(venue, venue.cookie, atOnce.tabId, whole));
      expect(await statusOf(venue, atOnce.tabId)).toBe("settled");
      expect(received(atOnce.tabId)).toEqual([{ applied: decimalToCents(decimal(whole)) }]);
      const again = await cashPayment(venue, venue.cookie, atOnce.tabId, whole);
      expect(again.status, JSON.stringify(again.json)).toBe(409);
      expect(received(atOnce.tabId)).toHaveLength(1);

      const inTwo = await reopened();
      const paid = await payForItems(inTwo, [await lineOf(inTwo.tabId, "Octopus")], octopus);
      ok(paid);
      expect(await dishNames(paid.json.billId as string)).toEqual(["Octopus"]);
      expect(await outstanding(inTwo.tabId)).toBe(rest);
      ok(await cashPayment(venue, venue.cookie, inTwo.tabId, rest));
      expect(await statusOf(venue, inTwo.tabId)).toBe("settled");
      expect([...received(paid.json.billId as string), ...received(inTwo.tabId)]).toEqual([
        { applied: decimalToCents(decimal(octopus)) },
        { applied: decimalToCents(decimal(rest)) },
      ]);
    },
  );

  it("does not offer, move or leave behind the dish taken off", async () => {
    const party = await printedWithoutCroquettes();
    const croquettes = await lineOf(party.tabId, "Croquettes");

    const read = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/working-orders/${party.tabId}/lines`,
    );
    ok(read);
    const lines = read.json.lines as { id: string; unitPriceGross: string }[];
    expect(lines.find((line) => line.id === croquettes)).toMatchObject({
      unitPriceGross: "0.00",
      quantity: "1.000",
      cancelledQuantity: "1.000",
    });
    await fixture.expectRefused(
      venue,
      party.tabId,
      () => payForItems(party, [croquettes], "0.00"),
      { status: 400, code: "tab.line_not_found" },
    );

    const paid = await payForItems(party, [await lineOf(party.tabId, "Octopus")], "20.00");

    ok(paid);
    expect(await dishNames(paid.json.billId as string)).toEqual(["Octopus"]);
    expect(await dishNames(party.tabId)).toEqual(["Torte", "Croquettes"]);
    await fixture.payInCash(venue, party.tabId, "18.00");
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(
      venue.db.all(
        sql`select id from working_orders where party_id = ${party.partyId} and status = 'open'`,
      ),
    ).toEqual([]);
  });
});

describe("Pay for items on a bill whose receipt was corrected by a line naming no row", () => {
  const unusable = {
    status: 409,
    json: { code: "sale.correction_history_unusable", params: {} },
  };

  /** Torte and Octopus printed, the receipt corrected by -1.10 naming no row, the bill reopened in
   * place when `reopened`. */
  async function correctedNamingNoRow(reopened: boolean): Promise<Party> {
    const party = await fixture.printed(venue, await seatedWith(venue, TORTE, "Octopus"));
    await credit(venue, party.tabId, "1.00", "-1.10");
    if (reopened) ok(await fixture.reopenInPlace(venue, party.tabId));
    return party;
  }

  /** The rows a payment writes, `payments` holding what a reader collected. */
  const written = () =>
    venue.db.all(sql`select
      (select count(*) from sales) as sales,
      (select count(*) from bill_payments) as billPayments,
      (select count(*) from payments) as payments,
      (select count(*) from working_orders) as bills,
      (select count(*) from bill_reopenings where closed_at is null) as reopened`);

  it.each([
    ["printed", false],
    ["already reopened", true],
  ])("is refused before the reader is asked for money, the bill %s", async (_, reopened) => {
    const party = await correctedNamingNoRow(reopened);
    const picks = [{ lineId: await lineOf(party.tabId, "Octopus") }];
    const before = written();
    const collect = vi.spyOn(venue.card, "collect");
    onTestFinished(() => collect.mockRestore());

    const preview = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/item-payments/preview`,
      { picks, method: "card" },
    );
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/item-payments`,
      {
        submissionId: randomUUID(),
        picks,
        method: "card",
        entry: "reader",
        partyId: party.partyId,
        expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, party.tabId))],
        applied: "20.00",
        tip: "0.00",
      },
    );

    expect({
      preview: { status: preview.status, json: preview.json },
      paid: { status: paid.status, json: paid.json },
      collections: collect.mock.calls.length,
    }).toMatchObject({ preview: unusable, paid: unusable, collections: 0 });
    expect(written()).toEqual(before);
  });
});
