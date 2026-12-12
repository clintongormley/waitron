import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  billReopenings,
  saleLines,
  sales,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import { hashPin } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { deviceOrigin, saleId as brandSaleId, workingOrderId, type SaleId } from "@waitron/shared";
import { seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";
import { recordCorrection, type RecordCorrectionInput } from "./record-correction.js";
import { recordSale } from "./record-sale.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
});

const AT = "2026-03-01T11:00:00.000Z";
const clock: RecordCorrectionInput["clock"] = {
  now: () => ({
    instant: new Date("2026-03-01T13:00:00Z"),
    offsetMinutes: 60,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("Unused clock anchor");
  },
  currentAnchor: () => null,
};

let backend: FakeFiscalBackend;
let seed: Awaited<ReturnType<typeof seedTaxpayer>>;
let correctiveSeriesId: Awaited<ReturnType<typeof seedCorrectiveSeries>>;
let staffId: string;
let managerId: string;

beforeEach(async () => {
  backend = new FakeFiscalBackend(suite.db);
  seed = await seedTaxpayer(suite.db);
  correctiveSeriesId = await seedCorrectiveSeries(suite.db, seed.nodeId);
  await withTransaction(suite.db, (tx) => backend.registerNode(tx, seed.nodeId));
  const [staff] = await seedPersons(suite.db, {
    displayName: "Staff without sale.rectify",
    role: "staff",
    pinHash: hashPin("1357"),
  });
  const [manager] = await seedPersons(suite.db, {
    displayName: "Manager",
    role: "manager",
    pinHash: hashPin("2468"),
  });
  staffId = staff!.id;
  managerId = manager!.id;
});

/** A placed bill and its receipt: two Coffees, 12.10 at 21%. */
async function closedBill(): Promise<{ billId: string; saleId: SaleId }> {
  const { id: billId } = await seedWorkingOrder(suite.db, {
    deviceId: null,
    nodeId: seed.nodeId,
    status: "placed",
    openedAt: AT,
  });
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Food and drink",
      origin: deviceOrigin(seed.deviceId),
      nodeId: seed.nodeId,
      seriesId: seed.seriesId,
      workingOrderId: workingOrderId(billId),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "12.10",
      lines: [coffee("2", "10.00", "12.10")],
      settlement: { kind: "deferred" },
      clock,
    }),
  );
  return { billId, saleId };
}

function coffee(quantity: string, lineTotal: string, lineGross: string) {
  return {
    lineNo: 1,
    name: "Coffee",
    descriptions: { "es-ES": "Coffee" },
    quantity,
    unitPrice: "5.00",
    vatRate: "21.00",
    lineTotal,
    lineGross,
  };
}

async function reopen(
  billId: string,
  versionId: SaleId,
  authorizedBy: string | null = null,
): Promise<string> {
  const [row] = await suite.db
    .insert(billReopenings)
    .values({
      workingOrderId: billId,
      reopenedAt: AT,
      reopenedBy: staffId,
      authorizedBy,
      statusBefore: "placed",
      reopenedVersionId: versionId,
    })
    .returning({ id: billReopenings.id });
  await suite.db.update(workingOrders).set({ status: "open" }).where(eq(workingOrders.id, billId));
  return row!.id;
}

async function close(reopeningId: string): Promise<void> {
  await suite.db
    .update(billReopenings)
    .set({ closedAt: AT, closedBy: staffId, closedHow: "unchanged" })
    .where(eq(billReopenings.id, reopeningId));
}

/** One of `saleId`'s two Coffees taken off. */
async function oneCoffeeOff(saleId: SaleId): Promise<Omit<RecordCorrectionInput, "authz">> {
  const [line] = await suite.db
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId));
  return {
    origin: deviceOrigin(seed.deviceId),
    operationDescription: "Food and drink",
    nodeId: seed.nodeId,
    seriesId: correctiveSeriesId,
    correctsSaleId: saleId,
    total: "-6.05",
    lines: [{ ...coffee("-1", "-5.00", "-6.05"), correctsLineId: line!.id }],
    clock,
  };
}

async function file(saleId: SaleId, reopeningId: string): Promise<typeof sales.$inferSelect> {
  const input = await oneCoffeeOff(saleId);
  const filed = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, { ...input, authz: { reopeningId } }),
  );
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, filed.saleId));
  return row!;
}

/** Reads `sales` inside the refused call's own transaction, before it rolls back, so a refusal
 * that came after a number was taken shows the corrective row it wrote. */
async function expectRefused(
  saleId: SaleId,
  reopeningId: string,
  reason: "not_open" | "other_bill" | "not_latest_version",
) {
  const input = await oneCoffeeOff(saleId);
  const { error, before, after } = await withTransaction(suite.db, async (tx) => {
    const before = await tx.select().from(sales);
    const error = await recordCorrection(tx, backend, { ...input, authz: { reopeningId } }).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    return { error, before, after: await tx.select().from(sales) };
  });
  expect(error).toMatchObject({
    code: "sale.correction_reopening_invalid",
    params: { saleId, reopeningId, reason },
  });
  expect(after).toEqual(before);
}

it("files a reopened bill's correction in the name of who reopened it, without sale.rectify", async () => {
  const { billId, saleId } = await closedBill();
  const filed = await file(saleId, await reopen(billId, saleId));
  expect(filed).toMatchObject({
    authorizedBy: staffId,
    correctsSaleId: saleId,
    restatesSaleId: saleId,
    total: -605,
    restatedTotal: 605,
  });
});

it("names whoever authorized the reopening when somebody did", async () => {
  const { billId, saleId } = await closedBill();
  const filed = await file(saleId, await reopen(billId, saleId, managerId));
  expect(filed.authorizedBy).toBe(managerId);
});

it("files a second reopening's correction, which started from the first one's", async () => {
  const { billId, saleId } = await closedBill();
  const firstReopening = await reopen(billId, saleId);
  const first = await file(saleId, firstReopening);
  await close(firstReopening);
  await suite.db
    .update(workingOrders)
    .set({ status: "placed" })
    .where(eq(workingOrders.id, billId));

  const reopeningId = await reopen(billId, brandSaleId(first.id));
  const input = await oneCoffeeOff(saleId);
  const { saleId: secondId } = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      ...input,
      total: "-3.03",
      lines: [{ ...input.lines[0]!, lineTotal: "-2.50", lineGross: "-3.03" }],
      authz: { reopeningId },
    }),
  );
  const [second] = await suite.db.select().from(sales).where(eq(sales.id, secondId));
  expect(second).toMatchObject({ restatesSaleId: first.id, correctsSaleId: saleId });
});

it("refuses a reopening of another bill", async () => {
  const mine = await closedBill();
  const other = await closedBill();
  await reopen(mine.billId, mine.saleId);
  await expectRefused(mine.saleId, await reopen(other.billId, other.saleId), "other_bill");
});

it("refuses a reopening already closed", async () => {
  const { billId, saleId } = await closedBill();
  const reopeningId = await reopen(billId, saleId);
  await close(reopeningId);
  await expectRefused(saleId, reopeningId, "not_open");
});

it("refuses a reopening that does not exist", async () => {
  const { saleId } = await closedBill();
  await expectRefused(saleId, crypto.randomUUID(), "not_open");
});

it("refuses a reopening whose document is no longer the latest version", async () => {
  const { billId, saleId } = await closedBill();
  const reopeningId = await reopen(billId, saleId);
  await file(saleId, reopeningId);
  await expectRefused(saleId, reopeningId, "not_latest_version");
});
