import "./errors.js";
import type { Transaction } from "@waitron/db";
import type { EscSetting } from "@waitron/printing";
import { AppError } from "@waitron/shared";
import { reprintsAsOriginal } from "./owed-receipts.js";
import { enqueueReceiptCopy, resolveReceiptPrinter } from "./receipt-print.js";
import type { TillSaleResult } from "./till-sale.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";

/** Prints a filed sale's receipt again: its original while {@link reprintsAsOriginal}, else a copy. */
export async function enqueueReceiptAgain(
  tx: Transaction,
  cfg: Pick<TradingContext, "practiceMode">,
  ticket: TillSaleResult,
  saleId: string,
  printer: { id: string } & EscSetting,
  language?: string,
  personId?: string,
) {
  const copy = !(await reprintsAsOriginal(tx, saleId));
  return enqueueReceiptCopy(tx, cfg, ticket, saleId, printer, language, personId, copy);
}

/** {@link enqueueReceiptAgain} on the device's receipt printer. */
export async function enqueueReceiptReprint(
  tx: Transaction,
  cfg: OriginConfig,
  ticket: TillSaleResult,
  saleId: string,
  language?: string,
  personId?: string,
): Promise<void> {
  const printer = await resolveReceiptPrinter(tx, cfg.origin);
  if (printer === undefined) throw new AppError("receipt.no_printer", {});
  await enqueueReceiptAgain(tx, cfg, ticket, saleId, printer, language, personId);
}
