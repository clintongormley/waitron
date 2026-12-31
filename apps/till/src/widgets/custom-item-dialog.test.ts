import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, type WtButton, type WtCombobox, type WtInput } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./custom-item-dialog.js";
import type { CustomItemDetail, TillCustomItemDialog } from "./custom-item-dialog.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const STATIONS = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Kitchen" },
  { id: "22222222-2222-4222-8222-222222222222", name: "Bar" },
];
const RATES = ["0.00", "4.00", "10.00", "21.00"];

async function mountDialog(props: Partial<TillCustomItemDialog> = {}) {
  const { el } = await mountWidget<TillCustomItemDialog>("till-custom-item-dialog", {
    stations: STATIONS,
    rates: RATES,
    ...props,
  });
  await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  const added: CustomItemDetail[] = [];
  let cancelled = 0;
  el.addEventListener("custom-item-add", (event) =>
    added.push((event as CustomEvent<CustomItemDetail>).detail),
  );
  el.addEventListener("custom-item-cancel", () => cancelled++);
  return {
    el,
    added,
    get cancelled() {
      return cancelled;
    },
  };
}

const nameField = (el: TillCustomItemDialog) =>
  el.shadowRoot!.querySelector<WtInput>('wt-input[name="name"]')!;
const nameInput = (el: TillCustomItemDialog) =>
  nameField(el).shadowRoot!.querySelector<HTMLInputElement>("input")!;
const priceField = (el: TillCustomItemDialog) =>
  el.shadowRoot!.querySelector<WtInput>('wt-price-input[name="price"]')!;
const sendTo = (el: TillCustomItemDialog) =>
  el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="makeAt"]')!;
const rateField = (el: TillCustomItemDialog) =>
  el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="takeawayRate"]');
const addButton = (el: TillCustomItemDialog) =>
  el.shadowRoot!.querySelector<WtButton>("[data-custom-add]")!;
const padKey = (el: TillCustomItemDialog, key: string) =>
  el
    .shadowRoot!.querySelector("till-numeric-pad")!
    .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!;
const bottom = (el: TillCustomItemDialog) => el.shadowRoot!.querySelector("wt-form-actions")!.error;

async function typeName(el: TillCustomItemDialog, value: string) {
  const input = nameInput(el);
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

async function pressPad(el: TillCustomItemDialog, keys: string) {
  for (const key of keys) {
    padKey(el, key).click();
    await el.updateComplete;
  }
}

async function choose(field: WtCombobox, value: string, el: TillCustomItemDialog) {
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

describe("till-custom-item-dialog fields", () => {
  it("asks for a required name in a field primitive, and a required price on the number pad", async () => {
    const { el } = await mountDialog();
    expect(nameField(el).label).toBe(t("custom_item.name"));
    expect(nameField(el).required).toBe(true);
    expect(priceField(el).label).toBe(t("custom_item.price"));
    expect(priceField(el).required).toBe(true);
    expect(priceField(el).shadowRoot!.querySelector("input")!.inputMode).toBe("none");
    expect(el.shadowRoot!.querySelector("till-numeric-pad")).not.toBeNull();
    const padGroup = el.shadowRoot!.querySelector(".pad-wrap")!;
    expect(padGroup.getAttribute("role")).toBe("group");
    expect(padGroup.getAttribute("aria-label")).toBe(t("custom_item.price"));
    await pressPad(el, "4.5");
    expect(priceField(el).value).toBe("4.5");
  });

  it("offers Nowhere first and selected, then each station", async () => {
    const { el } = await mountDialog();
    const field = sendTo(el);
    expect(field.label).toBe(t("custom_item.send_to"));
    expect(field.options.map(({ label }) => label)).toEqual([
      t("custom_item.nowhere"),
      "Kitchen",
      "Bar",
    ]);
    expect(field.value).toBe(field.options[0]!.value);
  });

  it("asks no rate on an order eaten here", async () => {
    const { el } = await mountDialog({ takeaway: false });
    expect(rateField(el)).toBeNull();
  });

  it("disables every field and the keypad while saving or waiting for a retry", async () => {
    const { el } = await mountDialog({ takeaway: true });
    const controls = [
      nameField(el),
      sendTo(el),
      rateField(el)!,
      priceField(el),
      el.shadowRoot!.querySelector("till-numeric-pad")!,
    ];
    for (const [busy, unanswered] of [
      [true, false],
      [false, true],
      [false, false],
    ] as const) {
      el.busy = busy;
      el.unanswered = unanswered;
      await el.updateComplete;
      for (const control of controls) expect(control.disabled).toBe(busy || unanswered);
    }
  });

  it("asks a takeaway order's rate as bare percentages, highest first, none chosen", async () => {
    const { el } = await mountDialog({ takeaway: true });
    const field = rateField(el)!;
    expect(field.required).toBe(true);
    expect(field.value).toBe("");
    expect(field.options.map(({ label }) => label)).toEqual(["21%", "10%", "4%", "0%"]);
  });

  it("writes the rates as Spanish does, with a space before the sign", async () => {
    setLocale("es");
    const { el } = await mountDialog({ takeaway: true });
    expect(rateField(el)!.options.map(({ label }) => label.replace(/\s/u, " "))).toEqual([
      "21 %",
      "10 %",
      "4 %",
      "0 %",
    ]);
  });
});

describe("till-custom-item-dialog Add", () => {
  it("is quiet until something is typed, then marks each field left empty when pressed", async () => {
    const { el, added } = await mountDialog({ takeaway: true });
    expect(addButton(el).disabled).toBe(true);
    expect(addButton(el).variant).toBe("secondary");
    await typeName(el, "Cake");
    expect(addButton(el).disabled).toBe(false);
    expect(addButton(el).variant).toBe("primary");
    addButton(el).click();
    await el.updateComplete;
    expect(added).toEqual([]);
    expect(nameField(el).error).toBe("");
    expect(priceField(el).error).toBe(EMPTY_REQUIRED);
    expect(rateField(el)!.error).toBe(EMPTY_REQUIRED);
    expect(bottom(el)).toBe("");
    expect(addButton(el).disabled).toBe(true);
    await pressPad(el, "0");
    expect(priceField(el).error).toBe(t("custom_item.price_invalid"));
    await pressPad(el, ".5");
    expect(priceField(el).error).toBe("");
    expect(addButton(el).disabled).toBe(true);
    await choose(rateField(el)!, "10.00", el);
    expect(rateField(el)!.error).toBe("");
    expect(bottom(el)).toBe("");
    expect(addButton(el).disabled).toBe(false);
    await typeName(el, "   ");
    expect(nameField(el).error).toBe(EMPTY_REQUIRED);
    expect(bottom(el)).toBe("");
    expect(addButton(el).disabled).toBe(true);
    expect(added).toEqual([]);
  });

  it("a press with no name marks the name and moves to it", async () => {
    const { el, added } = await mountDialog();
    await pressPad(el, "5");
    addButton(el).click();
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(nameField(el));
    expect(added).toEqual([]);
    expect(nameField(el).error).toBe(EMPTY_REQUIRED);
    expect(priceField(el).error).toBe("");
  });

  it("on a takeaway order sends the chosen rate", async () => {
    const { el, added } = await mountDialog({ takeaway: true });
    await typeName(el, "Cake");
    await pressPad(el, "12");
    await choose(rateField(el)!, rateField(el)!.options[1]!.value, el);
    expect(addButton(el).disabled).toBe(false);
    addButton(el).click();
    expect(added).toEqual([
      { name: "Cake", unitPriceGross: "12", takeawayRateBp: 1000, makeAt: null },
    ]);
  });

  it("emits the collapsed name, the price, no rate eaten here and the chosen station", async () => {
    const { el, added } = await mountDialog();
    await typeName(el, "  Bottle   of  Rioja ");
    await pressPad(el, "24.50");
    await choose(sendTo(el), STATIONS[1]!.id, el);
    addButton(el).click();
    expect(added).toEqual([
      {
        name: "Bottle of Rioja",
        unitPriceGross: "24.50",
        takeawayRateBp: null,
        makeAt: STATIONS[1]!.id,
      },
    ]);
  });

  it("sends nowhere when Nowhere stays chosen", async () => {
    const { el, added } = await mountDialog();
    await typeName(el, "Cake");
    await pressPad(el, "3.");
    addButton(el).click();
    expect(added).toEqual([
      { name: "Cake", unitPriceGross: "3", takeawayRateBp: null, makeAt: null },
    ]);
  });
});

describe("till-custom-item-dialog stations that go", () => {
  it("a chosen station the list no longer holds shows Nowhere, and Add sends nowhere", async () => {
    const { el, added } = await mountDialog();
    await typeName(el, "Cake");
    await pressPad(el, "5");
    await choose(sendTo(el), STATIONS[1]!.id, el);
    el.stations = [STATIONS[0]!];
    await el.updateComplete;
    expect(sendTo(el).value).toBe(sendTo(el).options[0]!.value);
    addButton(el).click();
    expect(added).toEqual([
      { name: "Cake", unitPriceGross: "5", takeawayRateBp: null, makeAt: null },
    ]);
  });
});

describe("till-custom-item-dialog with no takeaway rates", () => {
  const cancelButton = (el: TillCustomItemDialog) =>
    el.shadowRoot!.querySelector<WtButton>("[data-custom-cancel]")!;

  it("says at once that a takeaway order cannot take the item, and leaves only Cancel", async () => {
    const { el, added } = await mountDialog({ takeaway: true, rates: [] });
    expect(rateField(el)).toBeNull();
    expect(bottom(el)).toBe(
      "This venue's tax area has no takeaway VAT rate to choose, so this item can't go on a takeaway order.",
    );
    await typeName(el, "Cake");
    await pressPad(el, "5");
    expect(addButton(el).disabled).toBe(true);
    expect(addButton(el).variant).toBe("secondary");
    await userEvent.keyboard("{Enter}");
    expect(added).toEqual([]);
    expect(bottom(el)).toBe(t("custom_item.no_takeaway_rates"));
    expect(cancelButton(el).disabled).toBe(false);
  });

  it("says nothing of it on an order eaten here", async () => {
    const { el } = await mountDialog({ takeaway: false, rates: [] });
    expect(bottom(el)).toBe("");
  });
});

describe("till-custom-item-dialog a second tap", () => {
  it("sends one item when Add is tapped twice", async () => {
    const { el, added } = await mountDialog();
    await typeName(el, "Cake");
    await pressPad(el, "5");
    addButton(el).click();
    addButton(el).click();
    expect(added).toHaveLength(1);
  });

  it("after an Add left open, Add is quiet and disabled until the draft changes", async () => {
    const { el, added } = await mountDialog();
    await typeName(el, "Cake");
    await pressPad(el, "5");
    addButton(el).click();
    await el.updateComplete;
    expect(added).toHaveLength(1);
    expect(addButton(el).disabled).toBe(true);
    expect(addButton(el).variant).toBe("secondary");
    await pressPad(el, "0");
    expect(addButton(el).disabled).toBe(false);
    expect(addButton(el).variant).toBe("primary");
  });
});

describe("till-custom-item-dialog errors", () => {
  it("says nothing before Add is pressed", async () => {
    const { el } = await mountDialog();
    await typeName(el, "x".repeat(61));
    expect(nameField(el).error).toBe("");
    expect(bottom(el)).toBe("");
  });

  it("refuses a name over 60 characters under the field, with an empty footer", async () => {
    const { el, added } = await mountDialog();
    await typeName(el, "x".repeat(61));
    await pressPad(el, "5");
    addButton(el).click();
    await el.updateComplete;
    expect(added).toEqual([]);
    expect(nameField(el).error).toBe(t("custom_item.name_too_long"));
    expect(bottom(el)).toBe("");
    expect(addButton(el).disabled).toBe(true);
    expect(addButton(el).variant).toBe("primary");
    await typeName(el, "x".repeat(60));
    expect(nameField(el).error).toBe("");
    expect(bottom(el)).toBe("");
    expect(addButton(el).disabled).toBe(false);
    addButton(el).click();
    expect(added).toEqual([
      { name: "x".repeat(60), unitPriceGross: "5", takeawayRateBp: null, makeAt: null },
    ]);
  });

  it("counts characters, not code units, as the server does", async () => {
    const { el, added } = await mountDialog();
    await typeName(el, "🍰".repeat(60));
    await pressPad(el, "5");
    addButton(el).click();
    expect(added).toHaveLength(1);
  });

  it("refuses a control character in the name under the field", async () => {
    const { el, added } = await mountDialog();
    await typeName(el, "Cake\tfor two");
    await pressPad(el, "5");
    addButton(el).click();
    await el.updateComplete;
    expect(added).toEqual([]);
    expect(nameField(el).error).toBe(t("custom_item.name_invalid"));
    expect(bottom(el)).toBe("");
  });

  it("refuses a price with more than two decimals under the price", async () => {
    const { el, added } = await mountDialog();
    await typeName(el, "Cake");
    await pressPad(el, "1.234");
    expect(addButton(el).disabled).toBe(false);
    expect(priceField(el).error).toBe("");
    expect(priceField(el).getAttribute("data-reserve-error")).toBe(t("custom_item.price_invalid"));
    await userEvent.click(addButton(el));
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(priceField(el));
    expect(addButton(el).disabled).toBe(true);
    await el.updateComplete;
    expect(added).toEqual([]);
    expect(priceField(el).error).toBe(t("custom_item.price_invalid"));
    expect(bottom(el)).toBe("");
    padKey(el, "backspace").click();
    await el.updateComplete;
    expect(priceField(el).error).toBe("");
  });

  it("marks a name emptied after a refused Add", async () => {
    const { el } = await mountDialog();
    await typeName(el, "x".repeat(61));
    await pressPad(el, "5");
    addButton(el).click();
    await typeName(el, "");
    expect(nameField(el).error).toBe(EMPTY_REQUIRED);
    expect(addButton(el).disabled).toBe(true);
  });
});

describe("till-custom-item-dialog refusal", () => {
  it("shows the parent's refusal until a field changes, then tells the parent once", async () => {
    const { el } = await mountDialog({ refusal: "Too much" });
    const edits: Event[] = [];
    el.parentElement!.addEventListener("custom-item-edit", (event) => edits.push(event));
    expect(bottom(el)).toBe("Too much");
    await pressPad(el, "5");
    expect(bottom(el)).toBe("");
    await typeName(el, "Birthday cake");
    expect(edits).toHaveLength(1);
    expect([edits[0]!.bubbles, edits[0]!.composed]).toEqual([true, true]);
  });
});

describe("till-custom-item-dialog keyboard", () => {
  it("opens with the name focused, and digits typed there go into the name", async () => {
    const { el } = await mountDialog();
    await userEvent.keyboard("Table 12");
    await el.updateComplete;
    expect(nameInput(el).value).toBe("Table 12");
    expect(priceField(el).value).toBe("");
  });

  it("Enter in the name moves to the pad; then digits and Enter drive the pad and Add", async () => {
    const { el, added } = await mountDialog();
    await userEvent.keyboard("Cake{Enter}");
    await el.updateComplete;
    expect(added).toEqual([]);
    await userEvent.keyboard("4,5");
    await el.updateComplete;
    expect(nameInput(el).value).toBe("Cake");
    expect(priceField(el).value).toBe("4.5");
    await userEvent.keyboard("{Enter}");
    expect(added).toEqual([
      { name: "Cake", unitPriceGross: "4.5", takeawayRateBp: null, makeAt: null },
    ]);
  });

  it("a price typed into its own field, then Enter, adds", async () => {
    setLocale("es");
    const { el, added } = await mountDialog();
    await userEvent.keyboard("Cake{Enter}");
    priceField(el).focus();
    await userEvent.keyboard("7,25{Enter}");
    expect(added).toEqual([
      { name: "Cake", unitPriceGross: "7.25", takeawayRateBp: null, makeAt: null },
    ]);
  });

  it("a chosen rate the start read no longer lists counts as none", async () => {
    const { el, added } = await mountDialog({ takeaway: true });
    await typeName(el, "Cake");
    await pressPad(el, "5");
    await choose(rateField(el)!, "21.00", el);
    el.rates = ["0.00", "10.00"];
    await el.updateComplete;
    expect(rateField(el)!.value).toBe("");
    addButton(el).click();
    await el.updateComplete;
    expect(added).toEqual([]);
    expect(rateField(el)!.error).toBe(EMPTY_REQUIRED);
  });

  it("keeps a request refusal visible when a refreshed rate leaves the field invalid", async () => {
    const { el } = await mountDialog({ takeaway: true });
    const refusal = t("custom_item.order_sending");
    el.addEventListener("custom-item-add", (event) => {
      event.preventDefault();
      el.refusal = refusal;
    });
    await typeName(el, "Cake");
    await pressPad(el, "5");
    await choose(rateField(el)!, "21.00", el);
    addButton(el).click();
    await el.updateComplete;
    expect(bottom(el)).toBe(refusal);

    el.rates = ["0.00", "10.00"];
    await el.updateComplete;
    expect(rateField(el)!.error).toBe(EMPTY_REQUIRED);
    expect(bottom(el)).toBe(refusal);
  });

  it("Enter on the pad presses Add, which marks a missing rate and adds nothing", async () => {
    const { el, added } = await mountDialog({ takeaway: true });
    await userEvent.keyboard("Cake{Enter}12{Enter}");
    await el.updateComplete;
    expect(added).toEqual([]);
    expect(priceField(el).value).toBe("12");
    expect(rateField(el)!.error).toBe(EMPTY_REQUIRED);
  });

  it("Enter on the pad does nothing while Add is disabled", async () => {
    const { el, added } = await mountDialog({ takeaway: true });
    await userEvent.keyboard("Cake{Enter}12{Enter}");
    await el.updateComplete;
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(addButton(el).disabled).toBe(true);
    expect(added).toEqual([]);
  });
});

describe("till-custom-item-dialog cancel", () => {
  it("Cancel on an untouched window closes it without asking", async () => {
    const seen = await mountDialog();
    seen.el.shadowRoot!.querySelector<HTMLElement>("[data-custom-cancel]")!.click();
    await expect.poll(() => seen.cancelled).toBe(1);
    expect(seen.added).toEqual([]);
  });
});
