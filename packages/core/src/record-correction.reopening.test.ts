import { and, eq, isNull, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  billAdvances,
  billPayments,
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
  jobOrigin,
  negateDecimal,
  sumDecimals,
  saleId as brandSaleId,
  workingOrderId,
  type SaleId,
} from "@waitron/shared";
import { clockAt, seedBareSale, seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";
import { previewCorrectionAmounts, readCorrectionHistorySources } from "./correction-history.js";
import { recordCorrection, type RecordCorrectionInput } from "./record-correction.js";
import { recordSale, type RecordSaleLine } from "./record-sale.js";
import { returnedCredit } from "./standing-credit.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
});

const AT = "2026-03-01T11:00:00.000Z";
const clock = clockAt("2026-03-01T13:00:00Z", 60);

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
  by: { reopenedBy: string | null; reopenedByClose?: boolean } = { reopenedBy: staffId },
): Promise<string> {
  const [row] = await suite.db
    .insert(billReopenings)
    .values({
      workingOrderId: billId,
      reopenedAt: AT,
      ...by,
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

it("names nobody when the day close reopened the bill", async () => {
  const { billId, saleId } = await closedBill();
  const reopeningId = await reopen(billId, saleId, null, {
    reopenedBy: null,
    reopenedByClose: true,
  });
  const filed = await file(saleId, reopeningId);
  expect(filed).toMatchObject({ authorizedBy: null, total: -605, restatedTotal: 605 });
});

it("issues again, once and naming nobody, what the day close corrected naming nobody", async () => {
  const { billId, saleId } = await closedBill();
  const reopeningId = await reopen(billId, saleId, null, {
    reopenedBy: null,
    reopenedByClose: true,
  });
  const input = { ...(await oneCoffeeOff(saleId)), origin: jobOrigin("business_day_close") };
  const { saleId: refused } = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, { ...input, authz: { reopeningId } }),
  );
  await suite.db
    .update(billReopenings)
    .set({ closedAt: AT, closedHow: "day_close" })
    .where(eq(billReopenings.id, reopeningId));
  const again = () =>
    withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, {
        ...input,
        origin: jobOrigin("operator_script"),
        repeats: refused,
        total: "0.00",
        lines: [],
        authz: { asFirstAuthorised: true },
      }),
    );

  const issued = await again();

  const [row] = await suite.db.select().from(sales).where(eq(sales.id, issued.saleId));
  expect(row).toMatchObject({
    repeatsSaleId: refused,
    authorizedBy: null,
    total: 0,
    restatedTotal: 605,
  });
  await expect(again()).rejects.toMatchObject({ code: "sale.replacement_not_first" });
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

describe("a whole credit where another box's correction came back without its lines (A2483)", () => {
  const SPLIT = [{ rate: "21.00", base: "-5.00", tax: "-1.05" }];
  /** Another box took one Coffee off the reopened bill, 6.05, and its record is here now. */
  async function correctedElsewhere() {
    const { billId, saleId } = await closedBill();
    const reopeningId = await reopen(billId, saleId);
    const theirs = await seedBareSale(
      suite.db,
      { ...seed, seriesId: correctiveSeriesId },
      {
        total: "-6.05",
        invoiceNumber: 900,
        correctsSaleId: saleId,
        vatBreakdown: SPLIT,
        restatesSaleId: saleId,
        restatedTotal: "6.05",
        restatedVatBreakdown: [{ rate: "21.00", base: "5.00", tax: "1.05" }],
      },
    );
    await suite.db.execute(sql`insert into fake_fiscal_records
      (record_id, node_id, sale_id, sequence, kind, invoice_number, total, state, vat_breakdown)
      select ${crypto.randomUUID()}, node_id, ${theirs}, 900, 'correction', 900, '6.05', state,
        ${JSON.stringify([{ rate: "21.00", base: "5.00", tax: "1.05" }])}
      from fake_fiscal_records where sale_id = ${saleId}`);
    const credit = await withTransaction(suite.db, (tx) => returnedCredit(tx, saleId));
    const { clock: at, ...input } = await oneCoffeeOff(saleId);
    const whole = { ...input, clock: at, ...credit!, wholeInvoice: true };
    const fileWhole = (authz: RecordCorrectionInput["authz"], more = {}) =>
      withTransaction(suite.db, (tx) =>
        recordCorrection(tx, backend, { ...whole, ...more, authz }),
      );
    return { saleId, reopeningId, credit, fileWhole };
  }

  it("files minus what both left, as one line at each rate under the invoice's number", async () => {
    const { reopeningId, credit, fileWhole } = await correctedElsewhere();
    expect(credit).toMatchObject({ total: "-6.05", vatBreakdown: SPLIT });
    const { saleId: filed } = await fileWhole({ reopeningId });
    const lines = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, filed));
    expect(lines).toMatchObject([
      { name: "A/1", quantity: -1000, unitPrice: 500, lineTotal: -500, lineGross: -605 },
    ]);
  });

  it("refuses an empty second credit when nothing remains at any rate", async () => {
    const { reopeningId, fileWhole } = await correctedElsewhere();
    await fileWhole({ reopeningId });
    await expect(
      fileWhole({ reopeningId }, { total: "0.00", lines: [], vatBreakdown: [] }),
    ).rejects.toMatchObject({
      code: "sale.correction_not_whole",
    });
  });

  it("refuses any other total, and the same credit on a person's own authority", async () => {
    const { reopeningId, fileWhole } = await correctedElsewhere();
    await expect(fileWhole({ reopeningId }, { total: "-6.04" })).rejects.toMatchObject({
      code: "sale.correction_not_whole",
    });
    const { id: sessionId } = await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId: seed.deviceId, personId: managerId, pin: "2468" }),
    );
    await expect(fileWhole({ sessionId })).rejects.toMatchObject({
      code: "sale.correction_history_unusable",
    });
  });

  it("reads none of an invoice every correction of which has its lines", async () => {
    const { billId, saleId } = await closedBill();
    await file(saleId, await reopen(billId, saleId));
    expect(await withTransaction(suite.db, (tx) => returnedCredit(tx, saleId))).toBeNull();
  });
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
    bill: { billId: string; saleId: SaleId; versionId?: SaleId },
    input: Omit<RecordCorrectionInput, "authz">,
  ) {
    const reopeningId = await reopen(bill.billId, bill.versionId ?? bill.saleId);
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
  async function fileFromTill(input: Omit<RecordCorrectionInput, "authz">) {
    const till = (await seedDevice(suite.db, {})).deviceId;
    const session = await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId: till, personId: managerId, pin: "2468" }),
    );
    return withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, { ...input, authz: { sessionId: session.id } }),
    );
  }

  const refusedFromTill = (input: Omit<RecordCorrectionInput, "authz">) =>
    fileFromTill(input).then(
      () => undefined,
      (caught: unknown) => caught,
    );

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

  const row = (lineNo: number, name: string, base: string, gross: string): RecordSaleLine => ({
    lineNo,
    name,
    descriptions: { "es-ES": name },
    quantity: "1",
    unitPrice: gross.replace("-", ""),
    vatRate: "10.00",
    lineTotal: base,
    lineGross: gross,
  });

  type Bill = Awaited<ReturnType<typeof sell>>;

  /** Files `input` as the correction closing `bill`, reopened from the version `from`. */
  async function closeWith(
    bill: Bill,
    from: SaleId,
    input: Omit<RecordCorrectionInput, "authz">,
  ): Promise<SaleId> {
    const { id } = await filedAsReopening({ ...bill, versionId: from }, input);
    await suite.db
      .update(billReopenings)
      .set({ closedAt: AT, closedBy: staffId, closedHow: "printed", correctiveSaleId: id })
      .where(and(eq(billReopenings.workingOrderId, bill.billId), isNull(billReopenings.closedAt)));
    await suite.db
      .update(workingOrders)
      .set({ status: "placed" })
      .where(eq(workingOrders.id, bill.billId));
    return brandSaleId(id);
  }

  /** Gives 10.00 back from a till as the preview shares it, answering what each line gave. */
  async function tenBack(bill: Bill) {
    const shown = await withTransaction(suite.db, (tx) =>
      previewCorrectionAmounts(tx, backend, bill.saleId, seed.nodeId, {
        gross: decimal("10.00"),
      }),
    );
    const [{ base, tax }] = shown.vatBreakdown as [(typeof shown.vatBreakdown)[0]];
    await fileFromTill({
      ...draft(bill, [], [`-${base}`, `-${tax}`]),
      lines: shown.lines,
    });
    return {
      split: [base, tax],
      taken: shown.lines.map((line) => [line.correctsLineId, line.lineGross]),
    };
  }

  it.each(["21.00", "10.00"])(
    "deducts the corrected advance once from a €16 meal at %s percent",
    async (rate) => {
      const advance = await sell(
        [{ ...row(1, "Advance", "18.18", "20.00"), advanceRole: "payment_on_account" }],
        "20.00",
        [["10.00", "18.18", "1.82"]],
      );
      const deduction = {
        ...row(3, "Advance", "-18.18", "-20.00"),
        unitPrice: "-18.18",
        advanceRole: "deduction" as const,
        deductsSaleId: advance.saleId,
      };
      const bill = await sell(
        [
          { ...row(1, "Meal", rate === "21.00" ? "13.22" : "14.55", "16.00"), vatRate: rate },
          { ...row(2, "Extra", rate === "21.00" ? "7.44" : "8.18", "9.00"), vatRate: rate },
          deduction,
        ],
        "5.00",
        rate === "21.00"
          ? [
              ["10.00", "-18.18", "-1.82"],
              ["21.00", "20.66", "4.34"],
            ]
          : [["10.00", "4.55", "0.45"]],
      );
      const cancel = draft(bill, [[1, "Extra", "-8.18", "-9.00"]], ["-4.54", "-0.46"]);
      const split = (rate: string, base: string, tax: string) => ({
        rate: decimal(rate),
        base: decimal(base),
        tax: decimal(tax),
      });
      const change = {
        ...cancel,
        ...(rate === "21.00" && {
          partialVatBreakdown: [split("10.00", "3.64", "0.36"), split("21.00", "-7.44", "-1.56")],
        }),
        lines: [
          { ...cancel.lines[0]!, vatRate: rate, lineTotal: rate === "21.00" ? "-7.44" : "-8.18" },
          {
            ...deduction,
            lineNo: 2,
            quantity: "-1",
            correctsLineId: bill.ids[2]!,
            lineTotal: "18.18",
            lineGross: "20.00",
          },
          { ...deduction, unitPrice: "-14.54", lineTotal: "-14.54", lineGross: "-16.00" },
        ],
      };
      const reopeningId = await reopen(bill.billId, bill.saleId);
      const fileChange = (correction: Omit<RecordCorrectionInput, "authz">) =>
        withTransaction(suite.db, (tx) =>
          recordCorrection(tx, backend, { ...correction, authz: { reopeningId } }),
        );
      await expect(fileChange(change)).rejects.toMatchObject(INVALID);
      await fileFromTill(draft(advance, [[0, "Advance", "-3.64", "-4.00"]], ["-3.64", "-0.36"]));
      expect(await refusedFromTill(change)).toMatchObject(INVALID);
      if (rate === "10.00") {
        const [dish, reverse, replace] = change.lines;
        await expect(
          fileChange({ ...change, lines: [dish!, row(2, "Wine", "18.18", "20.00"), replace!] }),
        ).rejects.toMatchObject(INVALID);
        await expect(
          fileChange({
            ...change,
            lines: [dish!, reverse!, { ...replace!, vatRate: "21.00" }],
            partialVatBreakdown: [
              split("10.00", "10.00", "1.00"),
              split("21.00", "-14.54", "-1.46"),
            ],
          }),
        ).rejects.toMatchObject(INVALID);
        await expect(
          fileChange({
            ...change,
            total: "-4.99",
            lines: [dish!, reverse!, { ...replace!, lineGross: "-15.99" }],
            partialVatBreakdown: [split("10.00", "-4.54", "-0.45")],
          }),
        ).rejects.toMatchObject(INVALID);
        await expect(
          fileChange({
            ...change,
            lines: [dish!, reverse!, { ...replace!, unitPrice: "-14.55", lineTotal: "-14.55" }],
            partialVatBreakdown: [split("10.00", "-4.55", "-0.45")],
          }),
        ).rejects.toMatchObject(INVALID);
      }
      const { saleId: id } = await fileChange(change);
      expect(await suite.db.select().from(sales).where(eq(sales.id, id))).toMatchObject([
        { total: -500, restatesSaleId: null },
      ]);
      const history = await withTransaction(suite.db, (tx) =>
        readCorrectionHistorySources(tx, bill.saleId),
      );
      expect(history.standingDeductions).toMatchObject([
        { deductsSaleId: advance.saleId, lineTotal: -1454, lineGross: -1600 },
      ]);
      expect(history.history.lines.map((line) => line.id)).toEqual(bill.ids.slice(0, 2));
      expect(history.taken.map((piece) => piece.gross)).toEqual(rate === "10.00" ? ["16.00"] : []);
    },
  );

  describe("the day close bringing a reopened bill to nothing", () => {
    type Takes = { base: string; gross: string } | null;
    const EXCEEDS = { code: "sale.correction_exceeds_total" };

    const paidOnAccount = async (base: string, tax: string, gross: string) => {
      const advance = await sell(
        [{ ...row(1, "Advance", base, gross), advanceRole: "payment_on_account" }],
        gross,
        [["10.00", base, tax]],
      );
      return { base, gross, saleId: advance.saleId, ids: advance.ids };
    };
    type Advance = Awaited<ReturnType<typeof paidOnAccount>>;

    /** A bill of a 16.00 meal, an extra and `advances`, 5.00 still to pay, and the day close's
     * correction taking the dishes `off` and `takes` of each advance, or none of it when null. */
    async function dayClose(
      advances: Advance[],
      extra: { base: string; gross: string },
      takes: Takes[],
      off: ("Meal" | "Extra")[] = ["Extra"],
    ) {
      const dishes = [
        { name: "Meal", base: "14.55", gross: "16.00" },
        { name: "Extra", ...extra },
      ];
      const deduction = (advance: Advance, lineNo: number, less: NonNullable<Takes>) => ({
        ...row(lineNo, "Advance", `-${less.base}`, `-${less.gross}`),
        unitPrice: `-${less.base}`,
        advanceRole: "deduction" as const,
        deductsSaleId: advance.saleId,
      });
      const bill = await sell(
        [
          ...dishes.map((dish, at) => row(at + 1, dish.name, dish.base, dish.gross)),
          ...advances.map((advance, at) => deduction(advance, at + 3, advance)),
        ],
        "5.00",
        [["10.00", "4.55", "0.45"]],
      );
      const taken = off.map((name): Taken => {
        const at = dishes.findIndex((dish) => dish.name === name);
        return [at, name, `-${dishes[at]!.base}`, `-${dishes[at]!.gross}`];
      });
      const drafted = draft(bill, taken, ["0.00", "0.00"]);
      const lines = [
        ...drafted.lines,
        ...advances.map((advance, at) => ({
          ...deduction(advance, at + 3, advance),
          quantity: "-1",
          correctsLineId: bill.ids[at + 2]!,
          lineTotal: advance.base,
          lineGross: advance.gross,
        })),
        ...advances.flatMap((advance, at) => {
          const less = takes[at]!;
          return less === null ? [] : [deduction(advance, at + 3, less)];
        }),
      ].map((line, at) => ({ ...line, lineNo: at + 1 }));
      const sum = (values: string[]) => sumDecimals(values.map((value) => decimal(value)));
      const base = sum(lines.map((line) => line.lineTotal));
      const total = sum(lines.map((line) => line.lineGross!));
      const change: Omit<RecordCorrectionInput, "authz"> = {
        ...drafted,
        origin: jobOrigin("business_day_close"),
        total,
        partialVatBreakdown: [
          { rate: decimal("10.00"), base, tax: addDecimal(total, negateDecimal(base)) },
        ],
        lines,
      };
      return { bill, change };
    }

    /** A 25.00 meal with a 20.00 advance and 5.00 cash, cut to 16.00. */
    async function cutTo16(takes: Takes) {
      const advance = await paidOnAccount("18.18", "1.82", "20.00");
      return { advance, ...(await dayClose([advance], { base: "8.18", gross: "9.00" }, [takes])) };
    }

    /** A 35.00 meal with advances of 20.00 and 10.00 and 5.00 cash, cut to 16.00. */
    const cutUnderTwo = async (takes: [Takes, Takes]) =>
      dayClose(
        [
          await paidOnAccount("18.18", "1.82", "20.00"),
          await paidOnAccount("9.09", "0.91", "10.00"),
        ],
        { base: "17.27", gross: "19.00" },
        takes,
      );

    const MEAL = { base: "14.55", gross: "16.00" };
    const FILED = { total: -500, vatBreakdown: [{ rate: "10.00", base: "-4.55", tax: "-0.45" }] };

    it("takes off no more than the meal when the day close brings a reopened bill to nothing", async () => {
      const { bill, change } = await cutTo16(MEAL);
      expect(await filedAsReopening(bill, change)).toMatchObject(FILED);
    });

    it("stops taking an advance off when the other covers the meal", async () => {
      const { bill, change } = await cutUnderTwo([MEAL, null]);
      expect(await filedAsReopening(bill, change)).toMatchObject(FILED);
    });

    it("stops taking the advance off when every dish is cancelled", async () => {
      const advance = await paidOnAccount("18.18", "1.82", "20.00");
      const { bill, change } = await dayClose(
        [advance],
        { base: "8.18", gross: "9.00" },
        [null],
        ["Meal", "Extra"],
      );
      expect(await filedAsReopening(bill, change)).toMatchObject(FILED);
    });

    it.each<[string, Takes]>([
      ["10.00", { base: "9.09", gross: "10.00" }],
      ["0.01", { base: "0.01", gross: "0.01" }],
      ["nothing", null],
      ["a base 1.00 more", { base: "15.55", gross: "16.00" }],
      ["a base 1.00 less", { base: "13.55", gross: "16.00" }],
      ["a base 0.01 more", { base: "14.56", gross: "16.00" }],
      ["a base 0.01 less", { base: "14.54", gross: "16.00" }],
    ])("refuses it when it takes off %s", async (_name, takes) => {
      const { bill, change } = await cutTo16(takes);
      expect(await refusedAsReopening(bill, change)).toMatchObject(INVALID);
    });

    it("refuses it when an advance is taken off again at 0.00", async () => {
      const { bill, change } = await cutUnderTwo([MEAL, { base: "0.00", gross: "0.00" }]);
      expect(await refusedAsReopening(bill, change)).toMatchObject(INVALID);
    });

    it.each<[string, Takes]>([
      ["20.00", { base: "18.18", gross: "20.00" }],
      ["21.00", { base: "19.09", gross: "21.00" }],
    ])("refuses %s, which takes the bill below nothing", async (_name, takes) => {
      const { bill, change } = await cutTo16(takes);
      expect(await refusedAsReopening(bill, change)).toMatchObject(EXCEEDS);
    });

    it("refuses more than the advance stands at", async () => {
      const { bill, change } = await cutUnderTwo([null, MEAL]);
      expect(await refusedAsReopening(bill, change)).toMatchObject(INVALID);
    });

    it("refuses it for an advance already cut", async () => {
      const { advance, bill, change } = await cutTo16({ base: "4.55", gross: "5.00" });
      await fileFromTill(draft(advance, [[0, "Advance", "-3.64", "-4.00"]], ["-3.64", "-0.36"]));
      expect(await refusedAsReopening(bill, change)).toMatchObject(INVALID);
    });

    describe("changed on the way", () => {
      type Change = Omit<RecordCorrectionInput, "authz">;
      const deducts = (line: RecordSaleLine) =>
        line.advanceRole === "deduction" && line.correctsLineId == null;
      const withSplit = (change: Change, lines: RecordSaleLine[], rates = ["10.00"]): Change => {
        const groups = rates.map((rate) => {
          const at = lines.filter((line) => line.vatRate === rate);
          const base = sumDecimals(at.map((line) => decimal(line.lineTotal)));
          const gross = sumDecimals(at.map((line) => decimal(line.lineGross!)));
          return { rate: decimal(rate), base, tax: addDecimal(gross, negateDecimal(base)) };
        });
        return { ...change, lines, partialVatBreakdown: groups };
      };

      it.each<[string, (line: RecordSaleLine) => RecordSaleLine, string[]?]>([
        [
          "at 21%, its base the split at 21%",
          (line) => ({
            ...line,
            vatRate: "21.00",
            unitPrice: "-13.22",
            lineTotal: "-13.22",
          }),
          ["10.00", "21.00"],
        ],
        [
          "charged instead of taken off",
          (line) => ({ ...line, lineTotal: "14.55", lineGross: "16.00" }),
        ],
        ["a base of another unit price", (line) => ({ ...line, unitPrice: "-14.54" })],
        ["two of them", (line) => ({ ...line, quantity: "2" })],
        ["naming no advance", (line) => ({ ...line, deductsSaleId: null })],
      ])("refuses a deduction %s", async (_name, alter, rates) => {
        const { bill, change } = await cutTo16(MEAL);
        const lines = change.lines.map((line) => (deducts(line) ? alter(line) : line));
        const altered = withSplit(change, lines, rates);
        expect(await refusedAsReopening(bill, altered)).toMatchObject(INVALID);
      });

      it("refuses one advance taken off in two parts", async () => {
        const { bill, change } = await cutTo16(MEAL);
        const at = change.lines.findIndex(deducts);
        const part = (lineNo: number, base: string, gross: string) => ({
          ...change.lines[at]!,
          lineNo,
          unitPrice: `-${base}`,
          lineTotal: `-${base}`,
          lineGross: `-${gross}`,
        });
        const lines = [
          ...change.lines.filter((line) => !deducts(line)),
          part(at + 1, "9.09", "10.00"),
          part(at + 2, "5.45", "6.00"),
        ];
        expect(await refusedAsReopening(bill, withSplit(change, lines))).toMatchObject(INVALID);
      });

      it("refuses another bill's advance in place of its own", async () => {
        const { bill, change } = await cutTo16(MEAL);
        const other = await paidOnAccount("18.18", "1.82", "20.00");
        const lines = change.lines.map((line) =>
          deducts(line) ? { ...line, deductsSaleId: other.saleId } : line,
        );
        expect(await refusedAsReopening(bill, withSplit(change, lines))).toMatchObject(INVALID);
      });

      it("accepts both advances cut, newest first or not", async () => {
        const { bill, change } = await cutUnderTwo([
          { base: "9.09", gross: "10.00" },
          { base: "5.45", gross: "6.00" },
        ]);
        expect(await filedAsReopening(bill, change)).toMatchObject({ total: -500 });
      });

      describe("no longer taking off a 1.00 advance the receipt took off at a base of 0.90", () => {
        /** Its line given back at `base` and `gross`, the bill still coming to nothing. */
        async function givenBack(base: string, gross: string, meal: Takes) {
          const kept = await paidOnAccount("18.18", "1.82", "20.00");
          const small = { ...(await paidOnAccount("0.91", "0.09", "1.00")), base: "0.90" };
          const extra = { base: "9.08", gross: "10.00" };
          const { bill, change } = await dayClose([kept, small], extra, [meal, null]);
          const lines = change.lines.map((line) =>
            line.deductsSaleId === small.saleId
              ? { ...line, lineTotal: base, lineGross: gross }
              : line,
          );
          return { bill, change: { ...withSplit(change, lines), total: "-5.00" } };
        }

        it("files the exact opposite of that line", async () => {
          const { bill, change } = await givenBack("0.90", "1.00", MEAL);
          expect(await filedAsReopening(bill, change)).toMatchObject(FILED);
        });

        it.each<[string, string, string, Takes]>([
          ["its own base, a cent more", "0.91", "1.00", MEAL],
          ["a base a cent less", "0.89", "1.00", MEAL],
          // The other advance takes the cent, so that only this line is wrong.
          ["a gross a cent more", "0.90", "1.01", { base: "14.55", gross: "16.01" }],
        ])("refuses %s", async (_name, base, gross, meal) => {
          const { bill, change } = await givenBack(base, gross, meal);
          expect(await refusedAsReopening(bill, change)).toMatchObject(INVALID);
        });
      });

      it("refuses to put back a line filed at a base above its gross", async () => {
        const kept = await paidOnAccount("18.18", "1.82", "20.00");
        const small = { ...(await paidOnAccount("0.01", "0.00", "0.01")), base: "0.02" };
        const extra = { base: "8.20", gross: "9.01" };
        const { bill, change } = await dayClose([kept, small], extra, [MEAL, null]);
        expect(await refusedAsReopening(bill, change)).toMatchObject(INVALID);
      });
    });

    it("refuses it from a person", async () => {
      const { bill, change } = await cutTo16(MEAL);
      const byHand = { ...change, origin: deviceOrigin(seed.deviceId) };
      expect(await refusedAsReopening(bill, byHand)).toMatchObject(INVALID);
    });

    it("refuses it from a day close that closes no reopening", async () => {
      const { change } = await cutTo16(MEAL);
      expect(await refusedFromTill(change)).toMatchObject(INVALID);
    });

    describe("raised after an advance was cut to nothing", () => {
      /** A bill at 0.00 whose 10.00 advance the day close cut to nothing, its 20.00 one to the
       * 16.00 meal; and `raised`, a 12.00 salad added and 10.00 taken off for `named`. */
      async function cutToNothing() {
        const kept = await paidOnAccount("18.18", "1.82", "20.00");
        const cut = await paidOnAccount("9.09", "0.91", "10.00");
        const extra = { base: "17.27", gross: "19.00" };
        const { bill, change } = await dayClose([kept, cut], extra, [MEAL, null]);
        await closeWith(bill, bill.saleId, change);
        const raised = (named: SaleId): Omit<RecordCorrectionInput, "authz"> => ({
          ...draft(bill, [], ["1.82", "0.18"]),
          lines: [
            row(1, "Salad", "10.91", "12.00"),
            {
              ...row(2, "Advance", "-9.09", "-10.00"),
              unitPrice: "-9.09",
              advanceRole: "deduction",
              deductsSaleId: named,
            },
          ],
        });
        return { bill, kept, cut, raised };
      }

      /** Records that `advance` was paid on `billId`; its row stays on `rowOn`, as after a move. */
      const paidOn = (billId: string, advance: Advance, rowOn = billId) =>
        payment(billId, advance, Number(advance.gross.replace(".", "")), "cash", rowOn);

      async function payment(
        billId: string,
        advance: Advance,
        cents: number,
        method: "cash" | "booking_advance",
        rowOn = billId,
      ) {
        const origin = { source: "device" as const, deviceId: seed.deviceId };
        const [paid] = await suite.db
          .insert(billPayments)
          .values({
            ...origin,
            workingOrderId: billId,
            submissionId: crypto.randomUUID(),
            fingerprint: "payment",
            kind: "contribution",
            method,
            applied: cents,
            tendered: method === "cash" ? cents : null,
            state: "received",
            receivedAt: AT,
            requestedBy: staffId,
          })
          .returning({ id: billPayments.id });
        await suite.db.insert(billAdvances).values({
          workingOrderId: rowOn,
          advanceSaleId: advance.saleId,
          billPaymentId: paid!.id,
        });
      }

      it("takes the bill's own advance off again, whole", async () => {
        const { bill, cut, raised } = await cutToNothing();
        await paidOn(bill.billId, cut);
        expect(await filedAsReopening(bill, raised(cut.saleId))).toMatchObject({ total: 200 });
      });

      it("reads whose advance it is from its payment, which moves with the bill", async () => {
        const { bill, cut, raised } = await cutToNothing();
        const { billId: before } = await closedBill();
        await paidOn(bill.billId, cut, before);
        expect(await filedAsReopening(bill, raised(cut.saleId))).toMatchObject({ total: 200 });
      });

      it("refuses another bill's advance", async () => {
        const { bill, raised } = await cutToNothing();
        const { billId: other } = await closedBill();
        const theirs = await paidOnAccount("9.09", "0.91", "10.00");
        await paidOn(other, theirs);
        expect(await refusedAsReopening(bill, raised(theirs.saleId))).toMatchObject(INVALID);
      });

      it("refuses an advance already given back", async () => {
        const { bill, cut, raised } = await cutToNothing();
        await paidOn(bill.billId, cut);
        await fileFromTill(draft(cut, [[0, "Advance", "-9.09", "-10.00"]], ["-9.09", "-0.91"]));
        expect(await refusedAsReopening(bill, raised(cut.saleId))).toMatchObject(INVALID);
      });

      it("refuses it when the advance's payment is on another bill", async () => {
        const { bill, cut, raised } = await cutToNothing();
        const { billId: other } = await closedBill();
        await paidOn(other, cut, bill.billId);
        expect(await refusedAsReopening(bill, raised(cut.saleId))).toMatchObject(INVALID);
      });

      it("refuses an advance the bill still takes off", async () => {
        const { bill, kept, raised } = await cutToNothing();
        await paidOn(bill.billId, kept);
        const change = raised(kept.saleId);
        const whole = { unitPrice: "-18.18", lineTotal: "-18.18", lineGross: "-20.00" };
        const lines = [row(1, "Salad", "20.00", "22.00"), { ...change.lines[1]!, ...whole }];
        expect(await refusedAsReopening(bill, { ...change, lines })).toMatchObject(INVALID);
      });

      it("refuses it twice in one correction", async () => {
        const { bill, cut, raised } = await cutToNothing();
        await paidOn(bill.billId, cut);
        const once = raised(cut.saleId);
        const twice = {
          ...once,
          total: "2.00",
          lines: [
            row(1, "Salad", "20.00", "22.00"),
            once.lines[1]!,
            { ...once.lines[1]!, lineNo: 3 },
          ],
        };
        expect(await refusedAsReopening(bill, twice)).toMatchObject(INVALID);
      });

      describe("part of it, at the day close, on a bill that comes to nothing", () => {
        type Part = [base: string, gross: string];
        interface Asked {
          takes?: Part[];
          salad?: Part;
          /** Which advance: the one cut to nothing, unless this says otherwise. */
          of?: "the other bill's" | "one it still takes off";
          givenBack?: Part;
          /** What the payment put on the bill, in cents, when a booking's. */
          booked?: number;
          person?: true;
          otherReopened?: true;
        }

        /** The bill, and a correction adding a salad worth what is taken off unless `salad` says so. */
        async function asked({ takes = [["5.45", "6.00"]], ...by }: Asked) {
          const { bill, kept, cut } = await cutToNothing();
          const theirs = await paidOnAccount("9.09", "0.91", "10.00");
          const other = await closedBill();
          await paidOn(other.billId, theirs);
          if (by.otherReopened) await reopen(other.billId, other.saleId);
          await paidOn(bill.billId, kept);
          if (by.booked === undefined) await paidOn(bill.billId, cut);
          else await payment(bill.billId, cut, by.booked, "booking_advance");
          if (by.givenBack) {
            const [base, gross] = by.givenBack;
            const tax = addDecimal(decimal(base), negateDecimal(decimal(gross)));
            const back = draft(cut, [[0, "Advance", `-${base}`, `-${gross}`]], [`-${base}`, tax]);
            await fileFromTill(back);
          }
          const sum = (values: string[]) => sumDecimals(values.map((value) => decimal(value)));
          const salad = by.salad ?? [sum(takes.map(([base]) => base)), sum(takes.map((t) => t[1]))];
          const { saleId } =
            by.of === undefined ? cut : by.of === "the other bill's" ? theirs : kept;
          const lines = [
            row(1, "Salad", ...salad),
            ...takes.map(([base, gross], at) => ({
              ...row(at + 2, "Advance", `-${base}`, `-${gross}`),
              unitPrice: `-${base}`,
              advanceRole: "deduction" as const,
              deductsSaleId: saleId,
            })),
          ];
          const base = sum(lines.map((line) => line.lineTotal));
          const total = sum(lines.map((line) => line.lineGross!));
          const change = {
            ...draft(bill, [], [base, addDecimal(total, negateDecimal(base))]),
            lines,
            ...(!by.person && { origin: jobOrigin("business_day_close") }),
          };
          return { bill, change };
        }

        it.each<[string, Asked]>([
          ["6.00 of 10.00", {}],
          ["9.99 of 10.00", { takes: [["9.08", "9.99"]] }],
          ["5.00 of the 6.00 left", { givenBack: ["3.64", "4.00"], takes: [["4.55", "5.00"]] }],
          ["2.00 of a booking's 3.00", { booked: 300, takes: [["1.82", "2.00"]] }],
          ["all of a booking's 3.00", { booked: 300, takes: [["2.73", "3.00"]] }],
        ])("is accepted: %s", async (_name, by) => {
          const { bill, change } = await asked(by);
          expect(await filedAsReopening(bill, change)).toMatchObject({ total: 0 });
        });

        it.each<[string, Asked]>([
          ["asked by a person", { person: true }],
          ["on a bill of 0.01", { salad: ["5.46", "6.01"] }],
          ["on a bill of 1.00", { salad: ["6.36", "7.00"] }],
          ["its base a cent more", { takes: [["5.46", "6.00"]] }],
          ["its base a cent less", { takes: [["5.44", "6.00"]] }],
          [
            "in two parts",
            {
              takes: [
                ["2.73", "3.00"],
                ["2.73", "3.00"],
              ],
            },
          ],
          ["of another bill's advance", { of: "the other bill's" }],
          ["of another reopened bill's", { of: "the other bill's", otherReopened: true }],
          ["of an advance it still takes off", { of: "one it still takes off" }],
          ["11.00 of 10.00", { takes: [["10.00", "11.00"]] }],
          ["7.00 of the 6.00 left", { givenBack: ["3.64", "4.00"], takes: [["6.36", "7.00"]] }],
          ["once it went back whole", { givenBack: ["9.09", "10.00"] }],
          ["3.01 of a booking's 3.00", { booked: 300, takes: [["2.74", "3.01"]] }],
          ["6.00 of a booking's 3.00", { booked: 300 }],
        ])("is refused %s", async (_name, by) => {
          const { bill, change } = await asked(by);
          expect(await refusedAsReopening(bill, change)).toMatchObject(INVALID);
        });

        it("is refused closing no reopening", async () => {
          const { change } = await asked({});
          expect(await refusedFromTill(change)).toMatchObject(INVALID);
        });
      });

      describe("the 10.00 a booking paid, of which the bill took 3.00", () => {
        /** The salad raised by what is taken off again, and a further 2.00. */
        async function takingOff(base: string, gross: string, method: "booking_advance" | "cash") {
          const { bill, cut, raised } = await cutToNothing();
          await payment(bill.billId, cut, 300, method);
          const change = raised(cut.saleId);
          const taken = { unitPrice: `-${base}`, lineTotal: `-${base}`, lineGross: `-${gross}` };
          const salad = [decimal(base), decimal(gross)].map((value, at) =>
            addDecimal(value, decimal(at === 0 ? "1.82" : "2.00")),
          );
          const altered = {
            ...draft(bill, [], ["1.82", "0.18"]),
            lines: [row(1, "Salad", salad[0]!, salad[1]!), { ...change.lines[1]!, ...taken }],
          };
          return { bill, altered };
        }

        it("is taken off again at 3.00", async () => {
          const { bill, altered } = await takingOff("2.73", "3.00", "booking_advance");
          expect(await filedAsReopening(bill, altered)).toMatchObject({ total: 200 });
        });

        it.each([
          ["6.00", "5.45"],
          ["3.01", "2.74"],
          ["2.99", "2.72"],
          ["10.00", "9.09"],
          ["3.00", "2.72"],
          ["3.00", "2.74"],
        ])("is refused at %s, its base %s", async (gross, base) => {
          const { bill, altered } = await takingOff(base, gross, "booking_advance");
          expect(await refusedAsReopening(bill, altered)).toMatchObject(INVALID);
        });

        it("is no measure for another kind of payment, which counts whole", async () => {
          const { bill, altered } = await takingOff("2.73", "3.00", "cash");
          expect(await refusedAsReopening(bill, altered)).toMatchObject(INVALID);
        });

        it("is taken off at the 2.00 its receipt still stands at once the rest went back", async () => {
          const { bill, cut, raised } = await cutToNothing();
          await payment(bill.billId, cut, 300, "booking_advance");
          await fileFromTill(draft(cut, [[0, "Advance", "-7.27", "-8.00"]], ["-7.27", "-0.73"]));
          const change = raised(cut.saleId);
          const taken = { unitPrice: "-1.82", lineTotal: "-1.82", lineGross: "-2.00" };
          const altered = {
            ...draft(bill, [], ["1.82", "0.18"]),
            lines: [row(1, "Salad", "3.64", "4.00"), { ...change.lines[1]!, ...taken }],
          };
          expect(await filedAsReopening(bill, altered)).toMatchObject({ total: 200 });
        });
      });

      it("refuses it from a till that closes no reopening", async () => {
        const { bill, cut, raised } = await cutToNothing();
        await paidOn(bill.billId, cut);
        expect(await refusedFromTill(raised(cut.saleId))).toMatchObject(INVALID);
      });

      it.each([
        ["more", "10.00", "11.00", "0.91", "0.09"],
        ["less", "8.18", "9.00", "2.73", "0.27"],
        ["a cent more", "9.10", "10.01", "1.81", "0.18"],
        ["a cent less", "9.08", "9.99", "1.83", "0.18"],
        ["a base a cent more", "9.10", "10.00", "1.81", "0.19"],
        ["a base a cent less", "9.08", "10.00", "1.83", "0.17"],
      ])("refuses %s than the advance stands at", async (_name, less, gross, base, tax) => {
        const { bill, cut, raised } = await cutToNothing();
        await paidOn(bill.billId, cut);
        const change = raised(cut.saleId);
        const taken = { unitPrice: `-${less}`, lineTotal: `-${less}`, lineGross: `-${gross}` };
        const altered = {
          ...draft(bill, [], [base, tax]),
          lines: [change.lines[0]!, { ...change.lines[1]!, ...taken }],
        };
        expect(await refusedAsReopening(bill, altered)).toMatchObject(INVALID);
      });
    });
  });

  describe.each(["10.00", "21.00"])(
    "a €16 meal less a €6 advance, the meal at %s percent",
    (rate) => {
      const split = (base: string, tax: string) => [
        { rate: decimal("10.00"), base: decimal(base), tax: decimal(tax) },
      ];

      async function mealWithAdvance() {
        const advance = await sell(
          [{ ...row(1, "Advance", "5.45", "6.00"), advanceRole: "payment_on_account" }],
          "6.00",
          [["10.00", "5.45", "0.55"]],
        );
        const deduction = {
          ...row(2, "Advance", "-5.45", "-6.00"),
          unitPrice: "-5.45",
          advanceRole: "deduction" as const,
          deductsSaleId: advance.saleId,
        };
        const bill = await sell(
          [
            { ...row(1, "Meal", rate === "10.00" ? "14.55" : "13.22", "16.00"), vatRate: rate },
            deduction,
          ],
          "10.00",
          rate === "10.00"
            ? [["10.00", "9.10", "0.90"]]
            : [
                ["10.00", "-5.45", "-0.55"],
                ["21.00", "13.22", "2.78"],
              ],
        );
        const reversal = {
          ...deduction,
          lineNo: 1,
          quantity: "-1",
          correctsLineId: bill.ids[1]!,
          lineTotal: "5.45",
          lineGross: "6.00",
        };
        const back = (base: string, gross: string) =>
          fileFromTill(
            draft(
              advance,
              [[0, "Advance", base, gross]],
              [base, `-${(Number(base) - Number(gross)).toFixed(2)}`],
            ),
          );
        return {
          bill,
          deduction,
          back,
          alone: {
            ...draft(bill, [], ["0.00", "0.00"]),
            total: "6.00",
            lines: [reversal],
            partialVatBreakdown: split("5.45", "0.55"),
          },
        };
      }

      it("files the advance's line reversed alone once the advance stands at nothing", async () => {
        const { bill, back, alone } = await mealWithAdvance();
        await back("-5.45", "-6.00");
        expect(await refusedFromTill(alone)).toMatchObject(INVALID);
        expect(await filedAsReopening(bill, alone)).toMatchObject({
          total: 600,
          vatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }],
          restatedTotal: 1600,
        });
      });

      it.each(["whole", "in part"])(
        "refuses the advance's line reversed alone while the advance still stands %s",
        async (stands) => {
          const { bill, back, alone } = await mealWithAdvance();
          if (stands === "in part") await back("-1.82", "-2.00");
          expect(await refusedAsReopening(bill, alone)).toMatchObject(INVALID);
        },
      );

      it("files the advance's line reversed and charged again at what the advance still holds", async () => {
        const { bill, deduction, back, alone } = await mealWithAdvance();
        await back("-1.82", "-2.00");
        const less = { unitPrice: "-3.63", lineTotal: "-3.63", lineGross: "-4.00" };
        expect(
          await filedAsReopening(bill, {
            ...alone,
            total: "2.00",
            lines: [...alone.lines, { ...deduction, ...less }],
            partialVatBreakdown: split("1.82", "0.18"),
          }),
        ).toMatchObject({ total: 200 });
      });

      it("credits the invoice whole, the advance's line with it, while the advance stands", async () => {
        const { bill, alone } = await mealWithAdvance();
        const base = rate === "10.00" ? "-14.55" : "-13.22";
        const meal = {
          ...row(1, "Meal", base, "-16.00"),
          vatRate: rate,
          quantity: "-1",
          correctsLineId: bill.ids[0]!,
        };
        expect(
          await filedAsReopening(bill, {
            ...alone,
            partialVatBreakdown: undefined,
            total: "-10.00",
            lines: [meal, { ...alone.lines[0]!, lineNo: 2 }],
            wholeInvoice: true,
          }),
        ).toMatchObject({ total: -1000 });
      });

      it("files the advance's line reversed beside the meal from a till, no reopening, while the advance stands", async () => {
        const { bill, alone } = await mealWithAdvance();
        const [base, tax] = rate === "10.00" ? ["-14.55", "-1.45"] : ["-13.22", "-2.78"];
        const meal = {
          ...row(1, "Meal", base, "-16.00"),
          vatRate: rate,
          quantity: "-1",
          correctsLineId: bill.ids[0]!,
        };
        const filed = await fileFromTill({
          ...alone,
          total: "-10.00",
          lines: [meal, { ...alone.lines[0]!, lineNo: 2 }],
          partialVatBreakdown:
            rate === "10.00"
              ? split("-9.10", "-0.90")
              : [
                  ...split("5.45", "0.55"),
                  { rate: decimal(rate), base: decimal(base), tax: decimal(tax) },
                ],
        });
        expect(await suite.db.select().from(sales).where(eq(sales.id, filed.saleId))).toMatchObject(
          [{ total: -1000 }],
        );
      });

      it("still refuses a dish charged more, a deduction charged alone, and a line reversed in part", async () => {
        const { bill, deduction, back, alone } = await mealWithAdvance();
        await back("-5.45", "-6.00");
        const [reversal] = alone.lines;
        const reopeningId = await reopen(bill.billId, bill.saleId);
        const refuses = (change: Partial<RecordCorrectionInput>) =>
          expect(
            withTransaction(suite.db, (tx) =>
              recordCorrection(tx, backend, { ...alone, ...change, authz: { reopeningId } }),
            ),
          ).rejects.toMatchObject(INVALID);
        await refuses({
          lines: [{ ...reversal!, correctsLineId: bill.ids[0]!, vatRate: rate }],
          partialVatBreakdown: [
            { rate: decimal(rate), base: decimal("5.45"), tax: decimal("0.55") },
          ],
        });
        await refuses({
          total: "-6.00",
          lines: [{ ...deduction, lineNo: 1 }],
          partialVatBreakdown: split("-5.45", "-0.55"),
        });
        await refuses({
          total: "3.00",
          lines: [{ ...reversal!, lineTotal: "2.73", lineGross: "3.00" }],
          partialVatBreakdown: split("2.73", "0.27"),
        });
      });
    },
  );

  describe("goodwill once a reopening has taken a dish off a bill with an advance", () => {
    /** Three Salads at 20.00 and a Roll at 1.05, less 19.00 paid on account: 42.05. */
    async function saladsAndRoll() {
      const advance = await sell(
        [
          {
            ...row(1, "Payment on account", "17.27", "19.00"),
            advanceRole: "payment_on_account",
          },
        ],
        "19.00",
        [["10.00", "17.27", "1.73"]],
      );
      return sell(
        [
          row(1, "Salad", "18.18", "20.00"),
          row(2, "Salad", "18.18", "20.00"),
          row(3, "Salad", "18.18", "20.00"),
          row(4, "Roll", "0.95", "1.05"),
          {
            ...row(5, "Payment on account", "-17.27", "-19.00"),
            unitPrice: "-19.00",
            advanceRole: "deduction",
            deductsSaleId: advance.saleId,
          },
        ],
        "42.05",
        [["10.00", "38.22", "3.83"]],
      );
    }

    const rollOff: Taken[] = [[3, "Roll", "-0.95", "-1.05"]];

    it("shares 10.00 over the three Salads once the Roll is off, the advance taken from the last", async () => {
      const bill = await saladsAndRoll();
      await closeWith(bill, bill.saleId, draft(bill, rollOff, ["-0.95", "-0.10"]));

      expect(await tenBack(bill)).toEqual({
        split: ["9.10", "0.90"],
        taken: [
          [bill.ids[0], "-4.50"],
          [bill.ids[1], "-4.50"],
          [bill.ids[2], "-1.00"],
        ],
      });
    });

    it("refuses from a till a cent more off the last Salad than the advance left of it", async () => {
      const bill = await saladsAndRoll();
      await closeWith(bill, bill.saleId, draft(bill, rollOff, ["-0.95", "-0.10"]));
      const saladOff = (base: string, gross: string, tax: string) =>
        draft(bill, [[2, "Salad", base, gross]], [base, tax]);

      expect(await refusedFromTill(saladOff("-0.93", "-1.01", "-0.08"))).toMatchObject(INVALID);
      await fileFromTill(saladOff("-0.92", "-1.00", "-0.08"));
    });

    it("shares 10.00 after a dish one reopening added is taken off by the next", async () => {
      const bill = await saladsAndRoll();
      const addition = await closeWith(bill, bill.saleId, {
        ...draft(bill, [], ["4.55", "0.45"]),
        lines: [row(1, "Small plate", "4.55", "5.00")],
      });
      const [plate] = await suite.db
        .select({ id: saleLines.id })
        .from(saleLines)
        .where(eq(saleLines.saleId, addition));
      await closeWith(bill, addition, {
        ...draft(bill, [], ["-4.55", "-0.45"]),
        lines: [
          { ...row(1, "Small plate", "-4.55", "-5.00"), quantity: "-1", correctsLineId: plate!.id },
        ],
      });

      expect((await tenBack(bill)).taken).toEqual([
        [bill.ids[0], "-3.98"],
        [bill.ids[1], "-3.97"],
        [bill.ids[2], "-2.05"],
      ]);
    });
  });

  describe("an ordinary correction after a reopening added a dish", () => {
    const addedRow = async (addition: SaleId) =>
      (
        await suite.db
          .select({ id: saleLines.id })
          .from(saleLines)
          .where(eq(saleLines.saleId, addition))
      )[0]!.id;

    /** `bill` reopened to add `name` at `rate` for `base` and `gross`; `takeOff` drafts a correction
     * naming the added row alone. */
    async function withDish(
      bill: Bill,
      name: string,
      rate: string,
      [base, tax, gross]: [string, string, string],
    ) {
      const at = (line: RecordSaleLine, split: [string, string]) => ({
        ...draft(bill, [], split),
        lines: [{ ...line, vatRate: rate }],
        partialVatBreakdown: [
          { rate: decimal(rate), base: decimal(split[0]), tax: decimal(split[1]) },
        ],
      });
      const addition = await closeWith(
        bill,
        bill.saleId,
        at(row(1, name, base, gross), [base, tax]),
      );
      const id = await addedRow(addition);
      const takeOff = (split: [string, string]) => {
        const off = addDecimal(decimal(split[0]), decimal(split[1]));
        return at({ ...row(1, name, split[0], off), quantity: "-1", correctsLineId: id }, split);
      };
      return { addition, id, takeOff };
    }

    const splitShown = async (bill: Bill, gross: string, lineIds: string[]) =>
      (
        await withTransaction(suite.db, (tx) =>
          previewCorrectionAmounts(tx, backend, bill.saleId, seed.nodeId, {
            gross: decimal(gross),
            lineIds,
          }),
        )
      ).vatBreakdown;

    it("takes a €5.00 dish added at 10% back off as -4.55/-0.45, and refuses it as -5.00 of base and no VAT", async () => {
      const bill = await sixRows();
      const plate = await withDish(bill, "Small plate", "10.00", ["4.55", "0.45", "5.00"]);

      expect(await refusedFromTill(plate.takeOff(["-5.00", "0.00"]))).toMatchObject(INVALID);
      expect(await splitShown(bill, "5.00", [plate.id])).toEqual([
        { rate: "10.00", base: "4.55", tax: "0.45" },
      ]);
      await fileFromTill(plate.takeOff(["-4.55", "-0.45"]));
    });

    it("takes €0.44 twice off a €2.42 coffee added at 21%, a rate the receipt had none of, and refuses the second all as VAT", async () => {
      const bill = await sixRows();
      const added = await withDish(bill, "Coffee", "21.00", ["2.00", "0.42", "2.42"]);
      await fileFromTill(added.takeOff(["-0.36", "-0.08"]));

      expect(await refusedFromTill(added.takeOff(["0.00", "-0.44"]))).toMatchObject(INVALID);
      expect(await splitShown(bill, "0.44", [added.id])).toEqual([
        { rate: "21.00", base: "0.37", tax: "0.07" },
      ]);
      await fileFromTill(added.takeOff(["-0.37", "-0.07"]));
    });

    it("shares 10.00 as shown after a second reopening lowered the added dish by 2.00", async () => {
      const bill = await sixRows();
      const plate = await withDish(bill, "Small plate", "10.00", ["4.55", "0.45", "5.00"]);
      await closeWith(bill, plate.addition, plate.takeOff(["-1.82", "-0.18"]));

      expect(await tenBack(bill)).toEqual({
        split: ["9.09", "0.91"],
        taken: ["-0.67", "-0.67", "-0.66", "-1.78", "-1.78", "-1.78", "-2.66"].map(
          (gross, index) => [[...bill.ids, plate.id][index], gross],
        ),
      });
    });

    it("caps a line naming no row at what the rate charged, the added dish counted once, on a receipt stored with two groups there", async () => {
      const bill = await sell(
        [row(1, "Rice", "10.00", "11.00"), { ...row(2, "Wine", "4.55", "5.50"), vatRate: "21.00" }],
        "16.50",
        [
          ["10.00", "6.00", "0.60"],
          ["10.00", "4.00", "0.40"],
          ["21.00", "4.55", "0.95"],
        ],
      );
      await withDish(bill, "Small plate", "10.00", ["4.55", "0.45", "5.00"]);
      const unnamed = (base: string, tax: string, gross: string) => ({
        ...draft(bill, [], [base, tax]),
        lines: [{ ...row(1, "Adjustment", base, gross), quantity: "-1" }],
      });

      expect(await refusedFromTill(unnamed("-14.55", "-1.46", "-16.01"))).toMatchObject(INVALID);
      await fileFromTill(unnamed("-14.55", "-1.45", "-16.00"));
    });

    it("gives €3.00 and then the rest back where an advance covers 10% whole and a dish was added there, and refuses a cent moved from base to VAT", async () => {
      const advance = await sell(
        [
          {
            ...row(1, "Payment on account", "10.00", "11.00"),
            advanceRole: "payment_on_account",
          },
        ],
        "11.00",
        [["10.00", "10.00", "1.00"]],
      );
      const bill = await sell(
        [
          row(1, "Rice", "10.00", "11.00"),
          { ...row(2, "Wine", "4.55", "5.50"), vatRate: "21.00" },
          {
            ...row(3, "Payment on account", "-10.00", "-11.00"),
            unitPrice: "-11.00",
            advanceRole: "deduction",
            deductsSaleId: advance.saleId,
          },
        ],
        "5.50",
        [
          ["10.00", "0.00", "0.00"],
          ["21.00", "4.55", "0.95"],
        ],
      );
      await withDish(bill, "Small plate", "10.00", ["4.55", "0.45", "5.00"]);
      const offRice = (split: [string, string], gross: string) =>
        draft(bill, [[0, "Rice", split[0], gross]], split);

      expect(await splitShown(bill, "3.00", [bill.ids[0]!])).toEqual([
        { rate: "10.00", base: "2.73", tax: "0.27" },
      ]);
      expect(await refusedFromTill(offRice(["-2.72", "-0.28"], "-3.00"))).toMatchObject(INVALID);
      await fileFromTill(offRice(["-2.73", "-0.27"], "-3.00"));
      expect(await splitShown(bill, "2.00", [bill.ids[0]!])).toEqual([
        { rate: "10.00", base: "1.82", tax: "0.18" },
      ]);
      await fileFromTill(offRice(["-1.82", "-0.18"], "-2.00"));
    });

    it("still closes a reopened bill whose splits at an added dish's rate are not the share-out's", async () => {
      const bill = await sixRows();
      const added = await withDish(bill, "Coffee", "21.00", ["2.00", "0.42", "2.42"]);
      const allVat = added.takeOff(["0.00", "-0.44"]);
      expect(await refusedFromTill(allVat)).toMatchObject(INVALID);

      await closeWith(bill, added.addition, allVat);
      // 21% has now given back €0.44 of VAT of the €0.42 the coffee carried.
      await closeWith(bill, added.addition, added.takeOff(["-0.36", "-0.08"]));
    });
  });

  describe("a set-menu dish leaving a reopened bill at an unchanged price", () => {
    /** A Daily menu row of 14.00 at 10% and its dishes at 0.00: two Soups in one row, a Hake. */
    async function daily() {
      const row = (lineNo: number, name: string, quantity: string, gross: string) => ({
        lineNo,
        name,
        descriptions: { "es-ES": name },
        quantity,
        unitPrice: gross,
        vatRate: "10.00",
        lineTotal: gross === "0.00" ? "0.00" : "12.73",
        lineGross: gross,
      });
      return sell(
        [
          row(1, "Daily menu", "1", "14.00"),
          row(2, "Soup", "2", "0.00"),
          row(3, "Hake", "1", "0.00"),
        ],
        "14.00",
        [["10.00", "12.73", "1.27"]],
      );
    }

    /** A correction of `bill` naming the row at `index` at 0.00 for `quantity` of it. */
    function atZero(
      bill: { saleId: SaleId; ids: string[] },
      index: number,
      quantity: string,
      extra: Partial<RecordSaleLine> = {},
    ): Omit<RecordCorrectionInput, "authz"> {
      return {
        ...draft(bill, [], ["0.00", "0.00"]),
        lines: [
          {
            lineNo: 1,
            name: "Soup",
            descriptions: { "es-ES": "Soup" },
            quantity: `-${quantity}`,
            unitPrice: "0.00",
            vatRate: "10.00",
            lineTotal: "0.00",
            lineGross: "0.00",
            correctsLineId: bill.ids[index]!,
            ...extra,
          },
        ],
      };
    }

    async function closeAsPlaced(billId: string, reopeningId: string) {
      await close(reopeningId);
      await suite.db
        .update(workingOrders)
        .set({ status: "placed" })
        .where(eq(workingOrders.id, billId));
    }

    async function fileAndClose(
      bill: { billId: string },
      versionId: SaleId,
      input: Omit<RecordCorrectionInput, "authz">,
    ) {
      const reopeningId = await reopen(bill.billId, versionId);
      const filed = await withTransaction(suite.db, (tx) =>
        recordCorrection(tx, backend, { ...input, authz: { reopeningId } }),
      );
      await closeAsPlaced(bill.billId, reopeningId);
      return filed.saleId;
    }

    it("files a 0.00 line naming a row charged 0.00 as a substitution with the receipt's own figures", async () => {
      const bill = await daily();
      const soupLeft = atZero(bill, 1, "1");
      expect(await refusedFromTill(soupLeft)).toMatchObject(INVALID);

      expect(await filedAsReopening(bill, soupLeft)).toMatchObject({
        correctsSaleId: bill.saleId,
        restatesSaleId: bill.saleId,
        total: 0,
        vatBreakdown: [{ rate: "10.00", base: "0.00", tax: "0.00" }],
        restatedTotal: 1400,
        restatedVatBreakdown: [{ rate: "10.00", base: "12.73", tax: "1.27" }],
      });
    });

    it("takes the rest of a 0.00 row in a later reopening, and no more than the row holds", async () => {
      const bill = await daily();
      const first = await fileAndClose(bill, bill.saleId, atZero(bill, 1, "1"));
      const reopeningId = await reopen(bill.billId, brandSaleId(first));
      const past = await withTransaction(suite.db, (tx) =>
        recordCorrection(tx, backend, { ...atZero(bill, 1, "2"), authz: { reopeningId } }),
      ).then(
        () => undefined,
        (caught: unknown) => caught,
      );
      expect(past).toMatchObject(INVALID);
      await closeAsPlaced(bill.billId, reopeningId);

      await fileAndClose(bill, brandSaleId(first), atZero(bill, 1, "1"));
    });

    it.each([
      ["names the 14.00 Daily row, which was charged", 0, {}],
      ["takes more than the Hake row's quantity", 2, { quantity: "-2" }],
      ["is a deduction", 1, { advanceRole: "deduction" as const }],
    ])("refuses a 0.00 line that %s", async (_name, index, extra) => {
      const bill = await daily();
      expect(await refusedAsReopening(bill, atZero(bill, index, "1", extra))).toMatchObject(
        INVALID,
      );
    });
  });
});
