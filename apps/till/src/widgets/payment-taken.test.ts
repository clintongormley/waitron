import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "../i18n/t.js";
import { paymentTaken } from "./payment-taken.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

const originalLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

it.each([
  ["en", "Garden Terrace Reader 2", "€20.80 by card on Garden Terrace Reader 2"],
  ["es", "Lector de la terraza 2", "20,80 € con tarjeta en Lector de la terraza 2"],
  ["en", "Bar", "€20.80 by card on Bar"],
])(
  "on a handheld in %s, keeps the reader %s whole in the line under the payment taken",
  async (locale, reader, line) => {
    setLocale(locale as "en" | "es");
    const { el } = await mountWidget<HTMLDivElement>("div", {});
    render(paymentTaken({ change: null, reader, charged: "20.80" }, true, undefined, false), el);
    expect(el.querySelector("[data-pay-taken-reader]")!.textContent!.trim()).toBe(line);
  },
);
