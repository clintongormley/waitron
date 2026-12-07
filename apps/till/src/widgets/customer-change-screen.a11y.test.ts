import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { invoiceMessage } from "../../test/invoice-screen.js";
import {
  OTHER_TAX_ID,
  changeView,
  confirmButton,
  fill,
  screenProps,
} from "../../test/customer-change-screen.js";
import "./customer-change-screen.js";
import type { TillCustomerChangeScreen } from "./customer-change-screen.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const withPrinter = changeView({
  delivery: {
    default: { medium: "a4", printerId: "pp-1", printerName: "HP Oficina" },
    printers: [{ id: "pp-1", name: "HP Oficina", kind: "a4" }],
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  },
});

describe.each(["light", "dark"] as const)("Change customer screen a11y (%s theme)", (theme) => {
  it.each(["filled", "other-customer", "invalid"] as const)(
    "%s has no violations",
    async (state) => {
      setLocale("es-ES");
      const { el } = await mountWidget<TillCustomerChangeScreen>(
        "till-customer-change-screen",
        screenProps(withPrinter),
        theme,
      );
      if (state === "other-customer") await fill(el, "taxId", OTHER_TAX_ID);
      if (state === "invalid") {
        await fill(el, "legalName", "");
        confirmButton(el).click();
        await el.updateComplete;
        expect(invoiceMessage(el)).toBe(t("form.fix_fields"));
      }
      await expectNoA11yViolations(el);
    },
  );
});
