import { invoiceTaxIdForSearch } from "@waitron/country-packs";
import { AppError } from "@waitron/shared";
import "./errors.js";

/** The query's `taxId`, normalised; refuses `management.request_invalid` `{ field: "taxId" }`. */
export function requiredInvoiceTaxId(raw: string | undefined): string {
  const taxId = raw === undefined ? undefined : invoiceTaxIdForSearch(raw);
  if (taxId === undefined) throw new AppError("management.request_invalid", { field: "taxId" });
  return taxId;
}
