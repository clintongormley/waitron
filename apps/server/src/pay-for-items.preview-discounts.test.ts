import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payForItems, previewPayForItems, type ItemPick } from "./pay-for-items.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { inTx, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import {
  addSpecDishesToFullMenu,
  setupSetMenuSpecVenue,
  specDeps,
  specLineId,
  specPayRequest,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import "./errors.js";

// Pay for items' preview and payment of a bill holding a whole-bill discount (spec 6.4, 7.3).
let spec: SpecVenue;
let venue: PartyVenue;
let ordinary: Record<SpecDish, string>;
let complaint: string;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    complaint = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
  },
});

type Bill = { partyId: string; tabId: string };

/** A bill at a fresh table with `lines` sent in one round, each a menu item and its quantity. */
async function billWith(lines: [string, string][]): Promise<Bill> {
  const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [
        {
          lines: lines.map(([menuItemId, quantity]) => ({ menuItemId, quantity })),
          release: "fire",
        },
      ],
    }),
  );
  return bill;
}

/** Holds `row` off the whole of the bill: 10% unless it says otherwise. */
function holdOffBill(bill: Bill, row: { action?: "discount_amount"; amount?: number } = {}) {
  return inTx(venue, (tx) =>
    holdDiscount(
      tx,
      { reasonId: { complaint }, staffId: venue.operator.personId },
      { workingOrderId: bill.tabId, ...(row.action ? { ...row, percentBp: null } : {}) },
    ),
  );
}

async function preview(bill: Bill, picks: ItemPick[]): Promise<string> {
  const { total } = await previewPayForItems(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    { picks, method: "cash", tendered: "100.00" },
    null,
  );
  return total;
}

/** Pays `applied` for the items in cash and answers the bill they were paid on. */
async function pay(bill: Bill, picks: ItemPick[], applied: string): Promise<string> {
  const paid = await payForItems(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    await specPayRequest(spec, bill, picks, { method: "cash", applied, tendered: applied }),
    venue.operator,
    null,
  );
  expect(paid.payment.outcome).toBe("received");
  return paid.billId;
}

function totalOf(billId: string) {
  return inTx(venue, (tx) => storedOrderTotal(tx, billId));
}

const tenEuros = { action: "discount_amount", amount: 1000 } as const;

describe("Pay for items' preview takes the chosen dishes' share of the bill's discounts", () => {
  it("previews and charges 12.00 for 15.00 of a 50.00 bill holding 10.00 off, leaving 28.00", async () => {
    const bill = await billWith([
      [venue.item("Red wine bottle"), "1"],
      [venue.item("Tarta"), "1"],
      [venue.item("Flan"), "1"],
    ]);
    await holdOffBill(bill, tenEuros);
    expect(await totalOf(bill.tabId)).toBe("40.00");
    const picks = [{ lineId: await specLineId(spec, bill.tabId, "Tarta") }];

    expect(await preview(bill, picks)).toBe("12.00");
    const newBill = await pay(bill, picks, "12.00");

    expect(await totalOf(newBill)).toBe("12.00");
    expect(await totalOf(bill.tabId)).toBe("28.00");
  });

  it("previews and charges 90% of the chosen dishes' price from a bill holding 10% off", async () => {
    const bill = await billWith([
      [venue.item("Red wine bottle"), "1"],
      [venue.item("Tarta"), "1"],
    ]);
    await holdOffBill(bill);
    const picks = [{ lineId: await specLineId(spec, bill.tabId, "Tarta") }];

    expect(await preview(bill, picks)).toBe("13.50");
    const newBill = await pay(bill, picks, "13.50");

    expect(await totalOf(newBill)).toBe("13.50");
    expect(await totalOf(bill.tabId)).toBe("27.00");
  });

  it("previews and charges 11.50 for the Hake alone from a Daily, leaving 11.50 (spec 7.3)", async () => {
    const bill = await billWith([
      [ordinary.Soup, "1"],
      [ordinary.Hake, "1"],
      [venue.item("Flan"), "1"],
      [venue.item("Caña"), "1"],
    ]);
    await holdOffBill(bill, { ...tenEuros, amount: 500 });
    expect(await totalOf(bill.tabId)).toBe("17.00");
    const picks = [{ lineId: await specLineId(spec, bill.tabId, "Hake") }];

    expect(await preview(bill, picks)).toBe("11.50");
    const newBill = await pay(bill, picks, "11.50");

    expect(await totalOf(newBill)).toBe("11.50");
    expect(await totalOf(bill.tabId)).toBe("11.50");
  });

  it.each([
    ["10.00 off", tenEuros],
    ["3.33 off", { ...tenEuros, amount: 333 }],
    ["10% off", {}],
  ] as const)(
    "the preview's figure is the payment's, holding %s, for two dishes of five",
    async (_, row) => {
      const bill = await billWith([
        [venue.item("Paella"), "1"],
        [venue.item("Caña"), "1"],
        [venue.item("Tarta"), "1"],
        [venue.item("Flan"), "1"],
        [venue.item("Water"), "1"],
      ]);
      await holdOffBill(bill, row);
      const picks = [
        { lineId: await specLineId(spec, bill.tabId, "Caña") },
        { lineId: await specLineId(spec, bill.tabId, "Tarta") },
      ];

      const shown = await preview(bill, picks);
      const newBill = await pay(bill, picks, shown);

      expect(await totalOf(newBill)).toBe(shown);
    },
  );

  it("previews and charges one Caña of two with its share of 2.60 off", async () => {
    const bill = await billWith([
      [venue.item("Paella"), "1"],
      [venue.item("Caña"), "2"],
    ]);
    await holdOffBill(bill, { ...tenEuros, amount: 260 });
    const picks = [{ lineId: await specLineId(spec, bill.tabId, "Caña"), quantity: "1" }];

    expect(await preview(bill, picks)).toBe("2.70");
    const newBill = await pay(bill, picks, "2.70");

    expect(await totalOf(newBill)).toBe("2.70");
    expect(await totalOf(bill.tabId)).toBe("20.70");
  });
});
