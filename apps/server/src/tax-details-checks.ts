import { getCountryPack } from "@waitron/country-packs";
import type { FiscalContribution } from "@waitron/fiscal";
import { AppError, hasCode, isAppError } from "@waitron/shared";
import "./errors.js";

/** Why the fiscal module refuses a legal name that is not empty, if it does. */
export function legalNameRefusal(
  fiscal: Pick<FiscalContribution, "venueFields">,
  legalName: string,
): "fiscal_format" | undefined {
  try {
    fiscal.venueFields?.validateLegalName(legalName);
    return undefined;
  } catch (error) {
    if (
      !isAppError(error) ||
      !hasCode(error, "setup.request_invalid") ||
      error.params.field !== "legalName"
    )
      throw error;
    return "fiscal_format";
  }
}

/** The tax ID as the country writes it; a missing or wrong one is refused. */
export function checkedTaxId(value: string, country: string): string {
  const checked = getCountryPack(country)?.taxIdentifier?.validate(value);
  if (checked?.valid) return checked.normalized;
  throw new AppError("venue.detail_invalid", {
    field: "taxId",
    reason: value === "" ? "required" : "invalid",
  });
}
