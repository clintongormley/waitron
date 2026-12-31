import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  appendDrawerEntry,
  refunds,
  billPayments,
  CORE_MIGRATIONS,
  drawerEntries,
  drawerOpens,
  invoiceSeries,
  printers,
  printJobs,
  receiptReprints,
  sales,
  saleVoids,
  tenders,
  withTransaction,
  waiterFloats,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  seedDevice,
  seedNode,
  seedPerson,
  seedVenue,
  seedWorkingOrder,
} from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { formatInvoiceNumber } from "@waitron/core";
import type { PersonalDataPart, PersonalDataSubject } from "@waitron/module";
import { ACTIONS_FILES, actionsPersonalData } from "./personal-data-actions.js";

const MARTHA = "cccccccc-0000-4000-8000-0000000000a1";
const LEWIS = "cccccccc-0000-4000-8000-0000000000b2";
const ADA = "cccccccc-0000-4000-8000-0000000000d4";
const NOBODY = "cccccccc-0000-4000-8000-0000000000c3";

interface Place {
  nodeId: string;
  deviceId: string;
  printerId: string;
  series: Record<string, string>;
}

let place: Place;

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  resetPerTest: false,
  setup: async (db) => {
    place = await seedPlace(db);
    await seedActions(db, place);
  },
});

async function seedPlace(db: Database): Promise<Place> {
  await seedVenue(db, { name: "Actions", invoiceLocales: ["en"] });
  const nodeId = await seedNode(db);
  const { deviceId } = await seedDevice(db);
  const series: Record<string, string> = {};
  for (const code of ["TA", "TB"]) {
    const [row] = await db
      .insert(invoiceSeries)
      .values({ nodeId, code, purpose: "standard" })
      .returning();
    series[code] = row!.id;
  }
  const [printer] = await db
    .insert(printers)
    .values({ name: "Bar printer", transport: "network_tcp", host: "10.0.0.1" })
    .returning();
  return { nodeId, deviceId, printerId: printer!.id, series };
}

async function seedSale(
  db: Transaction,
  at: Place,
  sale: {
    code: string;
    number: number;
    total: number;
    method: "cash" | "card";
    workingOrderId?: string;
  },
): Promise<{ saleId: string; tenderId: string }> {
  const [row] = await db
    .insert(sales)
    .values({
      source: "device",
      deviceId: at.deviceId,
      nodeId: at.nodeId,
      seriesId: at.series[sale.code]!,
      invoiceNumber: sale.number,
      issuedAt: "2026-10-20T08:00:00.000Z",
      issuedOffsetMinutes: 0,
      total: sale.total,
      vatBreakdown: [],
      locale: "en",
      invoiceLocales: ["en"],
      fiscalBackend: "none",
      fiscalState: "not_applicable",
      ...(sale.workingOrderId === undefined ? {} : { workingOrderId: sale.workingOrderId }),
    })
    .returning();
  const [tender] = await db
    .insert(tenders)
    .values({
      saleId: row!.id,
      method: sale.method,
      amount: sale.total,
      settledAt: "2026-10-20T08:00:00.000Z",
    })
    .returning();
  return { saleId: row!.id, tenderId: tender!.id };
}

async function seedVoid(
  db: Transaction,
  saleId: string,
  row: { id: string; voidedBy: string; voidedAt: string },
): Promise<void> {
  await db.insert(saleVoids).values({ ...row, saleId, reason: `void reason ${row.id}` });
}

async function seedTenderRefund(
  db: Database,
  at: Place,
  sale: { saleId: string; tenderId: string },
  row: {
    id: string;
    appliedAmount: number;
    tipAmount: number;
    requestedBy: string;
    authorizedBy: string;
    attestedBy?: string;
    method: "cash" | "card" | "outside_waitron";
    manual?: boolean;
    state: "pending" | "completed";
    createdAt: string;
  },
): Promise<void> {
  await db.insert(refunds).values({
    ...row,
    saleId: sale.saleId,
    tenderId: sale.tenderId,
    submissionId: randomUUID(),
    fingerprint: `refund ${row.id}`,
    reason: `refund reason ${row.id}`,
    source: "device",
    deviceId: at.deviceId,
    nodeId: at.nodeId,
    manual: row.manual ?? false,
    ...(row.method === "card" && row.manual !== true
      ? { provider: "sumup", providerPaymentRef: `ref-${row.id}` }
      : {}),
    ...(row.attestedBy === undefined ? {} : { attestationNote: `note ${row.id}` }),
    ...(row.state === "completed" ? { completedAt: row.createdAt } : {}),
  });
}

let orderNumber = 0;

async function seedBillPayment(
  db: Database,
  at: Place,
  bill: {
    method: "cash" | "card";
    applied: number;
    tip?: number;
    requestedBy?: string;
    attestedBy?: string;
    state?: "received" | "declined" | "failed";
    createdAt?: string;
    receivedAt?: string;
  },
): Promise<{ workingOrderId: string; billPaymentId: string }> {
  orderNumber += 1;
  const order = await seedWorkingOrder(db, {
    source: "dashboard",
    nodeId: at.nodeId,
    orderNumber,
  });
  const [payment] = await db
    .insert(billPayments)
    .values({
      workingOrderId: order!.id,
      submissionId: randomUUID(),
      fingerprint: `bill ${orderNumber}`,
      kind: "contribution",
      method: bill.method,
      applied: bill.applied,
      tip: bill.tip ?? 0,
      ...(bill.method === "cash" ? { tendered: bill.applied + (bill.tip ?? 0) } : {}),
      state: bill.state ?? "received",
      createdAt: bill.createdAt ?? "2026-10-20T07:00:00.000Z",
      ...(bill.state === "failed"
        ? { failedAt: "2026-10-20T08:05:00.000Z" }
        : { receivedAt: bill.receivedAt ?? "2026-10-20T08:00:00.000Z" }),
      requestedBy: bill.requestedBy ?? MARTHA,
      ...(bill.attestedBy === undefined
        ? {}
        : { attestedBy: bill.attestedBy, attestationNote: `Payment note ${orderNumber}` }),
      source: "device",
      deviceId: at.deviceId,
    })
    .returning();
  return { workingOrderId: order!.id, billPaymentId: payment!.id };
}

async function seedBillRefund(
  db: Database,
  at: Place,
  billPaymentId: string,
  row: {
    id: string;
    appliedAmount: number;
    tipAmount: number;
    requestedBy: string;
    authorizedBy: string;
    attestedBy?: string;
    method?: "outside_waitron";
    createdAt: string;
  },
): Promise<void> {
  const [payment] = await db.select().from(billPayments).where(eq(billPayments.id, billPaymentId));
  const method = row.method ?? payment!.method;
  if (method === "booking_advance")
    throw new Error("fixture: this helper does not write a booking payment's refund");
  await db.insert(refunds).values({
    ...row,
    billPaymentId,
    nodeId: at.nodeId,
    method,
    manual: method === "card",
    submissionId: randomUUID(),
    fingerprint: `bill refund ${row.id}`,
    reason: `bill refund reason ${row.id}`,
    source: "device",
    deviceId: at.deviceId,
    state: "completed",
    completedAt: row.createdAt,
    ...(row.attestedBy === undefined ? {} : { attestationNote: `bill note ${row.id}` }),
  });
}

async function seedDrawerOpen(
  db: Database,
  at: Place,
  row: {
    id: string;
    reason: "cash_sale" | "manual" | "calibration" | "bill_payment" | "card_slip" | "tender_refund";
    personId: string;
    authorizedBy?: string;
    openedAt: string;
    saleId?: string;
    billPaymentId?: string;
    tenderRefundId?: string;
    viaOverride?: boolean;
  },
): Promise<void> {
  await db.insert(drawerOpens).values({
    ...row,
    openedAt: new Date(row.openedAt),
    ...(row.reason === "calibration" ? { printerId: at.printerId } : { deviceId: at.deviceId }),
  });
}

// Each refund's id sorts opposite to its time, so a list ordered by id alone comes out reversed.
async function seedActions(db: Database, at: Place): Promise<void> {
  await seedPerson(db, { id: MARTHA, displayName: "Martha" });
  await seedPerson(db, { id: LEWIS, displayName: "Lewis" });
  await seedPerson(db, { id: ADA, displayName: "Ada" });
  const marthaVoided = await seedSale(db, at, {
    code: "TA",
    number: 7,
    total: 1234,
    method: "cash",
  });
  const marthaCash = await seedSale(db, at, {
    code: "TB",
    number: 31,
    total: 5678,
    method: "cash",
  });
  const marthaCard = await seedSale(db, at, { code: "TA", number: 9, total: 4321, method: "card" });
  const lewisVoided = await seedSale(db, at, {
    code: "TA",
    number: 8,
    total: 9876,
    method: "cash",
  });
  const lewisRefunded = await seedSale(db, at, {
    code: "TB",
    number: 32,
    total: 6543,
    method: "cash",
  });
  const marthaVoidedEarlier = await seedSale(db, at, {
    code: "TA",
    number: 11,
    total: 2468,
    method: "cash",
  });
  const marthaAuthorized = await seedSale(db, at, {
    code: "TB",
    number: 33,
    total: 8642,
    method: "cash",
  });
  const marthaAttested = await seedSale(db, at, {
    code: "TA",
    number: 10,
    total: 7531,
    method: "card",
  });
  const lewisAttested = await seedSale(db, at, {
    code: "TB",
    number: 34,
    total: 9753,
    method: "card",
  });

  await seedVoid(db, marthaVoided.saleId, {
    id: "00000000-0000-4000-8000-00000000f001",
    voidedBy: MARTHA,
    voidedAt: "2026-10-20T09:15:00.000Z",
  });
  await seedVoid(db, lewisVoided.saleId, {
    id: "00000000-0000-4000-8000-00000000f002",
    voidedBy: LEWIS,
    voidedAt: "2026-10-20T09:20:00.000Z",
  });
  await seedTenderRefund(db, at, marthaCard, {
    id: "00000000-0000-4000-8000-00000000a001",
    appliedAmount: 1111,
    tipAmount: 0,
    requestedBy: MARTHA,
    authorizedBy: MARTHA,
    method: "card",
    state: "pending",
    createdAt: "2026-10-20T11:45:00.000Z",
  });
  await seedTenderRefund(db, at, marthaCash, {
    id: "00000000-0000-4000-8000-00000000a002",
    appliedAmount: 2345,
    tipAmount: 150,
    requestedBy: MARTHA,
    authorizedBy: LEWIS,
    method: "cash",
    state: "completed",
    createdAt: "2026-10-20T10:30:00.000Z",
  });
  await seedTenderRefund(db, at, lewisRefunded, {
    id: "00000000-0000-4000-8000-00000000a003",
    appliedAmount: 3456,
    tipAmount: 25,
    requestedBy: LEWIS,
    authorizedBy: LEWIS,
    method: "cash",
    state: "completed",
    createdAt: "2026-10-20T10:40:00.000Z",
  });
  // Dated before her first void but given a later id, so the voids too must be sorted by time.
  await seedVoid(db, marthaVoidedEarlier.saleId, {
    id: "00000000-0000-4000-8000-00000000f003",
    voidedBy: MARTHA,
    voidedAt: "2026-10-20T09:05:00.000Z",
  });
  await seedTenderRefund(db, at, marthaAuthorized, {
    id: "00000000-0000-4000-8000-00000000a005",
    appliedAmount: 3210,
    tipAmount: 45,
    requestedBy: LEWIS,
    authorizedBy: MARTHA,
    method: "cash",
    state: "completed",
    createdAt: "2026-10-20T10:50:00.000Z",
  });
  await seedTenderRefund(db, at, marthaAttested, {
    id: "00000000-0000-4000-8000-00000000a004",
    appliedAmount: 5432,
    tipAmount: 99,
    requestedBy: LEWIS,
    authorizedBy: LEWIS,
    attestedBy: MARTHA,
    method: "card",
    manual: true,
    state: "completed",
    createdAt: "2026-10-20T11:10:00.000Z",
  });
  await seedTenderRefund(db, at, lewisAttested, {
    id: "00000000-0000-4000-8000-00000000a006",
    appliedAmount: 6789,
    tipAmount: 12,
    requestedBy: LEWIS,
    authorizedBy: LEWIS,
    attestedBy: LEWIS,
    method: "card",
    manual: true,
    state: "completed",
    createdAt: "2026-10-20T11:20:00.000Z",
  });

  const marthaInvoicedCard = await seedBillPayment(db, at, {
    method: "card",
    applied: 6000,
    tip: 125,
    attestedBy: LEWIS,
  });
  await seedSale(db, at, {
    code: "TB",
    number: 41,
    total: 6000,
    method: "card",
    workingOrderId: marthaInvoicedCard.workingOrderId,
  });
  const marthaOpenBill = await seedBillPayment(db, at, {
    method: "cash",
    applied: 2000,
    createdAt: "2026-10-20T07:01:00.000Z",
  });
  const lewisBill = await seedBillPayment(db, at, {
    method: "cash",
    applied: 9000,
    requestedBy: LEWIS,
  });
  await seedSale(db, at, {
    code: "TB",
    number: 42,
    total: 9000,
    method: "cash",
    workingOrderId: lewisBill.workingOrderId,
  });
  const marthaInvoicedCash = await seedBillPayment(db, at, {
    method: "cash",
    applied: 3000,
    createdAt: "2026-10-20T07:02:00.000Z",
  });
  await seedSale(db, at, {
    code: "TA",
    number: 44,
    total: 3000,
    method: "cash",
    workingOrderId: marthaInvoicedCash.workingOrderId,
  });

  await seedBillPayment(db, at, {
    method: "card",
    applied: 411,
    requestedBy: ADA,
    attestedBy: ADA,
    state: "declined",
    createdAt: "2026-10-20T07:01:00.000Z",
    receivedAt: "2026-10-20T07:23:00.000Z",
  });
  await seedBillPayment(db, at, {
    method: "card",
    applied: 718,
    requestedBy: LEWIS,
    attestedBy: ADA,
    state: "failed",
    createdAt: "2026-10-20T07:02:00.000Z",
  });
  await withTransaction(db, async (tx) => {
    const actor = { nodeId: at.nodeId, printerId: at.printerId, deviceId: at.deviceId };
    const entry = {
      ...actor,
      personId: ADA,
      recordedAt: "2026-10-20T09:00:00.000Z",
    };
    await appendDrawerEntry(tx, {
      ...entry,
      id: "drawer-cash-in",
      kind: "cash_in",
      amount: 212,
      facts: { reason: "Float for Friday" },
    });
    await appendDrawerEntry(tx, {
      ...entry,
      id: "drawer-cash-out",
      kind: "cash_out",
      amount: -105,
      facts: { reason: "Paid the driver" },
    });
    const count = await appendDrawerEntry(tx, {
      ...entry,
      kind: "count",
      amount: 333,
      recordedAt: "2026-10-20T14:00:00.000Z",
      facts: { expected: "5.90" },
    });
    await appendDrawerEntry(tx, {
      ...entry,
      kind: "recount",
      amount: 444,
      firstCountId: count.id,
      recordedAt: "2026-10-20T14:01:00.000Z",
    });
    await appendDrawerEntry(tx, {
      ...entry,
      kind: "finish",
      amount: 244,
      firstCountId: count.id,
      recordedAt: "2026-10-20T14:02:00.000Z",
      facts: { amountLeft: "2.00", difference: "-1.46" },
    });
    await appendDrawerEntry(tx, { ...entry, kind: "cash_in", amount: 889, personId: LEWIS });
    await appendDrawerEntry(tx, {
      ...entry,
      kind: "cash_payment",
      amount: 2000,
      billPaymentId: marthaOpenBill.billPaymentId,
      personId: MARTHA,
    });
    for (const [saleId, personId] of [
      [marthaVoided.saleId, ADA],
      [lewisVoided.saleId, LEWIS],
    ] as const) {
      const [job] = await tx
        .insert(printJobs)
        .values({
          printerId: at.printerId,
          payload: Uint8Array.from([0x01]),
          saleId,
          receiptCopy: true,
        })
        .returning({ id: printJobs.id });
      await tx
        .insert(receiptReprints)
        .values({ saleId, personId, printJobId: job!.id, requestedAt: "2026-10-20T12:00:00.000Z" });
    }
  });

  // Dated between her tender refunds of 10:30 and 11:45, so the refunds must be merged by time; it
  // shares its time with her 11:10 tender refund and has the higher id.
  await seedBillRefund(db, at, marthaInvoicedCard.billPaymentId, {
    id: "00000000-0000-4000-8000-00000000b001",
    appliedAmount: 4567,
    tipAmount: 89,
    requestedBy: LEWIS,
    authorizedBy: LEWIS,
    attestedBy: MARTHA,
    createdAt: "2026-10-20T11:10:00.000Z",
  });
  // Shares its time with her 10:30 tender refund and has the lower id, so a tie is broken by id.
  await seedBillRefund(db, at, marthaOpenBill.billPaymentId, {
    id: "00000000-0000-4000-8000-000000009002",
    appliedAmount: 1357,
    tipAmount: 20,
    requestedBy: MARTHA,
    authorizedBy: LEWIS,
    createdAt: "2026-10-20T10:30:00.000Z",
  });
  await seedBillRefund(db, at, lewisBill.billPaymentId, {
    id: "00000000-0000-4000-8000-000000009003",
    appliedAmount: 8765,
    tipAmount: 55,
    requestedBy: LEWIS,
    authorizedBy: LEWIS,
    createdAt: "2026-10-20T10:45:00.000Z",
  });

  // Each opening's id sorts opposite to its time.
  await seedDrawerOpen(db, at, {
    id: "00000000-0000-4000-8000-00000000d001",
    reason: "calibration",
    personId: MARTHA,
    authorizedBy: MARTHA,
    openedAt: "2026-10-20T12:20:00.000Z",
  });
  await seedDrawerOpen(db, at, {
    id: "00000000-0000-4000-8000-00000000d002",
    reason: "manual",
    personId: LEWIS,
    authorizedBy: MARTHA,
    viaOverride: true,
    openedAt: "2026-10-20T12:10:00.000Z",
  });
  await seedDrawerOpen(db, at, {
    id: "00000000-0000-4000-8000-00000000d003",
    reason: "card_slip",
    personId: MARTHA,
    billPaymentId: marthaInvoicedCard.billPaymentId,
    openedAt: "2026-10-20T09:40:00.000Z",
  });
  await seedDrawerOpen(db, at, {
    id: "00000000-0000-4000-8000-00000000d004",
    reason: "tender_refund",
    personId: MARTHA,
    authorizedBy: LEWIS,
    saleId: marthaCash.saleId,
    tenderRefundId: "00000000-0000-4000-8000-00000000a002",
    openedAt: "2026-10-20T10:31:00.000Z",
  });
  await seedDrawerOpen(db, at, {
    id: "00000000-0000-4000-8000-00000000d005",
    reason: "bill_payment",
    personId: MARTHA,
    billPaymentId: marthaInvoicedCash.billPaymentId,
    openedAt: "2026-10-20T08:40:00.000Z",
  });
  await seedDrawerOpen(db, at, {
    id: "00000000-0000-4000-8000-00000000d006",
    reason: "cash_sale",
    personId: MARTHA,
    saleId: marthaCash.saleId,
    openedAt: "2026-10-20T08:30:00.000Z",
  });
  await seedDrawerOpen(db, at, {
    id: "00000000-0000-4000-8000-00000000d007",
    reason: "cash_sale",
    personId: LEWIS,
    saleId: lewisRefunded.saleId,
    openedAt: "2026-10-20T12:15:00.000Z",
  });
}

// The distinct sales Martha's rows name (voids TA/11 and TA/7; tender refunds TB/31, TB/33, TA/10 and
// TA/9; her cash-sale and tender-refund openings name TB/31 again), and the distinct bill payments
// (her two bill refunds' payments; her card-slip opening names the first again; her bill-payment
// opening names a third).
const MARTHA_SALE_IDS = 6;
const MARTHA_BILL_PAYMENT_IDS = 3;

function subject(personId: string): PersonalDataSubject {
  return {
    personId,
    language: "en",
    at: new Date("2026-10-25T12:00:00.000Z"),
    timeZone: "UTC",
  };
}

function onlyPart(parts: PersonalDataPart[]): PersonalDataPart {
  expect(parts).toHaveLength(1);
  return parts[0]!;
}

// As `sendPersonalData` does: prepare inside the snapshot turn, build outside it.
async function download(
  personId: string,
  part = onlyPart(actionsPersonalData(suite.db)),
  db: Database = suite.db,
) {
  const build = await db.withWriteLock(() => part.part.prepare(db, subject(personId)));
  return build();
}

async function text(personId: string): Promise<string> {
  const files = await download(personId);
  expect(files.map((f) => f.name)).toEqual(["actions.json"]);
  return files[0]!.content as string;
}

// Every statement the handle prepares, `$count` and `query.*` included, is prepared here
// (`packages/store/src/node-sqlite-adapter.ts`, `adaptNodeSqlite`); `session.client` is drizzle's
// own field for it.
function statementEntry(db: Database): { prepare: (query: string) => unknown } {
  return (db as unknown as { session: { client: { prepare: (query: string) => unknown } } }).session
    .client;
}

describe("actionsPersonalData", () => {
  it("is one server part declaring actions.json", () => {
    const { owner, part } = onlyPart(actionsPersonalData(suite.db));
    expect(owner).toBe("server");
    expect(part.files).toEqual(["actions.json"]);
    expect(ACTIONS_FILES).toEqual(["actions.json"]);
  });

  it("writes the person's sale voids, refunds and drawer openings, and nobody else's", async () => {
    expect(JSON.parse(await text(MARTHA))).toEqual({
      counts: {
        voids: 2,
        refunds: 6,
        drawerOpenings: 6,
        drawerEntries: 0,
        billPayments: 3,
        receiptReprints: 0,
      },
      voids: [
        { sale: formatInvoiceNumber("TA", 11), amount: "24.68", at: "2026-10-20T09:05:00.000Z" },
        { sale: formatInvoiceNumber("TA", 7), amount: "12.34", at: "2026-10-20T09:15:00.000Z" },
      ],
      refunds: [
        {
          kind: "bill_payment",
          sale: null,
          amount: "13.57",
          tip: "0.20",
          method: "cash",
          state: "completed",
          at: "2026-10-20T10:30:00.000Z",
          yourPart: ["requested"],
        },
        {
          kind: "sale",
          sale: formatInvoiceNumber("TB", 31),
          amount: "23.45",
          tip: "1.50",
          method: "cash",
          state: "completed",
          at: "2026-10-20T10:30:00.000Z",
          yourPart: ["requested"],
        },
        {
          kind: "sale",
          sale: formatInvoiceNumber("TB", 33),
          amount: "32.10",
          tip: "0.45",
          method: "cash",
          state: "completed",
          at: "2026-10-20T10:50:00.000Z",
          yourPart: ["authorized"],
        },
        {
          kind: "sale",
          sale: formatInvoiceNumber("TA", 10),
          amount: "54.32",
          tip: "0.99",
          method: "card",
          state: "completed",
          at: "2026-10-20T11:10:00.000Z",
          yourPart: ["attested"],
        },
        {
          kind: "bill_payment",
          sale: formatInvoiceNumber("TB", 41),
          amount: "45.67",
          tip: "0.89",
          method: "card",
          state: "completed",
          at: "2026-10-20T11:10:00.000Z",
          yourPart: ["attested"],
        },
        {
          kind: "sale",
          sale: formatInvoiceNumber("TA", 9),
          amount: "11.11",
          tip: "0.00",
          method: "card",
          state: "pending",
          at: "2026-10-20T11:45:00.000Z",
          yourPart: ["requested", "authorized"],
        },
      ],
      drawerOpenings: [
        {
          reason: "cash_sale",
          sale: formatInvoiceNumber("TB", 31),
          at: "2026-10-20T08:30:00.000Z",
          viaOverride: false,
          yourPart: ["opened"],
        },
        {
          reason: "bill_payment",
          sale: formatInvoiceNumber("TA", 44),
          at: "2026-10-20T08:40:00.000Z",
          viaOverride: false,
          yourPart: ["opened"],
        },
        {
          reason: "card_slip",
          sale: formatInvoiceNumber("TB", 41),
          at: "2026-10-20T09:40:00.000Z",
          viaOverride: false,
          yourPart: ["opened"],
        },
        {
          reason: "tender_refund",
          sale: formatInvoiceNumber("TB", 31),
          at: "2026-10-20T10:31:00.000Z",
          viaOverride: false,
          yourPart: ["opened"],
        },
        {
          reason: "manual",
          sale: null,
          at: "2026-10-20T12:10:00.000Z",
          viaOverride: true,
          yourPart: ["authorized"],
        },
        {
          reason: "calibration",
          sale: null,
          at: "2026-10-20T12:20:00.000Z",
          viaOverride: false,
          yourPart: ["opened", "authorized"],
        },
      ],
      drawerEntries: [],
      billPayments: [
        {
          sale: "TB/41",
          method: "card",
          amount: "60.00",
          tip: "1.25",
          state: "received",
          at: "2026-10-20T07:00:00.000Z",
          yourPart: ["requested"],
          outcomeAt: null,
        },
        {
          sale: null,
          method: "cash",
          amount: "20.00",
          tip: "0.00",
          state: "received",
          at: "2026-10-20T07:01:00.000Z",
          yourPart: ["requested"],
          outcomeAt: null,
        },
        {
          sale: "TA/44",
          method: "cash",
          amount: "30.00",
          tip: "0.00",
          state: "received",
          at: "2026-10-20T07:02:00.000Z",
          yourPart: ["requested"],
          outcomeAt: null,
        },
      ],
      receiptReprints: [],
    });
  });

  it("includes just Ada's recorded drawer amounts, bill roles and reprint requests", async () => {
    expect(JSON.parse(await text(ADA))).toEqual({
      counts: {
        voids: 0,
        refunds: 0,
        drawerOpenings: 0,
        drawerEntries: 5,
        billPayments: 2,
        receiptReprints: 1,
      },
      voids: [],
      refunds: [],
      drawerOpenings: [],
      drawerEntries: [
        { kind: "cash_in", at: "2026-10-20T09:00:00.000Z", amount: "2.12" },
        { kind: "cash_out", at: "2026-10-20T09:00:00.000Z", amount: "-1.05" },
        { kind: "count", at: "2026-10-20T14:00:00.000Z", amount: "3.33" },
        { kind: "recount", at: "2026-10-20T14:01:00.000Z", amount: "4.44" },
        { kind: "finish", at: "2026-10-20T14:02:00.000Z", amount: "2.44" },
      ],
      billPayments: [
        {
          sale: null,
          method: "card",
          amount: "4.11",
          tip: "0.00",
          state: "declined",
          at: "2026-10-20T07:01:00.000Z",
          yourPart: ["requested", "attested"],
          outcomeAt: "2026-10-20T07:23:00.000Z",
        },
        {
          sale: null,
          method: "card",
          amount: "7.18",
          tip: "0.00",
          state: "failed",
          at: "2026-10-20T07:02:00.000Z",
          yourPart: ["attested"],
          outcomeAt: "2026-10-20T08:05:00.000Z",
        },
      ],
      receiptReprints: [{ sale: formatInvoiceNumber("TA", 7), at: "2026-10-20T12:00:00.000Z" }],
    });
  });

  it("writes each entry's keys in the plan's order", async () => {
    const file = JSON.parse(await text(MARTHA));
    expect(JSON.stringify(Object.keys(file))).toBe(
      JSON.stringify([
        "counts",
        "voids",
        "refunds",
        "drawerOpenings",
        "drawerEntries",
        "billPayments",
        "receiptReprints",
      ]),
    );
    expect(JSON.stringify(file.counts)).toBe(
      JSON.stringify({
        voids: 2,
        refunds: 6,
        drawerOpenings: 6,
        drawerEntries: 0,
        billPayments: 3,
        receiptReprints: 0,
      }),
    );
    expect(JSON.stringify(file.voids[0])).toBe(
      JSON.stringify({
        sale: formatInvoiceNumber("TA", 11),
        amount: "24.68",
        at: "2026-10-20T09:05:00.000Z",
      }),
    );
    for (const entry of [file.refunds[0], file.refunds[1]])
      expect(JSON.stringify(Object.keys(entry))).toBe(
        JSON.stringify(["kind", "sale", "amount", "tip", "method", "state", "at", "yourPart"]),
      );
    expect(JSON.stringify(file.refunds[1])).toBe(
      JSON.stringify({
        kind: "sale",
        sale: formatInvoiceNumber("TB", 31),
        amount: "23.45",
        tip: "1.50",
        method: "cash",
        state: "completed",
        at: "2026-10-20T10:30:00.000Z",
        yourPart: ["requested"],
      }),
    );
    expect(JSON.stringify(file.drawerOpenings[0])).toBe(
      JSON.stringify({
        reason: "cash_sale",
        sale: formatInvoiceNumber("TB", 31),
        at: "2026-10-20T08:30:00.000Z",
        viaOverride: false,
        yourPart: ["opened"],
      }),
    );
  });

  it("downloads the subject’s own float times and counts, with no internal links", async () => {
    const subjectId = await seedPerson(suite.db, { displayName: "Float waiter" });
    const colleagueId = await seedPerson(suite.db, { displayName: "Other waiter" });
    await suite.db.insert(waiterFloats).values([
      {
        id: "00000000-0000-4000-8000-00000000f101",
        personId: subjectId,
        openedAt: "2026-11-28T12:00:00.000Z",
        settledAt: "2026-11-28T14:00:00.000Z",
        settlementDrawerId: place.printerId,
        firstCount: 4625,
        recount: 4700,
        expectedAtSettlement: 5000,
      },
      {
        personId: subjectId,
        openedAt: "2026-11-28T15:00:00.000Z",
      },
      {
        personId: colleagueId,
        openedAt: "2026-11-28T16:00:00.000Z",
      },
    ]);
    const actions = JSON.parse(await text(subjectId));
    expect(actions.counts.waiterFloats).toBe(2);
    expect(actions.waiterFloats).toEqual([
      {
        openedAt: "2026-11-28T12:00:00.000Z",
        settledAt: "2026-11-28T14:00:00.000Z",
        firstCount: "46.25",
        recount: "47.00",
        expected: "50.00",
        difference: "-3.00",
      },
      {
        openedAt: "2026-11-28T15:00:00.000Z",
        settledAt: null,
        firstCount: null,
        recount: null,
        expected: null,
        difference: null,
      },
    ]);
  });

  it("names none of a colleague's sales or amounts", async () => {
    const content = await text(MARTHA);
    expect(content).toContain(formatInvoiceNumber("TB", 31));
    for (const value of [
      formatInvoiceNumber("TA", 8),
      formatInvoiceNumber("TB", 32),
      formatInvoiceNumber("TB", 34),
      formatInvoiceNumber("TB", 42),
      "98.76",
      "34.56",
      "0.25",
      "67.89",
      "0.12",
      "87.65",
      "0.55",
    ])
      expect(content).not.toContain(value);
  });

  it("names no person, the colleague who acted with her nor herself", async () => {
    const content = await text(MARTHA);
    expect(content).toContain(formatInvoiceNumber("TA", 9));
    expect(content).not.toContain(LEWIS);
    expect(content).not.toContain(MARTHA);
  });

  it("holds no reason or note anybody typed", async () => {
    const content = await text(MARTHA);
    const typed = [
      ...(await suite.db.select({ text: saleVoids.reason }).from(saleVoids)),
      ...(await suite.db.select({ text: refunds.reason }).from(refunds)),
      ...(await suite.db.select({ text: refunds.attestationNote }).from(refunds)),
      ...(await suite.db.select({ text: billPayments.attestationNote }).from(billPayments)),
      ...(await suite.db.select({ text: drawerEntries.facts }).from(drawerEntries)).flatMap(
        ({ text }) => (typeof text?.reason === "string" ? [{ text: text.reason }] : []),
      ),
    ]
      .map((row) => row.text)
      .filter((value): value is string => value !== null);
    expect(new Set(typed).size).toBe(typed.length);
    expect(typed.length).toBe(20);
    const ada = await text(ADA);
    for (const value of typed) {
      expect(content).not.toContain(value);
      expect(ada).not.toContain(value);
    }
  });

  it("builds the same file in bounded turns, one per row read and one per chunk of ids", async () => {
    const expected = await download(MARTHA);
    const { part } = onlyPart(actionsPersonalData(suite.db, { chunk: 2 }));
    const build = await suite.db.withWriteLock(() => part.prepare(suite.db, subject(MARTHA)));
    const lock = vi.spyOn(suite.db, "withWriteLock");
    try {
      const files = await build();
      expect(lock.mock.calls.length).toBe(
        6 + Math.ceil(MARTHA_SALE_IDS / 2) + Math.ceil(MARTHA_BILL_PAYMENT_IDS / 2),
      );
      expect(files.map((f) => f.name)).toEqual(["actions.json"]);
      expect(files[0]!.content).toBe(expected[0]!.content);
    } finally {
      lock.mockRestore();
    }
  });

  it("looks up a sale or bill payment named twice only once", async () => {
    const { part } = onlyPart(actionsPersonalData(suite.db, { chunk: 1 }));
    const build = await suite.db.withWriteLock(() => part.prepare(suite.db, subject(MARTHA)));
    const lock = vi.spyOn(suite.db, "withWriteLock");
    try {
      await build();
      expect(lock.mock.calls.length).toBe(6 + MARTHA_SALE_IDS + MARTHA_BILL_PAYMENT_IDS);
    } finally {
      lock.mockRestore();
    }
  });

  it("refuses a chunk that is not a positive whole number", () => {
    for (const chunk of [0, -1, 1.5, Number.NaN])
      expect(() => actionsPersonalData(suite.db, { chunk })).toThrow(
        `personal-data actions chunk must be a positive whole number, not ${chunk}`,
      );
  });

  it("builds the same file one sale at a time", async () => {
    const files = await download(MARTHA);
    expect(await download(MARTHA, onlyPart(actionsPersonalData(suite.db, { chunk: 1 })))).toEqual(
      files,
    );
  });

  it("builds no file for a person with no action", async () => {
    expect(await download(NOBODY)).toEqual([]);
  });

  it("reads nothing in the snapshot turn, and takes its own turns only after it", async () => {
    const { part } = onlyPart(actionsPersonalData(suite.db));
    const throwingTx = new Proxy(
      {},
      {
        get(_target, property) {
          throw new Error(`prepare touched tx.${String(property)}`);
        },
      },
    ) as Transaction;
    const lock = vi.spyOn(suite.db, "withWriteLock");
    const reads = [
      ...(["select", "all", "get", "run", "execute"] as const).map((name) =>
        vi.spyOn(suite.db, name),
      ),
      vi.spyOn(statementEntry(suite.db), "prepare"),
    ];
    try {
      let locksDuringPrepare = -1;
      const build = await suite.db.withWriteLock(async () => {
        const returned = await part.prepare(throwingTx, subject(MARTHA));
        locksDuringPrepare = lock.mock.calls.length;
        return returned;
      });
      const readsDuringPrepare = reads.map((spy) => spy.mock.calls.length);
      for (const spy of reads) spy.mockRestore();
      expect(locksDuringPrepare).toBe(1);
      expect(readsDuringPrepare).toEqual([0, 0, 0, 0, 0, 0]);
      expect(lock.mock.calls.length).toBe(1);
      const files = await build();
      expect(lock.mock.calls.length).toBeGreaterThan(1);
      expect(files.map((f) => f.name)).toEqual(["actions.json"]);
    } finally {
      for (const spy of reads) spy.mockRestore();
      lock.mockRestore();
    }
  });

  it("includes the till count and later review in each manager's own export", async () => {
    const { db } = suite;
    const counter = randomUUID();
    const reviewer = randomUUID();
    await seedPerson(db, { id: counter, displayName: "Counter" });
    await seedPerson(db, { id: reviewer, displayName: "Reviewer" });
    const { billPaymentId } = await seedBillPayment(db, place, {
      method: "card",
      applied: 500,
      requestedBy: LEWIS,
    });
    const id = randomUUID();
    const sentAt = "2026-10-20T13:00:00.000Z";
    const reviewedAt = "2026-10-20T14:00:00.000Z";
    await db.insert(refunds).values({
      id,
      billPaymentId,
      nodeId: place.nodeId,
      source: "device",
      deviceId: place.deviceId,
      submissionId: randomUUID(),
      fingerprint: id,
      reason: "Wrong dish",
      requestedBy: LEWIS,
      authorizedBy: LEWIS,
      appliedAmount: 500,
      method: "card",
      provider: "sumup",
      providerPaymentRef: "payment",
      createdAt: sentAt,
      sentAt,
      sendCount: 1,
      state: "failed",
      counted: true,
      attestedBy: counter,
      failedAt: "2026-10-20T13:01:00.000Z",
    });
    await db
      .update(refunds)
      .set({
        reviewedBy: reviewer,
        reviewedAt,
        reviewNote: "Private confirmation",
      })
      .where(eq(refunds.id, id));
    for (const person of [counter, reviewer]) {
      const file = await text(person);
      expect(JSON.parse(file).refunds).toMatchObject([
        { kind: "bill_payment", yourPart: ["attested"], state: "failed", at: sentAt },
      ]);
      expect(file).not.toContain("Private confirmation");
      expect(file).not.toContain(reviewedAt);
    }
  });

  it("says a refund went back outside Waitron, not how the guest paid", async () => {
    const { db } = suite;
    const grace = "00000000-0000-4000-8000-0000000000e4";
    await seedPerson(db, { id: grace, displayName: "Grace" });
    const row = {
      ...{ appliedAmount: 500, tipAmount: 0, requestedBy: grace, authorizedBy: grace },
      ...{ method: "outside_waitron" as const, createdAt: "2026-10-20T13:00:00.000Z" },
    };
    const sale = await seedSale(db, place, { code: "TA", number: 50, total: 500, method: "cash" });
    const paid = { method: "card" as const, applied: 500, requestedBy: grace };
    const { billPaymentId } = await seedBillPayment(db, place, paid);
    const id = "00000000-0000-4000-8000-00000000c001";
    await seedTenderRefund(db, place, sale, { ...row, id, state: "completed" });
    await seedBillRefund(db, place, billPaymentId, { ...row, id: id.replace("c001", "c002") });
    expect(JSON.parse(await text(grace)).refunds).toMatchObject([
      { kind: "sale", method: "outside Waitron" },
      { kind: "bill_payment", method: "outside Waitron" },
    ]);
  });
});

describe("actionsPersonalData after the snapshot turn", () => {
  let later: Place;
  const laterSuite = useVenueDb({
    migrations: [CORE_MIGRATIONS],
    setup: async (db) => {
      later = await seedPlace(db);
      await seedActions(db, later);
    },
  });

  it("holds an action committed after the snapshot turn closed", async () => {
    const db = laterSuite.db;
    const { part } = onlyPart(actionsPersonalData(db));
    const build = await db.withWriteLock(() => part.prepare(db, subject(MARTHA)));
    const sale = await withTransaction(db, (tx) =>
      seedSale(tx, later, { code: "TA", number: 12, total: 3579, method: "cash" }),
    );
    await withTransaction(db, (tx) =>
      seedVoid(tx, sale.saleId, {
        id: "00000000-0000-4000-8000-00000000f004",
        voidedBy: MARTHA,
        voidedAt: "2026-10-20T09:25:00.000Z",
      }),
    );
    const files = await build();
    expect(JSON.parse(files[0]!.content as string).voids).toEqual([
      { sale: formatInvoiceNumber("TA", 11), amount: "24.68", at: "2026-10-20T09:05:00.000Z" },
      { sale: formatInvoiceNumber("TA", 7), amount: "12.34", at: "2026-10-20T09:15:00.000Z" },
      { sale: formatInvoiceNumber("TA", 12), amount: "35.79", at: "2026-10-20T09:25:00.000Z" },
    ]);
  });
});
