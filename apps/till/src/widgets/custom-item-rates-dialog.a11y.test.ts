import { afterEach, describe, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./custom-item-rates-dialog.js";
import type { TillCustomItemRatesDialog } from "./custom-item-rates-dialog.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const ITEMS = [
  { key: "a", name: "Tarta de cumpleaños" },
  { key: "b", name: "Botella de Rioja" },
];
const RATES = ["0.00", "4.00", "10.00", "21.00"];

async function mount(theme: "light" | "dark") {
  setLocale("es-ES");
  const mounted = await mountWidget<TillCustomItemRatesDialog>(
    "till-custom-item-rates-dialog",
    { items: ITEMS, rates: RATES },
    theme,
  );
  await mounted.el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return mounted;
}

describe.each(["light", "dark"] as const)(
  "till-custom-item-rates-dialog a11y (%s theme)",
  (theme) => {
    it("has no violations when it opens with nothing chosen", async () => {
      const { host } = await mount(theme);
      await expectNoA11yViolations(host);
    });

    it("has no violations once every rate is chosen", async () => {
      const { el, host } = await mount(theme);
      for (const field of el.shadowRoot!.querySelectorAll('wt-combobox[name="takeawayRate"]'))
        field.dispatchEvent(
          new CustomEvent("wt-change", {
            detail: { value: "10.00" },
            bubbles: true,
            composed: true,
          }),
        );
      await el.updateComplete;
      await expectNoA11yViolations(host);
    });
  },
);
