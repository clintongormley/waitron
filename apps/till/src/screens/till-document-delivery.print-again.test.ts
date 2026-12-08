import { afterEach, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import type { TillApi } from "../api/client.js";
import type { TillSaleResult } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { deferred } from "../../test/clock-app.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { TillDocumentDelivery, type HistoricalReceipt } from "./till-document-delivery.js";

class DeliveryHost extends LitElement {}
customElements.define("test-print-again-delivery-host", DeliveryHost);
afterEach(cleanupWidgets);

/** An orderless simplified receipt found from Find a bill: its copy goes by the transaction route,
 * outside the delivery section's own checks. */
async function foundReceipt() {
  const { el: host } = await mountWidget<DeliveryHost>("test-print-again-delivery-host", {});
  const screen: { receipt: HistoricalReceipt | null; session: number } = {
    receipt: { kind: "invoice", saleId: "sale-1", workingOrderId: null, returnTo: "find-bill" },
    session: 1,
  };
  const answer = deferred<void>();
  const reprintTransaction = vi.fn(() => answer.promise);
  const callbacks = {
    api: () => ({ reprintTransaction }) as unknown as TillApi,
    operatorSession: () => screen.session,
    result: () => ({ invoiceType: "F2" }) as TillSaleResult,
    orderId: () => undefined,
    historicalReceipt: () => screen.receipt,
  } as unknown as ConstructorParameters<typeof TillDocumentDelivery>[1];
  const delivery = new TillDocumentDelivery(host, callbacks);
  return { host, screen, answer, reprintTransaction, delivery };
}

type Found = Awaited<ReturnType<typeof foundReceipt>>;

const refused = { code: "receipt.printer_unavailable", status: 409 };

it("words a copy's refusal while the same receipt and person are on screen", async () => {
  const { answer, reprintTransaction, delivery } = await foundReceipt();
  const words = delivery.printAgain({ printerId: "bar", whole: false }, false);
  answer.reject(refused);
  expect(await words).toBe(codeMessage("receipt.printer_unavailable"));
  expect(reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-1", undefined, "bar");
});

it.each([
  [
    "another receipt is opened",
    ({ screen }: Found) => {
      screen.receipt = { ...screen.receipt!, saleId: "sale-2" } as HistoricalReceipt;
    },
  ],
  [
    "another person signs in",
    ({ screen }: Found) => {
      screen.session = 2;
    },
  ],
  ["the screen is gone", ({ host }: Found) => host.remove()],
])("answers nothing for a copy refused after %s", async (_, change) => {
  const found = await foundReceipt();
  const words = found.delivery.printAgain({ printerId: "bar", whole: false }, false);
  change(found);
  found.answer.reject(refused);
  expect(await words).toBeUndefined();
});
