import { html } from "lit";
import "@waitron/ui/src/components/wt-toast.js";
import { fill, t } from "../i18n/t.js";

/** Says which reader a delete removed; `name` is null while nothing was just deleted. */
export function readerDeletedNotice(name: string | null, dismiss: () => void) {
  return html`<wt-toast
    class="page-toast"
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
