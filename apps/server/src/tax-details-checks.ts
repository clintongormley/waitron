import { getCountryPack } from "@waitron/country-packs";
import type { Transaction } from "@waitron/db";
import type { FiscalContribution } from "@waitron/fiscal";
import { AppError, hasCode, isAppError, type NodeId } from "@waitron/shared";
import "./errors.js";

/** What a box that may change its tax ID needs for it; a box that may not has none. */
export interface TaxIdChangeAccess {
  nodeId: NodeId;
  readClock: () => Promise<boolean>;
  busy: () => boolean;
  alone: (tx: Transaction) => Promise<boolean>;
}

export async function refuseBusyOrSpare(access: TaxIdChangeAccess, tx: Transaction): Promise<void> {
  if (access.busy()) throw new AppError("sif.identity_change_waiting", { reason: "busy" });
  if (!(await access.alone(tx)))
    throw new AppError("sif.identity_change_waiting", { reason: "spare" });
}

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
