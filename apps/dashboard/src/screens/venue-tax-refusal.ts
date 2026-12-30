import { codeOf, paramsOf } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";

export function taxIdReason(code: string, reason: unknown): StringKey | undefined {
  const reasons: Record<string, StringKey> = {
    busy: "venue_details.tax_id_busy",
    spare: "venue_details.tax_id_spare",
    live: "venue_details.tax_id_live",
    history_invalid: "venue_details.tax_id_changed",
    head_moved: "venue_details.tax_id_changed",
  };
  return code === "sif.identity_change_waiting"
    ? /^(clock_|second_clock_missing)/.test(String(reason))
      ? "venue_details.tax_id_clock"
      : reasons[String(reason)]
    : undefined;
}

export function taxRefusal(error: unknown) {
  const code = codeOf(error);
  const { field, reason } = paramsOf(error) ?? {};
  const waiting = taxIdReason(code, reason);
  if (waiting)
    return {
      field: "taxId" as const,
      get message() {
        return t(waiting);
      },
    };
  if (field !== "legalName" && field !== "taxId") return;
  const name = field === "legalName";
  let key: StringKey;
  if (code === "venue.detail_changed")
    key = name ? "venue_details.legal_name_changed" : "venue_details.tax_id_changed";
  else if (code !== "venue.detail_invalid") return;
  else if (reason === "required") key = "venue_details.required";
  else if (reason === "unchanged")
    key = name ? "venue_details.legal_name_unchanged" : "venue_details.tax_id_unchanged";
  else key = name ? "venue_details.legal_name_format" : "venue_details.tax_id_invalid";
  return {
    field: name ? ("legalName" as const) : ("taxId" as const),
    get message() {
      return t(key);
    },
  };
}
