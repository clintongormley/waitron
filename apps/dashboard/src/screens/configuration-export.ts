import { html, nothing } from "lit";
import { signInInPlace, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import { codeOf, paramsOf, refusedPermission } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function exportFieldError(passphrase: string, confirm: string) {
  // Match the minimum in apps/server/src/configuration-export-api.ts.
  if (passphrase.length < 12) return t("backup.configuration.passphrase_error");
  if (passphrase !== confirm) return t("backup.configuration.match_error");
  return null;
}

const menuReviewPath = (menuId: string) => `/menus/menu/${encodeURIComponent(menuId)}/view/preview`;

/** What a person can press under a Cloud refusal: the changed menu's review, or a sign-in with the
 * permission they lack. */
export function cloudRefusalAction(
  error: unknown,
  canManageMenus: boolean,
  continuation: DashboardPermissionContinuation | undefined,
) {
  if (!error) return nothing;
  const menuId = codeOf(error) === "cloud.menu_changed" ? paramsOf(error)?.menuId : undefined;
  if (typeof menuId === "string" && canManageMenus)
    return html`<div class="refusal-action">
      <wt-button variant="secondary" href=${menuReviewPath(menuId)}
        >${t("menus.review_publish")}</wt-button
      >
    </div>`;
  const permission = menuId === undefined ? refusedPermission(error) : "menu.manage";
  return permission && continuation
    ? html`<div class="refusal-action">
        <wt-button
          id="permission-sign-in"
          variant="secondary"
          @click=${() => void signInInPlace(continuation, permission)}
          >${t("permission_sign_in.heading")}</wt-button
        >
      </div>`
    : nothing;
}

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
  return { message: t("backup.configuration.request_error") };
}
