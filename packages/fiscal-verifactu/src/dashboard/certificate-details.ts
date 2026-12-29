import type { TaxDetails } from "@waitron/dashboard-kit";
import type { CertificateRead } from "./client.js";

type Suggestion = Pick<Extract<CertificateRead, { outcome: "read" }>, "holder" | "nameDiffers">;

export function certificateDetails(
  saved: TaxDetails,
  edits: Partial<TaxDetails>,
  read: Suggestion,
  useHolder = false,
): TaxDetails {
  const { holder, nameDiffers } = read;
  if (useHolder && holder.taxId) {
    return {
      legalName: holder.legalName ?? edits.legalName ?? saved.legalName,
      taxId: holder.taxId,
    };
  }
  if (saved.taxId && holder.taxId !== saved.taxId) return { ...saved, ...edits };
  return {
    legalName: nameDiffers ? (holder.legalName ?? saved.legalName) : saved.legalName,
    taxId: saved.taxId || holder.taxId || "",
    ...edits,
  };
}
