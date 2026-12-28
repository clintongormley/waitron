import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { sales, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { refusedCaseOf } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readInvoiceTyping } from "./invoice-typing.js";
import { readOrderDetail } from "./orders-detail.js";
import { issuedByBothBoxes } from "./taken-over-correction.js";
import { listTaxOfficeInvoices } from "./tax-office-list.js";
import { answeredBill, customer } from "./testing/answered-bill.js";
import { inTx } from "./testing/bill-venue.js";
import * as gb from "./testing/full-invoice-give-back.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";

let venue: OrderVenue;
let admin: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db, { printReceipts: true });
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      admin = await gb.adminTillCookie(tx, venue);
    });
  },
});

const LIGHTHOUSE = customer("A58818501", "Lighthouse Supplies SA");
const HARBOUR = customer(gb.CUSTOMER_TAX_ID);

/** A bill invoiced to Harbour Foods, moved to Lighthouse and, for two moves, back to Harbour. */
async function movedBill(fromReceipt: boolean, moves: number) {
  const bill = await answeredBill({ venue, admin }, fromReceipt, () => undefined);
  for (const to of [LIGHTHOUSE, HARBOUR].slice(0, moves))
    expect(await bill.change(to)).toBe("reissued");
  return bill;
}

it("names the receipt only on its credit and the invoice made from it: on paper, the tax office list and the filing page", async () => {
  const bill = await movedBill(true, 2);
  const [receipt, ...later] = bill.documents().map(({ id }) => id);
  const { number } = bill.filed(receipt!);
  const issued = { from: "2020-01-01", to: "2099-12-31", timeZone: "Europe/Madrid" };

  const said = await inTx(venue, async (tx) => {
    const { rows } = await listTaxOfficeInvoices(tx, { issued, limit: 500 });
    const all = [];
    for (const id of later) {
      const [row] = await tx.select().from(sales).where(eq(sales.id, id));
      const { credits, replaces } = await readInvoiceTyping(tx, row!);
      const filing = await refusedCaseOf(tx, id, new Date(), venue.cfg.nodeId);
      all.push([
        (credits ?? replaces)?.invoiceNumber ?? null,
        rows.find((each) => each.id === id)!.reissueOf,
        filing.creditOf?.receipt ?? filing.madeFromReceipt,
      ]);
    }
    return all;
  });

  const none = [null, null, null];
  expect(said).toEqual([
    [number, number, number],
    [number, number, number],
    none,
    none,
    none,
    none,
  ]);
});

const ORIGIN = ["made for Harbour Foods"];
const MOVES = ["moved to Lighthouse Supplies SA", "moved to Harbour Foods"];

it.each([
  ["a full invoice", 1],
  ["a full invoice", 2],
  ["a receipt", 1],
  ["a receipt", 2],
])(
  "Order details of %s moved %i times says each move went to another customer, and no alert says two boxes invoiced it",
  async (kind, moves) => {
    const bill = await movedBill(kind === "a receipt", moves);

    const detail = await inTx(venue, (tx) => readOrderDetail(tx, bill.tabId, "all", false));

    const said = [...(detail.otherReissues ?? []), detail.reissue!].map((pair) => {
      const how = pair.moved ? "moved to" : pair.correctedDetails ? "corrected for" : "made for";
      return `${how} ${pair.invoice.customer}`;
    });
    expect(said).toEqual([...(kind === "a receipt" ? ORIGIN : []), ...MOVES.slice(0, moves)]);
    const alerted = await inTx(venue, (tx) => Promise.resolve(issuedByBothBoxes(tx)));
    expect(alerted.filter(({ orderId }) => orderId === bill.tabId)).toEqual([]);
  },
);
