import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { billDiscounts } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertPartyBill } from "./parties.js";
import {
  crystalliseBillDiscounts,
  refuseDiscountsNotHolding,
} from "./bill-discounts-crystallise.js";
import { readBillDiscounts } from "./bill-discounts-read.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { moveOrderLines } from "./working-order-transfer.js";
import type { OriginalDiscounts } from "./bill-discounts-moves.js";
import { mergeBills, moveDishes } from "./testing/bill-action-fixture.js";
import { discountRowsHeldOn, holdDiscount, type DiscountGiver } from "./testing/bill-discounts.js";
import {
  cancelItemForTest,
  COMP_BILL_REASON,
  ensureOperator,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { commandFor, inTx, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import {
  addSpecDishesToFullMenu,
  setupSetMenuSpecVenue,
  specDishOf,
  specLineId,
  specRows,
  type SpecDish,
  type SpecSetMenu,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";

let spec: SpecVenue;
let venue: PartyVenue;
/** The ordinary menu's offer of each dish. */
let ordinary: Record<SpecDish, string>;
let giver: DiscountGiver;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    await inTx(venue, (tx) => ensureOperator(tx, venue.operator.personId));
    const complaint = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
    giver = { reasonId: { complaint }, staffId: venue.operator.personId };
  },
});

type Bill = { partyId: string; tabId: string };

/** Sends the dishes, and `items` from the venue's other products, onto the bill as one round. */
function send(bill: Bill, dishes: readonly SpecDish[], items: readonly string[] = []) {
  return inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [
        {
          lines: [
            ...dishes.map((dish) => ({ menuItemId: ordinary[dish], quantity: "1" })),
            ...items.map((item) => ({ menuItemId: venue.item(item), quantity: "1" })),
          ],
          release: "fire",
        },
      ],
    }),
  );
}

/** A seated bill holding the dishes and `items`, and another bill of its party holding `there`. */
async function twoBills(dishes: SpecDish[], items: string[], there: string[]) {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await send(bill, dishes, items);
  const other: Bill = {
    partyId: bill.partyId,
    tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, bill.partyId)),
  };
  const isDish = (one: string): one is SpecDish => one in ordinary;
  if (there.length > 0) {
    await send(
      other,
      there.filter(isDish),
      there.filter((one) => !isDish(one)),
    );
  }
  return { bill, other };
}

const id = (bill: Bill, what: string) => specLineId(spec, bill.tabId, what);

/** Holds 10% off the bill's row of `menu`. */
async function tenPercentOff(bill: Bill, menu: SpecSetMenu): Promise<string> {
  const row = await id(bill, menu.name);
  return inTx(venue, (tx) =>
    holdDiscount(tx, giver, {
      workingOrderId: bill.tabId,
      setMenuId: menu.menuId,
      setMenuName: menu.name,
      setMenuLineId: row,
    }),
  );
}

const tenEuros = { action: "discount_amount", percentBp: null, amount: 1000 } as const;

/** Moves `lineIds` off `from` to `to`, or to a new bill of the party, with the waiter's answer
 * `originalDiscounts` when given; answers the bill they went to. */
async function move(
  from: Bill,
  to: Bill | null,
  lineIds: string[],
  originalDiscounts?: OriginalDiscounts,
): Promise<Bill> {
  const command = { ...(await commandFor(venue, from.partyId)), originalDiscounts };
  const { billId } = await inTx(venue, (tx) =>
    moveDishes(tx, venue.cfg, from.tabId, to?.tabId ?? null, lineIds, command),
  );
  return { partyId: from.partyId, tabId: billId };
}

/** What the bill shows: its total, what its held discounts take off, and each one it holds: the
 * dish or row it is on (a set menu's by its row's name, or null once its row is gone), what it
 * takes and whether it still holds. */
async function shown(bill: Bill) {
  return inTx(venue, async (tx) => {
    const billId = bill.tabId;
    const total = await storedOrderTotal(tx, billId);
    const worked = (await readBillDiscounts(tx, [billId])).get(billId)!;
    const names = new Map(
      (await specRows(spec, billId)).map((row) => [row.id, specDishOf(spec, row) ?? row.name]),
    );
    const rows = await discountRowsHeldOn(tx, billId).orderBy(billDiscounts.amount);
    return {
      total: String(total),
      takes: worked.takes,
      held: rows.map((row) => {
        const one = worked.discounts.find((discount) => discount.id === row.id)!;
        return {
          on:
            row.lineId !== null
              ? names.get(row.lineId)!
              : row.setMenuId !== null
                ? row.setMenuLineId === null
                  ? null
                  : names.get(row.setMenuLineId)!
                : "bill",
          action: row.action,
          percentBp: row.percentBp,
          amount: row.amount,
          origin: row.origin,
          takes: one.takes,
          holds: one.holds,
        };
      }),
    };
  });
}

const tenPercentOn = (on: string | null, takes: number, holds = "yes") => ({
  on,
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  origin: "given",
  takes,
  holds,
});

const amountOn = (on: string, amount: number, origin = "given") => ({
  on,
  ...tenEuros,
  amount,
  origin,
  takes: amount,
  holds: "yes",
});

it("keeps a Daily's 10% on its row when the Daily moves whole to a bill holding a Water", async () => {
  const { bill, other } = await twoBills(["Soup", "Sirloin"], ["Water"], ["Water"]);
  await tenPercentOff(bill, spec.daily);
  const daily = await id(bill, "Daily menu");

  await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sirloin")]);

  expect(await shown(bill)).toEqual({ total: "2.00", takes: 0, held: [] });
  expect(await shown(other)).toEqual({
    total: "19.10",
    takes: 190,
    held: [tenPercentOn("Daily menu", 190)],
  });
  expect(await id(other, "Daily menu")).toBe(daily);
});

it("keeps a Special's 10% with no row when its dishes form no Special where they go", async () => {
  // With the Sirloin's Daily there, the Soup joins that Daily (19.00) and the Sea bass is 19.00.
  const { bill, other } = await twoBills(["Soup", "Sea bass"], ["Water"], ["Sirloin"]);
  const held = await tenPercentOff(bill, spec.special);

  await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sea bass")]);

  expect(await shown(bill)).toEqual({ total: "2.00", takes: 0, held: [] });
  expect(await shown(other)).toEqual({
    total: "38.00",
    takes: 0,
    held: [tenPercentOn(null, 0, "set_menu_gone")],
  });
  const refused = await inTx(venue, (tx) => refuseDiscountsNotHolding(tx, other.tabId)).then(
    () => null,
    (error: unknown) => error,
  );
  expect(refused).toMatchObject({
    code: "adjustment.no_longer_applies",
    params: {
      discounts: [
        expect.objectContaining({
          discountId: held,
          why: "set_menu_gone",
          on: { kind: "set_menu", targetName: "Special menu" },
        }),
      ],
    },
  });
});

it("keeps a Daily's 10% on its bill when only one of its dishes moves", async () => {
  const { bill, other } = await twoBills(["Soup", "Sirloin"], ["Water"], []);
  await tenPercentOff(bill, spec.daily);

  await move(bill, other, [await id(bill, "Sirloin")]);

  expect(await shown(bill)).toEqual({
    total: "8.00",
    takes: 0,
    held: [tenPercentOn(null, 0, "set_menu_gone")],
  });
  expect(await shown(other)).toEqual({ total: "19.00", takes: 0, held: [] });
});

/** What the bill's invoice would total once its held discounts are crystallised. */
async function crystallised(bill: Bill): Promise<string> {
  await inTx(venue, (tx) => crystalliseBillDiscounts(tx, venue.cfg, bill.tabId, { asked: true }));
  return String(await inTx(venue, (tx) => storedOrderTotal(tx, bill.tabId)));
}

/** Cancels the bill's line `lineId`. */
async function cancel(bill: Bill, lineId: string): Promise<void> {
  const line = (await specRows(spec, bill.tabId)).find((row) => row.id === lineId)!;
  await inTx(venue, (tx) =>
    cancelItemForTest(tx, venue.cfg, bill.tabId, line.lineNo, undefined, venue.operator.personId),
  );
}

describe("a bill of a Daily of Soup and Hake (14.00) and a Sea bass (19.00), whose Soup and Sea bass move", () => {
  it("shares 10.00 off by what each bill charges when the moved dishes form a Special on a new bill", async () => {
    const { bill } = await twoBills(["Soup", "Hake", "Sea bass"], [], []);
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId, ...tenEuros }));

    const newBill = await move(bill, null, [await id(bill, "Soup"), await id(bill, "Sea bass")]);

    expect(await shown(bill)).toEqual({ total: "9.88", takes: 412, held: [amountOn("bill", 412)] });
    expect(await shown(newBill)).toEqual({
      total: "14.12",
      takes: 588,
      held: [amountOn("bill", 588)],
    });
  });

  it("puts the share of 10.00 off on the Special the moved dishes form alone on a bill holding a Water", async () => {
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Water"]);
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId, ...tenEuros }));

    await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sea bass")]);

    expect(await shown(bill)).toEqual({ total: "9.88", takes: 412, held: [amountOn("bill", 412)] });
    expect(await shown(other)).toEqual({
      total: "16.12",
      takes: 588,
      held: [amountOn("Special menu", 588, "bill_share")],
    });
  });

  it("puts 10% of the Special the moved dishes form alone on it, the Water untouched", async () => {
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Water"]);
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId }));

    await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sea bass")]);

    expect(await shown(bill)).toEqual({
      total: "12.60",
      takes: 140,
      held: [tenPercentOn("bill", 140)],
    });
    expect(await shown(other)).toEqual({
      total: "20.00",
      takes: 200,
      held: [amountOn("Special menu", 200, "bill_share")],
    });
  });

  it("keeps the Special's share of 10% on the Sea bass when cancelling the Soup there regroups it away", async () => {
    // In either order the share goes on what charges most: the Sea bass, not the Soup's Daily.
    for (const dishes of [
      ["Soup", "Hake", "Sea bass"],
      ["Sea bass", "Soup", "Hake"],
    ] satisfies SpecDish[][]) {
      const { bill, other } = await twoBills(dishes, [], ["Soup", "Hake"]);
      const soup = await id(other, "Soup");
      await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId }));
      await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sea bass")]);
      // A Daily of Soup and Hake (14.00), and the moved Special (20.00) less its share of 2.00.
      expect(await shown(other)).toMatchObject({
        total: "32.00",
        held: [amountOn("Special menu", 200, "bill_share")],
      });

      await cancel(other, soup);

      // The moved Soup joins the Hake in a Daily (14.00) and the Sea bass is 19.00, less the 2.00.
      expect(await shown(other)).toEqual({
        total: "31.00",
        takes: 200,
        held: [amountOn("Sea bass", 200, "bill_share")],
      });
      expect(await crystallised(other)).toBe("31.00");
    }
  });

  it("keeps the Special's share of 10% on the Sea bass when its Soup is cancelled", async () => {
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Water"]);
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId }));
    const soup = await id(bill, "Soup");
    await move(bill, other, [soup, await id(bill, "Sea bass")]);

    await cancel(other, soup);

    expect(await shown(other)).toEqual({
      total: "19.00",
      takes: 200,
      held: [amountOn("Sea bass", 200, "bill_share")],
    });
    expect(await crystallised(other)).toBe("19.00");
  });

  it("puts the Sea bass's share of 10% on the Special its moved Soup and it make once the Hake there is cancelled", async () => {
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Hake"]);
    const hake = await id(other, "Hake");
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId }));
    await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sea bass")]);
    // The moved Soup joins the Hake there in a Daily (14.00); the Sea bass, 19.00, takes 1.90.
    expect(await shown(other)).toMatchObject({
      total: "31.10",
      held: [amountOn("Sea bass", 190, "bill_share")],
    });

    await cancel(other, hake);

    expect(await shown(other)).toEqual({
      total: "18.10",
      takes: 190,
      held: [amountOn("Special menu", 190, "bill_share")],
    });
    expect(await crystallised(other)).toBe("18.10");
  });

  it("never raises a bill when a cancel regroups the moved dishes at 10% or 96%, nor leaves a share to ask about except, at 96%, when the moved Soup itself is cancelled", async () => {
    const raised = [];
    for (const percentBp of [1000, 9600])
      for (const there of [
        ["Water"],
        ["Soup"],
        ["Hake"],
        ["Sirloin"],
        ["Soup", "Hake"],
        ["Soup", "Sirloin"],
        ["Soup", "Sea bass"],
        ["Hake", "Sirloin"],
        ["Soup", "Hake", "Sirloin"],
      ]) {
        for (const [index, cancelled] of [...there, "moved Soup"].entries()) {
          const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], there);
          const existing = index < there.length ? await id(other, cancelled) : null;
          await inTx(venue, (tx) =>
            holdDiscount(tx, giver, { workingOrderId: bill.tabId, percentBp }),
          );
          const soup = await id(bill, "Soup");
          await move(bill, other, [soup, await id(bill, "Sea bass")]);
          const before = await shown(other);

          await cancel(other, existing ?? soup);

          const after = await shown(other);
          const asked = after.held.some(({ holds }) => holds !== "yes");
          // At 96% the Special's share is 19.20, more than a Sea bass the moved Soup's cancel
          // leaves alone charges (19.00), so that share may be asked about.
          const tooLarge = existing === null && percentBp === 9600;
          const written = asked ? after.total : await crystallised(other);
          if (
            Number(after.total) > Number(before.total) ||
            (asked && !tooLarge) ||
            written !== after.total
          ) {
            raised.push({ percentBp, there, cancelled, before, after, written });
          }
        }
      }
    expect(raised).toEqual([]);
  });

  it("takes the Special holding a share of 10% along when its dishes are moved on by name", async () => {
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Water"]);
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId }));
    await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sea bass")]);
    const totals = async (bills: Bill[]) => {
      let cents = 0;
      for (const one of bills) cents += Math.round(Number((await shown(one)).total) * 100);
      return cents;
    };
    // 12.60 left behind, and the Special (20.00) less its share of 2.00, beside a Water.
    expect(await totals([bill, other])).toBe(3260);

    const last = await move(other, null, [await id(other, "Soup"), await id(other, "Sea bass")]);

    expect(await totals([bill, other, last])).toBe(3260);
    expect(await shown(last)).toEqual({
      total: "18.00",
      takes: 200,
      held: [amountOn("Special menu", 200, "bill_share")],
    });
    expect(await crystallised(last)).toBe("18.00");
  });

  it("spreads the Special's share of 96% over the Sea bass and the Daily its moved Soup joins when the Soup there is cancelled", async () => {
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Soup", "Hake"]);
    const soup = await id(other, "Soup");
    await inTx(venue, (tx) =>
      holdDiscount(tx, giver, { workingOrderId: bill.tabId, percentBp: 9600 }),
    );
    await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sea bass")]);
    // A Daily of Soup and Hake (14.00), and the moved Special (20.00) less its share of 19.20.
    expect(await shown(other)).toMatchObject({
      total: "14.80",
      held: [amountOn("Special menu", 1920, "bill_share")],
    });

    await cancel(other, soup);

    // The moved Soup joins the Hake in a Daily (14.00) and the Sea bass is 19.00: the Sea bass
    // takes 19.00 of the share and the Daily the 0.20 left.
    expect(await shown(other)).toEqual({
      total: "13.80",
      takes: 1920,
      held: [amountOn("Daily menu", 20, "bill_share"), amountOn("Sea bass", 1900, "bill_share")],
    });
    expect(await crystallised(other)).toBe("13.80");
  });

  it("takes 10% once off a Soup moved to a bill that already exists and back, where it joins the Hake in a Daily again", async () => {
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Water"]);
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId }));
    const soup = await id(bill, "Soup");
    await move(bill, other, [soup]);

    await move(other, bill, [soup]);

    // The Daily (14.00) and the Sea bass (19.00), less 10%.
    expect(await shown(bill)).toEqual({
      total: "29.70",
      takes: 330,
      held: [tenPercentOn("bill", 330)],
    });
    expect(await crystallised(bill)).toBe("29.70");
  });

  it("leaves only the bill's own 96% when its dishes, spread over the Sea bass and a Daily there, come back", async () => {
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Soup", "Hake"]);
    const otherSoup = await id(other, "Soup");
    const otherHake = await id(other, "Hake");
    await inTx(venue, (tx) =>
      holdDiscount(tx, giver, { workingOrderId: bill.tabId, percentBp: 9600 }),
    );
    const soup = await id(bill, "Soup");
    const seaBass = await id(bill, "Sea bass");
    await move(bill, other, [soup, seaBass]);
    await cancel(other, otherSoup);
    expect((await shown(other)).held).toEqual([
      amountOn("Daily menu", 20, "bill_share"),
      amountOn("Sea bass", 1900, "bill_share"),
    ]);

    await move(other, bill, [soup, otherHake, seaBass]);

    expect((await shown(bill)).held.map(({ origin, action }) => [origin, action])).toEqual([
      ["given", "discount_percent"],
    ]);
  });

  it("takes 10% once off a Soup kept with its share and back, where it joins the Hake in a Daily again", async () => {
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Water"]);
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId }));
    const soup = await id(bill, "Soup");
    await move(bill, other, [soup]);

    await move(other, bill, [soup], "keep");

    expect(await shown(bill)).toEqual({
      total: "29.70",
      takes: 330,
      held: [tenPercentOn("bill", 330)],
    });
    expect(await crystallised(bill)).toBe("29.70");
  });

  it("leaves only the bill's own 96% when the waiter keeps the shares of its dishes coming back", async () => {
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Soup", "Hake"]);
    const otherSoup = await id(other, "Soup");
    const otherHake = await id(other, "Hake");
    await inTx(venue, (tx) =>
      holdDiscount(tx, giver, { workingOrderId: bill.tabId, percentBp: 9600 }),
    );
    const soup = await id(bill, "Soup");
    const seaBass = await id(bill, "Sea bass");
    await move(bill, other, [soup, seaBass]);
    await cancel(other, otherSoup);

    await move(other, bill, [soup, otherHake, seaBass], "keep");

    expect((await shown(bill)).held.map(({ origin, action }) => [origin, action])).toEqual([
      ["given", "discount_percent"],
    ]);
  });

  it("gives 10.00 off back whole when the Soup moved to a new bill comes back to its Daily", async () => {
    const { bill } = await twoBills(["Soup", "Hake", "Sea bass"], [], []);
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId, ...tenEuros }));
    const soup = await id(bill, "Soup");
    const newBill = await move(bill, null, [soup]);

    await move(newBill, bill, [soup]);

    expect(await shown(bill)).toEqual({
      total: "23.00",
      takes: 1000,
      held: [amountOn("bill", 1000)],
    });
  });

  it("gives back the Soup's part of 10.00 off when it alone comes back to its Daily from the Special it formed on a new bill", async () => {
    const { bill } = await twoBills(["Soup", "Hake", "Sea bass"], [], []);
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId, ...tenEuros }));
    const soup = await id(bill, "Soup");
    const newBill = await move(bill, null, [soup, await id(bill, "Sea bass")]);

    await move(newBill, bill, [soup]);

    // The Special (20.00) leaving the Sea bass (19.00) charges 1.00 less: of its 5.88 share, the
    // 0.29 that 1.00 takes goes back.
    expect(await shown(bill)).toEqual({ total: "9.59", takes: 441, held: [amountOn("bill", 441)] });
    expect(await shown(newBill)).toEqual({
      total: "13.41",
      takes: 559,
      held: [amountOn("bill", 559)],
    });
  });

  it("gives no share to a moved dish in a set menu there that holds a dish that did not move", async () => {
    // With the Sirloin's Daily there, the Soup joins that Daily and the Sea bass is 19.00.
    const { bill, other } = await twoBills(["Soup", "Hake", "Sea bass"], [], ["Sirloin"]);
    await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId, ...tenEuros }));

    await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sea bass")]);

    expect(await shown(bill)).toEqual({ total: "9.75", takes: 425, held: [amountOn("bill", 425)] });
    expect(await shown(other)).toEqual({
      total: "32.25",
      takes: 575,
      held: [amountOn("Sea bass", 575, "bill_share")],
    });
  });
});

it("takes a moved Special's own 10% before the share of its bill's 10% arriving with it", async () => {
  const { bill, other } = await twoBills(["Soup", "Sea bass"], [], ["Water"]);
  await tenPercentOff(bill, spec.special);
  await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId, position: 2 }));
  // 20.00, less its own 2.00, less 10% of the 18.00 left.
  expect((await shown(bill)).total).toBe("16.20");

  await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sea bass")]);

  expect(await shown(other)).toEqual({
    total: "18.20",
    takes: 380,
    held: [tenPercentOn("Special menu", 200), amountOn("Special menu", 180, "bill_share")],
  });
  expect(await crystallised(other)).toBe("18.20");
});

it("takes a moved Daily's own 10% before the share of its bill's 10%, the Water untouched", async () => {
  const { bill, other } = await twoBills(["Soup", "Sirloin"], ["Water"], ["Water"]);
  await tenPercentOff(bill, spec.daily);
  await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: bill.tabId, position: 2 }));

  await move(bill, other, [await id(bill, "Soup"), await id(bill, "Sirloin")]);

  // 19.00, less its own 1.90, less 10% of the 17.10 left; and the Water's 2.00.
  expect((await shown(other)).total).toBe("17.39");
  expect(await crystallised(other)).toBe("17.39");
});

it("carries a set menu's 10% that lost its row to the bill its bill is merged into, still with no row", async () => {
  const { bill, other } = await twoBills(["Soup", "Sirloin"], ["Water"], []);
  const held = await tenPercentOff(bill, spec.daily);
  await move(bill, other, [await id(bill, "Sirloin")]);

  const command = await commandFor(venue, bill.partyId);
  await inTx(venue, (tx) =>
    mergeBills(tx, venue.cfg, other.tabId, bill.tabId, { ...command, partyId: bill.partyId }),
  );

  expect((await shown(other)).held).toEqual([tenPercentOn(null, 0, "set_menu_gone")]);
  const refused = await inTx(venue, (tx) => refuseDiscountsNotHolding(tx, other.tabId)).then(
    () => null,
    (error: unknown) => error,
  );
  expect(refused).toMatchObject({
    code: "adjustment.no_longer_applies",
    params: { discounts: [expect.objectContaining({ discountId: held, why: "set_menu_gone" })] },
  });
});

it("puts a Daily's 10% back on its row when a declined card puts its dishes back", async () => {
  const { bill } = await twoBills(["Soup", "Sirloin"], ["Water"], []);
  await tenPercentOff(bill, spec.daily);
  const before = await shown(bill);
  const paying = await move(bill, null, [await id(bill, "Soup"), await id(bill, "Sirloin")]);

  await inTx(venue, (tx) =>
    moveOrderLines(tx, venue.cfg, paying.tabId, bill.tabId, undefined, { discounts: "undo" }),
  );

  expect(await shown(bill)).toEqual(before);
  expect(await shown(paying)).toEqual({ total: "0.00", takes: 0, held: [] });
});
