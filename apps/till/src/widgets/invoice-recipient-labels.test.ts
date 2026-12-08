import { afterEach, beforeEach, expect, it } from "vitest";
import { englishRecipientLabels } from "@waitron/ui/test/invoice-recipient-labels.js";
import "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import type { WtInvoiceRecipientFields } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { invoiceRecipientLabels } from "@waitron/ui/src/components/invoice-recipient-labels.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

it("gives the shared fields the English labels their tests mount with", () => {
  expect(invoiceRecipientLabels(t, t)).toEqual(englishRecipientLabels);
});

it.each([
  ["en", "Customer city"],
  ["es-ES", es["invoice.locality"]],
] as const)("labels the town field as the city in %s", async (locale, label) => {
  const previousLocale = currentLocale();
  try {
    setLocale(locale);
    const { el } = await mountWidget<WtInvoiceRecipientFields>("wt-invoice-recipient-fields", {
      labels: invoiceRecipientLabels(t, t),
      locale: currentLocale(),
      printers: [],
    });
    expect(
      el.querySelector<HTMLElement & { label: string }>("wt-input[name=locality]")!.label,
    ).toBe(label);
  } finally {
    setLocale(previousLocale);
  }
});
