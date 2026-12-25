import { randomUUID } from "node:crypto";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { deviceOrigin, seriesId as brandSeriesId } from "@waitron/shared";
import type { SaleId, SeriesId } from "@waitron/shared";
import type { CorrectionRequest, Counterparty, SaleForFiscalRecord } from "@waitron/fiscal";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import {
  CORE_MIGRATIONS,
  invoiceSeries,
  nextInvoiceNumberOf,
  saleLines,
  sales,
  taxpayer,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { recordCorrection, type RecordCorrectionInput } from "./record-correction.js";
import { recordSale } from "./record-sale.js";
import {
  cashSale,
  clockAt,
  seedCorrectiveSeries,
  seedTaxpayer,
  type SaleSeat,
} from "../test/fixtures.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
});

/** Keeps what each correction hands the backend. */
class KeepsFilings extends FakeFiscalBackend {
  readonly filed: { sale: SaleForFiscalRecord; request: CorrectionRequest }[] = [];

  override recordCorrection(
    tx: Transaction,
    sale: SaleForFiscalRecord,
    request: CorrectionRequest,
  ) {
    this.filed.push({ sale, request });
    return super.recordCorrection(tx, sale, request);
  }
}

const ANA: Counterparty = { taxId: "12345678Z", legalName: "Ana Garcia", countryCode: "ES" };
const ADDRESS = "2 Main Street, 28013 Madrid, Spain";

let backend: KeepsFilings;
let seat: SaleSeat;
let personId: string;
let fullSeriesId: SeriesId;
let fullRectSeriesId: SeriesId;

beforeEach(async () => {
  backend = new KeepsFilings(suite.db);
  const { deviceId, nodeId, seriesId } = await seedTaxpayer(suite.db);
  const correctiveSeriesId = await seedCorrectiveSeries(suite.db, nodeId);
  const [full, fullRect] = await suite.db
    .insert(invoiceSeries)
    .values([
      { nodeId, code: "F", purpose: "full" },
      { nodeId, code: "FR", purpose: "full_corrective" },
    ])
    .returning({ id: invoiceSeries.id });
  fullSeriesId = brandSeriesId(full!.id);
  fullRectSeriesId = brandSeriesId(fullRect!.id);
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
  const [person] = await seedPersons(suite.db, {
    displayName: "Supervisor",
    pinHash: hashPin("1234"),
    role: "supervisor",
  });
  personId = person!.id;
  const session = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId, personId, pin: "1234" }),
  );
  const clock = clockAt("2026-03-01T13:05:00+01:00", 60);
  seat = {
    db: suite.db,
    backend,
    deviceId,
    nodeId,
    seriesId,
    correctiveSeriesId,
    sessionId: session.id,
    saleClock: clock,
    refundClock: clock,
  };
});

function row(name: string, quantity: string, base: string, gross: string, corrects?: string) {
  return {
    lineNo: 1,
    name,
    descriptions: { "es-ES": name },
    quantity,
    unitPrice: base.replace("-", ""),
    vatRate: "10.00",
    lineTotal: base,
    lineGross: gross,
    ...(corrects !== undefined && { correctsLineId: corrects }),
  };
}

/** A 25.95 bill at 10%, 23.59 and 2.36, as a receipt or a full invoice naming Ana. */
async function bill(full = false): Promise<SaleId> {
  const { saleId } = await withTransaction(suite.db, async (tx) => {
    await backend.registerNode(tx, seat.nodeId);
    return recordSale(tx, backend, {
      ...cashSale(seat, [row("Dinner", "1", "23.59", "25.95")], "25.95"),
      ...(full && { seriesId: fullSeriesId, counterparty: ANA, recipientAddress: ADDRESS }),
    });
  });
  return saleId;
}

function correct(correctsSaleId: SaleId, input: Partial<RecordCorrectionInput>) {
  return withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      operationDescription: "Sale on premises",
      origin: deviceOrigin(seat.deviceId),
      nodeId: seat.nodeId,
      seriesId: input.fullInvoice ? fullRectSeriesId : seat.correctiveSeriesId,
      correctsSaleId,
      total: "0.00",
      lines: [],
      authz: { sessionId: seat.sessionId },
      clock: seat.refundClock,
      ...input,
    }),
  );
}

type Options = Partial<Pick<RecordCorrectionInput, "fullInvoice" | "reason" | "authz">>;

/** `gross` and its `base`, both below zero, off the bill's one row. */
async function takeOff(billId: SaleId, gross: string, base: string, options: Options = {}) {
  const [dinner] = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, billId));
  const lines = [row("Dinner", "-1", base, gross, dinner!.id)];
  return (await correct(billId, { total: gross, lines, ...options })).saleId;
}

/** 11.00 added to the bill, then 33.00 taken off it, neither naming its row. */
async function addThenTakeMore(billId: SaleId, options: Options = {}) {
  const added = await correct(billId, {
    total: "11.00",
    lines: [row("Cake", "1", "10.00", "11.00")],
    ...options,
  });
  await correct(billId, {
    total: "-33.00",
    lines: [row("Discount", "-1", "-30.00", "-33.00")],
    ...options,
  });
  return added.saleId;
}

async function repeat(refused: SaleId, options: Options = {}) {
  const { correctsSaleId } = await stored(refused);
  return (await correct(correctsSaleId as SaleId, { repeats: refused, ...options })).saleId;
}

async function stored(saleId: SaleId) {
  const [sale] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
  return sale!;
}

const figures = (total: string, base: string, tax: string) => ({
  total,
  vatBreakdown: [{ rate: "10.00", base, tax }],
});
const TEN_BACK = figures("-10.00", "-9.09", "-0.91");
const ELEVEN_MORE = figures("11.00", "10.00", "1.00");
const NOTHING_RESTATED = { restatesSaleId: null, restatedTotal: null, restatedVatBreakdown: null };

describe("recordCorrection — a refused correction issued again", () => {
  it("restates the bill as it stands, replacing it without the refused change, and stores no change", async () => {
    const billId = await bill();
    const refused = await takeOff(billId, "-10.00", "-9.09");

    const again = await repeat(refused);

    expect(await stored(again)).toMatchObject({
      total: 0,
      vatBreakdown: [],
      correctsSaleId: billId,
      repeatsSaleId: refused,
      restatesSaleId: refused,
      restatedTotal: 1595,
      restatedVatBreakdown: [{ rate: "10.00", base: "14.50", tax: "1.45" }],
      authorizedBy: personId,
    });
    expect(backend.filed.at(-1)).toMatchObject({ sale: TEN_BACK });
    expect(backend.filed.at(-1)!.request).toEqual({
      correctsSaleId: billId,
      reason: "article_80",
      rectifiesSaleId: refused,
      repeats: refused,
      restatement: {
        replaced: figures("25.95", "23.59", "2.36"),
        restated: figures("15.95", "14.50", "1.45"),
      },
    });
  });

  it.each([
    ["receipt", {}],
    ["full invoice", { fullInvoice: true, reason: "other" }],
  ] as const)(
    "files only the change when the amount it replaces would be below zero, on a %s",
    async (_, options) => {
      const billId = await bill("fullInvoice" in options);
      const refused = await addThenTakeMore(billId, options);
      expect(backend.filed.at(-1)!.request).toMatchObject({
        restatement: { restated: { total: "3.95" } },
      });

      const again = await repeat(refused, options);

      expect(await stored(again)).toMatchObject({
        total: 0,
        repeatsSaleId: refused,
        supplyDay: null,
        ...NOTHING_RESTATED,
      });
      expect(backend.filed.at(-1)).toMatchObject({ sale: ELEVEN_MORE });
      expect(backend.filed.at(-1)!.request).toEqual({
        correctsSaleId: billId,
        reason: "reason" in options ? options.reason : "article_80",
        rectifiesSaleId: refused,
        repeats: refused,
      });
    },
  );

  it("refuses to issue one again twice, taking no number, but issues the new one again with the first change", async () => {
    const billId = await bill();
    const refused = await takeOff(billId, "-10.00", "-9.09");
    const again = await repeat(refused);
    const nextNumber = async () =>
      (
        await suite.db
          .select({ next: nextInvoiceNumberOf(invoiceSeries.id) })
          .from(invoiceSeries)
          .where(eq(invoiceSeries.id, seat.correctiveSeriesId))
      )[0]!.next;
    const before = await nextNumber();

    await expect(repeat(refused)).rejects.toMatchObject({
      code: "sale.replacement_not_first",
      params: { saleId: refused },
    });
    expect(await nextNumber()).toBe(before);

    const third = await repeat(again);
    expect(await stored(third)).toMatchObject({ repeatsSaleId: again, restatedTotal: 1595 });
    expect(backend.filed.at(-1)).toMatchObject({
      sale: TEN_BACK,
      request: { rectifiesSaleId: again, restatement: { replaced: { total: "25.95" } } },
    });
  });

  it("refuses to issue again a correction it does not hold", async () => {
    const billId = await bill();
    const missing = "00000000-0000-4000-8000-000000000000" as SaleId;

    await expect(correct(billId, { repeats: missing })).rejects.toMatchObject({
      code: "sale.not_found",
      params: { saleId: missing },
    });
  });

  it("files for whoever authorised the refused one, with nobody signed in", async () => {
    const billId = await bill();
    const refused = await takeOff(billId, "-10.00", "-9.09");

    const again = await repeat(refused, { authz: { asFirstAuthorised: true } });

    expect(await stored(again)).toMatchObject({ repeatsSaleId: refused, authorizedBy: personId });
  });

  it("asks for a sign-in when nobody's name is on the refused one, or none is issued again", async () => {
    const billId = await bill();
    const named = await stored(await takeOff(billId, "-10.00", "-9.09"));
    const unnamed = randomUUID() as SaleId;
    await suite.db.insert(sales).values({
      ...named,
      id: unnamed,
      invoiceNumber: 99,
      restatesSaleId: named.id,
      authorizedBy: null,
    });
    const before = await suite.db.select().from(sales);

    const authz = { asFirstAuthorised: true } as const;
    for (const attempt of [
      () => repeat(unnamed, { authz }),
      () => correct(billId, { authz, total: "-1.10", lines: [row("Tea", "-1", "-1.00", "-1.10")] }),
    ])
      await expect(attempt()).rejects.toMatchObject({
        code: "authorization.not_permitted",
        params: { permission: "sale.rectify" },
      });
    expect(await suite.db.select().from(sales)).toEqual(before);
  });
});
