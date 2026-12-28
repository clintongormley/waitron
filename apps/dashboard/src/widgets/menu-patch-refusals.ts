import { EMPTY_REQUIRED } from "@waitron/ui";
import type { AppError } from "@waitron/shared";
import { parseMenuPatch } from "@waitron/menu/src/menu-patch.js";
import type { MenuPatchTarget } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

export function refusalText(field: string, error: unknown, raw: unknown): string {
  if (field === "name" || field === "internalName") return EMPTY_REQUIRED;
  if (field === "price" && typeof raw === "string" && !raw.trim()) return EMPTY_REQUIRED;
  if (field === "price") return t("editor.price_invalid");
  return codeMessage(
    (error as AppError<"menu_patch.invalid">).params.reason ?? "menu_patch.invalid",
  );
}

/** A merge refusal can name no language whose text fails the patch parser. */
export function refusedLanguage(
  target: MenuPatchTarget,
  field: string,
  value: Record<string, string>,
): string | undefined {
  const languages = Object.keys(value);
  return languages.find((language) => {
    try {
      parseMenuPatch([{ target, field, value: { [language]: value[language] } }]);
      return false;
    } catch {
      return true;
    }
  });
}
