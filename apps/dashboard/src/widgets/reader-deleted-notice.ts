import { css, html } from "lit";
import "@waitron/ui/src/components/wt-toast.js";
import { fill, t } from "../i18n/t.js";

export { syncBatchNotice as syncReaderDeletedNotice } from "./product-list-action-feedback.js";

export const readerDeletedNoticeStyles = css`
  .reader-deleted-notice {
    position: fixed;
    z-index: 10;
    inset: auto var(--wt-space-3) calc(var(--wt-space-3) + env(safe-area-inset-bottom));
    max-inline-size: calc(var(--wt-tap-min) * 11);
    inline-size: auto;
    margin: 0 auto;
    padding: 0;
    border: 0;
    color: inherit;
    background: transparent;
    overflow-wrap: anywhere;
  }
  .reader-deleted-notice:not([open]) {
    display: none;
  }
`;

/** Says which reader a delete removed; `name` is null while nothing was just deleted. */
export function readerDeletedNotice(name: string | null, dismiss: () => void) {
  return html`<wt-toast
    class="reader-deleted-notice"
    data-test="reader-deleted-notice"
    popover="manual"
    tone="info"
    .held=${true}
    .open=${name !== null}
    .message=${name === null ? "" : fill("payments.deleted", { name })}
    close-label=${t("action.close")}
    @wt-close=${dismiss}
  ></wt-toast>`;
}
