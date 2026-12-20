import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";

/** The words for a refusal of a press that closes a reopened bill first because the bill's
 * correction can be neither printed nor emailed, or undefined for any other refusal: those two
 * codes' catalogue sentences speak of printing a copy, or of the profile in general. */
export function unsendableCorrection(
  error: unknown,
  key: StringKey = "reopened_close.correction_unsendable",
): string | undefined {
  const { code, action } = (error ?? {}) as { code?: unknown; action?: unknown };
  return code === "receipt.no_printer" ||
    (code === "device.forbidden_action" && action === "receipt")
    ? t(key)
    : undefined;
}
