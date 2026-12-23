import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-toast.js";
import { t } from "../i18n/t.js";

export function pageToast(open: boolean, message: string, dismiss: () => void, testId?: string) {
  return html`<wt-toast
    class="page-toast"
    data-test=${testId ?? nothing}
    popover="manual"
    tone="info"
    .held=${open}
    .open=${open}
    .message=${message}
    close-label=${t("action.close")}
    @wt-close=${dismiss}
  ></wt-toast>`;
}

/** Places a `wt-toast` popover carrying the `page-toast` class at the foot of the page. */
export const pageToastStyles = css`
  .page-toast {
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
  .page-toast:not([open]) {
    display: none;
  }
`;

const releasing = new WeakSet<Element>();

/** Opens or closes the toast's popover. A toast is held while its popover opens, so its live
 * region exists before its words arrive; one already showing is never held again, or a refusal
 * turning back into a result would hide it and the button just pressed. */
export function syncPageToast(toast: HTMLElementTagNameMap["wt-toast"] | null): void {
  if (!toast?.isConnected || !toast.showPopover) return;
  if (toast.open === toast.matches(":popover-open")) {
    if (toast.open && toast.held && !releasing.has(toast)) toast.held = false;
    return;
  }
  if (!toast.open) return toast.hidePopover();
  toast.showPopover();
  if (!toast.held) return;
  releasing.add(toast);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      releasing.delete(toast);
      toast.held = false;
    }),
  );
}
