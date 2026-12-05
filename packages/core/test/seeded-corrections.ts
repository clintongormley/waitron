import { eq } from "drizzle-orm";
import { sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { decimalToCents, localCalendarDate } from "@waitron/shared";
import type { CorrectionRequest, FiscalBackend } from "@waitron/fiscal";
import { latestVersionOf } from "../src/correction-target.js";
import { recordCorrection, type RecordCorrectionInput } from "../src/record-correction.js";
import {
  figuresOfVersion,
  restate,
  storedFigures,
  type Figures,
  type StoredSplit,
} from "../src/restatement-figures.js";

type SaleRow = typeof sales.$inferInsert;

/**
 * Seeds a restatement of a full invoice, which recordCorrection files by differences until A1642
 * PR 4: `input`, a partial correction with `fullInvoice`, goes through recordCorrection, while
 * its corrective's row is stored, as a receipt's restatement is, naming the invoice's latest
 * version with the restated figures (and the invoice's day of operation when that is an earlier
 * day), and `backend` is told the restatement.
 */
export async function seedFullInvoiceRestatement(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordCorrectionInput,
): ReturnType<typeof recordCorrection> {
  const latest = await latestVersionOf(tx, input.correctsSaleId);
  const replaced = await figuresOfVersion(tx, latest);
  const [invoice] = await tx
    .select({
      supplyDay: sales.supplyDay,
      issuedAt: sales.issuedAt,
      issuedOffsetMinutes: sales.issuedOffsetMinutes,
    })
    .from(sales)
    .where(eq(sales.id, input.correctsSaleId));
  const operationDay =
    invoice!.supplyDay ??
    localCalendarDate(new Date(invoice!.issuedAt), invoice!.issuedOffsetMinutes);
  let filed: { restated: Figures; supplyDay: string | null } | undefined;
  return recordCorrectionRewritten(
    tx,
    backend,
    input,
    (row) => {
      const restated = restate(
        replaced,
        storedFigures({ total: row.total, vatBreakdown: row.vatBreakdown as StoredSplit }),
      );
      const supplyDay =
        operationDay < localCalendarDate(new Date(row.issuedAt), row.issuedOffsetMinutes)
          ? operationDay
          : null;
      filed = { restated, supplyDay };
      return {
        ...row,
        restatesSaleId: latest,
        restatedTotal: decimalToCents(restated.total),
        restatedVatBreakdown: restated.vatBreakdown,
        supplyDay,
      };
    },
    (correction) => ({
      correctsSaleId: correction.correctsSaleId,
      reason: correction.reason,
      rectifiesSaleId: latest,
      restatement: { replaced, restated: filed!.restated },
      ...(filed!.supplyDay !== null && { operationDate: filed!.supplyDay }),
    }),
  );
}

/**
 * Seeds a correction by differences of a receipt, which recordCorrection files as a restatement
 * while the receipt holds none: `input` goes through recordCorrection, while its corrective's row
 * is stored restating nothing and `backend` is told no restatement, so a later correction of the
 * receipt files by differences too.
 */
export function seedReceiptCorrectionByDifferences(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordCorrectionInput,
): ReturnType<typeof recordCorrection> {
  return recordCorrectionRewritten(
    tx,
    backend,
    input,
    (row) => ({
      ...row,
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
      supplyDay: null,
    }),
    (correction) => ({
      correctsSaleId: correction.correctsSaleId,
      reason: correction.reason,
      ...(correction.rectifiesSaleId !== undefined && {
        rectifiesSaleId: correction.rectifiesSaleId,
      }),
    }),
  );
}

/**
 * Runs recordCorrection with its corrective's row rewritten by `row` as it is inserted (`sales` is
 * append-only, so through a stand-in for `tx`) and its request to `backend` by `request`. Throws
 * when recordCorrection corrects another sale than `input.correctsSaleId`.
 */
function recordCorrectionRewritten(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordCorrectionInput,
  row: (row: SaleRow) => SaleRow,
  request: (correction: CorrectionRequest) => CorrectionRequest,
): ReturnType<typeof recordCorrection> {
  const rewrite = (inserted: SaleRow): SaleRow => {
    if (inserted.correctsSaleId !== input.correctsSaleId) {
      throw new Error("recordCorrectionRewritten: the corrective corrects another sale");
    }
    return row(inserted);
  };
  const writing = new Proxy(tx, {
    get(target, key) {
      if (key !== "insert") return bound(target, key);
      return (table: unknown) => {
        const insert = target.insert(table as typeof sales);
        if (table !== sales) return insert;
        return new Proxy(insert, {
          get(builder, name) {
            if (name !== "values") return bound(builder, name);
            return (inserted: SaleRow) => builder.values(rewrite(inserted));
          },
        });
      };
    },
  });
  const telling = new Proxy(backend, {
    get(target, key) {
      if (key !== "recordCorrection") return bound(target, key);
      const recordCorrectionAs: FiscalBackend["recordCorrection"] = (inner, sale, correction) =>
        target.recordCorrection(inner, sale, request(correction));
      return recordCorrectionAs;
    },
  });
  return recordCorrection(writing, telling, input);
}

function bound(target: object, key: string | symbol): unknown {
  const value: unknown = Reflect.get(target, key, target);
  return typeof value === "function" ? (value as () => unknown).bind(target) : value;
}
