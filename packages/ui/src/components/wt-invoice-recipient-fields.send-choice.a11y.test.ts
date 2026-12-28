import { EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { englishRecipientLabels } from "../../test/invoice-recipient-labels.js";
import "./wt-invoice-recipient-fields.js";
import {
  invoiceRecipientFieldsStyles,
  type WtInvoiceRecipientFields,
} from "./wt-invoice-recipient-fields.js";

afterEach(cleanup);

async function mountWith(
  theme: "light" | "dark",
  props: Partial<WtInvoiceRecipientFields> = {},
): Promise<WtInvoiceRecipientFields> {
  await mountThemed("<div></div>", theme);
  const style = document.createElement("style");
  style.textContent = invoiceRecipientFieldsStyles.cssText;
  host.append(style);
  const el = document.createElement("wt-invoice-recipient-fields");
  Object.assign(el, {
    labels: { ...englishRecipientLabels, printerRequired: true },
    locale: "en",
    printers: [{ value: "bar", label: "Bar", trailing: "80 mm" }],
    startPrinter: "",
    send: { by: "print", printer: "" },
    emailOffered: true,
    offerSend: true,
    sendOnly: true,
    hideSendHeading: true,
    ...props,
  });
  host.append(el);
  await el.updateComplete;
  return el;
}

describe.each(["light", "dark"] as const)(
  "wt-invoice-recipient-fields, the send choice alone, a11y (%s theme)",
  (theme) => {
    test("printing, before and after an empty printer is marked", async () => {
      const el = await mountWith(theme);
      await expectNoA11yViolations(host);
      el.checkSend();
      await el.updateComplete;
      expect(el.querySelector("wt-combobox")!.error).toBe(EMPTY_REQUIRED);
      await expectNoA11yViolations(host);
    });

    test("the email address alone, marked", async () => {
      const el = await mountWith(theme, { printers: [], send: { by: "email", address: "" } });
      el.checkSend();
      await el.updateComplete;
      expect(el.querySelector("wt-segmented-control")).toBeNull();
      expect(
        el.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=email]")!.error,
      ).toBe(EMPTY_REQUIRED);
      await expectNoA11yViolations(host);
    });
  },
);
