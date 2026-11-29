import type { TillApp } from "../src/till-app.js";
import { panelBackButton } from "../src/widgets/test-helpers.js";
import "../src/widgets/invoice-details-screen.js";

/** Finds and drives the full invoice's screen (`till-invoice-details-screen`) inside the till. */

export const INVOICE_SCREEN = "till-invoice-details-screen";
export type InvoiceScreen = HTMLElementTagNameMap["till-invoice-details-screen"];

export const invoiceScreen = (el: TillApp): InvoiceScreen | null =>
  el.shadowRoot!.querySelector(INVOICE_SCREEN);

/** The one message above the screen's foot, "" when there is none. */
export function invoiceMessage(screen: Element): string {
  return [...screen.shadowRoot!.querySelectorAll("wt-foot-button-bar [data-error]")]
    .map((node) => node.textContent!.trim())
    .join(" ");
}

/** The top bar's Back, which leaves as the window's Cancel did. */
export function invoiceBack(screen: Element): HTMLElement {
  return panelBackButton(screen.shadowRoot!.querySelector<HTMLElement>("wt-top-bar")!);
}

async function settle(screen: Element): Promise<void> {
  await (screen as InvoiceScreen).updateComplete;
}

function change(control: Element, value: string): void {
  (control as HTMLElement & { value: string }).value = value;
  control.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

/** Picks what the window's one Delivery dropdown offered (`receipt`, `a4`, `email` or `saved`):
 * Email it on the switch, or Print it and then that printer. */
export async function chooseInvoiceDelivery(screen: Element, value: string): Promise<void> {
  const root = screen.shadowRoot!;
  const by = root.querySelector("[name=delivery]");
  if (value === "email") {
    change(by!, "email");
    await settle(screen);
    return;
  }
  if (by !== null && root.querySelector("[name=printer]") === null) {
    change(by, "print");
    await settle(screen);
  }
  change(root.querySelector("[name=printer]")!, value);
  await settle(screen);
}

/** What the window's one Delivery dropdown would show: `email` for Email it, else the printer. */
export function invoiceDeliveryShown(screen: Element): string | undefined {
  const root = screen.shadowRoot!;
  const value = (name: string) =>
    root.querySelector<HTMLElement & { value: string }>(`[name=${name}]`)?.value;
  return value("delivery") === "email" ? "email" : value("printer");
}
