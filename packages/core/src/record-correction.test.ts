import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AppError,
  decimal,
  seriesId as brandSeriesId,
  deviceOrigin,
  jobOrigin,
} from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type {
  CorrectionRequest,
  Counterparty,
  FiscalBackend,
  SaleForFiscalRecord,
  TrustedClock,
} from "@waitron/fiscal";
import {
  statementChunks,
  CORE_MIGRATIONS,
  captureError,
  incidents,
  invoiceSeries,
  saleLines,
  sales,
  taxpayer,
  withTransaction,
  nextInvoiceNumberOf,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { recordCorrection } from "./record-correction.js";
import { recordCustomerCorrection } from "./record-customer-correction.js";
import type { RecordCorrectionInput } from "./record-correction.js";
import { recordSale } from "./record-sale.js";
import { recordReplacement } from "./record-replacement.js";
import type { RecordSaleInput, RecordSaleLine } from "./record-sale.js";
import { recordVoid } from "./record-void.js";
import { seedBareSale, seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";
import { seedReceiptCorrectionByDifferences } from "../test/seeded-corrections.js";
import { seedDevice, withInvoiceNumberCollision } from "@waitron/db/testing/seed.js";

let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId; // the ordinary (purpose='standard') series seedTaxpayer creates
let rectSeriesId: SeriesId; // a purpose='corrective' series on the same node
// `supervisorId` holds `sale.rectify`, so `supervisorSessionId` authorizes every green-path
// correction; `staffId` holds no `sale.rectify`; `managerId` is the second person whose PIN unlocks
// an override, and also holds `sale.void`, so `managerSessionId` authorizes the one precondition
// void.
let supervisorId: string;
let managerId: string;
let supervisorSessionId: string;
let managerSessionId: string;
let staffSessionId: string;

const suite = useVenueDb({
  // `authorize` reads identity's tables.
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId } = await seedTaxpayer(suite.db));
  rectSeriesId = await seedCorrectiveSeries(suite.db, nodeId);
  supervisorId = await seedPerson("supervisor");
  managerId = await seedPerson("manager");
  const staffId = await seedPerson("staff");
  supervisorSessionId = await openSession(supervisorId);
  managerSessionId = await openSession(managerId);
  staffSessionId = await openSession(staffId);
});

/** A person of `role` whose PIN is "1234". The role keeps the display names distinct. */
async function seedPerson(role: "staff" | "supervisor" | "manager" | "admin"): Promise<string> {
  const [row] = await seedPersons(suite.db, {
    displayName: `P ${role}`,
    pinHash: hashPin("1234"),
    role,
  });
  return row!.id;
}

/** Opens a shift session for `personId` at this taxpayer's till and returns its id. */
async function openSession(personId: string): Promise<string> {
  const deviceId = (await seedDevice(suite.db, {})).deviceId;
  const session = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId, personId, pin: "1234" }),
  );
  return session.id;
}

const BASE = new Date("2026-03-01T13:05:00+01:00");

/** A `TrustedClock` from `now()` alone; nothing under test calls anything else on it. */
function fixedClock(now: TrustedClock["now"]): TrustedClock {
  return {
    now,
    anchor: () => {
      throw new Error("fixedClock: anchor() is not used by recordSale/recordCorrection");
    },
    currentAnchor: () => null,
  };
}

const steadyClock: TrustedClock = fixedClock(() => ({
  instant: BASE,
  offsetMinutes: 60,
  confident: true,
  confidence: "anchored",
  anchorAgeSeconds: 0,
}));

/** The ordinary sale, settled immediately, so "the corrective is unsettled" is not vacuous. */
function saleInput(overrides: Partial<RecordSaleInput> = {}): RecordSaleInput {
  return {
    operationDescription: "Venta en establecimiento",
    origin: deviceOrigin(deviceId),
    nodeId,
    seriesId,
    locale: "es-ES",
    invoiceLocales: ["es-ES", "ca-ES"],
    total: "14.41",
    lines: [
      {
        lineNo: 1,
        name: "Coffee",
        descriptions: { "es-ES": "Coffee" },
        quantity: "2",
        unitPrice: "5.00",
        vatRate: "21.00",
        lineTotal: "10.00",
      },
      {
        lineNo: 2,
        name: "Water",
        descriptions: { "es-ES": "Water" },
        quantity: "1",
        unitPrice: "2.10",
        vatRate: "10.00",
        lineTotal: "2.10",
      },
    ],
    settlement: {
      kind: "immediate",
      tenders: [{ method: "card", amount: "16.31", tipAmount: "1.90", settledAt: BASE }],
    },
    clock: steadyClock,
    ...overrides,
  };
}

/** A full reversal of the €14.41 sale: negative total and negative delta lines, drawn from the
 * corrective series. The locale list is inherited from the original, not supplied. */
function correctionInput(
  correctsSaleId: SaleId,
  overrides: Partial<RecordCorrectionInput> = {},
): RecordCorrectionInput {
  return {
    operationDescription: "Venta en establecimiento",
    origin: deviceOrigin(deviceId),
    nodeId,
    seriesId: rectSeriesId,
    correctsSaleId,
    total: "-14.41",
    lines: [
      {
        lineNo: 1,
        name: "Coffee",
        descriptions: { "es-ES": "Coffee" },
        quantity: "-2",
        unitPrice: "5.00",
        vatRate: "21.00",
        lineTotal: "-10.00",
      },
      {
        lineNo: 2,
        name: "Water",
        descriptions: { "es-ES": "Water" },
        quantity: "-1",
        unitPrice: "2.10",
        vatRate: "10.00",
        lineTotal: "-2.10",
      },
    ],
    clock: steadyClock,
    // The supervisor holds `sale.rectify`, so green-path corrections authorize on the operator's
    // own role.
    authz: { sessionId: supervisorSessionId },
    ...overrides,
  };
}

/** A one-line credit: `base` plus its tax at `vatRate`, rounded to the cent, is `total`'s magnitude. */
function credit(base: string, total: string, vatRate = "21.00"): Partial<RecordCorrectionInput> {
  return {
    total,
    lines: [
      {
        lineNo: 1,
        name: "Discount",
        descriptions: { "es-ES": "Descuento" },
        quantity: "-1",
        unitPrice: base,
        vatRate,
        lineTotal: `-${base}`,
      },
    ],
  };
}

/** Records an original sale in one transaction, on a node registered with the backend. */
async function sell(backend: FiscalBackend, overrides: Partial<RecordSaleInput> = {}) {
  return withTransaction(suite.db, async (tx) => {
    await backend.registerNode(tx, nodeId);
    return recordSale(tx, backend, saleInput(overrides));
  });
}

async function correct(
  backend: FiscalBackend,
  correctsSaleId: SaleId,
  overrides: Partial<RecordCorrectionInput> = {},
) {
  return withTransaction(suite.db, async (tx) => {
    return recordCorrection(tx, backend, correctionInput(correctsSaleId, overrides));
  });
}

/** Counts every row in `table`; the suite helper empties the tables between tests. */
async function countRows(table: string): Promise<number> {
  const result = await suite.db.execute<{ n: number }>(
    sql`select count(*) as n from ${sql.raw(table)}`,
  );
  return result.rows[0]!.n;
}

/** Rows for one sale: the original, settled by `sell`, has tenders and a settlement of its own. */
async function countForSale(table: string, saleId: SaleId): Promise<number> {
  const result = await suite.db.execute<{ n: number }>(
    sql`select count(*) as n from ${sql.raw(table)} where sale_id = ${saleId}`,
  );
  return result.rows[0]!.n;
}

/** How many corrective sales point at `originalId`; a refused correction leaves it at zero. */
async function countCorrectives(originalId: SaleId): Promise<number> {
  const result = await suite.db.execute<{ n: number }>(
    sql`select count(*) as n from sales where corrects_sale_id = ${originalId}`,
  );
  return result.rows[0]!.n;
}

async function rectSeriesNext(): Promise<number | undefined> {
  const [series] = await suite.db
    .select({ n: nextInvoiceNumberOf(invoiceSeries.id) })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.id, rectSeriesId));
  return series?.n;
}

describe("recordCorrection — the corrective's origin", () => {
  async function storedOrigin(id: SaleId) {
    const result = await suite.db.execute<{ source: string; device_id: string | null }>(
      sql`select source, device_id from sales where id = ${id}`,
    );
    return result.rows[0];
  }

  it("stores the device it was issued on", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: original } = await sell(backend);
    const { saleId } = await correct(backend, original, { origin: deviceOrigin(deviceId) });
    expect(await storedOrigin(saleId)).toEqual({ source: "device", device_id: deviceId });
  });

  it("stores a demo seed corrective with no device", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: original } = await sell(backend);
    const { saleId } = await correct(backend, original, { origin: jobOrigin("demo_seed") });
    expect(await storedOrigin(saleId)).toEqual({ source: "demo_seed", device_id: null });
  });

  it.each(["Deli meals", "Terrace drinks", ""])(
    "files the supplied operation description %j without venue fallback",
    async (operationDescription) => {
      const fake = new FakeFiscalBackend(suite.db);
      const { saleId: original } = await sell(fake);
      const seen: string[] = [];
      const backend: FiscalBackend = Object.assign(Object.create(fake) as FakeFiscalBackend, {
        recordCorrection: (
          tx: Transaction,
          sale: SaleForFiscalRecord,
          extra: Parameters<FiscalBackend["recordCorrection"]>[2],
        ) => {
          seen.push(sale.descriptionOfOperation);
          return fake.recordCorrection(tx, sale, extra);
        },
      });
      await correct(backend, original, { operationDescription });
      expect(seen).toEqual([operationDescription]);
    },
  );

  it("hands the origin to the fiscal backend", async () => {
    const fake = new FakeFiscalBackend(suite.db);
    const { saleId: original } = await sell(fake);
    const seen: SaleForFiscalRecord[] = [];
    const backend: FiscalBackend = Object.assign(Object.create(fake) as FakeFiscalBackend, {
      recordCorrection: (
        tx: Transaction,
        sale: SaleForFiscalRecord,
        extra: Parameters<FiscalBackend["recordCorrection"]>[2],
      ) => {
        seen.push(sale);
        return fake.recordCorrection(tx, sale, extra);
      },
    });
    await correct(backend, original, { origin: jobOrigin("readiness_test") });
    expect(seen.map((sale) => sale.origin)).toEqual([jobOrigin("readiness_test")]);
  });
});

describe("recordCorrection — series purpose guard", () => {
  it("rejects an ordinary (standard) series: a correction must draw a corrective number", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    await expect(correct(backend, saleId, { seriesId })).rejects.toMatchObject({
      code: "sale.series_wrong_purpose",
      params: { seriesId, expected: "corrective", actual: "standard" },
    });
  });

  it("rejects a RETIRED series: a restored box must never number from the series it was restored with", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    const retiredAt = new Date("2026-09-06T10:00:00.000Z");
    await suite.db
      .update(invoiceSeries)
      .set({ retiredAt })
      .where(eq(invoiceSeries.id, rectSeriesId));
    await expect(correct(backend, saleId)).rejects.toMatchObject({
      code: "sale.series_retired",
      params: { seriesId: rectSeriesId, retiredAt: retiredAt.toISOString() },
    });
  });

  it("rejects a series that does not exist", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    await expect(
      correct(backend, saleId, {
        seriesId: brandSeriesId("00000000-0000-4000-8000-000000000000"),
      }),
    ).rejects.toMatchObject({ code: "sale.series_not_found" });
  });

  it("rejects a corrective series belonging to another node", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    const other = await seedTaxpayer(suite.db);
    const otherRect = await seedCorrectiveSeries(suite.db, other.nodeId, "R2");
    await expect(correct(backend, saleId, { seriesId: otherRect })).rejects.toMatchObject({
      code: "sale.series_wrong_node",
      params: { seriesId: otherRect, expected: other.nodeId, actual: nodeId },
    });
  });
});

describe("recordCorrection — numbering", () => {
  it("refuses with sale.number_reused when insertion encounters a duplicate number", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    await seedBareSale(
      suite.db,
      { deviceId, nodeId, seriesId: rectSeriesId },
      { invoiceNumber: 1 },
    );
    const recordsBefore = (await backend.recordsFor(nodeId)).length;

    const error = await withInvoiceNumberCollision(suite.db, () =>
      captureError(() => correct(backend, saleId)),
    );

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: "sale.number_reused",
      params: { seriesId: rectSeriesId, invoiceNumber: 2 },
    });
    expect(await countRows("sales")).toBe(2);
    expect(await countCorrectives(saleId)).toBe(0);
    expect((await backend.recordsFor(nodeId)).length).toBe(recordsBefore);
    expect(await rectSeriesNext()).toBe(2);
  });
});

describe("recordCorrection — the sale being corrected", () => {
  it("rejects a correction of a sale that does not exist", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    await expect(
      correct(backend, "00000000-0000-4000-8000-000000000000" as SaleId),
    ).rejects.toMatchObject({ code: "sale.not_found" });
  });

  it("rejects a correction when the original was never fiscally recorded", async () => {
    // The original exists in `sales` but has no fiscal record, so the fake backend refuses with
    // `fiscal.sale_not_recorded`.
    const backend = new FakeFiscalBackend(suite.db);
    // At 14.41, the default correction takes it to zero, so it files by differences.
    const bareOriginal = await seedBareSale(
      suite.db,
      { deviceId, nodeId, seriesId },
      { total: "14.41" },
    );
    await expect(correct(backend, bareOriginal)).rejects.toMatchObject({
      code: "fiscal.sale_not_recorded",
      params: { saleId: bareOriginal },
    });
  });

  it("refuses to correct a voided sale (a voided sale is corrected by nothing)", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    await withTransaction(suite.db, async (tx) => {
      await recordVoid(tx, backend, saleId, "Wrong table", { sessionId: managerSessionId }, nodeId);
    });
    await expect(correct(backend, saleId)).rejects.toMatchObject({
      code: "sale.voided",
      params: { saleId },
    });
  });
});

describe("recordCorrection — the corrective sale", () => {
  /** Keeps the VAT breakdown each correction hands the backend. */
  class FilesBreakdownsBackend extends FakeFiscalBackend {
    readonly filed: SaleForFiscalRecord["vatBreakdown"][] = [];

    override recordCorrection(
      tx: Transaction,
      sale: SaleForFiscalRecord,
      correction: CorrectionRequest,
    ) {
      this.filed.push(sale.vatBreakdown);
      return super.recordCorrection(tx, sale, correction);
    }
  }

  it("records a negative-total corrective sale linked to the original, in state recorded", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId: correctiveId } = await correct(backend, originalId);

    // Read straight off `sales`, so the total is a count of whole cents: -1441 is -14.41.
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(row?.total).toBe(-1441);
    expect(row?.correctsSaleId).toBe(originalId);
    expect(row?.fiscalState).toBe("recorded");
    expect(row?.locale).toBe("es-ES");
    expect(row?.invoiceLocales).toEqual(["es-ES", "ca-ES"]);
  });

  it("writes the backend's own id into sales.fiscal_backend", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId: correctiveId } = await correct(backend, originalId);

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(backend.id).toBe("fake");
    expect(row?.fiscalBackend).toBe(backend.id);
  });

  it("allocates the corrective number from the corrective series", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId: correctiveId } = await correct(backend, originalId);

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(row?.seriesId).toBe(rectSeriesId);
    expect(row?.invoiceNumber).toBe(1);
    const [series] = await suite.db
      .select({ n: nextInvoiceNumberOf(invoiceSeries.id) })
      .from(invoiceSeries)
      .where(eq(invoiceSeries.id, rectSeriesId));
    expect(series?.n).toBe(2); // advanced past the number just allocated
  });

  it("records the negative delta lines against the corrective sale", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId: correctiveId } = await correct(backend, originalId);

    const lines = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, correctiveId));
    expect(lines).toHaveLength(2);
    // Whole cents off the table, and a numeric sort: the default one orders numbers as text.
    expect(lines.map((l) => l.lineTotal).sort((x, y) => x - y)).toEqual([-1000, -210]);
  });

  it("asks the backend for a correction record referencing the original", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId: correctiveId } = await correct(backend, originalId);

    const records = await backend.recordsFor(nodeId);
    expect(records.map((r) => r.kind)).toEqual(["sale", "correction"]);
    const correction = records[1];
    expect(correction?.saleId).toBe(correctiveId);
    expect(correction?.total).toBe("-14.41");
  });

  it("hands the backend the cent amounts the rows store, not the amounts as typed", async () => {
    const backend = new FilesBreakdownsBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    // -0.055 is stored as -0.06 and the -0.045 line as -0.05, whose 10% is -0.005, rounded -0.01.
    const { saleId: correctiveId } = await correct(
      backend,
      originalId,
      credit("0.045", "-0.055", "10.00"),
    );

    // Restated: 14.41 less the stored 0.06.
    expect((await backend.recordsFor(nodeId))[1]?.total).toBe("14.35");
    const breakdown = [{ rate: "10.00", base: "-0.05", tax: "-0.01" }];
    expect(backend.filed[0]).toEqual(breakdown);
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(row?.total).toBe(-6);
    expect(row?.vatBreakdown).toEqual(breakdown);
  });

  it("refuses a breakdown that no longer sums to the total once each line is rounded to the cent, writing nothing", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const discount = credit("0.005", "-0.01", "0.00").lines![0]!;

    // Each -0.005 is stored as -0.01: the lines hold -0.02 against a total of -0.01. Caught inside
    // the transaction, so the transaction commits whatever was written before the refusal.
    await withTransaction(suite.db, async (tx) => {
      await expect(
        recordCorrection(
          tx,
          backend,
          correctionInput(originalId, {
            total: "-0.01",
            lines: [discount, { ...discount, lineNo: 2 }],
          }),
        ),
      ).rejects.toMatchObject({
        code: "sale.total_mismatch",
        params: { declaredTotal: "-0.01", breakdownTotal: "-0.02" },
      });
    });

    expect(await countRows("sales")).toBe(1); // the original alone
    expect((await backend.recordsFor(nodeId)).map((r) => r.kind)).toEqual(["sale"]);
    expect(await rectSeriesNext()).toBe(1);
  });

  it("refuses with sale.correction_breakdown_invalid, before the number, a two-decimal correction whose breakdown does not sum to its total", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    // -1.00 at 21% derives -1.00 - 0.21, against a total of -1.00. No amount is past the cent.
    await expect(correct(backend, originalId, credit("1.00", "-1.00"))).rejects.toMatchObject({
      code: "sale.correction_breakdown_invalid",
      params: {},
    });

    expect(await countRows("sales")).toBe(1);
    expect((await backend.recordsFor(nodeId)).map((r) => r.kind)).toEqual(["sale"]);
    expect(await rectSeriesNext()).toBe(1);
  });
});

describe("recordCorrection — a whole-invoice credit copies the invoice's own VAT split", () => {
  /** Keeps the VAT breakdown each correction hands the backend. */
  class FilesBreakdownsBackend extends FakeFiscalBackend {
    readonly filed: SaleForFiscalRecord["vatBreakdown"][] = [];

    override recordCorrection(
      tx: Transaction,
      sale: SaleForFiscalRecord,
      correction: CorrectionRequest,
    ) {
      this.filed.push(sale.vatBreakdown);
      return super.recordCorrection(tx, sale, correction);
    }
  }

  const mosto = {
    lineNo: 1,
    name: "Mosto",
    descriptions: { "es-ES": "Mosto" },
    quantity: "1",
    unitPrice: "0.45",
    vatRate: "21.00",
    lineTotal: "0.45",
    lineGross: "0.55",
  };

  /** 0.55 at 21% as the menu invoices it, gross minus base: 0.45 + 0.10. Taxing the 0.45 base
   * instead gives 0.09. */
  function sellMosto(backend: FiscalBackend) {
    return sell(backend, {
      total: "0.55",
      lines: [mosto],
      vatBreakdown: [{ rate: decimal("21.00"), base: decimal("0.45"), tax: decimal("0.10") }],
      settlement: {
        kind: "immediate",
        tenders: [{ method: "cash", amount: "0.55", tipAmount: "0.00", settledAt: BASE }],
      },
    });
  }

  function wholeCredit(overrides: Partial<RecordCorrectionInput> = {}) {
    return {
      wholeInvoice: true,
      total: "-0.55",
      lines: [{ ...mosto, quantity: "-1", lineTotal: "-0.45", lineGross: "-0.55" }],
      ...overrides,
    };
  }

  /** The id of the one line `sellMosto` (or a one-line `sell`) stored, for the credit to name. */
  async function soldLineId(saleId: SaleId): Promise<string> {
    const [row] = await suite.db
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId));
    return row!.id;
  }

  /** Runs a correction expected to be refused inside a transaction that then commits, so a number
   * allocated before the refusal would stay allocated. */
  async function expectRefusedUnwritten(
    backend: FakeFiscalBackend,
    originalId: SaleId,
    overrides: Partial<RecordCorrectionInput>,
    refusal: { code: string; params?: Record<string, unknown> },
  ) {
    const correctives = await countCorrectives(originalId);
    const next = await rectSeriesNext();
    const filed = (await backend.recordsFor(nodeId)).map((r) => r.kind);
    await withTransaction(suite.db, async (tx) => {
      await expect(
        recordCorrection(tx, backend, correctionInput(originalId, overrides)),
      ).rejects.toMatchObject(refusal);
    });
    expect(await countCorrectives(originalId)).toBe(correctives);
    expect(await rectSeriesNext()).toBe(next);
    expect((await backend.recordsFor(nodeId)).map((r) => r.kind)).toEqual(filed);
  }

  it("stores and files the invoice's breakdown negated, where the lines would derive another", async () => {
    const backend = new FilesBreakdownsBackend(suite.db);
    const { saleId: originalId } = await sellMosto(backend);
    const [reversed] = wholeCredit().lines;
    const correctsLineId = await soldLineId(originalId);

    const { saleId: correctiveId } = await correct(
      backend,
      originalId,
      wholeCredit({ lines: [{ ...reversed!, correctsLineId }] }),
    );

    const negated = [{ rate: "21.00", base: "-0.45", tax: "-0.10" }];
    expect(backend.filed).toEqual([negated]);
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(row?.vatBreakdown).toEqual(negated);
    expect(row?.total).toBe(-55);
    expect((await backend.recordsFor(nodeId))[1]?.total).toBe("-0.55");
  });

  it("refuses to credit a full invoice before spending a corrective number", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const [fullSeries] = await suite.db
      .insert(invoiceSeries)
      .values({ nodeId, code: "F", purpose: "full" })
      .returning({ id: invoiceSeries.id });
    suite.db.run(
      sql`update taxpayer set taxpayer_domicile = 'Calle Fiscal 8, 28001 Madrid' where id = 1`,
    );
    const { saleId: originalId } = await sell(backend, {
      seriesId: brandSeriesId(fullSeries!.id),
      counterparty: { taxId: "12345678Z", legalName: "Ana García", countryCode: "ES" },
      recipientAddress: "Calle Mayor 2, 28013 Madrid, España",
      total: "0.55",
      lines: [mosto],
      vatBreakdown: [{ rate: decimal("21.00"), base: decimal("0.45"), tax: decimal("0.10") }],
      settlement: {
        kind: "immediate",
        tenders: [{ method: "cash", amount: "0.55", tipAmount: "0.00", settledAt: BASE }],
      },
    });
    const [reversed] = wholeCredit().lines;

    await expectRefusedUnwritten(
      backend,
      originalId,
      wholeCredit({ lines: [{ ...reversed!, correctsLineId: await soldLineId(originalId) }] }),
      { code: "sale.correction_unsupported", params: { saleId: originalId } },
    );
  });

  it("still derives the breakdown from the lines when the whole invoice is not asked for", async () => {
    const backend = new FilesBreakdownsBackend(suite.db);
    const { saleId: originalId } = await sellMosto(backend);

    await correct(backend, originalId, wholeCredit({ wholeInvoice: false }));

    expect(backend.filed).toEqual([[{ rate: "21.00", base: "-0.45", tax: "-0.09" }]]);
  });

  it("refuses a total that is not minus the invoice's, writing nothing and using no number", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellMosto(backend);

    await expectRefusedUnwritten(backend, originalId, wholeCredit({ total: "-0.54" }), {
      code: "sale.correction_not_whole",
      params: { saleId: originalId, invoiceTotal: "0.55", correctionCount: 0, correction: "-0.54" },
    });
  });

  it("refuses minus the original total for an invoice corrected upwards", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellMosto(backend);
    // 0.08 at 21% is 0.10; a raise, so the whole credit would not take the invoice below zero.
    await correct(backend, originalId, {
      total: "0.10",
      lines: [{ ...mosto, unitPrice: "0.08", lineTotal: "0.08", lineGross: "0.10" }],
    });

    await expectRefusedUnwritten(backend, originalId, wholeCredit(), {
      code: "sale.correction_not_whole",
      params: { saleId: originalId, invoiceTotal: "0.55", correctionCount: 1, correction: "-0.55" },
    });
  });

  it("refuses lines whose bases are not the invoice's, rate by rate", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellMosto(backend);
    const [reversed] = wholeCredit().lines;

    await expectRefusedUnwritten(
      backend,
      originalId,
      wholeCredit({
        lines: [
          { ...reversed!, lineTotal: "-0.40" },
          { ...reversed!, lineNo: 2, vatRate: "10.00", lineTotal: "-0.05" },
        ],
      }),
      {
        code: "sale.correction_lines_mismatch",
        params: {
          saleId: originalId,
          rate: "21.00",
          linesBase: "-0.40",
          breakdownBase: "-0.45",
          linesGross: "-0.55",
          breakdownGross: "-0.55",
        },
      },
    );
  });

  it("refuses a line at a rate the invoice's breakdown does not carry", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellMosto(backend);
    const [reversed] = wholeCredit().lines;

    await expectRefusedUnwritten(
      backend,
      originalId,
      wholeCredit({
        lines: [reversed!, { ...reversed!, lineNo: 2, vatRate: "10.00", lineTotal: "-0.01" }],
      }),
      {
        code: "sale.correction_lines_mismatch",
        params: {
          saleId: originalId,
          rate: "10.00",
          linesBase: "-0.01",
          breakdownBase: "0",
          linesGross: "-0.55",
          breakdownGross: "0",
        },
      },
    );
  });

  it.each(["-0.54", "1.00"])(
    "refuses lines whose gross, %s, is not the invoice's base plus tax at their rate",
    async (lineGross) => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: originalId } = await sellMosto(backend);
      const [reversed] = wholeCredit().lines;

      await expectRefusedUnwritten(
        backend,
        originalId,
        wholeCredit({ lines: [{ ...reversed!, lineGross }] }),
        {
          code: "sale.correction_lines_mismatch",
          params: {
            saleId: originalId,
            rate: "21.00",
            linesBase: "-0.45",
            breakdownBase: "-0.45",
            linesGross: lineGross,
            breakdownGross: "-0.55",
          },
        },
      );
    },
  );

  it("refuses a gross stated on some lines of a rate and not others, counting the others as none", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellMosto(backend);
    const [reversed] = wholeCredit().lines;

    await expectRefusedUnwritten(
      backend,
      originalId,
      wholeCredit({
        lines: [
          { ...reversed!, lineTotal: "-0.40", lineGross: "-0.49" },
          { ...reversed!, lineNo: 2, lineTotal: "-0.05", lineGross: null },
        ],
      }),
      {
        code: "sale.correction_lines_mismatch",
        params: {
          saleId: originalId,
          rate: "21.00",
          linesBase: "-0.45",
          breakdownBase: "-0.45",
          linesGross: "-0.49",
          breakdownGross: "-0.55",
        },
      },
    );
  });

  it("credits an invoice whose lines state no gross, comparing their bases alone", async () => {
    const backend = new FilesBreakdownsBackend(suite.db);
    const { saleId: originalId } = await sell(backend, {
      total: "0.55",
      lines: [{ ...mosto, lineGross: null }],
      vatBreakdown: [{ rate: decimal("21.00"), base: decimal("0.45"), tax: decimal("0.10") }],
      settlement: {
        kind: "immediate",
        tenders: [{ method: "cash", amount: "0.55", tipAmount: "0.00", settledAt: BASE }],
      },
    });
    const [reversed] = wholeCredit().lines;
    const correctsLineId = await soldLineId(originalId);

    await correct(
      backend,
      originalId,
      wholeCredit({ lines: [{ ...reversed!, lineGross: null, correctsLineId }] }),
    );

    expect(backend.filed).toEqual([[{ rate: "21.00", base: "-0.45", tax: "-0.10" }]]);
  });

  it.each([
    ["1000000000", "shared.decimal_overflow"],
    ["abc", "shared.invalid_decimal"],
  ])(
    "refuses a line whose quantity %s the converters refuse (overflow, or not a decimal) before a number is allocated",
    async (quantity, code) => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: originalId } = await sellMosto(backend);
      const [reversed] = wholeCredit().lines;

      await expectRefusedUnwritten(
        backend,
        originalId,
        wholeCredit({ lines: [{ ...reversed!, quantity }] }),
        { code, params: { value: quantity } },
      );
    },
  );

  it("refuses to copy an invoice breakdown that does not sum to the invoice's total", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const originalId = await seedBareSale(
      suite.db,
      { deviceId, nodeId, seriesId },
      { total: "0.55", vatBreakdown: [{ rate: "21.00", base: "0.45", tax: "0.09" }] },
    );

    await expectRefusedUnwritten(backend, originalId, wholeCredit(), {
      code: "sale.total_mismatch",
      params: { declaredTotal: "-0.55", breakdownTotal: "-0.54" },
    });
  });
});

describe("recordCorrection — decoupled refund (the corrective is unsettled)", () => {
  it("records no tenders and no settlement for the corrective sale", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId: correctiveId } = await correct(backend, originalId);

    expect(await countForSale("tenders", correctiveId)).toBe(0);
    expect(await countForSale("sale_settlements", correctiveId)).toBe(0);
  });
});

describe("recordCorrection — a sale may be corrected more than once", () => {
  it("allows the same original to be corrected twice, each with its own number", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    // Two partial credits: two full reversals would take the invoice below zero, which
    // `sale.correction_exceeds_total` refuses. 0.83 at 21% is 1.00.
    const partial: Partial<RecordCorrectionInput> = {
      total: "-1.00",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Coffee" },
          quantity: "-1",
          unitPrice: "0.83",
          vatRate: "21.00",
          lineTotal: "-0.83",
        },
      ],
    };
    const first = await correct(backend, originalId, partial);
    const second = await correct(backend, originalId, partial);

    const rows = await suite.db.select().from(sales).where(eq(sales.correctsSaleId, originalId));
    expect(rows.map((r) => r.id).sort()).toEqual([first.saleId, second.saleId].sort());
    const numbers = rows.map((r) => r.invoiceNumber).sort();
    expect(numbers).toEqual([1, 2]);
  });
});

describe("recordCorrection — never below zero", () => {
  /** A correction by differences of 10.00 at 10% (9.09 and 0.91), filed as one before
   * restatements would be: more than the invoice's 2.31 at 10%, which a restatement refuses. */
  function seedCorrectionByDifferences(originalId: SaleId): Promise<SaleId> {
    return seedBareSale(
      suite.db,
      { deviceId, nodeId, seriesId: rectSeriesId },
      {
        total: "-10.00",
        correctsSaleId: originalId,
        vatBreakdown: [{ rate: "10.00", base: "-9.09", tax: "-0.91" }],
      },
    );
  }

  it("refuses a correction one cent larger than the invoice, and writes nothing", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    // 11.92 at 21% is 14.42: one cent more than the 14.41 invoice.
    await expect(correct(backend, originalId, credit("11.92", "-14.42"))).rejects.toMatchObject({
      code: "sale.correction_exceeds_total",
      params: { saleId: originalId, remaining: "14.41", correction: "-14.42" },
    });

    expect(await countCorrectives(originalId)).toBe(0);
    expect(await rectSeriesNext()).toBe(1);
    expect((await backend.recordsFor(nodeId)).map((r) => r.kind)).toEqual(["sale"]);
  });

  it("counts the corrections already recorded against the invoice", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    // 9.09 at 10% is 10.00, leaving 4.41 on the invoice.
    await seedCorrectionByDifferences(originalId);

    // 4.02 at 10% is 4.42.
    await expect(
      correct(backend, originalId, credit("4.02", "-4.42", "10.00")),
    ).rejects.toMatchObject({
      code: "sale.correction_exceeds_total",
      params: { saleId: originalId, remaining: "4.41", correction: "-4.42" },
    });

    expect(await countCorrectives(originalId)).toBe(1);
    expect(await rectSeriesNext()).toBe(2);
  });

  it("records a correction that takes the invoice to exactly zero", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    await seedCorrectionByDifferences(originalId);

    // 4.01 at 10% is 4.41, everything left on the invoice.
    const { saleId: correctiveId } = await correct(
      backend,
      originalId,
      credit("4.01", "-4.41", "10.00"),
    );

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(row?.total).toBe(-441);
    expect(await countCorrectives(originalId)).toBe(2);
  });

  it("still records a correction that raises an invoice already at zero", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    await correct(backend, originalId);

    // 0.83 at 21% is 1.00.
    const { saleId: correctiveId } = await correct(backend, originalId, {
      total: "1.00",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Coffee" },
          quantity: "1",
          unitPrice: "0.83",
          vatRate: "21.00",
          lineTotal: "0.83",
        },
      ],
    });

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(row?.total).toBe(100);
  });

  it("records a correction whose total rounds to exactly what is left on the invoice", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    // -14.414 is stored as -14.41, the whole 14.41 invoice.
    const { saleId: correctiveId } = await correct(backend, originalId, credit("11.91", "-14.414"));

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(row?.total).toBe(-1441);
  });

  it("refuses a correction whose total rounds to one cent more than what is left", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    // -14.415 is stored as -14.42.
    await expect(correct(backend, originalId, credit("11.92", "-14.415"))).rejects.toMatchObject({
      code: "sale.correction_exceeds_total",
      params: { saleId: originalId, remaining: "14.41", correction: "-14.42" },
    });
    expect(await countCorrectives(originalId)).toBe(0);
  });

  it("refuses a correction of a corrective, of either sign, before writing or filing anything", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const { saleId: creditId } = await correct(backend, originalId);
    const filed = vi.spyOn(backend, "recordCorrection");
    const salesCount = async () =>
      (await suite.db.execute<{ n: number }>(sql`select count(*) as n from sales`)).rows[0]!.n;
    const salesBefore = await salesCount();
    const nextBefore = await rectSeriesNext();
    // 0.41 at 21% is 0.50.
    const raise: Partial<RecordCorrectionInput> = {
      total: "0.50",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Coffee" },
          quantity: "1",
          unitPrice: "0.41",
          vatRate: "21.00",
          lineTotal: "0.41",
        },
      ],
    };

    for (const overrides of [raise, credit("0.41", "-0.50")]) {
      // Caught inside the transaction, so the transaction commits and anything written before the
      // refusal would stay.
      await withTransaction(suite.db, async (tx) => {
        await expect(
          recordCorrection(tx, backend, correctionInput(creditId, overrides)),
        ).rejects.toMatchObject({
          code: "sale.correction_not_admitted",
          params: { reason: "not_simplified" },
        });
      });

      expect(await rectSeriesNext()).toBe(nextBefore);
      expect(await salesCount()).toBe(salesBefore);
      expect(await countCorrectives(creditId)).toBe(0);
      expect(filed).not.toHaveBeenCalled();
    }
  });

  it("refuses before allocating a number, even when the caller catches the refusal and commits", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    // Caught inside the transaction, so the transaction commits and anything written before the
    // refusal would stay.
    await withTransaction(suite.db, async (tx) => {
      await expect(
        recordCorrection(tx, backend, correctionInput(originalId, credit("11.92", "-14.42"))),
      ).rejects.toMatchObject({ code: "sale.correction_exceeds_total" });
    });

    expect(await rectSeriesNext()).toBe(1);
    expect(await countCorrectives(originalId)).toBe(0);
  });
});

describe("recordCorrection — authorization", () => {
  it("records the authorizing supervisor on the corrective sale", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId: correctiveId } = await correct(backend, originalId, {
      authz: { sessionId: supervisorSessionId },
    });

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(row?.authorizedBy).toBe(supervisorId);
  });

  it("records the authorizing manager when a staff session corrects under an override", async () => {
    // The staff operator holds no `sale.rectify`; the manager's PIN authorizes, so `authorized_by`
    // names the manager.
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId: correctiveId } = await correct(backend, originalId, {
      authz: { sessionId: staffSessionId, override: { personId: managerId, pin: "1234" } },
    });

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(row?.authorizedBy).toBe(managerId);
  });

  it("refuses a staff session with no override, allocating no number and writing no corrective sale", async () => {
    // A refused correction writes no corrective sale and burns no number: `authorize` runs before
    // `allocateInvoiceNumber`.
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const [before] = await suite.db
      .select({ n: nextInvoiceNumberOf(invoiceSeries.id) })
      .from(invoiceSeries)
      .where(eq(invoiceSeries.id, rectSeriesId));

    await expect(
      correct(backend, originalId, { authz: { sessionId: staffSessionId } }),
    ).rejects.toMatchObject({ code: "authorization.not_permitted" });

    const [after] = await suite.db
      .select({ n: nextInvoiceNumberOf(invoiceSeries.id) })
      .from(invoiceSeries)
      .where(eq(invoiceSeries.id, rectSeriesId));
    expect(after?.n).toBe(before?.n); // no number burned
    expect(await countCorrectives(originalId)).toBe(0);
  });

  it("returns the series guard before the gate — a wrong-purpose series never leaks an authz error", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId } = await sell(backend);
    await expect(
      correct(backend, saleId, { seriesId, authz: { sessionId: staffSessionId } }),
    ).rejects.toMatchObject({ code: "sale.series_wrong_purpose" });
  });

  it("answers an unauthorised session with the permission refusal, not the invoice's amounts", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    // 11.92 at 21% is 14.42, more than the 14.41 invoice.
    await expect(
      correct(backend, originalId, {
        ...credit("11.92", "-14.42"),
        authz: { sessionId: staffSessionId },
      }),
    ).rejects.toMatchObject({ code: "authorization.not_permitted" });
  });
});

describe("recordCorrection — stored-predecessor and clock warnings", () => {
  it("completes the correction when chain verification fails, recording an incident on it", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    backend.breakIntegrity(nodeId, { code: "predecessor-hash-mismatch", params: { sequence: 1 } });

    const { saleId: correctiveId } = await correct(backend, originalId);

    const records = await backend.recordsFor(nodeId);
    expect(records.map((r) => r.kind)).toEqual(["sale", "correction"]);
    const rows = await suite.db.select().from(incidents).where(eq(incidents.saleId, correctiveId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.code).toBe("chain.verification_failed");
    expect(rows[0]?.severity).toBe("error");
  });

  it("records a warning incident when the clock is degraded, and still records the correction", async () => {
    const degraded: TrustedClock = fixedClock(() => ({
      instant: BASE,
      offsetMinutes: 60,
      confident: false,
      confidence: "degraded",
      anchorAgeSeconds: 999,
      warning: new AppError("clock.degraded", { deviceId, anchorAgeSeconds: 999 }),
    }));
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId: correctiveId } = await correct(backend, originalId, { clock: degraded });

    const rows = await suite.db.select().from(incidents).where(eq(incidents.saleId, correctiveId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.code).toBe("clock.degraded");
    expect(rows[0]?.severity).toBe("warning");
    // The correction itself still landed: -1441 cents is -14.41.
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, correctiveId));
    expect(row?.total).toBe(-1441);
  });

  it("records nothing to incidents when verification and the clock are both clean", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    await correct(backend, originalId);

    // The original sale's own recordSale ran clean too.
    expect(await countRows("incidents")).toBe(0);
  });
});

it("persists the frozen options answers and child links on the issued lines", async () => {
  const backend = new FakeFiscalBackend(suite.db);
  const original = await sell(backend);
  // Three different texts per name, so an assertion cannot pass while the wrong one is read.
  const optionSnapshots = [
    {
      listName: { en: "Milk" },
      listCustomerName: { en: "Which milk?" },
      listKitchenName: "MILK",
      labelName: { en: "Oat" },
      labelCustomerName: { en: "Oat milk" },
      labelKitchenName: "OAT",
    },
    {
      listName: { en: "Ice" },
      listCustomerName: { en: "How much ice?" },
      listKitchenName: "ICE",
      labelName: { en: "None" },
      labelCustomerName: { en: "No ice" },
      labelKitchenName: "NOICE",
    },
  ];
  const lines = correctionInput(original.saleId).lines.map((line, index) => ({
    ...line,
    optionSnapshots: index === 0 ? optionSnapshots : [],
    parentLineNo: index === 0 ? null : 1,
    category: "Drinks",
  }));
  const { saleId } = await correct(backend, original.saleId, { lines });
  const saved = await suite.db
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
  expect(saved.map((line) => line.optionSnapshots)).toEqual([optionSnapshots, []]);
  expect(saved[0]!.parentLineId).toBeNull();
  expect(saved[1]!.parentLineId).toBe(saved[0]!.id);
  expect(saved.map((line) => line.category)).toEqual(["Drinks", "Drinks"]);
});

describe("recordCorrection — a corrective line names the invoice line it reverses", () => {
  /** The original sale's line ids, by line number. */
  async function lineIdsOf(saleId: SaleId): Promise<Map<number, string>> {
    const rows = await suite.db
      .select({ id: saleLines.id, lineNo: saleLines.lineNo })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId));
    return new Map(rows.map((row) => [row.lineNo, row.id]));
  }

  async function linksOf(saleId: SaleId): Promise<(string | null)[]> {
    const rows = await suite.db
      .select({ correctsLineId: saleLines.correctsLineId })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId))
      .orderBy(saleLines.lineNo);
    return rows.map((row) => row.correctsLineId);
  }

  it("stores the original line a partial correction's line names", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const coffee = (await lineIdsOf(originalId)).get(1)!;

    const [line] = credit("0.83", "-1.00").lines!;
    const { saleId } = await correct(backend, originalId, {
      total: "-1.00",
      lines: [{ ...line!, correctsLineId: coffee }],
    });

    expect(await linksOf(saleId)).toEqual([coffee]);
  });

  it("stores each original line a whole-invoice credit's lines name", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const ids = await lineIdsOf(originalId);

    const lines = correctionInput(originalId).lines.map((line) => ({
      ...line,
      correctsLineId: ids.get(line.lineNo)!,
    }));
    const { saleId } = await correct(backend, originalId, { wholeInvoice: true, lines });

    expect(await linksOf(saleId)).toEqual([ids.get(1), ids.get(2)]);
  });

  it("stores no link on a partial correction's line that names none", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    const { saleId } = await correct(backend, originalId);

    expect(await linksOf(saleId)).toEqual([null, null]);
  });

  it.each([false, true])(
    "refuses a line naming a line of another invoice, writing nothing (whole invoice: %s)",
    async (wholeInvoice) => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: originalId } = await sell(backend);
      const { saleId: otherId } = await sell(backend);
      const elsewhere = (await lineIdsOf(otherId)).get(2)!;
      const ids = await lineIdsOf(originalId);
      const lines = correctionInput(originalId).lines.map((line) => ({
        ...line,
        correctsLineId: line.lineNo === 2 ? elsewhere : ids.get(line.lineNo)!,
      }));
      const next = await rectSeriesNext();
      const filed = (await backend.recordsFor(nodeId)).length;

      await withTransaction(suite.db, async (tx) => {
        await expect(
          recordCorrection(tx, backend, correctionInput(originalId, { wholeInvoice, lines })),
        ).rejects.toMatchObject({
          code: "sale.correction_line_not_on_invoice",
          params: { saleId: originalId, lineNo: 2, correctsLineId: elsewhere },
        });
      });

      expect(await countCorrectives(originalId)).toBe(0);
      expect(await rectSeriesNext()).toBe(next);
      expect((await backend.recordsFor(nodeId)).length).toBe(filed);
      expect(await countRows("sale_lines")).toBe(4);
    },
  );

  it("answers an unauthorised session with the permission refusal, not what is on the invoice", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const { saleId: otherId } = await sell(backend);
    const elsewhere = (await lineIdsOf(otherId)).get(2)!;
    const lines = correctionInput(originalId).lines.map((line) => ({
      ...line,
      correctsLineId: elsewhere,
    }));

    await expect(
      correct(backend, originalId, { lines, authz: { sessionId: staffSessionId } }),
    ).rejects.toMatchObject({ code: "authorization.not_permitted" });
  });
});

describe("recordCorrection — a whole-invoice credit reverses each invoice line exactly once", () => {
  /** Coffee with a free oat-milk extra (a child line at 0.00) and a water: 14.41 as `sell` sells
   * it, so the credit's VAT split matches the invoice's and only the line rules are tested. */
  const soldLines: RecordSaleInput["lines"] = [
    {
      lineNo: 1,
      name: "Coffee",
      descriptions: { "es-ES": "Coffee" },
      quantity: "2",
      unitPrice: "5.00",
      vatRate: "21.00",
      lineTotal: "10.00",
      productId: "product-coffee",
    },
    {
      lineNo: 2,
      name: "Oat milk",
      descriptions: { "es-ES": "Oat milk" },
      quantity: "2",
      unitPrice: "0.00",
      vatRate: "21.00",
      lineTotal: "0.00",
      parentLineNo: 1,
      productId: "product-oat",
    },
    {
      lineNo: 3,
      name: "Water",
      descriptions: { "es-ES": "Water" },
      quantity: "1",
      unitPrice: "2.10",
      vatRate: "10.00",
      lineTotal: "2.10",
      productId: "product-water",
    },
  ];

  async function sellWithExtra(backend: FiscalBackend) {
    const { saleId } = await sell(backend, { lines: soldLines });
    const rows = await suite.db
      .select({ id: saleLines.id, lineNo: saleLines.lineNo })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId));
    const ids = new Map(rows.map((row) => [row.lineNo, row.id]));
    return { originalId: saleId, idOf: (lineNo: number) => ids.get(lineNo)! };
  }

  /** Each sold line with its signs reversed, naming the line it reverses. */
  function reversal(idOf: (lineNo: number) => string): RecordCorrectionInput["lines"] {
    return soldLines.map((line) => ({
      ...line,
      quantity: `-${line.quantity}`,
      lineTotal: line.lineTotal === "0.00" ? "0.00" : `-${line.lineTotal}`,
      correctsLineId: idOf(line.lineNo),
    }));
  }

  async function linksOf(saleId: SaleId) {
    return suite.db
      .select({
        lineNo: saleLines.lineNo,
        id: saleLines.id,
        parentLineId: saleLines.parentLineId,
        correctsLineId: saleLines.correctsLineId,
      })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId))
      .orderBy(saleLines.lineNo);
  }

  /** Refused inside a transaction that then commits, so a number allocated or a row written
   * before the refusal would stay. */
  async function expectNotReversedUnwritten(
    backend: FakeFiscalBackend,
    originalId: SaleId,
    lines: RecordCorrectionInput["lines"],
    params: Record<string, unknown>,
  ) {
    const next = await rectSeriesNext();
    const filed = (await backend.recordsFor(nodeId)).length;
    const lineRows = await countRows("sale_lines");
    await withTransaction(suite.db, async (tx) => {
      await expect(
        recordCorrection(tx, backend, correctionInput(originalId, { wholeInvoice: true, lines })),
      ).rejects.toMatchObject({
        code: "sale.correction_line_not_reversed",
        params: { saleId: originalId, ...params },
      });
    });
    expect(await countCorrectives(originalId)).toBe(0);
    expect(await rectSeriesNext()).toBe(next);
    expect((await backend.recordsFor(nodeId)).length).toBe(filed);
    expect(await countRows("sale_lines")).toBe(lineRows);
  }

  it("accepts a credit whose every line names the invoice line it exactly reverses, extras included", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);

    const { saleId } = await correct(backend, originalId, {
      wholeInvoice: true,
      lines: reversal(idOf),
    });

    const stored = await linksOf(saleId);
    expect(stored.map((row) => row.correctsLineId)).toEqual([idOf(1), idOf(2), idOf(3)]);
    expect(stored[1]!.parentLineId).toBe(stored[0]!.id);
  });

  it("refuses a line that names no invoice line, writing nothing and using no number", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);
    const lines = reversal(idOf).map((line) =>
      line.lineNo === 3 ? { ...line, correctsLineId: null } : line,
    );

    await expectNotReversedUnwritten(backend, originalId, lines, {
      reason: "names_no_line",
      lineNo: 3,
      correctsLineId: null,
    });
  });

  it("refuses two lines naming the same invoice line", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);
    // The Water line names Coffee's line as well.
    const lines = reversal(idOf).map((line) =>
      line.lineNo === 3 ? { ...line, correctsLineId: idOf(1) } : line,
    );

    await expectNotReversedUnwritten(backend, originalId, lines, {
      reason: "names_line_twice",
      lineNo: 3,
      correctsLineId: idOf(1),
    });
  });

  it("refuses an exact reversal of one invoice line given twice, every line named", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);
    // Two exact reversals of the free extra, so the reversal rule alone cannot see it.
    const lines = reversal(idOf);
    lines.push({ ...lines[1]!, lineNo: 4 });

    await expectNotReversedUnwritten(backend, originalId, lines, {
      reason: "names_line_twice",
      lineNo: 4,
      correctsLineId: idOf(2),
    });
  });

  it("refuses two lines whose links are swapped", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);
    const lines = reversal(idOf).map((line) =>
      line.lineNo === 1
        ? { ...line, correctsLineId: idOf(3) }
        : line.lineNo === 3
          ? { ...line, correctsLineId: idOf(1) }
          : line,
    );

    await expectNotReversedUnwritten(backend, originalId, lines, {
      reason: "not_exact_reversal",
      lineNo: 1,
      correctsLineId: idOf(3),
    });
  });

  it("refuses a credit that leaves an invoice line unnamed", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);
    // The free extra's line is left out; every rate still sums to the invoice's.
    const lines = reversal(idOf).filter((line) => line.lineNo !== 2);

    await expectNotReversedUnwritten(backend, originalId, lines, {
      reason: "leaves_line_unnamed",
      lineNo: null,
      correctsLineId: idOf(2),
    });
  });

  it.each([
    ["a quantity", { quantity: "-1" }],
    ["a quantity past the third decimal place", { quantity: "-2.001" }],
    ["a positive quantity", { quantity: "2" }],
  ])("refuses %s that is not minus the invoice line's", async (_, change) => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);
    const lines = reversal(idOf).map((line) => (line.lineNo === 1 ? { ...line, ...change } : line));

    await expectNotReversedUnwritten(backend, originalId, lines, {
      reason: "not_exact_reversal",
      lineNo: 1,
      correctsLineId: idOf(1),
    });
  });

  it("refuses a line total that is not minus the invoice line's, though the rate's total is", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);
    // A cent moved from Coffee to its extra: the 21% base still sums to -10.00.
    const lines = reversal(idOf).map((line) =>
      line.lineNo === 1
        ? { ...line, lineTotal: "-9.99" }
        : line.lineNo === 2
          ? { ...line, lineTotal: "-0.01" }
          : line,
    );

    await expectNotReversedUnwritten(backend, originalId, lines, {
      reason: "not_exact_reversal",
      lineNo: 1,
      correctsLineId: idOf(1),
    });
  });

  it.each([
    ["another product", "product-tea"],
    ["no product", null],
  ])("refuses a line naming %s than the invoice line it names", async (_, productId) => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);
    const lines = reversal(idOf).map((line) => (line.lineNo === 3 ? { ...line, productId } : line));

    await expectNotReversedUnwritten(backend, originalId, lines, {
      reason: "not_exact_reversal",
      lineNo: 3,
      correctsLineId: idOf(3),
    });
  });

  it("still refuses a line naming a line of another invoice with its own code, before these rules", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);
    const { idOf: otherIdOf } = await sellWithExtra(backend);
    // Line 1 breaks a whole-invoice rule; line 3 names another invoice's line.
    const lines = reversal(idOf).map((line) =>
      line.lineNo === 1
        ? { ...line, correctsLineId: null }
        : line.lineNo === 3
          ? { ...line, correctsLineId: otherIdOf(3) }
          : line,
    );

    await withTransaction(suite.db, async (tx) => {
      await expect(
        recordCorrection(tx, backend, correctionInput(originalId, { wholeInvoice: true, lines })),
      ).rejects.toMatchObject({
        code: "sale.correction_line_not_on_invoice",
        params: { saleId: originalId, lineNo: 3, correctsLineId: otherIdOf(3) },
      });
    });
  });

  it("keeps a partial correction free to leave a line unnamed and to name a line twice", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { originalId, idOf } = await sellWithExtra(backend);
    const [coffee] = reversal(idOf);

    const { saleId } = await correct(backend, originalId, {
      total: "-2.42",
      lines: [
        { ...coffee!, quantity: "-1", lineTotal: "-1.00", correctsLineId: idOf(1) },
        { ...coffee!, lineNo: 2, quantity: "-1", lineTotal: "-1.00", correctsLineId: idOf(1) },
        { ...coffee!, lineNo: 3, quantity: "-1", lineTotal: "0.00", correctsLineId: null },
      ],
    });

    expect((await linksOf(saleId)).map((row) => row.correctsLineId)).toEqual([
      idOf(1),
      idOf(1),
      null,
    ]);
  });
});

it("records all 2,001 correction lines and their parent links", async () => {
  const backend = new FakeFiscalBackend(suite.db);
  const lines = Array.from({ length: 2001 }, (_, i) => ({
    lineNo: i + 1,
    name: "Dish",
    descriptions: { "es-ES": "Dish", "ca-ES": "Dish" },
    quantity: "1",
    unitPrice: "1.00",
    vatRate: "0.00",
    lineTotal: "1.00",
    parentLineNo: null as number | null,
  }));
  const boundary = statementChunks(saleLines, lines)[0]!.length;
  lines[boundary]!.parentLineNo = boundary;
  const original = await sell(backend, {
    lines,
    total: "2001.00",
    settlement: {
      kind: "immediate",
      tenders: [{ method: "card", amount: "2001.00", tipAmount: "0", settledAt: BASE }],
    },
  });
  const originalLines = await suite.db
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, original.saleId))
    .orderBy(saleLines.lineNo);
  const result = await correct(backend, original.saleId, {
    total: "-2001.00",
    wholeInvoice: true,
    lines: lines.map((line, i) => ({
      ...line,
      quantity: "-1",
      lineTotal: "-1.00",
      correctsLineId: originalLines[i]!.id,
    })),
  });
  const stored = await suite.db
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, result.saleId))
    .orderBy(saleLines.lineNo);
  expect(stored).toHaveLength(2001);
  expect(stored.map((row) => row.lineNo)).toEqual(lines.map((row) => row.lineNo));
  expect(stored[boundary]!.parentLineId).toBe(stored[boundary - 1]!.id);
  expect(stored.map((row) => row.correctsLineId)).toEqual(originalLines.map((row) => row.id));
  expect(stored.every((row) => row.quantity === -1000 && row.lineTotal === -100)).toBe(true);
});

describe("recordCorrection — a full invoice's corrective, asked for with fullInvoice", () => {
  const SPANISH: Counterparty = { taxId: "12345678Z", legalName: "Ana García", countryCode: "ES" };
  const FOREIGN: Counterparty = {
    taxId: "Ab-09 /xy",
    legalName: "Jean Martin",
    countryCode: "FR",
    identifierType: "passport",
    identifierCountryCode: "FR",
  };
  let fullRectSeriesId: SeriesId;

  beforeEach(async () => {
    const [row] = await suite.db
      .insert(invoiceSeries)
      .values({ nodeId, code: "FR", purpose: "full_corrective" })
      .returning({ id: invoiceSeries.id });
    fullRectSeriesId = brandSeriesId(row!.id);
  });

  async function sellFull(backend: FiscalBackend, counterparty: Counterparty = SPANISH) {
    const [full] = await suite.db
      .insert(invoiceSeries)
      .values({ nodeId, code: "F", purpose: "full" })
      .returning({ id: invoiceSeries.id });
    await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
    return sell(backend, {
      seriesId: brandSeriesId(full!.id),
      counterparty,
      recipientAddress: "2 Main Street, 28013 Madrid, Spain",
    });
  }

  async function seriesNext(id: SeriesId): Promise<number | undefined> {
    const [series] = await suite.db
      .select({ n: nextInvoiceNumberOf(invoiceSeries.id) })
      .from(invoiceSeries)
      .where(eq(invoiceSeries.id, id));
    return series?.n;
  }

  const full = (
    overrides: Partial<RecordCorrectionInput> = {},
  ): Partial<RecordCorrectionInput> => ({
    fullInvoice: true,
    seriesId: fullRectSeriesId,
    ...overrides,
  });

  async function expectRefused(
    backend: FakeFiscalBackend,
    originalId: SaleId,
    overrides: Partial<RecordCorrectionInput>,
    refusal: { code: string; params?: Record<string, unknown> },
  ) {
    const filed = (await backend.recordsFor(nodeId)).map((r) => r.kind);
    await withTransaction(suite.db, async (tx) => {
      await expect(
        recordCorrection(tx, backend, correctionInput(originalId, overrides)),
      ).rejects.toMatchObject(refusal);
    });
    expect(await countCorrectives(originalId)).toBe(0);
    expect(await seriesNext(fullRectSeriesId)).toBe(1);
    expect(await rectSeriesNext()).toBe(1);
    expect((await backend.recordsFor(nodeId)).map((r) => r.kind)).toEqual(filed);
  }

  it.each([
    ["a Spanish tax number", SPANISH],
    ["a foreign passport", FOREIGN],
  ] as const)(
    "copies the customer and the business's current address, numbered from the full-invoice corrective series, for %s",
    async (_name, counterparty) => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: originalId } = await sellFull(backend, counterparty);
      await suite.db.update(taxpayer).set({ taxpayerDomicile: "9 New Street, 28002 Madrid" });
      const filing = vi.spyOn(backend, "recordCorrection");

      const { saleId } = await correct(backend, originalId, full());

      const customer = {
        counterpartyTaxId: sales.counterpartyTaxId,
        counterpartyLegalName: sales.counterpartyLegalName,
        counterpartyCountryCode: sales.counterpartyCountryCode,
        counterpartyIdentifierType: sales.counterpartyIdentifierType,
        counterpartyIdentifierCountryCode: sales.counterpartyIdentifierCountryCode,
        counterpartyAddress: sales.counterpartyAddress,
      };
      const [original] = await suite.db
        .select(customer)
        .from(sales)
        .where(eq(sales.id, originalId));
      const [row] = await suite.db
        .select({
          ...customer,
          taxpayerDomicile: sales.taxpayerDomicile,
          seriesId: sales.seriesId,
          invoiceNumber: sales.invoiceNumber,
        })
        .from(sales)
        .where(eq(sales.id, saleId));
      expect(original!.counterpartyAddress).toBe("2 Main Street, 28013 Madrid, Spain");
      expect(row).toEqual({
        ...original,
        taxpayerDomicile: "9 New Street, 28002 Madrid",
        seriesId: fullRectSeriesId,
        invoiceNumber: 1,
      });
      expect(await rectSeriesNext()).toBe(1);
      expect(filing).toHaveBeenCalledOnce();
      expect(filing.mock.calls[0]![1]).toMatchObject({ seriesCode: "FR", invoiceNumber: 1 });
      expect(filing.mock.calls[0]![1].counterparty).toEqual(counterparty);
    },
  );

  it("names nobody and no business address on a receipt's corrective, as before", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);
    const filing = vi.spyOn(backend, "recordCorrection");

    const { saleId } = await correct(backend, originalId);

    const [row] = await suite.db
      .select({ taxId: sales.counterpartyTaxId, domicile: sales.taxpayerDomicile })
      .from(sales)
      .where(eq(sales.id, saleId));
    expect(row).toEqual({ taxId: null, domicile: null });
    expect(filing.mock.calls[0]![1].counterparty).toBeNull();
  });

  it("refuses when the business has no registered address", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend);
    await suite.db.update(taxpayer).set({ taxpayerDomicile: " " });

    await expectRefused(backend, originalId, full(), {
      code: "fiscal.taxpayer_domicile_missing",
    });
  });

  it("refuses an invoice naming nobody", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    await expectRefused(backend, originalId, full(), {
      code: "sale.correction_unsupported",
      params: { saleId: originalId },
    });
  });

  /** Credits the whole of `sellFull`'s invoice, each line naming the invoice line it reverses. */
  async function wholeCreditOf(
    originalId: SaleId,
    overrides: Partial<RecordCorrectionInput> = {},
  ): Promise<Partial<RecordCorrectionInput>> {
    const ids = await suite.db
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, originalId))
      .orderBy(saleLines.lineNo);
    return full({
      wholeInvoice: true,
      lines: correctionInput(originalId).lines.map((line, i) => ({
        ...line,
        correctsLineId: ids[i]!.id,
      })),
      ...overrides,
    });
  }

  it("refuses a whole-invoice credit beside it that states no reason", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend);

    await expectRefused(backend, originalId, await wholeCreditOf(originalId), {
      code: "sale.correction_unsupported",
      params: { saleId: originalId },
    });
  });

  // A request body is not typechecked, so a route forwarding one unchecked can hand these.
  const unknownReasons = [null, "", "Article_80", "article 80", 80] as const;

  it.each(unknownReasons)(
    "refuses a whole-invoice credit beside it whose reason is %j",
    async (reason) => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: originalId } = await sellFull(backend);

      await expectRefused(
        backend,
        originalId,
        await wholeCreditOf(originalId, {
          reason: reason as unknown as RecordCorrectionInput["reason"],
        }),
        { code: "sale.correction_unsupported", params: { saleId: originalId } },
      );
    },
  );

  it.each(unknownReasons)(
    "refuses a partial credit of a receipt whose reason is %j",
    async (reason) => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: originalId } = await sell(backend);

      await expectRefused(
        backend,
        originalId,
        { reason: reason as unknown as RecordCorrectionInput["reason"] },
        { code: "sale.correction_unsupported", params: { saleId: originalId } },
      );
    },
  );

  it.each(["other", "article_80"] as const)(
    "credits the whole invoice to zero for reason %s, naming the stored customer and the current address",
    async (reason) => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: originalId } = await sellFull(backend);
      await suite.db.update(taxpayer).set({ taxpayerDomicile: "9 New Street, 28002 Madrid" });
      const filing = vi.spyOn(backend, "recordCorrection");

      const { saleId } = await correct(
        backend,
        originalId,
        await wholeCreditOf(originalId, { reason }),
      );

      const pick = {
        total: sales.total,
        vatBreakdown: sales.vatBreakdown,
        counterpartyTaxId: sales.counterpartyTaxId,
        counterpartyLegalName: sales.counterpartyLegalName,
        counterpartyCountryCode: sales.counterpartyCountryCode,
        counterpartyAddress: sales.counterpartyAddress,
      };
      const [original] = await suite.db.select(pick).from(sales).where(eq(sales.id, originalId));
      const [row] = await suite.db
        .select({
          ...pick,
          seriesId: sales.seriesId,
          correctsSaleId: sales.correctsSaleId,
          correctionReason: sales.correctionReason,
          taxpayerDomicile: sales.taxpayerDomicile,
        })
        .from(sales)
        .where(eq(sales.id, saleId));
      expect(original!.total).toBe(1441);
      expect(row).toEqual({
        ...original,
        total: -1441,
        vatBreakdown: [
          { rate: "21.00", base: "-10.00", tax: "-2.10" },
          { rate: "10.00", base: "-2.10", tax: "-0.21" },
        ],
        seriesId: fullRectSeriesId,
        correctsSaleId: originalId,
        correctionReason: reason,
        taxpayerDomicile: "9 New Street, 28002 Madrid",
      });
      expect(filing).toHaveBeenCalledOnce();
      expect(filing.mock.calls[0]![1].counterparty).toEqual(SPANISH);
      expect(filing.mock.calls[0]![2]).toEqual({
        correctsSaleId: originalId,
        reason,
        rectifiesSaleId: originalId,
      });
    },
  );

  describe("after a correction of the customer's details", () => {
    const CORRECTED: Counterparty = { ...SPANISH, legalName: "Ana García López" };
    const CORRECTED_ADDRESS = "4 Main Street, 28013 Madrid, Spain";

    /** The F1, then a correction of its customer's name and address; both ids. */
    async function fixedInvoice(backend: FakeFiscalBackend) {
      const { saleId: originalId } = await sellFull(backend);
      const { saleId: fixId } = await withTransaction(suite.db, (tx) =>
        recordCustomerCorrection(tx, backend, {
          origin: deviceOrigin(deviceId),
          operationDescription: "Venta en establecimiento",
          nodeId,
          seriesId: fullRectSeriesId,
          correctsSaleId: originalId,
          counterparty: CORRECTED,
          recipientAddress: CORRECTED_ADDRESS,
          authz: { sessionId: supervisorSessionId },
          clock: steadyClock,
        }),
      );
      return { originalId, fixId };
    }

    async function customerOf(saleId: SaleId) {
      const [row] = await suite.db
        .select({
          counterpartyTaxId: sales.counterpartyTaxId,
          counterpartyLegalName: sales.counterpartyLegalName,
          counterpartyCountryCode: sales.counterpartyCountryCode,
          counterpartyAddress: sales.counterpartyAddress,
        })
        .from(sales)
        .where(eq(sales.id, saleId));
      return row;
    }

    const asCorrected = {
      counterpartyTaxId: "12345678Z",
      counterpartyLegalName: "Ana García López",
      counterpartyCountryCode: "ES",
      counterpartyAddress: CORRECTED_ADDRESS,
    };

    it("a give-back's correction copies and files the customer as corrected, naming the fix", async () => {
      const backend = new FakeFiscalBackend(suite.db);
      const { originalId, fixId } = await fixedInvoice(backend);
      const filing = vi.spyOn(backend, "recordCorrection");

      const { saleId } = await correct(backend, originalId, full({ ...credit("2.48", "-3.00") }));

      expect(await customerOf(saleId)).toEqual(asCorrected);
      expect(filing.mock.calls[0]![1].counterparty).toEqual(CORRECTED);
      expect(filing.mock.calls[0]![2]).toMatchObject({
        correctsSaleId: originalId,
        rectifiesSaleId: fixId,
      });
    });
  });

  it.each(["other", "article_80"] as const)(
    "refuses a whole credit for reason %s when the business has no registered address, taking no number",
    async (reason) => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: originalId } = await sellFull(backend);
      await suite.db.update(taxpayer).set({ taxpayerDomicile: null });

      await expectRefused(backend, originalId, await wholeCreditOf(originalId, { reason }), {
        code: "fiscal.taxpayer_domicile_missing",
      });
    },
  );

  it("still refuses a whole credit stating a reason whose lines do not reverse the invoice", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend);

    await expectRefused(backend, originalId, full({ wholeInvoice: true, reason: "other" }), {
      code: "sale.correction_line_not_reversed",
      params: { saleId: originalId, reason: "names_no_line", lineNo: 1 },
    });
  });

  it("files a partial correction of a full invoice as a restatement naming it", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend);
    const filing = vi.spyOn(backend, "recordCorrection");

    const { saleId } = await correct(backend, originalId, full(credit("2.48", "-3.00")));

    const [row] = await suite.db
      .select({ restatesSaleId: sales.restatesSaleId, restatedTotal: sales.restatedTotal })
      .from(sales)
      .where(eq(sales.id, saleId));
    expect(row).toEqual({ restatesSaleId: originalId, restatedTotal: 1141 });
    expect(filing.mock.calls[0]![2]).toEqual({
      correctsSaleId: originalId,
      reason: "article_80",
      rectifiesSaleId: originalId,
      restatement: {
        replaced: {
          total: "14.41",
          vatBreakdown: [
            { rate: "21.00", base: "10.00", tax: "2.10" },
            { rate: "10.00", base: "2.10", tax: "0.21" },
          ],
        },
        restated: {
          total: "11.41",
          vatBreakdown: [
            { rate: "21.00", base: "7.52", tax: "1.58" },
            { rate: "10.00", base: "2.10", tax: "0.21" },
          ],
        },
      },
    });
  });

  describe("a full invoice restated, then restated again, then taken to zero", () => {
    async function stored(saleId: SaleId) {
      const [row] = await suite.db
        .select({
          total: sales.total,
          seriesId: sales.seriesId,
          counterpartyTaxId: sales.counterpartyTaxId,
          counterpartyLegalName: sales.counterpartyLegalName,
          restatesSaleId: sales.restatesSaleId,
          restatedTotal: sales.restatedTotal,
          supplyDay: sales.supplyDay,
        })
        .from(sales)
        .where(eq(sales.id, saleId));
      return row!;
    }

    it("names the F1, then the first restatement, then files the rest by differences naming the second, each in the full-invoice corrective series with the stored customer", async () => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: originalId } = await sellFull(backend);
      const filing = vi.spyOn(backend, "recordCorrection");

      const { saleId: firstId } = await correct(backend, originalId, full(credit("2.48", "-3.00")));
      const { saleId: secondId } = await correct(
        backend,
        originalId,
        full(credit("2.48", "-3.00")),
      );
      const rest = credit("5.04", "-8.41");
      const { saleId: restId } = await correct(
        backend,
        originalId,
        full({
          ...rest,
          lines: [
            ...rest.lines!,
            {
              lineNo: 2,
              name: "Discount",
              descriptions: { "es-ES": "Descuento" },
              quantity: "-1",
              unitPrice: "2.10",
              vatRate: "10.00",
              lineTotal: "-2.10",
            },
          ],
        }),
      );

      const customer = {
        seriesId: fullRectSeriesId,
        counterpartyTaxId: SPANISH.taxId,
        counterpartyLegalName: SPANISH.legalName,
        supplyDay: null,
      };
      expect(await stored(firstId)).toEqual({
        ...customer,
        total: -300,
        restatesSaleId: originalId,
        restatedTotal: 1141,
      });
      expect(await stored(secondId)).toEqual({
        ...customer,
        total: -300,
        restatesSaleId: firstId,
        restatedTotal: 841,
      });
      expect(await stored(restId)).toEqual({
        ...customer,
        total: -841,
        restatesSaleId: null,
        restatedTotal: null,
      });
      expect(filing.mock.calls.map((call) => call[1].counterparty)).toEqual([
        SPANISH,
        SPANISH,
        SPANISH,
      ]);
      expect(filing.mock.calls[1]![2]).toEqual({
        correctsSaleId: originalId,
        reason: "article_80",
        rectifiesSaleId: firstId,
        restatement: {
          replaced: {
            total: "11.41",
            vatBreakdown: [
              { rate: "21.00", base: "7.52", tax: "1.58" },
              { rate: "10.00", base: "2.10", tax: "0.21" },
            ],
          },
          restated: {
            total: "8.41",
            vatBreakdown: [
              { rate: "21.00", base: "5.04", tax: "1.06" },
              { rate: "10.00", base: "2.10", tax: "0.21" },
            ],
          },
        },
      });
      expect(filing.mock.calls[2]![2]).toEqual({
        correctsSaleId: originalId,
        reason: "article_80",
        rectifiesSaleId: secondId,
      });
    });

    it("stores and files the F1's day as the day of operation when it was issued on an earlier day", async () => {
      const backend = new FakeFiscalBackend(suite.db);
      const yesterday = new Date(BASE.getTime() - 24 * 60 * 60 * 1000);
      const [fullSeries] = await suite.db
        .insert(invoiceSeries)
        .values({ nodeId, code: "F", purpose: "full" })
        .returning({ id: invoiceSeries.id });
      await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
      const { saleId: originalId } = await sell(backend, {
        seriesId: brandSeriesId(fullSeries!.id),
        counterparty: SPANISH,
        recipientAddress: "2 Main Street, 28013 Madrid, Spain",
        clock: fixedClock(() => ({
          instant: yesterday,
          offsetMinutes: 60,
          confident: true,
          confidence: "anchored",
          anchorAgeSeconds: 0,
        })),
      });
      const filing = vi.spyOn(backend, "recordCorrection");

      const { saleId } = await correct(backend, originalId, full(credit("2.48", "-3.00")));

      expect((await stored(saleId)).supplyDay).toBe("2026-02-28");
      expect(filing.mock.calls[0]![2]).toMatchObject({
        rectifiesSaleId: originalId,
        operationDate: "2026-02-28",
      });
      expect(filing.mock.calls[0]![2].restatement).toBeDefined();
    });

    it("files by differences when the F1 already holds a correction by differences", async () => {
      const backend = new FakeFiscalBackend(suite.db);
      const { saleId: originalId } = await sellFull(backend);
      await withTransaction(suite.db, (tx) =>
        seedReceiptCorrectionByDifferences(
          tx,
          backend,
          correctionInput(originalId, full(credit("0.83", "-1.00"))),
        ),
      );
      const filing = vi.spyOn(backend, "recordCorrection");

      const { saleId } = await correct(backend, originalId, full(credit("2.48", "-3.00")));

      expect(await stored(saleId)).toMatchObject({
        total: -300,
        seriesId: fullRectSeriesId,
        counterpartyTaxId: SPANISH.taxId,
        restatesSaleId: null,
        restatedTotal: null,
        supplyDay: null,
      });
      expect(filing.mock.calls[0]![2]).toEqual({
        correctsSaleId: originalId,
        reason: "article_80",
        rectifiesSaleId: originalId,
      });
    });
  });

  it("refuses reason other on a partial credit of a full invoice", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend);

    await expectRefused(backend, originalId, full({ reason: "other" }), {
      code: "sale.correction_unsupported",
      params: { saleId: originalId },
    });
  });

  it("refuses reason other on a restatement of a full invoice", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend);

    await expectRefused(
      backend,
      originalId,
      full({ reason: "other", ...credit("1.00", "-1.21") }),
      { code: "sale.correction_unsupported", params: { saleId: originalId } },
    );
  });

  it.each([
    ["a partial credit", {}],
    ["a whole credit", { wholeInvoice: true }],
  ] as const)("refuses reason other on %s of a receipt", async (_name, overrides) => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    await expectRefused(
      backend,
      originalId,
      { reason: "other", ...overrides },
      {
        code: "sale.correction_unsupported",
        params: { saleId: originalId },
      },
    );
  });

  it("stores and files the reason each core writer gives: a receipt's credit, a full invoice's whole credit and a replacement", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const filing = vi.spyOn(backend, "recordCorrection");
    const { saleId: receiptId } = await sell(backend);
    const { saleId: receiptCreditId } = await correct(backend, receiptId);
    const { saleId: creditedId } = await sellFull(backend);
    const { saleId: wholeCreditId } = await correct(
      backend,
      creditedId,
      await wholeCreditOf(creditedId, { reason: "other" }),
    );
    const [credited] = await suite.db
      .select({ seriesId: sales.seriesId })
      .from(sales)
      .where(eq(sales.id, creditedId));
    const { saleId: replacedId } = await sell(backend, {
      seriesId: brandSeriesId(credited!.seriesId),
      counterparty: SPANISH,
      recipientAddress: "2 Main Street, 28013 Madrid, Spain",
    });
    const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
      recordReplacement(tx, backend, {
        origin: deviceOrigin(deviceId),
        operationDescription: "Sale on premises",
        nodeId,
        seriesId: fullRectSeriesId,
        correctsSaleId: replacedId,
        authz: { sessionId: supervisorSessionId },
        clock: steadyClock,
      }),
    );

    const stored = async (id: SaleId) =>
      (
        await suite.db
          .select({ reason: sales.correctionReason })
          .from(sales)
          .where(eq(sales.id, id))
      )[0]!.reason;
    expect([
      await stored(receiptCreditId),
      await stored(wholeCreditId),
      await stored(replacementId),
    ]).toEqual(["article_80", "other", "other"]);
    expect(filing.mock.calls.map((call) => call[2].reason)).toEqual([
      "article_80",
      "other",
      "other",
    ]);
  });

  it("corrects a full invoice through its replacement", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend);
    const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
      recordReplacement(tx, backend, {
        origin: deviceOrigin(deviceId),
        operationDescription: "Venta en establecimiento",
        nodeId,
        seriesId: fullRectSeriesId,
        correctsSaleId: originalId,
        authz: { sessionId: supervisorSessionId },
        clock: steadyClock,
      }),
    );

    const { saleId } = await correct(backend, originalId, full());

    const [row] = await suite.db
      .select({ correctsSaleId: sales.correctsSaleId })
      .from(sales)
      .where(eq(sales.id, saleId));
    expect(row).toEqual({ correctsSaleId: replacementId });
  });

  it("refuses a full invoice's corrective as the invoice to correct", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend);
    const { saleId: correctiveId } = await correct(backend, originalId, full());
    const back = correctionInput(correctiveId, full());

    await withTransaction(suite.db, async (tx) => {
      await expect(
        recordCorrection(tx, backend, {
          ...back,
          total: "14.41",
          lines: back.lines.map((line) => ({
            ...line,
            quantity: line.quantity.replace("-", ""),
            lineTotal: line.lineTotal.replace("-", ""),
          })),
        }),
      ).rejects.toMatchObject({
        code: "sale.correction_unsupported",
        params: { saleId: correctiveId },
      });
    });
    expect(await countCorrectives(correctiveId)).toBe(0);
    expect(await seriesNext(fullRectSeriesId)).toBe(2);
  });

  it("refuses a whole-invoice credit beside it that states no reason before checking a split it is given", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend);

    await expectRefused(
      backend,
      originalId,
      full({
        wholeInvoice: true,
        partialVatBreakdown: [
          { rate: decimal("21.00"), base: decimal("-10.00"), tax: decimal("-2.10") },
          { rate: decimal("10.00"), base: decimal("-2.10"), tax: decimal("-0.21") },
        ],
      }),
      { code: "sale.correction_unsupported", params: { saleId: originalId } },
    );
  });

  it("refuses a receipt's correction numbered from the full-invoice corrective series", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sell(backend);

    await expectRefused(
      backend,
      originalId,
      { seriesId: fullRectSeriesId },
      {
        code: "sale.series_wrong_purpose",
        params: { expected: "corrective", actual: "full_corrective" },
      },
    );
  });

  it("refuses the receipts' corrective series", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: originalId } = await sellFull(backend);

    await expectRefused(backend, originalId, full({ seriesId: rectSeriesId }), {
      code: "sale.series_wrong_purpose",
      params: { expected: "full_corrective", actual: "corrective" },
    });
  });
});

describe("recordCorrection — a refund of the receipt before its replacement still counts", () => {
  // A 50.00 receipt: a dish of 30.00 at 21% and one of 20.00 at 10%.
  const receipt: Partial<RecordSaleInput> = {
    total: "50.00",
    lines: [
      {
        lineNo: 1,
        name: "Steak",
        descriptions: { "es-ES": "Steak" },
        quantity: "1",
        unitPrice: "24.79",
        vatRate: "21.00",
        lineTotal: "24.79",
        lineGross: "30.00",
      },
      {
        lineNo: 2,
        name: "Rice",
        descriptions: { "es-ES": "Rice" },
        quantity: "1",
        unitPrice: "18.18",
        vatRate: "10.00",
        lineTotal: "18.18",
        lineGross: "20.00",
      },
    ],
    settlement: {
      kind: "immediate",
      tenders: [{ method: "card", amount: "50.00", tipAmount: "0.00", settledAt: BASE }],
    },
  };

  /** 5.00 off the steak (4.13 + 0.87 at 21%), naming the receipt's steak line. */
  function steakRefund(receiptSteakId: string): Partial<RecordCorrectionInput> {
    return {
      total: "-5.00",
      lines: [
        {
          lineNo: 1,
          name: "Steak",
          descriptions: { "es-ES": "Steak" },
          quantity: "-1",
          unitPrice: "24.79",
          vatRate: "21.00",
          lineTotal: "-4.13",
          lineGross: "-5.00",
          correctsLineId: receiptSteakId,
        },
      ],
    };
  }

  async function lineIdsOf(saleId: SaleId): Promise<string[]> {
    const rows = await suite.db
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId))
      .orderBy(saleLines.lineNo);
    return rows.map((row) => row.id);
  }

  async function replace(backend: FiscalBackend, saleId: SaleId): Promise<SaleId> {
    const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
      recordReplacement(tx, backend, {
        origin: deviceOrigin(deviceId),
        operationDescription: "Venta en establecimiento",
        nodeId,
        seriesId: rectSeriesId,
        correctsSaleId: saleId,
        authz: { sessionId: supervisorSessionId },
        clock: steadyClock,
      }),
    );
    return replacementId;
  }

  /** The receipt, its 5.00 refund, then its replacement. */
  async function refundedThenReplaced(backend: FiscalBackend) {
    const { saleId: receiptId } = await sell(backend, receipt);
    const [receiptSteak] = await lineIdsOf(receiptId);
    await correct(backend, receiptId, steakRefund(receiptSteak!));
    const replacementId = await replace(backend, receiptId);
    return { receiptId, replacementId, replacementLines: await lineIdsOf(replacementId) };
  }

  it("refuses a refund one cent more than the 45.00 left, and writes nothing", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { receiptId, replacementId } = await refundedThenReplaced(backend);

    // 37.20 at 21% is 45.01.
    await expect(correct(backend, receiptId, credit("37.20", "-45.01"))).rejects.toMatchObject({
      code: "sale.correction_exceeds_total",
      params: { saleId: replacementId, remaining: "45.00", correction: "-45.01" },
    });
    expect(await countCorrectives(replacementId)).toBe(0);
    expect(await rectSeriesNext()).toBe(3);
  });

  it("records a refund of the 45.00 left", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { receiptId, replacementId } = await refundedThenReplaced(backend);

    // 37.19 at 21% is 45.00.
    const { saleId } = await correct(backend, receiptId, credit("37.19", "-45.00"));

    const [row] = await suite.db
      .select({ total: sales.total, correctsSaleId: sales.correctsSaleId })
      .from(sales)
      .where(eq(sales.id, saleId));
    expect(row).toEqual({ total: -4500, correctsSaleId: replacementId });
  });

  it("refuses a credit of the whole receipt", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { receiptId, replacementId, replacementLines } = await refundedThenReplaced(backend);
    const whole = correctionInput(receiptId, {
      wholeInvoice: true,
      total: "-50.00",
      lines: receipt.lines!.map((line, index) => ({
        ...line,
        quantity: "-1",
        lineTotal: `-${line.lineTotal}`,
        lineGross: `-${line.lineGross!}`,
        correctsLineId: replacementLines[index]!,
      })),
    });

    await expect(
      withTransaction(suite.db, (tx) => recordCorrection(tx, backend, whole)),
    ).rejects.toMatchObject({
      code: "sale.correction_exceeds_total",
      params: { saleId: replacementId, remaining: "45.00", correction: "-50.00" },
    });
    expect(await countCorrectives(replacementId)).toBe(0);
  });

  it("refuses a whole credit as a history it cannot read when the receipt's earlier ones net to nothing", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, receipt);
    const [receiptSteak] = await lineIdsOf(receiptId);
    await correct(backend, receiptId, steakRefund(receiptSteak!));
    // Stored as such a correction stores it, by differences: its split, -4.13 and -0.87 at 21%,
    // does not add up to its +5.00, which a restatement refuses.
    await seedBareSale(
      suite.db,
      { deviceId, nodeId, seriesId: rectSeriesId },
      {
        total: "5.00",
        invoiceNumber: 900,
        correctsSaleId: receiptId,
        vatBreakdown: [{ rate: "21.00", base: "-4.13", tax: "-0.87" }],
      },
    );
    const replacementId = await replace(backend, receiptId);
    const replacementLines = await lineIdsOf(replacementId);
    const whole = correctionInput(receiptId, {
      wholeInvoice: true,
      total: "-50.00",
      lines: receipt.lines!.map((line, index) => ({
        ...line,
        quantity: "-1",
        lineTotal: `-${line.lineTotal}`,
        lineGross: `-${line.lineGross!}`,
        correctsLineId: replacementLines[index]!,
      })),
    });

    await expect(
      withTransaction(suite.db, (tx) => recordCorrection(tx, backend, whole)),
    ).rejects.toMatchObject({
      code: "sale.correction_history_unusable",
      params: {},
    });
    expect(await countCorrectives(replacementId)).toBe(0);
  });

  it("refuses a checked split taking more off a dish than the earlier refund left of it", async () => {
    const backend = new FakeFiscalBackend(suite.db);
    const { receiptId, replacementId, replacementLines } = await refundedThenReplaced(backend);

    // 26.00 off the steak, of which 25.00 is left: 21.49 + 4.51 at 21%.
    await expect(
      correct(backend, receiptId, {
        total: "-26.00",
        lines: [
          {
            ...steakRefund(replacementLines[0]!).lines![0]!,
            lineTotal: "-21.49",
            lineGross: "-26.00",
          },
        ],
        partialVatBreakdown: [
          { rate: decimal("21.00"), base: decimal("-21.49"), tax: decimal("-4.51") },
        ],
      }),
    ).rejects.toMatchObject({ code: "sale.correction_breakdown_invalid" });
    expect(await countCorrectives(replacementId)).toBe(0);
  });
});

describe("recordCorrection — a restatement, chosen when the receipt stays above zero", () => {
  /** Keeps what each correction tells the backend beside the corrective itself. */
  class KeepsRequestsBackend extends FakeFiscalBackend {
    readonly requests: CorrectionRequest[] = [];

    override recordCorrection(
      tx: Transaction,
      sale: SaleForFiscalRecord,
      correction: CorrectionRequest,
    ) {
      this.requests.push(correction);
      return super.recordCorrection(tx, sale, correction);
    }
  }

  /** A 9.00 receipt at 21%: 7.44 and 1.56. */
  function nineEuroReceipt(overrides: Partial<RecordSaleInput> = {}): Partial<RecordSaleInput> {
    return {
      total: "9.00",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Coffee" },
          quantity: "1",
          unitPrice: "7.44",
          vatRate: "21.00",
          lineTotal: "7.44",
        },
      ],
      settlement: {
        kind: "immediate",
        tenders: [{ method: "card", amount: "9.00", tipAmount: "0.00", settledAt: BASE }],
      },
      ...overrides,
    };
  }

  /** 3.00 off at 21%: 2.48 and 0.52. */
  const threeOff = credit("2.48", "-3.00");

  async function stored(saleId: SaleId) {
    const [row] = await suite.db
      .select({
        total: sales.total,
        vatBreakdown: sales.vatBreakdown,
        correctsSaleId: sales.correctsSaleId,
        restatesSaleId: sales.restatesSaleId,
        restatedTotal: sales.restatedTotal,
        restatedVatBreakdown: sales.restatedVatBreakdown,
        supplyDay: sales.supplyDay,
      })
      .from(sales)
      .where(eq(sales.id, saleId));
    return row!;
  }

  /**
   * The refusal `recordCorrection` throws for `overrides` against `saleId`. Caught inside the
   * transaction, which then commits, so anything written before the refusal would stay.
   */
  async function refusalOf(
    backend: FiscalBackend,
    saleId: SaleId,
    overrides: Partial<RecordCorrectionInput>,
  ): Promise<unknown> {
    return withTransaction(suite.db, (tx) =>
      captureError(() => recordCorrection(tx, backend, correctionInput(saleId, overrides))),
    );
  }

  /** A restatement of `receiptId` taking 3.00 off, stored as written, restated as given. */
  async function seedRestatement(
    receiptId: SaleId,
    restatedTotal: string,
    restatedBase: string,
    restatedTax: string,
  ) {
    await seedBareSale(
      suite.db,
      { deviceId, nodeId, seriesId: rectSeriesId },
      {
        total: "-3.00",
        correctsSaleId: receiptId,
        vatBreakdown: [{ rate: "21.00", base: "-2.48", tax: "-0.52" }],
        restatesSaleId: receiptId,
        restatedTotal,
        restatedVatBreakdown: [{ rate: "21.00", base: restatedBase, tax: restatedTax }],
      },
    );
  }

  it("stores the change and the restated figures, and files the receipt's figures as replaced", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());

    const { saleId } = await correct(backend, receiptId, threeOff);

    expect(await stored(saleId)).toEqual({
      total: -300,
      vatBreakdown: [{ rate: "21.00", base: "-2.48", tax: "-0.52" }],
      correctsSaleId: receiptId,
      restatesSaleId: receiptId,
      restatedTotal: 600,
      restatedVatBreakdown: [{ rate: "21.00", base: "4.96", tax: "1.04" }],
      supplyDay: null,
    });
    expect(backend.requests).toEqual([
      {
        correctsSaleId: receiptId,
        reason: "article_80",
        rectifiesSaleId: receiptId,
        restatement: {
          replaced: { total: "9.00", vatBreakdown: [{ rate: "21.00", base: "7.44", tax: "1.56" }] },
          restated: { total: "6.00", vatBreakdown: [{ rate: "21.00", base: "4.96", tax: "1.04" }] },
        },
      },
    ]);
  });

  it("names the latest restatement in a second, then files the rest by differences naming that one", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());
    const { saleId: firstId } = await correct(backend, receiptId, threeOff);

    const { saleId: secondId } = await correct(backend, receiptId, threeOff);

    expect(await stored(secondId)).toMatchObject({
      total: -300,
      correctsSaleId: receiptId,
      restatesSaleId: firstId,
      restatedTotal: 300,
      restatedVatBreakdown: [{ rate: "21.00", base: "2.48", tax: "0.52" }],
    });
    expect(backend.requests[1]).toEqual({
      correctsSaleId: receiptId,
      reason: "article_80",
      rectifiesSaleId: firstId,
      restatement: {
        replaced: { total: "6.00", vatBreakdown: [{ rate: "21.00", base: "4.96", tax: "1.04" }] },
        restated: { total: "3.00", vatBreakdown: [{ rate: "21.00", base: "2.48", tax: "0.52" }] },
      },
    });

    const { saleId: restId } = await correct(backend, receiptId, threeOff);

    expect(await stored(restId)).toMatchObject({
      total: -300,
      correctsSaleId: receiptId,
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
      supplyDay: null,
    });
    expect(backend.requests[2]).toEqual({
      correctsSaleId: receiptId,
      reason: "article_80",
      rectifiesSaleId: secondId,
    });
    expect(await backend.rectifiedVersionOf(restId)).toBe(secondId);
  });

  it("restates a replacement, then that restatement, naming each latest version", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());
    const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
      recordReplacement(tx, backend, {
        origin: deviceOrigin(deviceId),
        operationDescription: "Venta en establecimiento",
        nodeId,
        seriesId: rectSeriesId,
        correctsSaleId: receiptId,
        authz: { sessionId: supervisorSessionId },
        clock: steadyClock,
      }),
    );

    const { saleId: firstId } = await correct(backend, receiptId, threeOff);
    const { saleId: secondId } = await correct(backend, receiptId, threeOff);

    expect(await stored(firstId)).toMatchObject({
      correctsSaleId: replacementId,
      restatesSaleId: replacementId,
      restatedTotal: 600,
    });
    expect(await stored(secondId)).toMatchObject({
      correctsSaleId: replacementId,
      restatesSaleId: firstId,
      restatedTotal: 300,
      restatedVatBreakdown: [{ rate: "21.00", base: "2.48", tax: "0.52" }],
    });
    // The replacement's own request comes first.
    expect(backend.requests.slice(1).map((request) => request.restatement)).toEqual([
      {
        replaced: { total: "9.00", vatBreakdown: [{ rate: "21.00", base: "7.44", tax: "1.56" }] },
        restated: { total: "6.00", vatBreakdown: [{ rate: "21.00", base: "4.96", tax: "1.04" }] },
      },
      {
        replaced: { total: "6.00", vatBreakdown: [{ rate: "21.00", base: "4.96", tax: "1.04" }] },
        restated: { total: "3.00", vatBreakdown: [{ rate: "21.00", base: "2.48", tax: "0.52" }] },
      },
    ]);
  });

  it("files by differences when the receipt already holds a correction by differences", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());
    // 1.00 off at 21%: 0.83 and 0.17, filed by differences as before restatements.
    await seedBareSale(
      suite.db,
      { deviceId, nodeId, seriesId: rectSeriesId },
      {
        total: "-1.00",
        correctsSaleId: receiptId,
        vatBreakdown: [{ rate: "21.00", base: "-0.83", tax: "-0.17" }],
      },
    );

    const { saleId } = await correct(backend, receiptId, threeOff);

    expect(await stored(saleId)).toMatchObject({
      total: -300,
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
      supplyDay: null,
    });
    expect(backend.requests).toHaveLength(1);
    expect(backend.requests[0]).toEqual({
      correctsSaleId: receiptId,
      reason: "article_80",
      rectifiesSaleId: receiptId,
    });
  });

  it("stores and files the receipt's day as the day of operation when it was issued on an earlier day", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const yesterday = new Date(BASE.getTime() - 24 * 60 * 60 * 1000);
    const { saleId: receiptId } = await sell(
      backend,
      nineEuroReceipt({
        clock: fixedClock(() => ({
          instant: yesterday,
          offsetMinutes: 60,
          confident: true,
          confidence: "anchored",
          anchorAgeSeconds: 0,
        })),
      }),
    );

    const { saleId } = await correct(backend, receiptId, threeOff);

    expect((await stored(saleId)).supplyDay).toBe("2026-02-28");
    expect(backend.requests[0]?.operationDate).toBe("2026-02-28");
  });

  it("takes the receipt's local day, not its UTC day, as the day of operation", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    // 00:30 on 28 February in Spain is still 27 February in UTC.
    const { saleId: receiptId } = await sell(
      backend,
      nineEuroReceipt({
        clock: fixedClock(() => ({
          instant: new Date("2026-02-28T00:30:00+01:00"),
          offsetMinutes: 60,
          confident: true,
          confidence: "anchored",
          anchorAgeSeconds: 0,
        })),
      }),
    );

    const { saleId } = await correct(backend, receiptId, threeOff);

    expect((await stored(saleId)).supplyDay).toBe("2026-02-28");
    expect(backend.requests[0]?.operationDate).toBe("2026-02-28");
  });

  it("compares with the correction's local day, not its UTC day", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(
      backend,
      nineEuroReceipt({
        clock: fixedClock(() => ({
          instant: new Date("2026-02-28T13:05:00+01:00"),
          offsetMinutes: 60,
          confident: true,
          confidence: "anchored",
          anchorAgeSeconds: 0,
        })),
      }),
    );

    // 00:30 on 1 March in Spain is still 28 February, the receipt's day, in UTC.
    const { saleId } = await correct(backend, receiptId, {
      ...threeOff,
      clock: fixedClock(() => ({
        instant: new Date("2026-03-01T00:30:00+01:00"),
        offsetMinutes: 60,
        confident: true,
        confidence: "anchored",
        anchorAgeSeconds: 0,
      })),
    });

    expect((await stored(saleId)).supplyDay).toBe("2026-02-28");
    expect(backend.requests[0]?.operationDate).toBe("2026-02-28");
  });

  it("stores and files no day of operation when the receipt was issued the same day", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());

    const { saleId } = await correct(backend, receiptId, threeOff);

    expect((await stored(saleId)).supplyDay).toBeNull();
    expect(backend.requests[0]).not.toHaveProperty("operationDate");
  });

  it("refuses a restatement as the invoice to correct before taking a number", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());
    const { saleId: restatementId } = await correct(backend, receiptId, threeOff);
    const salesBefore = await countRows("sales");
    const nextBefore = await rectSeriesNext();

    expect(await refusalOf(backend, restatementId, credit("0.83", "-1.00"))).toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "not_simplified" },
    });

    expect(await rectSeriesNext()).toBe(nextBefore);
    expect(await countRows("sales")).toBe(salesBefore);
    expect(backend.requests).toHaveLength(1);
  });

  it("files by differences a correction taking everything left", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());

    const { saleId } = await correct(backend, receiptId, credit("7.44", "-9.00"));

    expect(await stored(saleId)).toMatchObject({
      total: -900,
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(backend.requests).toEqual([
      { correctsSaleId: receiptId, reason: "article_80", rectifiesSaleId: receiptId },
    ]);
  });

  it("files by differences a whole-invoice credit", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());
    const [lineId] = await lineIdsOf(receiptId);

    const { saleId } = await correct(backend, receiptId, {
      total: "-9.00",
      wholeInvoice: true,
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Coffee" },
          quantity: "-1",
          unitPrice: "7.44",
          vatRate: "21.00",
          lineTotal: "-7.44",
          correctsLineId: lineId!,
        },
      ],
    });

    expect(await stored(saleId)).toMatchObject({
      total: -900,
      restatesSaleId: null,
      restatedTotal: null,
    });
    expect(backend.requests).toEqual([
      { correctsSaleId: receiptId, reason: "article_80", rectifiesSaleId: receiptId },
    ]);
  });

  it("after a restated receipt's replacement, files by differences naming the replacement", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());
    const { saleId: restatementId } = await correct(backend, receiptId, threeOff);
    const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
      recordReplacement(tx, backend, {
        origin: deviceOrigin(deviceId),
        operationDescription: "Venta en establecimiento",
        nodeId,
        seriesId: rectSeriesId,
        correctsSaleId: receiptId,
        authz: { sessionId: supervisorSessionId },
        clock: steadyClock,
      }),
    );

    const { saleId } = await correct(backend, receiptId, credit("0.83", "-1.00"));

    expect(await stored(restatementId)).toMatchObject({ restatesSaleId: receiptId });
    expect(await stored(saleId)).toMatchObject({
      total: -100,
      correctsSaleId: replacementId,
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(backend.requests.at(-1)).toEqual({
      correctsSaleId: replacementId,
      reason: "article_80",
      rectifiesSaleId: replacementId,
    });
  });

  it("files by differences a change at a rate the receipt does not carry", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());

    // No 10% on the receipt: 0.91 and 0.09 off there would leave -0.91 and -0.09.
    const { saleId } = await correct(backend, receiptId, credit("0.91", "-1.00", "10.00"));

    expect(await stored(saleId)).toMatchObject({
      total: -100,
      vatBreakdown: [{ rate: "10.00", base: "-0.91", tax: "-0.09" }],
      correctsSaleId: receiptId,
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(backend.requests).toEqual([
      { correctsSaleId: receiptId, reason: "article_80", rectifiesSaleId: receiptId },
    ]);
  });

  it("restates a change adding a rate the receipt does not carry", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());

    // No 10% on the receipt: 1.00 and 0.10 added there.
    const { saleId } = await correct(backend, receiptId, {
      total: "1.10",
      lines: [
        {
          lineNo: 1,
          name: "Cake",
          descriptions: { "es-ES": "Cake" },
          quantity: "1",
          unitPrice: "1.00",
          vatRate: "10.00",
          lineTotal: "1.00",
        },
      ],
    });

    expect(await stored(saleId)).toMatchObject({
      total: 110,
      vatBreakdown: [{ rate: "10.00", base: "1.00", tax: "0.10" }],
      correctsSaleId: receiptId,
      restatesSaleId: receiptId,
      restatedTotal: 1010,
      restatedVatBreakdown: [
        { rate: "21.00", base: "7.44", tax: "1.56" },
        { rate: "10.00", base: "1.00", tax: "0.10" },
      ],
    });
    expect(backend.requests).toEqual([
      {
        correctsSaleId: receiptId,
        reason: "article_80",
        rectifiesSaleId: receiptId,
        restatement: {
          replaced: { total: "9.00", vatBreakdown: [{ rate: "21.00", base: "7.44", tax: "1.56" }] },
          restated: {
            total: "10.10",
            vatBreakdown: [
              { rate: "21.00", base: "7.44", tax: "1.56" },
              { rate: "10.00", base: "1.00", tax: "0.10" },
            ],
          },
        },
      },
    ]);
  });

  it("restates a rate the receipt was sold at that its latest version left out", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    // 14.41: 10.00 and 2.10 at 21%, 2.10 and 0.21 at 10%.
    const { saleId: receiptId } = await sell(backend);
    const water = (quantity: string, sign: string) => ({
      lineNo: 1,
      name: "Water",
      descriptions: { "es-ES": "Water" },
      quantity,
      unitPrice: "2.10",
      vatRate: "10.00",
      lineTotal: `${sign}2.10`,
    });
    // Takes the water off: the restated receipt states 21% alone.
    const { saleId: firstId } = await correct(backend, receiptId, {
      total: "-2.31",
      lines: [water("-1", "-")],
    });

    const { saleId } = await correct(backend, receiptId, {
      total: "2.31",
      lines: [water("1", "")],
    });

    expect((await stored(firstId)).restatedVatBreakdown).toEqual([
      { rate: "21.00", base: "10.00", tax: "2.10" },
    ]);
    expect(await stored(saleId)).toMatchObject({
      restatesSaleId: firstId,
      restatedTotal: 1441,
      restatedVatBreakdown: [
        { rate: "21.00", base: "10.00", tax: "2.10" },
        { rate: "10.00", base: "2.10", tax: "0.21" },
      ],
    });
  });

  describe("a reopened bill's additions, on lines naming no receipt row", () => {
    /** Paella 10.00 and Wine 5.00, both at 10%: 15.00 and 1.50. */
    function paellaAndWine(): Partial<RecordSaleInput> {
      const dish = (lineNo: number, name: string, base: string, gross: string) => ({
        lineNo,
        name,
        descriptions: { "es-ES": name },
        quantity: "1",
        unitPrice: base,
        vatRate: "10.00",
        lineTotal: base,
        lineGross: gross,
      });
      return nineEuroReceipt({
        total: "16.50",
        lines: [dish(1, "Paella", "10.00", "11.00"), dish(2, "Wine", "5.00", "5.50")],
        settlement: {
          kind: "immediate",
          tenders: [{ method: "card", amount: "16.50", tipAmount: "0.00", settledAt: BASE }],
        },
      });
    }

    function row(
      name: string,
      quantity: string,
      vatRate: string,
      base: string,
      gross: string,
      correctsLineId?: string,
    ): RecordSaleLine {
      return {
        lineNo: 1,
        name,
        descriptions: { "es-ES": name },
        quantity,
        unitPrice: base.replace("-", ""),
        vatRate,
        lineTotal: base,
        lineGross: gross,
        ...(correctsLineId === undefined ? {} : { correctsLineId }),
      };
    }

    async function lineIds(saleId: SaleId): Promise<string[]> {
      const rows = await suite.db
        .select({ id: saleLines.id })
        .from(saleLines)
        .where(eq(saleLines.saleId, saleId))
        .orderBy(saleLines.lineNo);
      return rows.map((line) => line.id);
    }

    /** The receipt of one Paella at 10%: 10.05 and 1.01. */
    async function paellaAlone(backend: FiscalBackend): Promise<SaleId> {
      const { saleId } = await sell(
        backend,
        nineEuroReceipt({
          total: "11.06",
          lines: [row("Paella", "1", "10.00", "10.05", "11.06")],
          settlement: {
            kind: "immediate",
            tenders: [{ method: "card", amount: "11.06", tipAmount: "0.00", settledAt: BASE }],
          },
        }),
      );
      return saleId;
    }

    function split(...groups: [rate: string, base: string, tax: string][]) {
      return groups.map(([rate, base, tax]) => ({
        rate: decimal(rate),
        base: decimal(base),
        tax: decimal(tax),
      }));
    }

    it("restates the receipt with a rate it was not sold at, then restates that version", async () => {
      const backend = new KeepsRequestsBackend(suite.db);
      const { saleId: receiptId } = await sell(backend, paellaAndWine());
      const [, wineId] = await lineIds(receiptId);

      const { saleId: firstId } = await correct(backend, receiptId, {
        total: "2.42",
        lines: [row("Coffee", "1", "21.00", "2.00", "2.42")],
      });
      const { saleId: secondId } = await correct(backend, receiptId, {
        total: "-5.50",
        lines: [row("Wine", "-1", "10.00", "-5.00", "-5.50", wineId)],
      });

      expect(await stored(firstId)).toMatchObject({
        restatesSaleId: receiptId,
        restatedTotal: 1892,
        restatedVatBreakdown: [
          { rate: "10.00", base: "15.00", tax: "1.50" },
          { rate: "21.00", base: "2.00", tax: "0.42" },
        ],
      });
      expect(await stored(secondId)).toMatchObject({
        restatesSaleId: firstId,
        restatedTotal: 1342,
        restatedVatBreakdown: [
          { rate: "10.00", base: "10.00", tax: "1.00" },
          { rate: "21.00", base: "2.00", tax: "0.42" },
        ],
      });
    });

    it("restates the receipt with a rate it was not sold at, then restates that version, with the split the close sends", async () => {
      const backend = new KeepsRequestsBackend(suite.db);
      const { saleId: receiptId } = await sell(backend, paellaAndWine());
      const [, wineId] = await lineIds(receiptId);

      const { saleId: firstId } = await correct(backend, receiptId, {
        total: "2.42",
        lines: [row("Coffee", "1", "21.00", "2.00", "2.42")],
        partialVatBreakdown: split(["21.00", "2.00", "0.42"]),
      });
      const { saleId: secondId } = await correct(backend, receiptId, {
        total: "-5.50",
        lines: [row("Wine", "-1", "10.00", "-5.00", "-5.50", wineId)],
        partialVatBreakdown: split(["10.00", "-5.00", "-0.50"]),
      });

      expect(await stored(firstId)).toMatchObject({
        restatesSaleId: receiptId,
        restatedTotal: 1892,
        restatedVatBreakdown: [
          { rate: "10.00", base: "15.00", tax: "1.50" },
          { rate: "21.00", base: "2.00", tax: "0.42" },
        ],
      });
      expect(await stored(secondId)).toMatchObject({
        restatesSaleId: firstId,
        restatedTotal: 1342,
        restatedVatBreakdown: [
          { rate: "10.00", base: "10.00", tax: "1.00" },
          { rate: "21.00", base: "2.00", tax: "0.42" },
        ],
      });
    });

    it("takes all but a €0.05 dish off at 10% with the split the close sends, leaving 0.04 and 0.01", async () => {
      const backend = new KeepsRequestsBackend(suite.db);
      const { saleId: receiptId } = await sell(
        backend,
        nineEuroReceipt({
          total: "11.05",
          lines: [
            row("Paella", "1", "10.00", "10.00", "11.00"),
            { ...row("Sweet", "1", "10.00", "0.05", "0.05"), lineNo: 2 },
          ],
          vatBreakdown: split(["10.00", "10.05", "1.00"]),
          settlement: {
            kind: "immediate",
            tenders: [{ method: "card", amount: "11.05", tipAmount: "0.00", settledAt: BASE }],
          },
        }),
      );
      const [paellaId] = await lineIds(receiptId);

      // Priced fresh, the Sweet alone is 0.04 and 0.01: 0.05 and 0.00 is a pair AEAT refuses.
      const { saleId } = await correct(backend, receiptId, {
        total: "-11.00",
        lines: [row("Paella", "-1", "10.00", "-10.01", "-11.00", paellaId)],
        partialVatBreakdown: split(["10.00", "-10.01", "-0.99"]),
      });

      expect(await stored(saleId)).toMatchObject({
        total: -1100,
        vatBreakdown: [{ rate: "10.00", base: "-10.01", tax: "-0.99" }],
        restatesSaleId: receiptId,
        restatedTotal: 5,
        restatedVatBreakdown: [{ rate: "10.00", base: "0.04", tax: "0.01" }],
      });
    });

    it("restates to the cent a split sent as the fresh pricing less the last version", async () => {
      const backend = new KeepsRequestsBackend(suite.db);
      const receiptId = await paellaAlone(backend);

      // Priced fresh, 14.41 is 13.10 and 1.31, 0.30 more than 1.01; 10% of 3.05 alone rounds to 0.31.
      const { saleId } = await correct(backend, receiptId, {
        total: "3.35",
        lines: [row("Bread", "1", "10.00", "3.05", "3.35")],
        partialVatBreakdown: [
          { rate: decimal("10.00"), base: decimal("3.05"), tax: decimal("0.30") },
        ],
      });

      expect(await stored(saleId)).toMatchObject({
        total: 335,
        vatBreakdown: [{ rate: "10.00", base: "3.05", tax: "0.30" }],
        restatesSaleId: receiptId,
        restatedTotal: 1441,
        restatedVatBreakdown: [{ rate: "10.00", base: "13.10", tax: "1.31" }],
      });
    });

    it("checks a split lowering a receipt row after an earlier correction added a dish at its rate", async () => {
      const backend = new KeepsRequestsBackend(suite.db);
      const { saleId: receiptId } = await sell(backend, paellaAndWine());
      const [paellaId] = await lineIds(receiptId);
      const { saleId: firstId } = await correct(backend, receiptId, {
        total: "2.20",
        lines: [row("Coffee", "1", "10.00", "2.00", "2.20")],
      });

      const { saleId } = await correct(backend, receiptId, {
        total: "-1.10",
        lines: [row("Paella", "-1", "10.00", "-1.00", "-1.10", paellaId)],
        partialVatBreakdown: [
          { rate: decimal("10.00"), base: decimal("-1.00"), tax: decimal("-0.10") },
        ],
      });

      expect(await stored(saleId)).toMatchObject({
        total: -110,
        vatBreakdown: [{ rate: "10.00", base: "-1.00", tax: "-0.10" }],
        restatesSaleId: firstId,
      });
    });

    it("takes a receipt row off at a rate an earlier correction added a dish at, as fresh pricing gives it", async () => {
      const backend = new KeepsRequestsBackend(suite.db);
      const receiptId = await paellaAlone(backend);
      const [paellaId] = await lineIds(receiptId);
      const { saleId: firstId } = await correct(backend, receiptId, {
        total: "3.35",
        lines: [row("Bread", "1", "10.00", "3.05", "3.35")],
        partialVatBreakdown: split(["10.00", "3.05", "0.30"]),
      });

      // Priced fresh, the Bread alone is 3.05 and 0.30: less the 13.10 and 1.31 the first left.
      const { saleId } = await correct(backend, receiptId, {
        total: "-11.06",
        lines: [row("Paella", "-1", "10.00", "-10.05", "-11.06", paellaId)],
        partialVatBreakdown: split(["10.00", "-10.05", "-1.01"]),
      });

      expect(await stored(saleId)).toMatchObject({
        total: -1106,
        restatesSaleId: firstId,
        restatedTotal: 335,
        restatedVatBreakdown: [{ rate: "10.00", base: "3.05", tax: "0.30" }],
      });
    });

    it("refuses with sale.correction_breakdown_invalid, taking no number, a split whose VAT is not its added lines' gross less their base", async () => {
      const backend = new KeepsRequestsBackend(suite.db);
      const receiptId = await paellaAlone(backend);

      // The till prices a 3.36 Bread at 3.05 and 0.31: a 0.30 split leaves a cent of its gross out.
      const refusal = await refusalOf(backend, receiptId, {
        total: "3.35",
        lines: [row("Bread", "1", "10.00", "3.05", "3.36")],
        partialVatBreakdown: split(["10.00", "3.05", "0.30"]),
      });

      expect(refusal).toMatchObject({ code: "sale.correction_breakdown_invalid" });
      expect(await rectSeriesNext()).toBe(1);
      expect(backend.requests).toHaveLength(0);
    });

    it.each([
      { name: "files", tenPercent: "0.10", twentyOnePercent: "0.21", code: undefined },
      {
        name: "refuses with sale.correction_breakdown_invalid",
        tenPercent: "0.20",
        twentyOnePercent: "0.11",
        code: "sale.correction_breakdown_invalid",
      },
    ])(
      "$name a split of 2.31 added at 10% and 21% whose VAT is $tenPercent and $twentyOnePercent",
      async ({ tenPercent, twentyOnePercent, code }) => {
        const backend = new KeepsRequestsBackend(suite.db);
        const { saleId: receiptId } = await sell(backend, paellaAndWine());
        const coffee = row("Coffee", "1", "10.00", "1.00", "1.10");
        const tea = { ...row("Tea", "1", "21.00", "1.00", "1.21"), lineNo: 2 };

        const change = {
          total: "2.31",
          lines: [coffee, tea],
          partialVatBreakdown: split(
            ["10.00", "1.00", tenPercent],
            ["21.00", "1.00", twentyOnePercent],
          ),
        };

        if (code === undefined) {
          const { saleId } = await correct(backend, receiptId, change);
          expect((await stored(saleId)).vatBreakdown).toEqual([
            { rate: "10.00", base: "1.00", tax: "0.10" },
            { rate: "21.00", base: "1.00", tax: "0.21" },
          ]);
        } else {
          expect(await refusalOf(backend, receiptId, change)).toMatchObject({ code });
          expect(await rectSeriesNext()).toBe(1);
          expect(backend.requests).toHaveLength(0);
        }
      },
    );

    it("refuses with sale.correction_breakdown_invalid, taking no number, a line naming no row that takes more at a rate than was added there", async () => {
      const backend = new KeepsRequestsBackend(suite.db);
      const { saleId: receiptId } = await sell(backend, paellaAndWine());
      await correct(backend, receiptId, {
        total: "1.21",
        lines: [row("Tea", "1", "21.00", "1.00", "1.21")],
        partialVatBreakdown: split(["21.00", "1.00", "0.21"]),
      });
      const next = await rectSeriesNext();

      // The bill stays at 15.29, but 21% stands at 1.21 and this takes 2.42 off there.
      const refusal = await refusalOf(backend, receiptId, {
        total: "-2.42",
        lines: [row("Tea", "-2", "21.00", "-2.00", "-2.42")],
        partialVatBreakdown: split(["21.00", "-2.00", "-0.42"]),
      });

      expect(refusal).toMatchObject({ code: "sale.correction_breakdown_invalid" });
      expect(await rectSeriesNext()).toBe(next);
      expect(backend.requests).toHaveLength(1);
    });
  });

  it("refuses with sale.correction_breakdown_invalid, writing nothing and taking no number, when the restated split would not add up to the restated total", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    // 14.41: 10.00 and 2.10 at 21%, 2.10 and 0.21 at 10%.
    const { saleId: receiptId } = await sell(backend);
    const salesBefore = await countRows("sales");

    // Its lines derive 1.00 and 0.21, which add up to 1.21, not the 1.00 it states.
    const refusal = await refusalOf(backend, receiptId, {
      ...credit("1.00", "-1.00"),
    });

    expect(refusal).toBeInstanceOf(AppError);
    expect(refusal).toMatchObject({ code: "sale.correction_breakdown_invalid", params: {} });
    expect(await rectSeriesNext()).toBe(1);
    expect(await countRows("sales")).toBe(salesBefore);
    expect(backend.requests).toHaveLength(0);
  });

  it.each([
    // 2.10 and 0.21 at 10%; 4.40 off there would leave -1.90 and -0.19.
    {
      change: credit("4.00", "-4.40", "10.00"),
      total: -440,
      base: "-4.00",
      tax: "-0.40",
      rate: "10.00",
    },
    // No 0% on the receipt: 1.00 off there would leave -1.00 and no VAT.
    {
      change: credit("1.00", "-1.00", "0.00"),
      total: -100,
      base: "-1.00",
      tax: "0.00",
      rate: "0.00",
    },
  ])(
    "files by differences a change whose restatement would leave the $rate rate below zero",
    async ({ change, total, base, tax, rate }) => {
      const backend = new KeepsRequestsBackend(suite.db);
      const { saleId: receiptId } = await sell(backend);

      const { saleId } = await correct(backend, receiptId, change);

      expect(await stored(saleId)).toMatchObject({
        total,
        vatBreakdown: [{ rate, base, tax }],
        correctsSaleId: receiptId,
        restatesSaleId: null,
        restatedTotal: null,
        restatedVatBreakdown: null,
      });
      expect(backend.requests).toEqual([
        { correctsSaleId: receiptId, reason: "article_80", rectifiesSaleId: receiptId },
      ]);
    },
  );

  it("files by differences a change whose restatement would leave a rate's VAT below zero above a positive base", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend);
    // Each takes 0.95 and 0.10 at 10%, leaving 0.20 and 0.01 there after both.
    let latest: SaleId = receiptId;
    for (let i = 0; i < 2; i++) {
      ({ saleId: latest } = await correct(backend, receiptId, {
        ...credit("0.95", "-1.05", "10.00"),
      }));
    }

    // 0.15 and 0.02 would leave 0.05 and -0.01, which no record may state.
    const { saleId } = await correct(backend, receiptId, {
      ...credit("0.15", "-0.17", "10.00"),
    });

    expect(await stored(saleId)).toMatchObject({
      total: -17,
      vatBreakdown: [{ rate: "10.00", base: "-0.15", tax: "-0.02" }],
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(backend.requests).toHaveLength(3);
    expect(backend.requests[2]).toEqual({
      correctsSaleId: receiptId,
      reason: "article_80",
      rectifiesSaleId: latest,
    });
  });

  it("files as a substitution a change whose usual split would leave VAT on no base, moving a cent to the base", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    // Ten coffees at 1.20, each 0.99 and 0.21 at 21%: 9.90 and 2.10.
    const coffee = (lineNo: number): RecordSaleLine => ({
      lineNo,
      name: "Coffee",
      descriptions: { "es-ES": "Coffee" },
      quantity: "1",
      unitPrice: "0.99",
      vatRate: "21.00",
      lineTotal: "0.99",
      lineGross: "1.20",
    });
    const { saleId: receiptId } = await sell(
      backend,
      nineEuroReceipt({
        total: "12.00",
        lines: Array.from({ length: 10 }, (_, index) => coffee(index + 1)),
        vatBreakdown: [{ rate: decimal("21.00"), base: decimal("9.90"), tax: decimal("2.10") }],
        settlement: {
          kind: "immediate",
          tenders: [{ method: "card", amount: "12.00", tipAmount: "0.00", settledAt: BASE }],
        },
      }),
    );
    const lineIds = (
      await suite.db
        .select({ id: saleLines.id })
        .from(saleLines)
        .where(eq(saleLines.saleId, receiptId))
        .orderBy(saleLines.lineNo)
    ).map((row) => row.id);

    // 9.90 and 2.08 off would leave 0.00 and 0.02, which no record may state; 9.89 and 2.09 leave 0.01 and 0.01.
    const { saleId } = await correct(backend, receiptId, {
      total: "-11.98",
      lines: lineIds.map((id, index) => ({
        ...coffee(index + 1),
        quantity: "-1",
        lineTotal: index < 9 ? "-0.99" : "-0.98",
        lineGross: index < 8 ? "-1.20" : "-1.19",
        correctsLineId: id,
      })),
      partialVatBreakdown: [
        { rate: decimal("21.00"), base: decimal("-9.89"), tax: decimal("-2.09") },
      ],
    });

    expect(await stored(saleId)).toMatchObject({
      total: -1198,
      vatBreakdown: [{ rate: "21.00", base: "-9.89", tax: "-2.09" }],
      restatesSaleId: receiptId,
      restatedTotal: 2,
      restatedVatBreakdown: [{ rate: "21.00", base: "0.01", tax: "0.01" }],
    });
    expect(backend.requests).toEqual([
      {
        correctsSaleId: receiptId,
        reason: "article_80",
        rectifiesSaleId: receiptId,
        restatement: {
          replaced: {
            total: "12.00",
            vatBreakdown: [{ rate: "21.00", base: "9.90", tax: "2.10" }],
          },
          restated: { total: "0.02", vatBreakdown: [{ rate: "21.00", base: "0.01", tax: "0.01" }] },
        },
      },
    ]);
  });

  it("files by differences a change sent as lines whose restatement would state VAT on no base", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    // Ten coffees at 1.20, each 0.99 and 0.21 at 21%: 9.90 and 2.10.
    const coffee = (lineNo: number): RecordSaleLine => ({
      lineNo,
      name: "Coffee",
      descriptions: { "es-ES": "Coffee" },
      quantity: "1",
      unitPrice: "0.99",
      vatRate: "21.00",
      lineTotal: "0.99",
      lineGross: "1.20",
    });
    const { saleId: receiptId } = await sell(
      backend,
      nineEuroReceipt({
        total: "12.00",
        lines: Array.from({ length: 10 }, (_, index) => coffee(index + 1)),
        vatBreakdown: [{ rate: decimal("21.00"), base: decimal("9.90"), tax: decimal("2.10") }],
        settlement: {
          kind: "immediate",
          tenders: [{ method: "card", amount: "12.00", tipAmount: "0.00", settledAt: BASE }],
        },
      }),
    );
    const lineIds = (
      await suite.db
        .select({ id: saleLines.id })
        .from(saleLines)
        .where(eq(saleLines.saleId, receiptId))
        .orderBy(saleLines.lineNo)
    ).map((row) => row.id);

    // Sent as lines, its VAT is worked out from their bases: 9.90 and 2.08 off would leave 0.00 and
    // 0.02, which no record may state.
    const { saleId } = await correct(backend, receiptId, {
      total: "-11.98",
      lines: lineIds.map((id, index) => ({
        ...coffee(index + 1),
        quantity: "-1",
        lineTotal: "-0.99",
        lineGross: index < 8 ? "-1.20" : "-1.19",
        correctsLineId: id,
      })),
    });

    expect(await stored(saleId)).toMatchObject({
      total: -1198,
      vatBreakdown: [{ rate: "21.00", base: "-9.90", tax: "-2.08" }],
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(backend.requests).toEqual([
      { correctsSaleId: receiptId, reason: "article_80", rectifiesSaleId: receiptId },
    ]);
  });

  it("files by differences a change whose restatement would state no VAT on a base whose VAT rounds to a cent", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    // Three beers at 3.00, each 2.73 and 0.27 at 10%: 8.19 and 0.81.
    const beer = (lineNo: number): RecordSaleLine => ({
      lineNo,
      name: "Beer",
      descriptions: { "es-ES": "Beer" },
      quantity: "1",
      unitPrice: "2.73",
      vatRate: "10.00",
      lineTotal: "2.73",
      lineGross: "3.00",
    });
    const { saleId: receiptId } = await sell(
      backend,
      nineEuroReceipt({
        lines: [beer(1), beer(2), beer(3)],
        vatBreakdown: [{ rate: decimal("10.00"), base: decimal("8.19"), tax: decimal("0.81") }],
      }),
    );

    // 8.14 and 0.81 off would leave 0.05 and 0.00, though 10% of 0.05 rounds to a cent.
    const { saleId } = await correct(backend, receiptId, {
      ...credit("8.14", "-8.95", "10.00"),
    });

    expect(await stored(saleId)).toMatchObject({
      total: -895,
      vatBreakdown: [{ rate: "10.00", base: "-8.14", tax: "-0.81" }],
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(backend.requests).toEqual([
      { correctsSaleId: receiptId, reason: "article_80", rectifiesSaleId: receiptId },
    ]);
  });

  describe("a restated rate whose VAT is 10.00 or more from its base times the rate", () => {
    /** 22.11 at 21%: 10.01 and 12.10, 9.9979 from 21% of 10.01, a split it was handed. */
    function farOffReceipt(): Partial<RecordSaleInput> {
      return nineEuroReceipt({
        total: "22.11",
        lines: [
          {
            lineNo: 1,
            name: "Coffee",
            descriptions: { "es-ES": "Coffee" },
            quantity: "1",
            unitPrice: "10.01",
            vatRate: "21.00",
            lineTotal: "10.01",
          },
        ],
        vatBreakdown: [{ rate: decimal("21.00"), base: decimal("10.01"), tax: decimal("12.10") }],
        settlement: {
          kind: "immediate",
          tenders: [{ method: "card", amount: "22.11", tipAmount: "0.00", settledAt: BASE }],
        },
      });
    }
    const change = (sign: "" | "-") => ({
      total: `${sign}0.04`,
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Coffee" },
          quantity: `${sign}1`,
          unitPrice: "0.03",
          vatRate: "21.00",
          lineTotal: `${sign}0.03`,
        },
      ],
    });

    it("files by differences a change taking it there", async () => {
      const backend = new KeepsRequestsBackend(suite.db);
      const { saleId: receiptId } = await sell(backend, farOffReceipt());

      // 0.03 and 0.01 added would restate 10.04 and 12.11, 10.0016 from 21% of 10.04.
      const { saleId } = await correct(backend, receiptId, change(""));

      expect(await stored(saleId)).toMatchObject({
        total: 4,
        vatBreakdown: [{ rate: "21.00", base: "0.03", tax: "0.01" }],
        restatesSaleId: null,
        restatedTotal: null,
        restatedVatBreakdown: null,
      });
      expect(backend.requests).toEqual([
        { correctsSaleId: receiptId, reason: "article_80", rectifiesSaleId: receiptId },
      ]);
    });

    it("restates a change keeping it within 10.00", async () => {
      const backend = new KeepsRequestsBackend(suite.db);
      const { saleId: receiptId } = await sell(backend, farOffReceipt());

      // 9.98 and 12.09, 9.9942 from 21% of 9.98.
      const { saleId } = await correct(backend, receiptId, change("-"));

      expect(await stored(saleId)).toMatchObject({
        restatesSaleId: receiptId,
        restatedTotal: 2207,
        restatedVatBreakdown: [{ rate: "21.00", base: "9.98", tax: "12.09" }],
      });
    });
  });

  it("files by differences a change whose restated total would reach 100,000,000.00", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());

    // 82,644,620.66 and 17,355,370.34 at 21%: the receipt would restate at 100,000,000.00.
    const { saleId } = await correct(backend, receiptId, {
      total: "99999991.00",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Coffee" },
          quantity: "1",
          unitPrice: "82644620.66",
          vatRate: "21.00",
          lineTotal: "82644620.66",
        },
      ],
    });

    expect(await stored(saleId)).toMatchObject({
      total: 9_999_999_100,
      vatBreakdown: [{ rate: "21.00", base: "82644620.66", tax: "17355370.34" }],
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(backend.requests).toEqual([
      { correctsSaleId: receiptId, reason: "article_80", rectifiesSaleId: receiptId },
    ]);
  });

  it("refuses when the receipt's corrections do not add up to its latest version's figures", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());
    // Restated as 5.00, though 9.00 less 3.00 is 6.00.
    await seedRestatement(receiptId, "5.00", "4.13", "0.87");
    const salesBefore = await countRows("sales");
    const nextBefore = await rectSeriesNext();

    expect(await refusalOf(backend, receiptId, { ...credit("0.83", "-1.00") })).toMatchObject({
      code: "sale.correction_history_unusable",
    });

    expect(await rectSeriesNext()).toBe(nextBefore);
    expect(await countRows("sales")).toBe(salesBefore);
    expect(backend.requests).toHaveLength(0);
  });

  /** A 9.00 receipt at 21% of a beer (3.00: 2.48 and 0.52) and chips (6.00: 4.96 and 1.04). */
  function beerAndChips(): Partial<RecordSaleInput> {
    const item = (lineNo: number, name: string, base: string, gross: string) => ({
      lineNo,
      name,
      descriptions: { "es-ES": name },
      quantity: "1",
      unitPrice: base,
      vatRate: "21.00",
      lineTotal: base,
      lineGross: gross,
    });
    return nineEuroReceipt({
      lines: [item(1, "Beer", "2.48", "3.00"), item(2, "Chips", "4.96", "6.00")],
    });
  }

  /** A restatement taking `gross` (its base `base`) off the invoice line `lineId`, its split
   * derived from its line. */
  function off(lineId: string, base: string, gross: string): Partial<RecordCorrectionInput> {
    return {
      total: `-${gross}`,
      lines: [
        {
          lineNo: 1,
          name: "Beer",
          descriptions: { "es-ES": "Beer" },
          quantity: "-1",
          unitPrice: base,
          vatRate: "21.00",
          lineTotal: `-${base}`,
          lineGross: `-${gross}`,
          correctsLineId: lineId,
        },
      ],
    };
  }

  async function lineIdsOf(saleId: SaleId): Promise<string[]> {
    const rows = await suite.db
      .select({ id: saleLines.id })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId))
      .orderBy(saleLines.lineNo);
    return rows.map((row) => row.id);
  }

  it("files by differences a change taking more off a line than the versions left of it", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, beerAndChips());
    const [beer] = await lineIdsOf(receiptId);

    // 3.63 off the 3.00 beer, though the receipt's 9.00 would leave 5.37.
    const { saleId: first } = await correct(backend, receiptId, off(beer!, "3.00", "3.63"));

    expect(await stored(first)).toMatchObject({
      total: -363,
      correctsSaleId: receiptId,
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(backend.requests).toEqual([
      { correctsSaleId: receiptId, reason: "article_80", rectifiesSaleId: receiptId },
    ]);

    const { saleId: otherId } = await sell(backend, beerAndChips());
    const [otherBeer] = await lineIdsOf(otherId);
    const { saleId: restatement } = await correct(
      backend,
      otherId,
      off(otherBeer!, "0.83", "1.00"),
    );
    // 2.01 off what is left of the beer, 2.00.
    const { saleId: second } = await correct(backend, otherId, off(otherBeer!, "1.66", "2.01"));

    expect(await stored(restatement)).toMatchObject({ restatesSaleId: otherId });
    expect(await stored(second)).toMatchObject({
      total: -201,
      correctsSaleId: otherId,
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(backend.requests.at(-1)).toEqual({
      correctsSaleId: otherId,
      reason: "article_80",
      rectifiesSaleId: restatement,
    });
  });

  it("refuses as unusable history, before the number, a stored version that already took more off a line than it has", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, beerAndChips());
    const [beer, chips] = await lineIdsOf(receiptId);
    // Stored without core's writer: 3.63 off the 3.00 beer.
    const stored = await seedBareSale(
      suite.db,
      { deviceId, nodeId, seriesId: rectSeriesId },
      {
        total: "-3.63",
        correctsSaleId: receiptId,
        vatBreakdown: [{ rate: "21.00", base: "-3.00", tax: "-0.63" }],
        restatesSaleId: receiptId,
        restatedTotal: "5.37",
        restatedVatBreakdown: [{ rate: "21.00", base: "4.44", tax: "0.93" }],
      },
    );
    const [copy] = await suite.db.select().from(saleLines).where(eq(saleLines.id, beer!));
    await suite.db.insert(saleLines).values({
      ...copy!,
      id: crypto.randomUUID(),
      saleId: stored,
      quantity: -1000,
      lineTotal: -300,
      lineGross: -363,
      correctsLineId: beer!,
    });
    const salesBefore = await countRows("sales");
    const nextBefore = await rectSeriesNext();

    expect(await refusalOf(backend, receiptId, off(chips!, "0.83", "1.00"))).toMatchObject({
      code: "sale.correction_history_unusable",
    });
    expect(await rectSeriesNext()).toBe(nextBefore);
    expect(await countRows("sales")).toBe(salesBefore);
    expect(backend.requests).toHaveLength(0);
  });

  it("counts a change's own rows with no stored gross in line order, as the corrected bill does, filing by differences one past a line", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const item = (lineNo: number, base: string, gross: string) => ({
      lineNo,
      name: `Tapa ${lineNo}`,
      descriptions: { "es-ES": `Tapa ${lineNo}` },
      quantity: "1",
      unitPrice: base,
      vatRate: "21.00",
      lineTotal: base,
      lineGross: gross,
    });
    const { saleId: receiptId } = await sell(
      backend,
      nineEuroReceipt({
        total: "4.24",
        lines: [item(1, "1.02", "1.24"), item(2, "2.48", "3.00")],
        settlement: {
          kind: "immediate",
          tenders: [{ method: "card", amount: "4.24", tipAmount: "0.00", settledAt: BASE }],
        },
      }),
    );
    const [first, second] = await lineIdsOf(receiptId);
    const back = (lineNo: number, lineId: string) => ({
      lineNo,
      name: `Tapa ${lineNo}`,
      descriptions: { "es-ES": `Tapa ${lineNo}` },
      quantity: "-1",
      unitPrice: "1.03",
      vatRate: "21.00",
      lineTotal: "-1.03",
      correctsLineId: lineId,
    });
    const nextBefore = await rectSeriesNext();

    // Two 1.03 rows with no gross, given line 2 first: 1.25 each on its own, the band 2.49, so the
    // row last in line order is worth 1.24 and line 1's, 1.25, is more than its 1.24.
    const { saleId } = await correct(backend, receiptId, {
      total: "-2.49",
      lines: [back(2, second!), back(1, first!)],
    });

    expect(await stored(saleId)).toMatchObject({
      total: -249,
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(await rectSeriesNext()).toBe(nextBefore! + 1);
  });

  it("files a restatement taking exactly what the versions left of a line", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, beerAndChips());
    const [beer] = await lineIdsOf(receiptId);
    await correct(backend, receiptId, off(beer!, "0.83", "1.00"));

    const { saleId } = await correct(backend, receiptId, off(beer!, "1.65", "2.00"));

    expect(await stored(saleId)).toMatchObject({
      total: -200,
      restatedTotal: 600,
      restatedVatBreakdown: [{ rate: "21.00", base: "4.96", tax: "1.04" }],
    });
  });

  it("files by differences a change taking more off a set menu's dish's own price than it has, though its share is left", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    // A set menu divided over one dish: 8.00 of its 9.00 is the set menu's share.
    const { saleId: receiptId } = await sell(
      backend,
      nineEuroReceipt({
        lines: [
          {
            lineNo: 1,
            name: "Lunch",
            descriptions: { "es-ES": "Lunch" },
            quantity: "1",
            unitPrice: "0.00",
            vatRate: "21.00",
            lineTotal: "0.00",
            lineGross: "0.00",
            setMenuRole: "set_menu",
            setMenuPart: decimal("-8.00"),
          },
          {
            lineNo: 2,
            name: "Burger",
            descriptions: { "es-ES": "Burger" },
            quantity: "1",
            unitPrice: "7.44",
            vatRate: "21.00",
            lineTotal: "7.44",
            lineGross: "9.00",
            setMenuRole: "dish",
            setMenuPart: decimal("8.00"),
          },
        ],
      }),
    );
    const [, burger] = await lineIdsOf(receiptId);
    const nextBefore = await rectSeriesNext();

    // 2.00 off the burger's own 1.00, naming none of its share.
    const { saleId } = await correct(backend, receiptId, off(burger!, "1.65", "2.00"));

    expect(await stored(saleId)).toMatchObject({
      total: -200,
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
    expect(await rectSeriesNext()).toBe(nextBefore! + 1);
    expect(backend.requests).toEqual([
      { correctsSaleId: receiptId, reason: "article_80", rectifiesSaleId: receiptId },
    ]);
  });

  it("refuses when the corrections' split disagrees with the latest version's, though the totals agree", async () => {
    const backend = new KeepsRequestsBackend(suite.db);
    const { saleId: receiptId } = await sell(backend, nineEuroReceipt());
    await seedRestatement(receiptId, "6.00", "5.00", "1.00");

    await expect(correct(backend, receiptId, { ...credit("0.83", "-1.00") })).rejects.toMatchObject(
      { code: "sale.correction_history_unusable" },
    );
    expect(backend.requests).toHaveLength(0);
  });
});
