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
import { revisionOf } from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let at: AdvanceVenue;
/** Burger's extras list, offering Salad at 1.00. */
let extraListId: string;
let saladId: string;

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
          items: [{ productId: saladId, maxQuantity: 1, preselected: false, price: "1.00" }],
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

/** A takeaway bill of a Burger and a Bottle of wine, `before` done to it, paid `amount` and
 * reopened in place; the mark before its reopening. */
async function paidAndReopened(amount: string, before: (billId: string) => Promise<unknown>) {
  const billId = await B.takeawayOf(["Burger", "1"], ["Bottle of wine", "1"]);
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

  it.each([0, 1])(
    "files the share of one of two free burgers from one order line, removing portion %i",
    async (removed) => {
      const billId = await B.takeawayOf(["Burger", "2"], ["Bottle of wine", "1"]);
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
    const billId = await B.takeawayOf(["Bottle of wine", "1"]);
    const [party] = venue().db.all<{ partyId: string }>(
      sql`select party_id as partyId from working_orders where id = ${billId}`,
    );
    B.ok(
      await send(venue().app, venue().cookie, "POST", `/api/parties/${party!.partyId}/groups`, {
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
        submissionId: randomUUID(),
        expectedPartyRevision: revisionOf(venue(), party!.partyId),
        groups: [
          {
            lines: [
              {
                menuItemId: at.offerFor("Burger"),
                quantity: "1",
                extras: [{ listId: extraListId, picks: [{ productId: saladId, quantity: 1 }] }],
              },
            ],
            release: "fire",
          },
        ],
      }),
      "add",
    );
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
    const { billId } = await burgerRemoved("22.00", async (billId) =>
      B.adjust(billId, (await B.dish(billId, "Burger")).id, comp),
    );
    const saleId = await B.restId(billId);
    const { lines } = await B.viewOf(saleId);
    expect(lines.map(({ gross, left }) => [gross, left])).toEqual([
      ["9.43", "0.00"],
      ["12.57", "12.57"],
    ]);
    const from = B.mark();
    await B.giveBack(saleId, "22.00");
    expect(B.filedSince(from)).toEqual([[["21.00", "-22.00"]]]);
  });
});

describe("unchanged", () => {
  it("files a free dish cancelled with its charge kept on an open bill as shared, and nothing when that paid bill is reopened and closed unchanged", async () => {
    const billId = await B.takeawayOf(["Burger", "1"], ["Bottle of wine", "1"]);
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
