import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { registerModulePermissions } from "@waitron/identity";
import { decimal } from "@waitron/shared";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx } from "./testing/bill-venue.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { credit } from "./testing/order-venue.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { stillOwedOnIssuedBill } from "./bill-payment-rows.js";
import { partyOfOrder, readPartyBills } from "./parties.js";
import "./errors.js";

let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    registerModulePermissions(FISCAL_PERMISSIONS);
    advanceVenue = await provisionAdvanceVenue(db);
  },
});

const venue = () => advanceVenue.venue;
const { seated, advance, payRest } = advanceBills(() => advanceVenue);

async function printBill(billId: string): Promise<void> {
  const v = venue();
  const deps = { db: v.db, backend: v.backend, clock: v.clock, admission: testTradingAdmission() };
  await issueOrderInvoice(deps, v.cfg, billId, v.operatorId);
}

async function partyBill(billId: string) {
  return inTx(venue(), async (tx) =>
    (await readPartyBills(tx, (await partyOfOrder(tx, billId))!)).find(
      (bill) => bill.workingOrderId === billId,
    )!,
  );
}

/** What the unpaid departure, the meal end and the close of day count the printed bill as owing. */
async function boxStillOwed(billId: string, amountDue: string): Promise<string> {
  return inTx(venue(), async (tx) =>
    (await stillOwedOnIssuedBill(tx, billId, decimal(amountDue))).toString(),
  );
}

describe("the party bills read of a €72.00 printed bill", () => {
  it("with a €20.00 deposit taken off its receipt, says it still owes 52.00, the departure's figure", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "20.00");
    await printBill(billId);

    const bill = await partyBill(billId);
    expect(bill).toMatchObject({
      total: "72.00",
      outstanding: "52.00",
      amountDue: "52.00",
      stillOwed: "52.00",
    });
    expect(bill.stillOwed).toBe(await boxStillOwed(billId, bill.amountDue!));
  });

  it("with a €50.00 deposit, over half of it, taken off its receipt, says it still owes 22.00", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "50.00");
    await printBill(billId);

    const bill = await partyBill(billId);
    expect(bill).toMatchObject({ total: "72.00", amountDue: "22.00", stillOwed: "22.00" });
    expect(bill.stillOwed).toBe(await boxStillOwed(billId, bill.amountDue!));
  });

  it("with €20.00 paid on its printed receipt, says it still owes 52.00", async () => {
    const billId = await seated("Grill for two");
    await printBill(billId);
    await payRest(billId, "20.00");

    const bill = await partyBill(billId);
    expect(bill).toMatchObject({
      total: "72.00",
      outstanding: "52.00",
      amountDue: "72.00",
      stillOwed: "52.00",
    });
    expect(bill.stillOwed).toBe(await boxStillOwed(billId, bill.amountDue!));
  });

  it("with a €20.00 deposit, €40.00 paid on its receipt and a €22.00 credit, says it is 10.00 over, as the departure counts it", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "20.00");
    await printBill(billId);
    await payRest(billId, "40.00");
    await credit(venue(), billId, "20.00", "-22.00");

    const bill = await partyBill(billId);
    expect(bill).toMatchObject({
      total: "72.00",
      outstanding: "12.00",
      amountDue: "30.00",
      stillOwed: "-10.00",
    });
    expect(bill).not.toHaveProperty("overpaid");
    expect(bill.stillOwed).toBe(await boxStillOwed(billId, bill.amountDue!));
  });

  it("once paid in full, gives no still-owed figure: the box counts only an unpaid bill's", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "20.00");
    await printBill(billId);
    await payRest(billId, "52.00");

    const bill = await partyBill(billId);
    expect(bill).toMatchObject({ status: "settled", amountDue: "52.00", outstanding: "0.00" });
    expect(bill).not.toHaveProperty("stillOwed");
  });

  it("before it is printed, gives no still-owed figure: its outstanding already counts the deposit", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "50.00");

    const bill = await partyBill(billId);
    expect(bill).toMatchObject({ total: "72.00", outstanding: "22.00" });
    expect(bill).not.toHaveProperty("amountDue");
    expect(bill).not.toHaveProperty("stillOwed");
  });
});
