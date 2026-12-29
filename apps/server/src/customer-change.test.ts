import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  deviceProfiles,
  devices,
  floorZones,
  invoiceDeliveries,
  outgoingMail,
  sales,
  taxpayer,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { correctiveRecipientsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { createPinThrottle, loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import {
  createDepartment,
  createServiceZone,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import type { Hono } from "hono";
import { readBillEditState } from "./bill-editing.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { settleInvoiceEmail, startInvoiceEmail } from "./invoice-delivery.js";
import { invoiceMail } from "./invoice-mail.js";
import type { InvoiceDeliveryAttempt } from "./invoice-delivery-status.js";
import { runMailPass, type MailTransport } from "./mail-sender.js";
import { VENUE_SERVICE } from "./modules.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import { withEmailFailure } from "./unsent-email-cause.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { reopeningsOf } from "./testing/bill-reopenings.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { correctCustomer, replaceRefused } from "./testing/customer-fix.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import {
  fiscalRecordCount,
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { printed } from "./testing/split-after-print-fixture.js";
import {
  openedCorrection,
  previewedSplit,
  adminSessionOf,
  seedFullInvoiceCorrection,
} from "./testing/invoice-correction.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { SESSION_COOKIE } from "./till-session.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { changeThenPress } from "./testing/exactly-paid-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { TradingAdmission } from "./trading-admission.js";

let venue: BillVenue;
let adminCookie: string;
let officeId: string;
let mailApp: Hono;
/** A till of its own, its operator signed in, whose profile serves only a zone where no test sells. */
let zonedTill: string;

const HARBOUR = {
  taxId: fixture.CUSTOMER_TAX_ID,
  legalName: "Harbour Foods",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      adminCookie = await fixture.adminTillCookie(tx, venue);
      officeId = await insertA4Printer(tx, { name: "Office", host: "10.0.0.9" });
      await fixture.setReceiptContact(tx, "dining@example.test");
      for (const profile of await tx.select().from(deviceProfiles))
        await tx
          .update(deviceProfiles)
          .set({ capabilities: [...(profile.capabilities as string[]), "print-receipt"] })
          .where(eq(deviceProfiles.id, profile.id));
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId, receipt: devices.receiptPrinterId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId));
      await setPrinterListsForTest(tx, device!.profileId, {
        invoice: { ids: [officeId, device!.receipt!], defaultId: null },
      });
    });
    mailApp = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
    const profileId = await withTransaction(db, async (tx) => {
      const department = await createDepartment(tx, { name: "Interior" });
      const zone = await createServiceZone(tx, { name: "Interior", departmentId: department.id });
      const [profile] = await seedDeviceProfiles(tx, {
        name: "Zoned till",
        formFactor: "pos",
        capabilities: [...BASIC_ACTIONS],
      });
      const [policy] = await tx
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, zone.id));
      await setProfileServiceAccess(tx, profile!.id, {
        departmentId: policy!.departmentId,
        allowedZoneIds: [zone.id],
        startingZoneId: zone.id,
      });
      return profile!.id;
    });
    const zoned = await enrolDeviceForTest(db, venue.cfg, { name: "Zoned till", profileId });
    const session = await withTransaction(db, (tx) =>
      loginWithPin(tx, { deviceId: zoned.deviceId, personId: venue.adminId, pin: "1234" }),
    );
    zonedTill = `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${zoned.deviceId}.${zoned.token}`;
  },
});

const settled = settledBillSteps(() => venue);

const read = (saleId: string, cookie = adminCookie) =>
  send(venue.app, cookie, "GET", `/api/transactions/${saleId}/customer-change`);

const change = (
  saleId: string,
  body: Record<string, unknown>,
  { app = venue.app, cookie = adminCookie }: { app?: Hono; cookie?: string } = {},
) => fixture.pressChange(app, cookie, `/api/transactions/${saleId}/customer-change`, body);

const renamed = (legalName: string) => ({
  submissionId: randomUUID(),
  recipient: { ...HARBOUR, legalName },
});

const receiptPrinterId = () =>
  venue.db.all<{ id: string }>(
    sql`select receipt_printer_id as id from devices where id = ${venue.deviceId}`,
  )[0]!.id;

const saleCount = async () => (await venue.db.select({ id: sales.id }).from(sales)).length;

const deliveriesOf = (saleId: string) =>
  venue.db
    .select({
      medium: invoiceDeliveries.medium,
      recipient: invoiceDeliveries.recipient,
      printerId: invoiceDeliveries.printerId,
    })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));

/** Mail job passes, `send` answering for the box's SMTP server (the real sender, to a closed local
 * port, when absent), until `deliveryId` leaves `queued`; the status it ends with. */
async function mailUntilEnded(deliveryId: string, send?: MailTransport) {
  for (let pass = 0; pass < 20; pass++) {
    const [row] = await venue.db
      .select({ status: invoiceDeliveries.status })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.id, deliveryId));
    if (row!.status !== "queued") return row!.status;
    await runMailPass({
      db: venue.db,
      owners: [
        invoiceMail({
          db: venue.db,
          readDocument: async () => ({}) as ReceiptDocumentInput,
          render: async () => ({ subject: "Invoice", text: "Invoice attached" }),
        }),
      ],
      now: () => new Date(),
      isPrimary: () => true,
      signal: new AbortController().signal,
      resolveDelivery: async () => ({
        mode: "smtp",
        smtp: { url: "smtp://127.0.0.1:1", from: "sender@example.test" },
      }),
      log: () => {},
      ...(send && { send }),
    });
  }
  throw new Error(`delivery ${deliveryId} stayed queued`);
}

/** The one corrective `saleId` holds. */
async function onlyCorrectiveOf(saleId: string): Promise<string> {
  const rows = await venue.db
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.correctsSaleId, saleId));
  expect(rows).toHaveLength(1);
  return rows[0]!.id;
}

/** A full invoice printed on a bill nobody has paid; its sale. */
async function printedUnpaidInvoice(): Promise<string> {
  const party = await seatedWith(venue, "Steak");
  await fixture.chooseFullInvoice(venue, party.tabId);
  venue.db.run(
    sql`update working_orders set invoice_delivery = ${JSON.stringify({
      medium: "receipt",
      printerId: receiptPrinterId(),
    })} where id = ${party.tabId}`,
  );
  await printed(venue, party);
  return fixture.saleOf(venue, party.tabId);
}

/** A paid full invoice naming `recipient`; its sale. */
async function paidInvoiceFor(recipient: Record<string, unknown>): Promise<string> {
  const billId = await tabWith(venue, "Steak", "House salad");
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
      recipient,
    },
  );
  expect(chosen.status, JSON.stringify(chosen.json)).toBe(200);
  await fixture.payPart(venue, billId, { cash: "37.00" });
  return fixture.saleOf(venue, billId);
}

/** Gives `amount` back in cash as goodwill on the full invoice `saleId`; one crediting it to zero
 * files a correction by differences. */
async function goodwillBack(saleId: string, amount: string): Promise<void> {
  const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
  const body = await fixture.giveBackBody(
    venue,
    adminCookie,
    saleId,
    fixture.ask("goodwill", amount),
    reason!.id,
  );
  const given = await send(
    venue.app,
    adminCookie,
    "POST",
    `/api/transactions/${saleId}/give-back`,
    body,
  );
  expect(given.status, JSON.stringify(given.json)).toBe(200);
}

describe("GET /api/transactions/:saleId/customer-change", () => {
  it("offers a paid full invoice with its latest version's customer and number", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });

    const first = await read(saleId);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({
      customer: HARBOUR,
      latestNumber: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(saleId))),
      offered: true,
      delivery: { printers: expect.arrayContaining([expect.objectContaining({ id: officeId })]) },
    });
    expect(first.json.refusal).toBeUndefined();

    const fixedId = await correctCustomer(
      { ...venue, adminId: venue.adminId, deviceId: venue.deviceId },
      saleId,
      { taxId: HARBOUR.taxId, legalName: "Harbour Foods Ltd", countryCode: "ES" },
      "4 Quay Street, 28013 Madrid, Madrid",
    );
    expect((await read(saleId)).json).toMatchObject({
      customer: {
        ...HARBOUR,
        legalName: "Harbour Foods Ltd",
        address: "4 Quay Street, 28013 Madrid, Madrid",
      },
      latestNumber: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(fixedId))),
      offered: true,
    });
  });

  it("answers an unknown sale as not found", async () => {
    const unknown = randomUUID();
    expect(await read(unknown)).toEqual({
      status: 404,
      json: { code: "sale.not_found", params: { saleId: unknown } },
    });
  });

  it("does not offer a receipt, a corrective or a full invoice standing at zero", async () => {
    const receiptBill = await tabWith(venue, "Steak");
    await fixture.payPart(venue, receiptBill, { cash: "25.00" });
    const receipt = await read(await fixture.saleOf(venue, receiptBill));
    expect(receipt.status, JSON.stringify(receipt.json)).toBe(200);
    expect(receipt.json).toMatchObject({ customer: null, offered: false });

    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const fixedId = await correctCustomer(
      { ...venue, adminId: venue.adminId, deviceId: venue.deviceId },
      saleId,
      { taxId: HARBOUR.taxId, legalName: "Harbour Foods Ltd", countryCode: "ES" },
      HARBOUR.address,
    );
    expect((await read(fixedId)).json).toMatchObject({ offered: false });

    const zero = await fixture.fullInvoice(venue, { cash: "37.00" });
    await goodwillBack(zero.saleId, "37.00");
    // Credited to zero by differences: the write would move it, and refuses as nothing is left.
    expect((await read(zero.saleId)).json).toMatchObject({
      customer: HARBOUR,
      offered: false,
      refusal: { code: "sale.reissue_not_admitted" },
    });
    const before = await saleCount();
    expect(await change(zero.saleId, renamed("Harbour Foods Ltd"))).toEqual({
      status: 409,
      json: {
        code: "sale.reissue_not_admitted",
        params: { saleId: zero.saleId, reason: "nothing_left" },
      },
    });
    expect(await saleCount()).toBe(before);
  });

  it("offers a change once a correction by differences is filed, which the write files as a move", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await seedFullInvoiceCorrection(venue, brandSaleId(saleId), "1.10", {
      sessionId: await adminSessionOf(venue),
    });

    const shown = await read(saleId);
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json).toMatchObject({ customer: HARBOUR, offered: true });
    expect(shown.json.refusal).toBeUndefined();
    const before = await saleCount();
    const moved = await change(saleId, renamed("Harbour Foods Ltd"));
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    expect(moved.json).toMatchObject({
      kind: "reissued",
      corrective: { customer: HARBOUR.legalName },
      invoice: { customer: "Harbour Foods Ltd" },
    });
    expect(await saleCount()).toBe(before + 2);
  });

  it("says a press keeping the customer moves the invoice exactly when the write would", async () => {
    const plain = await fixture.fullInvoice(venue, { cash: "37.00" });
    const differences = await fixture.fullInvoice(venue, { cash: "37.00" });
    await seedFullInvoiceCorrection(venue, brandSaleId(differences.saleId), "1.10", {
      sessionId: await adminSessionOf(venue),
    });

    expect((await read(plain.saleId)).json).toMatchObject({ offered: true, alwaysMoves: false });
    expect((await read(differences.saleId)).json).toMatchObject({
      offered: true,
      alwaysMoves: true,
    });
    const kept = await change(plain.saleId, renamed("Harbour Foods Ltd"));
    const moved = await change(differences.saleId, renamed("Harbour Foods Ltd"));
    expect(kept.json).toMatchObject({ kind: "details" });
    expect(moved.json).toMatchObject({ kind: "reissued" });
  });

  it("does not offer a change, by details or by a move, with no registered business address", async () => {
    const plain = await fixture.fullInvoice(venue, { cash: "37.00" });
    const differences = await fixture.fullInvoice(venue, { cash: "37.00" });
    await seedFullInvoiceCorrection(venue, brandSaleId(differences.saleId), "1.10", {
      sessionId: await adminSessionOf(venue),
    });
    await venue.db.update(taxpayer).set({ taxpayerDomicile: null });
    onTestFinished(async () => {
      await venue.db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    });

    for (const { saleId } of [plain, differences]) {
      const shown = await read(saleId);
      expect(shown.status, JSON.stringify(shown.json)).toBe(200);
      expect(shown.json).toMatchObject({
        customer: HARBOUR,
        offered: false,
        refusal: { code: "fiscal.taxpayer_domicile_missing" },
      });
    }
  });

  it("offers a paid full invoice's change from its replacement's row, as from the invoice's", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const replacementId = await replaceRefused(venue, saleId);

    const shown = await read(replacementId);
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json).toMatchObject({
      customer: HARBOUR,
      latestNumber: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(replacementId))),
      offered: true,
    });
    expect(shown.json.refusal).toBeUndefined();
  });
});

describe("POST /api/transactions/:saleId/customer-change", () => {
  it("files one R4 'S' (by substitution) naming the corrected name, sent to the printer chosen", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const number = await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(saleId)));

    const answer = await change(saleId, {
      ...renamed("Harbour Foods Ltd"),
      correctiveDelivery: { medium: "print", printerId: officeId },
    });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const correctiveId = await onlyCorrectiveOf(saleId);
    expect(answer.json).toEqual({
      kind: "details",
      corrective: {
        saleId: correctiveId,
        number: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(correctiveId))),
        customer: "Harbour Foods Ltd",
        sent: expect.objectContaining({ medium: "a4" }),
      },
    });
    expect(correctiveRecipientsOf(venue.db, saleId)).toEqual([
      {
        type: "R4",
        by: "replacement",
        number: expect.any(String),
        customers: [{ name: "Harbour Foods Ltd", taxId: HARBOUR.taxId }],
        corrects: [number],
      },
    ]);
    expect(await deliveriesOf(correctiveId)).toEqual([
      expect.objectContaining({ medium: "a4", printerId: officeId }),
    ]);
  });

  it("emails the corrective to the address chosen", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });

    const answer = await change(
      saleId,
      {
        ...renamed("Harbour Foods Ltd"),
        correctiveDelivery: { medium: "email", recipient: "accounts@harbour.test" },
      },
      { app: mailApp },
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await deliveriesOf(await onlyCorrectiveOf(saleId))).toEqual([
      { medium: "email", recipient: "accounts@harbour.test", printerId: null },
    ]);
  });

  /** A change whose corrective's email failed for good; the corrective as the answer names it. */
  async function correctiveEmailFailed() {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const answer = await change(
      saleId,
      {
        ...renamed("Harbour Foods Ltd"),
        correctiveDelivery: { medium: "email", recipient: "accounts@harbour.test" },
      },
      { app: mailApp },
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { corrective } = answer.json as { corrective: { saleId: string; sent: { id: string } } };
    await inTx(venue, async (tx) => {
      const started = await startInvoiceEmail(tx, corrective.sent.id);
      const failed = { status: "failed", failureCode: "transport_failed" } as const;
      await settleInvoiceEmail(tx, started!, 5, failed, new Date());
    });
    return corrective;
  }

  it("names the corrective's sale and attempt by which Find a bill's retry sends it again", async () => {
    const corrective = await correctiveEmailFailed();

    const resent = await send(
      mailApp,
      adminCookie,
      "POST",
      `/api/transactions/${corrective.saleId}/deliveries/${corrective.sent.id}/retry`,
      { requestKey: randomUUID() },
    );

    expect(resent.status, JSON.stringify(resent.json)).toBe(200);
    expect(resent.json).toMatchObject({ medium: "email", status: "queued" });
    expect(await deliveriesOf(corrective.saleId)).toEqual([
      { medium: "email", recipient: "accounts@harbour.test", printerId: null },
      { medium: "email", recipient: "accounts@harbour.test", printerId: null },
    ]);
  });

  it("names the corrective's sale by which Find a bill's reprint prints it", async () => {
    const corrective = await correctiveEmailFailed();

    const printed = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/transactions/${corrective.saleId}/reprint`,
      {},
    );

    expect(printed.status, JSON.stringify(printed.json)).toBe(200);
    expect(await deliveriesOf(corrective.saleId)).toEqual([
      { medium: "email", recipient: "accounts@harbour.test", printerId: null },
      { medium: "receipt", recipient: null, printerId: null },
    ]);
    expect(
      venue.db.all(
        sql`select printer_id as printer from print_jobs where sale_id = ${corrective.saleId}`,
      ),
    ).toEqual([{ printer: receiptPrinterId() }]);
  });

  /** A change emailing the corrective, its mail job run with `send` answering for the box's SMTP
   * server (the real sender, to a closed local port, when absent); the press's answer sent again. */
  async function correctiveMailed(send?: MailTransport) {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = {
      ...renamed("Harbour Foods Ltd"),
      correctiveDelivery: { medium: "email", recipient: "accounts@harbour.test" },
    };
    const first = await change(saleId, body, { app: mailApp });
    const { id } = (first.json as { corrective: { sent: { id: string } } }).corrective.sent;
    // The invoice owner queues automatic retries until its fifth attempt; this one is the fifth.
    await venue.db
      .update(outgoingMail)
      .set({ params: { attempt: 5 } })
      .where(eq(outgoingMail.dedupeKey, `invoice:${id}`));
    const recorded = await mailUntilEnded(id, send);
    const again = await change(saleId, body, { app: mailApp });
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    return {
      id,
      recorded,
      sent: (again.json as { corrective: { sent: unknown } }).corrective.sent,
    };
  }

  it("says why the corrective's email failed when the mail server refused it", async () => {
    // What `sendSmtpMessage` answers for a 535 reply to the login.
    const { id, recorded, sent } = await correctiveMailed(() =>
      Promise.resolve({
        status: "rejected",
        reason: "email.test_login_refused",
        serverRefused: true,
      }),
    );

    expect(recorded).toBe("failed");
    expect(sent).toMatchObject({ id, status: "failed", emailFailure: "email.test_login_refused" });
  });

  it("answers an email that never left the box as failed with its cause, though its delivery records it unknown", async () => {
    const { id, recorded, sent } = await correctiveMailed();

    expect(recorded).toBe("unknown");
    expect(sent).toMatchObject({
      id,
      status: "failed",
      emailFailure: "email.test_connection_refused",
    });
  });

  it("keeps an email the server may have taken unknown, with no cause", async () => {
    // What `sendSmtpMessage` answers for a deadline passed once the message was handed over.
    const { id, recorded, sent } = await correctiveMailed(() =>
      Promise.resolve({ status: "unknown", reason: "email.test_timeout" }),
    );

    expect(recorded).toBe("unknown");
    expect(sent).toMatchObject({ id, status: "unknown" });
    expect(sent).not.toHaveProperty("emailFailure");
  });

  it("names an email recorded unsent at filing by what the box lacks: email, or a receipt contact", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const unsent = {
      id: randomUUID(),
      medium: "email",
      status: "failed",
      failureCode: "transport_failed",
    } as InvoiceDeliveryAttempt;
    const cause = (invoiceEmailAvailable: () => Promise<boolean>, sent = unsent) =>
      inTx(venue, (tx) => withEmailFailure(tx, { invoiceEmailAvailable }, saleId, sent));
    const yes = () => Promise.resolve(true);

    expect(await cause(() => Promise.resolve(false))).toEqual({
      ...unsent,
      emailFailure: "mail.not_set_up",
    });
    expect(await cause(() => Promise.reject(new Error("mail settings unreadable")))).toEqual(
      unsent,
    );
    expect(await cause(yes)).toEqual(unsent);
    const lookup = vi.spyOn(VENUE_SERVICE, "readRetainedDepartmentReceipt");
    onTestFinished(() => lookup.mockRestore());
    lookup.mockRejectedValueOnce(new Error("receipt contact unreadable"));
    expect(await cause(yes)).toEqual(unsent);
    const noCode = { ...unsent, failureCode: null };
    expect(await cause(() => Promise.resolve(false), noCode)).toEqual(noCode);
    await inTx(venue, (tx) => fixture.setReceiptContact(tx));
    onTestFinished(() => inTx(venue, (tx) => fixture.setReceiptContact(tx, "dining@example.test")));
    expect(await cause(yes)).toEqual({ ...unsent, emailFailure: "mail.no_receipt_contact" });
  });

  it("sends the corrective the way the invoice went when the till names none", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });

    const answer = await change(saleId, renamed("Harbour Foods Ltd"));

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await deliveriesOf(await onlyCorrectiveOf(saleId))).toEqual([
      expect.objectContaining({ medium: "a4", printerId: officeId }),
    ]);
  });

  it("files the corrective and records it unsent when the till has no way to send it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const [device] = await venue.db
      .select({ profileId: devices.deviceProfileId, receipt: devices.receiptPrinterId })
      .from(devices)
      .where(eq(devices.id, venue.deviceId));
    const [profile] = await venue.db
      .select({ capabilities: deviceProfiles.capabilities })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, device!.profileId));
    const capabilities = profile!.capabilities as string[];
    const setUp = (kept: string[], invoice: string[]) =>
      inTx(venue, async (tx) => {
        await tx
          .update(deviceProfiles)
          .set({ capabilities: kept })
          .where(eq(deviceProfiles.id, device!.profileId));
        await setPrinterListsForTest(tx, device!.profileId, {
          invoice: { ids: invoice, defaultId: null },
        });
      });
    await setUp(
      capabilities.filter((capability) => capability !== "print-receipt"),
      [],
    );
    onTestFinished(() => setUp(capabilities, [officeId, device!.receipt!]));

    const answer = await change(saleId, renamed("Harbour Foods Ltd"));

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(
      await venue.db
        .select({ status: invoiceDeliveries.status })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, await onlyCorrectiveOf(saleId))),
    ).toEqual([{ status: "failed" }]);
  });

  it("moves the invoice to another tax number: an R4 credit naming the old customer and an F1 naming the new", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const before = await saleCount();

    const answer = await change(saleId, {
      submissionId: randomUUID(),
      recipient: { ...HARBOUR, taxId: "A58818501" },
    });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      kind: "reissued",
      corrective: { customer: HARBOUR.legalName },
      invoice: { customer: HARBOUR.legalName },
    });
    expect(await saleCount()).toBe(before + 2);
    const correctiveId = await onlyCorrectiveOf(saleId);
    expect(answer.json).toMatchObject({ corrective: { saleId: correctiveId } });
    const [invoice] = await venue.db
      .select({ taxId: sales.counterpartyTaxId, correctsSaleId: sales.correctsSaleId })
      .from(sales)
      .where(
        sql`${sales.id} = (select invoice_sale_id from sale_reissues where credit_sale_id = ${correctiveId})`,
      );
    expect(invoice).toEqual({ taxId: "A58818501", correctsSaleId: null });
    expect(correctiveRecipientsOf(venue.db, saleId)).toEqual([
      {
        type: "R4",
        by: "differences",
        number: expect.any(String),
        customers: [{ name: HARBOUR.legalName, taxId: HARBOUR.taxId }],
        corrects: [await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(saleId)))],
      },
    ]);
  });

  it("refuses details that change nothing, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const before = await saleCount();

    expect(await change(saleId, { submissionId: randomUUID(), recipient: HARBOUR })).toEqual({
      status: 409,
      json: { code: "sale.customer_unchanged", params: { saleId } },
    });
    expect(await saleCount()).toBe(before);
  });

  it("refuses details that change nothing on an invoice holding a correction by differences, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await seedFullInvoiceCorrection(venue, brandSaleId(saleId), "1.10", {
      sessionId: await adminSessionOf(venue),
    });
    const before = await saleCount();

    expect(await change(saleId, { submissionId: randomUUID(), recipient: HARBOUR })).toEqual({
      status: 409,
      json: { code: "sale.customer_unchanged", params: { saleId } },
    });
    expect(await saleCount()).toBe(before);
    expect((await read(saleId)).json).toMatchObject({ offered: true });
  });

  it("refuses while a give-back is open on the invoice, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const correctionId = await openedCorrection(
      venue,
      saleId,
      {
        submissionId: randomUUID(),
        gross: "5.00",
        reasonId: reason!.id,
        note: "Cold",
        expectedSplit: await previewedSplit(venue, saleId, { gross: "5.00" }),
      },
      adminCookie,
    );
    const before = await saleCount();

    expect(await change(saleId, renamed("Harbour Foods Ltd"))).toEqual({
      status: 409,
      json: { code: "customer_change.give_back_open", params: { saleId, correctionId } },
    });
    expect(await saleCount()).toBe(before);
    expect((await read(saleId)).json).toMatchObject({
      offered: true,
      refusal: { code: "customer_change.give_back_open" },
    });
  });

  it("refuses while a card refund on the invoice is pending, writing nothing", async () => {
    const billId = await tabWith(venue, "Steak", "House salad");
    await fixture.chooseFullInvoice(venue, billId);
    await fixture.payPart(venue, billId, { reader: "38.00" }, { applied: "37.00", tip: "1.00" });
    const saleId = await fixture.saleOf(venue, billId);
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const refund = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/transactions/${saleId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: fixture.tenderOf(venue, saleId, "card"),
        appliedAmount: "0.00",
        tipAmount: "1.00",
        reason: "Tip charged twice",
      },
    );
    expect(refund).toMatchObject({ status: 200, json: { state: "pending" } });
    const before = await saleCount();

    expect(await change(saleId, renamed("Harbour Foods Ltd"))).toEqual({
      status: 409,
      json: {
        code: "invoice_correction.refund_pending",
        params: { saleId, refundId: expect.any(String) },
      },
    });
    expect(await saleCount()).toBe(before);
  });

  it("refuses with no registered business address, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    await venue.db.update(taxpayer).set({ taxpayerDomicile: null });
    onTestFinished(async () => {
      await venue.db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    });
    const before = await saleCount();

    expect(await change(saleId, renamed("Harbour Foods Ltd"))).toMatchObject({
      status: 409,
      json: { code: "fiscal.taxpayer_domicile_missing" },
    });
    expect(await saleCount()).toBe(before);
  });

  it("asks a person without sale.rectify for a PIN, and files on a holder's", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const before = await saleCount();

    expect(await change(saleId, renamed("Harbour Foods Ltd"), { cookie: venue.cookie })).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    });
    expect(await saleCount()).toBe(before);

    const approved = await change(
      saleId,
      { ...renamed("Harbour Foods Ltd"), override: { personId: venue.adminId, pin: "1234" } },
      { cookie: venue.cookie },
    );
    expect(approved.status, JSON.stringify(approved.json)).toBe(200);
    await onlyCorrectiveOf(saleId);
  });

  it("refuses a till whose profile does not serve the invoice's zone, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const before = await saleCount();

    expect(await read(saleId, zonedTill)).toMatchObject({
      status: 403,
      json: { code: "service_zone.not_allowed" },
    });
    expect(await change(saleId, renamed("Harbour Foods Ltd"), { cookie: zonedTill })).toMatchObject(
      {
        status: 403,
        json: { code: "service_zone.not_allowed" },
      },
    );
    expect(await saleCount()).toBe(before);
  });

  it("files the change from a paid full invoice's replacement's row against the replacement", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const replacementId = await replaceRefused(venue, saleId);
    const number = await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(replacementId)));

    const answer = await change(replacementId, renamed("Harbour Foods Ltd"));

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      kind: "details",
      corrective: { customer: "Harbour Foods Ltd" },
    });
    await onlyCorrectiveOf(replacementId);
    expect(correctiveRecipientsOf(venue.db, replacementId)).toEqual([
      {
        type: "R4",
        by: "replacement",
        number: expect.any(String),
        customers: [{ name: "Harbour Foods Ltd", taxId: HARBOUR.taxId }],
        corrects: [number],
      },
    ]);
  });

  it("refuses from a replacement's row while a give-back is open on the invoice it replaced, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const replacementId = await replaceRefused(venue, saleId);
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const correctionId = await openedCorrection(
      venue,
      saleId,
      {
        submissionId: randomUUID(),
        gross: "5.00",
        reasonId: reason!.id,
        note: "Cold",
        expectedSplit: await previewedSplit(venue, saleId, { gross: "5.00" }),
      },
      adminCookie,
    );
    const before = await saleCount();

    expect(await change(replacementId, renamed("Harbour Foods Ltd"))).toEqual({
      status: 409,
      json: {
        code: "customer_change.give_back_open",
        params: { saleId: replacementId, correctionId },
      },
    });
    expect(await saleCount()).toBe(before);
    expect((await read(replacementId)).json).toMatchObject({
      offered: true,
      refusal: { code: "customer_change.give_back_open" },
    });
  });

  it("answers a resend as the first and files nothing more; another body under its id is refused", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = {
      ...renamed("Harbour Foods Ltd"),
      correctiveDelivery: { medium: "print", printerId: officeId },
    };
    const first = await change(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const after = await saleCount();

    expect(await change(saleId, body)).toEqual(first);
    expect(await saleCount()).toBe(after);
    await onlyCorrectiveOf(saleId);

    expect(
      await change(saleId, { ...body, recipient: { ...HARBOUR, legalName: "Harbour Foods SL" } }),
    ).toEqual({
      status: 409,
      json: { code: "submission.id_reused", params: { submissionId: body.submissionId } },
    });
    expect(await saleCount()).toBe(after);
  });

  it("answers a resend with the corrective first filed, and its sending as it stands now, as a give-back's resend does", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = {
      ...renamed("Harbour Foods Ltd"),
      correctiveDelivery: { medium: "email", recipient: "accounts@harbour.test" },
    };
    const first = await change(saleId, body, { app: mailApp });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const filed = first.json.corrective as { sent: Record<string, unknown> };
    expect(filed.sent).toMatchObject({ medium: "email", status: "queued" });
    const correctiveId = await onlyCorrectiveOf(saleId);
    await inTx(venue, async (tx) => {
      const [queued] = await tx
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, correctiveId));
      await startInvoiceEmail(tx, queued!.id);
      await settleInvoiceEmail(tx, queued!, 1, { status: "sent" }, new Date());
    });

    expect(await change(saleId, body, { app: mailApp })).toEqual({
      status: 200,
      json: {
        ...first.json,
        corrective: {
          ...filed,
          sent: { ...filed.sent, status: "sent", at: expect.any(String) },
        },
      },
    });
    await onlyCorrectiveOf(saleId);
  });

  it("answers a resend of a filed change while the box's time waits to be confirmed, as a give-back's resend is, and refuses a new one", async () => {
    const waiting = venue.appWith({ backend: gateSeatOnStartClock(venue.backend, () => true) });
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = {
      ...renamed("Harbour Foods Ltd"),
      correctiveDelivery: { medium: "print", printerId: officeId },
    };
    const first = await change(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const after = await saleCount();

    expect(await change(saleId, body, { app: waiting })).toEqual(first);
    expect(await change(saleId, renamed("Harbour Foods SL"), { app: waiting })).toEqual({
      status: 409,
      json: { code: "clock.unconfirmed", params: {} },
    });
    expect(await saleCount()).toBe(after);
  });

  it("files an R4 'S' (by substitution) carrying IDOtro when a passport customer is renamed", async () => {
    const passport = {
      taxId: "X1234567",
      legalName: "Jean Dupont",
      address: "1 Rue de Rivoli, 75001 Paris",
      countryCode: "FR",
      identifierType: "passport",
      identifierCountryCode: "FR",
    };
    const saleId = await paidInvoiceFor(passport);

    const answer = await change(saleId, {
      submissionId: randomUUID(),
      recipient: { ...passport, legalName: "Jean Dupont Martin" },
    });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(correctiveRecipientsOf(venue.db, saleId)).toEqual([
      expect.objectContaining({
        type: "R4",
        by: "replacement",
        customers: [
          {
            name: "Jean Dupont Martin",
            taxId: undefined,
            IDOtro: { CodigoPais: "FR", IDType: "03", ID: "X1234567" },
          },
        ],
      }),
    ]);
  });

  it("files a details fix and a move on printed invoices nobody has paid", async () => {
    const renamedSale = await printedUnpaidInvoice();
    const retaxed = await printedUnpaidInvoice();
    const before = await saleCount();

    const fixed = await change(renamedSale, renamed("Harbour Foods Ltd"));
    expect(fixed.status, JSON.stringify(fixed.json)).toBe(200);
    expect(fixed.json).toMatchObject({ kind: "details" });
    const moved = await change(retaxed, {
      submissionId: randomUUID(),
      recipient: { ...HARBOUR, taxId: "A58818501" },
    });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    expect(moved.json).toMatchObject({ kind: "reissued" });
    expect(await saleCount()).toBe(before + 3);
  });

  it("after four wrong PINs even the right one is 429 pin.throttled and files nothing, until the wait is over", async () => {
    const clockAt = { now: 1_000 };
    const app = venue.appWith({ pinThrottle: createPinThrottle({ now: () => clockAt.now }) });
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const before = await saleCount();
    const approvedBy = (pin: string) =>
      change(
        saleId,
        { ...renamed("Harbour Foods Ltd"), override: { personId: venue.adminId, pin } },
        { app, cookie: venue.cookie },
      );

    for (let i = 0; i < 4; i += 1) {
      expect(await approvedBy("0000")).toMatchObject({
        status: 401,
        json: { code: "pin.invalid" },
      });
    }
    expect(await approvedBy("1234")).toEqual({
      status: 429,
      json: { code: "pin.throttled", params: { retryAfterSeconds: 2 } },
    });
    expect(await saleCount()).toBe(before);

    clockAt.now += 2_001;
    const filed = await approvedBy("1234");
    expect(filed.status, JSON.stringify(filed.json)).toBe(200);
    await onlyCorrectiveOf(saleId);
  });

  it("asks for sale.rectify again on a resend, answering nothing to a session without it", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = renamed("Harbour Foods Ltd");
    const first = await change(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);

    expect(await change(saleId, body, { cookie: venue.cookie })).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    });
  });

  it("refuses the same submission id with another way to send the corrective", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const body = {
      ...renamed("Harbour Foods Ltd"),
      correctiveDelivery: { medium: "print", printerId: officeId },
    };
    const first = await change(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);

    expect(
      await change(saleId, {
        ...body,
        correctiveDelivery: { medium: "print", printerId: receiptPrinterId() },
      }),
    ).toEqual({
      status: 409,
      json: { code: "submission.id_reused", params: { submissionId: body.submissionId } },
    });
    await onlyCorrectiveOf(saleId);
  });

  it("refuses a way to send the corrective the till is not offered, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const before = await saleCount();

    expect(
      await change(saleId, {
        ...renamed("Harbour Foods Ltd"),
        correctiveDelivery: { medium: "email", recipient: "accounts@harbour.test" },
      }),
    ).toEqual({
      status: 409,
      json: {
        code: "invoice_delivery.email_unavailable",
        params: { field: "correctiveDelivery.recipient" },
      },
    });
    expect(await saleCount()).toBe(before);
  });

  it("names a refused way under correctiveDelivery", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });

    expect(
      await change(saleId, {
        ...renamed("Harbour Foods Ltd"),
        correctiveDelivery: { medium: "fax" },
      }),
    ).toMatchObject({
      status: 400,
      json: { params: { field: "correctiveDelivery.medium" } },
    });
  });

  it("refuses the read and the write while the box's time waits to be confirmed, before reading the sale, writing nothing", async () => {
    const waiting = venue.appWith({ backend: gateSeatOnStartClock(venue.backend, () => true) });
    const refusal = { status: 409, json: { code: "clock.unconfirmed", params: {} } };
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    // A sale that does not exist: read first, it would answer sale.not_found.
    const missing = randomUUID();
    const before = await saleCount();

    for (const id of [saleId, missing]) {
      expect(
        await send(waiting, adminCookie, "GET", `/api/transactions/${id}/customer-change`),
      ).toEqual(refusal);
      expect(await change(id, renamed("Harbour Foods Ltd"), { app: waiting })).toEqual(refusal);
    }
    expect(await saleCount()).toBe(before);
  });

  it("refuses while the venue's time zone is not ready for trading, writing nothing", async () => {
    const { saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const before = await saleCount();

    expect(
      await change(saleId, renamed("Harbour Foods Ltd"), {
        app: venue.appWith({ admission: new TradingAdmission() }),
      }),
    ).toEqual({
      status: 409,
      json: { code: "venue.time_zone_not_ready", params: { reason: "unchecked" } },
    });
    expect(await saleCount()).toBe(before);
  });
});

describe("Change customer on a settled full invoice whose bill is reopened in place", () => {
  it("is offered with no refusal, and leaves the bill open, whose press files only the details fix", async () => {
    const { saleId, billId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    const reopened = await reopenInPlace(venue, billId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const filed = { sales: await saleCount(), records: fiscalRecordCount(venue) };

    const view = (await read(saleId)).json;
    expect(view).toMatchObject({ offered: true });
    expect(view).not.toHaveProperty("refusal");
    const answer = await changeThenPress(venue, billId, () =>
      change(saleId, renamed("Harbour Foods Ltd")),
    );

    expect(answer).toEqual({ status: 200, json: { kind: "waiting" } });
    expect(
      venue.db.get(sql`select counterparty_legal_name as customer, restated_total as total
        from sales where id = ${await onlyCorrectiveOf(saleId)}`),
    ).toEqual({ customer: "Harbour Foods Ltd", total: 3700 });
    expect({ sales: await saleCount(), records: fiscalRecordCount(venue) }).toEqual({
      sales: filed.sales + 1,
      records: filed.records + 1,
    });
    expect(reopeningsOf(venue.db, billId)).toEqual([
      { closedHow: "printed", correctiveSaleId: null },
    ]);
  });
});

it.each([false, true])(
  "emails the bill's version after a details correction (reopened=%s)",
  async (reopened) => {
    const { saleId, billId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    if (reopened) expect((await reopenInPlace(venue, billId)).status).toBe(200);
    const press = () =>
      change(
        saleId,
        {
          ...renamed("Harbour Foods Ltd"),
          correctiveDelivery: { medium: "email", recipient: "accounts@harbour.test" },
        },
        { app: mailApp },
      );
    const answer = reopened
      ? await changeThenPress({ ...venue, app: mailApp }, billId, press)
      : await press();
    expect(answer.json).toMatchObject({ kind: reopened ? "waiting" : "details" });
    const [sentFix] = await venue.db
      .select({ id: invoiceDeliveries.id, recipient: invoiceDeliveries.recipient })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, await onlyCorrectiveOf(saleId)));
    expect(sentFix!.recipient).toBe("accounts@harbour.test");
    await inTx(venue, async (tx) => {
      const queued = await startInvoiceEmail(tx, sentFix!.id);
      await settleInvoiceEmail(tx, queued!, 1, { status: "sent" }, new Date());
    });
    const corrected = await onlyCorrectiveOf(saleId);
    const receipt = await send(mailApp, adminCookie, "GET", `/api/transactions/${saleId}/receipt`);
    expect(receipt.json).toMatchObject({ workingOrderId: billId });
    const requestKey = randomUUID();
    const result = await send(mailApp, adminCookie, "POST", `/api/sales/${billId}/deliveries`, {
      medium: "email",
      recipient: "guest@example.test",
      requestKey,
    });
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    const sent = await venue.db
      .select({ saleId: invoiceDeliveries.saleId })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.requestKey, requestKey));
    expect(sent.map((row) => row.saleId).sort()).toEqual(
      reopened ? [saleId, corrected].sort() : [saleId],
    );
  },
);

describe("Change customer on a full invoice whose reopened bill is now paid over", () => {
  it("leaves the bill open, whose Print closes it listed €10 overpaid, and Finish table refuses while the table holds it", async () => {
    const { saleId, billId } = await fixture.fullInvoice(venue, { cash: "37.00" });
    expect((await reopenInPlace(venue, billId)).status).toBe(200);
    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, billId, [{ menuItemId: venue.offerFor("Steak"), quantity: "1" }]),
    );
    await fixture.payPart(venue, billId, { card: "10.00" });
    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 3);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    const before = await saleCount();

    const answer = await change(saleId, renamed("Harbour Foods Ltd"));

    expect(answer).toEqual({ status: 200, json: { kind: "waiting" } });
    expect(await saleCount()).toBe(before);
    expect(reopeningsOf(venue.db, billId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    await settled.closeReopenedByPrint(billId);

    expect(await saleCount()).toBe(before + 1);
    expect(reopeningsOf(venue.db, billId)).toEqual([
      { closedHow: "printed", correctiveSaleId: null },
    ]);
    await settled.expectHeldOverpaid(billId, "10.00");
  });
});
