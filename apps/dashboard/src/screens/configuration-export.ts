import { formatMoney } from "@waitron/shared";
import { codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function exportFieldError(passphrase: string, confirm: string) {
  // Match the minimum in apps/server/src/configuration-export-api.ts.
  if (passphrase.length < 12) return t("backup.configuration.passphrase_error");
  if (passphrase !== confirm) return t("backup.configuration.match_error");
  return null;
}

export const menuReviewPath = (menuId: string) =>
  `/menus/menu/${encodeURIComponent(menuId)}/view/preview`;

export function exportRefusal(error: unknown): { message: string; review?: string } {
  if (codeOf(error) === "configuration_export.menu_changed") {
    const { menuId, menu, dish, draft, live } = (
      error as {
        params: { menuId: string; menu: string; dish?: string; draft?: string; live?: string };
      }
    ).params;
    const message =
      dish && draft && live
        ? fill("backup.configuration.price_changed", {
            menu,
            dish,
            draft: formatMoney(draft, currentLocale()),
            live: formatMoney(live, currentLocale()),
          })
        : fill("backup.configuration.menu_changed", { menu });
    return { message, review: menuReviewPath(menuId) };
  }
  if (codeOf(error) === "configuration_export.too_large")
    return { message: t("backup.configuration.too_large") };
  return { message: t("backup.configuration.request_error") };
}

export function exportFileName(venueName: string): string {
  const venue = Array.from(venueName.normalize())
    .slice(0, 48)
    .join("")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, "-")
    .replace(/^-|-$/g, "");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `waitron-configuration-${venue ? venue + "-" : ""}${stamp}.enc`;
}
