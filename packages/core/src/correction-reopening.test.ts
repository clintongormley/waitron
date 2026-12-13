import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  billReopenings,
  saleLines,
  sales,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { seedDevice, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  addDecimal,
  decimal,
  deviceOrigin,
  saleId as brandSaleId,
  workingOrderId,
  type SaleId,
} from "@waitron/shared";
import { seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";
import { recordCorrection, type RecordCorrectionInput } from "./record-correction.js";
import { recordSale, type RecordSaleLine } from "./record-sale.js";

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

describe("what closing a reopened bill may file that no other correction may (A1950)", () => {
  /** Rice and wine at 10% (wine at `wineRate`), less €3.30 paid on account at 10%: 13.20. */
  async function billWithAdvance(wineRate: "10.00" | "21.00") {
    const dish = (
      lineNo: number,
      name: string,
      vatRate: string,
      base: string,
      gross: string,
    ): RecordSaleLine => ({
      lineNo,
      name,
      descriptions: { "es-ES": name },
      quantity: "1",
      unitPrice: gross,
      vatRate,
      lineTotal: base,
      lineGross: gross,
    });
    const advance = await sell(
      [
        {
          ...dish(1, "Payment on account", "10.00", "3.00", "3.30"),
          advanceRole: "payment_on_account",
        },
      ],
      "3.30",
      [["10.00", "3.00", "0.30"]],
    );
    return sell(
      [
        dish(1, "Rice", "10.00", "10.00", "11.00"),
        dish(2, "Wine", wineRate, wineRate === "10.00" ? "5.00" : "4.55", "5.50"),
        {
          ...dish(3, "Payment on account", "10.00", "-3.00", "-3.30"),
          unitPrice: "-3.30",
          advanceRole: "deduction",
          deductsSaleId: advance.saleId,
        },
      ],
      "13.20",
      wineRate === "10.00"
        ? [["10.00", "12.00", "1.20"]]
        : [
            ["10.00", "7.00", "0.70"],
            ["21.00", "4.55", "0.95"],
          ],
    );
  }

  /** Three €1.25 and three €3.35 dishes at 10%, a row each: 13.80, filed as 12.57/1.23. */
  async function sixRows() {
    return sell(
      [1, 2, 3, 4, 5, 6].map((lineNo) => {
        const nibble = lineNo <= 3;
        return {
          lineNo,
          name: nibble ? "Nibble" : "Lager",
          descriptions: { "es-ES": nibble ? "Nibble" : "Lager" },
          quantity: "1",
          unitPrice: nibble ? "1.25" : "3.35",
          vatRate: "10.00",
          lineTotal: nibble ? "1.14" : "3.05",
          lineGross: nibble ? "1.25" : "3.35",
        };
      }),
      "13.80",
      [["10.00", "12.57", "1.23"]],
    );
  }

  /** Sells `lines`, storing `split` as the till does: each rate's VAT its lines' gross less base. */
  async function sell(lines: RecordSaleLine[], total: string, split: [string, string, string][]) {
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
        total,
        lines,
        vatBreakdown: split.map(([rate, base, tax]) => ({
          rate: decimal(rate),
          base: decimal(base),
          tax: decimal(tax),
        })),
        settlement: { kind: "deferred" },
        clock,
      }),
    );
    const ids = (
      await suite.db
        .select({ id: saleLines.id })
        .from(saleLines)
        .where(eq(saleLines.saleId, saleId))
        .orderBy(saleLines.lineNo)
    ).map((row) => row.id);
    return { billId, saleId, ids };
  }

  type Taken = [index: number, name: string, base: string, gross: string];

  /** A correction of `bill` taking `taken` off at 10%, split as `base` and `tax`. */
  function draft(
    bill: { saleId: SaleId; ids: string[] },
    taken: Taken[],
    [base, tax]: [string, string],
  ): Omit<RecordCorrectionInput, "authz"> {
    const total = addDecimal(decimal(base), decimal(tax));
    return {
      origin: deviceOrigin(seed.deviceId),
      operationDescription: "Food and drink",
      nodeId: seed.nodeId,
      seriesId: correctiveSeriesId,
      correctsSaleId: bill.saleId,
      total,
      lines: taken.map(([index, name, lineTotal, lineGross], at) => ({
        lineNo: at + 1,
        name,
        descriptions: { "es-ES": name },
        quantity: "-1",
        unitPrice: lineGross.slice(1),
        vatRate: "10.00",
        lineTotal,
        lineGross,
        correctsLineId: bill.ids[index]!,
      })),
      partialVatBreakdown: [{ rate: decimal("10.00"), base: decimal(base), tax: decimal(tax) }],
      clock,
    };
  }

  async function filedAsReopening(
    bill: { billId: string; saleId: SaleId },
    input: Omit<RecordCorrectionInput, "authz">,
  ) {
    const reopeningId = await reopen(bill.billId, bill.saleId);
    const filed = await withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, { ...input, authz: { reopeningId } }),
    );
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, filed.saleId));
    return row!;
  }

  async function refusedAsReopening(
    bill: { billId: string; saleId: SaleId },
    input: Omit<RecordCorrectionInput, "authz">,
  ) {
    const reopeningId = await reopen(bill.billId, bill.saleId);
    return withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, { ...input, authz: { reopeningId } }),
    ).then(
      () => undefined,
      (caught: unknown) => caught,
    );
  }

  /** The same correction asked for by a manager signed in on a till, no reopening behind it. */
  async function refusedFromTill(input: Omit<RecordCorrectionInput, "authz">) {
    const till = (await seedDevice(suite.db, {})).deviceId;
    const session = await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId: till, personId: managerId, pin: "2468" }),
    );
    return withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, { ...input, authz: { sessionId: session.id } }),
    ).then(
      () => undefined,
      (caught: unknown) => caught,
    );
  }

  const INVALID = { code: "sale.correction_breakdown_invalid" };

  it("takes the wine off at its whole €5.50 beside a €3.30 advance, all at 10%", async () => {
    const bill = await billWithAdvance("10.00");
    const wineFree = draft(bill, [[1, "Wine", "-5.00", "-5.50"]], ["-5.00", "-0.50"]);
    expect(await refusedFromTill(wineFree)).toMatchObject(INVALID);
    expect(await filedAsReopening(bill, wineFree)).toMatchObject({
      total: -550,
      vatBreakdown: [{ rate: "10.00", base: "-5.00", tax: "-0.50" }],
      restatedTotal: 770,
      restatedVatBreakdown: [{ rate: "10.00", base: "7.00", tax: "0.70" }],
    });
  });

  it("still refuses taking more off a reopened bill's dish than its own price", async () => {
    const bill = await billWithAdvance("10.00");
    const pastWine = draft(bill, [[1, "Wine", "-5.05", "-5.56"]], ["-5.05", "-0.51"]);
    expect(await refusedAsReopening(bill, pastWine)).toMatchObject(INVALID);
  });

  it("still refuses taking more off a reopened bill at a rate than it charged there with its advance added back", async () => {
    const unlinked = (lineNo: number, base: string, gross: string) => ({
      lineNo,
      name: "Adjustment",
      descriptions: { "es-ES": "Adjustment" },
      quantity: "-1",
      unitPrice: gross.slice(1),
      vatRate: "10.00",
      lineTotal: base,
      lineGross: gross,
      correctsLineId: null,
    });
    const alone = await billWithAdvance("21.00");
    const pastRate = draft(alone, [], ["-10.01", "-1.00"]);
    pastRate.lines = [unlinked(1, "-10.01", "-11.01")];
    expect(await refusedAsReopening(alone, pastRate)).toMatchObject(INVALID);

    const withRice = await billWithAdvance("21.00");
    const riceAndACent = draft(withRice, [[0, "Rice", "-10.00", "-11.00"]], ["-10.01", "-1.00"]);
    riceAndACent.lines = [...riceAndACent.lines, unlinked(2, "-0.01", "-0.01")];
    expect(await refusedAsReopening(withRice, riceAndACent)).toMatchObject(INVALID);
  });

  it("takes the €11.00 rice off a takeaway bill whose €3.30 advance leaves 10% at -3.00/-0.30", async () => {
    const bill = await billWithAdvance("21.00");
    const riceOff = draft(bill, [[0, "Rice", "-10.00", "-11.00"]], ["-10.00", "-1.00"]);
    expect(await refusedFromTill(riceOff)).toMatchObject(INVALID);
    const filed = await filedAsReopening(bill, riceOff);
    expect(filed).toMatchObject({
      total: -1100,
      vatBreakdown: [{ rate: "10.00", base: "-10.00", tax: "-1.00" }],
    });
    const [receipt] = await suite.db.select().from(sales).where(eq(sales.id, bill.saleId));
    expect(receipt!.vatBreakdown).toEqual([
      { rate: "10.00", base: "7.00", tax: "0.70" },
      { rate: "21.00", base: "4.55", tax: "0.95" },
    ]);
  });

  it("files the split pricing gives a 10% discount on six rows, -1.26/-0.12, not the share-out's -1.25/-0.13", async () => {
    const bill = await sixRows();
    const tenOff = draft(
      bill,
      [
        [0, "Nibble", "-0.12", "-0.13"],
        [1, "Nibble", "-0.12", "-0.13"],
        [2, "Nibble", "-0.12", "-0.13"],
        [3, "Lager", "-0.30", "-0.33"],
        [4, "Lager", "-0.30", "-0.33"],
        [5, "Lager", "-0.30", "-0.33"],
      ],
      ["-1.26", "-0.12"],
    );
    expect(await refusedFromTill(tenOff)).toMatchObject(INVALID);
    expect(await filedAsReopening(bill, tenOff)).toMatchObject({
      total: -138,
      vatBreakdown: [{ rate: "10.00", base: "-1.26", tax: "-0.12" }],
      restatedTotal: 1242,
      restatedVatBreakdown: [{ rate: "10.00", base: "11.31", tax: "1.11" }],
    });
  });
});
