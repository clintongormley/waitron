import { EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { englishRecipientLabels as labels } from "../../test/invoice-recipient-labels.js";
import "./wt-invoice-recipient-fields.js";
import {
  invoiceRecipientFieldsStyles,
  type WtInvoiceRecipientFields,
} from "./wt-invoice-recipient-fields.js";

afterEach(cleanup);

/** The fields draw in light DOM, so the host page carries their styles, as an opener does. */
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
    labels,
    locale: "en",
    printers: [
      { value: "office", label: "Office HP (A4)" },
      { value: "receipt", label: "Receipt printer" },
    ],
    emailOffered: true,
    offerSend: true,
    ...props,
  });
  host.append(el);
  await el.updateComplete;
  return el;
}

const errorsOf = (el: WtInvoiceRecipientFields) =>
  [...el.querySelectorAll<HTMLElement & { error: string }>("[name]")]
    .map((field) => field.error)
    .filter(Boolean);

describe.each(["light", "dark"] as const)(
  "wt-invoice-recipient-fields a11y (%s theme)",
  (theme) => {
    test("empty, printing", async () => {
      await mountWith(theme);
      await expectNoA11yViolations(host);
    });

    test("checked while empty, every required field marked", async () => {
      const el = await mountWith(theme);
      expect(el.check()).toBeUndefined();
      await el.updateComplete;
      expect(errorsOf(el)).toContain(EMPTY_REQUIRED);
      await expectNoA11yViolations(host);
    });

    test("a refusal beside the field it names", async () => {
      const el = await mountWith(theme, { refusal: "Refused", refusalField: "legalName" });
      expect(errorsOf(el)).toEqual(["Refused"]);
      await expectNoA11yViolations(host);
    });

    test("sending by email, with its note", async () => {
      const el = await mountWith(theme, {
        send: { by: "email", address: "ana@example.com" },
        emailNote: "Sent from the venue's own address.",
      });
      expect(el.querySelector("wt-input[name=email]")).not.toBeNull();
      expect(el.querySelector("[data-email-note]")?.textContent).toBe(
        "Sent from the venue's own address.",
      );
      await expectNoA11yViolations(host);
    });

    test("sending by email to an address that is not one", async () => {
      const el = await mountWith(theme, { send: { by: "email", address: "ana@" } });
      el.check();
      await el.updateComplete;
      expect(
        el.querySelector<HTMLElement & { error: string }>("wt-input[name=email]")!.error,
      ).not.toBe("");
      await expectNoA11yViolations(host);
    });

    test("paints its send heading and note from tokens", async () => {
      const el = await mountWith(theme, {
        send: { by: "email", address: "ana@example.com" },
        emailNote: "Sent from the venue's own address.",
      });
      const probe = document.createElement("span");
      host.append(probe);
      probe.style.color = "var(--wt-color-text-muted)";
      const muted = getComputedStyle(probe).color;
      host.style.setProperty("--wt-font-size-sm", "11px");
      host.style.setProperty("--wt-space-2", "7px");

      const heading = getComputedStyle(el.querySelector("[data-send-heading]")!);
      expect([heading.color, heading.fontSize, heading.textTransform]).toEqual([
        muted,
        "11px",
        "uppercase",
      ]);
      const note = getComputedStyle(el.querySelector("[data-email-note]")!);
      expect([note.color, note.fontSize]).toEqual([muted, "11px"]);
      expect(getComputedStyle(el).rowGap).toBe("7px");
    });
  },
);
