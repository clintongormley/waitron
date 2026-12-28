import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { expect } from "vitest";
import {
  adjustments,
  invoiceDeliveries,
  parties,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { loginWithPin } from "@waitron/identity";
import { departments } from "@waitron/venue-service";
import { readBillEditState } from "../bill-editing.js";
import { DEVICE_COOKIE } from "../device-session.js";
import type { GiveBackPlan, GiveBackRequest } from "../give-back-plan.js";
import { reserveInvoiceDelivery } from "../invoice-delivery.js";
import { cancelItem } from "../line-cancel.js";
import { readCancellationContext } from "../line-cancel-context.js";
import { SESSION_COOKIE } from "../till-session.js";
import { inTx, refundsSeenOn, send, tabWith, type BillVenue } from "./bill-venue.js";
import { testTradingAdmission } from "./trading-admission.js";

/** The customer every full invoice here names. */
export const CUSTOMER_TAX_ID = "B12345674";

/** The administrator signed in on the venue's first till (with `second`, its second), holding
 * every right; its cookie. */
export async function adminTillCookie(
  tx: Transaction,
  venue: BillVenue,
  second = false,
): Promise<string> {
  const session = await loginWithPin(tx, {
    deviceId: second ? venue.device2Id : venue.deviceId,
    personId: venue.adminId,
    pin: "1234",
  });
  const proof = (second ? venue.cookie2 : venue.cookie)
    .split("; ")
    .find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
  return `${SESSION_COOKIE}=${session.token}; ${proof}`;
}

/** Makes the receipt `saleId` a full invoice naming Acme SL, through `app` under `cookie`; the
 * credit's and the full invoice's ids. */
export async function makeFullInvoice(
  app: Hono,
  cookie: string,
  saleId: string,
): Promise<{ creditSaleId: string; invoiceSaleId: string }> {
  const swapped = await send(app, cookie, "POST", `/api/transactions/${saleId}/full-invoice`, {
    recipient: {
      taxId: CUSTOMER_TAX_ID,
      legalName: "Acme SL",
      address: "Calle Mayor 2, 28013 Madrid, Madrid",
      countryCode: "ES",
    },
  });
  expect(swapped.status, JSON.stringify(swapped.json)).toBe(200);
  return swapped.json as { creditSaleId: string; invoiceSaleId: string };
}

/** Makes the receipt of the bill `billId` a full invoice naming Acme SL; that invoice's sale id. */
export async function madeFullInvoiceOf(venue: BillVenue, billId: string): Promise<string> {
  const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
  return (await makeFullInvoice(venue.app, cookie, await saleOf(venue, billId))).invoiceSaleId;
}

/** Sets the unpaid bill's invoice to a full invoice naming Harbour Foods, with `delivery` saved as
 * how it goes. */
export async function chooseFullInvoice(
  venue: BillVenue,
  billId: string,
  delivery?: object,
): Promise<void> {
  const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  const chosen = await send(
    venue.app,
    venue.cookie,
    "PUT",
    `/api/working-orders/${billId}/invoice-choice`,
    {
      revision: order!.revision,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      invoiceType: "F1",
      recipient: {
        taxId: CUSTOMER_TAX_ID,
        legalName: "Harbour Foods",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      ...(delivery !== undefined && { delivery }),
    },
  );
  expect(chosen.status, JSON.stringify(chosen.json)).toBe(200);
}

export type Part = { cash: string } | { card: string } | { reader: string };

/** Pays `part` on the bill: cash, a hand-keyed card or the till's reader. Returns the payment's id;
 * undefined when closing a bill for 0.00. */
export async function payPart(
  venue: BillVenue,
  billId: string,
  part: Part,
  extra: Record<string, unknown> = {},
): Promise<string | undefined> {
  const amount = "cash" in part ? part.cash : "card" in part ? part.card : part.reader;
  const paid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      ...("cash" in part
        ? { method: "cash", tendered: amount }
        : { method: "card", entry: "card" in part ? "manual" : "reader" }),
      applied: amount,
      tip: "0.00",
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      ...extra,
    },
  );
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  return (paid.json.payment as { id: string } | undefined)?.id;
}

export async function saleOf(venue: BillVenue, billId: string): Promise<string> {
  const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, billId));
  return sale!.id;
}

/** A full invoice naming Harbour Foods for a Steak (€25.00) and a House salad (€12.00), paid in
 * `parts`; its sale and the bill. */
export async function fullInvoice(venue: BillVenue, ...parts: Part[]) {
  const billId = await tabWith(venue, "Steak", "House salad");
  await chooseFullInvoice(venue, billId);
  for (const part of parts) await payPart(venue, billId, part);
  return { billId, saleId: await saleOf(venue, billId) };
}

/** Every department's receipt contact address, which an invoice email needs; without `email`,
 * none. */
export async function setReceiptContact(tx: Transaction, email?: string): Promise<void> {
  for (const department of await tx.select().from(departments))
    await seedDepartmentReceipt(tx, department.id, {
      operationDescription: "Restaurante",
      ...(email !== undefined && { email }),
    });
}

/** An earlier delivery of `saleId`'s invoice by `delivery.medium`, marked sent unless `failed`. */
export async function markDelivered(
  venue: Pick<BillVenue, "db" | "adminId">,
  saleId: string,
  delivery: { medium: "email"; recipient: string } | { medium: "a4"; pagePrinterId: string },
  outcome: "sent" | "failed" = "sent",
): Promise<void> {
  const row = await inTx(venue, (tx) =>
    reserveInvoiceDelivery(tx, saleId, {
      requestKey: randomUUID(),
      personId: venue.adminId,
      ...delivery,
    }),
  );
  await venue.db
    .update(invoiceDeliveries)
    .set(
      outcome === "sent"
        ? { status: "sent" }
        : { status: "failed", failureCode: "transport_failed" },
    )
    .where(eq(invoiceDeliveries.id, row.id));
}

/** The sale's first payment by `method`. */
export function tenderOf(venue: BillVenue, saleId: string, method: "cash" | "card"): string {
  return venue.db.all<{ id: string }>(
    sql`select id from tenders where sale_id = ${saleId} and method = ${method}`,
  )[0]!.id;
}

export const ask = (
  purpose: GiveBackRequest["purpose"],
  amount: string,
  more: Partial<GiveBackRequest> = {},
): GiveBackRequest => ({ purpose, amount, extra: "0.00", way: "cash", ...more });

/** Previews `request` on the till as `cookie`, and the press body carrying what it planned. */
export async function giveBackBody(
  venue: Pick<BillVenue, "app">,
  cookie: string,
  saleId: string,
  request: GiveBackRequest,
  reasonId: string,
  app = venue.app,
) {
  const previewed = await send(
    app,
    cookie,
    "POST",
    `/api/transactions/${saleId}/give-back/preview`,
    request,
  );
  expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
  return {
    ...request,
    reasonId,
    note: "Cold",
    submissionIds: {
      refund: randomUUID(),
      extra: randomUUID(),
      correction: randomUUID(),
      leg: randomUUID(),
    },
    expected: (previewed.json as unknown as GiveBackPlan).parts,
    refundsSeen: await refundsSeenOn(app, cookie, saleId),
  };
}

/** A corrective full invoice by differences naming Harbour Foods, as `correctiveRecordsOf` reads
 * it, of `total` cents. */
export const r1 = (total: number) => ({
  type: "R1",
  by: "differences",
  purpose: "full_corrective",
  customer: CUSTOMER_TAX_ID,
  total,
});

/** A corrective full invoice by substitution naming Harbour Foods, as `correctiveRecordsOf` reads
 * it, of `total` cents. */
export const restatedR1 = (total: number) => ({ ...r1(total), by: "replacement" });

/** The administrator's still-charge cancel, with Refund ticked, of the bill's line `lineNo`, for
 * `reasonId`; its id. */
export async function refundableCancelFor(
  venue: BillVenue,
  billId: string,
  lineNo: number,
  reasonId: string,
): Promise<string> {
  const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  const [line] = venue.db.all<{ id: string }>(
    sql`select id from working_order_lines where working_order_id = ${billId} and line_no = ${lineNo}`,
  );
  await inTx(venue, async (tx) => {
    const [party] = await tx.select().from(parties).where(eq(parties.id, order!.partyId!));
    return cancelItem(
      tx,
      venue.cfg,
      order!.partyId!,
      line!.id,
      {
        quantity: "1",
        expectedEdit: await readBillEditState(tx, billId),
        outcome: "keep_charge",
        reasonId,
        expectedPartyRevision: party!.revision,
        expectedBillRevision: order!.revision,
        expectedContext: await readCancellationContext(tx, order!.partyId!, line!.id),
        submissionId: randomUUID(),
        refundHandoff: true,
        admission: testTradingAdmission(),
      },
      venue.adminId,
    );
  });
  const rows = await venue.db.select().from(adjustments).where(eq(adjustments.lineId, line!.id));
  return rows.find((row) => row.action === "cancel")!.id;
}

export async function refundAdjustmentCash(
  venue: Pick<import("./adjustment-venue.js").AdjustmentVenue, "app" | "cookie" | "reasonId">,
  saleId: string,
  amount: string,
) {
  const cookie = venue.cookie.manager;
  const body = await giveBackBody(
    venue,
    cookie,
    saleId,
    ask("goodwill", amount),
    venue.reasonId.houseVoid,
  );
  const answer = await send(
    venue.app,
    cookie,
    "POST",
    `/api/transactions/${saleId}/give-back`,
    body,
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}
