import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { paymentTaken } from "./payment-taken.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

const originalLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

it.each([
  ["en", "€20.80"],
  ["es", "20,80\u00a0€"],
])(
  "on a handheld in %s, keeps a reader name of several words whole in the line under the payment taken",
  async (locale, amount) => {
    setLocale(locale as "en" | "es");
    const { el } = await mountWidget<HTMLDivElement>("div", {});
    render(
      paymentTaken(
        { change: null, reader: "Garden Terrace Reader 2", charged: "20.80" },
        true,
        undefined,
        false,
      ),
      el,
    );
    expect(el.querySelector("[data-pay-taken-reader]")!.textContent!.trim()).toBe(
      t("bill_pay.taken_on_reader")
        .replace("{amount}", amount)
        .replace("{reader}", "Garden\u00a0Terrace\u00a0Reader\u00a02"),
    );
  },
);
