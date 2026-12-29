import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { saleReissues, sales } from "@waitron/db";
import { readOrderRevision } from "../working-order-context.js";
import { inTx, seatedWith } from "./bill-venue.js";
import { RECIPIENT, type DeferredCloseKit } from "./deferred-close-fixture.js";
import { correctCustomer } from "./customer-fix.js";
import { adminTillCookie, payPart, pressChange, type Part } from "./full-invoice-give-back.js";
import { setOrderInvoiceChoice } from "./order-writer-fixture.js";

export const LIGHTHOUSE = {
  taxId: "A58818501",
  legalName: "Lighthouse Supplies SA",
  address: "9 Quay Street, 08001 Barcelona, Barcelona",
  countryCode: "ES",
};

/** Change customer, signed in as the administrator, moves the full invoice `saleId` to
 * `recipient`; the new invoice's sale id. Throws when the move is refused. */
export async function moveTo(
  t: { venue: Parameters<typeof adminTillCookie>[1] },
  saleId: string,
  recipient = LIGHTHOUSE,
): Promise<string> {
  const cookie = await inTx(t.venue, (tx) => adminTillCookie(tx, t.venue));
  const moved = await pressChange(
    t.venue.app,
    cookie,
    `/api/transactions/${saleId}/customer-change`,
    { submissionId: randomUUID(), recipient },
  );
  if (moved.status !== 200) throw new Error(`move refused: ${JSON.stringify(moved.json)}`);
  return (moved.json as { invoice: { saleId: string } }).invoice.saleId;
}

/** A €12.00 full invoice to `RECIPIENT`, closed as a deferred payment, then moved by Change
 * customer to `LIGHTHOUSE`: a credit naming `RECIPIENT` and a new invoice naming `LIGHTHOUSE`.
 * With `correctedFirst`, the customer's details are corrected before the move; `correctionId` is
 * that correction's sale. With `part`, that part is paid before the close. */
export async function movedDeferredInvoice(
  t: DeferredCloseKit,
  correctedFirst = false,
  part?: Part,
) {
  const party = await seatedWith(t.venue, "House salad");
  await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, party.tabId, {
    revision: await inTx(t.venue, (tx) => readOrderRevision(tx, party.tabId)),
    invoiceType: "F1",
    recipient: RECIPIENT,
  });
  if (part !== undefined) await payPart(t.venue, party.tabId, part);
  await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
  const [sale] = await inTx(t.venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, party.tabId)),
  );
  const correctionId = correctedFirst
    ? await correctCustomer(
        t.venue,
        sale!.id,
        { taxId: RECIPIENT.taxId, legalName: "Harbour Foods SL", countryCode: "ES" },
        RECIPIENT.address,
      )
    : null;
  await moveTo(t, sale!.id);
  const [link] = t.venue.db.all<{ creditSaleId: string; invoiceSaleId: string }>(
    sql`select credit_sale_id as creditSaleId, invoice_sale_id as invoiceSaleId
      from ${saleReissues} where original_sale_id = ${sale!.id}`,
  );
  return { billId: party.tabId, originalSaleId: sale!.id, correctionId, ...link! };
}
