import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LitElement } from "lit";
import type { WtButton, WtCombobox } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import {
  CustomItemRatesAsk,
  type CustomItemRates,
  type RateItem,
  type TillCustomItemRatesDialog,
} from "./custom-item-rates-dialog.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const RATES = ["0.00", "4.00", "10.00", "21.00"];
const ITEMS = [
  { key: "a", name: "Birthday cake" },
  { key: "b", name: "Bottle of Rioja" },
];

async function mountDialog(items: readonly RateItem[] = ITEMS) {
  const { el } = await mountWidget<TillCustomItemRatesDialog>("till-custom-item-rates-dialog", {
    items,
    rates: RATES,
  });
  await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  const chosen: CustomItemRates[] = [];
  let cancelled = 0;
  el.addEventListener("custom-item-rates", (event) =>
    chosen.push((event as CustomEvent<CustomItemRates>).detail),
  );
  el.addEventListener("custom-item-rates-cancel", () => cancelled++);
  return {
    el,
    chosen,
    get cancelled() {
      return cancelled;
    },
  };
}

const fields = (el: TillCustomItemRatesDialog) => [
  ...el.shadowRoot!.querySelectorAll<WtCombobox>('wt-combobox[name="takeawayRate"]'),
];
const chooseButton = (el: TillCustomItemRatesDialog) =>
  el.shadowRoot!.querySelector<WtButton>("[data-rates-choose]")!;

async function choose(el: TillCustomItemRatesDialog, index: number, value: string) {
  fields(el)[index]!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

describe("till-custom-item-rates-dialog", () => {
  it("says why it asks, and asks each item's rate by its name, as bare percentages, highest first, none chosen", async () => {
    const { el } = await mountDialog();
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    expect(dialog.heading).toBe(t("custom_item.rates_title"));
    expect(el.shadowRoot!.textContent).toContain(t("custom_item.rates_prompt"));
    expect(fields(el).map((field) => field.label)).toEqual(["Birthday cake", "Bottle of Rioja"]);
    for (const field of fields(el)) {
      expect(field.required).toBe(true);
      expect(field.value).toBe("");
      expect(field.options.map(({ label }) => label)).toEqual(["21%", "10%", "4%", "0%"]);
    }
  });

  it("tells two items of one name apart by their price, as each field's hint", async () => {
    const { el } = await mountDialog([
      { key: "a", name: "Cake", price: "5.00" },
      { key: "b", name: "Cake", price: "7.50" },
      { key: "c", name: "Custom item" },
    ]);
    expect(fields(el).map((field) => field.hint)).toEqual(["€5.00", "€7.50", ""]);
  });

  it("shows the price in the empty field, since a combobox's hint paragraph is drawn hidden", async () => {
    const { el } = await mountDialog([{ key: "a", name: "Cake", price: "5.00" }]);
    const [field] = fields(el);
    await field!.updateComplete;
    expect(field!.shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe("€5.00");
  });

  it("with no rates to choose from says so above the buttons, and Cancel still goes back", async () => {
    const { el } = await mountWidget<TillCustomItemRatesDialog>("till-custom-item-rates-dialog", {
      items: ITEMS,
      rates: [],
    });
    await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
    let cancelled = 0;
    el.addEventListener("custom-item-rates-cancel", () => cancelled++);
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      t("custom_item.rates_none"),
    );
    expect(chooseButton(el).disabled).toBe(true);
    el.shadowRoot!.querySelector<HTMLElement>("[data-rates-cancel]")!.click();
    await expect.poll(() => cancelled).toBe(1);
  });

  it("with rates to choose from shows no message above the buttons", async () => {
    const { el } = await mountDialog();
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  });

  it("marks missing rates on Choose, then sends all rates in basis points once", async () => {
    const { el, chosen } = await mountDialog();
    const triggers = fields(el).map((field) => field.shadowRoot!.querySelector("button")!);
    const invalid = () => triggers.map((button) => button.getAttribute("aria-invalid"));
    expect(invalid()).toEqual(["false", "false"]);
    expect(chooseButton(el).disabled).toBe(false);
    expect(chooseButton(el).variant).toBe("primary");
    chooseButton(el).focus();
    chooseButton(el).click();
    await el.updateComplete;
    expect(chosen).toEqual([]);
    expect(chooseButton(el).disabled).toBe(true);
    expect(chooseButton(el).variant).toBe("secondary");
    expect(invalid()).toEqual(["true", "true"]);
    await expect.poll(() => fields(el)[0]!.shadowRoot!.activeElement).toBe(triggers[0]);
    for (const field of fields(el)) {
      expect(field.shadowRoot!.querySelector("[data-error]")).toBeNull();
    }
    await choose(el, 0, "21.00");
    expect(invalid()).toEqual(["false", "true"]);
    expect(chooseButton(el).disabled).toBe(true);
    await choose(el, 1, "10.00");
    expect(chooseButton(el).disabled).toBe(false);
    expect(chooseButton(el).variant).toBe("primary");
    chooseButton(el).click();
    chooseButton(el).click();
    expect(chosen).toEqual([{ rates: { a: 2100, b: 1000 } }]);
  });

  it("a rate the area no longer offers counts as none chosen", async () => {
    const { el } = await mountDialog([{ key: "a", name: "Cake" }]);
    await choose(el, 0, "7.00");
    expect(fields(el)[0]!.value).toBe("");
    chooseButton(el).click();
    await el.updateComplete;
    expect(chooseButton(el).disabled).toBe(true);
  });

  it("Cancel sends no rate", async () => {
    const { el, chosen } = await mountDialog();
    await choose(el, 0, "21.00");
    el.shadowRoot!.querySelector<HTMLElement>("[data-rates-cancel]")!.click();
    await expect.poll(() => el.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
    expect(chosen).toEqual([]);
  });

  it("answers cancel once when its dialog closes", async () => {
    const mounted = await mountDialog();
    mounted.el.shadowRoot!.querySelector<HTMLElement>("[data-rates-cancel]")!.click();
    await expect.poll(() => mounted.cancelled).toBe(1);
    mounted.el.shadowRoot!.querySelector<HTMLElement>("[data-rates-cancel]")!.click();
    chooseButton(mounted.el).click();
    expect(mounted.cancelled).toBe(1);
    expect(mounted.chosen).toEqual([]);
  });

  it("writes the rates as Spanish does", async () => {
    setLocale("es");
    const { el } = await mountDialog();
    expect(fields(el)[0]!.options.map(({ label }) => label.replace(/\s/u, " "))).toEqual([
      "21 %",
      "10 %",
      "4 %",
      "0 %",
    ]);
  });
});

class RatesAskHost extends LitElement {
  session = 1;
  readonly asking = new CustomItemRatesAsk(
    this,
    () => RATES,
    () => this.session,
  );
  override render() {
    return this.asking.render();
  }
}
customElements.define("custom-item-rates-ask-test-host", RatesAskHost);

describe("CustomItemRatesAsk", () => {
  async function host() {
    const { el } = await mountWidget<RatesAskHost>("custom-item-rates-ask-test-host", {});
    return el;
  }
  const shown = async (el: RatesAskHost) => {
    await el.updateComplete;
    return el.shadowRoot!.querySelector("till-custom-item-rates-dialog");
  };

  it("answers the rates chosen, then closes", async () => {
    const el = await host();
    const answer = el.asking.ask([{ key: "a", name: "Cake" }]);
    const dialog = (await shown(el))!;
    await dialog.updateComplete;
    await choose(dialog, 0, "21.00");
    chooseButton(dialog).click();
    expect(await answer).toEqual({ a: 2100 });
    expect(await shown(el)).toBeNull();
  });

  it("answers an earlier question null when a second one opens", async () => {
    const el = await host();
    const first = el.asking.ask([{ key: "a", name: "Cake" }]);
    void el.asking.ask([{ key: "b", name: "Pie" }]);
    expect(await first).toBeNull();
    expect((await shown(el))!.items).toEqual([{ key: "b", name: "Pie" }]);
  });

  it("answers null once another person has signed in, or the page is left", async () => {
    const el = await host();
    const moved = el.asking.ask([{ key: "a", name: "Cake" }]);
    const dialog = (await shown(el))!;
    await dialog.updateComplete;
    await choose(dialog, 0, "21.00");
    el.session = 2;
    chooseButton(dialog).click();
    expect(await moved).toBeNull();

    const left = el.asking.ask([{ key: "a", name: "Cake" }]);
    el.remove();
    expect(await left).toBeNull();
  });
});
