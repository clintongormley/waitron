import { EMPTY_REQUIRED } from "@waitron/ui";
import {
  THEME_NAME_MAX_LENGTH,
  type ThemeNameRefusal,
  type ThemeNameResult,
} from "@waitron/ui-core/theme";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { fill, t } from "../i18n/t.js";

const REFUSAL_KEYS: Record<ThemeNameRefusal, StringKey> = {
  empty: "appearance.name_required",
  too_long: "appearance.name_too_long",
  reserved: "appearance.name_reserved",
};

/** Counted in NFC code points, as `checkThemeName` counts, so the proposal always fits. */
export function copyName(name: string): string {
  const room = THEME_NAME_MAX_LENGTH - [...fill("appearance.copy_name", { name: "" })].length;
  const kept = [...name.normalize("NFC").trim()].slice(0, room).join("").trimEnd();
  return fill("appearance.copy_name", { name: kept });
}

export function nameCheckText(result: ThemeNameResult): string {
  return result.ok
    ? ""
    : result.reason === "empty"
      ? EMPTY_REQUIRED
      : t(REFUSAL_KEYS[result.reason]);
}

/** The sentence for the name field, or "" when the refusal is not about the name. */
export function nameRefusalText(code: string, params: Record<string, unknown> | undefined): string {
  if (code === "theme.name_taken") return codeMessage(code);
  const reason = params?.reason;
  if (
    code === "theme.invalid" &&
    params?.field === "name" &&
    typeof reason === "string" &&
    Object.hasOwn(REFUSAL_KEYS, reason)
  ) {
    return t(REFUSAL_KEYS[reason as ThemeNameRefusal]);
  }
  return "";
}
