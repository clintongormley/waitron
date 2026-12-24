import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decimal, deviceOrigin } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type { TrustedClock, VatBreakdownLine } from "@waitron/fiscal";
import {
  CORE_MIGRATIONS,
  captureError,
  invoiceSeries,
  saleLines,
  sales,
  withTransaction,
  nextInvoiceNumberOf,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { eq } from "drizzle-orm";
import { recordCorrection } from "./record-correction.js";
import {
  checkDeductionReversals,
  checkPartialCorrectionBreakdown,
  checkPartialCorrectionHistory,
  type PartialCorrectionHistory,
} from "./partial-correction-breakdown.js";
import { recordReplacement } from "./record-replacement.js";
import { recordSale } from "./record-sale.js";
import type { RecordSaleLine } from "./record-sale.js";
import { seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";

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

type InvoiceLine = [rate: string, quantity: string, base: string, gross: string | undefined];

// The invoice: 10% 10.00/1.00; 21% 12.00/2.52.
const NOT_REOPENED = { closesReopening: false };

const INVOICE: InvoiceLine[] = [
  ["10.00", "2", "10.00", "11.00"],
  ["21.00", "1", "10.00", "12.10"],
  ["21.00", "1", "1.00", "1.21"],
  ["21.00", "1", "1.00", undefined],
];

interface Invoice {
  saleId: SaleId;
  lineIds: string[];
}

let backend: FakeFiscalBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId;
let rectSeriesId: SeriesId;
let sessionId: string;
let staffSessionId: string;
let invoice: Invoice;

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId } = await seedTaxpayer(suite.db));
  rectSeriesId = await seedCorrectiveSeries(suite.db, nodeId);
  const till = (await seedDevice(suite.db, {})).deviceId;
  const openSession = async (role: "staff" | "supervisor") => {
    const [person] = await seedPersons(suite.db, {
      displayName: `P ${role}`,
      pinHash: hashPin("1234"),
      role,
    });
    return (
      await withTransaction(suite.db, (tx) =>
        loginWithPin(tx, { deviceId: till, personId: person!.id, pin: "1234" }),
      )
    ).id;
  };
  sessionId = await openSession("supervisor");
  staffSessionId = await openSession("staff");
  backend = new FakeFiscalBackend(suite.db);
  await withTransaction(suite.db, (tx) => backend.registerNode(tx, nodeId));
  invoice = await sell("25.52", INVOICE);
});

/** Sells `lines`, with `split` as the stored breakdown when given, else the derived one. */
async function sell(
  total: string,
  lines: InvoiceLine[],
  split?: [rate: string, base: string, tax: string][],
): Promise<Invoice> {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId,
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total,
      lines: lines.map(([vatRate, quantity, base, gross], index) => ({
        lineNo: index + 1,
        name: `Dish ${index + 1}`,
        descriptions: { "es-ES": `Dish ${index + 1}` },
        quantity,
        unitPrice: "5.00",
        vatRate,
        lineTotal: base,
        lineGross: gross ?? null,
      })),
      ...(split === undefined
        ? {}
        : {
            vatBreakdown: split.map(([rate, base, tax]) => ({
              rate: decimal(rate),
              base: decimal(base),
              tax: decimal(tax),
            })),
          }),
      settlement: {
        kind: "immediate",
        tenders: [
          { method: "cash", amount: total, tipAmount: "0", settledAt: clock.now().instant },
        ],
      },
      clock,
    }),
  );
  const rows = await suite.db
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
  return { saleId, lineIds: rows.map((row) => row.id) };
}

async function rectSeriesNext(): Promise<number | undefined> {
  const [series] = await suite.db
    .select({ n: nextInvoiceNumberOf(invoiceSeries.id) })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.id, rectSeriesId));
  return series?.n;
}

interface Draft {
  total: string;
  lines: (Omit<RecordSaleLine, "correctsLineId"> & { corrects?: number })[];
  split: [rate: string, base: string, tax: string][];
  wholeInvoice?: true;
}

function line(
  lineNo: number,
  corrects: number | undefined,
  rate: string,
  base: string,
  gross?: string,
) {
  return {
    lineNo,
    name: `Credit ${lineNo}`,
    descriptions: { "es-ES": `Credit ${lineNo}` },
    quantity: "-1",
    unitPrice: "5.00",
    vatRate: rate,
    lineTotal: base,
    ...(gross === undefined ? {} : { lineGross: gross }),
    corrects,
  };
}

/** A dish added as line 3, naming no invoice line. */
function added(rate: string, base: string, gross: string) {
  return { ...line(3, undefined, rate, base, gross), quantity: "1" };
}

/** `passing` with a 10% dish of 1.00 and 1.10 added beside it, the split at 10% taking it in. */
function besideAdded(d: Draft): void {
  d.lines.push(added("10.00", "1.00", "1.10"));
  d.split[0] = ["10.00", "0.14", "0.01"];
  d.total = "-0.90";
}

/** Replaces the draft with a 10% and a 21% dish of 1.00 added, naming no invoice line. */
function twoAdded(tenPercentTax: string, twentyOnePercentTax: string) {
  return (d: Draft): void =>
    void (
      (d.total = "2.31"),
      (d.lines = [
        added("10.00", "1.00", "1.10"),
        { ...added("21.00", "1.00", "1.21"), lineNo: 4 },
      ]),
      (d.split = [
        ["10.00", "1.00", tenPercentTax],
        ["21.00", "1.00", twentyOnePercentTax],
      ])
    );
}

/** Replaces the draft with a 10% dish of 3.05 added at `gross`, split as 3.05 and 0.30. */
function breadAt(gross: string) {
  return (d: Draft): void =>
    void (
      (d.total = "3.35"),
      (d.lines = [added("10.00", "3.05", gross)]),
      (d.split = [["10.00", "3.05", "0.30"]])
    );
}

/** Slice 1's mixed-rate split: €2 off line 1 (10%) and line 2 (21%). */
function passing(): Draft {
  return {
    total: "-2.00",
    lines: [line(1, 0, "10.00", "-0.86", "-0.95"), line(2, 1, "21.00", "-0.87", "-1.05")],
    split: [
      ["10.00", "-0.86", "-0.09"],
      ["21.00", "-0.87", "-0.18"],
    ],
  };
}

interface Target {
  to?: Invoice;
  correctsSaleId?: SaleId;
  sessionId?: string;
}

/** Files `draft` against `invoice` unless told otherwise; an empty split takes the derived path. */
function file(draft: Draft, target: Target = {}) {
  const to = target.to ?? invoice;
  return withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: target.correctsSaleId ?? to.saleId,
      total: draft.total,
      lines: draft.lines.map(({ corrects, ...rest }) => ({
        ...rest,
        correctsLineId: corrects === undefined ? undefined : to.lineIds[corrects],
      })),
      ...(draft.split.length === 0
        ? {}
        : {
            partialVatBreakdown: draft.split.map(
              ([rate, base, tax]) => ({ rate, base, tax }) as VatBreakdownLine,
            ),
          }),
      ...(draft.wholeInvoice ? { wholeInvoice: true } : {}),
      authz: { sessionId: target.sessionId ?? sessionId },
      clock,
    }),
  );
}

/** Refused with `code`, with nothing handed to the backend and no number taken. */
async function expectRefused(code: string, draft: Draft, target?: Target) {
  const spy = vi.spyOn(backend, "recordCorrection");
  const next = await rectSeriesNext();
  const error = await captureError(() => file(draft, target));
  expect(error).toMatchObject({ code });
  expect(spy).not.toHaveBeenCalled();
  expect(await rectSeriesNext()).toBe(next);
}

// Corrections already filed against the invoice before the case's own.
const EARLIER = {
  // All of line 3's €1.21 (21%), filed exactly.
  line3Whole: () =>
    file({
      total: "-1.21",
      lines: [line(1, 2, "21.00", "-1.00", "-1.21")],
      split: [["21.00", "-1.00", "-0.21"]],
    }),
  // €10.45 at 10% through the derived path, naming no line.
  unnamedAt10: () =>
    file({ total: "-10.45", lines: [line(1, undefined, "10.00", "-9.50")], split: [] }),
  // €1.10 off line 1 through the derived path, with no gross stored.
  line1NoGross: () => file({ total: "-1.10", lines: [line(1, 0, "10.00", "-1.00")], split: [] }),
  // The same, then another €1.10 off line 1 with its gross stored.
  line1NoGrossThenGross: async () => {
    await file({ total: "-1.10", lines: [line(1, 0, "10.00", "-1.00")], split: [] });
    await file({ total: "-1.10", lines: [line(1, 0, "10.00", "-1.00", "-1.10")], split: [] });
  },
};

const UNUSABLE = "sale.correction_history_unusable";

type Case = [
  name: string,
  change: (draft: Draft) => void,
  earlier?: keyof typeof EARLIER,
  code?: typeof UNUSABLE,
];

const at = (draft: Draft, index: number) => draft.lines[index]!;

/** Both 21% lines of `passing` taken from invoice line `second` at one rate. */
const twoAt21 =
  (second: number) =>
  (d: Draft): void =>
    void d.lines.splice(
      1,
      1,
      line(2, 1, "21.00", "-0.41", "-0.50"),
      line(3, second, "21.00", "-0.46", "-0.55"),
    );

const REFUSED: Case[] = [
  ["a total past the cent", (d) => void (d.total = "-2.001")],
  ["a line gross past the cent", (d) => void (at(d, 0).lineGross = "-0.951")],
  ["a tax past the cent", (d) => void (d.split[0]![2] = "-0.091")],
  ["a unit price past the cent", (d) => void (at(d, 0).unitPrice = "5.001")],
  ["a total of zero", (d) => void (d.total = "0.00")],
  ["a positive total", (d) => void (d.total = "2.00")],
  ["a line gross of zero", (d) => void (at(d, 0).lineGross = "0.00")],
  ["a positive line gross", (d) => void (at(d, 0).lineGross = "0.95")],
  ["a positive line base", (d) => void (at(d, 0).lineTotal = "0.86")],
  ["a line base past its gross", (d) => void (at(d, 0).lineTotal = "-0.96")],
  ["a positive group base", (d) => void (d.split[0]![1] = "0.86")],
  ["a positive group tax", (d) => void (d.split[0]![2] = "0.09")],
  ["a rate below zero", (d) => void (d.split[0]![0] = "-1.00")],
  ["a rate above 100", (d) => void (d.split[0]![0] = "100.01")],
  ["a rate past two places", (d) => void (d.split[0]![0] = "10.001")],
  ["a rate that is not a number", (d) => void (d.split[0]![0] = "ten")],
  ["a total that is not the split's sum", (d) => void (d.total = "-2.01")],
  ["a group base that is not its lines'", (d) => void (d.split[1] = ["21.00", "-0.86", "-0.19"])],
  ["a line base that is not its group's", (d) => void (at(d, 1).lineTotal = "-0.86")],
  ["a group gross that is not its lines'", (d) => void (at(d, 1).lineGross = "-1.04")],
  ["a rate given twice", (d) => void d.split.push(["21.00", "-0.87", "-0.18"])],
  ["a rate with no lines", (d) => void d.split.push(["4.00", "0.00", "0.00"])],
  ["lines at a rate the split omits", (d) => void ((d.split = [d.split[1]!]), (d.total = "-1.05"))],
  ["no lines", (d) => void (d.lines = [])],
  [
    "beside an added line, a line naming an invoice line that adds money",
    (d) =>
      void (
        besideAdded(d),
        (at(d, 0).quantity = "1"),
        (at(d, 0).lineTotal = "0.86"),
        (at(d, 0).lineGross = "0.95"),
        (d.split[0] = ["10.00", "1.86", "0.19"]),
        (d.total = "1.00")
      ),
  ],
  [
    "beside an added line, a line naming an invoice line with a quantity of zero",
    (d) => void (besideAdded(d), (at(d, 0).quantity = "0")),
  ],
  [
    "beside an added line, a line naming an invoice line with a positive quantity",
    (d) => void (besideAdded(d), (at(d, 0).quantity = "1")),
  ],
  [
    "beside an added line, a total that is not the split's sum",
    (d) => void (besideAdded(d), (d.total = "-0.89")),
  ],
  ["VAT moved between two rates of added lines, the total unchanged", twoAdded("0.20", "0.11")],
  ["an added line's gross a cent past its split's", breadAt("3.36")],
  ["the same invoice line twice, at another rate", (d) => void (at(d, 1).corrects = 0)],
  ["the same invoice line twice, at its rate", twoAt21(1)],
  ["a duplicate line number", (d) => void (at(d, 1).lineNo = 1)],
  ["a line number of zero", (d) => void (at(d, 0).lineNo = 0)],
  ["a line with no gross", (d) => void delete at(d, 0).lineGross],
  ["a negative unit price", (d) => void (at(d, 0).unitPrice = "-5.00")],
  ["a price quantity of zero", (d) => void (at(d, 0).priceQuantity = "0")],
  ["a negative price quantity", (d) => void (at(d, 0).priceQuantity = "-1")],
  ["a quantity of zero", (d) => void (at(d, 0).quantity = "0")],
  ["a positive quantity", (d) => void (at(d, 0).quantity = "1")],
  ["a quantity past three places", (d) => void (at(d, 0).quantity = "-1.0001")],
  ["the field with wholeInvoice", (d) => void (d.wholeInvoice = true)],
  ["a quantity above the invoice line's", (d) => void (at(d, 0).quantity = "-3")],
  ["a line at a rate its invoice line is not", (d) => void (at(d, 0).corrects = 2)],
  [
    "an invoice line with no stored gross",
    (d) => void (at(d, 1).corrects = 3),
    undefined,
    UNUSABLE,
  ],
  [
    "a base one cent above the rule",
    (d) => void ((d.split[1] = ["21.00", "-0.88", "-0.17"]), (at(d, 1).lineTotal = "-0.88")),
  ],
  [
    "a base one cent below the rule",
    (d) => void ((d.split[1] = ["21.00", "-0.86", "-0.19"]), (at(d, 1).lineTotal = "-0.86")),
  ],
  [
    "a line's running gross past its invoice line's",
    (d) => void (at(d, 1).corrects = 2),
    "line3Whole",
  ],
  [
    "a rate's running gross past the invoice's after an earlier correction named no line there",
    () => undefined,
    "unnamedAt10",
  ],
  [
    "an earlier correction of the line with no stored gross",
    () => undefined,
    "line1NoGross",
    UNUSABLE,
  ],
  [
    "an earlier correction of the line with no stored gross, filed before one with it",
    () => undefined,
    "line1NoGrossThenGross",
    UNUSABLE,
  ],
];

it.each([
  ["the passing split", () => undefined, undefined],
  [
    "after line 3 was wholly corrected, the same cents from line 2, which has room",
    () => undefined,
    "line3Whole",
  ],
  ["two lines at one rate, each naming its own invoice line", twoAt21(2), undefined],
  ["a line naming no invoice line", (d: Draft): void => void delete at(d, 0).corrects, undefined],
  ["beside an added line naming no invoice line", besideAdded, undefined],
  [
    "added lines at two rates, each rate's VAT its gross less its base",
    twoAdded("0.10", "0.21"),
    undefined,
  ],
  ["an added line whose split is its gross less its base", breadAt("3.35"), undefined],
  [
    "beside a negative line naming no invoice line",
    (d: Draft): void =>
      void (
        d.lines.push(line(3, undefined, "10.00", "-1.00", "-1.10")),
        (d.split[0] = ["10.00", "-1.86", "-0.19"]),
        (d.total = "-3.10")
      ),
    undefined,
  ],
  [
    "a total above zero beside an added line at another rate",
    (d: Draft): void =>
      void (
        d.lines.push(added("21.00", "10.00", "12.10")),
        (d.split[1] = ["21.00", "9.13", "1.92"]),
        (d.total = "10.10")
      ),
    undefined,
  ],
  [
    "a 21% split after an earlier correction named no line at 10% only",
    (d: Draft): void =>
      void (
        (d.total = "-1.05"),
        (d.lines = [line(1, 1, "21.00", "-0.87", "-1.05")]),
        (d.split = [["21.00", "-0.87", "-0.18"]])
      ),
    "unnamedAt10",
  ],
] as const)("files %s as given", async (_name, change, earlier) => {
  if (earlier) await EARLIER[earlier]();
  const spy = vi.spyOn(backend, "recordCorrection");
  const draft = passing();
  change(draft);
  await file(draft);
  expect(spy).toHaveBeenCalledOnce();
  expect(spy.mock.calls[0]![1].vatBreakdown).toEqual(
    draft.split.map(([rate, base, tax]) => ({ rate, base, tax })),
  );
});

it.each(REFUSED)("refuses %s before the backend files", async (_name, change, earlier, code) => {
  if (earlier) await EARLIER[earlier]();
  const draft = passing();
  change(draft);
  await expectRefused(code ?? "sale.correction_breakdown_invalid", draft);
});

/** All of the first line's €12.10 at 21%, filed exactly. */
const firstWhole = (): Draft => ({
  total: "-12.10",
  lines: [line(1, 0, "21.00", "-10.00", "-12.10")],
  split: [["21.00", "-10.00", "-2.10"]],
});

it.each([
  ["named no line, files the first", undefined, 0, undefined],
  ["named the first, refuses the first", 0, 0, "sale.correction_breakdown_invalid"],
  ["named the first, files the second", 0, 1, undefined],
] as const)(
  "after a legacy correction of one of two identical €12.10 lines that %s",
  async (_name, earlierNames, takes, code) => {
    const twins = await sell("24.20", [
      ["21.00", "1", "10.00", "12.10"],
      ["21.00", "1", "10.00", "12.10"],
    ]);
    await file(
      { total: "-12.10", lines: [line(1, earlierNames, "21.00", "-10.00", "-12.10")], split: [] },
      { to: twins },
    );
    const draft = firstWhole();
    at(draft, 0).corrects = takes;
    if (code !== undefined) return expectRefused(code, draft, { to: twins });
    const spy = vi.spyOn(backend, "recordCorrection");
    await file(draft, { to: twins });
    expect(spy.mock.calls[0]![1].vatBreakdown).toEqual([
      { rate: "21.00", base: "-10.00", tax: "-2.10" },
    ]);
  },
);

it.each([
  ["no group at the line's rate", [["10.00", "10.00", "2.10"]]],
  [
    "two groups at the line's rate",
    [
      ["21.00", "5.00", "1.05"],
      ["21.00", "5.00", "1.05"],
    ],
  ],
] as const)(
  "refuses a split of an invoice whose stored breakdown has %s",
  async (_name, stored) => {
    const odd = await sell(
      "12.10",
      [["21.00", "1", "10.00", "12.10"]],
      stored.map((group) => [...group]),
    );
    await expectRefused(
      UNUSABLE,
      {
        total: "-1.21",
        lines: [line(1, 0, "21.00", "-1.00", "-1.21")],
        split: [["21.00", "-1.00", "-0.21"]],
      },
      { to: odd },
    );
  },
);

// Two 21% lines of 0.03 that each round up to 0.04, while their group's tax rounds down: 0.07.
it("refuses a rate's gross past the invoice's when each line is within its own", async () => {
  const rounded = await sell("11.07", [
    ["21.00", "1", "0.03", "0.04"],
    ["21.00", "1", "0.03", "0.04"],
    ["10.00", "1", "10.00", "11.00"],
  ]);
  expect(
    (
      await suite.db
        .select({ split: sales.vatBreakdown })
        .from(sales)
        .where(eq(sales.id, rounded.saleId))
    )[0]!.split,
  ).toContainEqual({ rate: "21.00", base: "0.06", tax: "0.01" });
  await expectRefused(
    "sale.correction_breakdown_invalid",
    {
      total: "-0.08",
      lines: [line(1, 0, "21.00", "-0.03", "-0.04"), line(2, 1, "21.00", "-0.04", "-0.04")],
      split: [["21.00", "-0.07", "-0.01"]],
    },
    { to: rounded },
  );
});

it("refuses a rate's running gross past the invoice's after an earlier exact correction", async () => {
  const rounded = await sell("11.07", [
    ["21.00", "1", "0.03", "0.04"],
    ["21.00", "1", "0.03", "0.04"],
    ["10.00", "1", "10.00", "11.00"],
  ]);
  await file(
    {
      total: "-0.04",
      lines: [line(1, 0, "21.00", "-0.03", "-0.04")],
      split: [["21.00", "-0.03", "-0.01"]],
    },
    { to: rounded },
  );
  await expectRefused(
    "sale.correction_breakdown_invalid",
    {
      total: "-0.04",
      lines: [line(1, 1, "21.00", "-0.04", "-0.04")],
      split: [["21.00", "-0.04", "0.00"]],
    },
    { to: rounded },
  );
});

// The invoice charged nothing at 21%; an earlier correction added 1.21 there.
it.each([
  [
    "files a line naming no invoice line that takes all 1.21 off",
    "-1.00",
    "-0.21",
    "-1.21",
    undefined,
  ],
  [
    "refuses a line naming no invoice line that takes 2.42 off",
    "-2.00",
    "-0.42",
    "-2.42",
    "sale.correction_breakdown_invalid",
  ],
] as const)(
  "at a rate an earlier correction added to, %s",
  async (_name, base, tax, gross, code) => {
    const tenOnly = await sell("11.00", [["10.00", "1", "10.00", "11.00"]]);
    await file(
      {
        total: "1.21",
        lines: [added("21.00", "1.00", "1.21")],
        split: [["21.00", "1.00", "0.21"]],
      },
      { to: tenOnly },
    );
    const draft: Draft = {
      total: gross,
      lines: [line(1, undefined, "21.00", base, gross)],
      split: [["21.00", base, tax]],
    };
    if (code !== undefined) return expectRefused(code, draft, { to: tenOnly });
    const spy = vi.spyOn(backend, "recordCorrection");
    await file(draft, { to: tenOnly });
    expect(spy.mock.calls[0]![1].vatBreakdown).toEqual([{ rate: "21.00", base, tax }]);
  },
);

it("answers a session that may not correct with the permission refusal, not the history's", async () => {
  const draft = passing();
  draft.split[1] = ["21.00", "-0.88", "-0.17"];
  at(draft, 1).lineTotal = "-0.88";
  await expectRefused("authorization.not_permitted", draft, { sessionId: staffSessionId });
});

it("refuses a split that disagrees with its own lines before looking for the sale", async () => {
  const draft = passing();
  draft.total = "-2.01";
  await expectRefused("sale.correction_breakdown_invalid", draft, {
    correctsSaleId: "00000000-0000-4000-8000-000000000000" as SaleId,
  });
});

it("files partial refunds of a replaced sale against its replacement, the second seeing the first", async () => {
  const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: invoice.saleId,
      authz: { sessionId },
      clock,
    }),
  );
  const replacement: Invoice = {
    saleId: replacementId,
    lineIds: (
      await suite.db
        .select({ id: saleLines.id })
        .from(saleLines)
        .where(eq(saleLines.saleId, replacementId))
        .orderBy(saleLines.lineNo)
    ).map((row) => row.id),
  };
  // All of the second line's €12.10 at 21%, asked of the original's bill.
  const draft = firstWhole();
  at(draft, 0).corrects = 1;
  const asked = { to: replacement, correctsSaleId: invoice.saleId };
  const spy = vi.spyOn(backend, "recordCorrection");

  const { saleId: refundId } = await file(draft, asked);

  expect(spy.mock.calls[0]![2]).toEqual({
    correctsSaleId: replacementId,
    reason: "article_80",
    rectifiesSaleId: replacementId,
    restatement: {
      replaced: {
        total: "25.52",
        vatBreakdown: [
          { rate: "10.00", base: "10.00", tax: "1.00" },
          { rate: "21.00", base: "12.00", tax: "2.52" },
        ],
      },
      restated: {
        total: "13.42",
        vatBreakdown: [
          { rate: "10.00", base: "10.00", tax: "1.00" },
          { rate: "21.00", base: "2.00", tax: "0.42" },
        ],
      },
    },
  });
  expect(spy.mock.calls[0]![1].vatBreakdown).toEqual([
    { rate: "21.00", base: "-10.00", tax: "-2.10" },
  ]);
  const [refund] = await suite.db
    .select({ correctsSaleId: sales.correctsSaleId })
    .from(sales)
    .where(eq(sales.id, refundId));
  expect(refund!.correctsSaleId).toBe(replacementId);
  spy.mockRestore();
  await expectRefused("sale.correction_breakdown_invalid", draft, asked);
});

describe("an invoice that takes an advance off (example 8)", () => {
  type Stored =
    PartialCorrectionHistory["invoiceLines"] extends ReadonlyMap<string, infer Line> ? Line : never;
  const dish: Stored = {
    vatRate: 1000,
    quantity: 1000,
    unitPrice: 105,
    lineTotal: 95,
    lineGross: 105,
    advanceRole: null,
    deductsSaleId: null,
  };
  // Seven €1.05 dishes at 10% less a €3.00 advance (2.73 + 0.27): the record is 3.92/0.43.
  const lines = new Map<string, Stored>([
    ...Array.from({ length: 7 }, (_, index): [string, Stored] => [`dish-${index}`, dish]),
    [
      "advance",
      {
        vatRate: 1000,
        quantity: 1000,
        unitPrice: -300,
        lineTotal: -273,
        lineGross: -300,
        advanceRole: "deduction",
        deductsSaleId: "advance-sale",
      },
    ],
  ]);
  const history = (
    invoiceLines: ReadonlyMap<string, Stored>,
    invoiceBreakdown = [{ rate: "10.00", base: "3.92", tax: "0.43" }],
  ) => ({ invoiceBreakdown, invoiceLines, earlierBreakdowns: [], earlierLines: [] });
  const take = (...grosses: [dish: number, gross: string][]): RecordSaleLine[] =>
    grosses.map(([index, gross], at) => ({
      ...line(at + 1, undefined, "10.00", "-0.01", gross),
      correctsLineId: `dish-${index}`,
    }));
  const split = (base: string, tax: string): VatBreakdownLine[] => [
    { rate: decimal("10.00"), base: decimal(base), tax: decimal(tax) },
  ];
  const three = take([0, "-1.05"], [1, "-1.05"], [2, "-0.90"]);

  it("checks €3.00 against the meal's figures, -2.72/-0.28, not the rest's -2.73/-0.27", () => {
    expect(() =>
      checkPartialCorrectionHistory(three, split("-2.72", "-0.28"), history(lines), NOT_REOPENED),
    ).not.toThrow();
    expect(() =>
      checkPartialCorrectionHistory(three, split("-2.73", "-0.27"), history(lines), NOT_REOPENED),
    ).toThrow(expect.objectContaining({ code: "sale.correction_breakdown_invalid" }));
  });

  it("refuses a dish the advance already took, from the last line back", () => {
    expect(() =>
      checkPartialCorrectionHistory(
        take([6, "-1.05"]),
        split("-0.95", "-0.10"),
        history(lines),
        NOT_REOPENED,
      ),
    ).toThrow(expect.objectContaining({ code: "sale.correction_breakdown_invalid" }));
    expect(() =>
      checkPartialCorrectionHistory(
        take([4, "-0.16"]),
        split("-0.14", "-0.02"),
        history(lines),
        NOT_REOPENED,
      ),
    ).toThrow(expect.objectContaining({ code: "sale.correction_breakdown_invalid" }));
    expect(() =>
      checkPartialCorrectionHistory(
        take([4, "-0.15"]),
        split("-0.13", "-0.02"),
        history(lines),
        NOT_REOPENED,
      ),
    ).not.toThrow();
  });

  it("cannot read an invoice with no single group at the advance's rate, a dish there with no gross, or an advance with no gross", () => {
    const unusable = expect.objectContaining({ code: "sale.correction_history_unusable" });
    const one = take([0, "-1.05"]);
    expect(() =>
      checkPartialCorrectionHistory(one, split("-0.95", "-0.10"), history(lines, []), NOT_REOPENED),
    ).toThrow(unusable);
    const noGross = new Map([...lines, ["dish-3", { ...dish, lineGross: null }]]);
    expect(() =>
      checkPartialCorrectionHistory(one, split("-0.95", "-0.10"), history(noGross), NOT_REOPENED),
    ).toThrow(unusable);
    const advanceNoGross = new Map([
      ...lines,
      ["advance", { ...lines.get("advance")!, lineGross: null }],
    ]);
    expect(() =>
      checkPartialCorrectionHistory(
        one,
        split("-0.95", "-0.10"),
        history(advanceNoGross),
        NOT_REOPENED,
      ),
    ).toThrow(unusable);
  });

  it("refuses a reversal of an advance stored with no gross, which it cannot check whole", () => {
    const reversal: RecordSaleLine = {
      ...line(1, undefined, "10.00", "2.73", "3.00"),
      unitPrice: "-3.00",
      correctsLineId: "advance",
      advanceRole: "deduction",
      deductsSaleId: "advance-sale",
    };
    expect(() => checkDeductionReversals([reversal], lines, [])).not.toThrow();
    const advanceNoGross = new Map([
      ...lines,
      ["advance", { ...lines.get("advance")!, lineGross: null }],
    ]);
    const atZero = { ...reversal, lineGross: "0.00" };
    expect(() => checkDeductionReversals([atZero], advanceNoGross, [])).toThrow(
      expect.objectContaining({ code: "sale.correction_breakdown_invalid" }),
    );
  });
});

describe("an invoice whose advance's deduction was re-split", () => {
  type Stored =
    PartialCorrectionHistory["invoiceLines"] extends ReadonlyMap<string, infer Line> ? Line : never;
  const plate: Stored = {
    vatRate: 1000,
    quantity: 1000,
    unitPrice: 500,
    lineTotal: 455,
    lineGross: 500,
    advanceRole: null,
    deductsSaleId: null,
  };
  // Twelve €5.00 plates at 10% less a €59.50 advance: the invoice files 0.45/0.05, so
  // its deduction takes 54.15/5.35 off the meal's 54.60/5.40.
  const history: PartialCorrectionHistory = {
    invoiceBreakdown: [{ rate: "10.00", base: "0.45", tax: "0.05" }],
    invoiceLines: new Map<string, Stored>([
      ...Array.from({ length: 12 }, (_, index): [string, Stored] => [`plate-${index}`, plate]),
      [
        "advance",
        {
          vatRate: 1000,
          quantity: 1000,
          unitPrice: -5950,
          lineTotal: -5415,
          lineGross: -5950,
          advanceRole: "deduction",
          deductsSaleId: "advance-sale",
        },
      ],
    ]),
    earlierBreakdowns: [],
    earlierLines: [],
  };
  const cent = (base: string): RecordSaleLine[] => [
    { ...line(1, undefined, "10.00", base, "-0.01"), correctsLineId: "plate-0" },
  ];
  const split = (base: string, tax: string): VatBreakdownLine[] => [
    { rate: decimal("10.00"), base: decimal(base), tax: decimal(tax) },
  ];

  it("checks a cent given back as VAT, within what the deduction left of the meal's base and VAT", () => {
    expect(() =>
      checkPartialCorrectionHistory(cent("0.00"), split("0.00", "-0.01"), history, NOT_REOPENED),
    ).not.toThrow();
    expect(() =>
      checkPartialCorrectionHistory(cent("-0.01"), split("-0.01", "0.00"), history, NOT_REOPENED),
    ).toThrow(expect.objectContaining({ code: "sale.correction_breakdown_invalid" }));
  });
});

describe("an invoice an earlier correction took more base or VAT from than it holds", () => {
  type Stored =
    PartialCorrectionHistory["invoiceLines"] extends ReadonlyMap<string, infer Line> ? Line : never;
  const dish: Stored = {
    vatRate: 2100,
    quantity: 1000,
    unitPrice: 120,
    lineTotal: 99,
    lineGross: 120,
    advanceRole: null,
    deductsSaleId: null,
  };
  // Ten €1.20 dishes at 21%, filed as 9.90/2.10; an earlier correction took €11.99 of them.
  const history = (base: string, tax: string): PartialCorrectionHistory => ({
    invoiceBreakdown: [{ rate: "21.00", base: "9.90", tax: "2.10" }],
    invoiceLines: new Map<string, Stored>(
      Array.from({ length: 10 }, (_, index): [string, Stored] => [`dish-${index}`, dish]),
    ),
    earlierBreakdowns: [[{ rate: "21.00", base, tax }]],
    earlierLines: Array.from({ length: 10 }, (_, index) => ({
      correctsLineId: `dish-${index}`,
      vatRate: 2100,
      lineTotal: -99,
      lineGross: index === 9 ? -119 : -120,
    })),
  });
  const cent = (base: string): RecordSaleLine[] => [
    { ...line(1, undefined, "21.00", base, "-0.01"), correctsLineId: "dish-9" },
  ];
  const split = (base: string, tax: string): VatBreakdownLine[] => [
    { rate: decimal("21.00"), base: decimal(base), tax: decimal(tax) },
  ];
  const unusable = expect.objectContaining({ code: "sale.correction_history_unusable" });

  it("cannot read a history that took 9.91 of base, whichever way the last cent is split", () => {
    const tookBase = history("-9.91", "-2.08");
    for (const [base, tax] of [
      ["0.00", "-0.01"],
      ["-0.01", "0.00"],
      ["0.01", "-0.02"],
    ] as const)
      expect(() =>
        checkPartialCorrectionHistory(cent(base), split(base, tax), tookBase, NOT_REOPENED),
      ).toThrow(unusable);
  });

  it("cannot read such a history for a correction closing a reopened bill either", () => {
    const reopened = { closesReopening: true };
    expect(() =>
      checkPartialCorrectionHistory(
        cent("0.00"),
        split("0.00", "-0.01"),
        history("-9.91", "-2.08"),
        reopened,
      ),
    ).toThrow(unusable);
    expect(() =>
      checkPartialCorrectionHistory(
        cent("-0.10"),
        split("-0.10", "0.09"),
        history("-9.80", "-2.19"),
        reopened,
      ),
    ).toThrow(unusable);
  });

  it("cannot read a history that took 2.19 of VAT, whichever way the last cent is split", () => {
    const tookTax = history("-9.80", "-2.19");
    for (const [base, tax] of [
      ["-0.10", "0.09"],
      ["0.00", "-0.01"],
      ["-0.01", "0.00"],
    ] as const)
      expect(() =>
        checkPartialCorrectionHistory(cent(base), split(base, tax), tookTax, NOT_REOPENED),
      ).toThrow(unusable);
  });
});

describe("an advance's deduction reversed with no dish beside it", () => {
  const check = (closesReopening: boolean) =>
    checkPartialCorrectionBreakdown(
      "22.00",
      [
        {
          lineNo: 1,
          name: "Payment on account",
          descriptions: { es: "Payment on account" },
          quantity: "-1",
          unitPrice: "-20.00",
          vatRate: "10.00",
          lineTotal: "20.00",
          lineGross: "22.00",
          correctsLineId: "deduction",
        },
      ],
      [{ rate: decimal("10.00"), base: decimal("20.00"), tax: decimal("2.00") }],
      false,
      closesReopening,
    );

  it("is accepted from a correction closing a reopened bill", () => {
    expect(check(true)).toEqual([{ rate: "10.00", base: "20.00", tax: "2.00" }]);
  });

  it("is refused from any other correction", () => {
    expect(() => check(false)).toThrow(
      expect.objectContaining({ code: "sale.correction_breakdown_invalid" }),
    );
  });
});
