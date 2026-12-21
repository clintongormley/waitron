import { beforeEach, describe, expect, it } from "vitest";
import { AppError, decimal, jobOrigin, nodeId, saleId, seriesId } from "@waitron/shared";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { CorrectionRequest, FiscalBackend, SaleForFiscalRecord } from "../backend.js";
import { FakeFiscalBackend } from "./fake-backend.js";

// The fake keys its records on node and ignores the till.
const NODE_A = nodeId("6ba7b810-9dad-11d1-80b4-00c04fd430c8");
const NODE_B = nodeId("6ba7b810-9dad-11d1-80b4-00c04fd430c9");

let backend: FakeFiscalBackend;

function saleOn(node: typeof NODE_A, invoiceNumber: number): SaleForFiscalRecord {
  return {
    origin: jobOrigin("readiness_test"),
    nodeId: node,
    saleId: saleId(`11111111-2222-3333-4444-${String(invoiceNumber).padStart(12, "0")}`),
    seriesId: seriesId("99999999-8888-7777-6666-555555555555"),
    seriesCode: "T1",
    invoiceNumber,
    issuedAt: new Date("2027-03-14T10:00:00.000Z"),
    offsetMinutes: 60,
    descriptionOfOperation: "Restaurant service",
    total: decimal("12.10"),
    vatBreakdown: [{ rate: decimal("21.00"), base: decimal("10.00"), tax: decimal("2.10") }],
    counterparty: null,
  };
}

const suite = useVenueDb({ migrations: [], setup: (db) => FakeFiscalBackend.install(db) });

beforeEach(async () => {
  await FakeFiscalBackend.truncate(suite.db);
  backend = new FakeFiscalBackend(suite.db);
});

describe("assertRecordableAt", () => {
  it("refuses no clock reading, so a test's dates never block a sale", () => {
    const fake: FiscalBackend = backend;
    expect(
      fake.assertRecordableAt({ instant: new Date("2001-01-01T11:00:00Z"), offsetMinutes: 60 }),
    ).toBeUndefined();
  });
});

describe("refuseUntilRecordable", () => {
  it("never stop a clock, even one a year before a recorded sale or before the first date", () => {
    const fake: FiscalBackend = backend;
    return suite.db.transaction(async (tx) => {
      await backend.registerNode(tx, NODE_A);
      await backend.recordSale(tx, saleOn(NODE_A, 1));
      for (const reading of [
        { instant: new Date("2026-03-14T10:00:00.000Z"), offsetMinutes: 60 },
        { instant: new Date("2001-01-01T11:00:00.000Z"), offsetMinutes: 60 },
      ]) {
        await expect(fake.refuseUntilRecordable(tx, reading)).resolves.toBeUndefined();
      }
    });
  });
});

describe("the clock-stop methods", () => {
  it("is absent: the fake never stops a clock", () => {
    const fake: FiscalBackend = backend;
    expect("restartAfterClockStop" in fake).toBe(false);
    expect(fake.confirmClockStep).toBeUndefined();
    expect(fake.latestClockStep).toBeUndefined();
  });
});

describe("registration", () => {
  it("records a registration and returns an opaque registration id", () => {
    return suite.db.transaction(async (tx) => {
      const registration = await backend.registerNode(tx, NODE_A);
      expect(registration.nodeId).toBe(NODE_A);
      expect(registration.registrationId).toMatch(/^fake-/);
    });
  });

  it("refuses to record a sale for a node that was never registered", async () => {
    await expect(
      suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1))),
    ).rejects.toThrowError(AppError);
  });

  it("names the node in the refusal params", async () => {
    try {
      await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
      expect.unreachable("recordSale should have thrown");
    } catch (error) {
      expect((error as AppError).code).toBe("fiscal.node_not_registered");
      expect((error as AppError).params).toEqual({ nodeId: NODE_A });
    }
  });
});

describe("recordSale", () => {
  beforeEach(() => suite.db.transaction((tx) => backend.registerNode(tx, NODE_A)));

  it("returns a ref naming the backend and the record", async () => {
    const ref = await suite.db.transaction(async (tx) => {
      const fiscal: FiscalBackend = backend;
      await fiscal.refuseNewIssuance(tx, NODE_A);
      await fiscal.refuseNewRefund(tx, NODE_A);
      return backend.recordSale(tx, saleOn(NODE_A, 1));
    });
    expect(ref.backend).toBe("fake");
    expect(ref.recordId).toMatch(/^fake-/);
    expect(ref.state).toBe("pending");
  });

  it("stores the exact total it was given, digit for digit", async () => {
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    const [record] = await backend.recordsFor(NODE_A);
    expect(record.total).toBe("12.10");
  });

  it("rejects a total that is not an exact decimal string", async () => {
    const sale = { ...saleOn(NODE_A, 1), total: 12.1 as never };
    await expect(suite.db.transaction((tx) => backend.recordSale(tx, sale))).rejects.toThrowError(
      AppError,
    );
  });

  it("assigns strictly increasing sequences within a node", async () => {
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 2)));
    const sequences = (await backend.recordsFor(NODE_A)).map((r) => r.sequence);
    expect(sequences).toEqual([1, 2]);
  });

  it("numbers nodes independently of each other", async () => {
    await suite.db.transaction((tx) => backend.registerNode(tx, NODE_B));
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_B, 1)));
    expect((await backend.recordsFor(NODE_A)).map((r) => r.sequence)).toEqual([1]);
    expect((await backend.recordsFor(NODE_B)).map((r) => r.sequence)).toEqual([1]);
  });

  it("leaves no record behind when the transaction rolls back", async () => {
    await expect(
      suite.db.transaction(async (tx) => {
        await backend.recordSale(tx, saleOn(NODE_A, 1));
        throw new Error("rolled back by the caller");
      }),
    ).rejects.toThrow();
    expect(await backend.recordsFor(NODE_A)).toEqual([]);
  });
});

describe("checkIntegrity", () => {
  beforeEach(() => suite.db.transaction((tx) => backend.registerNode(tx, NODE_A)));

  it("reports how many records it checked, not merely that it is happy", async () => {
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 2)));
    const report = await suite.db.transaction((tx) => backend.checkIntegrity(tx, NODE_A));
    expect(report).toEqual({ ok: true, checked: 2, issues: [] });
  });

  it("reports zero checked on a node with no records, without complaining", async () => {
    const report = await suite.db.transaction((tx) => backend.checkIntegrity(tx, NODE_A));
    expect(report).toEqual({ ok: true, checked: 0, issues: [] });
  });

  it("surfaces an injected issue", async () => {
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    backend.breakIntegrity(NODE_A, { code: "fake.tampered", params: { sequence: 1 } });
    const report = await suite.db.transaction((tx) => backend.checkIntegrity(tx, NODE_A));
    expect(report.ok).toBe(false);
    expect(report.issues).toEqual([{ code: "fake.tampered", params: { sequence: 1 } }]);
  });

  it("still records the next sale after a failed check", async () => {
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    backend.breakIntegrity(NODE_A, { code: "fake.tampered", params: { sequence: 1 } });
    const ref = await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 2)));
    expect(ref.recordId).toMatch(/^fake-/);
    expect((await backend.recordsFor(NODE_A)).map((r) => r.sequence)).toEqual([1, 2]);
  });

  it("recovers when the injected issue is cleared", async () => {
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    backend.breakIntegrity(NODE_A, { code: "fake.tampered", params: { sequence: 1 } });
    backend.restoreIntegrity(NODE_A);
    expect((await suite.db.transaction((tx) => backend.checkIntegrity(tx, NODE_A))).ok).toBe(true);
  });
});

describe("pendingCount", () => {
  beforeEach(() => suite.db.transaction((tx) => backend.registerNode(tx, NODE_A)));

  it("counts records that have not been acknowledged", async () => {
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 2)));
    expect(await backend.pendingCount(NODE_A)).toBe(2);
  });

  it("drops when a record is acknowledged, so it is not a constant", async () => {
    // A stub returning the record count would pass the test above and fail this one.
    const ref = await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 2)));
    await backend.acknowledge(ref.recordId);
    expect(await backend.pendingCount(NODE_A)).toBe(1);
  });

  it("drops when a record is refused, which stores the record as refused", async () => {
    const ref = await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 2)));
    await backend.refuse(ref.recordId);
    expect(await backend.pendingCount(NODE_A)).toBe(1);
    expect((await backend.recordsFor(NODE_A)).map((record) => record.state)).toEqual([
      "refused",
      "pending",
    ]);
  });

  it("is scoped to one node", async () => {
    await suite.db.transaction((tx) => backend.registerNode(tx, NODE_B));
    await suite.db.transaction((tx) => backend.recordSale(tx, saleOn(NODE_A, 1)));
    expect(await backend.pendingCount(NODE_B)).toBe(0);
  });

  it("is zero for a node that has never recorded anything", async () => {
    expect(await backend.pendingCount(NODE_A)).toBe(0);
  });
});

describe("recordVoid", () => {
  beforeEach(() => suite.db.transaction((tx) => backend.registerNode(tx, NODE_A)));

  it("refuses to void a sale that was never recorded", async () => {
    const unknown = saleId("00000000-0000-0000-0000-000000000000");
    try {
      await suite.db.transaction((tx) => backend.recordVoid(tx, unknown, "staff error", NODE_A));
      expect.unreachable("recordVoid should have thrown");
    } catch (error) {
      expect((error as AppError).code).toBe("fiscal.sale_not_recorded");
    }
  });

  it("records a second record rather than editing the first", async () => {
    const sale = saleOn(NODE_A, 1);
    await suite.db.transaction((tx) => backend.recordSale(tx, sale));
    const ref = await suite.db.transaction((tx) =>
      backend.recordVoid(tx, sale.saleId, "staff error", NODE_A),
    );
    const records = await backend.recordsFor(NODE_A);
    expect(records.map((r) => r.kind)).toEqual(["sale", "void"]);
    expect(records.map((r) => r.sequence)).toEqual([1, 2]);
    expect(ref.recordId).toBe(records[1].recordId);
  });
});

describe("recordCorrection", () => {
  beforeEach(() => suite.db.transaction((tx) => backend.registerNode(tx, NODE_A)));

  it("refuses to correct a sale that was never recorded", async () => {
    const unrecorded = saleId("00000000-0000-0000-0000-000000000000");
    const corrective = { ...saleOn(NODE_A, 2), total: decimal("-12.10") };
    try {
      await suite.db.transaction((tx) =>
        backend.recordCorrection(tx, corrective, {
          correctsSaleId: unrecorded,
          reason: "article_80",
        }),
      );
      expect.unreachable("recordCorrection should have thrown");
    } catch (error) {
      expect((error as AppError).code).toBe("fiscal.sale_not_recorded");
    }
  });

  it("refuses a correction by differences that rectifies a version it never recorded", async () => {
    const original = saleOn(NODE_A, 1);
    await suite.db.transaction((tx) => backend.recordSale(tx, original));
    const unrecorded = saleId("00000000-0000-0000-0000-000000000000");
    const corrective = {
      ...saleOn(NODE_A, 2),
      saleId: saleId("22222222-3333-4444-5555-666666666666"),
      total: decimal("-12.10"),
    };
    const error = await suite.db
      .transaction((tx) =>
        backend.recordCorrection(tx, corrective, {
          correctsSaleId: original.saleId,
          reason: "article_80",
          rectifiesSaleId: unrecorded,
        }),
      )
      .then(
        () => expect.unreachable("recordCorrection should have thrown"),
        (thrown: unknown) => thrown,
      );
    expect((error as AppError).code).toBe("fiscal.sale_not_recorded");
    expect((error as AppError).params).toEqual({ saleId: unrecorded });
    expect((await backend.recordsFor(NODE_A)).map((r) => r.kind)).toEqual(["sale"]);
  });

  it("records the correction as its own new record referencing the corrected sale", async () => {
    const original = saleOn(NODE_A, 1);
    await suite.db.transaction((tx) => backend.recordSale(tx, original));
    const corrective = {
      ...saleOn(NODE_A, 2),
      saleId: saleId("22222222-3333-4444-5555-666666666666"),
      total: decimal("-12.10"),
      vatBreakdown: [{ rate: decimal("21.00"), base: decimal("-10.00"), tax: decimal("-2.10") }],
    };
    const ref = await suite.db.transaction((tx) =>
      backend.recordCorrection(tx, corrective, {
        correctsSaleId: original.saleId,
        reason: "article_80",
      }),
    );

    const records = await backend.recordsFor(NODE_A);
    expect(records.map((r) => r.kind)).toEqual(["sale", "correction"]);
    expect(records.map((r) => r.sequence)).toEqual([1, 2]);
    expect(records[1].saleId).toBe(corrective.saleId);
    expect(records[1].total).toBe("-12.10");
    expect(ref.recordId).toBe(records[1].recordId);
    expect(ref.state).toBe("pending");
    expect(await backend.rectifiedVersionOf(corrective.saleId)).toBe(original.saleId);
    expect(await backend.rectifiedVersionOf(original.saleId)).toBeUndefined();
  });

  it("lists only the corrections recorded as replacements, on their own node", async () => {
    const original = saleOn(NODE_A, 1);
    await suite.db.transaction((tx) => backend.recordSale(tx, original));
    const byDifference = {
      ...saleOn(NODE_A, 2),
      saleId: saleId("22222222-3333-4444-5555-000000000002"),
      total: decimal("-12.10"),
    };
    const replacement = {
      ...saleOn(NODE_A, 3),
      saleId: saleId("22222222-3333-4444-5555-000000000003"),
    };
    await suite.db.transaction(async (tx) => {
      await backend.recordCorrection(tx, byDifference, {
        correctsSaleId: original.saleId,
        reason: "article_80",
      });
      await backend.recordCorrection(tx, replacement, {
        correctsSaleId: original.saleId,
        reason: "other",
        replaces: true,
      });
    });

    expect((await backend.recordsFor(NODE_A)).map((r) => [r.saleId, r.kind, r.sequence])).toEqual([
      [original.saleId, "sale", 1],
      [byDifference.saleId, "correction", 2],
      [replacement.saleId, "correction", 3],
    ]);
    expect(await backend.replacementsFor(NODE_A)).toEqual([replacement.saleId]);
    expect(await backend.replacementsFor(NODE_B)).toEqual([]);
  });

  describe("by restatement", () => {
    const nine = {
      total: decimal("9.00"),
      vatBreakdown: [{ rate: decimal("10.00"), base: decimal("8.18"), tax: decimal("0.82") }],
    };
    const six = {
      total: decimal("6.00"),
      vatBreakdown: [{ rate: decimal("10.00"), base: decimal("5.45"), tax: decimal("0.55") }],
    };
    const three = {
      total: decimal("3.00"),
      vatBreakdown: [{ rate: decimal("10.00"), base: decimal("2.73"), tax: decimal("0.27") }],
    };
    const original = { ...saleOn(NODE_A, 1), ...nine };
    const change = (invoiceNumber: number) => ({
      ...saleOn(NODE_A, invoiceNumber),
      saleId: saleId(`22222222-3333-4444-5555-${String(invoiceNumber).padStart(12, "0")}`),
      total: decimal("-3.00"),
      vatBreakdown: [{ rate: decimal("10.00"), base: decimal("-2.73"), tax: decimal("-0.27") }],
    });
    const figuresOf = (saleIds: SaleForFiscalRecord["saleId"][]) =>
      suite.db.transaction((tx) => (backend as FiscalBackend).filedFiguresFor!(tx, saleIds));

    beforeEach(() => suite.db.transaction((tx) => backend.recordSale(tx, original)));

    it("files the restated figures, not the change, and names the version it rectifies", async () => {
      const first = change(2);
      const second = change(3);
      await suite.db.transaction(async (tx) => {
        await backend.recordCorrection(tx, first, {
          correctsSaleId: original.saleId,
          reason: "article_80",
          rectifiesSaleId: original.saleId,
          restatement: { replaced: nine, restated: six },
        });
        await backend.recordCorrection(tx, second, {
          correctsSaleId: original.saleId,
          reason: "article_80",
          rectifiesSaleId: first.saleId,
          restatement: { replaced: six, restated: three },
        });
      });

      const records = await backend.recordsFor(NODE_A);
      expect(records.map((r) => [r.saleId, r.kind, r.total])).toEqual([
        [original.saleId, "sale", "9.00"],
        [first.saleId, "correction", "6.00"],
        [second.saleId, "correction", "3.00"],
      ]);
      expect(await backend.replacementsFor(NODE_A)).toEqual([]);
      const answer = await figuresOf([first.saleId, second.saleId]);
      expect(answer.get(first.saleId)).toEqual({
        readable: true,
        newest: six,
        newestAnswered: six,
      });
      expect(answer.get(second.saleId)).toEqual({
        readable: true,
        newest: three,
        newestAnswered: three,
      });
      expect(await backend.rectifiedVersionOf(first.saleId)).toBe(original.saleId);
      expect(await backend.rectifiedVersionOf(second.saleId)).toBe(first.saleId);
    });

    it("refuses to rectify a version it never recorded, and writes nothing", async () => {
      const unrecorded = saleId("00000000-0000-0000-0000-000000000000");
      const error = await suite.db
        .transaction((tx) =>
          backend.recordCorrection(tx, change(2), {
            correctsSaleId: original.saleId,
            reason: "article_80",
            rectifiesSaleId: unrecorded,
            restatement: { replaced: nine, restated: six },
          }),
        )
        .then(
          () => expect.unreachable("recordCorrection should have thrown"),
          (thrown: unknown) => thrown,
        );
      expect((error as AppError).code).toBe("fiscal.sale_not_recorded");
      expect((error as AppError).params).toEqual({ saleId: unrecorded });
      expect((await backend.recordsFor(NODE_A)).map((r) => r.kind)).toEqual(["sale"]);
    });

    it("cannot be asked to replace and restate at once", () => {
      const both = {
        correctsSaleId: original.saleId,
        replaces: true as const,
        restatement: { replaced: nine, restated: six },
      };
      // @ts-expect-error -- a restatement never travels beside a replacement
      const request: CorrectionRequest = both;
      expect(request).toBe(both);
    });

    it("tells of a customer change only beside a replacement or a restatement", () => {
      const replacement: CorrectionRequest = {
        correctsSaleId: original.saleId,
        reason: "other",
        replaces: true,
        customerChange: true,
      };
      const byDifferences = {
        correctsSaleId: original.saleId,
        reason: "other" as const,
        customerChange: true as const,
      };
      // @ts-expect-error -- a correction by differences files the customer as the original names them
      const request: CorrectionRequest = byDifferences;
      expect([replacement.customerChange, request.customerChange]).toEqual([true, true]);
    });

    it("refuses restated figures that are not the replaced ones plus the change, and writes nothing", async () => {
      const error = await suite.db
        .transaction((tx) =>
          backend.recordCorrection(tx, change(2), {
            correctsSaleId: original.saleId,
            reason: "article_80",
            restatement: { replaced: nine, restated: three },
          }),
        )
        .then(
          () => expect.unreachable("recordCorrection should have thrown"),
          (thrown: unknown) => thrown,
        );
      expect((error as AppError).code).toBe("fiscal.restatement_total_mismatch");
      expect((error as AppError).params).toEqual({
        saleId: change(2).saleId,
        replaced: "9.00",
        change: "-3.00",
        restated: "3.00",
      });
      expect((await backend.recordsFor(NODE_A)).map((r) => r.kind)).toEqual(["sale"]);
    });

    it("files the change itself when it rectifies a version without a restatement", async () => {
      const first = change(2);
      const second = change(3);
      await suite.db.transaction(async (tx) => {
        await backend.recordCorrection(tx, first, {
          correctsSaleId: original.saleId,
          reason: "article_80",
          rectifiesSaleId: original.saleId,
          restatement: { replaced: nine, restated: six },
        });
        await backend.recordCorrection(tx, second, {
          correctsSaleId: original.saleId,
          reason: "article_80",
          rectifiesSaleId: first.saleId,
        });
      });

      const answer = await figuresOf([second.saleId]);
      expect(answer.get(second.saleId)).toEqual({
        readable: true,
        newest: { total: second.total, vatBreakdown: second.vatBreakdown },
        newestAnswered: { total: second.total, vatBreakdown: second.vatBreakdown },
      });
    });
  });

  it("leaves no record behind when the transaction rolls back", async () => {
    const original = saleOn(NODE_A, 1);
    await suite.db.transaction((tx) => backend.recordSale(tx, original));
    await expect(
      suite.db.transaction(async (tx) => {
        await backend.recordCorrection(
          tx,
          { ...saleOn(NODE_A, 2), total: decimal("-12.10") },
          { correctsSaleId: original.saleId, reason: "article_80" },
        );
        throw new Error("rolled back by the caller");
      }),
    ).rejects.toThrow();
    expect((await backend.recordsFor(NODE_A)).map((r) => r.kind)).toEqual(["sale"]);
  });
});

describe("filedReceiptFor", () => {
  beforeEach(() => suite.db.transaction((tx) => backend.registerNode(tx, NODE_A)));

  it("returns the sale's stored breakdown and a stable verification url", async () => {
    const sale = saleOn(NODE_A, 1);
    await suite.db.transaction((tx) => backend.recordSale(tx, sale));

    const filed = await suite.db.transaction((tx) => backend.filedReceiptFor(tx, sale.saleId));
    expect(filed).toBeDefined();
    expect(filed!.verificationUrl.length).toBeGreaterThan(0);
    expect(filed!.vatBreakdown).toEqual(sale.vatBreakdown);

    // An idempotent replay must reprint the SAME url.
    const again = await suite.db.transaction((tx) => backend.filedReceiptFor(tx, sale.saleId));
    expect(again!.verificationUrl).toBe(filed!.verificationUrl);
  });

  it("returns undefined for a sale it never recorded", async () => {
    const unknown = saleId("00000000-0000-0000-0000-000000000000");
    const filed = await suite.db.transaction((tx) => backend.filedReceiptFor(tx, unknown));
    expect(filed).toBeUndefined();
  });
});

describe("correctionAdmissionFor", () => {
  it("admits by default, and answers what the test sets", async () => {
    const sale = saleOn(NODE_A, 1).saleId;
    const contract: FiscalBackend = backend;
    const ask = () =>
      suite.db.transaction((tx) => contract.correctionAdmissionFor?.(tx, sale, NODE_A));
    expect(await ask()).toStrictEqual({
      eligible: true,
      original: { number: "T1-1", issuedAt: "2027-03-14" },
    });
    backend.setCorrectionAdmission({ eligible: false, reason: "missing" });
    expect(await ask()).toStrictEqual({ eligible: false, reason: "missing" });
  });
});

describe("creditAdmissionFor", () => {
  it("admits by default, and answers what the test sets", async () => {
    const sale = saleOn(NODE_A, 1).saleId;
    const contract: FiscalBackend = backend;
    const ask = () => suite.db.transaction((tx) => contract.creditAdmissionFor?.(tx, sale));
    expect(await ask()).toStrictEqual({
      eligible: true,
      original: { number: "T1-1", issuedAt: "2027-03-14" },
    });
    backend.setCreditAdmission({ eligible: false, reason: "voided" });
    expect(await ask()).toStrictEqual({ eligible: false, reason: "voided" });
  });
});

describe("recordCredit", () => {
  it("stores the credit as its recordSale stores a sale, on the caller's transaction", async () => {
    const original = saleOn(NODE_A, 1);
    const credit = {
      ...saleOn(NODE_A, 2),
      total: decimal("-12.10"),
      vatBreakdown: [{ rate: decimal("21.00"), base: decimal("-10.00"), tax: decimal("-2.10") }],
    };
    const contract: FiscalBackend = backend;
    await suite.db.transaction(async (tx) => {
      await backend.registerNode(tx, NODE_A);
      await backend.recordSale(tx, original);
    });

    const ref = await suite.db.transaction((tx) =>
      contract.recordCredit!(tx, credit, { creditedSaleId: original.saleId })!,
    );

    expect(ref).toMatchObject({ backend: "fake", state: "pending", issuedAt: credit.issuedAt });
    expect(
      (await backend.recordsFor(NODE_A)).map((r) => [r.saleId, r.kind, r.sequence, r.total]),
    ).toEqual([
      [original.saleId, "sale", 1, "12.10"],
      [credit.saleId, "sale", 2, "-12.10"],
    ]);
    const filed = await suite.db.transaction((tx) => backend.filedReceiptFor(tx, credit.saleId));
    expect(filed?.vatBreakdown).toEqual(credit.vatBreakdown);
  });
});

describe("filedFiguresFor", () => {
  it("answers each filed sale's and correction's figures as both versions, or what the test sets", async () => {
    const sold = saleOn(NODE_A, 1);
    const corrective = {
      ...saleOn(NODE_A, 2),
      total: decimal("-1.21"),
      vatBreakdown: [{ rate: decimal("21.00"), base: decimal("-1.00"), tax: decimal("-0.21") }],
    };
    const unfiled = saleOn(NODE_A, 3).saleId;
    await suite.db.transaction(async (tx) => {
      await backend.registerNode(tx, NODE_A);
      await backend.recordSale(tx, sold);
      await backend.recordCorrection(tx, corrective, {
        correctsSaleId: sold.saleId,
        reason: "article_80",
      });
    });
    const ask = () =>
      suite.db.transaction((tx) =>
        (backend as FiscalBackend).filedFiguresFor!(tx, [sold.saleId, corrective.saleId, unfiled]),
      );
    const both = ({ total, vatBreakdown }: SaleForFiscalRecord) => ({
      readable: true,
      newest: { total, vatBreakdown },
      newestAnswered: { total, vatBreakdown },
    });

    const answer = await ask();
    backend.setFiledFigures(sold.saleId, { readable: false });

    expect(answer).toEqual(
      new Map([
        [sold.saleId, both(sold)],
        [corrective.saleId, both(corrective)],
      ]),
    );
    expect((await ask()).get(sold.saleId)).toEqual({ readable: false });
  });
});
