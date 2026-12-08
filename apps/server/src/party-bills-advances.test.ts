import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { workingOrders } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { registerModulePermissions } from "@waitron/identity";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx } from "./testing/bill-venue.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readPartyBills } from "./parties.js";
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
  return inTx(venue(), async (tx) => {
    const [row] = await tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    const bills = await readPartyBills(tx, row!.partyId!);
    return bills.find((bill) => bill.workingOrderId === billId)!;
  });
}

describe("the party bills read of a €72.00 printed bill", () => {
  it("with a €20.00 deposit taken off its receipt, says the deposit's payment paid 20.00", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "20.00");
    await printBill(billId);

    expect(await partyBill(billId)).toMatchObject({
      total: "72.00",
      outstanding: "52.00",
      amountDue: "52.00",
      advancesPaid: "20.00",
    });
  });

  it("with €20.00 paid on its own receipt, names no deposit", async () => {
    const billId = await seated("Grill for two");
    await printBill(billId);
    await payRest(billId, "20.00");

    const bill = await partyBill(billId);
    expect(bill).toMatchObject({ total: "72.00", outstanding: "52.00", amountDue: "72.00" });
    expect(bill).not.toHaveProperty("advancesPaid");
  });

  it("before it is printed, names no deposit: its outstanding already counts it", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "50.00");

    const bill = await partyBill(billId);
    expect(bill).toMatchObject({ total: "72.00", outstanding: "22.00" });
    expect(bill).not.toHaveProperty("amountDue");
    expect(bill).not.toHaveProperty("advancesPaid");
  });
});
