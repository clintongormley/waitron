import { html, nothing, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";
import type { MadeHereItem } from "../api/client.js";
import "@waitron/ui/src/components/wt-banner.js";
import "./make-now.js";

/** The class every notice drawn in flow in the page's column above the shell carries, so the
 * last of them leaves room above a shell that rises over the page's padding (till-app-styles.ts). */
export const PAGE_NOTICE = "page-notice";

/** The bar saying a newer Waitron is ready, with Reload. */
export const updateBanner = (reload: () => void) =>
  html`<wt-banner
    class=${PAGE_NOTICE}
    data-test="update-bar"
    message=${t("update.message")}
    action-label=${t("update.reload")}
    @wt-banner-action=${reload}
  ></wt-banner>`;

/** A refusal or failure, in red. */
export const errorNotice = (said: string | TemplateResult) =>
  html`<p class="error ${PAGE_NOTICE}" role="alert">${said}</p>`;

/** That part of the bill is already paid: information, not a refusal. */
export const partPaidNotice = (said: string | TemplateResult) =>
  html`<wt-banner class=${PAGE_NOTICE} tone="info" data-bill-payments message=${said}></wt-banner>`;

/** Why the zones just chosen cannot take effect yet. */
export const pendingZonesNotice = (said: string) =>
  html`<p class=${PAGE_NOTICE} role="status" data-device-zones-pending>${said}</p>`;

/** The menu changed under the order being built, with a way to review it. */
export const menuChangedNotice = (review: () => void) =>
  html`<div class="refresh-notice ${PAGE_NOTICE}" data-active>
    <p class="refresh-message" role="status">${t("basket_refresh.pending")}</p>
    <wt-button variant="secondary" data-menu-review @click=${review}
      >${t("basket_refresh.review")}</wt-button
    >
  </div>`;

/** The clock-out was recorded but the log-out failed. */
export const clockedOutNotice = (said: string) =>
  html`<p class="refresh-message ${PAGE_NOTICE}" role="status" data-clocked-out>${said}</p>`;

/** Why the person's clock-in or clock-out was refused. */
export const clockRefusalNotice = (said: string) =>
  html`<p class="refresh-message ${PAGE_NOTICE}" role="status" data-clock-refusal>${said}</p>`;

/** The dishes staff make here now, until Done. */
export const makeNowNotice = (items: MadeHereItem[], dismiss: () => void) =>
  html`<till-make-now
    class=${items.length === 0 ? nothing : PAGE_NOTICE}
    .items=${items}
    @dismiss=${dismiss}
  ></till-make-now>`;
