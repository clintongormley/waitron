import { html, nothing } from "lit";
import "@waitron/ui/src/components/wt-toast.js";
import { codeOf } from "../i18n/codes.js";
import { refusalText } from "./delete-refusal.js";
import { fill, t } from "../i18n/t.js";
import { countOf } from "./count-text.js";
import { dashboardReadNotice } from "./dashboard-read-notice.js";
import type {
  ProductAvailabilityRefusal,
  ProductBatchNotice,
} from "./product-availability-actions.js";

export function productRoutingFeedback(error: unknown, retry?: () => void) {
  return html`<div slot="toolbar-bottom" data-test="routing-unavailable">
    ${dashboardReadNotice(error, retry, t("folders.routing_unavailable"))}
  </div>`;
}

export function availabilityRefusalText({
  batch,
  name,
  error,
}: ProductAvailabilityRefusal): string {
  const code = codeOf(error);
  const reason = refusalText(code, (error as { params?: unknown })?.params);
  const message =
    name === undefined
      ? reason
      : batch && code === "product.deleted"
        ? fill("product.batch_availability_deleted", { name })
        : fill("product.availability_refused", { name, reason });
  // A lost reply can follow a committed write.
  return batch && !code.startsWith("connection.") && code !== "server.internal"
    ? fill("product.batch_availability_refused", { reason: message })
    : message;
}

export function productBatchNotice(
  notice: Exclude<ProductBatchNotice, ProductAvailabilityRefusal> | null,
  dismiss: (event: Event) => void,
  action: unknown = nothing,
) {
  const kept = notice !== null && "recordingId" in notice;
  const result = notice !== null && (!("words" in notice) || !notice.refused);
  const message =
    notice === null
      ? ""
      : "words" in notice
        ? notice.words()
        : countOf(
            notice.available ? "product.marked_available" : "product.marked_unavailable",
            notice.count,
          );
  return html`<wt-toast
    class="page-toast"
    data-test="batch-availability-notice"
    popover="manual"
    tone=${result ? "info" : "error"}
    .duration=${result && !kept ? 8000 : 0}
    .held=${result}
    .open=${notice !== null}
    .message=${message}
    close-label=${t("action.close")}
    @wt-close=${dismiss}
    >${action}</wt-toast
  >`;
}

export function clearProductSearch(clear: () => void, slot?: string) {
  return html`<wt-button slot=${slot ?? nothing} variant="secondary" @click=${clear}
    >${t("product.clear_search_filters")}</wt-button
  >`;
}

export function hiddenProductSave(name: string, clear: () => void) {
  return html`<div slot="toolbar-bottom" class="actions" data-test="product-saved-hidden">
    <span role="status">${fill("product.saved_hidden", { name })}</span>
    ${clearProductSearch(clear)}
  </div>`;
}
