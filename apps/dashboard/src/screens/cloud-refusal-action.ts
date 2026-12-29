import { html, nothing } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import { signInInPlace, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { codeOf, paramsOf, refusedPermission } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { menuReviewPath } from "./configuration-export.js";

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
          @click=${() => void signInInPlace(continuation, permission, "permission_sign_in.cloud")}
          >${t("permission_sign_in.heading")}</wt-button
        >
      </div>`
    : nothing;
}
