import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  billReopenings,
  returnedSaleBills,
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
import {
  centsToDecimal,
  decimal,
  decimalToCents,
  deviceOrigin,
  saleId as brandSaleId,
  workingOrderId,
  type SaleId,
} from "@waitron/shared";
import { clockAt, seedBareSale, seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";
import { recordCorrection } from "./record-correction.js";
import { recordSale, type RecordSaleLine } from "./record-sale.js";
import { saleLineRows } from "./sale-line-rows.js";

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

beforeEach(async () => {
  backend = new FakeFiscalBackend(suite.db);
  seed = await seedTaxpayer(suite.db);
  correctiveSeriesId = await seedCorrectiveSeries(suite.db, seed.nodeId);
  await withTransaction(suite.db, (tx) => backend.registerNode(tx, seed.nodeId));
  const pinHash = hashPin("1357");
  const [staff] = await seedPersons(suite.db, { displayName: "Staff", role: "staff", pinHash });
  staffId = staff!.id;
});

type Figures = readonly [base: string, gross: string];

const cents = (amount: string) => decimalToCents(decimal(amount));
const minus = ([base, gross]: Figures): Figures => [
  centsToDecimal(-cents(base)),
  centsToDecimal(-cents(gross)),
];
const INVALID = { code: "sale.correction_breakdown_invalid" };

function row(name: string, [base, gross]: Figures): RecordSaleLine {
  return {
    lineNo: 0,
    name,
    descriptions: { "es-ES": name },
    quantity: "1",
    unitPrice: base,
    vatRate: "10.00",
    lineTotal: base,
    lineGross: gross,
  };
}
const takesOff = (advance: SaleId, figures: Figures): RecordSaleLine => ({
  ...row("Payment on account", minus(figures)),
  advanceRole: "deduction",
  deductsSaleId: advance,
});
/** `line` taken back, naming its row `id`. */
const reversed = (line: RecordSaleLine, id: string): RecordSaleLine => ({
  ...line,
  quantity: "-1",
  lineTotal: centsToDecimal(-cents(line.lineTotal)),
  lineGross: centsToDecimal(-cents(line.lineGross!)),
  correctsLineId: id,
});

const numbered = (lines: readonly RecordSaleLine[]) =>
  lines.map((line, at) => ({ ...line, lineNo: at + 1 }));
/** What `lines`, all at 10%, come to. */
function figuresOf(lines: readonly RecordSaleLine[]) {
  const sum = (of: (line: RecordSaleLine) => string) =>
    lines.reduce((total, line) => total + cents(of(line)), 0);
  const [base, gross] = [sum((line) => line.lineTotal), sum((line) => line.lineGross!)];
  const [group, total] = [centsToDecimal(base), centsToDecimal(gross)];
  return {
    total,
    vatBreakdown: [{ rate: decimal("10.00"), base: group, tax: centsToDecimal(gross - base) }],
  };
}
const rowIds = async (saleId: SaleId) =>
  (
    await suite.db
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId))
      .orderBy(saleLines.lineNo)
  ).map(({ id }) => id);

/** A placed bill and its receipt. */
async function sold(...rows: RecordSaleLine[]) {
  const { id: billId } = await seedWorkingOrder(suite.db, {
    deviceId: null,
    nodeId: seed.nodeId,
    status: "placed",
    openedAt: AT,
  });
  const lines = numbered(rows);
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Food and drink",
      origin: deviceOrigin(seed.deviceId),
      nodeId: seed.nodeId,
      seriesId: seed.seriesId,
      workingOrderId: workingOrderId(billId),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      ...figuresOf(lines),
      lines,
      settlement: { kind: "deferred" },
      clock,
    }),
  );
  return { billId, saleId, ids: await rowIds(saleId) };
}
const paidOnAccount = async (figures: Figures) =>
  (await sold({ ...row("Payment on account", figures), advanceRole: "payment_on_account" })).saleId;

let number: number;
beforeEach(() => {
  number = 900;
});
/** A correction already filed against `saleId`, as one that came back from another box is stored. */
async function corrected(saleId: SaleId, ...rows: RecordSaleLine[]) {
  const lines = numbered(rows);
  const stored = await seedBareSale(suite.db, seed, {
    ...figuresOf(lines),
    invoiceNumber: number++,
    correctsSaleId: saleId,
  });
  await suite.db.insert(saleLines).values(saleLineRows(stored, lines, { corrective: true }));
  return rowIds(stored);
}

/** What closing the reopened bill files for `rows`, in cents. */
async function closing(
  { billId, saleId }: { billId: string; saleId: SaleId },
  rows: RecordSaleLine[],
) {
  const [reopening] = await suite.db
    .insert(billReopenings)
    .values({
      workingOrderId: billId,
      reopenedAt: AT,
      reopenedBy: staffId,
      statusBefore: "placed",
      reopenedVersionId: saleId,
    })
    .returning({ id: billReopenings.id });
  await suite.db.update(workingOrders).set({ status: "open" }).where(eq(workingOrders.id, billId));
  const lines = numbered(rows);
  const { total, vatBreakdown } = figuresOf(lines);
  const filed = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      origin: deviceOrigin(seed.deviceId),
      operationDescription: "Food and drink",
      nodeId: seed.nodeId,
      seriesId: correctiveSeriesId,
      correctsSaleId: saleId,
      total,
      lines,
      partialVatBreakdown: vatBreakdown,
      authz: { reopeningId: reopening!.id },
      clock,
    }),
  );
  const [sale] = await suite.db
    .select({ total: sales.total })
    .from(sales)
    .where(eq(sales.id, brandSaleId(filed.saleId)));
  return sale!.total;
}

describe("a booking payment two bills each took off", () => {
  const MIA: Figures = ["9.09", "10.00"];
  const MEAL = row("Meal", ["13.64", "15.00"]);

  /** A 15.00 meal less Mia's 10.00, and that deduction reversed. */
  async function takingMias() {
    const mia = await paidOnAccount(MIA);
    const takes = () => sold(MEAL, takesOff(mia, MIA));
    const bill = await takes();
    return { mia, takes, bill, dropped: (from: typeof bill) => backOf(mia, from.ids[1]!) };
  }
  const backOf = (mia: SaleId, id: string) => reversed(takesOff(mia, MIA), id);

  it("is no longer taken off by a reopened bill while the other's receipt takes it off", async () => {
    const { takes, bill, dropped } = await takingMias();
    await takes();
    expect(await closing(bill, [dropped(bill)])).toBe(1000);
  });

  it("is refused with no other receipt taking it off", async () => {
    const { bill, dropped } = await takingMias();
    await expect(closing(bill, [dropped(bill)])).rejects.toMatchObject(INVALID);
  });

  it("is refused once the other bill stopped taking it off", async () => {
    const { takes, bill, dropped } = await takingMias();
    const other = await takes();
    expect(await closing(other, [dropped(other)])).toBe(1000);
    await expect(closing(bill, [dropped(bill)])).rejects.toMatchObject(INVALID);
  });

  it("is refused once the other bill took it off again, then stopped, on corrections that came back", async () => {
    const { mia, takes, bill, dropped } = await takingMias();
    const other = await takes();
    await corrected(other.saleId, dropped(other));
    const [again] = (await corrected(other.saleId, takesOff(mia, MIA))) as [string];
    const [{ saleId }] = (await suite.db
      .select({ saleId: saleLines.saleId })
      .from(saleLines)
      .where(eq(saleLines.id, again))) as [{ saleId: string }];
    await suite.db.insert(returnedSaleBills).values({ saleId, workingOrderId: other.billId });
    await corrected(other.saleId, backOf(mia, again));
    await expect(closing(bill, [dropped(bill)])).rejects.toMatchObject(INVALID);
  });

  /** A receipt for the meal less Mia's 10.00 that names no bill, as one that came back is stored. */
  async function namingNoBill(mia: SaleId) {
    const lines = numbered([MEAL, takesOff(mia, MIA)]);
    const stored = await seedBareSale(suite.db, seed, {
      ...figuresOf(lines),
      invoiceNumber: number++,
    });
    await suite.db.insert(saleLines).values(saleLineRows(stored, lines));
    return stored;
  }

  it("is no longer taken off while the receipt of a bill not held here takes it off", async () => {
    const { mia, bill, dropped } = await takingMias();
    await namingNoBill(mia);
    expect(await closing(bill, [dropped(bill)])).toBe(1000);
  });

  it("is refused where the other receipt is another box's of the same bill", async () => {
    const { mia, bill, dropped } = await takingMias();
    const theirs = await namingNoBill(mia);
    await suite.db
      .insert(returnedSaleBills)
      .values({ saleId: theirs, workingOrderId: bill.billId });
    await expect(closing(bill, [dropped(bill)])).rejects.toMatchObject(INVALID);
  });
});
