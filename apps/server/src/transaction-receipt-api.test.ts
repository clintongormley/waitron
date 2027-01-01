import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import {
  billAdvances,
  billPayments,
  deviceProfiles,
  floorZones,
  products,
  devices,
  drawerOpens,
  invoiceSeries,
  invoiceDeliveries,
  outgoingMail,
  printAgents,
  printers,
  printJobs,
  receiptReprints,
  saleLines,
  saleReissues,
  sales,
  saleSettlements,
  taxpayer,
  tenders,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { payments } from "@waitron/payments";
import { liftPaymentGuard } from "@waitron/payments/src/testing/lift-payment-guard.js";
import { enqueuePrintJob, MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { correctionReasonFor, seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { departments, setProfileServiceAccess, writeKitchenNote } from "@waitron/venue-service";
import { setTakeawayVatRate } from "@waitron/menu";
import { startFreshRounds } from "./owed-receipts.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { payPart } from "./testing/full-invoice-give-back.js";
import { TORTE } from "./testing/venue-dessert.js";
import {
  billlessSale,
  collect,
  credit,
  parked,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { seedGivenAwayLine } from "./testing/cancel-line.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import type { TillSaleResult } from "./till-sale.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { addPrintAgent, printNextJob } from "./testing/venue-printing.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { createPairingMode } from "./pairing-mode.js";
import { mountPrintApi } from "./print-api.js";
import {
  abandonInvoiceEmail,
  reserveInvoiceDelivery,
  settleInvoiceEmail,
  startInvoiceEmail,
} from "./invoice-delivery.js";
import {
  claimInvoicePrintJobs,
  reportInvoicePrintJob,
  resendInvoicePrintJob,
} from "./invoice-print.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { mailEnds } from "./testing/mail-ends.js";
import { seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { actionsPersonalData } from "./personal-data-actions.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { RECEIPT_OUT_OF_DATE, saleReceiptLayout } from "./receipt-print.js";
import * as receiptDocument from "./receipt-document.js";
const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(store.db);
  const profileId = await profile();
  await inTx(venue, async (tx) => {
    const [row] = await tx.select().from(deviceProfiles).where(eq(deviceProfiles.id, profileId));
    await tx
      .update(deviceProfiles)
      .set({ capabilities: [...(row!.capabilities as string[]), "print-receipt"] })
      .where(eq(deviceProfiles.id, profileId));
  });
});
const get = (id: string, cookie = venue.cookie) =>
  send(venue.app, cookie, "GET", `/api/transactions/${id}/receipt`);
it("retires the separate transaction reprint address", async () => {
  const reply = await venue.app.request(`/api/transactions/${randomUUID()}/reprint`, {
    method: "POST",
  });
  expect(reply.status).toBe(404);
});

const reprint = (id: string, body: unknown = {}, cookie = venue.cookie) =>
  send(venue.app, cookie, "POST", `/api/sales/${id}/reprint`, body);
async function saleOf(orderId: string) {
  return (
    await inTx(venue, (tx) => tx.select().from(sales).where(eq(sales.workingOrderId, orderId)))
  )[0]!;
}
async function snapshot() {
  return inTx(venue, async (tx) => ({
    sales: await tx.select().from(sales).orderBy(sales.id),
    billPayments: await tx.select().from(billPayments).orderBy(billPayments.id),
    providerPayments: await tx.select().from(payments).orderBy(payments.id),
    lines: await tx.select().from(saleLines).orderBy(saleLines.id),
    tenders: await tx.select().from(tenders).orderBy(tenders.id),
    settlements: await tx.select().from(saleSettlements).orderBy(saleSettlements.saleId),
    fiscal: (await tx.execute(sql`select * from verifactu_records order by id`)).rows,
    orders: await tx.select().from(workingOrders).orderBy(workingOrders.id),
    orderLines: await tx.select().from(workingOrderLines).orderBy(workingOrderLines.id),
  }));
}
async function profile() {
  return (
    await inTx(venue, (tx) =>
      tx
        .select({ id: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId)),
    )
  )[0]!.id;
}
async function jobs() {
  return inTx(venue, async (tx) => ({
    prints: await tx.select().from(printJobs),
    reprints: await tx.select().from(receiptReprints),
    drawers: await tx.select().from(drawerOpens),
  }));
}
it("reads the filed invoice before collection without settling or enqueuing anything", async () => {
  const order = await placedIssuedBill(venue, "Croquettes");
  await inTx(venue, (tx) => writeKitchenNote(tx, { workingOrderId: order }, 0, "Train at 14:30"));
  const sale = await saleOf(order);
  await inTx(venue, (tx) =>
    tx.update(products).set({ customerName: { "es-ES": "Renamed after filing" } }),
  );
  const before = await snapshot(),
    printed = await jobs();
  const answer = await get(sale.id);
  expect(answer.status).toBe(200);
  const result = answer.json as unknown as TillSaleResult;
  expect(result).toMatchObject({
    invoiceNumber: `A/${sale.invoiceNumber}`,
    total: "10.00",
    tender: { method: "unpaid" },
    locale: sale.locale,
    namesLocale: sale.invoiceLocales[0],
    issuedAt: new Date(sale.issuedAt).toISOString(),
    lines: [{ descriptions: { "es-ES": "Ham croquettes" }, gross: "10.00" }],
  });
  expect(JSON.stringify(result.receiptPreview)).toContain("Ham croquettes");
  expect(JSON.stringify(result.receiptPreview)).not.toContain("Train at 14:30");
  expect(result.qr).not.toBe("");
  expect(result.issuer).toMatchObject({ venueName: "Cards SL", nif: "61000002T" });
  expect(await snapshot()).toEqual(before);
  expect(await jobs()).toEqual(printed);
});
it("keeps the invoice available when its preview cannot be built", async () => {
  const id = await billlessSale(venue);
  const preview = vi.spyOn(receiptDocument, "buildReceiptDocument").mockImplementationOnce(() => {
    throw new Error("preview failed");
  });
  onTestFinished(() => preview.mockRestore());
  const answer = await get(id);
  expect(answer).toMatchObject({ status: 200, json: { invoiceNumber: "A/1", total: "12.10" } });
  expect(preview).toHaveBeenCalledOnce();
  expect(answer.json).not.toHaveProperty("receiptPreview");
});
it("reads paid and orderless original sales and a correction by their own identity", async () => {
  const order = await placedIssuedBill(venue, "Small beer");
  expect((await collect(venue, order, "3.00")).status).toBe(200);
  const original = await saleOf(order);
  // The whole 3.00, so it files by differences: a part of it would restate the receipt.
  await credit(venue, order, "2.73", "-3.00");
  const correction = (
    await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, original.id)),
    )
  )[0]!.id;
  const loose = await billlessSale(venue);
  const before = await snapshot();
  for (const id of [original.id, correction, loose]) {
    const [sale] = await inTx(venue, (tx) => tx.select().from(sales).where(eq(sales.id, id)));
    const [series] = await inTx(venue, (tx) =>
      tx.select().from(invoiceSeries).where(eq(invoiceSeries.id, sale!.seriesId)),
    );
    const answer = await get(id);
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      invoiceNumber: `${series!.code}/${sale!.invoiceNumber}`,
      total: id === correction ? "-3.00" : id === loose ? "12.10" : "3.00",
      issuedAt: new Date(sale!.issuedAt).toISOString(),
      lines: [
        {
          descriptions: {
            "es-ES":
              id === correction ? "Descuento" : id === loose ? "Loose sale" : "Glass of lager",
          },
          gross: id === correction ? "-3.00" : id === loose ? "12.10" : "3.00",
        },
      ],
    });
    expect((answer.json as unknown as TillSaleResult).lines).toHaveLength(1);
    const filed = await inTx(venue, (tx) =>
      venue.backend.filedReceiptFor(tx, id as Parameters<typeof venue.backend.filedReceiptFor>[1]),
    );
    expect((answer.json as unknown as TillSaleResult).qr).toBe(filed!.verificationUrl);
  }
  expect(await snapshot()).toEqual(before);
});
it("refuses malformed and missing sale IDs without side effects", async () => {
  await billlessSale(venue);
  const before = await jobs();
  for (const missing of ["bad", randomUUID()])
    expect(await get(missing)).toMatchObject({ status: 400, json: { code: "sale.not_found" } });
  expect(await jobs()).toEqual(before);
});
it("GET needs a session but no print action; POST requires print-receipt", async () => {
  const id = await billlessSale(venue);
  expect(await get(id, "")).toMatchObject({ status: 401, json: { code: "session.required" } });
  expect(await reprint(id, {}, "")).toMatchObject({
    status: 401,
    json: { code: "session.required" },
  });
  const profileId = await profile();
  await inTx(venue, (tx) =>
    tx.update(deviceProfiles).set({ capabilities: [] }).where(eq(deviceProfiles.id, profileId)),
  );
  expect((await get(id)).status).toBe(200);
  expect(await reprint(id)).toMatchObject({
    status: 403,
    json: { code: "device.forbidden_action", params: { action: "reprint" } },
  });
});
it("adds copy history for an individual linked sale but not a whole bill", async () => {
  const order = await placedIssuedBill(venue, "Small beer");
  expect((await collect(venue, order, "3.00")).status).toBe(200);
  const sale = await saleOf(order);
  const before = await jobs();
  expect(
    (await send(venue.app, venue.cookie, "POST", `/api/sales/${order}/reprint`, {})).status,
  ).toBe(200);
  const bill = await jobs();
  expect(bill.prints).toHaveLength(before.prints.length + 1);
  expect(bill.prints.at(-1)).toMatchObject({ saleId: sale.id, receiptCopy: true });
  expect(bill.reprints).toEqual(before.reprints);

  expect((await reprint(sale.id)).status).toBe(200);
  const individual = await jobs();
  expect(individual.prints).toHaveLength(bill.prints.length + 1);
  expect(individual.reprints).toEqual([
    expect.objectContaining({
      saleId: sale.id,
      personId: venue.operatorId,
      printJobId: individual.prints.at(-1)!.id,
    }),
  ]);
});

it("reprints a duplicate document with an audit row and no drawer or fiscal change", async () => {
  const id = await billlessSale(venue),
    before = await snapshot(),
    printed = await jobs();
  expect((await reprint(id)).status).toBe(200);
  const after = await jobs();
  expect(after.prints).toHaveLength(printed.prints.length + 1);
  expect(after.reprints).toHaveLength(printed.reprints.length + 1);
  expect(after.drawers).toEqual(printed.drawers);
  expect(after.prints.at(-1)).toMatchObject({ saleId: id, kind: "document" });
  expect(after.reprints.at(-1)).toMatchObject({ saleId: id, personId: venue.operatorId });
  const db = store.db;
  const build = await db.withWriteLock(() =>
    actionsPersonalData(db)[0]!.part.prepare(db, {
      personId: venue.operatorId,
      language: "en",
      at: new Date(),
      timeZone: "UTC",
    }),
  );
  const [file] = await build();
  expect(file?.name).toBe("actions.json");
  expect(JSON.parse(String(file!.content))).toMatchObject({
    receiptReprints: [{ sale: "A/1", at: after.reprints.at(-1)!.requestedAt }],
  });
  expect(await snapshot()).toEqual(before);
});
it("shows the saved guests in the preview and on the paper copy", async () => {
  const id = await billlessSale(venue, {
    receipt: { guestCount: 5, departmentId: null, tradingName: "", printsTradingName: false },
  });
  const answer = await get(id);
  expect(answer.status).toBe(200);
  expect(answer.json).toMatchObject({
    receiptPreview: expect.arrayContaining([
      expect.objectContaining({ kind: "amount", caption: "5 comensales · por persona" }),
      expect.objectContaining({ kind: "text", text: "Cards SL" }),
    ]),
  });
  const printed = (await jobs()).prints.length;
  expect((await reprint(id)).status).toBe(200);
  const { prints } = await jobs();
  expect(prints).toHaveLength(printed + 1);
  const { decodeTicket } = await import("./testing/decode-ticket.js");
  const copy = decodeTicket(prints.at(-1)!.payload);
  expect(copy).toContain("DUPLICADO");
  expect(copy).toContain("5 comensales · por persona");
});
it("marks a practice receipt twice without claiming a cash payment was simulated", async () => {
  const id = await billlessSale(venue);
  const app = venue.appWith({ practiceMode: true });
  const answer = await send(app, venue.cookie, "GET", `/api/transactions/${id}/receipt`);
  expect(answer.status).toBe(200);
  const { receiptPreview } = answer.json as unknown as TillSaleResult;
  const marks = receiptPreview?.filter(
    (element) => element.kind === "text" && /PRUEBA|COBRO REAL/.test(element.text),
  );
  expect(marks).toEqual([
    { kind: "text", text: "DOCUMENTO DE PRUEBA", indent: 0 },
    { kind: "text", text: "DOCUMENTO DE PRUEBA", indent: 0 },
  ]);
});
let projectionNumber = 900100;
async function projectionInvoice(
  patch: Partial<typeof sales.$inferInsert> = {},
  linePatch: Partial<typeof saleLines.$inferInsert> = {},
) {
  const id = randomUUID(),
    lineId = randomUUID();
  await inTx(venue, async (tx) => {
    await tx.insert(sales).values({
      id,
      source: "device",
      deviceId: venue.deviceId,
      seriesId: venue.seriesId,
      nodeId: venue.cfg.nodeId,
      invoiceNumber: ++projectionNumber,
      issuedAt: "2026-10-14T21:30:00Z",
      issuedOffsetMinutes: 120,
      total: 1210,
      vatBreakdown: [{ rate: "21.00", base: "10.00", tax: "2.10" }],
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      fiscalBackend: "verifactu",
      fiscalState: "not_applicable",
      correctionReason: correctionReasonFor(patch),
      ...patch,
    });
    await tx.insert(saleLines).values({
      id: lineId,
      saleId: id,
      lineNo: 1,
      name: "Staff name",
      descriptions: { "es-ES": "Saved customer name" },
      quantity: 1000,
      unitPrice: 1000,
      vatRate: 2100,
      lineTotal: 1000,
      lineGross: 1210,
      ...linePatch,
    });
  });
  return { id, lineId };
}
it("offers the device's Invoice printer for an orderless historical full invoice without printing", async () => {
  const sale = await projectionInvoice({
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Stored recipient",
  });
  const profileId = await profile();
  await inTx(venue, (tx) =>
    listInvoicePrinter(tx, { profileId, printerId: venue.printerId, isDefault: true }),
  );
  const before = await snapshot(),
    printed = await jobs();
  const answer = await send(venue.app, venue.cookie, "GET", `/api/sales/${sale.id}/deliveries`);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(answer.json).toMatchObject({
    originalCompleted: false,
    actions: {
      print: { designation: "original", printers: [{ id: venue.printerId, kind: "receipt" }] },
      email: null,
    },
  });
  expect(await snapshot()).toEqual(before);
  expect(await jobs()).toEqual(printed);
});
it("offers no email for an orderless full invoice, which Find a bill cannot email yet, even when the box can send it", async () => {
  const sale = await projectionInvoice({
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Stored recipient",
  });
  for (const department of await inTx(venue, (tx) => tx.select().from(departments)))
    await seedDepartmentReceipt(store.db, department.id, {
      operationDescription: "Restaurant",
      email: "dining@example.test",
    });
  const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
  const answer = await send(app, venue.cookie, "GET", `/api/sales/${sale.id}/deliveries`);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(answer.json).toMatchObject({ actions: { email: null, retryOriginal: null } });
});
it("refuses to email, or email again, an orderless full invoice that is not a corrective, writing nothing", async () => {
  const sale = await projectionInvoice({
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Stored recipient",
  });
  for (const department of await inTx(venue, (tx) => tx.select().from(departments)))
    await seedDepartmentReceipt(store.db, department.id, {
      operationDescription: "Restaurant",
      email: "dining@example.test",
    });
  const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
  const earlier = await inTx(venue, async (tx) => {
    const delivery = await reserveInvoiceDelivery(tx, sale.id, {
      medium: "email",
      requestKey: randomUUID(),
      personId: venue.operatorId,
      recipient: "customer@example.test",
    });
    await startInvoiceEmail(tx, delivery.id);
    await abandonInvoiceEmail(tx, delivery.id, new Date());
    return delivery;
  });
  const rows = () =>
    inTx(venue, (tx) =>
      tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, sale.id)),
    );
  const before = await rows();
  const path = `/api/sales/${sale.id}/deliveries`;
  const refused = { status: 409, json: { code: "invoice_delivery.corrective_only", params: {} } };
  expect(
    await send(app, venue.cookie, "POST", path, {
      medium: "email",
      recipient: "ana@example.com",
      requestKey: randomUUID(),
    }),
  ).toMatchObject(refused);
  expect(
    await send(app, venue.cookie, "POST", `${path}/${earlier.id}/retry`, {
      requestKey: randomUUID(),
    }),
  ).toMatchObject(refused);
  expect(await rows()).toEqual(before);
});
it("offers and sends email for a full invoice made from a past receipt", async () => {
  const swap = await seedReissuedReceipt(venue, await parked(venue, "Small beer"));
  const saleId = swap.fullInvoice.saleId;
  const receipt = await get(saleId);
  expect(receipt.status).toBe(200);
  expect(receipt.json).not.toHaveProperty("workingOrderId");
  for (const department of await inTx(venue, (tx) => tx.select().from(departments)))
    await seedDepartmentReceipt(store.db, department.id, {
      operationDescription: "Restaurant",
      email: "dining@example.test",
    });
  const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
  const path = `/api/sales/${saleId}/deliveries`;
  const status = await send(app, venue.cookie, "GET", path);
  expect(status.status, JSON.stringify(status.json)).toBe(200);
  expect((status.json.actions as { email: unknown }).email).not.toBeNull();
  const sent = await send(app, venue.cookie, "POST", path, {
    medium: "email",
    recipient: "ana@example.com",
    requestKey: randomUUID(),
  });
  expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  expect(
    await inTx(venue, (tx) =>
      tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, saleId)),
    ),
  ).toMatchObject([{ id: sent.json.id, medium: "email", recipient: "ana@example.com" }]);
});
/**
 * A corrective full invoice whose department has an email contact, and an app whose mail-settings
 * read answers `mail.read()`.
 */
async function emailableCorrective() {
  const recipient = { counterpartyTaxId: "B00000000", counterpartyLegalName: "Stored recipient" };
  const original = await projectionInvoice(recipient);
  const corrective = await correctiveOf(original.id, false, recipient);
  for (const department of await inTx(venue, (tx) => tx.select().from(departments)))
    await seedDepartmentReceipt(store.db, department.id, {
      operationDescription: "Restaurant",
      email: "dining@example.test",
    });
  const mail = { read: (): Promise<boolean> => Promise.resolve(true) };
  const app = venue.appWith({ invoiceEmailAvailable: () => mail.read() });
  return { sale: corrective, mail, app };
}
it("answers a repeated Find a bill email and email retry with their attempts while the mail settings cannot be read", async () => {
  const { sale, mail, app } = await emailableCorrective();
  const path = `/api/sales/${sale.id}/deliveries`;
  const email = { medium: "email", recipient: "ana@example.com", requestKey: randomUUID() };
  const first = await send(app, venue.cookie, "POST", path, email);
  expect(first.status, JSON.stringify(first.json)).toBe(200);
  const firstId = first.json.id as string;
  await inTx(venue, async (tx) => {
    await startInvoiceEmail(tx, firstId);
    await abandonInvoiceEmail(tx, firstId, new Date());
  });
  const again = { requestKey: randomUUID() };
  const retried = await send(app, venue.cookie, "POST", `${path}/${firstId}/retry`, again);
  expect(retried.status, JSON.stringify(retried.json)).toBe(200);
  const rows = () =>
    inTx(venue, (tx) =>
      tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, sale.id)),
    );
  const written = await rows();
  expect(written).toHaveLength(2);

  mail.read = () => Promise.reject(new Error("sealed mail settings cannot be opened"));
  expect(await send(app, venue.cookie, "POST", path, email)).toMatchObject({
    status: 200,
    json: { id: firstId },
  });
  expect(await send(app, venue.cookie, "POST", `${path}/${firstId}/retry`, again)).toMatchObject({
    status: 200,
    json: { id: retried.json.id },
  });
  expect(await rows()).toEqual(written);
});
it("offers a failed email again, and an email, only to a device that prints receipts or takes payments or orders", async () => {
  const { sale, app } = await emailableCorrective();
  const path = `/api/sales/${sale.id}/deliveries`;
  const email = { medium: "email", recipient: "ana@example.com", requestKey: randomUUID() };
  const { json } = await send(app, venue.cookie, "POST", path, email);
  await inTx(venue, async (tx) => {
    await startInvoiceEmail(tx, json.id as string);
    await abandonInvoiceEmail(tx, json.id as string, new Date());
  });
  const offered = async (capabilities: string[]) => {
    const profileId = await profile();
    await inTx(venue, (tx) =>
      tx.update(deviceProfiles).set({ capabilities }).where(eq(deviceProfiles.id, profileId)),
    );
    return (await send(app, venue.cookie, "GET", path)).json.actions;
  };

  expect(await offered(["open-cash-drawer"])).toMatchObject({ email: null, retryOriginal: null });
  for (const action of ["take-orders", "print-receipt"])
    expect(await offered([action]), action).toMatchObject({
      email: { designation: "original" },
      retryOriginal: { medium: "email" },
    });
  const retried = await send(app, venue.cookie, "POST", `${path}/${json.id as string}/retry`, {
    requestKey: randomUUID(),
  });
  expect(retried.status, JSON.stringify(retried.json)).toBe(200);
});
it.each([
  ["failed", "mail.address_refused", "mail.address_refused"],
  ["failed", "email.test_refused", "email.test_refused"],
  ["sent", null, undefined],
] as const)(
  "answers a %s email's mail-queue cause %s as the current attempt's emailFailure",
  async (status, failureCode, emailFailure) => {
    const { sale, app } = await emailableCorrective();
    const path = `/api/sales/${sale.id}/deliveries`;
    const email = { medium: "email", recipient: "ana@example.com", requestKey: randomUUID() };
    const queued = await send(app, venue.cookie, "POST", path, email);
    expect(queued.status, JSON.stringify(queued.json)).toBe(200);
    const id = queued.json.id as string;
    await inTx(venue, async (tx) => {
      const delivery = await startInvoiceEmail(tx, id);
      await settleInvoiceEmail(
        tx,
        delivery!,
        5,
        status === "sent" ? { status } : { status, failureCode: "transport_failed" },
        new Date(),
      );
      await tx
        .update(outgoingMail)
        .set(
          status === "sent"
            ? { status, finishedAt: new Date().toISOString() }
            : { status: "rejected", failureCode },
        )
        .where(eq(outgoingMail.subjectId, id));
    });

    const read = await send(app, venue.cookie, "GET", path);

    expect(read.status, JSON.stringify(read.json)).toBe(200);
    const answer = read.json as {
      current: Record<string, unknown>;
      history: Record<string, unknown>[];
    };
    expect(answer.current).toMatchObject({ id, status, invoiceRecipientEmail: "ana@example.com" });
    expect(answer.current.emailFailure).toBe(emailFailure);
  },
);
async function lapsePrintClaim(saleId: string) {
  await inTx(venue, async (tx) => {
    await tx
      .update(printJobs)
      .set({ status: "printing", claimedAt: new Date(Date.now() - 61_000).toISOString() })
      .where(eq(printJobs.saleId, saleId));
    await tx
      .update(invoiceDeliveries)
      .set({ status: "sending" })
      .where(eq(invoiceDeliveries.saleId, saleId));
  });
}

async function queuedReceiptOriginal() {
  const sale = await projectionInvoice({
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Stored recipient",
    counterpartyCountryCode: "ES",
    counterpartyAddress: "Stored address",
  });
  const profileId = await profile();
  await inTx(venue, (tx) =>
    listInvoicePrinter(tx, { profileId, printerId: venue.printerId, isDefault: true }),
  );
  const answer = await send(venue.app, venue.cookie, "POST", `/api/sales/${sale.id}/deliveries`, {
    medium: "print",
    requestKey: randomUUID(),
    printerId: venue.printerId.toUpperCase(),
  });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return sale;
}
it("prints an orderless full invoice on its invoice printer named in upper case", async () => {
  const sale = await queuedReceiptOriginal();
  expect((await jobs()).prints.at(-1)).toMatchObject({
    saleId: sale.id,
    printerId: venue.printerId,
    kind: "document",
  });
});
it("ends a lapsed receipt claim when reading a single sale and offers Retry", async () => {
  const sale = await queuedReceiptOriginal();
  await lapsePrintClaim(sale.id);
  const result = await send(venue.app, venue.cookie, "GET", `/api/sales/${sale.id}/receipt`);
  expect(result.json).toMatchObject({ status: "failed", canRetry: true });
});
it("keeps the original Invoice destination through status and retry", async () => {
  const sale = await projectionInvoice({
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Stored recipient",
    counterpartyCountryCode: "ES",
    counterpartyAddress: "Stored address",
  });
  const profileId = await profile();
  await inTx(venue, (tx) =>
    listInvoicePrinter(tx, { profileId, printerId: venue.printerId, isDefault: true }),
  );
  const before = await snapshot(),
    printed = await jobs();
  const answer = await send(venue.app, venue.cookie, "POST", `/api/sales/${sale.id}/deliveries`, {
    medium: "print",
    requestKey: randomUUID(),
    printerId: venue.printerId,
  });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(answer.json).toMatchObject({
    medium: "receipt",
    designation: "original",
    status: "queued",
  });
  const after = await jobs();
  expect(after.prints).toHaveLength(printed.prints.length + 1);
  expect(after.prints.at(-1)).toMatchObject({
    saleId: sale.id,
    printerId: venue.printerId,
    receiptCopy: false,
    kind: "document",
  });
  expect(after.drawers).toEqual(printed.drawers);
  expect(after.reprints).toEqual(printed.reprints);
  expect(await snapshot()).toEqual(before);
  const original = (await jobs()).prints.at(-1)!;
  await inTx(venue, (tx) =>
    tx
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.id, original.id)),
  );
  await inTx(venue, (tx) =>
    tx
      .update(invoiceDeliveries)
      .set({
        status: "failed",
        failureCode: "transport_failed",
        reportedAt: new Date().toISOString(),
      })
      .where(eq(invoiceDeliveries.printJobId, original.id)),
  );
  const status = await send(venue.app, venue.cookie, "GET", `/api/sales/${sale.id}/receipt`);
  expect(status.status, JSON.stringify(status.json)).toBe(200);
  expect(status.json).toMatchObject({
    status: "failed",
    jobId: original.id,
    canRetry: true,
    printerId: venue.printerId,
    printerName: expect.any(String),
  });
  await inTx(venue, (tx) =>
    tx
      .update(deviceProfiles)
      .set({ printerLists: sql`json_remove(${deviceProfiles.printerLists}, '$.invoice')` })
      .where(eq(deviceProfiles.id, profileId)),
  );
  const withdrawn = await send(venue.app, venue.cookie, "GET", `/api/sales/${sale.id}/receipt`);
  expect(withdrawn.json).toMatchObject({ printerWithdrawn: true, printerId: venue.printerId });
  const priorJobs = await jobs();
  expect(
    await send(venue.app, venue.cookie, "POST", `/api/sales/${sale.id}/receipt/retry`, {}),
  ).toMatchObject({ status: 409, json: { code: "invoice_delivery.printer_invalid" } });
  expect(await jobs()).toEqual(priorJobs);
  await inTx(venue, (tx) =>
    listInvoicePrinter(tx, { profileId, printerId: venue.printerId, isDefault: true }),
  );
  const retry = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/sales/${sale.id}/receipt/retry`,
    {},
  );
  expect(retry.status, JSON.stringify(retry.json)).toBe(200);
  const resent = (await jobs()).prints.at(-1)!;
  expect(resent).toMatchObject({
    saleId: sale.id,
    printerId: original.printerId,
    receiptCopy: false,
    resendOf: original.id,
  });
  await inTx(venue, async (tx) => {
    await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, resent.id));
    await tx
      .update(invoiceDeliveries)
      .set({ status: "sent" })
      .where(eq(invoiceDeliveries.printJobId, resent.id));
  });
  expect(await send(venue.app, venue.cookie, "GET", `/api/sales/${sale.id}/receipt`)).toMatchObject(
    { status: 200, json: { status: "done", jobId: resent.id } },
  );
  const copy = await send(venue.app, venue.cookie, "POST", `/api/sales/${sale.id}/deliveries`, {
    medium: "print",
    requestKey: randomUUID(),
    printerId: venue.printerId,
  });
  expect(copy.status, JSON.stringify(copy.json)).toBe(200);
  expect(copy.json).toMatchObject({ designation: "duplicate", medium: "receipt" });
  const copyJobs = await jobs();
  expect(copyJobs.prints.at(-1)).toMatchObject({ saleId: sale.id, receiptCopy: true });
  expect(copyJobs.reprints).toEqual([
    expect.objectContaining({
      saleId: sale.id,
      personId: venue.operatorId,
      printJobId: copyJobs.prints.at(-1)!.id,
    }),
  ]);
  expect((await jobs()).drawers).toEqual([]);
  expect(await snapshot()).toEqual(before);
});
async function queuedOfficeOriginal() {
  const sale = await projectionInvoice({
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Stored recipient",
    counterpartyCountryCode: "ES",
    counterpartyAddress: "Stored address",
  });
  const profileId = await profile();
  const officeId = await inTx(venue, async (tx) => {
    const [agent] = await tx
      .insert(printAgents)
      .values({ name: "Office agent", tokenHash: "scrypt$test" })
      .returning();
    const printerId = await insertA4Printer(tx, {
      name: "Office",
      host: "192.0.2.20",
      resolutionDpi: 600,
      agentId: agent!.id,
    });
    await listInvoicePrinter(tx, { profileId, pagePrinterId: printerId, isDefault: true });
    return printerId;
  });
  const before = await snapshot();
  const original = await send(venue.app, venue.cookie, "POST", `/api/sales/${sale.id}/deliveries`, {
    medium: "print",
    requestKey: randomUUID(),
    printerId: officeId,
  });
  expect(original.status, JSON.stringify(original.json)).toBe(200);
  expect(original.json).toMatchObject({ medium: "a4", designation: "original" });
  return { sale, original, officeId, profileId, before };
}
it("refuses the withdrawn office printer for a single sale after a lapsed claim", async () => {
  const { sale, officeId, profileId } = await queuedOfficeOriginal();
  await inTx(venue, async (tx) => {
    await tx
      .update(deviceProfiles)
      .set({ printerLists: sql`json_remove(${deviceProfiles.printerLists}, '$.invoice')` })
      .where(eq(deviceProfiles.id, profileId));
  });
  await lapsePrintClaim(sale.id);
  const reply = await send(venue.app, venue.cookie, "POST", `/api/sales/${sale.id}/deliveries`, {
    medium: "print",
    printerId: officeId,
    requestKey: randomUUID(),
  });
  expect(reply).toMatchObject({ status: 409, json: { code: "invoice_delivery.printer_invalid" } });
});
it("sends an orderless A4 original to its receipt destination instead", async () => {
  const { sale, original, before } = await queuedOfficeOriginal();
  const switched = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/sales/${sale.id}/deliveries/${(original.json as { id: string }).id}/to-receipt`,
    { requestKey: randomUUID() },
  );
  expect(switched.status, JSON.stringify(switched.json)).toBe(200);
  expect(switched.json).toMatchObject({ medium: "receipt", designation: "original" });
  expect((await jobs()).prints.at(-1)).toMatchObject({
    saleId: sale.id,
    printerId: venue.printerId,
    receiptCopy: false,
  });
  expect((await jobs()).drawers).toEqual([]);
  expect(await snapshot()).toEqual(before);
});
it("the new delivery paths refuse order-linked sales and simplified invoices without effects", async () => {
  const linked = await saleOf(await placedIssuedBill(venue, "Croquettes"));
  const simplified = await billlessSale(venue);
  const before = await snapshot(),
    printed = await jobs();
  for (const [method, suffix, email] of [
    ["GET", "deliveries"],
    ["POST", "deliveries"],
    ["POST", "deliveries", true],
    ["POST", `deliveries/${randomUUID()}/to-receipt`],
    ["POST", `deliveries/${randomUUID()}/retry`],
    ["GET", "receipt"],
    ["POST", "receipt/retry"],
  ] as const) {
    const body =
      method === "GET"
        ? undefined
        : email === true
          ? { medium: "email", recipient: "ana@example.com", requestKey: randomUUID() }
          : { medium: "print", printerId: venue.printerId, requestKey: randomUUID() };
    const denied = await send(
      venue.app,
      venue.cookie,
      method,
      `/api/sales/${linked.id}/${suffix}`,
      body,
    );
    expect(denied.json, suffix).toMatchObject({ code: "sale.not_found" });
    const wrongDocument = await send(
      venue.app,
      venue.cookie,
      method,
      `/api/sales/${simplified}/${suffix}`,
      body,
    );
    expect(wrongDocument.json, suffix).toMatchObject({
      code: "invoice_delivery.full_invoice_required",
    });
  }
  expect(await snapshot()).toEqual(before);
  expect(await jobs()).toEqual(printed);
});
it("refuses to email a receipt listed as not delivered that belongs to no bill, writing nothing", async () => {
  const id = await billlessSale(venue);
  await inTx(venue, (tx) => recordReceiptUndelivered(tx, id, venue.operatorId));
  const rows = () =>
    inTx(venue, (tx) =>
      tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, id)),
    );
  const before = await rows();
  expect(before).toMatchObject([{ medium: "receipt", status: "failed" }]);
  const path = `/api/sales/${id}/deliveries`;
  const refused = { status: 409, json: { code: "invoice_delivery.full_invoice_required" } };
  expect(await send(venue.app, venue.cookie, "GET", path)).toMatchObject(refused);
  expect(
    await send(venue.app, venue.cookie, "POST", path, {
      medium: "email",
      recipient: "ana@example.com",
      requestKey: randomUUID(),
    }),
  ).toMatchObject(refused);
  expect(await rows()).toEqual(before);
});
it("orderless writes require device proof while reads need no print capability", async () => {
  const id = (
    await projectionInvoice({ counterpartyTaxId: "B00000000", counterpartyLegalName: "Recipient" })
  ).id;
  const noProof = venue.cookie
    .split(";")
    .filter((part) => !part.trim().startsWith(`${DEVICE_COOKIE}=`))
    .join(";");
  const before = await jobs();
  for (const suffix of [
    "deliveries",
    `deliveries/${randomUUID()}/to-receipt`,
    `deliveries/${randomUUID()}/retry`,
    "receipt/retry",
  ]) {
    expect(
      await send(venue.app, noProof, "POST", `/api/sales/${id}/${suffix}`, {}),
      suffix,
    ).toMatchObject({ status: 401, json: { code: "device.unauthorized" } });
  }
  const profileId = await profile();
  await inTx(venue, (tx) =>
    tx.update(deviceProfiles).set({ capabilities: [] }).where(eq(deviceProfiles.id, profileId)),
  );
  expect((await send(venue.app, venue.cookie, "GET", `/api/sales/${id}/deliveries`)).status).toBe(
    200,
  );
  expect((await send(venue.app, venue.cookie, "GET", `/api/sales/${id}/receipt`)).status).toBe(200);
  expect(await jobs()).toEqual(before);
});
async function serveZones(allowedZoneIds: string[]) {
  const profileId = await profile();
  await inTx(venue, async (tx) => {
    const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, venue.zoneId));
    await setProfileServiceAccess(tx, profileId, {
      departmentId: zone!.departmentId,
      allowedZoneIds,
      startingZoneId: venue.zoneId,
    });
  });
}
it("orderless delivery checks its corrected invoice's zone before any status or action", async () => {
  await store.db.update(taxpayer).set({ taxpayerDomicile: "Calle Mayor 1, 28013 Madrid" });
  const order = await parked(venue, "Croquettes");
  await inTx(venue, (tx) =>
    tx
      .update(workingOrders)
      .set({
        invoiceType: "F1",
        recipientTaxId: "B00000000",
        recipientLegalName: "Recipient",
        recipientCountryCode: "ES",
        recipientAddress: "Calle Mayor 2, 28013 Madrid, Madrid",
      })
      .where(eq(workingOrders.id, order)),
  );
  const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
  await placeOrder(
    { ...deps, admission: testTradingAdmission() },
    venue.cfg,
    order,
    venue.operatorId,
  );
  await issueOrderInvoice(
    { ...deps, admission: testTradingAdmission() },
    venue.cfg,
    order,
    venue.operatorId,
  );
  const original = await saleOf(order);
  expect(original.counterpartyTaxId).toBe("B00000000");
  expect((await get(original.id)).json).toMatchObject({ invoiceType: "F1", workingOrderId: order });
  const own = await correctiveOf(original.id, false, {
    counterpartyTaxId: original.counterpartyTaxId,
    counterpartyLegalName: original.counterpartyLegalName,
    counterpartyCountryCode: original.counterpartyCountryCode,
    counterpartyAddress: original.counterpartyAddress,
  });
  await serveZones([venue.zoneId]);
  const before = await jobs();
  for (const [method, suffix, email] of [
    ["GET", "deliveries"],
    ["POST", "deliveries"],
    ["POST", "deliveries", true],
    ["POST", `deliveries/${randomUUID()}/to-receipt`],
    ["POST", `deliveries/${randomUUID()}/retry`],
    ["GET", "receipt"],
    ["POST", "receipt/retry"],
  ] as const) {
    const answer = await send(
      venue.app,
      venue.cookie,
      method,
      `/api/sales/${own.id}/${suffix}`,
      method === "GET"
        ? undefined
        : email === true
          ? { medium: "email", recipient: "ana@example.com", requestKey: randomUUID() }
          : { medium: "print", printerId: venue.printerId, requestKey: randomUUID() },
    );
    expect(answer, suffix).toMatchObject({
      status: 403,
      json: { code: "service_zone.not_allowed" },
    });
  }
  expect(await jobs()).toEqual(before);
  await serveZones([venue.zoneId, venue.counterZone]);
  expect(
    await send(venue.app, venue.cookie, "GET", `/api/sales/${own.id}/deliveries`),
  ).toMatchObject({ status: 200 });
  expect(await jobs()).toEqual(before);
});
it("checks a receipt's own zone and its corrective's source zone on read and reprint", async () => {
  const original = await saleOf(await placedIssuedBill(venue, "Small beer"));
  const refund = await correctiveOf(original.id, false);
  await serveZones([venue.zoneId]);
  const before = await jobs();
  for (const id of [original.id, refund.id]) {
    expect(await get(id)).toMatchObject({
      status: 403,
      json: { code: "service_zone.not_allowed" },
    });
    expect(await reprint(id)).toMatchObject({
      status: 403,
      json: { code: "service_zone.not_allowed" },
    });
  }
  expect(await jobs()).toEqual(before);
  await serveZones([venue.zoneId, venue.counterZone]);
  for (const id of [original.id, refund.id]) expect((await get(id)).status).toBe(200);
});
it.each([false, true])(
  "a historical full invoice retains its own recipient, domicile and offset, paid=%s",
  async (paid) => {
    const sale = await projectionInvoice({
      counterpartyTaxId: "B00000000",
      counterpartyLegalName: "Stored recipient",
      counterpartyCountryCode: "ES",
      counterpartyAddress: "Frozen address",
      taxpayerDomicile: "Frozen issuer domicile",
    });
    if (paid)
      await inTx(venue, async (tx) => {
        await tx.insert(tenders).values({
          saleId: sale.id,
          method: "cash",
          amount: 1210,
          settledAt: "2026-10-15T00:00:00Z",
        });
        await tx
          .insert(saleSettlements)
          .values({ saleId: sale.id, settledAt: "2026-10-15T00:00:00Z" });
      });
    vi.spyOn(venue.backend, "filedReceiptFor").mockImplementation(async (_tx, id) => ({
      verificationUrl: `https://stored.test/${id}`,
      vatBreakdown: [],
      issuer: { legalName: "Frozen issuer", taxId: "61000002T" },
    }));
    const before = await snapshot();
    const answer = await get(sale.id);
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      invoiceType: "F1",
      issuer: { venueName: "Frozen issuer", nif: "61000002T", domicile: "Frozen issuer domicile" },
      recipient: {
        taxId: "B00000000",
        legalName: "Stored recipient",
        countryCode: "ES",
        address: "Frozen address",
      },
      issuedOffsetMinutes: 120,
      total: "12.10",
      qr: `https://stored.test/${sale.id}`,
      lines: [{ descriptions: { "es-ES": "Saved customer name" } }],
      tender: { method: paid ? "cash" : "unpaid" },
    });
    expect(await snapshot()).toEqual(before);
  },
);
it.each(["xx-XX", "", null, 42, ["es-ES"]])(
  "refuses unsupported or nonstring print language %j without an audit or print",
  async (language) => {
    const id = await billlessSale(venue),
      before = await jobs();
    expect(await reprint(id, { language })).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "language" } },
    });
    expect(await jobs()).toEqual(before);
  },
);
it("accepts an invoice's own disabled language and prints frozen-name fallback as a duplicate", async () => {
  const own = await projectionInvoice({ locale: "ca-ES", invoiceLocales: ["ca-ES"] });
  const before = await snapshot();
  expect((await reprint(own.id, { language: "ca-ES" })).status).toBe(200);
  const rows = await jobs();
  expect(rows.reprints).toHaveLength(1);
  expect(rows.prints).toHaveLength(1);
  const { decodeTicket } = await import("./testing/decode-ticket.js");
  const text = decodeTicket(rows.prints[0]!.payload);
  expect(text).toContain("DUPLICAT");
  expect(text).toContain("Saved customer name");
  expect(await snapshot()).toEqual(before);
});
it("a device with no receipt printer refuses with receipt.no_printer without adding an audit or drawer job", async () => {
  const id = await billlessSale(venue);
  await inTx(venue, (tx) =>
    tx.update(devices).set({ receiptPrinterId: null }).where(eq(devices.id, venue.deviceId)),
  );
  const before = await jobs();
  expect(await reprint(id)).toMatchObject({ status: 409, json: { code: "receipt.no_printer" } });
  expect(await jobs()).toEqual(before);
});
let hostNo = 0;
/** A receipt printer appended to the device's profile receipt list. */
async function listedReceiptPrinter(fields: Partial<typeof printers.$inferInsert> = {}) {
  const profileId = await profile();
  return inTx(venue, async (tx) => {
    const [row] = await tx
      .insert(printers)
      .values({ name: "Bar", transport: "network_tcp", host: `10.0.9.${++hostNo}`, ...fields })
      .returning({ id: printers.id });
    const [held] = await tx
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, profileId));
    const receipt = held!.lists.receipt;
    await setPrinterListsForTest(tx, profileId, {
      receipt: { ids: [...(receipt?.ids ?? []), row!.id], defaultId: receipt?.defaultId ?? null },
    });
    return row!.id;
  });
}
async function otherDevice() {
  const profileId = await profile();
  const [row] = await inTx(venue, (tx) =>
    tx
      .insert(devices)
      .values({ deviceProfileId: profileId, label: "Terrace till", tokenHash: randomUUID() })
      .returning({ id: devices.id }),
  );
  return row!.id;
}
async function savedPrinters() {
  return inTx(venue, async (tx) => ({
    device: await tx
      .select({ receiptPrinterId: devices.receiptPrinterId })
      .from(devices)
      .where(eq(devices.id, venue.deviceId)),
    profiles: await tx.select({ lists: deviceProfiles.printerLists }).from(deviceProfiles),
  }));
}
it("prints a reprint on a receipt printer chosen from the device's list, for that copy only", async () => {
  const id = await billlessSale(venue);
  const bar = await listedReceiptPrinter();
  const saved = await savedPrinters();
  const before = await jobs();
  expect((await reprint(id, { printerId: bar })).status).toBe(200);
  const after = await jobs();
  expect(after.prints).toHaveLength(before.prints.length + 1);
  expect(after.prints.at(-1)).toMatchObject({ saleId: id, printerId: bar });
  expect(after.reprints.at(-1)).toMatchObject({ saleId: id, printJobId: after.prints.at(-1)!.id });
  expect(await savedPrinters()).toEqual(saved);
  expect(saved.device[0]!.receiptPrinterId).toBe(venue.printerId);
  expect((await reprint(id)).status).toBe(200);
  expect((await jobs()).prints.at(-1)).toMatchObject({ saleId: id, printerId: venue.printerId });
});
it("prints on a listed printer named in upper case", async () => {
  const id = await billlessSale(venue);
  const bar = await listedReceiptPrinter();
  expect((await reprint(id, { printerId: bar.toUpperCase() })).status).toBe(200);
  expect((await jobs()).prints.at(-1)).toMatchObject({ saleId: id, printerId: bar });
});
it("accepts the device's own receipt printer and a portable one this device holds", async () => {
  const id = await billlessSale(venue);
  const held = await listedReceiptPrinter({
    portable: true,
    heldByDeviceId: venue.deviceId,
    heldAt: "2026-12-06T09:00:00Z",
  });
  for (const printerId of [venue.printerId, held]) {
    expect((await reprint(id, { printerId })).status).toBe(200);
    expect((await jobs()).prints.at(-1)).toMatchObject({ saleId: id, printerId });
  }
});
it.each([
  ["switched off", () => listedReceiptPrinter({ active: false })],
  ["deleted", () => listedReceiptPrinter({ active: false, deletedAt: "2026-12-06T09:00:00Z" })],
  [
    "an A4 printer on the invoice list",
    async () => {
      const profileId = await profile();
      return inTx(venue, async (tx) => {
        const page = await insertA4Printer(tx);
        await listInvoicePrinter(tx, { profileId, pagePrinterId: page, isDefault: false });
        return page;
      });
    },
  ],
  [
    "a receipt printer off the device's list",
    async () =>
      (
        await inTx(venue, (tx) =>
          tx
            .insert(printers)
            .values({ name: "Kitchen pass", transport: "network_tcp", host: "10.0.8.1" })
            .returning({ id: printers.id }),
        )
      )[0]!.id,
  ],
  [
    "a portable printer another device holds",
    async () =>
      listedReceiptPrinter({
        portable: true,
        heldByDeviceId: await otherDevice(),
        heldAt: "2026-12-06T09:00:00Z",
      }),
  ],
  ["an unknown id", async () => randomUUID()],
])(
  "refuses a reprint on %s with receipt.printer_unavailable and queues nothing",
  async (_, make) => {
    const id = await billlessSale(venue);
    const printerId = await make();
    const before = await jobs();
    expect(await reprint(id, { printerId })).toMatchObject({
      status: 409,
      json: { code: "receipt.printer_unavailable" },
    });
    expect(await jobs()).toEqual(before);
  },
);
it("refuses a malformed chosen printer id without an audit or print", async () => {
  const id = await billlessSale(venue),
    before = await jobs();
  expect(await reprint(id, { printerId: "bar" })).toMatchObject({
    status: 400,
    json: { code: "management.request_invalid", params: { field: "printerId" } },
  });
  expect(await jobs()).toEqual(before);
});
it("checks the receipt's zone before a chosen printer", async () => {
  const original = await saleOf(await placedIssuedBill(venue, "Small beer"));
  const bar = await listedReceiptPrinter();
  await serveZones([venue.zoneId]);
  const before = await jobs();
  expect(await reprint(original.id, { printerId: bar })).toMatchObject({
    status: 403,
    json: { code: "service_zone.not_allowed" },
  });
  expect(await jobs()).toEqual(before);
});
it("preserves frozen extras, option answers, unit quantities and F1 list prices", async () => {
  const option = {
    listName: { es: "Staff question" },
    listCustomerName: { es: "Punto" },
    listKitchenName: "Kitchen question",
    labelName: { es: "Staff answer" },
    labelCustomerName: { es: "Hecho" },
    labelKitchenName: "Kitchen answer",
  };
  const own = await projectionInvoice(
    {
      total: 1452,
      vatBreakdown: [{ rate: "21.00", base: "12.00", tax: "2.52" }],
      counterpartyTaxId: "B00000000",
      counterpartyLegalName: "Recipient",
      counterpartyCountryCode: "ES",
      counterpartyAddress: "Address",
    },
    { listGross: 1500, optionSnapshots: [option] },
  );
  await inTx(venue, (tx) =>
    tx.insert(saleLines).values({
      saleId: own.id,
      lineNo: 2,
      parentLineId: own.lineId,
      name: "Staff extra",
      descriptions: { "es-ES": "Saved extra" },
      quantity: 250,
      priceQuantity: 1000,
      unitName: { es: "kg" },
      unitPrecision: 3,
      unitPrice: 800,
      vatRate: 2100,
      lineTotal: 200,
      lineGross: 242,
    }),
  );
  const before = await snapshot();
  const answer = await get(own.id);
  expect(answer.status).toBe(200);
  expect((answer.json as unknown as TillSaleResult).lines).toMatchObject([
    {
      descriptions: { "es-ES": "Saved customer name" },
      quantity: "1",
      gross: "12.10",
      listGross: "15.00",
      optionSnapshots: [option],
      net: { unitPrice: "10.00", base: "10.00", rate: "21.00", tax: "2.10" },
    },
    {
      descriptions: { "es-ES": "Saved extra" },
      parentLineNo: 1,
      quantity: "0.250",
      gross: "2.42",
      unitName: { es: "kg" },
      unitPrecision: 3,
    },
  ]);
  expect(await snapshot()).toEqual(before);
});
it("allows an orderless invoice even when the permitted-zone set is empty", async () => {
  const own = await billlessSale(venue),
    profileId = await profile();
  await inTx(venue, async (tx) => {
    const [policy] = await tx.select().from(floorZones).where(eq(floorZones.id, venue.counterZone));
    await setProfileServiceAccess(tx, profileId, {
      departmentId: policy!.departmentId,
      allowedZoneIds: [venue.counterZone],
      startingZoneId: venue.counterZone,
    });
    await tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, venue.counterZone));
  });
  expect((await get(own)).status).toBe(200);
  expect((await reprint(own)).status).toBe(200);
});
it("prints in a currently offered language while keeping the invoice and frozen names", async () => {
  const own = await projectionInvoice({ locale: "ca-ES", invoiceLocales: ["ca-ES"] });
  const before = await snapshot();
  expect((await reprint(own.id, { language: "es-ES" })).status).toBe(200);
  const { decodeTicket } = await import("./testing/decode-ticket.js");
  const rows = await jobs();
  expect(decodeTicket(rows.prints[0]!.payload)).toContain("DUPLICADO");
  expect(decodeTicket(rows.prints[0]!.payload)).toContain("Saved customer name");
  expect(await snapshot()).toEqual(before);
});
it("a revoked device is refused on both receipt paths", async () => {
  const id = await billlessSale(venue);
  await inTx(venue, (tx) =>
    tx.update(devices).set({ active: false }).where(eq(devices.id, venue.deviceId)),
  );
  expect(await get(id)).toMatchObject({ status: 401, json: { code: "device.unauthorized" } });
  expect(await reprint(id)).toMatchObject({ status: 401, json: { code: "device.unauthorized" } });
});
it("an F1 duplicate remains enrolled in receipt delivery through the shared printer helper", async () => {
  const own = await projectionInvoice({
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Recipient",
    counterpartyCountryCode: "ES",
    counterpartyAddress: "Address",
  });
  await inTx(venue, (tx) =>
    tx.insert(printJobs).values({
      printerId: venue.printerId,
      payload: new Uint8Array(),
      kind: "document",
      saleId: own.id,
      receiptCopy: false,
      status: "done",
    }),
  );
  expect((await reprint(own.id)).status).toBe(200);
  const rows = await jobs();
  const deliveries = await inTx(venue, (tx) =>
    tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, own.id)),
  );
  expect(deliveries).toHaveLength(1);
  expect(deliveries[0]).toMatchObject({
    saleId: own.id,
    printJobId: rows.prints.find((row) => row.receiptCopy === true)!.id,
    medium: "receipt",
  });
});
it.each([false, true])(
  "fills only absent line grosses from the saved VAT group and keeps its rounding, first gross frozen=%s",
  async (frozen) => {
    const own = await projectionInvoice(
      { total: 6, vatBreakdown: [{ rate: "21.00", base: "0.05", tax: "0.01" }] },
      { unitPrice: 1, lineTotal: 1, lineGross: frozen ? 2 : null },
    );
    await inTx(venue, async (tx) => {
      for (const [lineNo, base] of [
        [2, 1],
        [3, 3],
      ])
        await tx.insert(saleLines).values({
          saleId: own.id,
          lineNo: lineNo!,
          name: "Tiny row",
          descriptions: { "es-ES": `Tiny ${lineNo}` },
          quantity: 1000,
          unitPrice: base!,
          vatRate: 2100,
          lineTotal: base!,
          lineGross: null,
        });
    });
    const answer = await get(own.id);
    expect(answer.status).toBe(200);
    expect((answer.json as unknown as TillSaleResult).lines.map((line) => line.gross)).toEqual(
      frozen ? ["0.02", "0.01", "0.03"] : ["0.01", "0.01", "0.04"],
    );
    expect(answer.json.total).toBe("0.06");
  },
);
it("reads every pre-invoice payment in order without replaying settlement", async () => {
  const order = await parked(venue, "Small beer");
  for (const amount of ["1.00", "2.00"])
    expect(
      (
        await send(venue.app, venue.cookie, "POST", `/api/working-orders/${order}/payments`, {
          submissionId: randomUUID(),
          kind: "contribution",
          method: "cash",
          amount,
          tendered: amount,
          applied: amount,
          tip: "0.00",
        })
      ).status,
    ).toBe(200);
  const sale = await saleOf(order),
    before = await snapshot();
  const answer = await get(sale.id);
  expect(answer.status).toBe(200);
  expect(answer.json.payments).toEqual([
    { method: "cash", amount: "1.00", tip: "0.00", tendered: "1.00", change: "0.00", refunds: [] },
    { method: "cash", amount: "2.00", tip: "0.00", tendered: "2.00", change: "0.00", refunds: [] },
  ]);
  expect(await snapshot()).toEqual(before);
});
it("a card bill payment's details reach the receipt", async () => {
  const order = await parked(venue, "Small beer");
  for (const amount of ["1.00", "2.00"])
    expect(
      (
        await send(venue.app, venue.cookie, "POST", `/api/working-orders/${order}/payments`, {
          submissionId: randomUUID(),
          kind: "contribution",
          method: "card",
          entry: "manual",
          amount,
          applied: amount,
          tip: "0.00",
        })
      ).status,
    ).toBe(200);
  const [first] = await inTx(venue, (tx) =>
    tx
      .select({ id: payments.id })
      .from(payments)
      .where(eq(payments.workingOrderId, order))
      .orderBy(sql`${payments}.rowid`)
      .limit(1),
  );
  await liftPaymentGuard(venue.db, () =>
    venue.db.execute(
      sql`update payments set provider = 'sumup', card_scheme = 'VISA', card_last4 = '4034', card_entry_mode = 'chip', card_auth_code = null where id = ${first!.id}`,
    ),
  );
  const answer = await get((await saleOf(order)).id);
  expect(answer.status).toBe(200);
  expect(answer.json.payments).toEqual([
    {
      method: "card",
      amount: "1.00",
      tip: "0.00",
      reference: null,
      card: { scheme: "VISA", last4: "4034", entryMode: "chip", authCode: null },
      refunds: [],
    },
    { method: "card", amount: "2.00", tip: "0.00", reference: null, refunds: [] },
  ]);
});
it("a card bill payment names its card when charged, even if voided later, and not before", async () => {
  const order = await parked(venue, "Small beer");
  for (const amount of ["1.00", "2.00"])
    expect(
      (
        await send(venue.app, venue.cookie, "POST", `/api/working-orders/${order}/payments`, {
          submissionId: randomUUID(),
          kind: "contribution",
          method: "card",
          entry: "manual",
          amount,
          applied: amount,
          tip: "0.00",
        })
      ).status,
    ).toBe(200);
  const [voided, unsettled] = await inTx(venue, (tx) =>
    tx
      .select({ id: payments.id })
      .from(payments)
      .where(eq(payments.workingOrderId, order))
      .orderBy(sql`${payments}.rowid`),
  );
  await liftPaymentGuard(venue.db, async () => {
    await venue.db.execute(
      sql`update payments set provider = 'sumup', state = 'voided', card_scheme = 'VISA', card_last4 = '4034', card_entry_mode = null, card_auth_code = '354739' where id = ${voided!.id}`,
    );
    await venue.db.execute(
      sql`update payments set provider = 'sumup', state = 'failed', settled_at = null, card_scheme = 'MASTERCARD', card_last4 = '1111', card_entry_mode = 'chip', card_auth_code = null where id = ${unsettled!.id}`,
    );
  });
  const answer = await get((await saleOf(order)).id);
  expect(answer.status).toBe(200);
  expect(answer.json.payments).toEqual([
    {
      method: "card",
      amount: "1.00",
      tip: "0.00",
      reference: null,
      card: { scheme: "VISA", last4: "4034", entryMode: "unknown", authCode: "354739" },
      refunds: [],
    },
    { method: "card", amount: "2.00", tip: "0.00", reference: null, refunds: [] },
  ]);
  expect(answer.json).toMatchObject({
    receiptPreview: expect.arrayContaining([
      expect.objectContaining({ kind: "amount", caption: "Visa ****4034" }),
      expect.objectContaining({ kind: "text", text: "Autorización 354739" }),
    ]),
  });
  expect(JSON.stringify(answer.json.receiptPreview)).not.toContain("****1111");
});
async function correctiveOf(
  originalId: string,
  replacesOriginal: boolean,
  patch: Partial<typeof sales.$inferInsert> = {},
) {
  const [series] = await inTx(venue, (tx) =>
    tx
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(
        and(eq(invoiceSeries.nodeId, venue.cfg.nodeId), eq(invoiceSeries.purpose, "corrective")),
      ),
  );
  return projectionInvoice({
    seriesId: series!.id,
    correctsSaleId: originalId,
    replacesOriginal,
    ...patch,
  });
}
it.each(["article_80", "other"] as const)(
  "prints a full invoice's corrective for reason %s that never printed as its original, recording the delivery",
  async (correctionReason) => {
    const recipient = { counterpartyTaxId: "B00000000", counterpartyLegalName: "Stored recipient" };
    const original = await projectionInvoice(recipient);
    const corrective = await correctiveOf(original.id, false, {
      ...recipient,
      counterpartyCountryCode: "ES",
      counterpartyAddress: "2 Main Street",
      total: -1210,
      correctionReason,
    });
    expect((await reprint(corrective.id)).status).toBe(200);
    const { prints } = await jobs();
    expect(prints).toEqual([
      expect.objectContaining({ saleId: corrective.id, kind: "document", receiptCopy: false }),
    ]);
    expect(
      await inTx(venue, (tx) =>
        tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, corrective.id)),
      ),
    ).toMatchObject([{ medium: "receipt", printJobId: prints[0]!.id }]);
  },
);
/** A refund corrective of a full invoice that has never printed as its original. */
async function unprintedFullCorrective() {
  const recipient = { counterpartyTaxId: "B00000000", counterpartyLegalName: "Stored recipient" };
  const original = await projectionInvoice(recipient);
  return correctiveOf(original.id, false, {
    ...recipient,
    counterpartyCountryCode: "ES",
    counterpartyAddress: "2 Main Street",
    total: -1210,
  });
}
async function receiptDeliveries(saleId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ printJobId: invoiceDeliveries.printJobId, chosen: invoiceDeliveries.printerChosen })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, saleId)),
  );
}
it.each([
  ["no printer named", false, () => ({})],
  ["the device's own receipt printer named", false, () => ({ printerId: venue.printerId })],
  [
    "another listed receipt printer named",
    true,
    async () => ({ printerId: await listedReceiptPrinter() }),
  ],
] as const)(
  "marks a corrective's original reprinted with %s as chosen: %s",
  async (_, chosen, body) => {
    const corrective = await unprintedFullCorrective();
    expect((await reprint(corrective.id, await body())).status).toBe(200);
    const job = (await jobs()).prints.at(-1)!;
    expect(job).toMatchObject({ saleId: corrective.id, receiptCopy: false });
    expect(await receiptDeliveries(corrective.id)).toEqual([{ printJobId: job.id, chosen }]);
  },
);
it.each([
  ["the device's own receipt printer", () => Promise.resolve(undefined), false],
  ["a chosen receipt printer", (): Promise<string | undefined> => listedReceiptPrinter(), true],
] as const)(
  "refuses or retries a failed corrective original reprinted on %s: refused on a chosen printer that is not this device's invoice printer, retried on the device's own",
  async (_, choose, withdrawn) => {
    const corrective = await unprintedFullCorrective();
    const printerId = await choose();
    expect(
      (await reprint(corrective.id, printerId === undefined ? {} : { printerId })).status,
    ).toBe(200);
    const original = (await jobs()).prints.at(-1)!;
    expect(original.printerId).toBe(printerId ?? venue.printerId);
    await inTx(venue, async (tx) => {
      await tx
        .update(printJobs)
        .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
        .where(eq(printJobs.id, original.id));
      await tx
        .update(invoiceDeliveries)
        .set({
          status: "failed",
          failureCode: "transport_failed",
          reportedAt: new Date().toISOString(),
        })
        .where(eq(invoiceDeliveries.printJobId, original.id));
    });
    const path = `/api/sales/${corrective.id}/receipt`;
    const status = await send(venue.app, venue.cookie, "GET", path);
    expect(status.json).toMatchObject({ status: "failed", jobId: original.id, canRetry: true });
    expect(status.json.printerWithdrawn === true).toBe(withdrawn);
    const before = await jobs();
    const retry = await send(venue.app, venue.cookie, "POST", `${path}/retry`, {});
    if (withdrawn) {
      expect(retry).toMatchObject({
        status: 409,
        json: { code: "invoice_delivery.printer_invalid" },
      });
      expect(await jobs()).toEqual(before);
    } else {
      expect(retry.status, JSON.stringify(retry.json)).toBe(200);
      expect((await jobs()).prints.at(-1)).toMatchObject({
        saleId: corrective.id,
        printerId: venue.printerId,
        receiptCopy: false,
        resendOf: original.id,
      });
    }
  },
);
it("prints a replacement corrective's first till print as its original and later ones as copies", async () => {
  const original = await projectionInvoice();
  const replacement = await correctiveOf(original.id, true);
  const before = await snapshot();
  const { decodeTicket } = await import("./testing/decode-ticket.js");
  expect((await reprint(replacement.id)).status).toBe(200);
  const first = await jobs();
  expect(first.prints).toEqual([
    expect.objectContaining({ saleId: replacement.id, kind: "document", receiptCopy: false }),
  ]);
  expect(decodeTicket(first.prints[0]!.payload)).not.toContain("DUPLICADO");
  expect(first.reprints).toEqual([]);
  expect(first.drawers).toEqual([]);
  expect((await reprint(replacement.id)).status).toBe(200);
  const second = await jobs();
  expect(second.prints).toHaveLength(2);
  const copy = second.prints.find((row) => row.id !== first.prints[0]!.id)!;
  expect(copy).toMatchObject({ saleId: replacement.id, receiptCopy: true });
  expect(decodeTicket(copy.payload)).toContain("DUPLICADO");
  expect(second.reprints).toEqual([
    expect.objectContaining({ saleId: replacement.id, printJobId: copy.id }),
  ]);
  expect(second.drawers).toEqual([]);
  expect(await snapshot()).toEqual(before);
});
it("prints a restatement's till print as a copy, never as its first original", async () => {
  const original = await projectionInvoice();
  const [series] = await inTx(venue, (tx) =>
    tx
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(
        and(eq(invoiceSeries.nodeId, venue.cfg.nodeId), eq(invoiceSeries.purpose, "corrective")),
      ),
  );
  const restatement = await projectionInvoice(
    {
      seriesId: series!.id,
      correctsSaleId: original.id,
      total: -363,
      vatBreakdown: [{ rate: "21.00", base: "-3.00", tax: "-0.63" }],
      restatesSaleId: original.id,
      restatedTotal: 847,
      restatedVatBreakdown: [{ rate: "21.00", base: "7.00", tax: "1.47" }],
    },
    { quantity: -1000, unitPrice: 300, lineTotal: -300, lineGross: -363 },
  );
  expect((await reprint(restatement.id)).status).toBe(200);
  const { prints, reprints } = await jobs();
  expect(prints).toEqual([
    expect.objectContaining({ saleId: restatement.id, kind: "document", receiptCopy: true }),
  ]);
  expect(reprints).toEqual([
    expect.objectContaining({ saleId: restatement.id, printJobId: prints[0]!.id }),
  ]);
});
it("prints a replacement's original in the language chosen at the till, and the print queue resends it in that language", async () => {
  const original = await projectionInvoice({ locale: "ca-ES", invoiceLocales: ["ca-ES"] });
  const replacement = await correctiveOf(original.id, true, {
    locale: "ca-ES",
    invoiceLocales: ["ca-ES"],
  });
  expect((await reprint(replacement.id, { language: "es-ES" })).status).toBe(200);
  const { prints } = await jobs();
  expect(prints).toEqual([expect.objectContaining({ saleId: replacement.id, receiptCopy: false })]);
  const { decodeTicket } = await import("./testing/decode-ticket.js");
  const text = decodeTicket(prints[0]!.payload);
  expect(text).toMatch(/Tipo +Base +IVA +Total/u);
  expect(text).not.toMatch(/Tipus +Base/u);
  expect(prints[0]!.pageLanguage).toBe("es-ES");

  await inTx(venue, (tx) =>
    tx
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.id, prints[0]!.id)),
  );
  const printQueue = new Hono();
  mountPrintApi(
    printQueue,
    {
      db: venue.db,
      cfg: venue.cfg,
      pairingMode: createPairingMode(),
      readMembership: async () => null,
      readInvoiceDocument: () => Promise.reject(new Error("No invoice is read here")),
      layOutSaleReceipt: saleReceiptLayout(venue.backend, venue.cfg),
      venueLocale: "es-ES",
    },
    () => {},
  );
  const retried = await printQueue.request(`/management-api/print-jobs/${prints[0]!.id}/resend`, {
    method: "POST",
    headers: { cookie: venue.adminDashboard, "content-type": "application/json" },
    body: "{}",
  });
  expect(retried.status).toBe(202);
  const { jobId } = (await retried.json()) as { jobId: string };
  const resent = (await jobs()).prints.find((row) => row.id === jobId)!;
  expect(resent).toMatchObject({ resendOf: prints[0]!.id, pageLanguage: "es-ES" });
  const again = decodeTicket(resent.payload);
  expect(again).toMatch(/Tipo +Base +IVA +Total/u);
  expect(again).not.toMatch(/Tipus +Base/u);
});
it("prints one original when two tills reprint a replacement at once", async () => {
  const original = await projectionInvoice();
  const replacement = await correctiveOf(original.id, true);
  const answers = await Promise.all([reprint(replacement.id), reprint(replacement.id)]);
  expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
  const { prints } = await jobs();
  expect(prints.map((row) => row.receiptCopy).sort()).toEqual([false, true]);
});
it("records every till print of a replacement emailed as its original as a reprint", async () => {
  const original = await projectionInvoice();
  const replacement = await correctiveOf(original.id, true);
  const email = await inTx(venue, (tx) =>
    reserveInvoiceDelivery(tx, replacement.id, {
      medium: "email",
      requestKey: randomUUID(),
      personId: venue.operatorId,
      recipient: "guest@example.test",
    }),
  );
  expect(email.designation).toBe("original");
  await inTx(venue, (tx) =>
    tx.update(invoiceDeliveries).set({ status: "sent" }).where(eq(invoiceDeliveries.id, email.id)),
  );
  expect((await reprint(replacement.id)).status).toBe(200);
  expect((await reprint(replacement.id)).status).toBe(200);
  const { prints, reprints } = await jobs();
  expect(prints).toEqual([
    expect.objectContaining({ saleId: replacement.id, kind: "document", receiptCopy: true }),
    expect.objectContaining({ saleId: replacement.id, kind: "document", receiptCopy: true }),
  ]);
  expect(reprints.map((row) => row.printJobId).sort()).toEqual(prints.map((row) => row.id).sort());
  expect(reprints).toEqual([
    expect.objectContaining({ saleId: replacement.id, personId: venue.operatorId }),
    expect.objectContaining({ saleId: replacement.id, personId: venue.operatorId }),
  ]);
});
it("still prints a refund corrective that never printed as a copy", async () => {
  const original = await projectionInvoice();
  const refund = await correctiveOf(original.id, false);
  expect((await reprint(refund.id)).status).toBe(200);
  const { prints, reprints } = await jobs();
  expect(prints).toEqual([expect.objectContaining({ saleId: refund.id, receiptCopy: true })]);
  expect(reprints).toEqual([expect.objectContaining({ saleId: refund.id })]);
});
type Listing = "listed" | "email failed" | "print gave up";
/** An app that can email, for documents whose department has an email contact. */
async function emailingApp() {
  for (const department of await inTx(venue, (tx) => tx.select().from(departments)))
    await seedDepartmentReceipt(store.db, department.id, {
      operationDescription: "Restaurant",
      email: "dining@example.test",
    });
  return venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
}
async function originalPrint(saleId: string, status: "queued" | "gave up" | "done") {
  return inTx(venue, async (tx) => {
    const { jobId } = await enqueuePrintJob(tx, venue.printerId, new Uint8Array([1]), null, {
      saleId,
      receiptCopy: false,
    });
    if (status !== "queued")
      await tx
        .update(printJobs)
        .set(status === "done" ? { status } : { status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
        .where(eq(printJobs.id, jobId));
    return jobId;
  });
}
/** An email of the original, queued as the box itself queues one, which then ended as `outcome`. */
async function automaticEmail(saleId: string, outcome: "failed" | "sent" | "unknown") {
  const email = await inTx(venue, (tx) =>
    reserveInvoiceDelivery(tx, saleId, {
      medium: "email",
      requestKey: randomUUID(),
      personId: venue.operatorId,
      recipient: "guest@example.test",
    }),
  );
  if (outcome !== "unknown") return mailEnds(venue, outcome, saleId);
  await inTx(venue, async (tx) => {
    await startInvoiceEmail(tx, email.id);
    await abandonInvoiceEmail(tx, email.id, new Date());
  });
}
async function refundCorrection(how: Listing | null = "listed") {
  const { id } = await correctiveOf((await projectionInvoice()).id, false, { total: -1210 });
  if (how === "listed")
    await inTx(venue, (tx) => recordReceiptUndelivered(tx, id, venue.operatorId));
  else if (how === "email failed") await automaticEmail(id, "failed");
  else if (how === "print gave up") await originalPrint(id, "gave up");
  return id;
}
const deliveriesPath = (id: string) => `/api/sales/${id}/deliveries`;
const emailTo = (requestKey: string = randomUUID()) => ({
  medium: "email",
  recipient: "ana@example.com",
  requestKey,
});
const NOT_EMAILED = { status: 409, json: { code: "invoice_delivery.full_invoice_required" } };
it("emails a listed correction once as its original and clears its alert", async () => {
  const app = await emailingApp();
  const id = await refundCorrection();
  const path = deliveriesPath(id);
  const read = () => send(app, venue.cookie, "GET", path);
  const before = await snapshot();
  expect(await alertsOf(venue, id)).toEqual(["failed"]);
  expect(await read()).toMatchObject({
    status: 200,
    json: { originalCompleted: false, actions: { email: { designation: "original" } } },
  });

  const request = emailTo();
  const first = await send(app, venue.cookie, "POST", path, request);
  expect(first).toMatchObject({
    status: 200,
    json: { medium: "email", designation: "original", status: "queued" },
  });
  expect(await alertsOf(venue, id)).toEqual([]);
  expect(await send(app, venue.cookie, "POST", path, request)).toEqual(first);
  expect(await send(app, venue.cookie, "POST", path, emailTo())).toMatchObject({
    status: 409,
    json: { code: "invoice_delivery.active" },
  });
  expect((await read()).json.actions).toMatchObject({ email: null, receiptInstead: null });

  await mailEnds(venue, "sent", id);
  expect(await read()).toMatchObject({
    status: 200,
    json: {
      current: { id: first.json.id, status: "sent" },
      originalCompleted: true,
      actions: { email: null, retryOriginal: null },
    },
  });
  expect((await send(app, venue.cookie, "POST", path, request)).json.id).toBe(first.json.id);
  expect(await send(app, venue.cookie, "POST", path, emailTo())).toMatchObject(NOT_EMAILED);
  expect(await inTx(venue, (tx) => tx.select().from(outgoingMail))).toHaveLength(1);
  expect(await alertsOf(venue, id)).toEqual([]);
  expect(await snapshot()).toEqual(before);
});
it.each(["email failed", "print gave up"] as const)("emails a correction whose %s", async (how) => {
  const app = await emailingApp();
  const id = await refundCorrection(how);
  const path = deliveriesPath(id);
  expect((await send(app, venue.cookie, "GET", path)).json).toMatchObject({
    current: { status: "failed" },
    actions: { email: { designation: "original" } },
  });
  expect(await send(app, venue.cookie, "POST", path, emailTo())).toMatchObject({
    status: 200,
    json: { designation: "original", status: "queued" },
  });
});
it("emails a correction whose email failed again to the same address", async () => {
  const app = await emailingApp();
  const id = await refundCorrection("email failed");
  const path = deliveriesPath(id);
  const { json } = await send(app, venue.cookie, "GET", path);
  expect(json.actions).toMatchObject({ retryOriginal: { medium: "email" } });
  const failedId = (json.current as { id: string }).id;
  expect(
    await send(app, venue.cookie, "POST", `${path}/${failedId}/retry`, {
      requestKey: randomUUID(),
    }),
  ).toMatchObject({ status: 200, json: { designation: "original", status: "queued" } });
});
it.each([
  ["correction", () => refundCorrection(null)],
  [
    "credit",
    async () => (await seedReissuedReceipt(venue, await parked(venue, "Small beer"))).credit.saleId,
  ],
] as const)(
  "emails a %s waiting at a switched-off printer, and prints its original once that email failed",
  async (_, made) => {
    const app = await emailingApp();
    const id = await made();
    await originalPrint(id, "queued");
    const switched = (active: boolean) =>
      venue.db.update(printers).set({ active }).where(eq(printers.id, venue.printerId));
    await switched(false);
    const path = deliveriesPath(id);
    expect((await get(id)).json).toMatchObject({ deliveryTracked: true });
    const offered = await send(app, venue.cookie, "GET", path);
    expect(offered.json.actions).toMatchObject({ email: { designation: "original" } });
    expect((await send(app, venue.cookie, "POST", path, emailTo())).status).toBe(200);
    expect(await alertsOf(venue, id)).toEqual([]);
    const ended = { status: "failed", lastError: "print_job.moved" };
    const printsOf = async () => (await jobs()).prints.filter((job) => job.saleId === id);
    expect(await printsOf()).toMatchObject([ended]);

    await mailEnds(venue, "failed", id);
    await switched(true);
    expect(await alertsOf(venue, id)).toEqual(["failed"]);
    expect((await reprint(id)).status).toBe(200);
    expect(await printsOf()).toMatchObject([ended, { status: "queued", receiptCopy: false }]);
  },
);
it("emails a listed credit of a receipt made a full invoice", async () => {
  const app = await emailingApp();
  const { credit } = await seedReissuedReceipt(venue, await parked(venue, "Small beer"));
  await inTx(venue, (tx) => recordReceiptUndelivered(tx, credit.saleId, venue.operatorId));
  const path = deliveriesPath(credit.saleId);
  expect((await send(app, venue.cookie, "GET", path)).json.actions).toMatchObject({
    email: { designation: "original" },
  });
  expect(await send(app, venue.cookie, "POST", path, emailTo())).toMatchObject({
    status: 200,
    json: { designation: "original", status: "queued" },
  });
  expect(await alertsOf(venue, credit.saleId)).toEqual([]);
});
it.each([
  ["nothing was tried for", () => refundCorrection(null)],
  [
    "is still printing",
    async () => {
      const id = await refundCorrection(null);
      await originalPrint(id, "queued");
      return id;
    },
  ],
  [
    "was listed and then printed",
    async () => {
      const id = await refundCorrection();
      await originalPrint(id, "done");
      return id;
    },
  ],
  [
    "a full invoice replaced",
    async () => {
      const receipt = await projectionInvoice();
      const replacement = await correctiveOf(receipt.id, true);
      const cancelling = await projectionInvoice({ creditsSaleId: receipt.id, total: -1210 });
      const fullInvoice = await projectionInvoice({
        counterpartyTaxId: "B00000000",
        counterpartyLegalName: "Stored recipient",
      });
      await inTx(venue, async (tx) => {
        await recordReceiptUndelivered(tx, replacement.id, venue.operatorId);
        await tx.insert(saleReissues).values({
          originalSaleId: receipt.id,
          creditSaleId: cancelling.id,
          invoiceSaleId: fullInvoice.id,
        });
      });
      return replacement.id;
    },
  ],
])("refuses to email a correction that %s, writing nothing", async (_, made) => {
  const app = await emailingApp();
  const id = await made();
  const before = await venue.db.select().from(invoiceDeliveries);
  expect(await send(app, venue.cookie, "POST", deliveriesPath(id), emailTo())).toMatchObject(
    NOT_EMAILED,
  );
  expect(await venue.db.select().from(invoiceDeliveries)).toEqual(before);
});
it("marks a correction with a recorded delivery or a print that gave up as tracked on the receipt read, and no other", async () => {
  const tracked = async (id: string) => (await get(id)).json.deliveryTracked;
  for (const how of ["listed", "email failed", "print gave up"] as const)
    expect(await tracked(await refundCorrection(how)), how).toBe(true);
  const emailed = await refundCorrection(null);
  await automaticEmail(emailed, "sent");
  expect(await tracked(emailed)).toBe(true);
  const ordinary = await refundCorrection(null);
  expect((await get(ordinary)).json).not.toHaveProperty("deliveryTracked");
  await originalPrint(ordinary, "done");
  expect((await get(ordinary)).json).not.toHaveProperty("deliveryTracked");
  expect((await get(await billlessSale(venue))).json).not.toHaveProperty("deliveryTracked");
  const fullCorrection = await unprintedFullCorrective();
  await inTx(venue, (tx) => recordReceiptUndelivered(tx, fullCorrection.id, venue.operatorId));
  expect((await get(fullCorrection.id)).json).not.toHaveProperty("deliveryTracked");
  for (const patch of [
    { attempts: MAX_DELIVERY_ATTEMPTS - 1 },
    { attempts: MAX_DELIVERY_ATTEMPTS, receiptCopy: true },
  ]) {
    const id = await refundCorrection(null);
    const jobId = await originalPrint(id, "queued");
    await inTx(venue, (tx) =>
      tx
        .update(printJobs)
        .set({ status: "failed", ...patch })
        .where(eq(printJobs.id, jobId)),
    );
    expect((await get(id)).json, JSON.stringify(patch)).not.toHaveProperty("deliveryTracked");
  }
});
it("after Retry of a print that gave up, its delivery status can still be read", async () => {
  const app = await emailingApp();
  const id = await refundCorrection("print gave up");
  const path = `/api/sales/${id}/receipt`;
  const read = async () => ({
    print: await send(app, venue.cookie, "GET", path),
    deliveries: await send(app, venue.cookie, "GET", deliveriesPath(id)),
  });
  const retried = await send(app, venue.cookie, "POST", `${path}/retry`, {});
  expect(retried.status, JSON.stringify(retried.json)).toBe(200);
  expect(await read()).toMatchObject({
    print: { status: 200, json: { status: "queued" } },
    deliveries: { status: 200, json: { actions: { email: null } } },
  });
  await inTx(venue, (tx) =>
    tx
      .update(printJobs)
      .set({ status: "done" })
      .where(and(eq(printJobs.saleId, id), eq(printJobs.status, "queued"))),
  );
  expect(await read()).toMatchObject({
    print: { status: 200, json: { status: "done" } },
    deliveries: { status: 200, json: { originalCompleted: true, actions: { email: null } } },
  });
});
it.each([
  ["refund's correction", "failed", false],
  ["refund's correction", "unknown", true],
  ["refund's correction", "sent", true],
  ["receipt's replacement", "failed", false],
  ["receipt's replacement", "unknown", true],
] as const)(
  "prints a %s first after its automatic email ended %s, as a copy: %s",
  async (document, outcome, copy) => {
    const { id } = await correctiveOf(
      (await projectionInvoice()).id,
      document === "receipt's replacement",
    );
    await automaticEmail(id, outcome);
    expect((await reprint(id)).status).toBe(200);
    const { prints, reprints } = await jobs();
    expect(prints).toEqual([expect.objectContaining({ saleId: id, receiptCopy: copy })]);
    expect(decodeTicket(prints[0]!.payload).includes("DUPLICADO")).toBe(copy);
    expect(reprints).toHaveLength(copy ? 1 : 0);
  },
);
/** The original of `id` gave up on the printer before its email ended as `outcome`; what the reads
 * offer then, and Retry's answer. */
async function retryAfterEmail(id: string, outcome: "failed" | "sent" | "unknown") {
  const jobId = await originalPrint(id, "gave up");
  await automaticEmail(id, outcome);
  const path = `/api/sales/${id}/receipt`;
  const print = await send(venue.app, venue.cookie, "GET", path);
  const deliveries = await send(venue.app, venue.cookie, "GET", deliveriesPath(id));
  const retry = await send(venue.app, venue.cookie, "POST", `${path}/retry`, {});
  const queued = (await jobs()).prints.filter((job) => job.resendOf === jobId);
  return { print, deliveries, retry, queued };
}
it.each(["unknown", "sent"] as const)(
  "neither offers nor allows Retry of a correction's original once its email ended %s, and Print again's copy ends its alert",
  async (outcome) => {
    const id = await refundCorrection(null);
    const { print, deliveries, retry, queued } = await retryAfterEmail(id, outcome);
    expect.soft(print).toMatchObject({ status: 200, json: { status: "failed", canRetry: false } });
    expect
      .soft(deliveries)
      .toMatchObject({ status: 200, json: { actions: { retryOriginal: null } } });
    expect.soft(retry).toMatchObject({ status: 409, json: { code: "print_job.not_resendable" } });
    expect(queued).toEqual([]);
    expect(await alertsOf(venue, id)).toEqual(outcome === "unknown" ? ["uncertain"] : []);

    expect((await reprint(id)).status).toBe(200);
    const copy = (await jobs()).prints.at(-1)!;
    expect(copy).toMatchObject({ saleId: id, receiptCopy: true, status: "queued" });
    expect(decodeTicket(copy.payload).includes("DUPLICADO")).toBe(true);
    await inTx(venue, (tx) =>
      tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, copy.id)),
    );
    expect(await alertsOf(venue, id)).toEqual([]);
  },
);
it.each([
  ["a correction whose email failed", () => refundCorrection(null), "failed"],
  [
    "a full invoice whose email ended unknown",
    async () => (await unprintedFullCorrective()).id,
    "unknown",
  ],
] as const)("offers Retry of %s, and it prints the original", async (_, made, outcome) => {
  const id = await made();
  const { print, deliveries, retry, queued } = await retryAfterEmail(id, outcome);
  expect(print).toMatchObject({ status: 200, json: { status: "failed", canRetry: true } });
  expect(deliveries.json.actions).toMatchObject({ retryOriginal: { medium: "receipt" } });
  expect(retry.status, JSON.stringify(retry.json)).toBe(200);
  expect(queued).toEqual([expect.objectContaining({ saleId: id, receiptCopy: false })]);
  expect(decodeTicket(queued[0]!.payload).includes("DUPLICADO")).toBe(false);
});
it("refuses Reprint of an unlisted full invoice whose email failed, as its delivery print sends the original", async () => {
  const { id } = await projectionInvoice({
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Stored recipient",
    counterpartyCountryCode: "ES",
    counterpartyAddress: "Stored address",
  });
  await automaticEmail(id, "failed");
  expect((await get(id)).json).toMatchObject({ invoiceType: "F1" });
  expect(await reprint(id)).toMatchObject({
    status: 409,
    json: { code: "invoice_delivery.receipt_invalid" },
  });
  expect((await jobs()).prints).toEqual([]);

  const profileId = await profile();
  await inTx(venue, (tx) =>
    listInvoicePrinter(tx, { profileId, printerId: venue.printerId, isDefault: true }),
  );
  const request = { medium: "print", requestKey: randomUUID(), printerId: venue.printerId };
  expect(await send(venue.app, venue.cookie, "POST", deliveriesPath(id), request)).toMatchObject({
    status: 200,
    json: { designation: "original" },
  });
});
it("prints a full invoice's original after an email of it ended unknown", async () => {
  const { fullInvoice } = await seedReissuedReceipt(venue, await parked(venue, "Small beer"));
  await automaticEmail(fullInvoice.saleId, "unknown");
  expect((await reprint(fullInvoice.saleId)).status).toBe(200);
  expect((await jobs()).prints).toContainEqual(
    expect.objectContaining({ saleId: fullInvoice.saleId, receiptCopy: false }),
  );
});
it("refuses to resend a full invoice's out-of-date original once an earlier email arrived late", async () => {
  const sale = await projectionInvoice({
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Stored recipient",
    counterpartyCountryCode: "ES",
    counterpartyAddress: "Stored address",
  });
  const profileId = await profile();
  await inTx(venue, (tx) =>
    listInvoicePrinter(tx, { profileId, printerId: venue.printerId, isDefault: true }),
  );
  const now = new Date();
  const email = await inTx(venue, async (tx) => {
    const delivery = await reserveInvoiceDelivery(tx, sale.id, {
      medium: "email",
      requestKey: randomUUID(),
      personId: venue.operatorId,
      recipient: "customer@example.test",
    });
    await startInvoiceEmail(tx, delivery.id);
    await abandonInvoiceEmail(tx, delivery.id, now);
    return delivery;
  });
  const printed = await send(venue.app, venue.cookie, "POST", `/api/sales/${sale.id}/deliveries`, {
    medium: "print",
    requestKey: randomUUID(),
    printerId: venue.printerId,
  });
  expect(printed.status, JSON.stringify(printed.json)).toBe(200);
  const job = (await jobs()).prints.at(-1)!;
  await inTx(venue, async (tx) => {
    await tx
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS, lastError: RECEIPT_OUT_OF_DATE })
      .where(eq(printJobs.id, job.id));
    await settleInvoiceEmail(tx, email, 1, { status: "sent" }, now);
  });
  const deliveries = () =>
    inTx(venue, (tx) =>
      tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, sale.id)),
    );
  const before = { deliveries: await deliveries(), prints: (await jobs()).prints };
  expect(before.deliveries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: email.id, status: "sent", designation: "original" }),
      expect.objectContaining({ printJobId: job.id, status: "queued", designation: "original" }),
    ]),
  );

  await expect(
    inTx(venue, (tx) =>
      resendInvoicePrintJob(
        tx,
        saleReceiptLayout(venue.backend, venue.cfg),
        job.id,
        venue.operatorId,
      ),
    ),
  ).rejects.toMatchObject({ code: "print_job.not_resendable" });
  expect({ deliveries: await deliveries(), prints: (await jobs()).prints }).toEqual(before);
});

/**
 * A full invoice whose receipt original waits on the venue printer for a synthetic agent; with
 * `emailUnknown`, an earlier email of it was handed over and its outcome is unknown.
 */
async function waitingReceiptOriginal(emailUnknown: boolean) {
  const sale = await projectionInvoice({
    issuedAt: new Date(Date.now() - 11 * 60_000).toISOString(),
    counterpartyTaxId: "B00000000",
    counterpartyLegalName: "Stored recipient",
    counterpartyCountryCode: "ES",
    counterpartyAddress: "Stored address",
  });
  const profileId = await profile();
  const { agent, email } = await inTx(venue, async (tx) => {
    await listInvoicePrinter(tx, { profileId, printerId: venue.printerId, isDefault: true });
    await tx
      .update(printers)
      .set({ transport: "network_tcp", host: "receipt.test", pollId: null, hasCashDrawer: false })
      .where(eq(printers.id, venue.printerId));
    const [agent] = await tx
      .insert(printAgents)
      .values({ name: "Synthetic agent", tokenHash: "scrypt$fixture" })
      .returning();
    if (!emailUnknown) return { agent: agent!, email: undefined };
    const email = await reserveInvoiceDelivery(tx, sale.id, {
      medium: "email",
      requestKey: randomUUID(),
      personId: venue.operatorId,
      recipient: "customer@example.test",
    });
    await startInvoiceEmail(tx, email.id);
    await abandonInvoiceEmail(tx, email.id, new Date());
    return { agent: agent!, email };
  });
  const printed = await send(venue.app, venue.cookie, "POST", `/api/sales/${sale.id}/deliveries`, {
    medium: "print",
    requestKey: randomUUID(),
    printerId: venue.printerId,
  });
  expect(printed.status, JSON.stringify(printed.json)).toBe(200);
  const job = (await jobs()).prints.find(
    (row) => row.saleId === sale.id && row.kind === "document",
  )!;
  const settleEmail = () =>
    inTx(venue, (tx) => settleInvoiceEmail(tx, email!, 1, { status: "sent" }, new Date()));
  const giveUp = () =>
    inTx(venue, (tx) =>
      tx
        .update(printJobs)
        .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS, lastError: RECEIPT_OUT_OF_DATE })
        .where(eq(printJobs.id, job.id)),
    );
  /** Claims what the agent is given and reports each printed; answers what was printed. */
  const printAll = async () => {
    const claimed = await inTx(venue, (tx) =>
      claimInvoicePrintJobs(tx, agent.id, { visibleKeys: [], printerId: venue.printerId }),
    );
    for (const row of claimed) {
      await inTx(venue, (tx) =>
        reportInvoicePrintJob(tx, {
          agentId: agent.id,
          jobId: row.id,
          outcome: { status: "done" },
        }),
      );
    }
    return claimed.map((row) => ({
      id: row.id,
      duplicate: decodeTicket(row.payload).includes("DUPLICADO"),
    }));
  };
  const sentOriginals = async () =>
    (await venue.db.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, sale.id)))
      .filter((row) => row.status === "sent" && row.designation === "original")
      .map((row) => row.medium);
  return { sale, job, settleEmail, giveUp, printAll, sentOriginals };
}
it("prints no second original when an earlier email arrives after a resend and before the printer takes it", async () => {
  const waiting = await waitingReceiptOriginal(true);
  await waiting.giveUp();
  const resent = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/sales/${waiting.sale.id}/receipt/retry`,
    {},
  );
  expect(resent, JSON.stringify(resent.json)).toMatchObject({
    status: 409,
    json: { code: "print_job.not_resendable" },
  });
  expect((await jobs()).prints.filter((row) => row.saleId === waiting.sale.id)).toEqual([
    expect.objectContaining({ id: waiting.job.id, status: "failed" }),
  ]);
  await waiting.settleEmail();
  const printed = await waiting.printAll();

  expect(printed.filter((row) => !row.duplicate)).toEqual([]);
  expect(await waiting.sentOriginals()).toEqual(["email"]);
});
it("a resend of a receipt original given up as out of date carries its waiting delivery and prints once", async () => {
  const waiting = await waitingReceiptOriginal(false);
  await waiting.giveUp();
  const resent = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/sales/${waiting.sale.id}/receipt/retry`,
    {},
  );
  expect(resent.status, JSON.stringify(resent.json)).toBe(200);
  const jobId = resent.json.jobId as string;
  await expect(
    inTx(venue, (tx) =>
      reserveInvoiceDelivery(tx, waiting.sale.id, {
        medium: "email",
        requestKey: randomUUID(),
        personId: venue.operatorId,
        recipient: "customer@example.test",
      }),
    ),
  ).rejects.toMatchObject({ code: "invoice_delivery.active" });

  expect(await waiting.printAll()).toEqual([{ id: jobId, duplicate: false }]);
  expect(await waiting.printAll()).toEqual([]);
  expect(
    await venue.db
      .select({ printJobId: invoiceDeliveries.printJobId, status: invoiceDeliveries.status })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, waiting.sale.id)),
  ).toEqual([{ printJobId: jobId, status: "sent" }]);
  expect(await waiting.sentOriginals()).toEqual(["receipt"]);
});

// A445 D3a: Find a bill's reprint of a ticket whose free item holds its share of the price paid
// shows the dishes as sold, with the comp beneath the free one.
async function counterBillWithFreeBeer(takeaway: boolean): Promise<string> {
  const ids = new Map(
    venue.db
      .all<{ id: string; name: string }>(sql`select id, name from products`)
      .map((row) => [row.name, row.id]),
  );
  if (takeaway) {
    for (const [name, rate] of [
      ["House salad", "4.00"],
      ["Small beer", "21.00"],
    ] as const) {
      await inTx(venue, (tx) => setTakeawayVatRate(tx, ids.get(name)!, rate));
    }
  }
  const id = await parked(venue, "House salad", "Small beer");
  if (takeaway) {
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, id)),
    );
  }
  await seedGivenAwayLine(venue, id, 2);
  const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
  await placeOrder({ ...deps, admission: testTradingAdmission() }, venue.cfg, id, venue.operatorId);
  await issueOrderInvoice(
    { ...deps, admission: testTradingAdmission() },
    venue.cfg,
    id,
    venue.operatorId,
  );
  return (await saleOf(id)).id;
}
const sold = (answer: { json: unknown }) =>
  (answer.json as unknown as TillSaleResult).lines.map((line) => ({
    gross: line.gross,
    listGross: line.listGross,
    adjustments: line.adjustments?.map(({ kind, amount }) => ({ kind, amount })),
  }));

it("reprints a takeaway ticket's free item and the dish beside it as sold, with the comp", async () => {
  const answer = await get(await counterBillWithFreeBeer(true));
  expect(answer.status).toBe(200);
  // Filed: salad 9.60 at 4% and small beer 2.40 at 21%, shared 12 : 3 of the €12.00 paid.
  expect(sold(answer)).toEqual([
    { gross: "9.60", listGross: "12.00", adjustments: undefined },
    { gross: "2.40", listGross: "3.00", adjustments: [{ kind: "comp", amount: "3.00" }] },
  ]);
});

it("reprints a comped ticket eaten here with its comp", async () => {
  const answer = await get(await counterBillWithFreeBeer(false));
  expect(answer.status).toBe(200);
  expect(sold(answer)).toEqual([
    { gross: "12.00", listGross: undefined, adjustments: undefined },
    { gross: "0.00", listGross: "3.00", adjustments: [{ kind: "comp", amount: "3.00" }] },
  ]);
});

describe("a receipt whose original is stuck at a printer", () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const setJob = (id: string, values: Partial<typeof printJobs.$inferInsert>) =>
    inTx(venue, (tx) => tx.update(printJobs).set(values).where(eq(printJobs.id, id)));
  const switched = (active: boolean) =>
    inTx(venue, (tx) =>
      tx.update(printers).set({ active }).where(eq(printers.id, venue.printerId)),
    );
  const at = (printerId: string) => (printerId === venue.printerId ? "old" : "bar");
  /** Each paper as its printer, its state and, as printed on it, whether it is a copy. */
  const papersOf = async (saleId: string) =>
    (await jobs()).prints
      .filter((job) => job.saleId === saleId)
      .map(({ printerId, status, payload, receiptCopy }) => {
        // `originalPrint` queues a single byte, which is no ticket.
        const marked = payload!.length > 1 && decodeTicket(payload).includes("DUPLICADO");
        expect(marked).toBe(receiptCopy);
        return `${at(printerId)} ${status} ${marked ? "DUPLICADO" : "original"}`;
      });
  const MOVED = ["old failed original", "bar queued original"];
  const readState = async (saleId: string) =>
    (await send(venue.app, venue.cookie, "GET", deliveriesPath(saleId))).json;

  async function paidBill() {
    const order = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, order, "3.00")).status).toBe(200);
    return (await saleOf(order)).id;
  }
  async function guestsOwn() {
    const { tabId } = await seatedWith(venue, "House salad", TORTE);
    await payPart(venue, tabId, { cash: "12.00" }, { ownReceipt: true });
    return (await inTx(venue, (tx) => tx.select().from(billAdvances)))[0]!.advanceSaleId;
  }
  const reissued = async () => seedReissuedReceipt(venue, await parked(venue, "Small beer"));

  /** The sale, its original asked for minutes ago at the device's own printer and not collected,
   * and Print again on another printer the device may use. */
  async function stuck(made: () => Promise<string> = guestsOwn, minutes = 2) {
    const bar = await listedReceiptPrinter();
    const saleId = await made();
    const printed = (await jobs()).prints.find((job) => job.saleId === saleId);
    const jobId = printed?.id ?? (await originalPrint(saleId, "queued"));
    await setJob(jobId, { createdAt: minutesAgo(minutes) });
    const press = async () => (await reprint(saleId, { printerId: bar })).status;
    return { bar, saleId, jobId, press };
  }

  /** What the till reads of the receipt when the box can send email, and the press that emails it. */
  async function offeredEmail(saleId: string) {
    const app = await emailingApp();
    const call = (method: "GET" | "POST", body?: unknown) =>
      send(app, venue.cookie, method, deliveriesPath(saleId), body);
    const state = (await call("GET")).json as {
      stuckPrinterId?: string;
      undelivered?: boolean;
      actions?: { email: { designation: string } | null };
    };
    const offered = state.actions?.email?.designation === "original";
    return { state, offered, send: () => call("POST", emailTo()) };
  }

  it.each([
    ["a bill's receipt", paidBill],
    ["a guest's own receipt", guestsOwn],
    ["a correction", () => refundCorrection(null)],
    ["a credit", async () => (await reissued()).credit.saleId],
  ])("moves %s to the chosen printer once, filing nothing", async (_, made) => {
    const { saleId, press } = await stuck(made);
    const filed = async () => ({
      ...(await snapshot()),
      series: await inTx(venue, (tx) => tx.select().from(invoiceSeries).orderBy(invoiceSeries.id)),
      drawers: (await jobs()).drawers,
    });
    const before = await filed();
    expect(await press()).toBe(200);
    expect(await papersOf(saleId)).toEqual(MOVED);
    expect(await press()).toBe(200);
    expect(await papersOf(saleId)).toEqual([...MOVED, "bar queued DUPLICADO"]);
    expect(await filed()).toEqual(before);
  });

  it.each(["before", "after"])(
    "never prints at the old printer, switched on just %s the press",
    async (when) => {
      const { bar, saleId, press } = await stuck();
      // No agent claims from the venue's own cloud_poll printer.
      const claimable = { transport: "network_tcp", host: "10.0.8.2", pollId: null } as const;
      await inTx(venue, (tx) =>
        tx.update(printers).set(claimable).where(eq(printers.id, venue.printerId)),
      );
      await switched(false);
      expect(await readState(saleId)).toMatchObject({ undelivered: true });
      if (when === "before") await switched(true);
      expect(await press()).toBe(200);
      if (when === "after") await switched(true);
      const [agent] = await inTx(venue, (tx) =>
        tx.insert(printAgents).values({ name: "Agent", tokenHash: "x" }).returning(),
      );
      for (const printerId of [venue.printerId, bar])
        await inTx(venue, (tx) =>
          claimInvoicePrintJobs(tx, agent!.id, { visibleKeys: [], printerId }),
        );
      expect(await papersOf(saleId)).toEqual(["old failed original", "bar printing original"]);
    },
  );

  it("still reads how a guest's own receipt goes out once its original has moved", async () => {
    const { saleId, press } = await stuck();
    expect(await press()).toBe(200);
    const read = (path: string) => send(venue.app, venue.cookie, "GET", path);
    const state = await read(deliveriesPath(saleId));
    expect(state).toMatchObject({ status: 200, json: { current: { status: "queued" } } });
    expect(state.json).not.toHaveProperty("undelivered");
    expect(await read(`/api/sales/${saleId}/receipt`)).toMatchObject({
      status: 200,
      json: { status: "queued" },
    });
  });

  it("does not retry a guest's own receipt that gave up once a full invoice has replaced it", async () => {
    const { saleId, jobId } = await stuck();
    await setJob(jobId, { status: "failed", attempts: MAX_DELIVERY_ATTEMPTS });
    const path = `/api/sales/${saleId}/receipt`;
    const credit = await projectionInvoice({ creditsSaleId: saleId, total: -1200 });
    const invoice = await projectionInvoice({
      counterpartyTaxId: "B00000000",
      counterpartyLegalName: "Stored recipient",
    });
    const reissue = { originalSaleId: saleId, creditSaleId: credit.id, invoiceSaleId: invoice.id };
    await inTx(venue, (tx) => tx.insert(saleReissues).values(reissue));
    expect(await send(venue.app, venue.cookie, "POST", `${path}/retry`, {})).toMatchObject({
      status: 409,
      json: { code: "print_job.not_resendable" },
    });
    expect(await papersOf(saleId)).toEqual(["old failed original"]);
  });

  it("prints one original when Print is pressed three times at once", async () => {
    const { saleId, press } = await stuck();
    expect(await Promise.all([press(), press(), press()])).toEqual([200, 200, 200]);
    const copy = "bar queued DUPLICADO";
    expect(await papersOf(saleId)).toEqual([...MOVED, copy, copy]);
  });

  it.each([
    ["is being printed", { status: "printing", claimedAt: minutesAgo(0) }, 2, guestsOwn],
    ["was queued just now", { status: "queued" }, 0, guestsOwn],
    ["failed once at a printer that is on", { status: "failed", attempts: 1 }, 2, guestsOwn],
    [
      "a full invoice has replaced",
      { status: "queued" },
      2,
      async () => (await reissued()).receipt.saleId,
    ],
  ] as const)("prints a copy of one that %s, ending nothing", async (_, values, minutes, made) => {
    const { saleId, jobId, press } = await stuck(made, minutes);
    await setJob(jobId, values);
    expect(await press()).toBe(200);
    expect(await papersOf(saleId)).toEqual([
      `old ${values.status} original`,
      "bar queued DUPLICADO",
    ]);
  });

  describe.each(["off", "on"])("at a printer switched %s", (power) => {
    it.each([
      "could_not_connect",
      "connection_refused",
      "stopped_answering",
      "delivery_failed",
    ] as const)("moves the original after %s", async (reason) => {
      const { saleId, jobId, press } = await stuck();
      await setJob(jobId, {
        status: "failed",
        attempts: 1,
        lastDeliveryFailure: `print_job.${reason}`,
        lastDeliveryFailureAt: minutesAgo(1),
      });
      await switched(power === "on");
      const email = await offeredEmail(saleId);
      expect(email.state.stuckPrinterId).toBe(venue.printerId);
      expect(email.state.undelivered).toBe(true);
      expect(email.offered).toBe(true);
      expect(await press()).toBe(200);
      expect(await papersOf(saleId)).toEqual(MOVED);
    });
  });

  const agentPrinter = () =>
    inTx(venue, (tx) =>
      tx
        .update(printers)
        .set({ transport: "network_tcp", host: "10.0.8.2", pollId: null })
        .where(eq(printers.id, venue.printerId)),
    );
  const triedAs = (agentId: string, reason: string) =>
    printNextJob(venue, agentId, venue.printerId, () => ({
      status: "failed",
      error: `print_job.${reason}`,
    }));
  const aMinutePasses = () =>
    inTx(venue, (tx) => tx.update(printJobs).set({ createdAt: minutesAgo(2) }));
  const retryOriginal = async (saleId: string) => {
    const path = `/api/sales/${saleId}/receipt/retry`;
    expect((await send(venue.app, venue.cookie, "POST", path, {})).status).toBe(200);
  };
  const AGAIN = [
    ["Retry original", retryOriginal],
    [
      "the box's own round",
      async () => {
        const layOut = saleReceiptLayout(venue.backend, venue.cfg);
        const later = new Date(Date.now() + 20 * 60_000);
        const { nodeId } = venue.cfg;
        const { resent } = await startFreshRounds(venue.db, layOut, nodeId, later, () => {});
        expect(resent).toHaveLength(1);
      },
    ],
  ] as const;

  describe.each(AGAIN)("given up and sent again by %s", (_, again) => {
    describe.each(["on, and nobody collects", "off"])("its printer %s", (power) => {
      it.each([
        ["only the fifth try stopped halfway", "could_not_connect", "stopped_answering"],
        ["an earlier try stopped halfway", "stopped_answering", "could_not_connect"],
        ["no try connected", "could_not_connect", "connection_refused"],
      ] as const)("moves or emails the original when %s", async (_, fourth, fifth) => {
        const { saleId, jobId, press } = await stuck();
        await agentPrinter();
        await setJob(jobId, {
          status: "failed",
          attempts: 4,
          claimedAt: minutesAgo(1),
          lastDeliveryFailure: `print_job.${fourth}`,
          lastDeliveryFailureAt: minutesAgo(1),
        });
        expect(await triedAs(await addPrintAgent(venue), fifth)).toBe(jobId);
        await again(saleId);
        await aMinutePasses();
        await switched(power !== "off");

        const email = await offeredEmail(saleId);
        expect(email.offered).toBe(true);
        expect(await press()).toBe(200);
        expect(await papersOf(saleId)).toEqual(["old failed original", ...MOVED]);
      });
    });
  });

  it.each([
    ["stopped halfway", "off", "stopped_answering"],
    ["stopped halfway", "on", "stopped_answering"],
    ["did not connect", "off", "could_not_connect"],
    ["did not connect", "on", "could_not_connect"],
  ] as const)(
    "after Retry of a full invoice that %s, its printer %s, emails the original",
    async (_, power, reason) => {
      const app = await emailingApp();
      await agentPrinter();
      const { saleId } = (await reissued()).fullInvoice;
      const profileId = await profile();
      const { printerId } = venue;
      await inTx(venue, (tx) => listInvoicePrinter(tx, { profileId, printerId, isDefault: true }));
      const print = { medium: "print", printerId, requestKey: randomUUID() };
      const path = deliveriesPath(saleId);
      expect((await send(app, venue.cookie, "POST", path, print)).status).toBe(200);
      await triedAs(await addPrintAgent(venue), reason);
      await retryOriginal(saleId);
      await aMinutePasses();
      await switched(power === "on");

      const email = await offeredEmail(saleId);
      expect(email.offered).toBe(true);
      expect(await email.send()).toMatchObject({ status: 200, json: { designation: "original" } });
      expect(await papersOf(saleId)).toEqual(["old failed original", "old failed original"]);
    },
  );

  it.each(["queued", "done"] as const)(
    "moves the original though a copy at the old printer is %s",
    async (status) => {
      const { saleId, jobId, press } = await stuck(guestsOwn, 0);
      expect((await reprint(saleId)).status).toBe(200);
      await setJob((await jobs()).prints.at(-1)!.id, { status });
      await setJob(jobId, { createdAt: minutesAgo(2) });
      expect(await press()).toBe(200);
      expect(await papersOf(saleId)).toEqual([MOVED[0], `old ${status} DUPLICADO`, MOVED[1]]);
    },
  );

  it("leaves one original when an email is asked for afterwards", async () => {
    const app = await emailingApp();
    const { saleId, press } = await stuck();
    expect(await press()).toBe(200);
    const email = () => send(app, venue.cookie, "POST", deliveriesPath(saleId), emailTo());
    expect(await email()).toMatchObject(NOT_EMAILED);
    await setJob((await jobs()).prints.at(-1)!.id, { createdAt: minutesAgo(2) });
    expect((await email()).json).toMatchObject({ designation: "original", status: "queued" });
    expect((await get(saleId)).json).toMatchObject({ deliveryTracked: true });
    expect(await readState(saleId)).toMatchObject({
      current: { medium: "email", status: "queued" },
    });
    expect(await papersOf(saleId)).toEqual([MOVED[0], "bar failed original"]);
  });

  it.each([
    ["is queued", "on", { status: "queued" }],
    ["failed once, at a printer switched off", "off", { status: "failed", attempts: 1 }],
  ] as const)(
    "names the stuck printer when the email failed and the print %s, and moves it",
    async (_, power, values) => {
      const { saleId, jobId, press } = await stuck(() => refundCorrection("email failed"));
      await setJob(jobId, values);
      await switched(power === "on");
      expect(await readState(saleId)).toMatchObject({
        current: { medium: "email", status: "failed" },
        undelivered: true,
        originalPrinterId: null,
        stuckPrinterId: venue.printerId,
      });
      expect(await press()).toBe(200);
      expect(await papersOf(saleId)).toEqual(MOVED);
    },
  );
});
