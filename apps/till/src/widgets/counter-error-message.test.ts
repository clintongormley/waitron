import { afterEach, expect, it } from "vitest";
import { render } from "lit";
import { applyTokens } from "@waitron/ui";
import { errorText } from "./counter-error-message.js";
import { formatMoney } from "@waitron/shared";
import { setLocale, t } from "../i18n/t.js";
import type { CounterError } from "../state/counter-error.js";
import "@waitron/ui/src/components/wt-button.js";

let host: HTMLElement | undefined;
afterEach(() => host?.remove());

async function drawnButton(error: CounterError, selector: string): Promise<HTMLElement> {
  applyTokens(document.documentElement);
  host = document.createElement("p");
  document.body.append(host);
  render(errorText(error, [], []), host);
  const button = host.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(selector)!;
  await button.updateComplete;
  return button;
}

const tapMin = () =>
  Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--wt-tap-min"));

it.each([
  [
    "the over-limit refusal's Full invoice",
    { orderOverLimit: "20.00", fullInvoice: true },
    "[data-over-limit-full-invoice]",
  ],
  ["the excess refusal's Refund", { excess: "5.00" }, "[data-refund-excess]"],
] as const)("%s button is at least the till's tap size", async (_, error, selector) => {
  const button = await drawnButton(error as CounterError, selector);
  expect(tapMin()).toBeGreaterThan(0);
  expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(tapMin());
});

it("the over-limit refusal says what Full invoice does", () => {
  expect(errorText({ orderOverLimit: "20.00" }, [], [])).toBe(
    "This order is over €20.00, the limit for a simplified invoice. Choose Full invoice to add the customer's details, or remove items.",
  );
});

it("in Spanish, the over-limit refusal names the limit and the Spanish Full invoice", () => {
  setLocale("es-ES");
  try {
    const words = errorText({ orderOverLimit: "20.00" }, [], []) as string;
    expect(words).toContain(formatMoney("20.00", "es-ES"));
    expect(words).toContain(t("invoice.full"));
    expect(t("invoice.full")).not.toBe("Full invoice");
  } finally {
    setLocale("en");
  }
});
