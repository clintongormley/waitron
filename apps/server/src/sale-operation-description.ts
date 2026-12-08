import { correctionTargetFor } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { AppError, type SaleId } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import { offeredOperationDescriptionDefault } from "./operation-description-default.js";
import "./errors.js";

export async function readSaleOperationDescription(
  tx: Transaction,
  cfg: {
    operationDescriptionRequired?: boolean;
    operationDescriptionDefault?: string;
  },
  source:
    | { kind: "order"; orderId: string }
    | { kind: "sale"; saleId: string }
    | { kind: "department"; departmentId: string | null },
): Promise<string> {
  if (cfg.operationDescriptionRequired === false) {
    if (
      source.kind === "order" &&
      (await VENUE_SERVICE.findOrderContext(tx, source.orderId)) === null
    ) {
      throw new AppError("order.service_context_missing", { workingOrderId: source.orderId });
    }
    return "";
  }
  let departmentId: string | null;
  if (source.kind === "department") {
    departmentId = source.departmentId;
  } else if (source.kind === "sale") {
    departmentId = await VENUE_SERVICE.receiptDepartmentForSale(tx, source.saleId);
  } else {
    const context = await VENUE_SERVICE.findOrderContext(tx, source.orderId);
    departmentId =
      context === null
        ? null
        : (await VENUE_SERVICE.resolveSalePolicy(tx, context.zoneId)).departmentId;
  }
  if (departmentId === null) {
    throw new AppError("sale.department_missing", {});
  }
  const scope = { ...cfg, receiptLanguages: [] };
  const receipt =
    source.kind === "sale"
      ? await VENUE_SERVICE.readRetainedDepartmentReceipt(tx, scope, departmentId)
      : await VENUE_SERVICE.readDepartmentReceipt(tx, scope, departmentId);
  if (receipt.operationDescription === undefined || receipt.operationDescription.trim() === "") {
    const offered = offeredOperationDescriptionDefault(cfg.operationDescriptionDefault);
    if (offered !== undefined) {
      return offered;
    }
    throw new AppError("department.operation_description_required", { departmentId });
  }
  return receipt.operationDescription;
}

/** The description `target` (by default the invoice a correction of `saleId` is filed against) was
 * filed with; `saleId`'s department is read only where the seat keeps none. */
export async function filedOrCurrentOperationDescription(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: Parameters<typeof readSaleOperationDescription>[1],
  saleId: SaleId,
  target?: SaleId,
): Promise<string> {
  const filed = await backend.filedOperationDescription?.(
    tx,
    target ?? (await correctionTargetFor(tx, saleId)),
  );
  return filed ?? readSaleOperationDescription(tx, cfg, { kind: "sale", saleId });
}
