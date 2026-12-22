import {
  enqueuePrintJob,
  MAX_DELIVERY_ATTEMPTS,
  PRINT_JOB_MOVED,
  PRINT_RETRY_MAX_WAIT_MS,
} from "@waitron/printing";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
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
  invoiceDeliveries,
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
  reserveInvoiceDelivery,
  settleInvoiceEmail,
  startInvoiceEmail,
} from "./invoice-delivery.js";
import type { InvoiceDeliveryStatus } from "./invoice-delivery-status.js";
import { printOwedTickets } from "./owed-receipts.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { inTx, provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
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
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { receiptPrinter } from "./testing/venue-printing.js";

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
      const department = await createDepartment(tx, { name, orderStart: "table" });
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
      await venue.db.insert(refunds).values({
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
      });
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
        invoiceDeliveryAlertSource({ testPages: { holdOn: () => null } }).read({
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
      const allow = () => venue.db.run(sql`drop trigger if exists temp.refuse_queueing`);
      venue.db.run(sql`create temp trigger refuse_queueing before insert on print_jobs
        when new.sale_id is not null begin select raise(abort, 'queueing refused'); end`);
      onTestFinished(() => {
        allow();
      });
      return allow;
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

      const email = (
        app: BillVenue["app"],
        path: string,
        requestKey: string = randomUUID(),
        recipient = ANA,
      ) => post(path, { medium: "email", recipient, requestKey }, app);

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

      /** Nobody knows whether the emails of these sales arrived. */
      const mayHaveArrived = (...saleIds: string[]) => {
        for (const saleId of saleIds)
          venue.db.run(sql`update invoice_deliveries
            set status = 'unknown', failure_code = 'timeout', expired_at = created_at
            where medium = 'email' and sale_id = ${saleId}`);
      };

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

      it("emails, and emails again, both from a till that may not print, never printing the credit", async () => {
        const app = mailingApp();
        const { till, ...documents } = await unsent(app);
        tillPrintsOn(till);
        await mayPrintReceipts(false);
        onTestFinished(() => mayPrintReceipts(true));
        const first = ok(await email(app, deliveries(documents.invoice)));
        emailedOnce(documents, "queued");
        await mailEnds(venue, "failed", documents.invoice, documents.credit);
        const path = `${deliveries(documents.invoice)}/${String(first.id)}/retry`;
        ok(await post(path, { requestKey: randomUUID() }, app));

        for (const saleId of [documents.invoice, documents.credit])
          expect(attempts(saleId)).toEqual([
            EMAILED[0],
            { ...EMAILED[1], status: "failed" },
            EMAILED[1],
          ]);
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

      it("sends the credit again with it when nobody knows whether their emails arrived", async () => {
        const app = mailingApp();
        const documents = await unsent(app);
        ok(await email(app, deliveries(documents.invoice)));
        venue.db.run(sql`update invoice_deliveries
          set status = 'unknown', failure_code = 'timeout', expired_at = created_at
          where medium = 'email' and sale_id in (${documents.invoice}, ${documents.credit})`);
        ok(await email(app, deliveries(documents.invoice)));

        expect(attempts(documents.credit)).toHaveLength(3);
        await neitherListed(documents);
      });

      describe("to a corrected address after only its own email failed", () => {
        const CORRECTED = "corrected@example.com";
        const switchedTo = (to: string) => [
          EMAILED[0],
          { ...EMAILED[1], status: "failed" },
          { ...EMAILED[1], recipient: to },
        ];

        /** Both emailed to Ana, the invoice's failed and its credit's still queued. */
        async function invoiceFailed() {
          const app = mailingApp();
          const documents = await unsent(app);
          ok(await email(app, deliveries(documents.invoice)));
          await mailEnds(venue, "failed", documents.invoice);
          return { app, ...documents };
        }

        /** Makes `what` on a delivery of the credit fail, for this test. */
        const refuseCredit = (what: "insert" | "update", credit: string) => {
          const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
          onTestFinished(() => warned.mockRestore());
          venue.db.run(
            sql.raw(`create temp trigger refuse_credit before ${what} on invoice_deliveries
              when new.sale_id = '${credit}' begin select raise(abort, 'credit refused'); end`),
          );
          onTestFinished(() => {
            venue.db.run(sql`drop trigger if exists temp.refuse_credit`);
          });
        };

        it("takes its credit's waiting email there with it, sending nothing to the old one", async () => {
          const { app, ...documents } = await invoiceFailed();
          ok(await email(app, deliveries(documents.invoice), randomUUID(), CORRECTED));

          expect(attempts(documents.invoice)).toEqual(switchedTo(CORRECTED));
          expect(attempts(documents.credit)).toEqual(switchedTo(CORRECTED));
          expect(
            venue.db.all(sql`select d.failure_code as code, m.status as mail
              from invoice_deliveries d join outgoing_mail m on m.dedupe_key = 'invoice:' || d.id
              where d.sale_id = ${documents.credit} order by d.generation`),
          ).toEqual([
            { code: "switched", mail: "cancelled" },
            { code: null, mail: "pending" },
          ]);
          await neitherListed(documents);
        });

        it("leaves a credit's email already waiting for the address it goes to", async () => {
          const { app, ...documents } = await invoiceFailed();
          ok(await email(app, deliveries(documents.invoice)));

          expect(attempts(documents.credit)).toEqual(EMAILED);
        });

        it("leaves a credit's email the mail worker has claimed", async () => {
          const { app, ...documents } = await invoiceFailed();
          await inTx(venue, async (tx) => {
            const [waiting] = await tx
              .select({ id: invoiceDeliveries.id })
              .from(invoiceDeliveries)
              .where(sql`sale_id = ${documents.credit} and status = 'queued'`);
            await startInvoiceEmail(tx, waiting!.id);
          });
          ok(await email(app, deliveries(documents.invoice), randomUUID(), CORRECTED));

          expect(attempts(documents.credit)).toEqual([
            EMAILED[0],
            { ...EMAILED[1], status: "sending" },
          ]);
        });

        it("lists the credit as not delivered when its new email cannot be queued", async () => {
          const { app, ...documents } = await invoiceFailed();
          refuseCredit("insert", documents.credit);
          ok(await email(app, deliveries(documents.invoice), randomUUID(), CORRECTED));

          expect(attempts(documents.invoice)).toEqual(switchedTo(CORRECTED));
          expect(attempts(documents.credit)).toEqual(switchedTo(CORRECTED).slice(0, 2));
          expect(await alertsOf(venue, documents.invoice)).toEqual([]);
          expect(await alertsOf(venue, documents.credit)).toEqual(["failed"]);
        });

        it("still emails the invoice when the credit's waiting email cannot be ended", async () => {
          const { app, ...documents } = await invoiceFailed();
          refuseCredit("update", documents.credit);
          ok(await email(app, deliveries(documents.invoice), randomUUID(), CORRECTED));

          expect(attempts(documents.invoice)).toEqual(switchedTo(CORRECTED));
          expect(attempts(documents.credit)).toEqual(EMAILED);
        });

        it("takes there a waiting credit an earlier email of which may have arrived", async () => {
          const app = mailingApp();
          const documents = await unsent(app);
          ok(await email(app, deliveries(documents.invoice)));
          mayHaveArrived(documents.invoice, documents.credit);
          ok(await email(app, deliveries(documents.invoice)));
          await mailEnds(venue, "failed", documents.invoice);
          venue.db.run(sql`update invoice_deliveries set status = 'failed'
            where sale_id = ${documents.invoice} and status = 'unknown'`);
          ok(await email(app, deliveries(documents.invoice), randomUUID(), CORRECTED));

          expect(attempts(documents.credit).slice(2)).toEqual([
            { ...EMAILED[1], status: "failed" },
            { ...EMAILED[1], recipient: CORRECTED },
          ]);
        });

        it("ends the waiting email of a credit a copy of which has printed, sending it no second time", async () => {
          const { app, till, ...documents } = await invoiceFailed();
          tillPrintsOn(till);
          ok(await post(`/api/transactions/${documents.credit}/reprint`, {}));
          printed(documents.credit);
          ok(await email(app, deliveries(documents.invoice), randomUUID(), CORRECTED));

          expect(attempts(documents.invoice)).toEqual(switchedTo(CORRECTED));
          expect(attempts(documents.credit)).toEqual(switchedTo(CORRECTED).slice(0, 2));
          expect(jobsFor(documents.credit)).toHaveLength(1);
          await neitherListed(documents);
        });
      });

      /** The invoice printed on the till's receipt printer; its credit's print there gave up. */
      async function creditGaveUp(app = venue.app) {
        const { till, ...documents } = await unsent(app);
        tillPrintsOn(till);
        await fullInvoicesOn(till);
        ok(await print(documents.invoice, till));
        printed(documents.invoice);
        gaveUp(documents.credit);
        expect(await alertsOf(venue, documents.credit)).toEqual(["failed"]);
        return { ...documents, till };
      }

      describe("again, once its original has gone to the customer", () => {
        const ACCOUNTANT = "accountant@example.com";

        /** Both emailed to Ana; the invoice arrived. */
        async function invoiceArrived() {
          const app = mailingApp();
          const documents = await unsent(app);
          ok(await email(app, deliveries(documents.invoice)));
          await mailEnds(venue, "sent", documents.invoice);
          return { app, ...documents };
        }

        const duplicateTo = async (
          { app, invoice }: { app: BillVenue["app"]; invoice: string },
          to: string,
        ) =>
          expect(ok(await email(app, deliveries(invoice), randomUUID(), to))).toMatchObject({
            designation: "duplicate",
          });

        it("leaves the credit's email waiting for the customer when the copy goes to somebody else", async () => {
          const documents = await invoiceArrived();
          await inTx(venue, async (tx) => {
            const [first] = await tx
              .select()
              .from(invoiceDeliveries)
              .where(sql`sale_id = ${documents.credit} and status = 'queued'`);
            await startInvoiceEmail(tx, first!.id);
            const refused = { status: "failed", failureCode: "transport_failed" } as const;
            await settleInvoiceEmail(tx, first!, 1, refused, new Date());
          });
          const retrying = [EMAILED[0], { ...EMAILED[1], status: "failed" }, EMAILED[1]];
          expect(attempts(documents.credit)).toEqual(retrying);
          await duplicateTo(documents, ACCOUNTANT);

          expect(attempts(documents.credit)).toEqual(retrying);
        });

        it("keeps a credit whose email failed listed when the copy goes to somebody else, and sends it with a copy to the customer", async () => {
          const documents = await invoiceArrived();
          await mailEnds(venue, "failed", documents.credit);
          const failed = [EMAILED[0], { ...EMAILED[1], status: "failed" }];
          await duplicateTo(documents, ACCOUNTANT);

          expect(attempts(documents.credit)).toEqual(failed);
          expect(await alertsOf(venue, documents.credit)).toEqual(["failed"]);

          await mailEnds(venue, "sent", documents.invoice);
          await duplicateTo(documents, ANA);
          expect(attempts(documents.credit)).toEqual([...failed, EMAILED[1]]);
          expect(await alertsOf(venue, documents.credit)).toEqual([]);
        });

        it("keeps a credit never sent listed when the copy goes to somebody else", async () => {
          const app = mailingApp();
          const documents = await unsent(app);
          const { invoice, credit } = documents;
          await inTx(venue, (tx) =>
            reserveInvoiceDelivery(tx, invoice, {
              requestKey: randomUUID(),
              personId: venue.operatorId,
              medium: "email",
              recipient: ANA,
            }),
          );
          await mailEnds(venue, "sent", invoice);
          await duplicateTo({ app, invoice }, ACCOUNTANT);

          expect(attempts(credit)).toEqual([EMAILED[0]]);
          expect(await alertsOf(venue, credit)).toEqual(["failed"]);
        });

        it("keeps the credit listed when the original went on paper and the copy is emailed", async () => {
          const app = mailingApp();
          const { invoice, credit } = await creditGaveUp(app);
          await duplicateTo({ app, invoice }, ACCOUNTANT);

          expect(attempts(credit)).toEqual([EMAILED[0]]);
          expect(await alertsOf(venue, credit)).toEqual(["failed"]);
        });
      });

      it("prints the credit whose print gave up with a copy of the printed invoice", async () => {
        const { till, ...documents } = await creditGaveUp();
        const { invoice, credit } = documents;
        ok(await post(`/api/transactions/${invoice}/reprint`, {}));

        expect(jobsFor(invoice, credit)).toEqual(
          [invoice, credit, invoice, credit].map((saleId) => ({ saleId, printerId: till })),
        );
        venue.db.run(sql`update print_jobs set status = 'done', delivered_at = created_at
          where sale_id = ${credit} and status = 'queued'`);
        await neitherListed(documents);
      });

      it("can still be sent once the paper that replaced its waiting email gave up", async () => {
        const app = mailingApp();
        const { invoice, till } = await unsent(app);
        const waiting = ok(await email(app, deliveries(invoice)));
        tillPrintsOn(till);
        const path = `${deliveries(invoice)}/${String(waiting.id)}/to-receipt`;
        ok(await post(path, { requestKey: randomUUID() }, app));
        gaveUp(invoice);
        venue.db.run(sql`update invoice_deliveries set status = 'failed', reported_at = created_at
          where sale_id = ${invoice} and status = 'queued'`);

        expect(ok(await send(app, adminCookie, "GET", deliveries(invoice)))).toMatchObject({
          actions: { email: { designation: "original" }, print: { designation: "original" } },
        });
        ok(await email(app, deliveries(invoice)));
        expect(attempts(invoice).at(-1)).toEqual(EMAILED[1]);
      });

      it.each([
        [
          "printed",
          (invoice: string, till: string) => {
            tillPrintsOn(till);
            return print(invoice, officeId);
          },
        ],
        [
          "emailed again",
          (invoice: string, _: string, app: BillVenue["app"]) => email(app, deliveries(invoice)),
        ],
      ])(
        "leaves a credit whose email may have arrived listed when only the invoice's failed and is %s",
        async (_, resend) => {
          const app = mailingApp();
          const { invoice, credit, till } = await unsent(app);
          ok(await email(app, deliveries(invoice)));
          await mailEnds(venue, "failed", invoice);
          mayHaveArrived(credit);
          ok(await resend(invoice, till, app));

          expect(jobsFor(credit)).toEqual([]);
          expect(attempts(credit)).toEqual([EMAILED[0], { ...EMAILED[1], status: "unknown" }]);
          expect(await alertsOf(venue, credit)).toEqual(["uncertain"]);
        },
      );

      it("prints the credit too when nobody knows whether their emails arrived", async () => {
        const app = mailingApp();
        const { invoice, credit, till } = await unsent(app);
        ok(await email(app, deliveries(invoice)));
        mayHaveArrived(invoice, credit);
        tillPrintsOn(till);
        ok(await print(invoice, officeId));

        expect(jobsFor(credit)).toEqual([{ saleId: credit, printerId: till }]);
      });

      describe("while its credit waits on a printer switched off", () => {
        /** The invoice's office print failed; its credit still waits on the till's printer, off. */
        async function creditStuck() {
          const documents = await made({ medium: "a4", pagePrinterId: officeId });
          const till = receiptPrinterId();
          gaveUp(documents.invoice);
          venue.db.run(sql`update invoice_deliveries set status = 'failed', reported_at = created_at
            where sale_id = ${documents.invoice}`);
          switchedOff(till);
          return { ...documents, till };
        }

        const creditJobs = (credit: string) =>
          venue.db.all(sql`select printer_id as printerId, status, last_error as error
            from print_jobs where sale_id = ${credit} order by rowid`);

        it("emails both, ending the credit's print", async () => {
          const app = mailingApp();
          const { invoice, credit, till } = await creditStuck();
          ok(await email(app, deliveries(invoice)));

          expect(attempts(credit)).toEqual([EMAILED[1]]);
          expect(creditJobs(credit)).toEqual([
            { printerId: till, status: "failed", error: PRINT_JOB_MOVED },
          ]);
        });

        it("prints the credit on the till's new receipt printer, ending its print on the old one", async () => {
          const { invoice, credit, till } = await creditStuck();
          const { id: other } = await receiptPrinter(venue);
          tillPrintsOn(other);
          ok(await print(invoice, officeId));

          expect(creditJobs(credit)).toEqual([
            { printerId: till, status: "failed", error: PRINT_JOB_MOVED },
            { printerId: other, status: "queued", error: null },
          ]);
        });

        it("keeps the credit's print waiting, and lists it, when it cannot be sent", async () => {
          const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
          onTestFinished(() => warned.mockRestore());
          const { invoice, credit, till } = await creditStuck();
          ok(await print(invoice, officeId));

          expect(creditJobs(credit)).toEqual([{ printerId: till, status: "queued", error: null }]);
          expect(await alertsOf(venue, credit)).toEqual(["failed"]);
        });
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

      it("prints both on the receipt printer that takes the till's full invoices", async () => {
        const { till, ...documents } = await unsent();
        await fullInvoicesOn(till);
        ok(await print(documents.invoice, till));

        expect(jobsFor(documents.invoice, documents.credit)).toEqual([
          { saleId: documents.invoice, printerId: till },
          { saleId: documents.credit, printerId: till },
        ]);
        printed(documents.invoice, documents.credit);
        await neitherListed(documents);
      });

      it("keeps the credit listed when the full invoice prints at the office and the till has no receipt printer", async () => {
        const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        onTestFinished(() => warned.mockRestore());
        const { invoice, credit } = await unsent();
        ok(await print(invoice, officeId));

        expect(jobsFor(invoice, credit)).toEqual([{ saleId: invoice, printerId: officeId }]);
        expect(await alertsOf(venue, invoice)).toEqual([]);
        expect(await alertsOf(venue, credit)).toEqual(["failed"]);
      });

      it("prints the credit again with it once both prints gave up", async () => {
        const { till, ...documents } = await unsent();
        await fullInvoicesOn(till);
        tillPrintsOn(till);
        ok(await print(documents.invoice, till));
        gaveUp(documents.invoice);
        gaveUp(documents.credit);
        venue.db.run(sql`update invoice_deliveries set status = 'failed', reported_at = created_at
          where sale_id = ${documents.invoice}`);
        await bothListed(documents);
        ok(await post(`/api/transactions/${documents.invoice}/receipt-print/retry`, {}));

        expect(jobsFor(documents.invoice)).toHaveLength(2);
        expect(jobsFor(documents.credit)).toHaveLength(2);
      });

      describe.each([
        ["with no receipt printer of its own", () => Promise.resolve(null)],
        ["whose own receipt printer is another", async () => (await receiptPrinter(venue)).id],
      ])("on a till %s, once both prints gave up on its full-invoice printer", (_, own) => {
        async function bothGaveUp(app = venue.app) {
          const { till, ...documents } = await unsent(app);
          tillPrintsOn(await own());
          await fullInvoicesOn(till);
          ok(await print(documents.invoice, till));
          gaveUp(documents.invoice);
          gaveUp(documents.credit);
          venue.db.run(sql`update invoice_deliveries set status = 'failed', reported_at = created_at
            where sale_id = ${documents.invoice}`);
          return { ...documents, till };
        }

        const twiceOn = ({ invoice, credit, till }: Documents & { till: string }) => {
          const at = (saleId: string) => ({ saleId, printerId: till });
          expect(jobsFor(invoice, credit)).toEqual([invoice, credit, invoice, credit].map(at));
        };

        it("prints both there again by Print again", async () => {
          const documents = await bothGaveUp();
          ok(await post(`/api/transactions/${documents.invoice}/receipt-print/retry`, {}));

          twiceOn(documents);
        });

        it("prints both there again when paper replaces their waiting emails", async () => {
          const app = mailingApp();
          const documents = await bothGaveUp(app);
          const waiting = ok(await email(app, deliveries(documents.invoice)));
          const path = `${deliveries(documents.invoice)}/${String(waiting.id)}/to-receipt`;
          ok(await post(path, { requestKey: randomUUID() }, app));

          twiceOn(documents);
        });
      });

      it("prints the credit with it when paper replaces its waiting email", async () => {
        const app = mailingApp();
        const { invoice, credit, till } = await unsent(app);
        const waiting = ok(await email(app, deliveries(invoice)));
        await mailEnds(venue, "failed", credit);
        tillPrintsOn(till);
        const path = `${deliveries(invoice)}/${String(waiting.id)}/to-receipt`;
        ok(await post(path, { requestKey: randomUUID() }, app));

        expect(jobsFor(invoice, credit)).toEqual([
          { saleId: invoice, printerId: till },
          { saleId: credit, printerId: till },
        ]);
      });

      it("prints the credit with it when both emails still wait, and sends neither", async () => {
        const app = mailingApp();
        const { till, ...documents } = await unsent(app);
        const waiting = ok(await email(app, deliveries(documents.invoice)));
        tillPrintsOn(till);
        const path = `${deliveries(documents.invoice)}/${String(waiting.id)}/to-receipt`;
        ok(await post(path, { requestKey: randomUUID() }, app));

        expect(jobsFor(documents.invoice, documents.credit)).toEqual([
          { saleId: documents.invoice, printerId: till },
          { saleId: documents.credit, printerId: till },
        ]);
        for (const saleId of [documents.invoice, documents.credit])
          expect(
            venue.db.all(sql`select d.status, d.failure_code as code, m.status as mail
              from invoice_deliveries d join outgoing_mail m on m.dedupe_key = 'invoice:' || d.id
              where d.sale_id = ${saleId}`),
          ).toEqual([{ status: "failed", code: "switched", mail: "cancelled" }]);
        printed(documents.invoice, documents.credit);
        await neitherListed(documents);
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

        it("prints both when paper replaces their waiting emails from its reopened bill", async () => {
          const app = mailingApp();
          const { till, ...documents } = await unsentHere(app);
          ok(await reopenInPlace(venue, documents.billId, { cookie: adminCookie }));
          const path = `/api/sales/${documents.billId}/deliveries`;
          const waiting = ok(await email(app, path));
          ok(
            await post(
              `${path}/${String(waiting.id)}/to-receipt`,
              { requestKey: randomUUID() },
              app,
            ),
          );

          expect(jobsFor(documents.invoice, documents.credit)).toEqual([
            { saleId: documents.invoice, printerId: till },
            { saleId: documents.credit, printerId: till },
          ]);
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

        it("resends on the receipt printer a print that gave up there", async () => {
          const { till, ...documents } = await unsentHere();
          ok(await print(documents.invoice, till));
          gaveUp(documents.invoice);
          venue.db.run(sql`update invoice_deliveries set status = 'failed', reported_at = created_at
            where sale_id = ${documents.invoice}`);
          ok(await post(`/api/transactions/${documents.invoice}/receipt-print/retry`, {}));

          expect(jobsFor(documents.invoice)).toHaveLength(2);
        });

        it("changes nothing for the full invoice Change customer files, made from no receipt", async () => {
          const till = receiptPrinterId();
          tillPrintsOn(null);
          const sold = await fixture.fullInvoice(venue, { cash: "37.00" });
          const moved = await moveTo({ venue }, sold.saleId);
          tillPrintsOn(till);
          noInvoicePrinter();

          expect(await read(moved)).toMatchObject({ actions: { print: null } });
          expect(await print(moved, till)).toMatchObject({
            status: 409,
            json: { code: "invoice_delivery.printer_invalid" },
          });
          expect(await reprint(moved)).toMatchObject({
            status: 409,
            json: { code: "invoice_delivery.receipt_invalid" },
          });
          expect(jobsFor(moved)).toEqual([]);
        });

        it("refuses every print to a till that may not print, queueing nothing", async () => {
          const { till, ...documents } = await unsentHere();
          await mayPrintReceipts(false);
          onTestFinished(() => mayPrintReceipts(true));

          expect(await read(documents.invoice)).toMatchObject({ actions: { print: null } });
          for (const answer of [
            await print(documents.invoice, till),
            await reprint(documents.invoice),
          ])
            expect(answer).toMatchObject({
              status: 403,
              json: { code: "device.forbidden_action" },
            });
          expect(jobsFor(documents.invoice, documents.credit)).toEqual([]);
          await bothListed(documents);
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

      it("leaves out a credit a copy of which has printed", async () => {
        const app = mailingApp();
        const { till, ...documents } = await unsent(app);
        tillPrintsOn(till);
        ok(await post(`/api/transactions/${documents.credit}/reprint`, {}));
        printed(documents.credit);
        ok(await email(app, deliveries(documents.invoice)));

        expect(attempts(documents.credit)).toEqual([EMAILED[0]]);
        await neitherListed(documents);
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

      it("leaves out a credit that has gone out", async () => {
        const app = mailingApp();
        const { invoice, credit } = await made({ medium: "receipt" });
        printed(invoice, credit);
        ok(await email(app, deliveries(invoice)));

        expect(attempts(invoice)).toHaveLength(2);
        expect(attempts(credit)).toEqual([]);
        expect(jobsFor(invoice, credit)).toHaveLength(2);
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

it("ends the waiting email of the replacement the full invoice replaces", async () => {
  const { saleId } = await receipt();
  const replacement = await replacementOf(saleId);
  await inTx(venue, (tx) =>
    reserveInvoiceDelivery(tx, replacement, {
      requestKey: randomUUID(),
      personId: venue.operatorId,
      medium: "email",
      recipient: "ana@example.com",
    }),
  );
  expect((await write(saleId, request())).status).toBe(200);

  expect(
    venue.db.all(sql`select d.status, m.status as mail
      from invoice_deliveries d join outgoing_mail m on m.dedupe_key = 'invoice:' || d.id
      where d.sale_id = ${replacement}`),
  ).toEqual([{ status: "failed", mail: "cancelled" }]);
  expect(await alertsOf(venue, replacement)).toEqual([]);
});

describe("Make it a full invoice on a receipt whose bill is reopened in place", () => {
  it("previews it writing nothing, and the write closes the bill unchanged, then files the credit and the full invoice", async () => {
    const { saleId, billId } = await receipt();
    const reopened = await reopenInPlace(venue, billId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const before = written();

    const previewed = await preview(saleId);
    expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
    expect(previewed.json).toMatchObject({ total: "9.00" });
    expect(written()).toEqual(before);
    const answer = await write(saleId, request({ medium: "receipt" }));

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(written()).toMatchObject({
      sales: before.sales + 2,
      reissues: before.reissues + 1,
      records: before.records + 2,
    });
    expect(reopeningsOf(venue.db, billId)).toEqual([
      { closedHow: "unchanged", correctiveSaleId: null },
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
  it("closes the bill listed €1 overpaid, and Finish table refuses while the table holds it", async () => {
    const { saleId, billId } = await receipt();
    expect((await reopenInPlace(venue, billId)).status).toBe(200);
    expect((await settled.discountDish(billId, "Small beer", "1.00")).status).toBe(200);

    const answer = await write(saleId, request({ medium: "receipt" }));

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    await settled.expectHeldOverpaid(billId, "1.00");
  });
});
