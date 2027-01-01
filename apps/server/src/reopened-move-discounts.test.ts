import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { readPendingDiscounts, type NewPendingDiscount } from "@waitron/adjustments";
import { workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { closeReopenedBill } from "./bill-reopen-close.js";
import { insertPartyBill } from "./parties.js";
import { payForItems, previewPayForItems, type ItemPick } from "./pay-for-items.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { expectCorrectedRowsAddUp } from "./testing/corrected-rows.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import {
  BEER,
  commandFor,
  inTx,
  seatWithNoAllergies,
  type PartyVenue,
} from "./testing/party-venue.js";
import { reopenBillForStaff } from "./bill-reopen-actions.js";
import {
  printSpecBill,
  serveSpecBill,
  setupSetMenuSpecVenue,
  specDeps,
  specLineId,
  specPayRequest,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import "./errors.js";

// A printed bill's discounts when a dish first moves off or onto it reopened (plan PR 2b-i-b, fix 1).
let spec: SpecVenue;
let venue: PartyVenue;
let complaint: string;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    complaint = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
  },
});

type Bill = { partyId: string; tabId: string };

/** Sends one of each item, by name, to `billId` of `partyId`. */
function send(partyId: string, billId: string, names: string[]) {
  return inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, partyId, {
      operatorId: venue.operator.personId,
      billId,
      groups: [
        {
          lines: names.map((name) => ({ menuItemId: venue.item(name), quantity: "1" })),
          release: "fire",
        },
      ],
    }),
  );
}

/** A bill at a fresh table holding one of each item, served. */
async function billWith(...names: string[]): Promise<Bill> {
  const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await send(bill.partyId, bill.tabId, names);
  await serveSpecBill(spec, bill.partyId, bill.tabId);
  return bill;
}

/** Holds `row` off the whole of the bill, after any it holds: 10% unless it says otherwise. */
async function holdOffBill(bill: Bill, row: Partial<NewPendingDiscount> = {}) {
  const held = await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.tabId]));
  return inTx(venue, (tx) =>
    holdDiscount(
      tx,
      { reasonId: { complaint }, staffId: venue.operator.personId },
      {
        workingOrderId: bill.tabId,
        position: Math.max(0, ...held.map(({ position }) => position)) + 1,
        ...row,
      },
    ),
  );
}

const fivePercent = { percentBp: 500 } as const;
const fiveEuros = { action: "discount_amount", percentBp: null, amount: 500 } as const;

async function revisionOf(billId: string) {
  const [bill] = await venue.db
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  return bill!.revision;
}

/** Prints the bill, or closes its reopening by Print, and reopens it in place, as Reopen does. */
async function printAndReopen(bill: Bill) {
  if (await isReopenedIn(venue.db, null, bill.tabId))
    await inTx(venue, (tx) =>
      closeReopenedBill(tx, specDeps(spec), venue.cfg, bill.tabId, "printed", {
        personId: venue.operator.personId,
      }),
    );
  else await printSpecBill(spec, bill.partyId, bill.tabId);
  const revision = await revisionOf(bill.tabId);
  await inTx(venue, (tx) =>
    reopenBillForStaff(tx, specDeps(spec), venue.cfg, bill.tabId, revision, {
      personId: venue.operator.personId,
      sessionId: randomUUID(),
    }),
  );
}

/** Moves the bill's `names` to `toBillId`, or to a new bill, as Move dishes does. */
async function move(bill: Bill, names: string[], toBillId: string | null = null) {
  const lineIds = await Promise.all(names.map((name) => specLineId(spec, bill.tabId, name)));
  const command = await commandFor(venue, bill.partyId);
  return (
    await inTx(venue, (tx) => moveDishes(tx, venue.cfg, bill.tabId, toBillId, lineIds, command))
  ).billId;
}

function totalOf(billId: string) {
  return inTx(venue, (tx) => storedOrderTotal(tx, billId));
}

/** What Pay for items previews and then charges in cash for the bill's `names`. */
async function payFor(bill: Bill, names: string[]) {
  const picks: ItemPick[] = await Promise.all(
    names.map(async (name) => ({ lineId: await specLineId(spec, bill.tabId, name) })),
  );
  const shown = (
    await previewPayForItems(
      specDeps(spec),
      venue.cfg,
      bill.tabId,
      { picks, method: "cash", tendered: "100.00" },
      venue.operator,
      null,
    )
  ).total;
  const paid = await payForItems(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    await specPayRequest(spec, bill, picks, { method: "cash", applied: shown, tendered: shown }),
    venue.operator,
    null,
  );
  expect(paid.payment.outcome).toBe("received");
  return { shown, paid: await totalOf(paid.billId) };
}

describe("moving a dish off a reopened bill holds its printed discounts again", () => {
  it("holds a printed 10% once over two moves, in one reopening or two, as on the bill never printed", async () => {
    const twoMoves = async (print: boolean, closedBetween = false) => {
      const bill = await billWith("Flan", BEER, TORTE);
      await holdOffBill(bill);
      if (print) await printAndReopen(bill);
      await move(bill, ["Flan"]);
      if (closedBetween) {
        await printAndReopen(bill);
        expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      }
      await move(bill, [TORTE]);
      const held = await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.tabId]));
      return {
        total: await totalOf(bill.tabId),
        held: held.map(({ lineId, percentBp }) => ({ lineId, percentBp })),
      };
    };

    const neverPrinted = await twoMoves(false);

    expect(neverPrinted.held).toEqual([{ lineId: null, percentBp: 1000 }]);
    expect(await twoMoves(true)).toEqual(neverPrinted);
    expect(await twoMoves(true, true)).toEqual(neverPrinted);
  });

  it("holds a printed 10% once when a dish moves off and back, as on the bill never printed", async () => {
    const offAndBack = async (print: boolean) => {
      const bill = await billWith("Flan", BEER);
      await holdOffBill(bill);
      if (print) await printAndReopen(bill);
      const other = await move(bill, ["Flan"]);
      await move({ partyId: bill.partyId, tabId: other }, ["Flan"], bill.tabId);
      const held = await inTx(venue, (tx) => readPendingDiscounts(tx, [bill.tabId]));
      return {
        total: await totalOf(bill.tabId),
        held: held.map(({ lineId, percentBp, amount }) => ({
          onDish: lineId !== null,
          percentBp,
          amount,
        })),
      };
    };

    const neverPrinted = await offAndBack(false);

    expect(neverPrinted.held.filter(({ percentBp }) => percentBp === 1000)).toHaveLength(1);
    expect(await offAndBack(true)).toEqual(neverPrinted);
  });

  it.each([
    ["5%", fivePercent],
    ["5.00 off", fiveEuros],
  ] as const)(
    "takes a printed 10% held again before %s given while reopened, as on the bill never printed",
    async (_, later) => {
      /** The bill's 10% then `later`, the 10% printed first when `print`; what its Flan moved off
       * leaves, and what Pay for items previews and charges for the Flan of a second such bill. */
      const run = async (print: boolean) => {
        const both = async () => {
          const bill = await billWith("Flan", BEER, "Red wine bottle");
          await holdOffBill(bill);
          if (print) await printAndReopen(bill);
          await holdOffBill(bill, later);
          return bill;
        };
        const moved = await both();
        await move(moved, ["Flan"]);
        const paidFor = await both();
        const paid = await payFor(paidFor, ["Flan"]);
        if (print) expect(await expectCorrectedRowsAddUp(venue, paidFor.tabId)).toBe(1);
        return { left: await totalOf(moved.tabId), paid };
      };

      const neverPrinted = await run(false);
      const printed = await run(true);

      expect(printed).toEqual(neverPrinted);
    },
  );

  it("gives a dish moved onto a reopened bill the bill's printed 10%, as on the bill never printed", async () => {
    const onto = async (print: boolean) => {
      const bill = await billWith(BEER, "Red wine bottle");
      await holdOffBill(bill);
      if (print) await printAndReopen(bill);
      const other: Bill = {
        partyId: bill.partyId,
        tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, bill.partyId)),
      };
      await send(other.partyId, other.tabId, ["Flan"]);
      await move(other, ["Flan"], bill.tabId);
      return totalOf(bill.tabId);
    };

    const neverPrinted = await onto(false);

    expect(await onto(true)).toBe(neverPrinted);
  });
});
