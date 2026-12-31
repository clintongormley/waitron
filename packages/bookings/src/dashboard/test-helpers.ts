import { applyTokens } from "@waitron/ui";
import type { DocumentPrinters, PaymentDeliveryWays } from "./client.js";

// Mounts by assigning properties, not markup: the widgets take objects that cannot travel through an
// attribute.

const mounted: HTMLElement[] = [];

export interface Mounted<T extends HTMLElement> {
  el: T;
  host: HTMLElement;
}

export async function mountWidget<T extends HTMLElement>(
  tag: string,
  props: Partial<T>,
): Promise<Mounted<T>> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  applyTokens(host);
  mounted.push(host);

  const el = document.createElement(tag) as T;
  Object.assign(el, props);
  host.appendChild(el);
  await (el as T & { updateComplete: Promise<unknown> }).updateComplete;
  return { el, host };
}

/** Use as `afterEach(cleanupWidgets)`. */
export function cleanupWidgets(): void {
  for (const host of mounted.splice(0)) host.remove();
}

/** What the box answers Record a payment about its printers and email: one receipt printer, the
 * venue's own for both documents, and email working, unless `over` says otherwise. */
export function paymentWays(over: Partial<PaymentDeliveryWays> = {}): PaymentDeliveryWays {
  const bar: DocumentPrinters = {
    printers: [{ id: "bar", name: "Bar", paper: "80mm", switchedOff: false }],
    startsOn: "bar",
  };
  return { drawers: [], receipt: bar, invoice: bar, emailAvailable: true, ...over };
}

export function bookingRows(el: HTMLElement) {
  return el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
}
