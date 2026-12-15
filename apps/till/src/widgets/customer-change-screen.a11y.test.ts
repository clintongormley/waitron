import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { invalidFieldsMessage, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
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

const refused = (code: string, more: Record<string, unknown> = {}) =>
  Object.assign(new Error(code), { code, status: 409, ...more });

describe.each(["light", "dark"] as const)("Change customer screen a11y (%s theme)", (theme) => {
  it.each(["filled", "other-customer", "invalid", "refused", "way-refused", "pin"] as const)(
    "%s has no violations",
    async (state) => {
      setLocale("es-ES");
      const props = screenProps(withPrinter);
      props.api.listApprovers.mockResolvedValue([{ personId: "boss", displayName: "Marta" }]);
      if (state === "refused")
        props.api.changeCustomer.mockRejectedValue(refused("sale.customer_unchanged"));
      if (state === "way-refused")
        props.api.changeCustomer.mockRejectedValue(
          refused("invoice_delivery.printer_invalid", { field: "correctiveDelivery.printerId" }),
        );
      if (state === "pin")
        props.api.changeCustomer.mockRejectedValue(
          refused("authorization.not_permitted", { status: 403, permission: "sale.rectify" }),
        );
      const { el } = await mountWidget<TillCustomerChangeScreen>(
        "till-customer-change-screen",
        props,
        theme,
      );
      if (state === "other-customer") await fill(el, "taxId", OTHER_TAX_ID);
      if (state === "invalid") {
        await fill(el, "legalName", "");
        confirmButton(el).click();
        await el.updateComplete;
        expect(invoiceMessage(el)).toBe(invalidFieldsMessage(1));
      }
      if (state === "refused" || state === "way-refused" || state === "pin") {
        await fill(el, "legalName", "Acme Catering SL");
        confirmButton(el).click();
        await vi.waitFor(() => expect(props.api.changeCustomer).toHaveBeenCalledOnce());
      }
      if (state === "refused")
        await vi.waitFor(() =>
          expect(invoiceMessage(el)).toBe(codeMessage("sale.customer_unchanged")),
        );
      if (state === "way-refused")
        await vi.waitFor(() =>
          expect(el.shadowRoot!.querySelector("till-corrective-choice")!.error).toBe(
            t("give_back.corrective_printer_invalid"),
          ),
        );
      if (state === "pin") {
        const pin = () => el.shadowRoot!.querySelector("till-supervisor-override-dialog");
        await vi.waitFor(() => expect(pin()).not.toBeNull());
        await pin()!.updateComplete;
      }
      await el.updateComplete;
      await expectNoA11yViolations(el);
    },
  );
});
