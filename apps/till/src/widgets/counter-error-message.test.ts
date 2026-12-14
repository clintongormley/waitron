import { afterEach, expect, it } from "vitest";
import { render } from "lit";
import { applyTokens } from "@waitron/ui";
import { errorText } from "./counter-error-message.js";
import { formatMoney } from "@waitron/shared";
import { galicianKitchen } from "../i18n/strings/kitchen.js";
import { setLocale, t } from "../i18n/t.js";
import type { CounterError } from "../state/counter-error.js";
import "@waitron/ui/src/components/wt-button.js";

let host: HTMLElement | undefined;
afterEach(() => {
  host?.remove();
  setLocale("en");
});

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

it("the over-limit refusal names the limit for a simplified invoice", () => {
  expect(errorText({ orderOverLimit: "20.00" }, [], [])).toBe(
    "This order is over €20.00, the limit for a simplified invoice.",
  );
});

it.each([
  ["ca-ES", "Moure aquests plats deixaria el total del compte 5,00 € per sota", "Retorna 5,00 €"],
  [
    "ca-ES-valencia",
    "Moure estos plats deixaria el total del compte 5,00 € per davall",
    "Retorna 5,00 €",
  ],
  [
    "gl-ES",
    galicianKitchen["bill.received_exceeds_total_excess"].replace("{amount}", "5,00 €"),
    galicianKitchen["bill.refund_excess"].replace("{amount}", "5,00 €"),
  ],
] as const)(
  "shows the movement refusal and Refund amount in %s",
  async (locale, refusal, action) => {
    setLocale(locale);
    const refund = await drawnButton({ excess: "5.00" }, "[data-refund-excess]");
    expect(host!.querySelector(".error-part")!.textContent?.trim().replace(/\s/g, " ")).toContain(
      refusal,
    );
    expect(refund.textContent?.trim().replace(/\s/g, " ")).toBe(action);
  },
);

it.each(["ca-ES", "ca-ES-valencia"])(
  "shows the simplified invoice limit for a sent order in %s",
  (locale) => {
    setLocale(locale);
    const words = errorText({ orderOverLimit: "20.00" }, [], []);
    expect(String(words).replace(/\s/g, " ")).toMatch(/^La comanda supera els 20,00 €/);
  },
);

it("in Spanish, the over-limit refusal names the limit for a simplified invoice", () => {
  setLocale("es-ES");
  try {
    const words = errorText({ orderOverLimit: "20.00" }, [], []) as string;
    expect(words).toBe(
      t("sale.order_over_simplified_limit").replace("{amount}", formatMoney("20.00", "es-ES")),
    );
  } finally {
    setLocale("en");
  }
});
