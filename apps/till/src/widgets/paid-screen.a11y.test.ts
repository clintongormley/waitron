import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./paid-screen.js";
import type { TillPaidScreen } from "./paid-screen.js";
import type { PaymentSlipAction } from "./pay-equipment.js";

const originalLocale = currentLocale();

beforeEach(() => setLocale("en"));

afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const PAID: Partial<TillPaidScreen> = {
  backLabel: "Table 4",
  heading: "Paid",
  subtitle: "Bill 1 · €24.43 left",
  label: "Guest 2 paid",
  sentence: "€24.43 in cash",
  extraLine: "Give €5.57 in change",
  receiptLine: "On the bill's receipt at the end",
  next: "Next: Guest 3 · €24.43",
  backToTable: "Back to Table 4",
};

const slips: [string, PaymentSlipAction | null][] = [
  ["with no slip", null],
  ["before the slip prints", { print: () => {} }],
  ["while the slip is sending", { print: () => {}, state: "sending" }],
  ["once the slip is sent to the printer", { print: () => {}, state: "queued" }],
  ["when the slip could not print", { print: () => {}, state: "failed" }],
];

describe.each(["light", "dark"] as const)("till-paid-screen a11y (%s theme)", (theme) => {
  it.each(slips)("has no violations %s", async (_, slip) => {
    const { host } = await mountWidget<TillPaidScreen>(
      "till-paid-screen",
      { ...PAID, slip },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations while a card is at the reader", async () => {
    const { el, host } = await mountWidget<TillPaidScreen>(
      "till-paid-screen",
      { ...PAID, heading: "Split equally", label: "Guest 2: card at the reader", extraLine: null },
      theme,
    );
    el.innerHTML = `<div slot="result">
      <p>We don’t know yet whether it was charged</p>
      <p>The reader has not answered. €24.43 stays held on the bill.</p>
    </div>`;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
});

it("hides the tick from screen readers", async () => {
  const { el } = await mountWidget<TillPaidScreen>("till-paid-screen", PAID);
  const tick = el.shadowRoot!.querySelector(".large-success-mark")!;
  expect(tick.getAttribute("aria-hidden")).toBe("true");
});
