import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { sql, type Query } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { newId, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import type { SaleForFiscalRecord } from "@waitron/fiscal";
import {
  decimal,
  deviceOrigin,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
} from "@waitron/shared";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { appendToChain } from "./chain.js";
import { readDeviceReceiptEvidence } from "./device-receipt-evidence.js";
import { originalSettled } from "./drain.js";
import { openFilingCase } from "./filing-cases.js";
import { currentAltaRefused } from "./refused-current-alta.js";
import { FISCAL_PERMISSIONS } from "./permissions.js";
import { applyAbsentOriginalCancellation } from "./record-remedy-absent.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { altaFor, seedNode, seedSale } from "./testing/seed.js";
import type { SeededNode } from "./testing/seed.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

// Every statement, raw or built, reaches SQLite through the session's `prepareQuery`.
type Session = {
  prepareQuery(query: Query, ...rest: unknown[]): { all(): unknown };
};

function sessionOf(tx: Transaction): Session {
  return (tx as unknown as { session: Session }).session;
}

const BY_SALE = /sale_id"? (= \?|in \()/;

/** The plan of the one statement `read` sends that filters by sale id, or matches `which`. */
async function planOf(
  read: (tx: Transaction) => Promise<unknown>,
  which = BY_SALE,
): Promise<string[]> {
  return withTransaction(suite.db, async (tx) => {
    const session = sessionOf(tx);
    const prepare = vi.spyOn(session, "prepareQuery");
    let sent: Query[];
    try {
      await read(tx);
      sent = prepare.mock.calls.map(([query]) => query).filter((query) => which.test(query.sql));
    } finally {
      prepare.mockRestore();
    }
    expect(sent).toHaveLength(1);
    const [query] = sent;
    const rows = session
      .prepareQuery(
        { sql: `explain query plan ${query!.sql}`, params: query!.params },
        undefined,
        "all",
        false,
      )
      .all() as { detail: string }[];
    return rows.map((row) => row.detail);
  });
}

function backend(): VerifactuBackend {
  return new VerifactuBackend({
    deploymentEnvironment: "production",
    clock: steadyClock,
    db: suite.db,
  });
}

describe("reads of a sale's filed alta", () => {
  it("finds the receipt's alta through the sale index", async () => {
    const plan = await planOf((tx) => backend().filedReceiptFor(tx, brandSaleId(newId())));
    expect(plan).toEqual([
      "SEARCH verifactu_records USING INDEX verifactu_records_sale_idx (sale_id=?)",
    ]);
  });

  it("finds the device receipt's evidence through the sale index", async () => {
    const plan = await planOf((tx) => readDeviceReceiptEvidence(tx, brandSaleId(newId())));
    expect(plan).toEqual([
      "SEARCH verifactu_records USING INDEX verifactu_records_sale_idx (sale_id=?)",
    ]);
  });

  it("finds each sale's filed figures through the sale index", async () => {
    const plan = await planOf((tx) => backend().filedFiguresFor(tx, [brandSaleId(newId())]));
    expect(plan).toEqual([
      "SEARCH r USING INDEX verifactu_records_sale_idx (sale_id=?)",
      "SEARCH e USING INDEX sqlite_autoindex_verifactu_submissions_1 (registro_id=?) LEFT-JOIN",
    ]);
  });

  it("finds the alta admission judges through the sale index", async () => {
    const plan = await planOf((tx) => backend().correctionAdmissionFor(tx, brandSaleId(newId())));
    expect(plan).toEqual([
      "SEARCH sales USING INDEX sqlite_autoindex_sales_1 (id=?)",
      "SEARCH verifactu_records USING INDEX verifactu_records_sale_idx (sale_id=?)",
      "SEARCH verifactu_submissions USING INDEX sqlite_autoindex_verifactu_submissions_1 (registro_id=?) LEFT-JOIN",
    ]);
  });

  it("finds the alta a void cancels through the sale index", async () => {
    const node = await seedNode(suite.db);
    const plan = await planOf((tx) =>
      expect(
        backend().recordVoid(tx, brandSaleId(newId()), "staff error", node.nodeId),
      ).rejects.toMatchObject({ code: "fiscal.sale_not_recorded" }),
    );
    expect(plan).toEqual([
      "SEARCH verifactu_records USING INDEX verifactu_records_sale_idx (sale_id=?)",
    ]);
  });

  /** A corrective sale of `node`'s, for `recordCorrection` to refuse before it records it. */
  function corrective(node: SeededNode): SaleForFiscalRecord {
    return {
      origin: deviceOrigin(node.deviceId),
      nodeId: node.nodeId,
      saleId: brandSaleId(newId()),
      seriesId: brandSeriesId(node.seriesId),
      seriesCode: "R",
      invoiceNumber: 1,
      issuedAt: new Date("2026-07-21T10:00:00+02:00"),
      offsetMinutes: 120,
      descriptionOfOperation: "Venta en establecimiento",
      total: decimal("-1.21"),
      vatBreakdown: [{ rate: decimal("21.00"), base: decimal("-1.00"), tax: decimal("-0.21") }],
      counterparty: null,
    };
  }

  it("finds the alta a correction names through the sale index", async () => {
    const node = await seedNode(suite.db);
    const plan = await planOf((tx) =>
      expect(
        backend().recordCorrection(tx, corrective(node), {
          correctsSaleId: brandSaleId(newId()),
          reason: "article_80",
        }),
      ).rejects.toMatchObject({ code: "fiscal.sale_not_recorded" }),
    );
    expect(plan).toEqual([
      "SEARCH s USING INDEX sqlite_autoindex_sales_1 (id=?)",
      "SEARCH r USING INDEX verifactu_records_sale_idx (sale_id=?)",
      "CORRELATED SCALAR SUBQUERY 1",
      "SEARCH fix USING COVERING INDEX verifactu_records_corrects_registro_uq (corrects_registro_id=?)",
    ]);
  });

  it("finds whether another sale restates the named version through its one-restatement index", async () => {
    const node = await seedNode(suite.db);
    const original = await seedSale(suite.db, node, 1);
    await withTransaction(suite.db, (tx) =>
      appendToChain(tx, node.nodeId, altaFor(node, original, 1, 1)),
    );
    await seedSale(suite.db, node, 2, {
      correctsSaleId: original,
      restatesSaleId: original,
      restatedTotal: 12345,
      restatedVatBreakdown: [{ rate: "21.00", base: "102.02", tax: "21.43" }],
    });
    const plan = await planOf(
      (tx) =>
        expect(
          backend().recordCorrection(tx, corrective(node), {
            correctsSaleId: original,
            reason: "article_80",
          }),
        ).rejects.toMatchObject({
          code: "fiscal.correction_unsupported",
          params: { reason: "named_version_superseded" },
        }),
      /restates_sale_id = \?/,
    );
    expect(plan).toEqual([
      "SEARCH sales USING INDEX sales_one_restatement_uq (restates_sale_id=?)",
    ]);
  });

  // `recordVoid` binds the invoice's values; the filing queue's set-aside names a cancellation's columns.
  it.each([
    [
      "bound values",
      sql`select 1 where ${currentAltaRefused({
        idEmisorFactura: "B12345678",
        numSerieFactura: "A-1",
        fechaExpedicionFactura: "2026-11-26",
      })}`,
      ["SCAN CONSTANT ROW", "SCALAR SUBQUERY 2"],
    ],
    [
      "a cancellation's columns",
      sql`select r.id from verifactu_records r where r.id in ${[newId()]} and ${currentAltaRefused({
        idEmisorFactura: sql`r.id_emisor_factura`,
        numSerieFactura: sql`r.num_serie_factura`,
        fechaExpedicionFactura: sql`r.fecha_expedicion_factura`,
      })}`,
      [
        "SEARCH r USING INDEX sqlite_autoindex_verifactu_records_1 (id=?)",
        "CORRELATED SCALAR SUBQUERY 2",
      ],
    ],
  ] as const)(
    "finds the refused current alta through its first alta's sale, given %s",
    async (_, query, outer) => {
      const plan = await withTransaction(suite.db, async (tx) =>
        tx.all<{ detail: string }>(sql`explain query plan ${query}`).map((row) => row.detail),
      );
      expect(plan).toEqual([
        ...outer,
        "SEARCH original_first USING INDEX verifactu_records_identidad_uq (id_emisor_factura=? AND num_serie_factura=? AND fecha_expedicion_factura=? AND tipo_registro=?)",
        "SEARCH original USING INDEX verifactu_records_sale_idx (sale_id=?)",
        "CORRELATED SCALAR SUBQUERY 1",
        "SEARCH replacement USING COVERING INDEX verifactu_records_corrects_registro_uq (corrects_registro_id=?)",
        "SEARCH original_envio USING INDEX sqlite_autoindex_verifactu_submissions_1 (registro_id=?)",
      ]);
    },
  );

  // The filing queue's claim asks this of every waiting cancellation, and of each earlier one.
  it.each([
    ["r", "original"],
    ["prior", "prior_original"],
  ] as const)(
    "finds whether a cancellation's original is settled through its first alta's sale (%s)",
    async (record, original) => {
      const plan = await withTransaction(suite.db, async (tx) =>
        tx
          .all<{ detail: string }>(
            sql`explain query plan select ${sql.raw(record)}.id from verifactu_records ${sql.raw(record)}
              where ${sql.raw(record)}.id in ${[newId()]} and ${originalSettled(record, original)}`,
          )
          .map((row) => row.detail),
      );
      expect(plan).toEqual([
        `SEARCH ${record} USING INDEX sqlite_autoindex_verifactu_records_1 (id=?)`,
        "CORRELATED SCALAR SUBQUERY 2",
        `SEARCH ${original}_first USING INDEX verifactu_records_identidad_uq (id_emisor_factura=? AND num_serie_factura=? AND fecha_expedicion_factura=? AND tipo_registro=?)`,
        `SEARCH ${original} USING INDEX verifactu_records_sale_idx (sale_id=?)`,
        "CORRELATED SCALAR SUBQUERY 1",
        "SEARCH replacement USING COVERING INDEX verifactu_records_corrects_registro_uq (corrects_registro_id=?)",
        `SEARCH ${original}_envio USING INDEX sqlite_autoindex_verifactu_submissions_1 (registro_id=?)`,
      ]);
    },
  );

  it("finds the alta an absent-original cancellation takes its origin from through the sale index", async () => {
    registerModulePermissions(FISCAL_PERMISSIONS);
    const node = await seedNode(suite.db);
    const now = new Date("2026-07-20T17:20:35Z");
    const saleId = await seedSale(suite.db, node, 1);
    const { token, request } = await withTransaction(suite.db, async (tx) => {
      const [person] = await seedPersons(tx, {
        displayName: "Administrator",
        role: "admin",
        pinHash: hashPin("2468"),
      });
      const original = await appendToChain(
        tx,
        node.nodeId,
        altaFor(node, saleId, 1, 1, "preproduction"),
      );
      await tx
        .insert(verifactuSubmissions)
        .values({ registroId: original.id, estado: "rechazado", codigoError: "1161" });
      const filingCase = await openFilingCase(tx, {
        registroId: original.id,
        cause: "fiscal.registro_rechazado",
        evidence: { codigo: 1161, mensaje: null, csv: null },
        now,
      });
      return {
        token: (await startManagementSession(tx, { method: "password", personId: person!.id }))
          .token,
        request: {
          kind: "absent-original-cancellation",
          caseRegistroId: filingCase.registroId,
          registroId: original.id,
          actionKey: "absent-1",
          reason: "Explicit synthetic absent-original decision",
        },
      };
    });
    const generation = {
      nodeId: node.nodeId,
      environment: "preproduction" as const,
      clock: {
        ...steadyClock,
        now: () => ({ ...steadyClock.now(), instant: now, offsetMinutes: -300 }),
      },
      requireClockConfirmed: () => {},
      requireWritable: () => {},
    };
    const plan = await planOf((tx) =>
      applyAbsentOriginalCancellation(
        tx,
        generation,
        token,
        new Set(["absent-original-cancellation"]),
        request,
      ),
    );
    expect(plan).toEqual([
      "SEARCH verifactu_records USING INDEX verifactu_records_sale_idx (sale_id=?)",
    ]);
  });
});

it("starts from the refused filing replies through verifactu_submissions_drenaje_idx to find the corrections due", async () => {
  const { nodeId } = await seedNode(suite.db);
  const plan = await planOf((tx) => backend().refusedCorrectionsDue(tx, nodeId, 1), /drenaje/);

  expect(plan[0]).toBe(
    "SEARCH verifactu_submissions USING INDEX verifactu_submissions_drenaje_idx (estado=?)",
  );
});
