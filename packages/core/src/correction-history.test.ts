import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { beforeEach, expect, it, vi } from "vitest";
import {
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  deviceOrigin,
  subtractDecimal,
  sumDecimals,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
} from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type { FiledFigures, FiscalBackend, TrustedClock, VatBreakdownLine } from "@waitron/fiscal";
import {
  CORE_MIGRATIONS,
  captureError,
  invoiceSeries,
  newId,
  saleLines,
  sales,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { eq, sql } from "drizzle-orm";
import {
  admittedAsFullInvoice,
  correctionLinesFor,
  correctionTargetNamesACustomer,
  previewCorrectionAmounts,
  readCorrectableLines,
  readCorrectionAmountHistory,
} from "./correction-history.js";
import { readReceiptStanding } from "./receipt-standing.js";
import { recordCorrection, type RecordCorrectionInput } from "./record-correction.js";
import { recordReplacement } from "./record-replacement.js";
import { recordSale } from "./record-sale.js";
import type { RecordSaleLine } from "./record-sale.js";
import { seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";
import { seedReceiptCorrectionByDifferences } from "../test/seeded-corrections.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

const clock: TrustedClock = {
  now: () => ({
    instant: new Date("2026-03-01T13:05:00+01:00"),
    offsetMinutes: 60,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("not used");
  },
  currentAnchor: () => null,
};

const OPTION = {
  listName: { "es-ES": "Side" },
  listCustomerName: null,
  listKitchenName: null,
  labelName: { "es-ES": "Salad" },
  labelCustomerName: null,
  labelKitchenName: "SAL",
};

// 10%: rice 10.00/11.00 and its sauce, an extra on the steak, 1.00/1.10; 21%: steak 10.00/12.10.
function invoiceLines(): RecordSaleLine[] {
  return [
    {
      lineNo: 1,
      name: "Rice",
      descriptions: { "es-ES": "Rice bowl" },
      unitName: { "es-ES": "kg" },
      hardwareUnit: "kg",
      unitPrecision: 3,
      quantity: "2.500",
      priceQuantity: "0.500",
      unitPrice: "2.00",
      vatRate: "10.00",
      lineTotal: "10.00",
      lineGross: "11.00",
      optionSnapshots: [OPTION],
      variantName: "Large",
      variantDescriptions: { "es-ES": "Large bowl" },
      variantKitchenName: "LG",
      category: "Mains",
      kitchenName: "RICE",
      productId: "product-rice-large",
      parentProductId: "product-rice",
      menuId: "menu-1",
      menuVersionId: "menu-1-v2",
      listGross: "11.00",
      listUnitPriceGross: "2.20",
      classification: { reporting: [{ id: "food", name: "Food" }] },
    },
    {
      lineNo: 2,
      name: "Steak",
      descriptions: { "es-ES": "Steak" },
      quantity: "1",
      unitPrice: "10.00",
      vatRate: "21.00",
      lineTotal: "10.00",
      lineGross: "12.10",
    },
    {
      lineNo: 3,
      name: "Sauce",
      descriptions: { "es-ES": "Sauce" },
      quantity: "1",
      unitPrice: "1.00",
      vatRate: "10.00",
      lineTotal: "1.00",
      lineGross: "1.10",
      parentLineNo: 2,
    },
  ];
}

let backend: FakeFiscalBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId;
let rectSeriesId: SeriesId;
let sessionId: string;

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId } = await seedTaxpayer(suite.db));
  rectSeriesId = await seedCorrectiveSeries(suite.db, nodeId);
  const till = (await seedDevice(suite.db, {})).deviceId;
  const [person] = await seedPersons(suite.db, {
    displayName: "Supervisor",
    pinHash: hashPin("1234"),
    role: "supervisor",
  });
  sessionId = (
    await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId: till, personId: person!.id, pin: "1234" }),
    )
  ).id;
  backend = new FakeFiscalBackend(suite.db);
  await withTransaction(suite.db, (tx) => backend.registerNode(tx, nodeId));
});

async function sell(
  lines = invoiceLines(),
  total = "24.20",
  extra: Partial<Parameters<typeof recordSale>[2]> = {},
) {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId,
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total,
      lines,
      settlement: {
        kind: "immediate",
        tenders: [
          { method: "cash", amount: total, tipAmount: "0", settledAt: clock.now().instant },
        ],
      },
      clock,
      ...extra,
    }),
  );
  const rows = await suite.db
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
  return { saleId, rows, ids: rows.map((row) => row.id) };
}

function correctionInput(
  saleId: SaleId,
  total: string,
  lines: RecordSaleLine[],
  how: { wholeInvoice?: true } = {},
): RecordCorrectionInput {
  return {
    operationDescription: "Sale on premises",
    origin: deviceOrigin(deviceId),
    nodeId,
    seriesId: rectSeriesId,
    correctsSaleId: saleId,
    total,
    lines,
    ...how,
    authz: { sessionId },
    clock,
  };
}

function correct(...args: Parameters<typeof correctionInput>) {
  return withTransaction(suite.db, (tx) => recordCorrection(tx, backend, correctionInput(...args)));
}

type StoredSplit = (typeof sales.$inferSelect)["vatBreakdown"];

/** Stores what `correct` would, but with `stored.split` and any `stored.total` as the correction's. */
async function correctStoring(
  stored: { split: StoredSplit; total?: string },
  ...args: Parameters<typeof correctionInput>
) {
  const rollBack = new Error("roll back");
  let written: { sale: typeof sales.$inferSelect; lines: (typeof saleLines.$inferSelect)[] };
  const error = await captureError(() =>
    withTransaction(suite.db, async (tx) => {
      const { saleId } = await recordCorrection(tx, backend, correctionInput(...args));
      const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
      written = {
        sale: sale!,
        lines: await tx.select().from(saleLines).where(eq(saleLines.saleId, saleId)),
      };
      throw rollBack;
    }),
  );
  expect(error).toBe(rollBack);
  const total = stored.total === undefined ? {} : { total: decimalToCents(decimal(stored.total)) };
  await suite.db.insert(sales).values({ ...written!.sale, vatBreakdown: stored.split, ...total });
  await suite.db.insert(saleLines).values(written!.lines);
  return { saleId: brandSaleId(written!.sale.id) };
}

function read(saleId: SaleId) {
  return withTransaction(suite.db, (tx) => readCorrectionAmountHistory(tx, saleId));
}

const BREAKDOWN = [
  { rate: "10.00", base: "11.00", tax: "1.10" },
  { rate: "21.00", base: "10.00", tax: "2.10" },
];

// An earlier correction filed through the derived path: €1.05 off the steak, its split derived
// from its lines (21%: -0.87/-0.18). Each case changes one fact of it, or of the invoice.
interface Change {
  invoiceGross?: null;
  correctionLines?: [lineTotal: string, lineGross: string | null][];
  namesLine?: false;
  readCorrection?: true;
  readUnknown?: true;
  storedSplit?: StoredSplit;
  /** A further correction line on the rice (10%), and the correction's total with it. */
  rice?: { lineTotal: string; lineGross: string; total: string };
}

/** A correction line taking `lineGross` off the steak. */
function steakTaken(
  lineNo: number,
  correctsLineId: string | null,
  lineTotal: string,
  lineGross: string | null,
): RecordSaleLine {
  const steak = invoiceLines()[1]!;
  return { ...steak, lineNo, quantity: "-1", lineTotal, lineGross, correctsLineId };
}

/** Stored directly, so `recordCorrection` is never asked to accept a line its split leaves out. */
async function addRiceLine(
  correctionId: SaleId,
  riceLineId: string,
  lineNo: number,
  rice: { lineTotal: string; lineGross: string },
) {
  const [first] = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, correctionId));
  await suite.db.insert(saleLines).values({
    ...first!,
    id: newId(),
    lineNo,
    vatRate: decimalToBasisPoints(decimal(invoiceLines()[0]!.vatRate)),
    lineTotal: decimalToCents(decimal(rice.lineTotal)),
    lineGross: decimalToCents(decimal(rice.lineGross)),
    correctsLineId: riceLineId,
  });
}

async function history(change: Change) {
  const lines = invoiceLines();
  if (change.invoiceGross === null) lines[0]!.lineGross = null;
  const { saleId, ids } = await sell(lines);
  const write = (...args: Parameters<typeof correct>) =>
    change.storedSplit
      ? correctStoring({ split: change.storedSplit, total: change.rice?.total }, ...args)
      : correct(...args);
  const steak = (change.correctionLines ?? [["-0.87", "-1.05"]]).map(
    ([lineTotal, lineGross], index) =>
      steakTaken(index + 1, change.namesLine === false ? null : ids[1]!, lineTotal, lineGross),
  );
  const correction = await write(saleId, "-1.05", steak);
  if (change.rice) await addRiceLine(correction.saleId, ids[0]!, steak.length + 1, change.rice);
  const target = change.readUnknown
    ? brandSaleId(newId())
    : change.readCorrection
      ? correction.saleId
      : saleId;
  return { target, ids, result: () => read(target) };
}

it("reads every invoice line, extras included, its stored split and what earlier corrections took", async () => {
  const { ids, result } = await history({
    correctionLines: [
      ["-0.50", "-0.61"],
      ["-0.37", "-0.44"],
    ],
  });

  expect(await result()).toEqual({
    lines: [
      { id: ids[0], lineNo: 1, rate: "10.00", gross: "11.00", base: "10.00", menu: "11.00" },
      { id: ids[1], lineNo: 2, rate: "21.00", gross: "12.10", base: "10.00", menu: "12.10" },
      { id: ids[2], lineNo: 3, rate: "10.00", gross: "1.10", base: "1.00", menu: "1.10" },
    ],
    vatBreakdown: BREAKDOWN,
    consumed: [
      { saleLineId: ids[1], rate: "21.00", gross: "0.61", base: "0.50", tax: "0.11" },
      { saleLineId: ids[1], rate: "21.00", gross: "0.44", base: "0.37", tax: "0.07" },
    ],
  });
});

it("gives each line its filed menu price where one is stored, and its gross otherwise", async () => {
  const lines = invoiceLines();
  lines[0]!.listGross = "13.00";
  const { saleId } = await sell(lines);

  expect((await read(saleId)).lines.map((line) => [line.lineNo, line.gross, line.menu])).toEqual([
    [1, "11.00", "13.00"],
    [2, "12.10", "12.10"],
    [3, "1.10", "1.10"],
  ]);
});

const UNUSABLE = "sale.correction_history_unusable";
const STEAK_SPLIT = { rate: "21.00", base: "-0.87", tax: "-0.18" };

// A whole credit of a full invoice made from a receipt copies a line given back on the receipt at
// 0.00, at a rate the credit files no group for.
it("reads an earlier correction's line of 0.00 at a rate its stored split leaves out", async () => {
  const { ids, result } = await history({
    storedSplit: [STEAK_SPLIT],
    rice: { lineTotal: "0.00", lineGross: "0.00", total: "-1.05" },
  });

  expect((await result()).consumed).toEqual([
    { saleLineId: ids[1], rate: "21.00", gross: "1.05", base: "0.87", tax: "0.18" },
    { saleLineId: ids[0], rate: "10.00", gross: "0.00", base: "0.00", tax: "0.00" },
  ]);
});

it.each<[name: string, change: Change, code: string]>([
  ["an unknown sale", { readUnknown: true }, "sale.not_found"],
  ["a corrective invoice's own id", { readCorrection: true }, UNUSABLE],
  ["an invoice line with no gross", { invoiceGross: null }, UNUSABLE],
  [
    "an earlier correction line with no gross, its correction's split agreeing with the rest",
    {
      correctionLines: [
        ["-0.50", null],
        ["-0.37", "-1.05"],
      ],
    },
    UNUSABLE,
  ],
  ["an earlier correction line naming no invoice line", { namesLine: false }, UNUSABLE],
  [
    "an earlier correction whose lines' gross is not its stored split's",
    { correctionLines: [["-0.87", "-1.06"]] },
    UNUSABLE,
  ],
  [
    "an earlier correction's stored split at a rate with no lines",
    {
      storedSplit: [
        { rate: "21.00", base: "-0.87", tax: "-0.18" },
        { rate: "10.00", base: "0.00", tax: "0.00" },
      ],
    },
    UNUSABLE,
  ],
  [
    "an earlier correction's stored split leaving out its lines' rate",
    { storedSplit: [] },
    UNUSABLE,
  ],
  [
    "an earlier correction's stored base that is not its lines', at their gross",
    { storedSplit: [{ rate: "21.00", base: "-0.86", tax: "-0.19" }] },
    UNUSABLE,
  ],
  [
    "an earlier correction's line of -0.01, base 0.00, at a rate its stored split leaves out",
    {
      storedSplit: [STEAK_SPLIT],
      rice: { lineTotal: "0.00", lineGross: "-0.01", total: "-1.06" },
    },
    UNUSABLE,
  ],
  [
    "an earlier correction's line of 0.00, base -0.01, at a rate its stored split leaves out",
    {
      storedSplit: [STEAK_SPLIT],
      rice: { lineTotal: "-0.01", lineGross: "0.00", total: "-1.05" },
    },
    UNUSABLE,
  ],
  [
    "an earlier correction's line of -1.10, base -1.00, at a rate its stored split leaves out",
    {
      storedSplit: [STEAK_SPLIT],
      rice: { lineTotal: "-1.00", lineGross: "-1.10", total: "-2.15" },
    },
    UNUSABLE,
  ],
])("refuses %s", async (_name, change, code) => {
  const { result } = await history(change);

  expect(await captureError(result)).toMatchObject({ code });
});

it("refuses an earlier correction's lines of 1.10 and -1.10 at a rate its stored split leaves out", async () => {
  const { saleId, ids } = await sell(invoiceLines());
  const { saleId: correctionId } = await correctStoring({ split: [STEAK_SPLIT] }, saleId, "-1.05", [
    steakTaken(1, ids[1]!, "-0.87", "-1.05"),
  ]);
  const [first] = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, correctionId));
  await suite.db.insert(saleLines).values([
    {
      ...first!,
      id: newId(),
      lineNo: 2,
      vatRate: 1000,
      lineTotal: 100,
      lineGross: 110,
      correctsLineId: ids[0]!,
    },
    {
      ...first!,
      id: newId(),
      lineNo: 3,
      vatRate: 1000,
      lineTotal: -100,
      lineGross: -110,
      correctsLineId: ids[0]!,
    },
  ]);

  expect(await captureError(() => read(saleId))).toMatchObject({ code: UNUSABLE });
});

const allocation = (saleLineId: string, rate: string, gross: string, base: string) => ({
  saleLineId,
  rate: decimal(rate),
  gross: decimal(gross),
  base: decimal(base),
  tax: decimal("0"),
});

it("builds lines in allocation order from the invoice line's frozen facts, negated", async () => {
  const { rows, ids } = await sell();
  const sauce = allocation(ids[2]!, "10.00", "1.10", "1.00");
  const lines = correctionLinesFor(rows, [
    allocation(ids[1]!, "21.00", "1.21", "1.00"),
    sauce,
    allocation(ids[0]!, "10.00", "0.55", "0.50"),
  ]);

  expect(lines.slice(0, 2).map((line) => [line.lineNo, line.name, line.parentLineNo])).toEqual([
    [1, "Steak", null],
    [2, "Sauce", 1],
  ]);
  expect(lines[2]).toEqual({
    lineNo: 3,
    name: "Rice",
    descriptions: { "es-ES": "Rice bowl" },
    unitName: { "es-ES": "kg" },
    hardwareUnit: "kg",
    unitPrecision: 3,
    quantity: "-2.500",
    priceQuantity: "0.500",
    unitPrice: "2.00",
    vatRate: "10.00",
    lineTotal: "-0.50",
    lineGross: "-0.55",
    optionSnapshots: [OPTION],
    variantName: "Large",
    variantDescriptions: { "es-ES": "Large bowl" },
    variantKitchenName: "LG",
    category: "Mains",
    kitchenName: "RICE",
    productId: "product-rice-large",
    parentProductId: "product-rice",
    menuId: "menu-1",
    menuVersionId: "menu-1-v2",
    listGross: null,
    listUnitPriceGross: "2.20",
    classification: { reporting: [{ id: "food", name: "Food" }] },
    parentLineNo: null,
    correctsLineId: ids[0],
    advanceRole: null,
    deductsSaleId: null,
    setMenuRole: null,
    setMenuPart: null,
  });
  expect(correctionLinesFor(rows, [sauce])[0]!.parentLineNo).toBeNull();
});

it("keeps an invoice line's advance role, and a deduction line's sale", async () => {
  const { rows, ids } = await sell();
  const lines = correctionLinesFor(
    [
      { ...rows[0]!, advanceRole: "payment_on_account", deductsSaleId: null },
      { ...rows[1]!, advanceRole: "deduction", deductsSaleId: "advance-sale" },
    ],
    [allocation(ids[0]!, "10.00", "0.55", "0.50"), allocation(ids[1]!, "21.00", "1.21", "1.00")],
  );

  expect(lines.map(({ advanceRole, deductsSaleId }) => ({ advanceRole, deductsSaleId }))).toEqual([
    { advanceRole: "payment_on_account", deductsSaleId: null },
    { advanceRole: "deduction", deductsSaleId: "advance-sale" },
  ]);
});

it("keeps an invoice line's set-menu role", async () => {
  const { rows, ids } = await sell();
  const lines = correctionLinesFor(
    [
      { ...rows[0]!, setMenuRole: "set_menu" },
      { ...rows[1]!, setMenuRole: "dish" },
    ],
    [allocation(ids[0]!, "10.00", "0.55", "0.50"), allocation(ids[1]!, "21.00", "1.21", "1.00")],
  );

  expect(lines.map(({ setMenuRole }) => setMenuRole)).toEqual(["set_menu", "dish"]);
});

// VAT rates piece B, S10: an amount taken off a divided set menu's dish comes off its part first,
// then off its sold amount (a supplement).
it("takes an amount off a dish's set-menu part before its supplement", async () => {
  const { rows, ids } = await sell();
  const hake = { ...rows[0]!, setMenuRole: "dish" as const, lineGross: 1014, setMenuPart: 814 };
  const off = (gross: string) =>
    correctionLinesFor([hake], [allocation(ids[0]!, "10.00", gross, "0.00")])[0]!.setMenuPart;
  expect(off("2.00")).toBe("-2.00");
  expect(off("8.14")).toBe("-8.14");
  expect(off("9.00")).toBe("-8.14");
});

it("takes an amount off what earlier corrections left of a dish's part", async () => {
  const { rows, ids } = await sell();
  const hake = { ...rows[0]!, setMenuRole: "dish" as const, lineGross: 1014, setMenuPart: 814 };
  const off = (gross: string, taken: number) =>
    correctionLinesFor(
      [hake],
      [allocation(ids[0]!, "10.00", gross, "0.00")],
      new Map([[ids[0]!, taken]]),
    )[0]!.setMenuPart;
  expect(off("5.00", 500)).toBe("-3.14");
  expect(off("1.00", 814)).toBeNull();
  expect(off("1.00", 0)).toBe("-1.00");
});

it("leaves the part out on a row whose part is not a share of the price", async () => {
  const { rows, ids } = await sell();
  const lines = correctionLinesFor(
    [
      { ...rows[0]!, setMenuRole: "set_menu", lineGross: 50, setMenuPart: -1400 },
      { ...rows[1]!, setMenuPart: 0 },
    ],
    [allocation(ids[0]!, "10.00", "0.50", "0.45"), allocation(ids[1]!, "21.00", "1.21", "1.00")],
  );
  expect(lines.map(({ setMenuPart }) => setMenuPart)).toEqual([null, null]);
});

function preview(saleId: SaleId, of = backend as FiscalBackend) {
  return withTransaction(suite.db, (tx) =>
    previewCorrectionAmounts(tx, of, saleId, nodeId, { gross: decimal("6.05") }),
  );
}

async function sellSteak() {
  return sell([{ ...invoiceLines()[1]!, lineNo: 1 }], "12.10");
}

it("previews an admitted correction with the admission's original and the lines to file", async () => {
  const { saleId, ids } = await sellSteak();

  const found = await preview(saleId);
  expect(found).toMatchObject({
    gross: "6.05",
    vatBreakdown: [{ rate: "21.00", base: "5.00", tax: "1.05" }],
    original: { number: "T1-1", issuedAt: "2027-03-14" },
    lines: [{ name: "Steak", lineTotal: "-5.00", lineGross: "-6.05", correctsLineId: ids[0] }],
  });
  expect(found).not.toHaveProperty("filing");
});

it("previews a correction of a replaced invoice from its replacement's lines", async () => {
  const { saleId } = await sellSteak();
  const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: saleId,
      authz: { sessionId },
      clock,
    }),
  );
  const [copy] = await suite.db
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(eq(saleLines.saleId, replacementId));

  expect(await preview(saleId)).toMatchObject({
    gross: "6.05",
    vatBreakdown: [{ rate: "21.00", base: "5.00", tax: "1.05" }],
    lines: [{ lineTotal: "-5.00", lineGross: "-6.05", correctsLineId: copy!.id }],
  });
});

it("refuses an invoice with a named customer, as the writer does", async () => {
  const [full] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "F", purpose: "full" })
    .returning({ id: invoiceSeries.id });
  suite.db.run(
    sql`update taxpayer set taxpayer_domicile = 'Calle Fiscal 8, 28001 Madrid' where id = 1`,
  );
  const { saleId } = await sell([{ ...invoiceLines()[1]!, lineNo: 1 }], "12.10", {
    seriesId: brandSeriesId(full!.id),
    counterparty: { taxId: "12345678Z", legalName: "Ana Garcia", countryCode: "ES" },
    recipientAddress: "Calle Mayor 2, 28013 Madrid, Spain",
  });
  backend.setFiledFigures(saleId, { readable: false });

  expect(await captureError(() => preview(saleId))).toMatchObject({
    code: "sale.correction_unsupported",
    params: { saleId },
  });
});

it.each([
  ["correctionAdmissionFor", "unsupported"],
  ["filedFiguresFor", "filed_figures_unreadable"],
])("refuses every invoice when the regime has no %s", async (member, reason) => {
  const { saleId } = await sellSteak();
  const lacking = new Proxy<FiscalBackend>(backend, {
    get: (target, key, receiver) =>
      key === member ? undefined : Reflect.get(target, key, receiver),
  });

  expect(await captureError(() => preview(saleId, lacking))).toMatchObject({
    code: "sale.correction_not_admitted",
    params: { reason },
  });
});

it.each([
  { eligible: true, original: { number: "A/1", issuedAt: "2026-07-20" } },
  { eligible: false, reason: "missing" },
] as const)("refuses a full invoice the regime answers for as not simplified", async (answer) => {
  const { saleId } = await sellSteak();
  backend.setCorrectionAdmission({ ...answer, fullInvoice: true });

  expect(await captureError(() => preview(saleId))).toMatchObject({
    code: "sale.correction_not_admitted",
    params: { reason: "not_simplified" },
  });
});

it("refuses a full invoice the regime answers missing for as not simplified, without fullInvoice", async () => {
  const { saleId } = await sellSteak();
  backend.setCorrectionAdmission({ eligible: false, reason: "missing", fullInvoice: true });

  for (const read of [
    () => preview(saleId),
    () => withTransaction(suite.db, (tx) => readCorrectableLines(tx, backend, saleId, nodeId)),
  ]) {
    expect(await captureError(read)).toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "not_simplified" },
    });
  }
});

describe("a full invoice's correction, asked for with fullInvoice", () => {
  const FULL = { fullInvoice: true } as const;
  const admitted = {
    eligible: true,
    original: { number: "F/1", issuedAt: "2026-03-01" },
  } as const;

  async function sellFull() {
    const [full] = await suite.db
      .insert(invoiceSeries)
      .values({ nodeId, code: "F", purpose: "full" })
      .returning({ id: invoiceSeries.id });
    suite.db.run(
      sql`update taxpayer set taxpayer_domicile = 'Calle Fiscal 8, 28001 Madrid' where id = 1`,
    );
    return sell([{ ...invoiceLines()[1]!, lineNo: 1 }], "12.10", {
      seriesId: brandSeriesId(full!.id),
      counterparty: { taxId: "12345678Z", legalName: "Ana Garcia", countryCode: "ES" },
      recipientAddress: "Calle Mayor 2, 28013 Madrid, Spain",
    });
  }

  const previewFull = (saleId: SaleId) =>
    withTransaction(suite.db, (tx) =>
      previewCorrectionAmounts(tx, backend, saleId, nodeId, { gross: decimal("6.05") }, FULL),
    );
  const linesFull = (saleId: SaleId) =>
    withTransaction(suite.db, (tx) => readCorrectableLines(tx, backend, saleId, nodeId, FULL));

  it("previews and reads the lines of a full invoice the regime marks as one", async () => {
    const { saleId, ids } = await sellFull();
    backend.setCorrectionAdmission({ ...admitted, fullInvoice: true });

    expect(await previewFull(saleId)).toMatchObject({
      gross: "6.05",
      original: { number: "F/1", issuedAt: "2026-03-01" },
      lines: [{ name: "Steak", lineTotal: "-5.00", lineGross: "-6.05", correctsLineId: ids[0] }],
    });
    expect(await linesFull(saleId)).toEqual([
      {
        id: ids[0],
        descriptions: { "es-ES": "Steak" },
        rate: "21.00",
        gross: "12.10",
        left: "12.10",
      },
    ]);
  });

  it.each([
    ["the preview", previewFull],
    ["the lines", linesFull],
  ] as const)("refuses %s when the business has no registered address", async (_name, read) => {
    const { saleId } = await sellFull();
    backend.setCorrectionAdmission({ ...admitted, fullInvoice: true });
    suite.db.run(sql`update taxpayer set taxpayer_domicile = ' ' where id = 1`);

    expect(await captureError(() => read(saleId))).toMatchObject({
      code: "fiscal.taxpayer_domicile_missing",
    });
  });

  it.each([
    ["the preview", previewFull],
    ["the lines", linesFull],
  ] as const)("refuses %s of a receipt, which names nobody", async (_name, read) => {
    const { saleId } = await sellSteak();

    backend.setCorrectionAdmission({ ...admitted, fullInvoice: true });
    expect(await captureError(() => read(saleId))).toMatchObject({
      code: "sale.correction_unsupported",
      params: { saleId },
    });
    backend.setCorrectionAdmission(admitted);
    expect(await captureError(() => read(saleId))).toMatchObject({
      code: "sale.correction_unsupported",
      params: { saleId },
    });
  });

  it("refuses an answer the regime does not mark as a full invoice", async () => {
    const { saleId } = await sellFull();
    backend.setCorrectionAdmission(admitted);

    expect(await captureError(() => previewFull(saleId))).toMatchObject({
      code: "sale.correction_unsupported",
      params: { saleId },
    });
  });

  it.each(["missing"] as const)(
    "refuses a full invoice the regime answers %s for, with that reason",
    async (reason) => {
      const { saleId } = await sellFull();
      backend.setCorrectionAdmission({ eligible: false, reason, fullInvoice: true });

      expect(await captureError(() => previewFull(saleId))).toMatchObject({
        code: "sale.correction_not_admitted",
        params: { reason },
      });
    },
  );

  it("with as_admitted, takes the kind the regime's answer says: a full invoice's for a marked one, a receipt's otherwise", async () => {
    const AS_ADMITTED = { fullInvoice: "as_admitted" } as const;
    const asAdmitted = (saleId: SaleId) =>
      withTransaction(suite.db, async (tx) => ({
        preview: await previewCorrectionAmounts(
          tx,
          backend,
          saleId,
          nodeId,
          { gross: decimal("6.05") },
          AS_ADMITTED,
        ),
        lines: await readCorrectableLines(tx, backend, saleId, nodeId, AS_ADMITTED),
      }));
    const full = await sellFull();
    backend.setCorrectionAdmission({ ...admitted, fullInvoice: true });
    const asFull = await asAdmitted(full.saleId);
    expect(asFull.preview).toMatchObject({ gross: "6.05", fullInvoice: true });
    expect(asFull.lines).toMatchObject([{ id: full.ids[0], left: "12.10" }]);
    suite.db.run(sql`update taxpayer set taxpayer_domicile = ' ' where id = 1`);
    expect(await captureError(() => asAdmitted(full.saleId))).toMatchObject({
      code: "fiscal.taxpayer_domicile_missing",
    });

    const receipt = await sellSteak();
    backend.setCorrectionAdmission(admitted);
    const asReceipt = await asAdmitted(receipt.saleId);
    expect(asReceipt.preview).toMatchObject({
      gross: "6.05",
      original: { number: "F/1", issuedAt: "2026-03-01" },
    });
    expect(asReceipt.preview).not.toHaveProperty("fullInvoice");
    expect(asReceipt.lines).toHaveLength(1);
    expect(await captureError(() => asAdmitted(full.saleId))).toMatchObject({
      code: "sale.correction_unsupported",
      params: { saleId: full.saleId },
    });
  });

  it("answers the kind alone as the preview decides it, without its refusals", async () => {
    const kindOf = (saleId: SaleId, kind: { fullInvoice?: true | "as_admitted" }) =>
      withTransaction(suite.db, (tx) => admittedAsFullInvoice(tx, backend, saleId, nodeId, kind));
    const full = await sellFull();
    backend.setCorrectionAdmission({ eligible: false, reason: "missing", fullInvoice: true });
    expect(await kindOf(full.saleId, { fullInvoice: "as_admitted" })).toBe(true);
    expect(await kindOf(full.saleId, {})).toBe(false);
    backend.setCorrectionAdmission(admitted);
    expect(await kindOf(full.saleId, { fullInvoice: "as_admitted" })).toBe(false);
    expect(await kindOf(full.saleId, FULL)).toBe(true);

    const replaced = await sellSteak();
    const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
      recordReplacement(tx, backend, {
        operationDescription: "Sale on premises",
        origin: deviceOrigin(deviceId),
        nodeId,
        seriesId: rectSeriesId,
        correctsSaleId: replaced.saleId,
        authz: { sessionId },
        clock,
      }),
    );
    const regime: Required<Pick<FiscalBackend, "correctionAdmissionFor">> = backend;
    vi.spyOn(regime, "correctionAdmissionFor").mockImplementation((_tx, id) =>
      Promise.resolve(id === replacementId ? { ...admitted, fullInvoice: true } : admitted),
    );
    expect(await kindOf(replaced.saleId, { fullInvoice: "as_admitted" })).toBe(true);
  });

  it("answers whether the invoice a correction is filed against names a customer, read through its replacement", async () => {
    const namesACustomer = (saleId: SaleId) =>
      withTransaction(suite.db, (tx) => correctionTargetNamesACustomer(tx, saleId));
    expect(await namesACustomer((await sellFull()).saleId)).toBe(true);
    expect(await namesACustomer((await sellSteak()).saleId)).toBe(false);

    // Stored directly, as `correctStoring` does: a replacement copies its original's customer,
    // so only a stored one that differs shows which of the two is read.
    const receipt = await sellSteak();
    const rollBack = new Error("roll back");
    let written: typeof sales.$inferSelect;
    const error = await captureError(() =>
      withTransaction(suite.db, async (tx) => {
        const { saleId } = await recordReplacement(tx, backend, {
          operationDescription: "Sale on premises",
          origin: deviceOrigin(deviceId),
          nodeId,
          seriesId: rectSeriesId,
          correctsSaleId: receipt.saleId,
          authz: { sessionId },
          clock,
        });
        [written] = await tx.select().from(sales).where(eq(sales.id, saleId));
        throw rollBack;
      }),
    );
    expect(error).toBe(rollBack);
    await suite.db.insert(sales).values({
      ...written!,
      counterpartyTaxId: "12345678Z",
      counterpartyLegalName: "Ana Garcia",
      counterpartyCountryCode: "ES",
    });
    expect(await namesACustomer(receipt.saleId)).toBe(true);
  });

  it("with an admission already read, takes the kind and the lines from it without reading it again", async () => {
    const full = await sellFull();
    const asRead = { ...admitted, fullInvoice: true } as const;
    const reads = vi.spyOn(backend, "correctionAdmissionFor");
    const kind = { fullInvoice: "as_admitted", admission: asRead } as const;
    expect(
      await withTransaction(suite.db, (tx) =>
        admittedAsFullInvoice(tx, backend, full.saleId, nodeId, kind),
      ),
    ).toBe(true);
    expect(
      await withTransaction(suite.db, (tx) =>
        readCorrectableLines(tx, backend, full.saleId, nodeId, kind),
      ),
    ).toMatchObject([{ id: full.ids[0], left: "12.10" }]);
    expect(reads).not.toHaveBeenCalled();
  });

  it("with as_admitted, tells kindSeen the kind before refusing an admission", async () => {
    const seen: boolean[] = [];
    const read = (saleId: SaleId) =>
      captureError(() =>
        withTransaction(suite.db, (tx) =>
          readCorrectableLines(tx, backend, saleId, nodeId, {
            fullInvoice: "as_admitted",
            kindSeen: (fullInvoice) => seen.push(fullInvoice),
          }),
        ),
      );
    const full = await sellFull();
    backend.setCorrectionAdmission({ eligible: false, reason: "missing", fullInvoice: true });
    expect(await read(full.saleId)).toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "missing" },
    });
    const receipt = await sellSteak();
    backend.setCorrectionAdmission({ eligible: false, reason: "missing" });
    expect(await read(receipt.saleId)).toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "missing" },
    });
    expect(seen).toEqual([true, false]);
  });
});

const filed = (total: string, ...split: (readonly [string, string, string])[]) => ({
  readable: true as const,
  newest: {
    total: decimal(total),
    vatBreakdown: split.map(([rate, base, tax]) => ({
      rate: decimal(rate),
      base: decimal(base),
      tax: decimal(tax),
    })),
  },
  newestAnswered: null,
});
const AT_21 = ["21.00", "10.00", "2.10"] as const;
const CHANGED = "filed_figures_changed";

it.each<
  [
    name: string,
    whose: "invoice" | "corrective" | "restatement",
    figures: FiledFigures,
    reason: string,
  ]
>([
  ["an extra rate", "invoice", filed("12.10", AT_21, ["10.00", "0.00", "0.00"]), CHANGED],
  ["another base and VAT", "invoice", filed("12.10", ["21.00", "10.01", "2.09"]), CHANGED],
  ["another total alone", "invoice", filed("12.11", AT_21), CHANGED],
  ["another split", "corrective", filed("-1.05", ["21.00", "-0.88", "-0.17"]), CHANGED],
  ["nothing readable", "corrective", { readable: false }, "filed_figures_unreadable"],
  [
    "figures other than its restated ones",
    "restatement",
    filed("5.00", ["21.00", "4.13", "0.87"]),
    CHANGED,
  ],
  [
    "its restated total with another split",
    "restatement",
    filed("11.05", ["21.00", "9.14", "1.91"]),
    CHANGED,
  ],
])("refuses when the filed figures show %s for the %s", async (_name, whose, figures, reason) => {
  const { saleId, ids } = await sellSteak();
  const input = correctionInput(saleId, "-1.05", [steakTaken(1, ids[0]!, "-0.87", "-1.05")]);
  const corrective = await withTransaction(suite.db, (tx) =>
    whose === "restatement"
      ? recordCorrection(tx, backend, input)
      : seedReceiptCorrectionByDifferences(tx, backend, input),
  );
  backend.setFiledFigures(whose === "invoice" ? saleId : corrective.saleId, figures);

  expect(await captureError(() => preview(saleId))).toMatchObject({
    code: "sale.correction_not_admitted",
    params: { reason },
  });
});

it("admits a further correction after a restatement whose filed figures are its restated ones", async () => {
  const { saleId, ids } = await sellSteak();
  await correct(saleId, "-1.05", [steakTaken(1, ids[0]!, "-0.87", "-1.05")]);

  expect(await preview(saleId)).toMatchObject({
    gross: "6.05",
    vatBreakdown: [{ rate: "21.00", base: "5.00", tax: "1.05" }],
  });
});

it("reads each invoice line with what earlier corrections left of it, refusing as the preview does", async () => {
  const { saleId, ids } = await sell();
  await correct(saleId, "-1.05", [steakTaken(1, ids[1]!, "-0.87", "-1.05")]);
  const lines = (of = backend as FiscalBackend) =>
    withTransaction(suite.db, (tx) => readCorrectableLines(tx, of, saleId, nodeId));

  expect(await lines()).toEqual([
    {
      id: ids[0],
      descriptions: { "es-ES": "Rice bowl" },
      rate: "10.00",
      gross: "11.00",
      left: "11.00",
    },
    {
      id: ids[1],
      descriptions: { "es-ES": "Steak" },
      rate: "21.00",
      gross: "12.10",
      left: "11.05",
      credited: "1.05",
    },
    {
      id: ids[2],
      descriptions: { "es-ES": "Sauce" },
      rate: "10.00",
      gross: "1.10",
      left: "1.10",
    },
  ]);
  backend.setCorrectionAdmission({ eligible: false, reason: "voided" });
  expect(await captureError(() => lines())).toMatchObject({
    code: "sale.correction_not_admitted",
    params: { reason: "voided" },
  });
});

// The rest's invoice of a bill whose advances it takes off (advances plan, examples 1, 2 and 8).
type Dish = [rate: string, base: string, gross: string];

/** Sells an advance of `gross` at `rate` (`base`) for each of `advance`, then the rest: `dishes`
 * less those advances, taken off in order. */
async function sellRest(
  dishes: Dish[],
  advance: Dish | Dish[],
  total: string,
  split?: VatBreakdownLine[],
) {
  const advances = (Array.isArray(advance[0]) ? advance : [advance]) as Dish[];
  const paid: { saleId: SaleId }[] = [];
  for (const [rate, base, gross] of advances) {
    paid.push(
      await sell(
        [
          {
            lineNo: 1,
            name: "Payment on account",
            descriptions: { "es-ES": "Payment on account" },
            quantity: "1",
            unitPrice: gross,
            vatRate: rate,
            lineTotal: base,
            lineGross: gross,
            advanceRole: "payment_on_account",
          },
        ],
        gross,
      ),
    );
  }
  const rest = await sell(
    [
      ...dishes.map(([vatRate, lineTotal, lineGross], index) => ({
        lineNo: index + 1,
        name: `Dish ${index + 1}`,
        descriptions: { "es-ES": `Dish ${index + 1}` },
        quantity: "1",
        unitPrice: lineGross,
        vatRate,
        lineTotal,
        lineGross,
      })),
      ...advances.map(([rate, base, gross], index) => ({
        lineNo: dishes.length + index + 1,
        name: "Payment on account",
        descriptions: { "es-ES": "Payment on account" },
        quantity: "1",
        unitPrice: `-${gross}`,
        vatRate: rate,
        lineTotal: `-${base}`,
        lineGross: `-${gross}`,
        advanceRole: "deduction" as const,
        deductsSaleId: paid[index]!.saleId,
      })),
    ],
    total,
    {
      vatBreakdown:
        split ??
        splitOf([
          ...dishes,
          ...advances.map(([rate, base, gross]): Dish => [rate, `-${base}`, `-${gross}`]),
        ]),
    },
  );
  const deductionIds = rest.ids.slice(dishes.length);
  return {
    ...rest,
    dishIds: rest.ids.slice(0, dishes.length),
    deductionId: deductionIds[0]!,
    deductionIds,
  };
}

/** The record's split, rate by rate the sum of the lines' bases and of their VAT. */
function splitOf(lines: Dish[]) {
  const rates = [...new Set(lines.map(([rate]) => rate))];
  return rates.map((rate) => {
    const atRate = lines.filter(([lineRate]) => lineRate === rate);
    const base = sumDecimals(atRate.map(([, lineBase]) => decimal(lineBase)));
    const gross = sumDecimals(atRate.map(([, , lineGross]) => decimal(lineGross)));
    return { rate: decimal(rate), base, tax: subtractDecimal(gross, base) };
  });
}

const BREAD: Dish = ["10.00", "0.95", "1.05"];

const restPreview = (saleId: SaleId, gross: string, lineIds?: string[]) =>
  withTransaction(suite.db, (tx) =>
    previewCorrectionAmounts(tx, backend, saleId, nodeId, {
      gross: decimal(gross),
      ...(lineIds === undefined ? {} : { lineIds }),
    }),
  );

/** Files what the preview of `gross` shows, through the writer's own check of the split. */
async function fileRestPreview(saleId: SaleId, gross: string, lineIds?: string[]) {
  const shown = await restPreview(saleId, gross, lineIds);
  await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      ...correctionInput(saleId, `-${gross}`, shown.lines),
      partialVatBreakdown: shown.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: decimal(`-${base}`),
        tax: decimal(`-${tax}`),
      })),
    }),
  );
  return shown;
}

it("keeps the preview refusal and accepts a checked split for a meal above the limit before its advance", async () => {
  const dish: Dish = ["0.00", "600000000000.00", "600000000000.00"];
  const rest = await sellRest(
    [dish, dish],
    ["0.00", "400000000000.00", "400000000000.00"],
    "800000000000.00",
  );

  expect(await captureError(() => restPreview(rest.saleId, "1.00"))).toMatchObject({
    code: "sale.correction_history_unusable",
  });
  const line: RecordSaleLine = {
    lineNo: 1,
    name: "Dish 1",
    descriptions: { "es-ES": "Dish 1" },
    quantity: "-1",
    unitPrice: "1.00",
    vatRate: "0.00",
    lineTotal: "-1.00",
    lineGross: "-1.00",
    correctsLineId: rest.dishIds[0]!,
  };
  const result = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      ...correctionInput(rest.saleId, "-1.00", [line]),
      partialVatBreakdown: [
        { rate: decimal("0.00"), base: decimal("-1.00"), tax: decimal("0.00") },
      ],
    }),
  );
  expect(result.saleId).toEqual(expect.any(String));
});

it("example 1: without backOut, correcting the rest's invoice never takes from its deduction line, and the preview shows what the writer files", async () => {
  const rest = await sellRest(
    [["10.00", "109.09", "120.00"]],
    ["10.00", "27.27", "30.00"],
    "90.00",
  );

  const shown = await fileRestPreview(rest.saleId, "10.00");

  expect(shown.vatBreakdown).toEqual([{ rate: "10.00", base: "9.09", tax: "0.91" }]);
  expect(shown.lines.map((line) => line.correctsLineId)).toEqual([rest.dishIds[0]]);
  const [filed] = await suite.db
    .select({ vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.correctsSaleId, rest.saleId));
  expect(filed!.vatBreakdown).toEqual([{ rate: "10.00", base: "-9.09", tax: "-0.91" }]);
  expect(await read(rest.saleId)).toMatchObject({
    lines: [{ id: rest.dishIds[0], gross: "120.00", base: "109.09" }],
    vatBreakdown: [{ rate: "10.00", base: "109.09", tax: "10.91" }],
  });
  expect(
    await withTransaction(suite.db, (tx) => readCorrectableLines(tx, backend, rest.saleId, nodeId)),
  ).toMatchObject([{ id: rest.dishIds[0], gross: "120.00", left: "80.00", credited: "10.00" }]);
  expect((await restPreview(rest.saleId, "80.00")).vatBreakdown).toEqual([
    { rate: "10.00", base: "72.73", tax: "7.27" },
  ]);
  expect(await captureError(() => restPreview(rest.saleId, "80.01"))).toMatchObject({
    code: "sale.correction_amount_invalid",
  });
});

it("example 8: one €1.05 dish files −0.95/−0.10, and €3.00 files what the meal's figures give, not the rest's", async () => {
  const rest = await sellRest(Array<Dish>(7).fill(BREAD), ["10.00", "2.73", "3.00"], "4.35");

  const one = await fileRestPreview(rest.saleId, "1.05", [rest.dishIds[0]!]);
  expect(one.vatBreakdown).toEqual([{ rate: "10.00", base: "0.95", tax: "0.10" }]);

  const other = await sellRest(Array<Dish>(7).fill(BREAD), ["10.00", "2.73", "3.00"], "4.35");
  const three = await fileRestPreview(other.saleId, "3.00");
  expect(three.vatBreakdown).toEqual([{ rate: "10.00", base: "2.72", tax: "0.28" }]);
  expect(three.lines.map((line) => line.correctsLineId)).not.toContain(other.deductionId);
  expect(await captureError(() => restPreview(other.saleId, "1.36"))).toMatchObject({
    code: "sale.correction_amount_invalid",
  });
});

it("example 8: the writer refuses a split worked out from the rest's own figures", async () => {
  const rest = await sellRest(Array<Dish>(7).fill(BREAD), ["10.00", "2.73", "3.00"], "4.35");
  const shown = await restPreview(rest.saleId, "3.00");
  const lines = shown.lines.map((line, index) =>
    index === 0
      ? { ...line, lineTotal: subtractDecimal(decimal(line.lineTotal), decimal("0.01")) }
      : line,
  );

  expect(
    await captureError(() =>
      withTransaction(suite.db, (tx) =>
        recordCorrection(tx, backend, {
          ...correctionInput(rest.saleId, "-3.00", lines),
          partialVatBreakdown: [
            { rate: decimal("10.00"), base: decimal("-2.73"), tax: decimal("-0.27") },
          ],
        }),
      ),
    ),
  ).toMatchObject({ code: "sale.correction_breakdown_invalid" });
});

it("example 2: the 10% the advance more than covers has nothing to correct, and €50 at 21% files −41.32/−8.68", async () => {
  const rest = await sellRest(
    [
      ["10.00", "18.18", "20.00"],
      ["21.00", "66.12", "80.00"],
    ],
    ["10.00", "45.45", "50.00"],
    "50.00",
  );

  expect(
    await withTransaction(suite.db, (tx) => readCorrectableLines(tx, backend, rest.saleId, nodeId)),
  ).toEqual([
    {
      id: rest.dishIds[0],
      descriptions: { "es-ES": "Dish 1" },
      rate: "10.00",
      gross: "20.00",
      left: "0.00",
    },
    {
      id: rest.dishIds[1],
      descriptions: { "es-ES": "Dish 2" },
      rate: "21.00",
      gross: "80.00",
      left: "80.00",
    },
  ]);
  expect(
    await captureError(() => restPreview(rest.saleId, "1.00", [rest.dishIds[0]!])),
  ).toMatchObject({
    code: "sale.correction_amount_invalid",
  });
  const shown = await fileRestPreview(rest.saleId, "50.00");
  expect(shown.vatBreakdown).toEqual([{ rate: "21.00", base: "41.32", tax: "8.68" }]);
});

it("drops a rate only an advance holds, which must net to nothing, and leaves the meal's other rates whole", async () => {
  const rest = await sellRest([["21.00", "66.12", "80.00"]], ["10.00", "9.09", "10.00"], "70.00");

  expect(await read(rest.saleId)).toEqual({
    lines: [
      {
        id: rest.dishIds[0],
        lineNo: 1,
        rate: "21.00",
        gross: "80.00",
        base: "66.12",
        menu: "80.00",
      },
    ],
    vatBreakdown: [{ rate: "21.00", base: "66.12", tax: "13.88" }],
    consumed: [],
  });

  const moved = await sellRest([["21.00", "66.12", "80.00"]], ["10.00", "9.09", "10.00"], "70.00", [
    { rate: decimal("10.00"), base: decimal("-9.08"), tax: decimal("-0.92") },
    { rate: decimal("21.00"), base: decimal("66.12"), tax: decimal("13.88") },
  ]);
  expect(await captureError(() => read(moved.saleId))).toMatchObject({
    code: "sale.correction_history_unusable",
  });
});

describe("a dish an earlier correction added", () => {
  const OCTOPUS: Dish = ["10.00", "18.18", "20.00"];
  const CROQUETTES: Dish = ["10.00", "9.09", "10.00"];
  const FLAN: Dish = ["10.00", "5.91", "6.50"];
  const GIN: Dish = ["21.00", "5.37", "6.50"];

  const dishLine = (
    [vatRate, lineTotal, lineGross]: Dish,
    lineNo: number,
    name: string,
  ): RecordSaleLine => ({
    lineNo,
    name,
    descriptions: { "es-ES": name },
    quantity: "1",
    unitPrice: lineGross,
    vatRate,
    lineTotal,
    lineGross,
  });

  /** Files a correction adding `dish` to the receipt `saleId`; answers the added row's id. */
  async function add(saleId: SaleId, dish: Dish): Promise<string> {
    const { saleId: correctionId } = await withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, {
        ...correctionInput(saleId, dish[2], [dishLine(dish, 1, "Added")]),
        partialVatBreakdown: splitOf([dish]),
      }),
    );
    const [row] = await suite.db
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, correctionId));
    return row!.id;
  }

  /** The Octopus and Croquettes receipt, with `dish` added: 36.50. */
  async function sellAndAdd(dish: Dish) {
    const { saleId, ids } = await sell(
      [dishLine(OCTOPUS, 1, "Octopus"), dishLine(CROQUETTES, 2, "Croquettes")],
      "30.00",
      { vatBreakdown: splitOf([OCTOPUS, CROQUETTES]) },
    );
    return { saleId, ids: [...ids, await add(saleId, dish)] };
  }

  const taken = (lines: readonly RecordSaleLine[]) =>
    lines.map((line) => [line.correctsLineId, line.lineGross]);

  it.each<[name: string, dish: Dish, gross: string, shares: string[], split: Dish[]]>([
    ["10.00, one rate", FLAN, "10.00", ["-5.48", "-2.74", "-1.78"], [["10.00", "9.09", "0.91"]]],
    [
      "10.00, the added dish at 21%",
      GIN,
      "10.00",
      ["-5.48", "-2.74", "-1.78"],
      [
        ["10.00", "7.47", "0.75"],
        ["21.00", "1.47", "0.31"],
      ],
    ],
    ["30.00, one rate", FLAN, "30.00", ["-16.44", "-8.22", "-5.34"], [["10.00", "27.27", "2.73"]]],
  ])(
    "shares %s over every dish, as the writer files it",
    async (_name, dish, gross, shares, split) => {
      const { saleId, ids } = await sellAndAdd(dish);

      const shown = await fileRestPreview(saleId, gross);

      expect(taken(shown.lines)).toEqual(ids.map((id, index) => [id, shares[index]]));
      expect(shown.vatBreakdown).toEqual(split.map(([rate, base, tax]) => ({ rate, base, tax })));
    },
  );

  it.each([
    ["the receipt's Octopus", 0],
    ["the added dish", 2],
  ])("takes 5.00 off %s, named alone", async (_name, index) => {
    const { saleId, ids } = await sellAndAdd(FLAN);

    const shown = await fileRestPreview(saleId, "5.00", [ids[index]!]);

    expect(taken(shown.lines)).toEqual([[ids[index], "-5.00"]]);
    expect(shown.vatBreakdown).toEqual([{ rate: "10.00", base: "4.55", tax: "0.45" }]);
  });

  it("shares a later 3.00 over what earlier corrections left, the added dish's included", async () => {
    const { saleId, ids } = await sellAndAdd(FLAN);
    await fileRestPreview(saleId, "10.00");
    await fileRestPreview(saleId, "2.00", [ids[2]!]);

    const shown = await fileRestPreview(saleId, "3.00");

    expect(taken(shown.lines)).toEqual([
      [ids[0], "-1.64"],
      [ids[1], "-0.82"],
      [ids[2], "-0.54"],
    ]);
    expect(shown.vatBreakdown).toEqual([{ rate: "10.00", base: "2.73", tax: "0.27" }]);
    expect(
      await withTransaction(suite.db, (tx) => readCorrectableLines(tx, backend, saleId, nodeId)),
    ).toMatchObject([
      { id: ids[0], gross: "20.00", left: "12.88" },
      { id: ids[1], gross: "10.00", left: "6.44" },
      { id: ids[2], gross: "6.50", left: "2.18", credited: "4.32" },
    ]);
  });

  it("lists rows two corrections added oldest first, after the receipt's own", async () => {
    const { saleId, ids } = await sellAndAdd(GIN);
    const second = await add(saleId, FLAN);

    expect((await read(saleId)).lines.map((line) => [line.id, line.lineNo])).toEqual(
      [...ids, second].map((id, index) => [id, index + 1]),
    );
  });

  it("reads a receipt whose 10% an advance covers whole, a dish added at 21%", async () => {
    const rest = await sellRest(
      [
        ["10.00", "4.55", "5.00"],
        ["21.00", "16.53", "20.00"],
      ],
      ["10.00", "4.55", "5.00"],
      "20.00",
    );
    const gin = await add(rest.saleId, GIN);

    const shown = await fileRestPreview(rest.saleId, "10.00");

    expect(taken(shown.lines)).toEqual([
      [rest.dishIds[1], "-7.55"],
      [gin, "-2.45"],
    ]);
    expect(shown.vatBreakdown).toEqual([{ rate: "21.00", base: "8.26", tax: "1.74" }]);
  });

  it("still counts on a receipt replaced after the dish was added", async () => {
    const { saleId, ids } = await sellAndAdd(FLAN);
    const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
      recordReplacement(tx, backend, {
        operationDescription: "Sale on premises",
        origin: deviceOrigin(deviceId),
        nodeId,
        seriesId: rectSeriesId,
        correctsSaleId: saleId,
        authz: { sessionId },
        clock,
      }),
    );
    const copies = await suite.db
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, replacementId))
      .orderBy(saleLines.lineNo);

    const shown = await fileRestPreview(saleId, "10.00");

    expect(taken(shown.lines)).toEqual([
      [copies[0]!.id, "-5.48"],
      [copies[1]!.id, "-2.74"],
      [ids[2], "-1.78"],
    ]);
  });

  it.each<[name: string, quantity: string, base: string, gross: string]>([
    ["-1 for -1.10", "-1", "-1.00", "-1.10"],
    ["1 for -1.10", "1", "-1.00", "-1.10"],
    ["-1 for 1.10", "-1", "1.00", "1.10"],
  ])(
    "refuses a row naming nothing that is no dish added: %s",
    async (_name, quantity, base, gross) => {
      const { saleId } = await sellAndAdd(FLAN);
      await correct(saleId, gross, [{ ...dishLine(["10.00", base, gross], 1, "Added"), quantity }]);

      expect(await captureError(() => read(saleId))).toMatchObject({ code: UNUSABLE });
    },
  );
});

describe("a correction that backs the advances out", () => {
  // Advance email, question 8(a): Burger 16.50, Salad 11.00 and two bottles of wine 44.00, all at
  // 10%, less S/90's €22.00 deposit (20.00 + 2.00): €49.50.
  const MEAL: Dish[] = [
    ["10.00", "15.00", "16.50"],
    ["10.00", "10.00", "11.00"],
    ["10.00", "40.00", "44.00"],
  ];
  const DEPOSIT: Dish = ["10.00", "20.00", "22.00"];

  const backOutPreview = (saleId: SaleId, gross: string, lineIds?: string[]) =>
    withTransaction(suite.db, (tx) =>
      previewCorrectionAmounts(tx, backend, saleId, nodeId, {
        gross: decimal(gross),
        backOut: true,
        ...(lineIds === undefined ? {} : { lineIds }),
      }),
    );

  /** The split of `lines` as filed: rate by rate, the sum of their bases and of their VAT. */
  function splitOfLines(lines: readonly RecordSaleLine[]) {
    return splitOf(lines.map((line): Dish => [line.vatRate, line.lineTotal, line.lineGross!]));
  }

  function fileLines(saleId: SaleId, total: string, lines: RecordSaleLine[]) {
    return withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, {
        ...correctionInput(saleId, total, lines),
        partialVatBreakdown: splitOfLines(lines),
      }),
    );
  }

  async function filedRow(saleId: SaleId) {
    const [row] = await suite.db
      .select({
        total: sales.total,
        vatBreakdown: sales.vatBreakdown,
        restatesSaleId: sales.restatesSaleId,
        restatedTotal: sales.restatedTotal,
        restatedVatBreakdown: sales.restatedVatBreakdown,
      })
      .from(sales)
      .where(eq(sales.id, saleId));
    return row!;
  }

  /** Files what the backing-out preview of `gross` shows, and reads back what was stored. */
  async function fileBackOut(saleId: SaleId, gross: string, lineIds?: string[]) {
    const shown = await backOutPreview(saleId, gross, lineIds);
    const { saleId: correctionId } = await fileLines(saleId, shown.total, shown.lines);
    return { shown, filed: await filedRow(correctionId) };
  }

  it("example: €55.00 off S/101 restates it at €16.50, the deposit's line reversed whole", async () => {
    const rest = await sellRest(MEAL, DEPOSIT, "49.50");

    const { shown, filed } = await fileBackOut(rest.saleId, "55.00");

    expect(shown.gross).toBe("55.00");
    expect(shown.total).toBe("-33.00");
    expect(shown.lines.map((line) => line.correctsLineId)).toEqual([
      ...rest.dishIds,
      rest.deductionId,
    ]);
    expect(shown.lines.at(-1)).toMatchObject({
      lineNo: 4,
      lineTotal: "20.00",
      lineGross: "22.00",
      advanceRole: "deduction",
    });
    expect(filed).toEqual({
      total: -3300,
      vatBreakdown: [{ rate: "10.00", base: "-30.00", tax: "-3.00" }],
      restatesSaleId: rest.saleId,
      restatedTotal: 1650,
      restatedVatBreakdown: [{ rate: "10.00", base: "15.00", tax: "1.50" }],
    });
  });

  it("reads each dish whole once the deposit is backed out, and less the deposit's share without", async () => {
    const rest = await sellRest(MEAL, DEPOSIT, "49.50");
    const leftOf = (backOut: boolean) =>
      withTransaction(suite.db, async (tx) =>
        (await readCorrectableLines(tx, backend, rest.saleId, nodeId, {}, backOut)).map(
          (line) => line.left,
        ),
      );

    expect(await leftOf(true)).toEqual(["16.50", "11.00", "44.00"]);
    expect(sumDecimals((await leftOf(false)).map((left) => decimal(left)))).toBe("49.50");
  });

  it("mixed rates, one press: €60.00 off the wine restates S/101 at €40.00 at the dishes' rates", async () => {
    const rest = await sellRest(
      [
        ["10.00", "18.18", "20.00"],
        ["21.00", "66.12", "80.00"],
      ],
      ["10.00", "45.45", "50.00"],
      "50.00",
    );

    const { shown, filed } = await fileBackOut(rest.saleId, "60.00", [rest.dishIds[1]!]);

    expect(shown.total).toBe("-10.00");
    expect(filed).toEqual({
      total: -1000,
      vatBreakdown: [
        { rate: "10.00", base: "45.45", tax: "4.55" },
        { rate: "21.00", base: "-49.59", tax: "-10.41" },
      ],
      restatesSaleId: rest.saleId,
      restatedTotal: 4000,
      restatedVatBreakdown: [
        { rate: "10.00", base: "18.18", tax: "1.82" },
        { rate: "21.00", base: "16.53", tax: "3.47" },
      ],
    });
  });

  it("a deposit larger than what is given back restates S/101 upwards, a change of +€70.00", async () => {
    const rest = await sellRest(
      [["10.00", "109.09", "120.00"]],
      ["10.00", "90.91", "100.00"],
      "20.00",
    );

    const { shown, filed } = await fileBackOut(rest.saleId, "30.00");

    expect(shown.total).toBe("70.00");
    expect(filed).toEqual({
      total: 7000,
      vatBreakdown: [{ rate: "10.00", base: "63.64", tax: "6.36" }],
      restatesSaleId: rest.saleId,
      restatedTotal: 9000,
      restatedVatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
    });
  });

  it("after a correction to zero by differences, backing out €5.50 more files +€16.50 by differences", async () => {
    const rest = await sellRest(MEAL, DEPOSIT, "49.50");
    await fileRestPreview(rest.saleId, "49.50");

    const { shown, filed } = await fileBackOut(rest.saleId, "5.50");

    expect(shown.total).toBe("16.50");
    expect(filed).toEqual({
      total: 1650,
      vatBreakdown: [{ rate: "10.00", base: "15.00", tax: "1.50" }],
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
  });

  it("reverses each of two advances whole", async () => {
    const rest = await sellRest(MEAL, [DEPOSIT, ["10.00", "10.00", "11.00"]], "38.50");

    const { shown, filed } = await fileBackOut(rest.saleId, "55.00");

    expect(shown.total).toBe("-22.00");
    expect(shown.lines.map((line) => line.correctsLineId)).toEqual([
      ...rest.dishIds,
      ...rest.deductionIds,
    ]);
    expect(filed).toMatchObject({
      total: -2200,
      restatesSaleId: rest.saleId,
      restatedTotal: 1650,
      restatedVatBreakdown: [{ rate: "10.00", base: "15.00", tax: "1.50" }],
    });
  });

  it("a deposit at a rate none of the dishes carry leaves that rate out of the restated record", async () => {
    const rest = await sellRest([["21.00", "66.12", "80.00"]], ["10.00", "9.09", "10.00"], "70.00");

    const { shown, filed } = await fileBackOut(rest.saleId, "20.00");

    expect(shown.total).toBe("-10.00");
    expect(filed).toEqual({
      total: -1000,
      vatBreakdown: [
        { rate: "10.00", base: "9.09", tax: "0.91" },
        { rate: "21.00", base: "-16.53", tax: "-3.47" },
      ],
      restatesSaleId: rest.saleId,
      restatedTotal: 6000,
      restatedVatBreakdown: [{ rate: "21.00", base: "49.59", tax: "10.41" }],
    });
  });

  it("after the deposit is backed out, a further €5.00 restates €16.50 to €11.50 with no reversal row", async () => {
    const rest = await sellRest(MEAL, DEPOSIT, "49.50");
    await fileBackOut(rest.saleId, "55.00");

    const shown = await fileRestPreview(rest.saleId, "5.00");

    expect(shown.lines.map((line) => line.correctsLineId)).not.toContain(rest.deductionId);
    const [latest] = await suite.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.correctsSaleId, rest.saleId))
      .orderBy(sql`${sales.invoiceNumber} desc`)
      .limit(1);
    expect(await filedRow(brandSaleId(latest!.id))).toMatchObject({
      total: -500,
      vatBreakdown: [{ rate: "10.00", base: "-4.55", tax: "-0.45" }],
      restatedTotal: 1150,
      restatedVatBreakdown: [{ rate: "10.00", base: "10.45", tax: "1.05" }],
    });
    expect(await captureError(() => restPreview(rest.saleId, "11.51"))).toMatchObject({
      code: "sale.correction_amount_invalid",
    });
  });

  it("refuses to back out when no deduction is left to reverse, and refuses a deduction reversed twice", async () => {
    const nothingToReverse = {
      code: "sale.correction_scope_invalid",
      params: { reason: "nothing_to_reverse" },
    };
    const plain = await sell();
    expect(await captureError(() => backOutPreview(plain.saleId, "1.00"))).toMatchObject(
      nothingToReverse,
    );

    const rest = await sellRest(MEAL, DEPOSIT, "49.50");
    const { shown } = await fileBackOut(rest.saleId, "55.00");
    expect(await captureError(() => backOutPreview(rest.saleId, "5.00"))).toMatchObject(
      nothingToReverse,
    );
    const again = (await restPreview(rest.saleId, "5.00")).lines;
    const reversal = { ...shown.lines.at(-1)!, lineNo: again.length + 1 };
    expect(
      await captureError(() => fileLines(rest.saleId, "17.00", [...again, reversal])),
    ).toMatchObject({ code: "sale.correction_breakdown_invalid" });
  });

  it("refuses a reversal row that is not exactly its deduction line negated", async () => {
    const rest = await sellRest(MEAL, DEPOSIT, "49.50");
    const shown = await backOutPreview(rest.saleId, "55.00");
    const lines = shown.lines.map((line) =>
      line.correctsLineId === rest.deductionId
        ? { ...line, lineTotal: "19.09", lineGross: "21.00" }
        : line,
    );

    expect(await captureError(() => fileLines(rest.saleId, "-34.00", lines))).toMatchObject({
      code: "sale.correction_breakdown_invalid",
    });
  });

  type Row = typeof saleLines.$inferSelect;

  /** Files `lines` as `fileLines` does, but leaves the writer to derive the split. */
  function fileDerived(saleId: SaleId, total: string, lines: RecordSaleLine[]) {
    return withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, correctionInput(saleId, total, lines)),
    );
  }

  it("on a derived split, refuses a deduction reversed in part, reversed twice or taken further, and files one reversed whole", async () => {
    const rest = await sellRest(MEAL, DEPOSIT, "49.50");
    const shown = await backOutPreview(rest.saleId, "55.00");
    const dishes = shown.lines.filter((line) => line.correctsLineId !== rest.deductionId);
    const reversal = shown.lines.at(-1)!;
    const refused = { code: "sale.correction_breakdown_invalid" };

    const half = { ...reversal, quantity: "-0.5", lineTotal: "10.00", lineGross: "11.00" };
    expect(
      await captureError(() => fileDerived(rest.saleId, "-44.00", [...dishes, half])),
    ).toMatchObject(refused);
    const twice = [...shown.lines, { ...reversal, lineNo: reversal.lineNo + 1 }];
    expect(await captureError(() => fileDerived(rest.saleId, "-11.00", twice))).toMatchObject(
      refused,
    );
    const small = await backOutPreview(rest.saleId, "5.50");
    const further = {
      ...small.lines.at(-1)!,
      quantity: "1",
      lineTotal: "-20.00",
      lineGross: "-22.00",
    };
    expect(
      await captureError(() =>
        fileDerived(rest.saleId, "-27.50", [...small.lines.slice(0, -1), further]),
      ),
    ).toMatchObject(refused);

    await fileDerived(rest.saleId, shown.total, shown.lines);
    expect((await restPreview(rest.saleId, "16.50")).gross).toBe("16.50");
  });

  it.each([
    ["a changed rate", { vatRate: "21.00" }],
    ["a changed quantity", { quantity: "-2" }],
    ["a changed base", { lineTotal: "19.99" }],
    ["a changed gross", { lineGross: "21.99" }],
    ["a changed unit price", { unitPrice: "-11.00" }],
    ["no advance role", { advanceRole: null }],
    ["no deducted sale", { deductsSaleId: null }],
    ["another deducted sale", { deductsSaleId: "another" }],
  ] as const)(
    "refuses a reversal row with %s, on a checked split and on a derived one",
    async (_, change) => {
      const rest = await sellRest(MEAL, DEPOSIT, "49.50");
      const another = (await sell()).saleId;
      const shown = await backOutPreview(rest.saleId, "55.00");
      const lines = shown.lines.map((line) =>
        line.correctsLineId === rest.deductionId
          ? {
              ...line,
              ...change,
              ...("deductsSaleId" in change && change.deductsSaleId === "another"
                ? { deductsSaleId: another }
                : {}),
            }
          : line,
      );
      const total = sumDecimals(lines.map((line) => decimal(line.lineGross!)));

      for (const file of [fileLines, fileDerived]) {
        expect(await captureError(() => file(rest.saleId, total, lines))).toMatchObject({
          code: "sale.correction_breakdown_invalid",
        });
      }
    },
  );

  const atTen = (base: string, tax: string) => [{ rate: "10.00", base, tax }];

  it.each([
    [
      "in part",
      (row: Row) => [{ ...row, quantity: -500, lineTotal: 1000, lineGross: 1100 }],
      atTen("-40.00", "-4.00"),
    ],
    ["at another quantity", (row: Row) => [{ ...row, quantity: -2000 }], atTen("-30.00", "-3.00")],
    [
      "twice",
      (row: Row) => [row, { ...row, id: newId(), lineNo: row.lineNo + 1 }],
      atTen("-10.00", "-1.00"),
    ],
    [
      "at another rate",
      (row: Row) => [{ ...row, vatRate: 2100 }],
      [
        { rate: "10.00", base: "-50.00", tax: "-5.00" },
        { rate: "21.00", base: "20.00", tax: "2.00" },
      ],
    ],
    ["at another base", (row: Row) => [{ ...row, lineTotal: 1999 }], atTen("-30.01", "-2.99")],
    ["at another gross", (row: Row) => [{ ...row, lineGross: 2199 }], atTen("-30.00", "-3.01")],
  ] as const)(
    "cannot read a history whose deduction an earlier version reversed %s",
    async (_, reversed, vatBreakdown) => {
      const rest = await sellRest(MEAL, DEPOSIT, "49.50");
      const shown = await backOutPreview(rest.saleId, "55.00");
      // Written as the writer would, then stored with the reversal row changed, which it refuses.
      const rollBack = new Error("roll back");
      let written: { sale: typeof sales.$inferSelect; lines: (typeof saleLines.$inferSelect)[] };
      const error = await captureError(() =>
        withTransaction(suite.db, async (tx) => {
          const { saleId } = await recordCorrection(tx, backend, {
            ...correctionInput(rest.saleId, shown.total, shown.lines),
            partialVatBreakdown: splitOfLines(shown.lines),
          });
          const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
          written = {
            sale: sale!,
            lines: await tx.select().from(saleLines).where(eq(saleLines.saleId, saleId)),
          };
          throw rollBack;
        }),
      );
      expect(error).toBe(rollBack);
      await suite.db.insert(sales).values({
        ...written!.sale,
        vatBreakdown: [...vatBreakdown],
        total: vatBreakdown.reduce(
          (sum, group) =>
            sum + decimalToCents(decimal(group.base)) + decimalToCents(decimal(group.tax)),
          0,
        ),
      });
      await suite.db
        .insert(saleLines)
        .values(
          written!.lines.flatMap((line) =>
            line.correctsLineId === rest.deductionId ? reversed(line) : [line],
          ),
        );

      expect(await captureError(() => read(rest.saleId))).toMatchObject({
        code: "sale.correction_history_unusable",
      });
    },
  );

  it("the receipt's standing after the back-out leaves the reversed deduction out", async () => {
    const rest = await sellRest(MEAL, DEPOSIT, "49.50");
    await fileBackOut(rest.saleId, "55.00");

    const standing = await withTransaction(suite.db, (tx) => readReceiptStanding(tx, rest.saleId));

    expect(standing.total).toBe("16.50");
    expect(standing.vatBreakdown).toEqual([{ rate: "10.00", base: "15.00", tax: "1.50" }]);
    expect(standing.lines.filter((line) => line.advanceRole === "deduction")).toEqual([]);
    expect(sumDecimals(standing.lines.map((line) => decimal(line.lineGross!)))).toBe("16.50");
  });
});

describe("a refund of the receipt before its replacement", () => {
  // A 50.00 receipt: a dish of 30.00 at 21% and one of 20.00 at 10%; 5.00 refunded off the first.
  async function refundedThenReplaced() {
    const steak = invoiceLines()[1]!;
    const { saleId, ids } = await sell(
      [
        { ...steak, lineNo: 1, unitPrice: "24.79", lineTotal: "24.79", lineGross: "30.00" },
        {
          ...steak,
          lineNo: 2,
          name: "Rice",
          unitPrice: "18.18",
          vatRate: "10.00",
          lineTotal: "18.18",
          lineGross: "20.00",
        },
      ],
      "50.00",
    );
    await correct(saleId, "-5.00", [steakTaken(1, ids[0]!, "-4.13", "-5.00")]);
    const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
      recordReplacement(tx, backend, {
        operationDescription: "Sale on premises",
        origin: deviceOrigin(deviceId),
        nodeId,
        seriesId: rectSeriesId,
        correctsSaleId: saleId,
        authz: { sessionId },
        clock,
      }),
    );
    const copies = await suite.db
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, replacementId))
      .orderBy(saleLines.lineNo);
    return { saleId, copies: copies.map((row) => row.id) };
  }

  it("still counts against the replacement's lines", async () => {
    const { saleId, copies } = await refundedThenReplaced();

    const lines = await withTransaction(suite.db, (tx) =>
      readCorrectableLines(tx, backend, saleId, nodeId),
    );
    expect(lines.map(({ id, gross, left }) => ({ id, gross, left }))).toEqual([
      { id: copies[0], gross: "30.00", left: "25.00" },
      { id: copies[1], gross: "20.00", left: "20.00" },
    ]);
  });

  it("leaves 45.00 to preview, and refuses a cent more", async () => {
    const { saleId, copies } = await refundedThenReplaced();
    const previewOf = (gross: string) =>
      withTransaction(suite.db, (tx) =>
        previewCorrectionAmounts(tx, backend, saleId, nodeId, { gross: decimal(gross) }),
      );

    const found = await previewOf("45.00");
    expect(found.gross).toBe("45.00");
    expect(
      found.lines.map(({ correctsLineId, lineGross }) => ({ correctsLineId, lineGross })),
    ).toEqual(
      expect.arrayContaining([
        { correctsLineId: copies[0], lineGross: "-25.00" },
        { correctsLineId: copies[1], lineGross: "-20.00" },
      ]),
    );
    expect(await captureError(() => previewOf("45.01"))).toMatchObject({
      code: "sale.correction_amount_invalid",
    });
  });
});
