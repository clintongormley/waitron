import { afterEach, describe, it } from "vitest";
import { setLocale } from "../i18n/t.js";
import { askIfPaid, type CopiedBill, type TillCopiedBillDialog } from "./copied-bill-dialog.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

afterEach(cleanupWidgets);

const refusal = "This bill has received payments.";
const steps: [string, CopiedBill][] = [
  ["the question", { label: "Table 9" }],
  ["the number, filled", { label: "Table 9", step: "number", number: "T1-000415" }],
  ["the number, empty", { label: "Table 9", step: "number" }],
  ["the question, refused", { label: "Table 9", refusal }],
  ["the number, refused", { label: "Table 9", step: "number", number: "T1-000415", refusal }],
  [
    "the number, its field refused",
    { label: "Table 9", step: "number", number: "T1-000415", numberError: "Use at most 60" },
  ],
];

describe.each(["light", "dark"] as const)("the Has this table paid? sheet a11y (%s)", (theme) => {
  it.each(steps)("%s", async (_step, bill) => {
    setLocale("en");
    const { el, host } = await mountWidget<HTMLDivElement>("div", {}, theme);
    void askIfPaid(el, bill);
    const sheet = el.querySelector<TillCopiedBillDialog>("till-copied-bill-dialog")!;
    await sheet.updateComplete;
    await expectNoA11yViolations(host);
  });
});
