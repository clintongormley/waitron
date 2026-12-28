import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { invalidFieldsMessage, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { invoiceDeliveryShown, invoiceMessage } from "../../test/invoice-screen.js";
import "./invoice-details-screen.js";
import type { TillInvoiceDetailsScreen } from "./invoice-details-screen.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const saveButton = (el: TillInvoiceDetailsScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-invoice-save]")!;

describe.each(["light", "dark"] as const)("full invoice screen a11y (%s theme)", (theme) => {
  it.each([
    "empty",
    "invalid",
    "field-refusal",
    "network-and-invalid",
    "delivery-receipt",
    "delivery-a4",
    "printer-refusal",
    "saved-choice",
    "delivery-email",
    "email-invalid",
    "email-needs-contact",
    "simplified-offered",
  ] as const)("%s form has no violations", async (state) => {
    setLocale("es-ES");
    const withEmail = state === "delivery-email" || state === "email-invalid";
    const withPrinter =
      state.startsWith("delivery") ||
      state === "printer-refusal" ||
      state === "saved-choice" ||
      state === "email-needs-contact" ||
      withEmail;
    const { el, host } = await mountWidget<TillInvoiceDetailsScreen>(
      "till-invoice-details-screen",
      {
        backLabel: "Table 4",
        billName: "Bill 1",
        ...(withPrinter
          ? {
              deliveryOptions: {
                printers: [{ id: "pp-1", name: "Office HP", kind: "a4", own: "invoice" }],
                emailAvailable: withEmail,
                emailNeedsReceiptContact: state === "email-needs-contact",
              },
              ...(state === "saved-choice"
                ? { savedDelivery: { medium: "email", recipient: "ana@example.com" } as const }
                : state === "delivery-receipt"
                  ? { savedDelivery: { medium: "receipt" } as const }
                  : {}),
            }
          : state === "simplified-offered"
            ? { offerSimplified: true }
            : {}),
      },
      theme,
    );
    if (state === "simplified-offered")
      expect(el.shadowRoot!.querySelector("[data-invoice-simplified]")).not.toBeNull();
    if (withPrinter) {
      const printer = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
        "wt-combobox[name=printer]",
      )!;
      expect(printer).not.toBeNull();
      if (state === "saved-choice") expect(printer.value).toBe("saved");
      else if (state === "delivery-receipt") expect(printer.value).toBe("receipt");
      else if (withEmail) {
        const by = el.shadowRoot!.querySelector("wt-segmented-control[name=delivery]")!;
        [...by.shadowRoot!.querySelectorAll<HTMLElement>("[role=radio]")]
          .find((radio) => radio.textContent!.trim() === t("invoice.send_email"))!
          .click();
        await el.updateComplete;
        expect(invoiceDeliveryShown(el)).toBe("email");
      } else {
        printer.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
        await printer.updateComplete;
        const label = printer.options.find((option) => option.value === "a4")!.label;
        [...printer.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")]
          .find((row) => row.querySelector(".option-label")!.textContent!.trim() === label)!
          .click();
        await el.updateComplete;
        expect(printer.value).toBe("a4");
      }
    }
    if (withEmail) {
      const email = el.shadowRoot!.querySelector("wt-input[name=email]")!;
      if (state === "delivery-email")
        await userEvent.fill(
          page.elementLocator(email.shadowRoot!.querySelector("input")!),
          "ana@example.com",
        );
      else {
        el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
        await el.updateComplete;
        expect(
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=email]")!
            .error,
        ).toBe(EMPTY_REQUIRED);
      }
    }
    if (state === "email-needs-contact")
      expect(el.shadowRoot!.querySelector("[data-email-note]")!.textContent!.trim()).toBe(
        t("invoice.email_needs_receipt_contact"),
      );
    if (state === "printer-refusal") {
      el.refusal = codeMessage("invoice_delivery.printer_invalid");
      el.refusalField = "printer";
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=printer]")!.error,
      ).toBe(el.refusal);
      expect(invoiceMessage(el)).toBe(invalidFieldsMessage(1));
    }
    if (state === "field-refusal") {
      el.refusal = "Check the customer's name";
      el.refusalField = "legalName";
      await el.updateComplete;
    }
    if (state === "network-and-invalid") {
      el.refusal = "No se ha podido conectar con el servidor";
      await el.updateComplete;
    }
    if (state === "invalid" || state === "network-and-invalid") {
      const taxId = el.shadowRoot!.querySelector("wt-input[name=taxId]")!;
      await userEvent.fill(page.elementLocator(taxId.shadowRoot!.querySelector("input")!), "123");
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
      await el.updateComplete;
      expect(invoiceMessage(el)).toContain(invalidFieldsMessage(6));
    }
    await expectNoA11yViolations(host);
  });

  it("has no violations when it opens, with Save quiet and disabled", async () => {
    setLocale("es-ES");
    const { el, host } = await mountWidget<TillInvoiceDetailsScreen>(
      "till-invoice-details-screen",
      {},
      theme,
    );
    await saveButton(el).updateComplete;
    expect(saveButton(el).variant).toBe("secondary");
    expect(saveButton(el).disabled).toBe(true);
    await expectNoA11yViolations(host);
  });

  it("has no violations once a field changes, with Save primary and enabled", async () => {
    setLocale("es-ES");
    const { el, host } = await mountWidget<TillInvoiceDetailsScreen>(
      "till-invoice-details-screen",
      {},
      theme,
    );
    const field = el.shadowRoot!.querySelector("wt-input[name=legalName]")!;
    await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), "Ana");
    await el.updateComplete;
    await saveButton(el).updateComplete;
    expect(saveButton(el).variant).toBe("primary");
    expect(saveButton(el).disabled).toBe(false);
    await expectNoA11yViolations(host);
  });
});

for (const theme of ["light", "dark"] as const) {
  it(`foreign document fields and errors are accessible in ${theme}`, async () => {
    setLocale("en-GB");
    const { el, host } = await mountWidget<TillInvoiceDetailsScreen>(
      "till-invoice-details-screen",
      {},
      theme,
    );
    el.shadowRoot!.querySelector("[name=identifierType]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "passport" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    await expectNoA11yViolations(host);
    el.shadowRoot!.querySelector("[name=taxId]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "P123" }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await el.updateComplete;
    await expect
      .poll(
        () =>
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
            "[name=identifierCountryCode]",
          )!.error,
      )
      .not.toBe("");
    await expectNoA11yViolations(host);
  });
}

for (const theme of ["light", "dark"] as const) {
  it(`the address search, open and with its line, is accessible in ${theme}`, async () => {
    setLocale("es-ES");
    const { el, host } = await mountWidget<TillInvoiceDetailsScreen>(
      "till-invoice-details-screen",
      {
        addressProvider: {
          suggest: async () => [
            { id: "s1", label: "Calle Mayor 1", secondaryLabel: "28013 Madrid" },
          ],
          resolve: async () => ({
            lines: ["Rua Augusta 1"],
            locality: "Lisboa",
            postalCode: "1100-048",
            countryCode: "PT",
          }),
        },
      },
      theme,
    );
    const search =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-address-lookup"]>(
        "wt-address-lookup",
      )!;
    search.delay = 0;
    await userEvent.fill(page.elementLocator(search.shadowRoot!.querySelector("input")!), "Mayor");
    await expect.poll(() => search.shadowRoot!.querySelectorAll("[role=option]").length).toBe(1);
    await userEvent.keyboard("{ArrowDown}");
    await expectNoA11yViolations(host);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => search.message).not.toBe("");
    await expectNoA11yViolations(host);
  });
}
