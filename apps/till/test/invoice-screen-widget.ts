import { mountWidget } from "../src/widgets/test-helpers.js";
import "../src/widgets/invoice-details-screen.js";
import type {
  InvoiceRecipientDetail,
  TillInvoiceDetailsScreen,
} from "../src/widgets/invoice-details-screen.js";

/** Mounts and drives the full invoice's screen on its own, outside the till. */

export async function mountDialog() {
  const { el } = await mountWidget<TillInvoiceDetailsScreen>("till-invoice-details-screen", {});
  return el;
}

export async function fill(el: TillInvoiceDetailsScreen, name: string, value: string) {
  const field = el.shadowRoot!.querySelector<HTMLElement>(
    `:is(wt-input,wt-address-lookup)[name=${name}]`,
  )!;
  const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

export function confirmations(el: TillInvoiceDetailsScreen) {
  const sent: InvoiceRecipientDetail[] = [];
  el.addEventListener("invoice-recipient-confirm", (event) =>
    sent.push((event as CustomEvent<InvoiceRecipientDetail>).detail),
  );
  return sent;
}
