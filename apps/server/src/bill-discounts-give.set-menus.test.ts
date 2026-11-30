import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { createAdjustmentReason } from "@waitron/adjustments";
import { sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { applyAdjustment, type AdjustmentAsk } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { payForItems, type ItemPick } from "./pay-for-items.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { discountsHeldOn } from "./testing/bill-discounts.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { cancelLine } from "./testing/cancel-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { BEER, inTx, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import {
  addSpecDishesToFullMenu,
  setupSetMenuSpecVenue,
  specDeps,
  specGrouping,
  specLineId,
  specPayRequest,
  specRows,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

// The comp window's whole-bill discount held on the bill (plan A1621 PR 7a, item 1): set menus are
// worked out again under it, a cancel never shrinks an amount, and dishes paid alone take their
// share.
let spec: SpecVenue;
let venue: PartyVenue;
let ordinary: Record<SpecDish, string>;
let house: string;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    house = (await inTx(venue, (tx) => createAdjustmentReason(tx, REASONS.house))).id;
  },
});

type Bill = { partyId: string; tabId: string };

/** Sends one of each menu item onto the bill as one round. */
function send(bill: Bill, items: readonly string[]) {
  return inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [
        { lines: items.map((menuItemId) => ({ menuItemId, quantity: "1" })), release: "fire" },
      ],
    }),
  );
}

async function billWith(items: readonly string[]): Promise<Bill> {
  const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await send(bill, items);
  return bill;
}

/** Gives `ask` off the whole bill through the comp window's write. */
function giveOffBill(billId: string, ask: Pick<AdjustmentAsk, "action" | "percentBp" | "amount">) {
  return inTx(venue, async (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        orderId: billId,
        expectedEdit: await readBillEditState(tx, billId),
        submissionId: randomUUID(),
        expectedRevision: await readOrderRevision(tx, billId),
        lineId: null,
        reasonId: house,
        note: null,
        operatorId: venue.operator.personId,
        ...ask,
      },
      venue.cfg.locale,
    ),
  );
}

const shown = (billId: string) => inTx(venue, (tx) => storedOrderTotal(tx, billId));

async function lineNoOf(billId: string, lineId: string): Promise<number> {
  return (await specRows(spec, billId)).find(({ id }) => id === lineId)!.lineNo;
}

it("keeps lane B's 25 November bill at 17.00 when the Soup is cancelled (anti-goal 1)", async () => {
  // Soup 6.00 and Hake 16.00 make a Daily at 14.00; a Flan and a beer stand for the 8.00 Wine.
  const bill = await billWith([ordinary.Soup, ordinary.Hake, venue.item("Flan"), venue.item(BEER)]);
  await giveOffBill(bill.tabId, { action: "discount_amount", amount: decimal("5.00") });
  expect(await shown(bill.tabId)).toBe("17.00");

  const soup = await specLineId(spec, bill.tabId, "Soup");
  await inTx(venue, async (tx) =>
    cancelLine(
      tx,
      venue.cfg,
      bill.tabId,
      await lineNoOf(bill.tabId, soup),
      undefined,
      venue.operator.personId,
    ),
  );

  expect((await specGrouping(spec, bill.tabId)).rows).toContainEqual({
    what: "Hake",
    price: 0,
    in: "Daily menu 1",
  });
  expect(await shown(bill.tabId)).toBe("17.00");
});

it("works set menus out again under a whole-bill discount: a Soup added later joins the Hake's Daily", async () => {
  const bill = await billWith([ordinary.Hake, ordinary["Sea bass"]]);
  await giveOffBill(bill.tabId, { action: "discount_percent", percentBp: 1000 });

  await send(bill, [ordinary.Soup]);

  expect((await specGrouping(spec, bill.tabId)).rows).toContainEqual({
    what: "Soup",
    price: 0,
    in: "Daily menu 1",
  });
  // Daily 14.00 and Sea bass 19.00, less 10%.
  expect(await shown(bill.tabId)).toBe("29.70");
});

it("charges the owner's two items paid alone their share of 10.00 off a 50.00 bill", async () => {
  const bill = await billWith([
    venue.item("Red wine bottle"),
    venue.item("Burger"),
    venue.item(BEER),
    venue.item("Flan"),
  ]);
  await giveOffBill(bill.tabId, { action: "discount_amount", amount: decimal("10.00") });
  expect(await shown(bill.tabId)).toBe("40.00");
  const picks: ItemPick[] = [
    { lineId: await specLineId(spec, bill.tabId, "Burger") },
    { lineId: await specLineId(spec, bill.tabId, BEER) },
  ];

  const paid = await payForItems(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    await specPayRequest(spec, bill, picks, {
      method: "cash",
      applied: "12.00",
      tendered: "12.00",
    }),
    venue.operator,
    null,
  );

  expect(paid.payment.outcome).toBe("received");
  expect(
    await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, paid.billId)),
    ),
  ).toEqual([{ total: 1200 }]);
  expect(await discountsHeldOn(venue, paid.billId)).toEqual([]);
  expect(await shown(bill.tabId)).toBe("28.00");
});
