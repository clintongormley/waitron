import { DatabaseSync } from "node:sqlite";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decimal, deviceOrigin } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import type { TrustedClock } from "@waitron/fiscal";
import {
  CORE_MIGRATIONS,
  captureError,
  returnedSaleBills,
  saleLines,
  saleReissues,
  sales,
  withTransaction,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedNode, seedPerson, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { previewCorrectionAmounts } from "./correction-history.js";
import {
  correctionTargetFor,
  correctionTargetsFor,
  earlierCorrectionTotalsOf,
  earlierCorrectionsOf,
  latestVersionOf,
  rowsAddedByCorrections,
  versionNamedBySql,
} from "./correction-target.js";
import { recordCorrection } from "./record-correction.js";
import { figuresOfVersion } from "./restatement-figures.js";
import { recordReplacement } from "./record-replacement.js";
import { seedBareSale, seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

const clock: TrustedClock = {
  now: () => ({
    instant: new Date("2026-10-05T13:05:00+02:00"),
    offsetMinutes: 120,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("not used");
  },
  currentAnchor: () => null,
};

let seed: { deviceId: DeviceId; nodeId: NodeId; seriesId: SeriesId };
let rectSeriesId: SeriesId;
let invoiceNumber = 0;

beforeEach(async () => {
  invoiceNumber = 0;
  seed = await seedTaxpayer(suite.db);
  rectSeriesId = await seedCorrectiveSeries(suite.db, seed.nodeId);
});

function sale(overrides: Parameters<typeof seedBareSale>[2] = {}): Promise<SaleId> {
  invoiceNumber += 1;
  return seedBareSale(suite.db, seed, { invoiceNumber, ...overrides });
}

async function supervisorSession(): Promise<string> {
  const [person] = await seedPersons(suite.db, {
    displayName: "P supervisor",
    pinHash: hashPin("1234"),
    role: "supervisor",
  });
  const { deviceId: till } = await seedDevice(suite.db, {});
  const session = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId: till, personId: person!.id, pin: "1234" }),
  );
  return session.id;
}

/** Receipt FS/123 (€9.00), refunded €3.00 by an R5, credited −€6.00 and made full invoice FF/12. */
async function reissued(): Promise<{ receipt: SaleId; credit: SaleId; invoice: SaleId }> {
  const receipt = await sale({ total: "9.00" });
  await sale({ total: "-3.00", correctsSaleId: receipt });
  const credit = await sale({ total: "-6.00", creditsSaleId: receipt });
  const invoice = await sale({ total: "6.00", counterpartyTaxId: "B99999999" });
  await suite.db
    .insert(saleReissues)
    .values({ originalSaleId: receipt, creditSaleId: credit, invoiceSaleId: invoice });
  return { receipt, credit, invoice };
}

function targetOf(saleId: SaleId): Promise<SaleId> {
  return withTransaction(suite.db, (tx) => correctionTargetFor(tx, saleId));
}

describe("correctionTargetFor", () => {
  it("answers the full invoice for a reissued receipt and for the full invoice itself", async () => {
    const { receipt, invoice } = await reissued();
    expect(await targetOf(receipt)).toBe(invoice);
    expect(await targetOf(invoice)).toBe(invoice);
  });

  it("answers the full invoice for the replacement of a receipt that was then reissued", async () => {
    const receipt = await sale({ total: "9.00" });
    const replacement = await sale({
      total: "9.00",
      correctsSaleId: receipt,
      replacesOriginal: true,
    });
    const credit = await sale({ total: "-9.00", creditsSaleId: receipt });
    const invoice = await sale({ total: "9.00", counterpartyTaxId: "B99999999" });
    await suite.db
      .insert(saleReissues)
      .values({ originalSaleId: receipt, creditSaleId: credit, invoiceSaleId: invoice });
    expect(await targetOf(receipt)).toBe(invoice);
    expect(await targetOf(replacement)).toBe(invoice);
  });

  it("replaces a receipt already made a full invoice, and still answers the full invoice for the receipt and for that replacement", async () => {
    const { receipt, invoice } = await reissued();
    const sessionId = await supervisorSession();
    const backend = new FakeFiscalBackend(suite.db);
    const { saleId: replacement } = await withTransaction(suite.db, async (tx) => {
      await backend.registerNode(tx, seed.nodeId);
      await backend.recordSale(tx, {
        origin: deviceOrigin(seed.deviceId),
        nodeId: seed.nodeId,
        saleId: receipt,
        seriesId: seed.seriesId,
        seriesCode: "A",
        invoiceNumber: 1,
        issuedAt: new Date("2026-03-01T12:00:00Z"),
        offsetMinutes: 0,
        descriptionOfOperation: "Sale on premises",
        total: decimal("9.00"),
        vatBreakdown: [],
        counterparty: null,
      });
      return recordReplacement(tx, backend, {
        operationDescription: "Sale on premises",
        origin: deviceOrigin(seed.deviceId),
        nodeId: seed.nodeId,
        seriesId: rectSeriesId,
        correctsSaleId: receipt,
        authz: { sessionId },
        clock,
      });
    });
    expect(await targetOf(receipt)).toBe(invoice);
    expect(await targetOf(replacement)).toBe(invoice);
  });

  it("answers the full invoice's replacement when it has one", async () => {
    const { receipt, invoice } = await reissued();
    const r4 = await sale({
      total: "6.00",
      correctsSaleId: invoice,
      replacesOriginal: true,
      counterpartyTaxId: "B99999999",
    });
    expect(await targetOf(receipt)).toBe(r4);
    expect(await targetOf(invoice)).toBe(r4);
  });

  it("keeps the successor's replacement even when the first box takes over again", async () => {
    const original = await sale();
    const old = seed.nodeId;
    const current = await seedNode(suite.db);
    const operator = await seedPerson(suite.db, { displayName: "Operator" });
    const activate = (source: NodeId, destination: NodeId) =>
      suite.db.run(sql`insert into handover_activations values (${source}, 'emergency', ${source},
        ${destination}, '{}', ${operator}, '2026-10-05T11:00:00.000Z')`);
    activate(old, current);
    const replace = () => sale({ correctsSaleId: original, replacesOriginal: true });
    seed = { ...seed, nodeId: current };
    const standing = await replace();
    seed = { ...seed, nodeId: old };
    const returned = await replace();
    expect(await targetOf(original)).toBe(standing);
    expect(await targetOf(returned)).toBe(standing);
    activate(current, old);
    expect(await targetOf(original)).toBe(standing);
  });

  it("answers the credit for the credit", async () => {
    const { credit } = await reissued();
    expect(await targetOf(credit)).toBe(credit);
  });

  it("still answers a receipt's replacement, and a sale with neither itself", async () => {
    const receipt = await sale({ total: "9.00" });
    const replacement = await sale({
      total: "9.00",
      correctsSaleId: receipt,
      replacesOriginal: true,
    });
    const plain = await sale({ total: "4.00" });
    expect(await targetOf(receipt)).toBe(replacement);
    expect(await targetOf(plain)).toBe(plain);
  });
});

describe("correctionTargetsFor", () => {
  /** One sale of each shape, and the target `correctionTargetFor` answers for it. */
  async function shapes(): Promise<[SaleId, SaleId][]> {
    const plain = await sale({ total: "4.00" });
    const { receipt, invoice, credit } = await reissued();
    const replacedReceipt = await sale({ total: "9.00" });
    const receiptReplacement = await sale({
      total: "9.00",
      correctsSaleId: replacedReceipt,
      replacesOriginal: true,
    });
    const reissuedReplacement = await sale({
      total: "9.00",
      correctsSaleId: receipt,
      replacesOriginal: true,
    });
    const replaced = await reissued();
    const r4 = await sale({
      total: "6.00",
      correctsSaleId: replaced.invoice,
      replacesOriginal: true,
      counterpartyTaxId: "B99999999",
    });
    return [
      [plain, plain],
      [receipt, invoice],
      [invoice, invoice],
      [credit, credit],
      [replacedReceipt, receiptReplacement],
      [reissuedReplacement, invoice],
      [replaced.receipt, r4],
      [replaced.invoice, r4],
    ];
  }

  async function targetsOf(saleIds: SaleId[]) {
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    try {
      const targets = await withTransaction(suite.db, (tx) => correctionTargetsFor(tx, saleIds));
      return { targets, statements: prepare.mock.calls.length };
    } finally {
      prepare.mockRestore();
    }
  }

  it("answers every sale's target as correctionTargetFor does, in the same statements for three of each shape as for one", async () => {
    const one = await shapes();
    const three = [...one, ...(await shapes()), ...(await shapes())];

    const ofOne = await targetsOf(one.map(([saleId]) => saleId));
    const ofThree = await targetsOf(three.map(([saleId]) => saleId));

    expect(ofThree.targets).toEqual(new Map(three));
    expect(ofOne.targets).toEqual(new Map(one));
    for (const [saleId, target] of one) expect(await targetOf(saleId)).toBe(target);
    expect(ofThree.statements).toBe(ofOne.statements);
  });

  it("answers an empty map for no sales, reading nothing", async () => {
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    try {
      expect(await correctionTargetsFor(suite.db, [])).toEqual(new Map());
      expect(prepare).not.toHaveBeenCalled();
    } finally {
      prepare.mockRestore();
    }
  });
});

describe("correcting a credit", () => {
  async function salesCount(): Promise<number> {
    return (await suite.db.select({ id: sales.id }).from(sales)).length;
  }

  async function expectRefusedAsCredit(run: () => Promise<unknown>, credit: SaleId) {
    const before = await salesCount();
    const error = await captureError(run);
    expect(error).toMatchObject({
      code: "sale.correction_not_admitted",
      params: { reason: "credit" },
    });
    expect(await salesCount()).toBe(before);
    expect(
      await suite.db.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, credit)),
    ).toEqual([]);
  }

  /** The credit's replacement, as `recordReplacement` stores it. */
  function replacementOf(credit: SaleId): Promise<SaleId> {
    return sale({ total: "-6.00", correctsSaleId: credit, replacesOriginal: true });
  }

  /** The sale picked, and the one a correction of it would be filed against. */
  const picks: [string, () => Promise<{ picked: SaleId; target: SaleId }>][] = [
    [
      "the credit",
      async () => {
        const { credit } = await reissued();
        return { picked: credit, target: credit };
      },
    ],
    [
      "the credit's replacement",
      async () => {
        const replacement = await replacementOf((await reissued()).credit);
        return { picked: replacement, target: replacement };
      },
    ],
    [
      "the credit, once replaced",
      async () => {
        const { credit } = await reissued();
        return { picked: credit, target: await replacementOf(credit) };
      },
    ],
  ];

  it.each(picks)("refuses recording a correction of %s, writing nothing", async (_, pick) => {
    const { picked, target } = await pick();
    await expectRefusedAsCredit(
      () =>
        withTransaction(suite.db, (tx) =>
          recordCorrection(tx, new FakeFiscalBackend(suite.db), {
            operationDescription: "Sale on premises",
            origin: deviceOrigin(seed.deviceId),
            nodeId: seed.nodeId,
            seriesId: rectSeriesId,
            correctsSaleId: picked,
            total: "1.00",
            lines: [
              {
                lineNo: 1,
                name: "Chips",
                descriptions: { "es-ES": "Patatas" },
                quantity: "1",
                unitPrice: "1.00",
                vatRate: "10.00",
                lineTotal: "0.91",
              },
            ],
            authz: { sessionId: "no-session" },
            clock,
          }),
        ),
      target,
    );
  });

  it.each(picks)("refuses previewing a correction of %s", async (_, pick) => {
    const { picked, target } = await pick();
    await expectRefusedAsCredit(
      () =>
        withTransaction(suite.db, (tx) =>
          previewCorrectionAmounts(tx, new FakeFiscalBackend(suite.db), picked, seed.nodeId, {
            gross: decimal("1.00"),
          }),
        ),
      target,
    );
  });

  it("refuses replacing the credit's replacement, writing nothing", async () => {
    const replacement = await replacementOf((await reissued()).credit);
    await expectRefusedAsCredit(
      () =>
        withTransaction(suite.db, (tx) =>
          recordReplacement(tx, new FakeFiscalBackend(suite.db), {
            operationDescription: "Sale on premises",
            origin: deviceOrigin(seed.deviceId),
            nodeId: seed.nodeId,
            seriesId: rectSeriesId,
            correctsSaleId: replacement,
            authz: { sessionId: "no-session" },
            clock,
          }),
        ),
      replacement,
    );
  });
});

describe("earlierCorrectionTotalsOf", () => {
  const correction = (target: SaleId, total: string) => sale({ total, correctsSaleId: target });

  const read = (target: SaleId, upTo?: SaleId) =>
    withTransaction(suite.db, async (tx) =>
      // The rows have no order of their own, so they are compared sorted.
      (await earlierCorrectionTotalsOf(tx, target, upTo))
        .map((row) => `${row.id} ${row.total}`)
        .sort(),
    );
  const rows = (...pairs: [SaleId, number][]) =>
    pairs.map(([id, total]) => `${id} ${total}`).sort();

  it("counts only the corrections written up to and including the bound, and every one without it", async () => {
    const ticket = await sale({ total: "9.00" });
    const part = await correction(ticket, "-3.00");
    const rest = await correction(ticket, "-6.00");
    expect(await read(ticket, part)).toEqual(rows([part, -300]));
    const both = rows([part, -300], [rest, -600]);
    expect(await read(ticket, rest)).toEqual(both);
    expect(await read(ticket)).toEqual(both);
  });

  it("bounds the replaced invoice's corrections and the replacement's alike, as earlierCorrectionsOf selects them", async () => {
    const ticket = await sale({ total: "9.00" });
    const before = await correction(ticket, "-1.00");
    const replacement = await sale({
      total: "9.00",
      correctsSaleId: ticket,
      replacesOriginal: true,
    });
    const part = await correction(replacement, "-2.00");
    const rest = await correction(replacement, "-6.00");
    expect(await read(replacement, before)).toEqual(rows([before, -100]));
    expect(await read(replacement, part)).toEqual(rows([before, -100], [part, -200]));
    const all = rows([before, -100], [part, -200], [rest, -600]);
    expect(await read(replacement, rest)).toEqual(all);
    const full = await withTransaction(suite.db, (tx) => earlierCorrectionsOf(tx, replacement));
    expect(full.corrections.map((row) => `${row.id} ${row.total}`).sort()).toEqual(all);
  });
});

describe("latestVersionOf", () => {
  const split = [{ rate: "10.00", base: "8.18", tax: "0.82" }];

  function latestOf(saleId: SaleId): Promise<SaleId> {
    return withTransaction(suite.db, (tx) => latestVersionOf(tx, saleId));
  }

  function restatement(target: SaleId, restates: SaleId, total: string, change = "-3.00") {
    return sale({
      total: change,
      correctsSaleId: target,
      restatesSaleId: restates,
      restatedTotal: total,
      restatedVatBreakdown: split,
    });
  }

  it("answers the target itself when nothing restates it", async () => {
    const target = await sale({ total: "9.00" });
    expect(await latestOf(target)).toBe(target);
  });

  it("walks the line of restatements to its end", async () => {
    const target = await sale({ total: "9.00" });
    const r1 = await restatement(target, target, "6.00");
    const r2 = await restatement(target, r1, "5.00");
    expect(await latestOf(target)).toBe(r2);
  });

  it("answers the restatement of a replacement that is the target", async () => {
    const original = await sale({ total: "9.00" });
    const replacement = await sale({
      total: "9.00",
      correctsSaleId: original,
      replacesOriginal: true,
    });
    const r1 = await restatement(replacement, replacement, "6.00");
    expect(await latestOf(replacement)).toBe(r1);
  });

  it("answers the version of the box in charge, and names each correction's own, after a return", async () => {
    const old = seed.nodeId;
    seed = { ...seed, nodeId: await seedNode(suite.db) };
    suite.db.run(sql`insert into handover_activations values ('takeover', 'emergency', ${old},
      ${seed.nodeId}, '{}', ${await seedPerson(suite.db, { displayName: "Operator" })}, '2026-10-05T11:00:00.000Z')`);
    const target = await sale({ total: "9.00" });
    const own = await restatement(target, target, "9.00", "0.00");
    const byDifferences = await sale({ total: "-6.00", correctsSaleId: target });
    const charge = seed.nodeId;
    seed = { ...seed, nodeId: old };
    const back = await restatement(target, target, "5.00");
    const backByDifferences = await sale({ total: "-5.00", correctsSaleId: target });
    expect(await latestOf(target)).toBe(own);
    const named = (id: SaleId) =>
      suite.db.all(sql`select ${versionNamedBySql(sql`${id}`, sql`${target}`)} as id`);
    expect([byDifferences, backByDifferences].flatMap(named)).toEqual([{ id: own }, { id: back }]);

    const alone = await sale({ total: "9.00" });
    const saleId = await restatement(alone, alone, "6.00");
    const { id: workingOrderId } = await seedWorkingOrder(suite.db, { status: "placed" });
    await suite.db.insert(returnedSaleBills).values({ saleId, workingOrderId });
    const beer = { name: "Beer", descriptions: { en: "Beer" }, quantity: 1000, vatRate: 1000 };
    const line = { ...beer, saleId, lineNo: 1, unitPrice: 300, lineTotal: 300, lineGross: 300 };
    const [row] = await suite.db.insert(saleLines).values(line).returning();
    seed = { ...seed, nodeId: charge };
    const late = await sale({ total: "-1.00", correctsSaleId: alone });
    const said = sql`select ${versionNamedBySql(sql`${late}`, sql`${alone}`)} as id`;
    expect(suite.db.all(said)).toEqual([{ id: alone }]);
    const added = withTransaction(suite.db, (tx) => rowsAddedByCorrections(tx, [saleId]));
    expect(await added).toEqual([row]);
  });

  // The database refuses a cycle of restatements, so only a query answering no row reaches this.
  it("throws rather than guess when the line has no end", async () => {
    const target = await sale({ total: "9.00" });
    const noEnd = { execute: () => Promise.resolve({ rows: [] }) } as unknown as Transaction;
    await expect(latestVersionOf(noEnd, target)).rejects.toThrow(
      `sales: the restatements of ${target} never reach one nothing restates`,
    );
  });
});

describe("figuresOfVersion", () => {
  it("reads a restatement's restated figures, and an invoice's own", async () => {
    const target = await sale({
      total: "9.00",
      vatBreakdown: [{ rate: "10.00", base: "8.18", tax: "0.82" }],
    });
    const r1 = await sale({
      total: "-3.00",
      vatBreakdown: [{ rate: "10.00", base: "-2.73", tax: "-0.27" }],
      correctsSaleId: target,
      restatesSaleId: target,
      restatedTotal: "6.00",
      restatedVatBreakdown: [{ rate: "10.00", base: "5.45", tax: "0.55" }],
    });
    const figures = (saleId: SaleId) =>
      withTransaction(suite.db, (tx) => figuresOfVersion(tx, saleId));
    expect(await figures(r1)).toEqual({
      total: decimal("6.00"),
      vatBreakdown: [{ rate: decimal("10.00"), base: decimal("5.45"), tax: decimal("0.55") }],
    });
    expect(await figures(target)).toEqual({
      total: decimal("9.00"),
      vatBreakdown: [{ rate: decimal("10.00"), base: decimal("8.18"), tax: decimal("0.82") }],
    });
  });

  it("refuses a sale that does not exist", async () => {
    const error = await captureError(() =>
      withTransaction(suite.db, (tx) => figuresOfVersion(tx, "missing" as SaleId)),
    );
    expect(error).toMatchObject({ code: "sale.not_found", params: { saleId: "missing" } });
  });
});
