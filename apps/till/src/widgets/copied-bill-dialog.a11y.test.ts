import { afterEach, describe, it } from "vitest";
import { setLocale } from "../i18n/t.js";
import { askIfPaid, type TillCopiedBillDialog } from "./copied-bill-dialog.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

afterEach(cleanupWidgets);

const steps: [string, boolean, string | undefined][] = [
  ["the question", false, undefined],
  ["the number, filled", true, "T1-000415"],
  ["the number, empty", true, undefined],
];

describe.each(["light", "dark"] as const)("the Has this table paid? sheet a11y (%s)", (theme) => {
  it.each(steps)("%s", async (_step, numberStep, invoiceNumber) => {
    setLocale("en");
    const { el, host } = await mountWidget<HTMLDivElement>("div", {}, theme);
    void askIfPaid(el, { label: "Table 9", invoiceNumber });
    const sheet = el.querySelector<TillCopiedBillDialog>("till-copied-bill-dialog")!;
    await sheet.updateComplete;
    if (numberStep) {
      sheet.shadowRoot!.querySelector<HTMLElement>("[data-copied-paid]")!.click();
      await sheet.updateComplete;
    }
    await expectNoA11yViolations(host);
  });
});
