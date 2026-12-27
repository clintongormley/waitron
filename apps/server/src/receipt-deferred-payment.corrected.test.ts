import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { receiptLabelsFor } from "@waitron/country-packs";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { layoutA4Invoice } from "./invoice-layout.js";
import { readDeferredPayment } from "./receipt-deferred-payment.js";
import { layOutSaleReceipt } from "./receipt-print.js";
import { formatReceipt } from "./receipt-ticket.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith, takeContribution } from "./testing/bill-venue.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { printedLines } from "./testing/decode-ticket.js";
import { deferredCloseKit } from "./testing/deferred-close-fixture.js";
import "./errors.js";

let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionDayCloseVenue(db);
  },
});

const venue = () => advanceVenue.venue;
const { settled, ok, onAdvance, receipts } = dayCloseReopenedSteps(() => advanceVenue);

beforeEach(() => vi.setSystemTime(new Date("2027-01-12T12:00:00.000Z")));
afterEach(async () => {
  await inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  vi.useRealTimers();
});

/** A 30.00 bill with 20.00 paid in cash and the other 10.00 left as a deferred payment. */
async function deferredTen() {
  const { tabId, partyId } = await seatedWith(venue(), "Octopus", "Croquettes");
  await takeContribution(venue(), tabId, "20.00");
  const kit = deferredCloseKit(venue(), "none");
  await kit.close(await kit.requestFor(tabId, "30.00", partyId));
  return { tabId, partyId };
}

async function takenOff(billId: string, amount: string) {
  await onAdvance.reopen(billId);
  ok(await settled.billDiscount(billId, amount));
}

/** The newest version of the bill's receipt: what it comes to, what it says is left to pay, and the
 * lines it prints. */
async function newest(billId: string) {
  const own = await receipts.ownSale(billId);
  const [sale] = venue().db.all<{ id: string; total: number }>(
    sql`select id, coalesce(restated_total, total) as total from sales
      where id = ${own} or corrects_sale_id = ${own} order by rowid desc limit 1`,
  );
  return inTx(venue(), async (tx) => ({
    saleId: sale!.id,
    total: sale!.total,
    owed: (await readDeferredPayment(tx, sale!.id))?.owed ?? null,
    lines: printedLines(
      await layOutSaleReceipt(
        venue().backend,
        tx,
        venue().cfg,
        sale!.id,
        false,
        { paperWidth: "80mm", resolution: "180dpi" },
        null,
      ),
    ).map((line) => line.replace(/\s+/gu, " ").trim()),
  }));
}

const LANGUAGES = ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"];

/** What the roll and the emailed A4 page of the bill's newest receipt say in `language`. */
async function papers(billId: string, language: string): Promise<string[]> {
  const { saleId } = await newest(billId);
  const read = await inTx(venue(), (tx) =>
    readReceiptEmailDocument(venue().backend, tx, venue().cfg, saleId),
  );
  const document = { ...read, invoiceLocale: language };
  const page = layoutA4Invoice(document).flatMap(({ elements }) =>
    elements.flatMap((element) => (element.kind === "text" ? [element.text] : [])),
  );
  const printer = { paperWidth: "80mm", resolution: "180dpi" } as const;
  return [printedLines(formatReceipt({ ...document, printer })), page].map((lines) =>
    lines.join(" ").replace(/\s+/gu, " "),
  );
}

it.each([
  ["4.00", 2600, "6.00"],
  ["10.00", 2000, "0.00"],
  ["14.00", 1600, "0.00"],
])("prints what is still owed after %s came off", async (off, total, owed) => {
  const { tabId: billId } = await deferredTen();
  expect((await newest(billId)).lines).toContain("Pendiente 10,00 €");
  await takenOff(billId, off);
  // Any other amount off leaves nothing over, which closes the bill by itself.
  if (off === "14.00") ok(await onAdvance.close(billId));
  const receipt = await newest(billId);
  expect({ total: receipt.total, owed: receipt.owed }).toEqual({ total, owed });
  expect(receipt.lines.filter((line) => line.startsWith("Pendiente"))).toEqual(
    owed === "0.00" ? [] : [`Pendiente ${owed.replace(".", ",")} €`],
  );
  for (const language of LANGUAGES) {
    const { deferredPayment, cash } = receiptLabelsFor(language);
    for (const paper of await papers(billId, language)) {
      expect(paper).toContain(cash);
      expect(paper.includes(deferredPayment), `${language}: ${paper}`).toBe(owed !== "0.00");
    }
  }
});

it("prints the whole 10.00 again once 14.00 came off, 4.00 went back and a 10.00 dish was added", async () => {
  const party = await deferredTen();
  const billId = party.tabId;
  await takenOff(billId, "14.00");
  const cash = (await onAdvance.balance(billId)).payments.find(({ method }) => method === "cash")!;
  ok(await settled.refund(billId, cash.id, "4.00", { overpaid: true }));
  expect(await newest(billId)).toMatchObject({ total: 1600, owed: "0.00" });
  await onAdvance.reopen(billId);
  await addDish(venue(), party, venue().offerFor("Croquettes"), "fire");
  await onAdvance.close(billId);
  const { total, owed, lines } = await newest(billId);
  expect({ total, owed }).toEqual({ total: 2600, owed: "10.00" });
  expect(lines).toContain("Pendiente 10,00 €");
});

it("asks for no more than was deferred once cash went back with no correction", async () => {
  const { tabId: billId } = await deferredTen();
  const cash = (await onAdvance.balance(billId)).payments.find(({ method }) => method === "cash")!;
  ok(await settled.refund(billId, cash.id, "5.00"));
  expect(await newest(billId)).toMatchObject({ total: 3000, owed: "10.00" });
});

it("answers what was deferred for a receipt whose bill this box does not hold", async () => {
  const own = await receipts.ownSale((await deferredTen()).tabId);
  const undone = new Error("undone");
  await expect(
    withTransaction(venue().db, async (tx) => {
      for (const { name } of tx.all<{ name: string }>(
        sql`select name from sqlite_master where type = 'trigger' and tbl_name = 'sales'`,
      ))
        tx.run(sql`drop trigger ${sql.identifier(name)}`);
      tx.run(sql`update sales set working_order_id = null where id = ${own}`);
      expect(await readDeferredPayment(tx, own)).toMatchObject({ owed: "10.00" });
      throw undone;
    }),
  ).rejects.toBe(undone);
});
