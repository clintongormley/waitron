import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createExtraList, writeProductModifiers } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { removedDishBills } from "./testing/removed-dish-bills.js";
import { closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { dishesOf, printBill, revisionOf, serve } from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let at: AdvanceVenue;
/** Burger's extras list, offering Salad and Bottle of wine at 1.00 each. */
let extraListId: string;
let saladId: string;
let wineId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionAdvanceVenue(db);
    const ids = new Map(
      db
        .all<{ id: string; name: string }>(sql`select id, name from products`)
        .map((row) => [row.name, row.id]),
    );
    saladId = ids.get("Salad")!;
    wineId = ids.get("Bottle of wine")!;
    await inTx(at.venue, async (tx) => {
      const extras = await createExtraList(
        tx,
        {
          name: "Sides",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 1,
          active: true,
          items: [
            { productId: saladId, maxQuantity: 1, preselected: false, price: "1.00" },
            { productId: wineId, maxQuantity: 1, preselected: false, price: "1.00" },
          ],
        },
        at.venue.cfg.locale,
      );
      extraListId = extras.id;
      await writeProductModifiers(tx, ids.get("Burger")!, [{ kind: "extras", id: extras.id }]);
      await offerProducts(tx, { zone: { zoneId: at.venue.zoneId }, orderStart: "table" });
    });
    db.run(sql`update device_profiles
      set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const venue = () => at.venue;
const B = removedDishBills(() => at);
const comp = { action: "comp" };
const halfOff = { action: "discount_amount", amount: "0.50" };

/** A takeaway bill of a Burger and a Bottle of wine, `before` done to it, paid `amount` and
 * reopened in place; the mark before its reopening. */
async function paidAndReopened(amount: string, before: (billId: string) => Promise<unknown>) {
  const billId = await B.seatedTakeaway("Burger", "Bottle of wine");
  await before(billId);
  await B.payRest(billId, amount);
  const from = B.mark();
  await B.reopen(billId);
  return { billId, from };
}

/** {@link paidAndReopened}, then the burger taken off and the bill closed. */
async function burgerRemoved(amount: string, before: (billId: string) => Promise<unknown>) {
  const { billId, from } = await paidAndReopened(amount, before);
  await B.cancel(billId, (await B.dish(billId, "Burger")).lineNo);
  await B.close(billId);
  return { billId, from };
}

/** The bill's party. */
function partyOf(billId: string) {
  return venue().db.all<{ partyId: string }>(
    sql`select party_id as partyId from working_orders where id = ${billId}`,
  )[0]!;
}

/** A Burger with the extra `productId` (Salad by default) added to the bill and sent to the
 * kitchen. */
async function addBurgerWith(billId: string, productId = saladId) {
  const { partyId } = partyOf(billId);
  B.ok(
    await send(venue().app, venue().cookie, "POST", `/api/parties/${partyId}/groups`, {
      expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue(), partyId),
      groups: [
        {
          lines: [
            {
              menuItemId: at.offerFor("Burger"),
              quantity: "1",
              extras: [{ listId: extraListId, picks: [{ productId, quantity: 1 }] }],
            },
          ],
          release: "fire",
        },
      ],
    }),
    "add",
  );
}

describe("a dish taken off a paid bill reopened in place", () => {
  it("files a free dish's share of the money back at the other rate it was paid at", async () => {
    const { from } = await burgerRemoved("22.00", async (billId) =>
      B.adjust(billId, (await B.dish(billId, "Burger")).id, comp),
    );
    expect(B.filedSince(from)).toEqual([
      [
        ["10.00", "-9.43"],
        ["21.00", "9.43"],
      ],
    ]);
  });

  it("files a dish with money off at its own rate", async () => {
    const { from } = await burgerRemoved("38.00", async (billId) =>
      B.adjust(billId, (await B.dish(billId, "Burger")).id, {
        action: "discount_amount",
        amount: "0.50",
      }),
    );
    expect(B.filedSince(from)).toEqual([[["10.00", "-16.00"]]]);
  });

  it("files a dish with a share of money off the bill at its own rate", async () => {
    const { from } = await burgerRemoved("34.65", (billId) =>
      B.adjust(billId, null, { action: "discount_percent", percentBp: 1000 }),
    );
    expect(B.filedSince(from)).toEqual([[["10.00", "-14.85"]]]);
  });

  it("files a dish never given money off at its own rate", async () => {
    const { from } = await burgerRemoved("38.50", async () => undefined);
    expect(B.filedSince(from)).toEqual([[["10.00", "-16.50"]]]);
  });

  it("files a dish given money off in one reopening and taken off in the next at its own rate", async () => {
    const { billId } = await paidAndReopened("38.50", async () => undefined);
    await B.adjust(billId, (await B.dish(billId, "Burger")).id, halfOff);
    await B.close(billId);
    await B.reopen(billId);
    const from = B.mark();
    await B.cancel(billId, (await B.dish(billId, "Burger")).lineNo);
    await B.close(billId);
    expect(B.filedSince(from)).toEqual([[["10.00", "-16.00"]]]);
  });

  it("files a dish with money off taken off beside a free dish that keeps its share of the money", async () => {
    const billId = await B.seatedTakeaway("Burger", "Bottle of wine", "Salad");
    await B.adjust(billId, (await B.dish(billId, "Burger")).id, halfOff);
    await B.adjust(billId, (await B.dish(billId, "Salad")).id, comp);
    await B.payRest(billId, "38.00");
    await B.reopen(billId);
    const from = B.mark();
    await B.cancel(billId, (await B.dish(billId, "Burger")).lineNo);
    await B.close(billId);
    expect(B.filedSince(from)).toEqual([
      [
        ["10.00", "-13.78"],
        ["21.00", "-2.22"],
      ],
    ]);
  });

  it.each([0, 1])(
    "files the share of one of two free burgers from one order line, removing portion %i",
    async (removed) => {
      const billId = await B.seatedTakeaway(["Burger", "2"], "Bottle of wine");
      for (const index of [0, 1])
        await B.adjust(billId, (await B.dish(billId, "Burger", index)).id, comp);
      await B.payRest(billId, "22.00");
      const from = B.mark();
      await B.reopen(billId);
      await B.cancel(billId, (await B.dish(billId, "Burger", removed)).lineNo);
      await B.close(billId);
      expect(B.filedSince(from)).toEqual([
        [
          ["10.00", "-3.77"],
          ["21.00", "3.77"],
        ],
      ]);
    },
  );

  it("takes a free dish's paid extra off with it", async () => {
    const billId = await B.seatedTakeaway("Bottle of wine");
    await addBurgerWith(billId);
    await B.adjust(billId, (await B.dish(billId, "Burger")).id, comp);
    await B.payRest(billId, "22.00");
    const from = B.mark();
    await B.reopen(billId);
    await B.cancel(billId, (await B.dish(billId, "Burger")).lineNo);
    await B.close(billId);
    expect(B.filedSince(from)).toEqual([
      [
        ["10.00", "-9.75"],
        ["21.00", "9.75"],
      ],
    ]);
  });

  it("gives the rest back as goodwill at the rate left once a free dish is taken off", async () => {
    const original = B.mark();
    const { billId } = await burgerRemoved("22.00", async (billId) =>
      B.adjust(billId, (await B.dish(billId, "Burger")).id, comp),
    );
    expect(B.filedSince(original)[0]).toEqual([
      ["10.00", "9.43"],
      ["21.00", "12.57"],
    ]);
    const saleId = await B.restId(billId);
    const { lines } = await B.viewOf(saleId);
    expect(lines.map(({ gross, left }) => [gross, left])).toEqual([
      ["9.43", "0.00"],
      ["22.00", "22.00"],
    ]);
    const from = B.mark();
    await B.giveBack(saleId, "22.00");
    expect(B.filedSince(from)).toEqual([[["21.00", "-22.00"]]]);
  });
});

describe("unchanged", () => {
  it("files a free dish cancelled with its charge kept on an open bill as shared, and nothing when that paid bill is reopened and closed unchanged", async () => {
    const billId = await B.seatedTakeaway("Burger", "Bottle of wine");
    const burger = await B.dish(billId, "Burger");
    await B.adjust(billId, burger.id, comp);
    await B.cancel(billId, burger.lineNo, { outcome: "keep_charge", preparationStarted: true });
    const paid = B.mark();
    await B.payRest(billId, "22.00");
    expect(B.filedSince(paid)).toEqual([
      [
        ["10.00", "9.43"],
        ["21.00", "12.57"],
      ],
    ]);
    const from = B.mark();
    await B.reopen(billId);
    await B.close(billId, "unchanged");
    expect(B.filedSince(from)).toEqual([]);
  });

  it("files nothing for a free dish still on a bill reopened and closed unchanged", async () => {
    const { billId, from } = await paidAndReopened("22.00", async (billId) =>
      B.adjust(billId, (await B.dish(billId, "Burger")).id, comp),
    );
    await B.close(billId, "unchanged");
    expect(B.filedSince(from)).toEqual([]);
  });
});

describe("Close without paying after a dish was taken off a printed bill", () => {
  // The free burger's share went to the other dishes at their own rates on the receipt, so only line
  // by line does the bill differ from its receipt.
  it("still refuses when a dish and its extra charge what their receipt rows sold for only together", async () => {
    const billId = await B.seatedTakeaway("Burger", "Salad");
    await addBurgerWith(billId, wineId);
    const free = await B.dish(billId, "Burger", 0);
    const paid = await B.dish(billId, "Burger", 1);
    const salad = await B.dish(billId, "Salad");
    const extra = (await dishesOf(venue(), billId)).find(
      ({ parentLineId }) => parentLineId === paid.id,
    )!;
    await B.adjust(billId, free.id, comp);
    const party = partyOf(billId);
    B.ok(await serve(venue(), party, billId, "Salad"), "serve");
    B.ok(await printBill(venue(), party, billId, true), "print");
    const [receipt] = venue().db.all<{ id: string }>(
      sql`select id from sales order by rowid desc limit 1`,
    );
    await B.reopen(billId);
    await B.cancel(billId, free.lineNo);
    for (const [lineId, amount] of [
      [extra.id, "0.20"],
      [paid.id, "6.22"],
      [salad.id, "4.03"],
    ] as const)
      await B.adjust(billId, lineId, { action: "discount_amount", amount });
    await B.close(billId);
    expect(
      venue().db.all(
        sql`select name, vat_rate as rate, line_gross as gross from sale_lines
          where sale_id = ${receipt!.id}
            and (parent_line_id is not null
              or id in (select parent_line_id from sale_lines where sale_id = ${receipt!.id}))
          order by line_no`,
      ),
    ).toEqual([
      { name: "Burger", rate: 1000, gross: 1045 },
      { name: "Bottle of wine", rate: 2100, gross: 63 },
    ]);
    const charged = new Map(
      (await dishesOf(venue(), billId)).map(({ id, lineTotal }) => [id, lineTotal]),
    );
    expect([charged.get(paid.id), charged.get(extra.id)]).toEqual([1057, 51]);
    const read = B.ok(
      await send(venue().app, venue().cookie, "GET", closeWithoutPayingPath(billId)),
      "read",
    );
    expect(read.json.refusal).toEqual({ code: "bill.receipt_not_reducible" });
  });
});
