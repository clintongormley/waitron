import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { billPayments } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { registerModulePermissions } from "@waitron/identity";
import { decimal } from "@waitron/shared";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, strandedPending } from "./testing/bill-venue.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { charge, credit } from "./testing/order-venue.js";
import { splitPartyBill } from "./testing/serve-line.js";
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
const { seated, advance, payRest, cash } = advanceBills(() => advanceVenue);

async function printBill(billId: string): Promise<void> {
  const v = venue();
  const deps = { db: v.db, backend: v.backend, clock: v.clock, admission: testTradingAdmission() };
  await issueOrderInvoice(deps, v.cfg, billId, v.operatorId);
}

async function partyBill(billId: string) {
  return (await partyBills(billId)).find((bill) => bill.workingOrderId === billId)!;
}

/** Every bill of `billId`'s party, as one read of the party's bills answers them. */
async function partyBills(billId: string) {
  return inTx(venue(), async (tx) => readPartyBills(tx, (await partyOfOrder(tx, billId))!));
}

/** What the unpaid departure counts the printed bill as owing ({@link stillOwedOnIssuedBill}). */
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

  it("with a €50.00 deposit taken off its receipt and €10.00 then paid on it, says it still owes 12.00", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "50.00");
    await printBill(billId);
    await payRest(billId, "10.00");

    const bill = await partyBill(billId);
    expect(bill).toMatchObject({
      total: "72.00",
      outstanding: "12.00",
      amountDue: "22.00",
      stillOwed: "12.00",
    });
    expect(bill.stillOwed).toBe(await boxStillOwed(billId, bill.amountDue!));
  });

  it("read beside another bill of its party holding €10.00 of its own, with a €20.00 deposit taken off its receipt, still says it owes 52.00", async () => {
    const billId = await seated("Grill for two", "Salad bowl");
    const { billId: otherId } = await inTx(venue(), (tx) =>
      splitPartyBill(tx, venue().cfg, billId, [{ lineNo: 2 }]),
    );
    await advance(billId, "20.00");
    await printBill(billId);
    const paid = await cash(otherId, "10.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);

    const bills = await partyBills(billId);
    expect(bills.find((bill) => bill.workingOrderId === otherId)).toMatchObject({
      total: "20.00",
      outstanding: "10.00",
      hasPayments: true,
    });
    const bill = bills.find((row) => row.workingOrderId === billId)!;
    expect(bill).toMatchObject({
      total: "72.00",
      outstanding: "52.00",
      amountDue: "52.00",
      stillOwed: "52.00",
    });
    expect(bill.stillOwed).toBe(await boxStillOwed(billId, bill.amountDue!));
  });

  it("with a €20.00 deposit, €40.00 paid on its receipt, a €22.00 credit and then a €2.20 charge, says it is 7.80 over, as the departure counts it", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "20.00");
    await printBill(billId);
    await payRest(billId, "40.00");
    await credit(venue(), billId, "20.00", "-22.00");
    await charge(venue(), billId, "2.00", "2.20");

    const bill = await partyBill(billId);
    expect(bill).toMatchObject({
      total: "72.00",
      outstanding: "12.00",
      amountDue: "32.20",
      stillOwed: "-7.80",
    });
    expect(bill.correctives).toHaveLength(2);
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

it("the till's bills say what cards still waiting hold of each bill, and nothing on a bill with none", async () => {
  const first = await seated("Grill for two", "Salad bowl");
  const { billId: second } = await inTx(venue(), (tx) =>
    splitPartyBill(tx, venue().cfg, first, [{ lineNo: 2 }]),
  );
  const partyId = await inTx(venue(), (tx) => partyOfOrder(tx, first));
  const listed = async (billId: string) => {
    const read = await send(venue().app, venue().cookie, "GET", `/api/parties/${partyId}/bills`);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    const bills = read.json as unknown as { workingOrderId: string }[];
    return bills.find((bill) => bill.workingOrderId === billId)!;
  };
  const become = (id: string, change: Partial<typeof billPayments.$inferInsert>) =>
    inTx(venue(), (tx) => tx.update(billPayments).set(change).where(eq(billPayments.id, id)));

  const at = new Date().toISOString();

  await payRest(first, "10.00");
  await become(await strandedPending(venue(), first, 700), { state: "failed", failedAt: at });
  await become(await strandedPending(venue(), first, 300), {
    readerChoice: "replace",
    readerChosenBy: venue().operatorId,
    readerChosenAt: at,
  });
  expect(await listed(first)).toMatchObject({ total: "72.00", outstanding: "62.00" });
  expect(await listed(first)).not.toHaveProperty("reserved");

  await strandedPending(venue(), first, 1000);
  await strandedPending(venue(), first, 550);
  await strandedPending(venue(), second, 400);
  expect(await listed(first)).toMatchObject({ outstanding: "62.00", reserved: "15.50" });
  expect(await listed(second)).toMatchObject({ outstanding: "20.00", reserved: "4.00" });
});
