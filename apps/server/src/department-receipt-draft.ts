import { validateDepartmentReceipt } from "@waitron/layouts";
import {
  AppError,
  isAppError,
  isUuid,
  type DepartmentReceiptConfig,
  type DepartmentReceiptWrite,
} from "@waitron/shared";
import type { DepartmentReceiptLanguages } from "./department-receipt-languages.js";
import { readTaxpayer, type Transaction } from "@waitron/db";
import { isValidVenueTelephone } from "@waitron/country-packs";
import { authorizeManager } from "@waitron/identity";
import { departmentReceiptLanguages } from "./department-receipt-languages.js";
import { VENUE_SERVICE } from "./modules.js";
import "./errors.js";

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface DepartmentReceiptChange extends DepartmentReceiptWrite {
  /** Absent leaves the department's saved printer alone; null gives it the venue's. */
  receiptPrinterId?: string | null;
}

export async function checkedDepartmentReceiptWrite(
  tx: Transaction,
  departmentId: string,
  managementSessionId: string,
  input: unknown,
  validateOperationDescription?: (description: string) => void,
  options: { touch?: boolean; allowEmptyDescription?: boolean } = {},
) {
  const { authorizedBy } = await authorizeManager(tx, {
    managementSessionId,
    permission: "venue.configure",
    touch: options.touch,
  });
  const languages = await departmentReceiptLanguages(tx);
  const scope = { receiptLanguages: languages.storageLanguages };
  const current = await VENUE_SERVICE.readDepartmentReceipt(tx, scope, departmentId);
  const checked = validateDepartmentReceiptWrite(
    input,
    current,
    languages,
    validateOperationDescription,
    options.allowEmptyDescription,
  );
  const phone = checked.receipt.phone;
  if (phone !== undefined) {
    if (current.phone !== undefined && phone.trim() === current.phone.trim()) {
      checked.receipt.phone = current.phone;
    } else if (!isValidVenueTelephone(phone, (await readTaxpayer(tx))?.country)) {
      throw new AppError("receipt.invalid", { reason: "invalid_phone", field: "phone" });
    }
  }
  return { input: checked, scope, personId: authorizedBy };
}

export function validateDepartmentReceiptWrite(
  input: unknown,
  current: DepartmentReceiptConfig,
  languages: DepartmentReceiptLanguages,
  validateOperationDescription?: (description: string) => void,
  allowEmptyDescription = false,
): DepartmentReceiptChange {
  if (
    !object(input) ||
    !Object.hasOwn(input, "receipt") ||
    !Object.hasOwn(input, "policy") ||
    Object.keys(input).some((key) => !["receipt", "policy", "receiptPrinterId"].includes(key))
  )
    throw new AppError("management.request_invalid", { field: "receipt" });
  const { receiptPrinterId } = input;
  if (
    receiptPrinterId !== undefined &&
    receiptPrinterId !== null &&
    !(typeof receiptPrinterId === "string" && isUuid(receiptPrinterId))
  )
    throw new AppError("management.request_invalid", { field: "receiptPrinterId" });
  const policy = input.policy;
  if (
    !object(policy) ||
    typeof policy.printTradingName !== "boolean" ||
    Object.keys(policy).some((key) => key !== "printTradingName")
  )
    throw new AppError("management.request_invalid", { field: "policy" });
  const receipt = validateDepartmentReceipt(input.receipt, languages.storageLanguages);
  for (const field of ["headerSubtitle", "footerMessage"] as const) {
    for (const [language, value] of Object.entries(receipt[field] ?? {})) {
      if (!languages.languages.includes(language) && current[field]?.[language] !== value) {
        throw new AppError("receipt.invalid", { reason: "invalid_language", field, language });
      }
    }
  }
  // Print previews may omit nonprinted setup without relaxing the save check.
  if (
    validateOperationDescription !== undefined &&
    !(allowEmptyDescription && receipt.operationDescription === undefined)
  ) {
    const description = (input.receipt as Record<string, unknown>).operationDescription;
    if (typeof description !== "string") {
      throw new AppError("management.request_invalid", { field: "operationDescription" });
    }
    try {
      validateOperationDescription(description);
    } catch (error) {
      if (!isAppError(error) || error.code !== "setup.request_invalid") throw error;
      throw new AppError("management.request_invalid", { field: "operationDescription" });
    }
    if (description.trim() === "") {
      throw new AppError("management.request_invalid", { field: "operationDescription" });
    }
  }
  if (validateOperationDescription === undefined && receipt.operationDescription !== undefined) {
    const description = receipt.operationDescription;
    if (
      description.length > 500 ||
      Array.from(description).some((character) => character < " " && !"\t\n\r".includes(character))
    ) {
      throw new AppError("receipt.invalid", {
        field: "operationDescription",
        reason: "invalid_description",
      });
    }
  }
  return {
    receipt,
    policy: {
      printTradingName: policy.printTradingName,
    },
    ...(receiptPrinterId !== undefined && { receiptPrinterId }),
  };
}
