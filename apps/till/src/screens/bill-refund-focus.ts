import type { LitElement } from "lit";
import { scrollAreaOf } from "../widgets/row-text.js";

/** Scrolls the order to its end, where View payments lists the refund, while `current` holds. */
export async function showOrderEnd(host: LitElement, current: () => boolean): Promise<void> {
  await host.updateComplete;
  const order = host.renderRoot.querySelector("till-table-order-screen, till-counter-screen");
  await (order as LitElement | null)?.updateComplete;
  const payments = order?.shadowRoot?.querySelector("[data-view-payments]");
  if (!current() || !payments?.checkVisibility()) return;
  const area = scrollAreaOf(payments);
  area.scrollTop = area.scrollHeight;
}

export async function focusAfterRefundApproval(host: LitElement): Promise<void> {
  await host.updateComplete;
  const refund = host.renderRoot.querySelector("till-bill-refund-dialog");
  await refund?.updateComplete;
  refund?.shadowRoot
    ?.querySelector<HTMLElement>("[data-refund-continue], [data-refund-terminal-done]")
    ?.focus();
}

export async function focusAfterRefundView(
  host: LitElement,
  action: "refund" | "refund-ack",
  id: string,
  direct?: "table" | "counter",
): Promise<void> {
  await host.updateComplete;
  if (direct !== undefined) {
    const order = host.renderRoot.querySelector(
      direct === "table" ? "till-table-order-screen" : "till-counter-screen",
    );
    await order?.updateComplete;
    const root = order?.shadowRoot;
    const target =
      root?.querySelector<HTMLElement>("[data-give-back]") ??
      root?.querySelector<HTMLElement>("[data-view-payments]");
    target?.focus();
    return;
  }
  const dialog = host.renderRoot.querySelector("till-bill-pay-dialog");
  await dialog?.updateComplete;
  const root = dialog?.shadowRoot;
  const top = root?.querySelector("wt-top-bar");
  await top?.updateComplete;
  const fallback =
    action === "refund"
      ? "wt-form-actions wt-button"
      : 'wt-price-input[name="tendered"], wt-input[name="externalRef"]';
  const target =
    root?.querySelector<HTMLElement>(`[data-payment-${action}="${CSS.escape(id)}"]`) ??
    root?.querySelector<HTMLElement>(fallback) ??
    top?.shadowRoot?.querySelector("wt-button");
  target?.focus();
}
