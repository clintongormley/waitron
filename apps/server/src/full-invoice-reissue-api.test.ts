import { enqueuePrintJob, MAX_DELIVERY_ATTEMPTS, PRINT_RETRY_MAX_WAIT_MS } from "@waitron/printing";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  previewCorrectionAmounts,
  recordCorrection,
  recordReplacement,
  recordSale,
} from "@waitron/core";
import {
  billAdvances,
  devices,
  floorZones,
  invoiceCorrections,
  readLiveSeriesIdTx,
  refunds,
  saleVoids,
  taxpayer,
  tenders,
  withTransaction,
} from "@waitron/db";
import { receiptLabelsFor } from "@waitron/country-packs";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import {
  filedInvoiceOf,
  filedInvoicesOf,
  filedRecordsOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { loginWithPin } from "@waitron/identity";
import type { ProfileAction } from "@waitron/layouts";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  decimal,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  workingOrderId as brandWorkingOrderId,
  type SaleId,
} from "@waitron/shared";
import {
  createDepartment,
  createServiceZone,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import { invoiceDeliveryAlertSource } from "./alert-sources.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { reopeningsOf } from "./testing/bill-reopenings.js";
import { describeDepartmentOf, filedDescriptions } from "./testing/department-description.js";
import { createTable } from "./testing/live-table.js";
import { openPartyTab } from "./testing/serve-line.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import {
  readReceiptEmailDeliveries,
  type InvoiceDeliveryStatus,
} from "./invoice-delivery-status.js";
import { printOwedTickets } from "./owed-receipts.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import {
  inTx,
  provisionBillVenue,
  refundAsManager,
  seatedWith,
  send,
  tabWith,
  takeContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { mailEnds } from "./testing/mail-ends.js";
import { moveTo } from "./testing/moved-deferred-invoice.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { reissue } from "./testing/reissued-receipt.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { SESSION_COOKIE } from "./till-session.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { changeThenPress, pressClose } from "./testing/exactly-paid-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { setDining } from "./testing/takeaway-menu.js";
import { offerProducts } from "./testing/zone-offers.js";

let venue: BillVenue;
/** The administrator, holding every right, signed in on the first till. */
let adminCookie: string;
/** A till whose profile lacks take-orders. */
let noOrdersTill: string;
/** A till whose profile serves only a zone where no test sells. */
let zonedTill: string;
let officeId: string;
/** The first till's profile, which may print receipts unless a case says. */
let tillProfileId: string;

/** Lets the first till's profile print receipts, or stops it. */
async function mayPrintReceipts(may: boolean): Promise<void> {
  venue.db.run(sql`update device_profiles set capabilities = (
      select json_group_array(value) from json_each(capabilities) where value <> 'print-receipt'
    ) where id = ${tillProfileId}`);
  if (may)
    venue.db.run(sql`update device_profiles
      set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where id = ${tillProfileId}`);
}

const CUSTOMER = {
  taxId: fixture.CUSTOMER_TAX_ID,
  legalName: "Acme SL",
  address: "Calle Mayor 2, 28013 Madrid, Madrid",
  countryCode: "ES",
};

/** A till of its own on a profile declaring `actions`, signed in as the operator; its cookie. */
async function tillOn(
  db: BillVenue["db"],
  name: string,
  actions: readonly ProfileAction[],
  zoned: boolean,
): Promise<string> {
  const profileId = await withTransaction(db, async (tx) => {
    const [profile] = await seedDeviceProfiles(tx, {
      name,
      formFactor: "pos",
      capabilities: [...actions],
    });
    if (zoned) {
      const department = await createDepartment(tx, { name });
      const zone = await createServiceZone(tx, { name, departmentId: department.id });
      const [policy] = await tx
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, zone.id));
      await setProfileServiceAccess(tx, profile!.id, {
        departmentId: policy!.departmentId,
        allowedZoneIds: [zone.id],
        startingZoneId: zone.id,
      });
    }
    return profile!.id;
  });
  const device = await enrolDeviceForTest(db, venue.cfg, { name, profileId });
  const session = await withTransaction(db, (tx) =>
    loginWithPin(tx, { deviceId: device.deviceId, personId: venue.operatorId, pin: "5555" }),
  );
  return `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
}

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
      adminCookie = await fixture.adminTillCookie(tx, venue);
      officeId = await insertA4Printer(tx, { name: "Office" });
      const [till] = await tx
        .select({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId));
      await listInvoicePrinter(tx, {
        profileId: till!.profileId,
        pagePrinterId: officeId,
        isDefault: true,
      });
      tillProfileId = till!.profileId;
    });
    await mayPrintReceipts(true);
    noOrdersTill = await tillOn(
      db,
      "No orders till",
      BASIC_ACTIONS.filter((action) => action !== "take-orders"),
      false,
    );
    zonedTill = await tillOn(db, "Zoned till", BASIC_ACTIONS, true);
  },
});

const preview = (saleId: string, cookie = adminCookie, app = venue.app) =>
  send(app, cookie, "POST", `/api/transactions/${saleId}/full-invoice/preview`, {});

const write = (saleId: string, body: unknown, cookie = adminCookie, app = venue.app) =>
  send(app, cookie, "POST", `/api/transactions/${saleId}/full-invoice`, body);

const request = (delivery?: unknown, recipient: unknown = CUSTOMER) => ({
  recipient,
  ...(delivery === undefined ? {} : { delivery }),
});

const settled = settledBillSteps(() => venue);

/** A receipt paid in cash for one Small beer (3.00, line 1) and two more on one line (6.00, line
 * 2); its sale and bill. */
async function receipt(): Promise<{ saleId: SaleId; billId: string }> {
  const billId = await tabWith(venue, "Small beer");
  await inTx(venue, (tx) =>
    addTabRound(tx, venue.cfg, billId, [
      { menuItemId: venue.offerFor("Small beer"), quantity: "2" },
    ]),
  );
  await fixture.payPart(venue, billId, { cash: "9.00" });
  return { saleId: brandSaleId(await fixture.saleOf(venue, billId)), billId };
}

/** The fiscal and delivery rows a press could write. */
function written() {
  const count = (table: string) =>
    venue.db.all<{ n: number }>(sql.raw(`select count(*) as n from ${table}`))[0]!.n;
  return {
    sales: count("sales"),
    reissues: count("sale_reissues"),
    records: count("verifactu_records"),
    deliveries: count("invoice_deliveries"),
    jobs: count("print_jobs"),
  };
}

/** The print jobs naming `saleIds`, in the order they were queued: whose, and on which printer. */
function jobsFor(...saleIds: string[]) {
  return venue.db
    .all<{ saleId: string; printerId: string }>(
      sql`select sale_id as saleId, printer_id as printerId from print_jobs
          where sale_id in (${sql.join(
            saleIds.map((id) => sql`${id}`),
            sql`, `,
          )}) order by rowid`,
    )
    .map((job) => ({ saleId: job.saleId, printerId: job.printerId }));
}

const receiptPrinterId = () =>
  venue.db.all<{ id: string }>(
    sql`select receipt_printer_id as id from devices where id = ${venue.deviceId}`,
  )[0]!.id;

/** A receipt sold through core on a fresh bill with these lines, settlement and total, carrying
 * the receipt facts of a till sale made first. */
async function soldThroughCore(
  lines: Parameters<typeof recordSale>[2]["lines"],
  settlement: Parameters<typeof recordSale>[2]["settlement"],
  total = "3.00",
): Promise<SaleId> {
  const tillSale = await receipt();
  const billId = await tabWith(venue, "Small beer");
  const facts = venue.db.all<{ departmentId: string; tradingName: string; prints: number }>(
    sql`select receipt_department_id as departmentId, receipt_trading_name as tradingName,
        receipt_prints_trading_name as prints from sales where id = ${tillSale.saleId}`,
  )[0]!;
  return inTx(venue, async (tx) => {
    const { saleId } = await recordSale(tx, venue.backend, {
      receipt: {
        guestCount: null,
        departmentId: facts.departmentId,
        tradingName: facts.tradingName,
        printsTradingName: facts.prints === 1,
      },
      operationDescription: "Restaurante",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: venue.seriesId,
      workingOrderId: brandWorkingOrderId(billId),
      locale: venue.cfg.locale,
      invoiceLocales: [venue.cfg.locale],
      total,
      lines,
      clock: venue.clock,
      settlement,
      operatorId: venue.operatorId,
    });
    return saleId;
  });
}

const BEER = {
  lineNo: 1,
  name: "Beer",
  descriptions: {} as Record<string, string>,
  quantity: "1",
  unitPrice: "2.73",
  vatRate: "10.00",
  lineTotal: "2.73",
  lineGross: "3.00",
};
const beer = () => ({ ...BEER, descriptions: { [venue.cfg.locale]: "Beer" } });
const paidInCash = (amount = "3.00") => ({
  kind: "immediate" as const,
  tenders: [{ method: "cash" as const, amount, tipAmount: "0.00", settledAt: new Date() }],
});

/** Gives `gross` of the receipt back through core, as Give back files it. */
async function givenBack(saleId: SaleId, gross: string): Promise<SaleId> {
  return inTx(venue, async (tx) => {
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const amounts = await previewCorrectionAmounts(tx, venue.backend, saleId, venue.cfg.nodeId, {
      gross: decimal(gross),
    });
    const { saleId: correctionId } = await recordCorrection(tx, venue.backend, {
      operationDescription: "Restaurante",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "corrective")),
      correctsSaleId: saleId,
      total: negateDecimal(amounts.gross),
      lines: amounts.lines,
      partialVatBreakdown: amounts.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
      authz: { sessionId: session.id },
      clock: venue.clock,
    });
    return correctionId;
  });
}

/** Files a replacement of the receipt `saleId`, as Fiscal filing does once AEAT refused it. */
async function replacementOf(saleId: SaleId): Promise<SaleId> {
  return inTx(venue, async (tx) => {
    await refusedByAeat(tx, saleId);
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const replaced = await recordReplacement(tx, venue.backend, {
      operationDescription: "Replacement wording",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "corrective")),
      correctsSaleId: saleId,
      authz: { sessionId: session.id },
      clock: venue.clock,
    });
    return replaced.saleId;
  });
}

async function tenderOf(saleId: string) {
  const [row] = await venue.db.select().from(tenders).where(eq(tenders.saleId, saleId));
  return row!;
}

/** A refund of 3.00 of the receipt `saleId`, not yet answered. */
async function pendingRefundOf(saleId: SaleId): Promise<typeof refunds.$inferInsert> {
  return {
    saleId,
    tenderId: (await tenderOf(saleId)).id,
    submissionId: randomUUID(),
    fingerprint: "refund",
    appliedAmount: 300,
    reason: "Goodwill",
    authorizedBy: venue.adminId,
    requestedBy: venue.adminId,
    source: "device",
    deviceId: venue.deviceId,
    nodeId: venue.cfg.nodeId,
    method: "cash",
    state: "pending",
  };
}

/** Refusal reasons, each with the sale whose press meets it. */
const REFUSALS: [reason: string, make: () => Promise<SaleId>][] = [
  [
    "is_credit",
    async () => brandSaleId((await reissue(venue, (await receipt()).saleId)).creditSaleId),
  ],
  [
    "not_simplified",
    async () => brandSaleId((await fixture.fullInvoice(venue, { cash: "37.00" })).saleId),
  ],
  [
    "voided",
    async () => {
      const { saleId } = await receipt();
      await venue.db.insert(saleVoids).values({
        saleId,
        reason: "Rung by mistake",
        voidedAt: new Date().toISOString(),
        voidedBy: venue.adminId,
      });
      return saleId;
    },
  ],
  [
    "correction_open",
    async () => {
      const { saleId } = await receipt();
      await venue.db.insert(invoiceCorrections).values({
        originalSaleId: saleId,
        submissionId: randomUUID(),
        fingerprint: "f",
        gross: 300,
        reason: "Wrong dish",
        requestedBy: venue.adminId,
        authorizedBy: venue.adminId,
        viaOverride: false,
        source: "device",
        deviceId: venue.deviceId,
        nodeId: venue.cfg.nodeId,
        state: "open",
      });
      return saleId;
    },
  ],
  [
    "refund_pending",
    async () => {
      const { saleId } = await receipt();
      await venue.db.insert(refunds).values(await pendingRefundOf(saleId));
      return saleId;
    },
  ],
  [
    "advance_taken_off",
    async () => {
      const advance = await soldThroughCore(
        [{ ...beer(), advanceRole: "payment_on_account" }],
        paidInCash(),
      );
      await soldThroughCore(
        [{ ...beer(), advanceRole: "deduction", deductsSaleId: advance }],
        paidInCash(),
      );
      return advance;
    },
  ],
  [
    "nothing_left",
    async () => {
      const { saleId } = await receipt();
      await givenBack(saleId, "9.00");
      return saleId;
    },
  ],
  [
    "filing_versions_unusable",
    async () => {
      const { saleId } = await receipt();
      const admission = vi
        .spyOn(venue.backend, "creditAdmissionFor")
        .mockResolvedValue({ eligible: false, reason: "filing_versions_unusable" });
      onTestFinished(() => admission.mockRestore());
      return saleId;
    },
  ],
];

describe("POST /api/transactions/:saleId/full-invoice/preview", () => {
  it("answers what the full invoice would repeat, writing nothing", async () => {
    const { saleId } = await receipt();
    const before = written();
    const answer = await preview(saleId);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toEqual({
      number: await inTx(venue, (tx) => readInvoiceNumber(tx, saleId)),
      total: "9.00",
      lines: [
        expect.objectContaining({ lineNo: 1, quantity: "1.000", lineGross: "3.00" }),
        expect.objectContaining({ lineNo: 2, quantity: "2.000", lineGross: "6.00" }),
      ],
      operationDay: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    expect(written()).toEqual(before);
  });
});

describe("POST /api/transactions/:saleId/full-invoice", () => {
  async function waitingNumber() {
    const { saleId } = await receipt();
    await inTx(venue, (tx) =>
      enqueuePrintJob(tx, receiptPrinterId(), Uint8Array.of(1), "collection_ticket", {
        id: saleId,
        nextAttemptAt: new Date(Date.now() + PRINT_RETRY_MAX_WAIT_MS).toISOString(),
      }),
    );
    return saleId;
  }

  it("reports a failed number release separately from invoice delivery", async () => {
    const saleId = await waitingNumber();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    venue.db.run(sql`create temp trigger refuse_number_release before update on print_jobs
      when old.printout_kind = 'collection_ticket'
      begin select raise(abort, 'number release refused'); end`);
    onTestFinished(() => {
      venue.db.run(sql`drop trigger if exists temp.refuse_number_release`);
    });
    const made = await write(saleId, request({ medium: "receipt" }));
    expect(made.status, JSON.stringify(made.json)).toBe(200);
    expect(warned).toHaveBeenCalledWith(
      "receipt.optional_document_failed",
      expect.objectContaining({ operation: "releaseCollectionNumber", saleId }),
    );
  });

  it("releases a waiting collection number when the receipt becomes a full invoice", async () => {
    const saleId = await waitingNumber();
    const made = await write(saleId, request({ medium: "receipt" }));
    expect(made.status, JSON.stringify(made.json)).toBe(200);
    expect(
      venue.db.all(sql`select printout_kind, next_attempt_at from print_jobs where id = ${saleId}`),
    ).toEqual([{ printout_kind: "collection_ticket", next_attempt_at: null }]);
  });

  it.each(REFUSALS)(
    "refuses a receipt the swap does not admit as %s, in the preview and the write, writing nothing",
    async (reason, make) => {
      const saleId = await make();
      const before = written();
      const refusal = {
        status: 409,
        json: { code: "sale.reissue_not_admitted", params: { saleId, reason } },
      };
      expect(await preview(saleId)).toEqual(refusal);
      expect(await write(saleId, request({ medium: "receipt" }))).toEqual(refusal);
      expect(written()).toEqual(before);
    },
  );

  it("makes a full invoice of a receipt given back to 0.05, filing 0.05 and no VAT at 10%", async () => {
    const steak = { ...beer(), unitPrice: "33.64", lineTotal: "33.64", lineGross: "37.00" };
    const saleId = await soldThroughCore([steak], paidInCash("37.00"), "37.00");
    await givenBack(saleId, "36.95");

    const made = await write(saleId, request({ medium: "receipt" }));

    expect(made.status, JSON.stringify(made.json)).toBe(200);
    const { invoiceSaleId } = made.json as Record<string, string>;
    expect(filedInvoiceOf(venue.db, invoiceSaleId!)).toMatchObject({
      kind: "F1",
      total: "0.05",
      breakdown: [expect.objectContaining({ rate: "10.00", base: "0.05", vat: "0.00" })],
    });
  });

  it("refuses a second press on a receipt it made a full invoice, naming that invoice and writing nothing", async () => {
    const { saleId } = await receipt();
    const first = await write(saleId, request({ medium: "receipt" }));
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const { invoiceSaleId } = first.json as Record<string, string>;
    const before = written();
    const refusal = {
      status: 409,
      json: {
        code: "sale.reissue_not_admitted",
        params: { saleId, reason: "already_reissued", invoiceSaleId },
      },
    };
    expect(await write(saleId, request({ medium: "receipt" }))).toEqual(refusal);
    expect(await preview(saleId)).toEqual(refusal);
    expect(written()).toEqual(before);
  });

  it("refuses a sale that does not exist with sale.not_found", async () => {
    const missing = randomUUID();
    const refusal = { status: 404, json: { code: "sale.not_found", params: { saleId: missing } } };
    expect(await preview(missing)).toEqual(refusal);
    expect(await write(missing, request())).toEqual(refusal);
  });

  it("refuses a till whose profile lacks take-orders, writing nothing", async () => {
    const { saleId } = await receipt();
    const before = written();
    const refusal = {
      status: 403,
      json: { code: "device.forbidden_action", params: { action: "take-orders" } },
    };
    expect(await preview(saleId, noOrdersTill)).toEqual(refusal);
    expect(await write(saleId, request({ medium: "receipt" }), noOrdersTill)).toEqual(refusal);
    expect(written()).toEqual(before);
  });

  it("refuses a till whose profile loses take-orders after the sign-in is read, writing nothing", async () => {
    const { saleId } = await receipt();
    const before = written();
    const recordable = venue.backend.refuseUntilRecordable.bind(venue.backend);
    // Inside the press's own transaction, before its session is checked again; the refusal rolls
    // the change back with everything else.
    const revoking = vi
      .spyOn(venue.backend, "refuseUntilRecordable")
      .mockImplementation(async (tx, now) => {
        await tx.run(sql`update device_profiles set capabilities = (
            select json_group_array(value) from json_each(capabilities) where value <> 'take-orders'
          ) where id = ${tillProfileId}`);
        return recordable(tx, now);
      });
    onTestFinished(() => {
      revoking.mockRestore();
      venue.db.run(sql`update device_profiles
        set capabilities = json_insert(capabilities, '$[#]', 'take-orders')
        where id = ${tillProfileId}
          and not exists (select 1 from json_each(capabilities) where value = 'take-orders')`);
    });
    const refusal = {
      status: 403,
      json: { code: "device.forbidden_action", params: { action: "take-orders" } },
    };
    expect(await preview(saleId)).toEqual(refusal);
    expect(await write(saleId, request({ medium: "receipt" }))).toEqual(refusal);
    expect(written()).toEqual(before);
  });

  it("refuses a till whose profile does not serve the receipt's zone, writing nothing", async () => {
    const { saleId } = await receipt();
    const before = written();
    const refusal = {
      status: 403,
      json: { code: "service_zone.not_allowed", params: { zoneId: venue.zoneId } },
    };
    expect(await preview(saleId, zonedTill)).toEqual(refusal);
    expect(await write(saleId, request({ medium: "receipt" }), zonedTill)).toEqual(refusal);
    expect(written()).toEqual(before);
  });

  it("refuses while the box's time waits to be confirmed, before reading the sale", async () => {
    const waiting = venue.appWith({ backend: gateSeatOnStartClock(venue.backend, () => true) });
    const refusal = { status: 409, json: { code: "clock.unconfirmed", params: {} } };
    // A sale that does not exist: read first, it would answer sale.not_found.
    const missing = randomUUID();
    expect(await preview(missing, adminCookie, waiting)).toEqual(refusal);
    expect(await write(missing, request(), adminCookie, waiting)).toEqual(refusal);
  });

  it("refuses an incomplete customer naming its field, writing nothing", async () => {
    const { saleId } = await receipt();
    const before = written();
    expect(
      await write(saleId, request({ medium: "receipt" }, { ...CUSTOMER, legalName: " " })),
    ).toEqual({
      status: 400,
      json: { code: "invoice.recipient_invalid", params: { field: "legalName" } },
    });
    expect(written()).toEqual(before);
  });

  it("files the credit and the full invoice, queues both records and prints the full invoice then the credit on receipt paper", async () => {
    const { saleId } = await receipt();
    const answer = await write(saleId, request({ medium: "receipt" }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    const [invoiceNumber, creditNumber] = await inTx(venue, async (tx) => [
      await readInvoiceNumber(tx, brandSaleId(invoiceSaleId!)),
      await readInvoiceNumber(tx, brandSaleId(creditSaleId!)),
    ]);
    expect(answer.json).toEqual({
      invoiceSaleId,
      invoiceNumber,
      creditSaleId,
      creditNumber,
      delivery: expect.objectContaining({ medium: "receipt", designation: "original" }),
    });
    expect(
      venue.db.all(
        sql`select credit_sale_id as credit, invoice_sale_id as invoice from sale_reissues
            where original_sale_id = ${saleId}`,
      ),
    ).toEqual([{ credit: creditSaleId, invoice: invoiceSaleId }]);

    const now = venue.clock.now().instant;
    expect(filedInvoicesOf(venue.db, creditSaleId!, now)).toEqual([
      expect.objectContaining({ kind: "F2", total: "-9.00", errors: [] }),
    ]);
    expect(filedInvoicesOf(venue.db, invoiceSaleId!, now)).toEqual([
      expect.objectContaining({ kind: "F1", total: "9.00", errors: [] }),
    ]);
    expect(await filedRecordsOf(venue.db, creditSaleId!)).toEqual([
      { kind: "invoice", state: "pendiente" },
    ]);
    expect(await filedRecordsOf(venue.db, invoiceSaleId!)).toEqual([
      { kind: "invoice", state: "pendiente" },
    ]);

    const printer = receiptPrinterId();
    expect(jobsFor(invoiceSaleId!, creditSaleId!)).toEqual([
      { saleId: invoiceSaleId, printerId: printer },
      { saleId: creditSaleId, printerId: printer },
    ]);
  });

  it("files the credit and the full invoice with the description the receipt was filed with, not the department's current one", async () => {
    const { saleId } = await receipt();
    const [filed] = filedDescriptions(venue, saleId);
    expect(filed).toBeTruthy();
    describeDepartmentOf(venue, saleId, "Changed wording");

    const answer = await write(saleId, request());
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(filedDescriptions(venue, creditSaleId!)).toEqual([filed]);
    expect(filedDescriptions(venue, invoiceSaleId!)).toEqual([filed]);
  });

  it("files a receipt whose department has since lost its description, without reading the department", async () => {
    const { saleId } = await receipt();
    const [filed] = filedDescriptions(venue, saleId);
    expect(filed).toBeTruthy();
    expect(venue.cfg.operationDescriptionDefault).toBeUndefined();
    describeDepartmentOf(venue, saleId, "");

    const answer = await write(saleId, request());
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(filedDescriptions(venue, creditSaleId!)).toEqual([filed]);
    expect(filedDescriptions(venue, invoiceSaleId!)).toEqual([filed]);
  });

  it("reads the department's current description where the seat answers none", async () => {
    const { saleId } = await receipt();
    const none = vi.spyOn(venue.backend, "filedOperationDescription").mockResolvedValue(undefined);
    onTestFinished(() => none.mockRestore());
    describeDepartmentOf(venue, saleId, "Changed wording");

    const answer = await write(saleId, request());
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(filedDescriptions(venue, creditSaleId!)).toEqual(["Changed wording"]);
    expect(filedDescriptions(venue, invoiceSaleId!)).toEqual(["Changed wording"]);
  });

  it("files the credit and the full invoice with the description the receipt's replacement was filed with", async () => {
    const { saleId } = await receipt();
    const replacement = await replacementOf(saleId);
    expect(
      filedInvoicesOf(venue.db, replacement, venue.clock.now().instant).map((record) => [
        record.kind,
        record.description,
      ]),
    ).toEqual([["R5", "Replacement wording"]]);
    expect(filedDescriptions(venue, saleId)).not.toContain("Replacement wording");
    expect(filedDescriptions(venue, saleId)).not.toContain("Changed wording");
    describeDepartmentOf(venue, saleId, "Changed wording");

    const answer = await write(saleId, request());
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(filedDescriptions(venue, creditSaleId!)).toEqual(["Replacement wording"]);
    expect(filedDescriptions(venue, invoiceSaleId!)).toEqual(["Replacement wording"]);
  });

  it("files the credit and the full invoice of a payment on account with the advance's own description, not the department's", async () => {
    const tableLabel = `T-${randomUUID().slice(0, 8)}`;
    const billId = await inTx(venue, async (tx) => {
      const table = await createTable(tx, { label: tableLabel, zoneId: venue.zoneId });
      const { tabId } = await openPartyTab(tx, venue.cfg, {
        tableId: table.id,
        lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "3" }],
      });
      return tabId;
    });
    await fixture.payPart(venue, billId, { cash: "3.00" }, { ownReceipt: true });
    const [advance] = await inTx(venue, (tx) =>
      tx.select().from(billAdvances).where(eq(billAdvances.workingOrderId, billId)),
    );
    const advanceWords = receiptLabelsFor("es-ES").paymentOnAccount;
    expect(filedDescriptions(venue, advance!.advanceSaleId)).toEqual([advanceWords]);
    describeDepartmentOf(venue, advance!.advanceSaleId, "Changed wording");

    const answer = await write(advance!.advanceSaleId, request());
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(filedDescriptions(venue, creditSaleId!)).toEqual([advanceWords]);
    expect(filedDescriptions(venue, invoiceSaleId!)).toEqual([advanceWords]);
  });

  it("refuses an A4 printer the till's profile does not list, writing nothing", async () => {
    const unlisted = await inTx(venue, (tx) =>
      insertA4Printer(tx, { name: "Back office", host: "10.255.0.5" }),
    );
    onTestFinished(() => {
      venue.db.run(sql`delete from printers where id = ${unlisted}`);
    });
    const { saleId } = await receipt();
    const before = written();
    expect(await write(saleId, request({ medium: "a4", pagePrinterId: unlisted }))).toEqual({
      status: 409,
      json: { code: "invoice_delivery.printer_invalid", params: {} },
    });
    expect(written()).toEqual(before);
  });

  it("refuses receipt paper that names a printer, even the till's own receipt printer, writing nothing", async () => {
    const { saleId } = await receipt();
    const before = written();
    expect(
      await write(saleId, request({ medium: "receipt", printerId: receiptPrinterId() })),
    ).toEqual({
      status: 409,
      json: { code: "invoice_delivery.printer_invalid", params: {} },
    });
    expect(written()).toEqual(before);
  });

  it("sends a full invoice chosen on A4 to the office printer and prints the credit on receipt paper", async () => {
    const { saleId } = await receipt();
    const answer = await write(saleId, request({ medium: "a4", pagePrinterId: officeId }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(answer.json).toMatchObject({
      delivery: { medium: "a4", designation: "original" },
    });
    expect(
      venue.db.all(
        sql`select medium, request_key as requestKey from invoice_deliveries
            where sale_id = ${invoiceSaleId}`,
      ),
    ).toEqual([{ medium: "a4", requestKey: `reissue:${invoiceSaleId}` }]);
    expect(jobsFor(invoiceSaleId!, creditSaleId!)).toEqual([
      { saleId: invoiceSaleId, printerId: officeId },
      { saleId: creditSaleId, printerId: receiptPrinterId() },
    ]);
  });

  /** An app that may email invoices, from an address set on every department for this test. */
  const mailingApp = () => {
    const saved = venue.db.all<{ id: string; receiptText: string | null }>(
      sql`select id, receipt_text as receiptText from departments`,
    );
    onTestFinished(() => {
      for (const { id, receiptText } of saved)
        venue.db.run(sql`update departments set receipt_text = ${receiptText} where id = ${id}`);
    });
    // The address invoices are emailed from; the departments' other receipt settings stay.
    venue.db.run(sql`update departments
      set receipt_text = json_set(coalesce(receipt_text, '{}'), '$.email', 'invoices@example.test')`);
    return venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
  };

  it("emails the full invoice and its credit to the same address, printing neither document, and a second press adds nothing", async () => {
    const mailing = mailingApp();
    const { saleId } = await receipt();
    const answer = await write(
      saleId,
      request({ medium: "email", recipient: "ana@example.com" }),
      adminCookie,
      mailing,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(answer.json).toMatchObject({ delivery: { medium: "email", designation: "original" } });
    const deliveries = () =>
      venue.db.all(
        sql`select sale_id as saleId, medium, designation, recipient from invoice_deliveries
            where sale_id in (${invoiceSaleId}, ${creditSaleId}) order by rowid`,
      );
    const sent = { medium: "email", designation: "original", recipient: "ana@example.com" };
    expect(deliveries()).toEqual([
      { saleId: invoiceSaleId, ...sent },
      { saleId: creditSaleId, ...sent },
    ]);
    expect(jobsFor(invoiceSaleId!, creditSaleId!)).toEqual([]);

    const again = await write(
      saleId,
      request({ medium: "email", recipient: "ana@example.com" }),
      adminCookie,
      mailing,
    );
    expect(again.json).toMatchObject({ code: "sale.reissue_not_admitted" });
    expect(deliveries()).toHaveLength(2);
    expect(jobsFor(invoiceSaleId!, creditSaleId!)).toEqual([]);
  });

  /** What the dashboard's undelivered-invoice alert says of `saleId`, if it lists it. */
  const alertOf = async (saleId: string) =>
    (
      await withTransaction(venue.db, (tx) =>
        invoiceDeliveryAlertSource().read({
          tx,
          now: new Date(),
        }),
      )
    ).find(({ key }) => key === `invoice_delivery.undelivered:${saleId}`);

  it("stops listing a receipt whose email failed once it is made a full invoice", async () => {
    const { saleId } = await receipt();
    await fixture.markDelivered(
      venue,
      saleId,
      { medium: "email", recipient: "ana@example.com" },
      "failed",
    );
    expect(await alertOf(saleId)).toMatchObject({ params: { receipt: true } });

    const answer = await write(saleId, request());
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await alertOf(saleId)).toBeUndefined();
  });

  it("still lists a receipt's partial correction whose email failed once the receipt is made a full invoice", async () => {
    const { saleId } = await receipt();
    const correction = await givenBack(saleId, "3.00");
    await fixture.markDelivered(
      venue,
      correction,
      { medium: "email", recipient: "ana@example.com" },
      "failed",
    );
    const listed = await alertOf(correction);
    expect(listed).toMatchObject({
      params: { invoice: expect.stringMatching(/^R\//), receiptCorrection: true },
    });

    const answer = await write(saleId, request());
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await alertOf(correction)).toEqual(listed);
  });

  it("stops listing a receipt's replacement whose email failed once the receipt is made a full invoice, still listing the credit's failed email", async () => {
    const { saleId } = await receipt();
    const replacement = await replacementOf(saleId);
    await fixture.markDelivered(
      venue,
      replacement,
      { medium: "email", recipient: "ana@example.com" },
      "failed",
    );
    expect(await alertOf(replacement)).toMatchObject({ params: { receiptReplacement: true } });

    const answer = await write(
      saleId,
      request({ medium: "email", recipient: "ana@example.com" }),
      adminCookie,
      mailingApp(),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await alertOf(replacement)).toBeUndefined();

    const { creditSaleId } = answer.json as Record<string, string>;
    venue.db.run(sql`update invoice_deliveries
      set status = 'failed', failure_code = 'transport_failed', reported_at = created_at
      where sale_id = ${creditSaleId}`);
    expect(await alertOf(creditSaleId!)).toMatchObject({ params: { receiptCredit: true } });
  });

  it("lists a receipt's replacement whose email failed when it is filed after the receipt was made a full invoice", async () => {
    const { saleId } = await receipt();
    const answer = await write(saleId, request());
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);

    const replacement = await replacementOf(saleId);
    await fixture.markDelivered(
      venue,
      replacement,
      { medium: "email", recipient: "ana@example.com" },
      "failed",
    );
    expect(await alertOf(replacement)).toMatchObject({ params: { receiptReplacement: true } });
  });

  it("lists the credit on the dashboard as a receipt's credit, linking nowhere, once its email fails", async () => {
    const answer = await write(
      (await receipt()).saleId,
      request({ medium: "email", recipient: "ana@example.com" }),
      adminCookie,
      mailingApp(),
    );
    const { creditSaleId } = answer.json as Record<string, string>;
    expect(await alertOf(creditSaleId!)).toBeUndefined();

    venue.db.run(sql`update invoice_deliveries
      set status = 'failed', failure_code = 'transport_failed', reported_at = created_at
      where sale_id = ${creditSaleId}`);
    expect(await alertOf(creditSaleId!)).toEqual({
      key: `invoice_delivery.undelivered:${creditSaleId}`,
      code: "invoice_delivery.failed",
      params: { invoice: expect.stringMatching(/\S/), receiptCredit: true },
      severity: "error",
      since: expect.any(String),
    });
  });

  it("records the credit as undelivered, listing it on the dashboard, and keeps the full invoice's email queued and answered when only the credit's email cannot be reserved", async () => {
    const mailing = mailingApp();
    const { saleId } = await receipt();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    venue.db.run(sql`create temp trigger refuse_credit_delivery before insert on invoice_deliveries
      when new.request_key like 'reissue-credit:%' and new.status is not 'failed'
      begin select raise(abort, 'credit delivery refused'); end`);
    onTestFinished(() => {
      venue.db.run(sql`drop trigger if exists temp.refuse_credit_delivery`);
    });
    const answer = await write(
      saleId,
      request({ medium: "email", recipient: "ana@example.com" }),
      adminCookie,
      mailing,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(answer.json).toMatchObject({ delivery: { medium: "email", designation: "original" } });
    expect(
      venue.db.all(sql`select d.sale_id as saleId, o.kind from invoice_deliveries d
          join outgoing_mail o on o.subject_id = d.id
          where d.sale_id in (${invoiceSaleId}, ${creditSaleId})`),
    ).toEqual([{ saleId: invoiceSaleId, kind: "invoice" }]);
    expect(
      venue.db.all(sql`select medium, recipient, status from invoice_deliveries
          where sale_id = ${creditSaleId}`),
    ).toEqual([{ medium: "email", recipient: "ana@example.com", status: "failed" }]);
    expect(await alertOf(creditSaleId!)).toMatchObject({
      code: "invoice_delivery.failed",
      params: { receiptCredit: true },
    });
    expect(await alertOf(invoiceSaleId!)).toBeUndefined();
  });

  it("keeps the filing, and the full invoice's email queued and answered, when the credit's email and its undelivered record both cannot be written", async () => {
    const mailing = mailingApp();
    const { saleId } = await receipt();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    venue.db.run(sql`create temp trigger refuse_credit_delivery before insert on invoice_deliveries
      when new.request_key like 'reissue-credit:%'
      begin select raise(abort, 'credit delivery refused'); end`);
    onTestFinished(() => {
      venue.db.run(sql`drop trigger if exists temp.refuse_credit_delivery`);
    });
    const answer = await write(
      saleId,
      request({ medium: "email", recipient: "ana@example.com" }),
      adminCookie,
      mailing,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(answer.json).toMatchObject({ delivery: { medium: "email", designation: "original" } });
    expect(
      venue.db.all(sql`select d.sale_id as saleId, o.kind from invoice_deliveries d
          join outgoing_mail o on o.subject_id = d.id
          where d.sale_id in (${invoiceSaleId}, ${creditSaleId})`),
    ).toEqual([{ saleId: invoiceSaleId, kind: "invoice" }]);
    expect(
      venue.db.all(sql`select id from invoice_deliveries where sale_id = ${creditSaleId}`),
    ).toEqual([]);
    for (const filed of [creditSaleId!, invoiceSaleId!])
      expect(await filedRecordsOf(venue.db, filed)).toEqual([
        { kind: "invoice", state: "pendiente" },
      ]);
    expect(
      venue.db.all(sql`select original_sale_id as originalSaleId from sale_reissues
          where credit_sale_id = ${creditSaleId}`),
    ).toEqual([{ originalSaleId: saleId }]);
    expect(warned).toHaveBeenCalledTimes(2);
    expect(warned).toHaveBeenCalledWith(
      "receipt.optional_document_failed",
      expect.objectContaining({ operation: "deliverReissueCredit", saleId: creditSaleId }),
    );
  });

  it("still emails the credit when the full invoice's email cannot be reserved, answering no delivery", async () => {
    const mailing = mailingApp();
    const { saleId } = await receipt();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    venue.db.run(sql`create temp trigger refuse_invoice_delivery before insert on invoice_deliveries
      when new.request_key like 'reissue:%'
      begin select raise(abort, 'invoice delivery refused'); end`);
    onTestFinished(() => {
      venue.db.run(sql`drop trigger if exists temp.refuse_invoice_delivery`);
    });
    const answer = await write(
      saleId,
      request({ medium: "email", recipient: "ana@example.com" }),
      adminCookie,
      mailing,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(answer.json).toMatchObject({ delivery: null });
    expect(
      venue.db.all(sql`select d.sale_id as saleId, d.recipient, o.kind from invoice_deliveries d
          join outgoing_mail o on o.subject_id = d.id
          where d.sale_id in (${invoiceSaleId}, ${creditSaleId})`),
    ).toEqual([{ saleId: creditSaleId, recipient: "ana@example.com", kind: "invoice" }]);
    expect(warned).toHaveBeenCalledWith(
      "receipt.optional_document_failed",
      expect.objectContaining({ operation: "deliverReissue", saleId: invoiceSaleId }),
    );
  });

  it("keeps the full invoice's print and answer, recording the credit as undelivered, when only the credit's print cannot be queued, on receipt paper and on A4", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    venue.db.run(sql`create temp trigger refuse_credit_print before insert on print_jobs
      when new.sale_id in (select credit_sale_id from sale_reissues)
      begin select raise(abort, 'credit print refused'); end`);
    onTestFinished(() => {
      venue.db.run(sql`drop trigger if exists temp.refuse_credit_print`);
    });
    const paper = await write((await receipt()).saleId, request({ medium: "receipt" }));
    expect(paper.status, JSON.stringify(paper.json)).toBe(200);
    expect(paper.json).toMatchObject({ delivery: { medium: "receipt", designation: "original" } });
    const onPaper = paper.json as Record<string, string>;
    expect(jobsFor(onPaper.invoiceSaleId!, onPaper.creditSaleId!)).toEqual([
      { saleId: onPaper.invoiceSaleId, printerId: receiptPrinterId() },
    ]);

    const office = await write(
      (await receipt()).saleId,
      request({ medium: "a4", pagePrinterId: officeId }),
    );
    expect(office.status, JSON.stringify(office.json)).toBe(200);
    expect(office.json).toMatchObject({ delivery: { medium: "a4", designation: "original" } });
    const onA4 = office.json as Record<string, string>;
    expect(jobsFor(onA4.invoiceSaleId!, onA4.creditSaleId!)).toEqual([
      { saleId: onA4.invoiceSaleId, printerId: officeId },
    ]);
    for (const { creditSaleId } of [onPaper, onA4]) {
      expect(
        venue.db.all(sql`select medium, status from invoice_deliveries
            where sale_id = ${creditSaleId}`),
      ).toEqual([{ medium: "receipt", status: "failed" }]);
      expect(await alertOf(creditSaleId!)).toMatchObject({ params: { receiptCredit: true } });
    }
    expect(warned).toHaveBeenCalledWith(
      "receipt.optional_document_failed",
      expect.objectContaining({ operation: "deliverReissueCredit", saleId: onA4.creditSaleId }),
    );
  });

  it("files both documents but prints nothing on a till whose profile may not print receipts", async () => {
    await mayPrintReceipts(false);
    onTestFinished(() => mayPrintReceipts(true));
    const { saleId } = await receipt();
    const paper = await write(saleId, request({ medium: "receipt" }));
    expect(paper.status, JSON.stringify(paper.json)).toBe(200);
    expect(paper.json).toMatchObject({ delivery: null });
    const onPaper = paper.json as Record<string, string>;
    expect(jobsFor(onPaper.invoiceSaleId!, onPaper.creditSaleId!)).toEqual([]);

    const office = await write(
      (await receipt()).saleId,
      request({ medium: "a4", pagePrinterId: officeId }),
    );
    expect(office.json).toMatchObject({ delivery: { medium: "a4" } });
    const onA4 = office.json as Record<string, string>;
    expect(jobsFor(onA4.invoiceSaleId!, onA4.creditSaleId!)).toEqual([
      { saleId: onA4.invoiceSaleId, printerId: officeId },
    ]);
  });

  it("still answers the documents it filed, with no delivery, when sending the full invoice fails, and still prints the credit", async () => {
    const { saleId } = await receipt();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    venue.db.run(sql`create temp trigger refuse_reissue_delivery before insert on invoice_deliveries
      begin select raise(abort, 'delivery refused'); end`);
    onTestFinished(() => {
      venue.db.run(sql`drop trigger if exists temp.refuse_reissue_delivery`);
    });
    const before = written();
    const answer = await write(saleId, request({ medium: "a4", pagePrinterId: officeId }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      invoiceSaleId: expect.any(String),
      creditSaleId: expect.any(String),
      delivery: null,
    });
    expect(written()).toEqual({
      ...before,
      sales: before.sales + 2,
      reissues: before.reissues + 1,
      records: before.records + 2,
      jobs: before.jobs + 1,
    });
    const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
    expect(jobsFor(invoiceSaleId!, creditSaleId!)).toEqual([
      { saleId: creditSaleId, printerId: receiptPrinterId() },
    ]);
    expect(warned).toHaveBeenCalledWith(
      "receipt.optional_document_failed",
      expect.objectContaining({ saleId: invoiceSaleId }),
    );
  });

  describe("when a document was queued no way", () => {
    /** Gives the first till this receipt printer, or none, for this test. */
    const tillPrintsOn = (id: string | null) => {
      const before = receiptPrinterId();
      const set = (to: string | null) =>
        venue.db.run(
          sql`update devices set receipt_printer_id = ${to} where id = ${venue.deviceId}`,
        );
      set(id);
      onTestFinished(() => {
        set(before);
      });
    };

    const switchedOff = (id: string) => {
      const set = (active: number) =>
        venue.db.run(sql`update printers set active = ${active} where id = ${id}`);
      set(0);
      onTestFinished(() => {
        set(1);
      });
    };

    /** Makes this receipt printer the first till's one for full invoices, for this test. */
    const fullInvoicesOn = async (printerId: string) => {
      const [before] = venue.db.all<{ lists: string }>(
        sql`select printer_lists as lists from device_profiles where id = ${tillProfileId}`,
      );
      await inTx(venue, (tx) =>
        listInvoicePrinter(tx, {
          profileId: tillProfileId,
          printerId,
          isDefault: true,
        }),
      );
      onTestFinished(() => {
        venue.db.run(sql`update device_profiles set printer_lists = ${before!.lists}
          where id = ${tillProfileId}`);
      });
    };

    const refusedDeliveries = () => {
      const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      onTestFinished(() => warned.mockRestore());
      venue.db.run(sql`create temp trigger refuse_queueing before insert on print_jobs
        when new.sale_id is not null begin select raise(abort, 'queueing refused'); end`);
      onTestFinished(() => {
        venue.db.run(sql`drop trigger if exists temp.refuse_queueing`);
      });
    };

    /** Makes a paid receipt a full invoice sent `delivery`, answering both documents. */
    async function made(delivery?: unknown, app = venue.app) {
      const { saleId, billId } = await receipt();
      const answer = await write(saleId, request(delivery), adminCookie, app);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const { invoiceSaleId, creditSaleId } = answer.json as Record<string, string>;
      return {
        billId,
        invoice: invoiceSaleId!,
        credit: creditSaleId!,
        delivery: answer.json.delivery as unknown,
      };
    }

    const attempts = (saleId: string) =>
      venue.db.all<{ medium: string; status: string; recipient: string | null }>(
        sql`select medium, status, recipient from invoice_deliveries
            where sale_id = ${saleId} order by generation`,
      );

    const bothListed = async ({ invoice, credit }: { invoice: string; credit: string }) => {
      expect(await alertsOf(venue, invoice)).toEqual(["failed"]);
      expect(await alertsOf(venue, credit)).toEqual(["failed"]);
    };

    const neitherListed = async ({ invoice, credit }: { invoice: string; credit: string }) => {
      expect(await alertsOf(venue, invoice)).toEqual([]);
      expect(await alertsOf(venue, credit)).toEqual([]);
    };

    const NOTHING_QUEUED: [why: string, arrange: () => unknown, delivery: () => unknown][] = [
      ["the till has no receipt printer", () => tillPrintsOn(null), () => ({ medium: "receipt" })],
      [
        "its receipt printer is switched off",
        () => switchedOff(receiptPrinterId()),
        () => ({ medium: "receipt" }),
      ],
      [
        "its profile may not print receipts",
        async () => {
          await mayPrintReceipts(false);
          onTestFinished(() => mayPrintReceipts(true));
        },
        () => ({ medium: "receipt" }),
      ],
      ["queueing receipt paper fails", refusedDeliveries, () => ({ medium: "receipt" })],
      [
        "queueing the office printer fails",
        refusedDeliveries,
        () => ({ medium: "a4", pagePrinterId: officeId }),
      ],
      ["the request chose no way", () => undefined, () => undefined],
    ];

    it.each(NOTHING_QUEUED)(
      "lists the full invoice and its credit once each when %s",
      async (_, arrange, delivery) => {
        await arrange();
        const documents = await made(delivery());

        expect(documents.delivery).toBeNull();
        expect(jobsFor(documents.invoice, documents.credit)).toEqual([]);
        expect(attempts(documents.invoice)).toHaveLength(1);
        expect(attempts(documents.credit)).toHaveLength(1);
        await bothListed(documents);
      },
    );

    it.each([
      ["receipt paper", () => ({ medium: "receipt" })],
      ["the office printer", () => ({ medium: "a4", pagePrinterId: officeId })],
    ])("lists neither when both were queued, the full invoice on %s", async (_, delivery) => {
      const documents = await made(delivery());

      expect(jobsFor(documents.invoice, documents.credit)).toHaveLength(2);
      await neitherListed(documents);
      await printOwedTickets(
        { db: venue.db, backend: venue.backend, cfg: venue.cfg, log: () => {} },
        new Date(Date.now() + 11 * 60_000),
      );
      expect(jobsFor(documents.invoice, documents.credit)).toHaveLength(2);
    });

    it("lists only the credit when the full invoice goes to the office and the till has no receipt printer", async () => {
      tillPrintsOn(null);
      const { invoice, credit } = await made({ medium: "a4", pagePrinterId: officeId });

      expect(jobsFor(invoice, credit)).toEqual([{ saleId: invoice, printerId: officeId }]);
      expect(await alertsOf(venue, invoice)).toEqual([]);
      expect(await alertsOf(venue, credit)).toEqual(["failed"]);
    });

    describe("and the full invoice is sent later", () => {
      type Documents = { invoice: string; credit: string };
      const ANA = "ana@example.com";

      const post = (path: string, body: unknown, app = venue.app) =>
        send(app, adminCookie, "POST", path, body);

      const email = (app: BillVenue["app"], path: string, requestKey: string = randomUUID()) =>
        post(path, { medium: "email", recipient: ANA, requestKey }, app);

      const deliveries = (saleId: string) => `/api/transactions/${saleId}/deliveries`;

      const print = (saleId: string, printerId: string, requestKey: string = randomUUID()) =>
        post(deliveries(saleId), { medium: "print", printerId, requestKey });

      const ok = (answer: Awaited<ReturnType<typeof send>>) => {
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        return answer.json;
      };

      const printed = (...saleIds: string[]) => {
        for (const saleId of saleIds)
          venue.db.run(sql`update print_jobs set status = 'done', delivered_at = created_at
            where sale_id = ${saleId}`);
        venue.db.run(sql`update invoice_deliveries set status = 'sent', completed_at = created_at
          where print_job_id in (select id from print_jobs where status = 'done')`);
      };

      const gaveUp = (saleId: string) =>
        venue.db
          .run(sql`update print_jobs set status = 'failed', attempts = ${MAX_DELIVERY_ATTEMPTS},
          last_error = 'refused' where sale_id = ${saleId}`);

      /** Made on a till with no receipt printer, so neither document was queued. */
      async function unsent(app = venue.app) {
        const till = receiptPrinterId();
        tillPrintsOn(null);
        const documents = await made({ medium: "receipt" }, app);
        await bothListed(documents);
        return { ...documents, till };
      }

      const EMAILED = [
        { medium: "receipt", status: "failed", recipient: null },
        { medium: "email", status: "queued", recipient: ANA },
      ];

      const emailedOnce = ({ invoice, credit }: Documents, status: string) => {
        for (const saleId of [invoice, credit])
          expect(attempts(saleId)).toEqual([EMAILED[0], { ...EMAILED[1], status }]);
      };

      it("emails its credit to the same address, once however often the request is sent, clearing both alerts", async () => {
        const app = mailingApp();
        const documents = await unsent(app);
        const requestKey = randomUUID();
        const first = ok(await email(app, deliveries(documents.invoice), requestKey));

        expect(first).toMatchObject({ medium: "email", designation: "original" });
        await neitherListed(documents);
        expect(ok(await email(app, deliveries(documents.invoice), requestKey))).toEqual(first);
        emailedOnce(documents, "queued");

        await mailEnds(venue, "sent", documents.invoice, documents.credit);
        expect(ok(await email(app, deliveries(documents.invoice), requestKey))).toMatchObject({
          id: first.id,
        });
        emailedOnce(documents, "sent");
        await neitherListed(documents);

        expect(ok(await email(app, deliveries(documents.invoice)))).toMatchObject({
          designation: "duplicate",
        });
        expect(attempts(documents.credit)).toHaveLength(2);
        expect(jobsFor(documents.invoice, documents.credit)).toEqual([]);
      });

      it("lists both again when their email fails for good, and a retry sends both once", async () => {
        const app = mailingApp();
        const documents = await unsent(app);
        const requestKey = randomUUID();
        const first = ok(await email(app, deliveries(documents.invoice), requestKey));
        await mailEnds(venue, "failed", documents.invoice, documents.credit);
        await bothListed(documents);
        ok(await email(app, deliveries(documents.invoice), requestKey));
        emailedOnce(documents, "failed");

        const path = `${deliveries(documents.invoice)}/${String(first.id)}/retry`;
        const retry = { requestKey: randomUUID() };
        const again = ok(await post(path, retry, app));
        expect(ok(await post(path, retry, app))).toEqual(again);
        for (const saleId of [documents.invoice, documents.credit])
          expect(attempts(saleId)).toEqual([
            EMAILED[0],
            { ...EMAILED[1], status: "failed" },
            EMAILED[1],
          ]);
        await neitherListed(documents);
      });

      describe("while its print waits at a switched-off printer", () => {
        const jobs = (...saleIds: string[]) =>
          saleIds.flatMap((saleId) =>
            venue.db.all<{ status: string; error: string | null }>(
              sql`select status, last_error as error from print_jobs where sale_id = ${saleId}`,
            ),
          );

        async function waitingHere(app: BillVenue["app"]) {
          const documents = await made({ medium: "receipt" }, app);
          switchedOff(receiptPrinterId());
          return documents;
        }

        it.each<[string, (documents: Documents) => unknown]>([
          ["both wait", () => undefined],
          [
            "its own print gave up and the credit's waits",
            ({ invoice }) => {
              gaveUp(invoice);
              venue.db.run(sql`update invoice_deliveries set status = 'failed',
                reported_at = created_at where sale_id = ${invoice}`);
            },
          ],
        ])(
          "emails it with its credit when %s, listing both only if the emails fail",
          async (_, set) => {
            const app = mailingApp();
            const documents = await waitingHere(app);
            const { invoice, credit } = documents;
            await set(documents);
            await bothListed(documents);
            ok(await email(app, deliveries(invoice)));

            expect(jobs(credit)).toEqual([{ status: "failed", error: "print_job.moved" }]);
            expect(jobs(invoice)).toEqual([expect.objectContaining({ status: "failed" })]);
            for (const saleId of [invoice, credit])
              expect(attempts(saleId).at(-1)).toEqual(EMAILED[1]);
            await neitherListed(documents);
            await mailEnds(venue, "failed", invoice, credit);
            await bothListed(documents);
          },
        );

        it("refuses the email, ending neither print, while an agent prints the credit", async () => {
          const app = mailingApp();
          const { invoice, credit } = await waitingHere(app);
          venue.db.run(sql`update print_jobs set status = 'printing', claimed_at = created_at
            where sale_id = ${credit}`);
          const before = [jobs(invoice, credit), attempts(invoice), attempts(credit)];
          expect(await email(app, deliveries(invoice))).toMatchObject({
            status: 409,
            json: { code: "invoice_delivery.active" },
          });

          expect([jobs(invoice, credit), attempts(invoice), attempts(credit)]).toEqual(before);
        });

        it("emails it alone once the credit has printed", async () => {
          const app = mailingApp();
          const { invoice, credit } = await waitingHere(app);
          printed(credit);
          ok(await email(app, deliveries(invoice)));

          expect(attempts(invoice).at(-1)).toEqual(EMAILED[1]);
          expect(attempts(credit).filter(({ medium }) => medium === "email")).toEqual([]);
        });
      });

      it("offers no email of a listed receipt once it is made a full invoice", async () => {
        const { saleId } = await receipt();
        await inTx(venue, (tx) => recordReceiptUndelivered(tx, saleId, null));
        const read = () =>
          inTx(venue, (tx) => readReceiptEmailDeliveries(tx, saleId, { emailAvailable: true }));
        expect(await read()).toMatchObject({
          undelivered: true,
          actions: { email: { designation: "original" } },
        });
        expect((await write(saleId, request())).status).toBe(200);

        const after = await read();
        expect(after).toMatchObject({ actions: { email: null } });
        expect(after).not.toHaveProperty("undelivered");
      });

      it("prints it at the office and its credit on receipt paper, once however often the request is sent", async () => {
        const { till, ...documents } = await unsent();
        tillPrintsOn(till);
        const requestKey = randomUUID();
        const first = ok(await print(documents.invoice, officeId, requestKey));

        expect(ok(await print(documents.invoice, officeId, requestKey))).toEqual(first);
        const jobs = [
          { saleId: documents.invoice, printerId: officeId },
          { saleId: documents.credit, printerId: till },
        ];
        expect(jobsFor(documents.invoice, documents.credit)).toEqual(jobs);
        expect(
          venue.db.all(sql`select receipt_copy as copy from print_jobs
            where sale_id = ${documents.credit}`),
        ).toEqual([{ copy: 0 }]);
        printed(documents.credit);
        await neitherListed(documents);
        ok(await print(documents.invoice, officeId, requestKey));
        expect(jobsFor(documents.invoice, documents.credit)).toEqual(jobs);
      });

      it("keeps the credit listed when the full invoice prints at the office and the till has no receipt printer", async () => {
        const { invoice, credit } = await unsent();
        ok(await print(invoice, officeId));

        expect(jobsFor(invoice, credit)).toEqual([{ saleId: invoice, printerId: officeId }]);
        expect(await alertsOf(venue, invoice)).toEqual([]);
        expect(await alertsOf(venue, credit)).toEqual(["failed"]);
      });

      describe("on a till with a receipt printer but none for full invoices", () => {
        /** The till's profile lists no printer for full invoices, for this test. */
        const noInvoicePrinter = () => {
          const [before] = venue.db.all<{ lists: string }>(
            sql`select printer_lists as lists from device_profiles where id = ${tillProfileId}`,
          );
          const set = (lists: string) =>
            venue.db.run(sql`update device_profiles set printer_lists = ${lists}
              where id = ${tillProfileId}`);
          set(JSON.stringify({ ...JSON.parse(before!.lists), invoice: undefined }));
          onTestFinished(() => {
            set(before!.lists);
          });
        };

        const read = async (saleId: string) =>
          ok(await send(venue.app, adminCookie, "GET", deliveries(saleId)));

        const markings = (saleId: string) =>
          venue.db
            .all<{ copy: number }>(
              sql`select receipt_copy as copy from print_jobs where sale_id = ${saleId} order by rowid`,
            )
            .map(({ copy }) => (copy === 1 ? "copy" : "original"));

        const reprint = (saleId: string) => post(`/api/transactions/${saleId}/reprint`, {});

        async function unsentHere(app = venue.app) {
          const { till, ...documents } = await unsent(app);
          tillPrintsOn(till);
          noInvoicePrinter();
          return { ...documents, till };
        }

        /** Print again as the till sends it: to the printer the status offers, else as a copy. */
        const PRESSES: [route: string, press: (saleId: string) => ReturnType<typeof reprint>][] = [
          [
            "the printer its status offers",
            async (saleId) => {
              const { actions } = (await read(saleId)) as unknown as InvoiceDeliveryStatus;
              return print(saleId, actions.print!.printers[0]!.id);
            },
          ],
          ["the reprint route", reprint],
        ];

        it("offers the receipt printer until its original has gone out", async () => {
          const { till, ...documents } = await unsentHere();
          const [printer] = venue.db.all<{ name: string }>(
            sql`select name from printers where id = ${till}`,
          );
          expect(await read(documents.invoice)).toMatchObject({
            actions: {
              print: {
                printers: [{ id: till, name: printer!.name, kind: "receipt" }],
                designation: "original",
              },
            },
          });
          ok(await reprint(documents.invoice));
          printed(documents.invoice);
          expect(await read(documents.invoice)).toMatchObject({ actions: { print: null } });
        });

        it.each(PRESSES)(
          "prints both once as originals by %s, clearing both alerts, then a marked copy",
          async (_, press) => {
            const { till, ...documents } = await unsentHere();
            await bothListed(documents);
            ok(await press(documents.invoice));

            expect(jobsFor(documents.invoice, documents.credit)).toEqual([
              { saleId: documents.invoice, printerId: till },
              { saleId: documents.credit, printerId: till },
            ]);
            expect(markings(documents.invoice)).toEqual(["original"]);
            expect(markings(documents.credit)).toEqual(["original"]);
            printed(documents.invoice, documents.credit);
            await neitherListed(documents);

            ok(await reprint(documents.invoice));
            expect(markings(documents.invoice)).toEqual(["original", "copy"]);
            expect(markings(documents.credit)).toEqual(["original"]);
          },
        );

        it("offers and prints both on the receipt printer from its reopened bill", async () => {
          const { till, ...documents } = await unsentHere();
          ok(await reopenInPlace(venue, documents.billId, { cookie: adminCookie }));
          const path = `/api/sales/${documents.billId}/deliveries`;
          expect(ok(await send(venue.app, adminCookie, "GET", path))).toMatchObject({
            actions: { print: { printers: [{ id: till }], designation: "original" } },
          });
          ok(await post(path, { medium: "print", printerId: till, requestKey: randomUUID() }));

          expect(jobsFor(documents.invoice, documents.credit)).toEqual([
            { saleId: documents.invoice, printerId: till },
            { saleId: documents.credit, printerId: till },
          ]);
          expect(markings(documents.invoice)).toEqual(["original"]);
        });

        it("prints one already emailed as a copy", async () => {
          const app = mailingApp();
          const { invoice, credit } = await unsentHere(app);
          ok(await email(app, deliveries(invoice)));
          await mailEnds(venue, "sent", invoice, credit);
          expect(await read(invoice)).toMatchObject({ actions: { print: null } });
          ok(await reprint(invoice));

          expect(markings(invoice)).toEqual(["copy"]);
          expect(markings(credit)).toEqual([]);
        });

        it("prints the listed credit, pressed by itself, once as its original and then as a copy", async () => {
          const { credit } = await unsentHere();
          const copies = () =>
            venue.db.all(
              sql`select sale_id as saleId from receipt_reprints where sale_id = ${credit}`,
            );
          ok(await reprint(credit));
          expect(markings(credit)).toEqual(["original"]);
          expect(copies()).toEqual([]);

          ok(await reprint(credit));
          printed(credit);
          ok(await reprint(credit));
          expect(markings(credit)).toEqual(["original", "copy", "copy"]);
          expect(copies()).toHaveLength(2);
        });

        it("resends on the receipt printer a print that gave up there", async () => {
          const { till, ...documents } = await unsentHere();
          ok(await print(documents.invoice, till));
          gaveUp(documents.invoice);
          venue.db.run(sql`update invoice_deliveries set status = 'failed', reported_at = created_at
            where sale_id = ${documents.invoice}`);
          ok(await post(`/api/transactions/${documents.invoice}/receipt-print/retry`, {}));

          expect(jobsFor(documents.invoice)).toHaveLength(2);
        });

        it("prints the full invoice Change customer files there once, but not the old invoice's corrective", async () => {
          const till = receiptPrinterId();
          tillPrintsOn(null);
          const sold = await fixture.fullInvoice(venue, { cash: "37.00" });
          const moved = await moveTo({ venue }, sold.saleId);
          tillPrintsOn(till);
          noInvoicePrinter();
          const [link] = venue.db.all<{ corrective: string }>(
            sql`select credit_sale_id as corrective from sale_reissues where invoice_sale_id = ${moved}`,
          );
          const refused = { status: 409, json: { code: "invoice_delivery.printer_invalid" } };

          expect(await read(link!.corrective)).toMatchObject({ actions: { print: null } });
          expect(await print(link!.corrective, till)).toMatchObject(refused);
          expect(await read(moved)).toMatchObject({
            actions: { print: { printers: [{ id: till }], designation: "original" } },
          });
          ok(await reprint(moved));
          printed(moved);

          expect(jobsFor(moved, link!.corrective)).toEqual([{ saleId: moved, printerId: till }]);
          expect(markings(moved)).toEqual(["original"]);
          expect(await read(moved)).toMatchObject({ actions: { print: null } });
          expect(await print(moved, till)).toMatchObject(refused);
        });
      });

      it("prints the credit no second time while its first print waits", async () => {
        const { till, ...documents } = await unsent();
        tillPrintsOn(till);
        ok(await print(documents.invoice, officeId));
        gaveUp(documents.invoice);
        venue.db.run(sql`update invoice_deliveries set status = 'failed', reported_at = created_at
          where sale_id = ${documents.invoice}`);
        ok(await print(documents.invoice, officeId));

        expect(jobsFor(documents.invoice)).toHaveLength(2);
        expect(jobsFor(documents.credit)).toEqual([{ saleId: documents.credit, printerId: till }]);
      });

      it("leaves out the corrective Change customer files, which is sent by itself", async () => {
        const app = mailingApp();
        tillPrintsOn(null);
        const sold = await fixture.fullInvoice(venue, { cash: "37.00" });
        const moved = await moveTo({ venue }, sold.saleId);
        const [link] = venue.db.all<{ corrective: string }>(
          sql`select credit_sale_id as corrective from sale_reissues where invoice_sale_id = ${moved}`,
        );
        const before = attempts(link!.corrective);
        expect(await alertsOf(venue, link!.corrective)).toEqual(["failed"]);
        ok(await email(app, deliveries(moved)));

        expect(attempts(link!.corrective)).toEqual(before);
      });

      type Copy = (
        invoice: string,
        till: string,
        app: BillVenue["app"],
      ) => ReturnType<typeof email>;
      it.each<[how: string, copy: Copy]>([
        ["emailed", (invoice, _, app) => email(app, deliveries(invoice))],
        ["printed at the office", (invoice) => print(invoice, officeId)],
        [
          "printed on receipt paper",
          async (invoice, till) => {
            await fullInvoicesOn(till);
            return print(invoice, till);
          },
        ],
      ])("leaves a credit whose own email failed listed when a copy is %s", async (_, copy) => {
        const app = mailingApp();
        const { invoice, credit, till } = await unsent(app);
        ok(await email(app, deliveries(invoice)));
        await mailEnds(venue, "sent", invoice);
        await mailEnds(venue, "failed", credit);
        tillPrintsOn(till);
        expect(ok(await copy(invoice, till, app))).toMatchObject({ designation: "duplicate" });

        expect(attempts(credit)).toEqual([EMAILED[0], { ...EMAILED[1], status: "failed" }]);
        expect(jobsFor(credit)).toEqual([]);
        expect(await alertsOf(venue, credit)).toEqual(["failed"]);
      });

      it("emails its credit when it is sent from its reopened bill", async () => {
        const app = mailingApp();
        const documents = await unsent(app);
        ok(await reopenInPlace(venue, documents.billId, { cookie: adminCookie }));
        ok(await email(app, `/api/sales/${documents.billId}/deliveries`));

        emailedOnce(documents, "queued");
        await neitherListed(documents);
      });
    });
  });
});

describe("Make it a full invoice on a receipt whose bill is reopened in place", () => {
  it("previews it writing nothing, and the write leaves the bill open, whose press files the credit and the full invoice", async () => {
    const { saleId, billId } = await receipt();
    const reopened = await reopenInPlace(venue, billId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const before = written();

    const previewed = await preview(saleId);
    expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
    expect(previewed.json).toMatchObject({ total: "9.00" });
    expect(written()).toEqual(before);
    const answer = await changeThenPress(venue, billId, async () => {
      const waiting = await write(saleId, request({ medium: "receipt" }));
      expect(written()).toEqual(before);
      return waiting;
    });

    expect(answer).toEqual({ status: 200, json: { kind: "waiting" } });
    expect(written()).toMatchObject({
      sales: before.sales + 2,
      reissues: before.reissues + 1,
      records: before.records + 2,
    });
    expect(reopeningsOf(venue.db, billId)).toEqual([
      { closedHow: "printed", correctiveSaleId: null },
    ]);
  });
});

describe("Make it a full invoice on a receipt whose bill was reopened for another dish", () => {
  it("credits and repeats every dish, the added one too, at what the goodwill left of it", async () => {
    const { saleId, billId } = await receipt();
    const reopened = await reopenInPlace(venue, billId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, billId, [
        { menuItemId: venue.offerFor("Croquettes"), quantity: "1" },
      ]),
    );
    await fixture.payPart(venue, billId, { cash: "10.00" });
    await givenBack(saleId, "6.00");

    const shown = await preview(saleId);

    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json).toMatchObject({
      total: "13.00",
      lines: [
        { name: "Small beer", quantity: "1.000", lineGross: "2.05", lineTotal: "1.86" },
        { name: "Small beer", quantity: "2.000", lineGross: "4.11", lineTotal: "3.74" },
        { name: "Croquettes", quantity: "1.000", lineGross: "6.84", lineTotal: "6.22" },
      ],
    });
    const made = await write(saleId, request({ medium: "receipt" }));
    expect(made.status, JSON.stringify(made.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = made.json as Record<string, string>;
    expect(filedInvoiceOf(venue.db, invoiceSaleId!)).toMatchObject({
      kind: "F1",
      total: "13.00",
      breakdown: [expect.objectContaining({ rate: "10.00", base: "11.82", vat: "1.18" })],
    });
    expect(filedInvoiceOf(venue.db, creditSaleId!)).toMatchObject({
      total: "-13.00",
      breakdown: [expect.objectContaining({ rate: "10.00", base: "-11.82", vat: "-1.18" })],
    });
    expect(
      venue.db.all(
        sql`select name, line_gross as gross from sale_lines
            where sale_id = ${creditSaleId} order by line_no`,
      ),
    ).toEqual([
      { name: "Small beer", gross: -205 },
      { name: "Small beer", gross: -411 },
      { name: "Croquettes", gross: -684 },
    ]);
  });
});

describe("Make it a full invoice on a receipt whose reopened bill is now paid over", () => {
  it("leaves the bill open, whose Print closes it listed €1 overpaid, and Finish table refuses while the table holds it", async () => {
    const { saleId, billId } = await receipt();
    expect((await reopenInPlace(venue, billId)).status).toBe(200);
    expect((await settled.discountDish(billId, "Small beer", "1.00")).status).toBe(200);

    const before = written();

    const answer = await write(saleId, request({ medium: "receipt" }));

    expect(answer).toEqual({ status: 200, json: { kind: "waiting" } });
    expect(written()).toEqual(before);
    expect(reopeningsOf(venue.db, billId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    await settled.closeReopenedByPrint(billId);

    expect(written()).toMatchObject({
      sales: before.sales + 3,
      reissues: before.reissues + 1,
      records: before.records + 3,
    });
    await settled.expectHeldOverpaid(billId, "1.00");
  });
});

describe("Make it a full invoice on a corrected receipt", () => {
  /** Each dish's offer, by name. */
  const offers = new Map<string, string>();

  beforeAll(() =>
    inTx(venue, async (tx) => {
      const ids = new Map<string, string>();
      for (const [name, unitPrice, takeawayVatRate] of [
        ["Stew", "8.00", "10.00"],
        ["Toast", "4.00", "10.00"],
        ["Soup", "3.00", "10.00"],
        ["Cola", "6.05", "21.00"],
      ] as const) {
        const dish = {
          categoryId: null,
          name,
          pricingUnit: "each" as const,
          unitPrice,
          takeawayVatRate,
        };
        ids.set(name, (await createProduct(tx, dish)).id);
      }
      const { offerFor } = await offerProducts(tx, { zone: "tables" });
      for (const [name, id] of ids) offers.set(name, offerFor(id));
    }),
  );

  /** A table's bill of one of each dish named, paid by card. */
  async function paid(names: string[], amount: string, dining: "eat_in" | "takeaway" = "eat_in") {
    const { tabId: billId } = await seatedWith(venue);
    await inTx(venue, async (tx) => {
      await setDining(tx, billId, dining);
      await addTabRound(
        tx,
        venue.cfg,
        billId,
        names.map((name) => ({ menuItemId: offers.get(name)!, quantity: "1" })),
      );
    });
    const paymentId = await takeContribution(venue, billId, amount, { method: "card" });
    return { billId, paymentId, saleId: brandSaleId(await fixture.saleOf(venue, billId)) };
  }

  /** Reopens the bill, takes each dish off, refunding it, and closes: the receipt that issued. */
  async function corrected(bill: { billId: string; paymentId: string }, off: [string, string][]) {
    expect((await reopenInPlace(venue, bill.billId)).status).toBe(200);
    for (const [name, amount] of off) {
      const [line] = venue.db.all<{ n: number }>(
        sql`select line_no as n from working_order_lines
            where working_order_id = ${bill.billId} and name = ${name} order by line_no desc`,
      );
      const why = {
        reasonId: await inTx(venue, cancelReasonId),
        approver: { personId: venue.adminId, pin: "1234" },
      };
      const { db, app, cookie } = venue;
      const cancelled = await cancelItemHttp(db, app, cookie, bill.billId, line!.n, "1", why);
      expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
      const refunded = await refundAsManager(venue, bill.billId, bill.paymentId, amount, {
        overpaid: true,
      });
      expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
    }
    const closed = await pressClose(venue, venue.cookie, bill.billId);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    const [last] = venue.db.all<{ id: string }>(
      sql`select id from sales order by rowid desc limit 1`,
    );
    return brandSaleId(last!.id);
  }

  /** A receipt of 12.00 corrected to 8.00. */
  async function correctedToEight() {
    const bill = await paid(["Stew", "Toast"], "12.00");
    return { ...bill, correctedId: await corrected(bill, [["Toast", "4.00"]]) };
  }

  /** The receipt and every document filed after it, in order. */
  function filed(saleId: string) {
    return venue.db
      .all<{ id: string }>(
        sql`select id from sales
            where rowid >= (select rowid from sales where id = ${saleId}) order by rowid`,
      )
      .map(({ id }) => filedInvoiceOf(venue.db, id));
  }

  /** Each one's kind, total and VAT lines, then what a substitution says it replaces. */
  const amounts = (saleId: string) =>
    filed(saleId).map(({ kind, total, breakdown, rectifiedAmount: was }) => [
      kind,
      total,
      ...breakdown.map(({ rate, base, vat }) => [rate, base, vat]),
      ...(was ? [["replaces", was.base, was.vat]] : []),
    ]);

  const EIGHT_FILED = [
    ["F2", "12.00", ["10.00", "10.91", "1.09"]],
    ["R5", "8.00", ["10.00", "7.27", "0.73"], ["replaces", "10.91", "1.09"]],
    ["F2", "-8.00", ["10.00", "-7.27", "-0.73"]],
    ["F1", "8.00", ["10.00", "7.27", "0.73"]],
  ];

  it("files a credit of -8.00 and a full invoice of 8.00 for a 12.00 receipt corrected to 8.00", async () => {
    const { saleId, correctedId } = await correctedToEight();
    const before = written();

    // A till that does not serve the bill's zone learns only that.
    const notServed = {
      status: 403,
      json: { code: "service_zone.not_allowed", params: { zoneId: venue.zoneId } },
    };
    expect(await preview(correctedId, zonedTill)).toEqual(notServed);
    expect(await write(correctedId, request(), zonedTill)).toEqual(notServed);
    expect(await preview(correctedId)).toMatchObject({ status: 200, json: { total: "8.00" } });
    expect(written()).toEqual(before);
    const made = await write(correctedId, request({ medium: "receipt" }));
    expect(made.status, JSON.stringify(made.json)).toBe(200);
    const { invoiceSaleId, creditSaleId } = made.json as Record<string, string>;
    const paperOf = async (id: string) =>
      (await send(venue.app, adminCookie, "GET", `/api/transactions/${id}/receipt`)).json;
    const first = expect.objectContaining({ invoiceNumber: filed(saleId)[0]!.number });
    expect(await paperOf(invoiceSaleId!)).toMatchObject({
      total: "8.00",
      replaces: first,
      lines: [expect.objectContaining({ gross: "8.00" })],
    });
    expect(await paperOf(creditSaleId!)).toMatchObject({ total: "-8.00", credits: first });
    expect(amounts(saleId)).toEqual(EIGHT_FILED);
  });

  it.each(["older", "newer"])(
    "gives what stands now, once only, from the %s of two corrected receipts",
    async (which) => {
      const bill = await paid(["Stew", "Toast", "Soup"], "15.00");
      const older = await corrected(bill, [["Toast", "4.00"]]);
      const newer = await corrected(bill, [["Soup", "3.00"]]);
      const [asked, other] = which === "older" ? [older, newer] : [newer, older];

      const made = await write(asked, request({ medium: "receipt" }));

      expect(made.status, JSON.stringify(made.json)).toBe(200);
      const { invoiceSaleId } = made.json as Record<string, string>;
      expect(amounts(bill.saleId).slice(-2)).toEqual(EIGHT_FILED.slice(-2));
      const before = written();
      for (const again of [asked, other])
        expect(await write(again, request({ medium: "receipt" }))).toMatchObject({
          status: 409,
          json: {
            code: "sale.reissue_not_admitted",
            params: { reason: "already_reissued", invoiceSaleId },
          },
        });
      expect(written()).toEqual(before);
    },
  );

  it("gives what stands now for a receipt the agency refused, asked from its replacement or correction", async () => {
    const bill = await paid(["Stew", "Toast"], "12.00");
    const replacement = await replacementOf(bill.saleId);
    expect(await preview(replacement)).toMatchObject({ status: 200, json: { total: "12.00" } });
    const correctedId = await corrected(bill, [["Toast", "4.00"]]);

    const made = await write(correctedId, request({ medium: "receipt" }));

    expect(made.status, JSON.stringify(made.json)).toBe(200);
    expect(amounts(bill.saleId).slice(-2)).toEqual(EIGHT_FILED.slice(-2));
  });

  it("waits while the bill is reopened again, can be taken back, and files at the close", async () => {
    const { saleId, billId, correctedId } = await correctedToEight();
    expect((await reopenInPlace(venue, billId)).status).toBe(200);
    const before = written();
    expect((await preview(correctedId)).json).toMatchObject({ total: "8.00", reopened: true });
    const asking = { ...request({ medium: "receipt" }), reopened: true };

    await changeThenPress(venue, billId, async () => {
      expect((await write(correctedId, asking)).json).toEqual({ kind: "waiting" });
      expect((await preview(correctedId)).json).toMatchObject({
        waiting: { customer: { legalName: "Acme SL" } },
      });
      expect((await write(correctedId, { recipient: null, reopened: true })).json).toEqual({
        kind: "changed_back",
      });
      expect((await preview(correctedId)).json).not.toHaveProperty("waiting");
      expect((await write(correctedId, asking)).json).toEqual({ kind: "waiting" });
      expect(written()).toEqual(before);
    });

    expect(amounts(saleId)).toEqual(EIGHT_FILED);
  });

  it.each<[reason: string, make: () => Promise<SaleId>]>([
    [
      "nothing_left",
      async () =>
        corrected(await paid(["Stew", "Toast"], "12.00"), [
          ["Toast", "4.00"],
          ["Stew", "8.00"],
        ]),
    ],
    [
      "not_simplified",
      async () => {
        const bill = await paid(["Stew", "Toast"], "12.00");
        await fixture.makeFullInvoice(venue.app, adminCookie, bill.saleId);
        return corrected(bill, [["Toast", "4.00"]]);
      },
    ],
    [
      "refund_pending",
      async () => {
        const { saleId, correctedId } = await correctedToEight();
        await venue.db.insert(refunds).values(await pendingRefundOf(saleId));
        return correctedId;
      },
    ],
  ])("still refuses %s, writing nothing", async (reason, make) => {
    const asked = await make();
    const before = written();
    const refusal = {
      status: 409,
      json: { code: "sale.reissue_not_admitted", params: { reason } },
    };
    expect(await preview(asked)).toMatchObject(refusal);
    expect(await write(asked, request({ medium: "receipt" }))).toMatchObject(refusal);
    expect(written()).toEqual(before);
  });

  it("credits and repeats what still stands at each of two VAT rates", async () => {
    const bill = await paid(["Stew", "Toast", "Cola"], "18.05", "takeaway");
    const correctedId = await corrected(bill, [["Toast", "4.00"]]);

    const made = await write(correctedId, request({ medium: "receipt" }));

    expect(made.status, JSON.stringify(made.json)).toBe(200);
    expect(amounts(bill.saleId)).toEqual([
      ["F2", "18.05", ["10.00", "10.91", "1.09"], ["21.00", "5.00", "1.05"]],
      [
        "R5",
        "14.05",
        ["10.00", "7.27", "0.73"],
        ["21.00", "5.00", "1.05"],
        ["replaces", "15.91", "2.14"],
      ],
      ["F2", "-14.05", ["10.00", "-7.27", "-0.73"], ["21.00", "-5.00", "-1.05"]],
      ["F1", "14.05", ["10.00", "7.27", "0.73"], ["21.00", "5.00", "1.05"]],
    ]);
  });
});
