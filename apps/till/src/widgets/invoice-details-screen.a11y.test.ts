import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./invoice-details-screen.js";
import type { TillInvoiceDetailsScreen } from "./invoice-details-screen.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const printerAndEmail: InvoiceDeliveryOptions = {
  invoicePrinter: { id: "pp-1", name: "HP Oficina" },
  emailAvailable: true,
  emailNeedsReceiptContact: false,
};

async function choose(el: TillInvoiceDetailsScreen, name: string, value: string) {
  el.shadowRoot!.querySelector(`[name=${name}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

describe.each(["light", "dark"] as const)("full invoice screen a11y (%s theme)", (theme) => {
  it.each([
    "empty",
    "print",
    "email",
    "invalid",
    "printer-refusal",
    "no-email-note",
    "passport",
    "receipt-instead",
  ] as const)("%s has no violations", async (state) => {
    setLocale("es-ES");
    const { el, host } = await mountWidget<TillInvoiceDetailsScreen>(
      "till-invoice-details-screen",
      {
        backLabel: "Mesa 4",
        billName: "Cuenta 1",
        offerSimplified: state === "receipt-instead",
        ...(state === "empty" || state === "passport" || state === "receipt-instead"
          ? {}
          : {
              deliveryOptions:
                state === "no-email-note"
                  ? { ...printerAndEmail, emailAvailable: false, emailNeedsReceiptContact: true }
                  : printerAndEmail,
            }),
      },
      theme,
    );
    if (state === "email") await choose(el, "delivery", "email");
    if (state === "passport") await choose(el, "identifierType", "passport");
    if (state === "no-email-note")
      expect(el.shadowRoot!.querySelector("[data-email-note]")!.textContent!.trim()).toBe(
        t("invoice.email_needs_receipt_contact"),
      );
    if (state === "printer-refusal") {
      el.refusal = t("invoice.delivery_printer_changed");
      el.refusalField = "printer";
      await el.updateComplete;
    }
    if (state === "invalid") {
      await choose(el, "legalName", "Ana");
      el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-error]")!.textContent!.trim()).toBe(
        t("form.fix_fields"),
      );
    }
    await expectNoA11yViolations(host);
  });
});
