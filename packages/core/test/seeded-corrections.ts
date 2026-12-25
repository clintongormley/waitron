import { sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import type { CorrectionRequest, FiscalBackend } from "@waitron/fiscal";
import { recordCorrection, type RecordCorrectionInput } from "../src/record-correction.js";

type SaleRow = typeof sales.$inferInsert;

/**
 * Seeds a correction by differences of a receipt or, with `fullInvoice`, a full invoice, which
 * recordCorrection files as a restatement while the invoice holds none: `input` goes through
 * recordCorrection, while its corrective's row is stored restating nothing and `backend` is told
 * no restatement, so a later correction of the invoice files by differences too.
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
    }),
    (correction) => ({
      correctsSaleId: correction.correctsSaleId,
      reason: correction.reason,
      ...(correction.rectifiesSaleId !== undefined && {
        rectifiesSaleId: correction.rectifiesSaleId,
      }),
      ...(correction.operationDate !== undefined && { operationDate: correction.operationDate }),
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
