import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney, PORTIONS_AT_ONCE } from "@waitron/shared";
import type { WtInput, WtButton, WtStepper } from "@waitron/ui";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { sellingValuesOf, type TillProduct } from "../api/menu-api.js";
import { productUnit } from "./product-name.js";
import type {
  TillModifierPicker,
  ModifierChangeDetail,
  ModifierConfirmDetail,
} from "./modifier-picker.js";
import {
  cleanupWidgets,
  lineNoteBox,
  mountWidget,
  quantityButton,
  recordedGroups,
  stepPortionsTo,
} from "./test-helpers.js";
import "./modifier-picker.js";

const product: TillProduct = {
  id: "dish",
  name: "Staff soup",
  unitPrice: "5.00",
  pricingUnit: "each",
  category: null,
  allergens: null,
};
afterEach(cleanupWidgets);

it("A738 a retained Save cannot confirm after the picker becomes read-only", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    quantity: "2",
    lineDetails: true,
    initialSelections: {},
  });
  const sent: ModifierConfirmDetail[] = [];
  el.addEventListener("wt-modifier-confirm", (e) =>
    sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
  );
  await stepPortionsTo(el, 3);
  const save = el.shadowRoot!.querySelector<WtButton>(".confirm")!;
  expect(save.disabled).toBe(false);
  el.readOnly = true;
  await el.updateComplete;
  save.click();
  expect(sent).toEqual([]);
});

it.each([
  ["en-GB", "each", "2", "2"],
  ["es-ES", "each", "2", "2"],
  ["en-GB", "weight", "0.350", "350 g"],
  ["es-ES", "weight", "0.350", "350 g"],
  ["es-ES", "weight", "1.375", "1,375 kg"],
] as const)(
  "names a sent row's quantity in %s, sold by %s, with a weighed amount's unit",
  async (locale, pricingUnit, quantity, shown) => {
    const prior = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: { ...product, pricingUnit },
        quantity,
        lineDetails: true,
        readOnly: true,
        initialSelections: {},
      });
      expect(recordedGroups(el)[0]).toEqual([t("table.split_quantity"), shown]);
    } finally {
      setLocale(prior);
    }
  },
);

it("A738 reconnecting keeps a quantity draft and its unsaved baseline", async () => {
  const { el, host } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    quantity: "2",
    lineDetails: true,
    initialSelections: {},
  });
  await stepPortionsTo(el, 3);
  el.remove();
  host.appendChild(el);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector<WtStepper>(".dish-options-foot wt-stepper")!.value).toBe(3);
  expect(el.shadowRoot!.querySelector<WtButton>(".confirm")!.disabled).toBe(false);
  const sent: ModifierConfirmDetail[] = [];
  el.addEventListener("wt-modifier-confirm", (e) =>
    sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
  );
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
  expect(sent[0]?.quantity).toBe("3");
});

it.each(["0", "-1", "2.5", "abc", "1.2.3", ""])(
  "A738 invalid whole-unit quantity %s never confirms and explains the field",
  async (value) => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product,
      quantity: "1.5",
      lineDetails: true,
      initialSelections: {},
    });
    const field = el.shadowRoot!.querySelector<WtInput>('[name="quantity"]');
    expect(field).not.toBeNull();
    const sent: ModifierConfirmDetail[] = [];
    el.addEventListener("wt-modifier-confirm", (e) =>
      sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
    );
    field!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await el.updateComplete;
    el.shadowRoot!.querySelector<WtButton>(".confirm")!.click();
    await el.updateComplete;
    expect(sent).toEqual([]);
    expect(field!.error).not.toBe("");
    expect(el.shadowRoot!.querySelector<WtButton>(".confirm")!.disabled).toBe(true);
  },
);

it.each([
  ["a whole count of a unit dish", product, "2", "wt-count-row"],
  ["half a unit dish", product, "0.5", "wt-input"],
  [
    "a weighed dish",
    {
      ...product,
      unit: {
        id: "kg",
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { en: "Kilograms" },
        abbreviation: { en: "kg" },
        precision: 3,
        hardwareUnit: null,
      },
    },
    "0.350",
    "wt-price-input",
  ],
] as const)(
  "Change dish draws %s with the control for it",
  async (_case, dish, quantity, control) => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product: dish,
      quantity,
      inline: true,
      lineDetails: true,
      initialSelections: {},
    });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('[name="quantity"]')!.localName).toBe(control);
  },
);

it("A738 a decimal quantity changes Save and running price without rounding", async () => {
  const prior = currentLocale();
  setLocale("es-ES");
  try {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product: {
        ...product,
        unit: {
          id: "kg",
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { en: "Kilograms" },
          abbreviation: { en: "kg" },
          precision: 3,
          hardwareUnit: null,
        },
      },
      quantity: "1.250",
      lineDetails: true,
      initialSelections: {},
    });
    const field = el.shadowRoot!.querySelector<WtInput>('[name="quantity"]');
    expect(field).not.toBeNull();
    await userEvent.fill(field!.shadowRoot!.querySelector("input")!, "2,375");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<WtButton>(".confirm")!.disabled).toBe(false);
    const sent: ModifierConfirmDetail[] = [];
    el.addEventListener("wt-modifier-confirm", (e) =>
      sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
    );
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
    expect(sent[0]?.quantity).toBe("2.375");
    expect(el.shadowRoot!.querySelector(".confirm")!.textContent).toContain("11,88");
  } finally {
    setLocale(prior);
  }
});

it("starts a read-only row's first heading, its quantity's, one --wt-space-3 below the top bar", async () => {
  const size = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product,
      quantity: "1",
      lineDetails: true,
      readOnly: true,
      initialSelections: {},
      nutrition: { allergens: { milk: {} }, dietaryDeclarations: [] },
    });
    await el.updateComplete;
    const root = el.shadowRoot!;
    const bar = root.querySelector("wt-top-bar")!.getBoundingClientRect();
    const heading = root.querySelector(".choice-heading-name")!;
    expect(heading.textContent!.trim()).toBe(t("table.split_quantity"));
    const first = heading.getBoundingClientRect();
    const probe = document.createElement("div");
    probe.style.blockSize = "var(--wt-space-3)";
    root.append(probe);
    const gap = probe.getBoundingClientRect().height;
    probe.remove();
    expect(gap).toBeGreaterThan(0);
    expect(root.querySelector('[data-test="line-note"]')).toBeNull();
    expect(first.top - bar.bottom).toBeCloseTo(gap, 0);
  } finally {
    await page.viewport(size.width, size.height);
  }
});

it.each([
  ["an opened row", { quantity: "2", lineDetails: true, initialSelections: {} }, 3],
  ["a new dish", { quantity: "1" }, 2],
] as const)(
  "on %s, the portion stepper refuses steps while the picker is busy, so the count shown is the count saved",
  async (_, props, stepped) => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product,
      ...props,
    });
    const stepper = el.shadowRoot!.querySelector<WtStepper>(".dish-options-foot wt-stepper")!;
    await userEvent.click(quantityButton(stepper, 1));
    await el.updateComplete;
    expect(stepper.value).toBe(stepped);
    el.disabled = true;
    await el.updateComplete;
    await stepper.updateComplete;
    expect
      .soft([quantityButton(stepper, -1).disabled, quantityButton(stepper, 1).disabled])
      .toEqual([true, true]);
    // A disabled button would hold userEvent until it timed out, so only an enabled one is pressed.
    if (!quantityButton(stepper, 1).disabled) await userEvent.click(quantityButton(stepper, 1));
    el.disabled = false;
    await el.updateComplete;
    const sent: ModifierConfirmDetail[] = [];
    el.addEventListener("wt-modifier-confirm", (e) =>
      sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
    );
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
    expect({ shown: stepper.value, saved: sent[0]?.quantity }).toEqual({
      shown: stepped,
      saved: String(stepped),
    });
  },
);

describe("a weighed row's amount on the till keypad", () => {
  const weighed: TillProduct = {
    ...product,
    unit: {
      id: "kg",
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { en: "Kilograms" },
      abbreviation: { en: "kg" },
      precision: 3,
      hardwareUnit: null,
    },
  };
  async function open() {
    const prior = currentLocale();
    onTestFinished(() => setLocale(prior));
    setLocale("en-GB");
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product: weighed,
      quantity: "1.250",
      lineDetails: true,
      initialSelections: {},
    });
    const sent: ModifierConfirmDetail[] = [];
    el.addEventListener("wt-modifier-confirm", (e) =>
      sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
    );
    return { el, sent };
  }
  async function pressPad(el: TillModifierPicker, keys: string | string[]) {
    for (const key of keys) {
      el.shadowRoot!.querySelector("till-numeric-pad")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
        .click();
      await el.updateComplete;
    }
  }
  const field = (el: TillModifierPicker) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="quantity"]')!;
  const save = (el: TillModifierPicker) => el.shadowRoot!.querySelector<WtButton>(".confirm")!;

  it("at 1024 × 768 keeps the field and its error to the compact keypad's width, one centred column", async () => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(1024, 768);
    onTestFinished(() => page.viewport(size.width, size.height));
    const { el } = await open();
    await pressPad(el, "1.2345");
    await userEvent.click(save(el));
    await field(el).updateComplete;
    const shown = field(el).getBoundingClientRect();
    const pad = el.shadowRoot!.querySelector("till-numeric-pad")!.getBoundingClientRect();
    const error = field(el).shadowRoot!.querySelector(".error")!.getBoundingClientRect();
    expect(pad.width).toBeGreaterThan(0);
    expect(Math.abs(shown.left - pad.left)).toBeLessThan(1);
    expect(Math.abs(shown.width - pad.width)).toBeLessThan(1);
    expect(error.left).toBeGreaterThanOrEqual(pad.left - 0.5);
    expect(error.right).toBeLessThanOrEqual(pad.right + 0.5);
  });

  it("types the amount on the compact keypad under the field in the body, outside the foot, with the device keyboard shut", async () => {
    const { el, sent } = await open();
    await field(el).updateComplete;
    expect(field(el).shadowRoot!.querySelector("input")!.inputMode).toBe("none");
    const pad = el.shadowRoot!.querySelector<HTMLElement & { compact: boolean }>(
      "till-numeric-pad",
    )!;
    expect(pad.compact).toBe(true);
    expect(field(el).compareDocumentPosition(pad)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(pad.closest(".dish-options-body")).not.toBeNull();
    expect(pad.closest(".dish-options-foot")).toBeNull();
    await pressPad(el, "2.5");
    expect(field(el).value).toBe("2.5");
    expect(save(el).disabled).toBe(false);
    await userEvent.click(save(el));
    expect(sent[0]?.quantity).toBe("2.5");
  });

  it("marks an amount finer than the unit allows on Save, then allows a correction", async () => {
    const { el, sent } = await open();
    await pressPad(el, "1.2345");
    expect(save(el).disabled).toBe(false);
    expect(field(el).getAttribute("data-reserve-error")).toBe(t("line.quantity_invalid"));
    expect(field(el).error).toBe("");
    await userEvent.click(save(el));
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(field(el));
    expect(field(el).error).toBe(t("line.quantity_invalid"));
    expect(save(el).disabled).toBe(true);
    save(el).click();
    await el.updateComplete;
    expect(sent).toEqual([]);
    await pressPad(el, ["backspace"]);
    expect(save(el).disabled).toBe(false);
    expect(field(el).error).toBe("");
  });

  it("saves on the keypad's Enter", async () => {
    const { el, sent } = await open();
    await pressPad(el, "3");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(sent[0]?.quantity).toBe("3");
  });

  it("keeps a whole-unit amount on its own field with no keypad", async () => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product,
      quantity: "1.5",
      lineDetails: true,
      initialSelections: {},
    });
    expect(el.shadowRoot!.querySelector('wt-input[name="quantity"]')).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-numeric-pad")).toBeNull();
  });
});

describe("a dish priced per kilogram is typed in grams", () => {
  async function open(props: Partial<TillModifierPicker> = {}) {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product: { ...product, unitPrice: "10.00", pricingUnit: "weight" },
      quantity: "1.250",
      lineDetails: true,
      initialSelections: {},
      ...props,
    });
    const sent: ModifierConfirmDetail[] = [];
    el.addEventListener("wt-modifier-confirm", (e) =>
      sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
    );
    const field =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="quantity"]')!;
    const enter = async (value: string) => {
      field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
      await el.updateComplete;
    };
    return { el, sent, field, enter };
  }
  const save = (el: TillModifierPicker) => el.shadowRoot!.querySelector<WtButton>(".confirm")!;

  it("opens in grams, prices what is typed and saves kilograms", async () => {
    const { el, sent, field, enter } = await open();
    expect([field.value, field.getAttribute("unit")]).toEqual(["1250", "g"]);
    await enter("200");
    expect(field.value).toBe("200");
    expect(save(el).textContent).toContain(formatMoney("2.00", currentLocale()));
    save(el).click();
    expect(sent[0]?.quantity).toBe("0.2");
  });

  it("saves 0200 typed over 75 as 200 g, and refuses an amount too long to save", async () => {
    const { el, sent, field } = await open();
    const input = field.shadowRoot!.querySelector("input")!;
    await userEvent.fill(input, "75");
    await userEvent.fill(input, "9".repeat(20));
    save(el).click();
    await el.updateComplete;
    expect(sent).toEqual([]);
    expect(field.error).toBe(t("line.amount_whole"));
    await userEvent.fill(input, "0200");
    await el.updateComplete;
    save(el).click();
    expect(sent[0]?.quantity).toBe("0.2");
  });

  it.each([
    ["grams", { hardwareUnit: "g" as const, precision: 0 }, "2", "2"],
    ["a venue's own unit", { hardwareUnit: null, precision: 3 }, "2", "2"],
  ])("shows what Save will send once the unit changes to %s", async (_name, unit, shown, saved) => {
    const { el, sent, field, enter } = await open();
    await enter("2000");
    el.product = { ...el.product, unit: { ...productUnit(el.product), ...unit } };
    await el.updateComplete;
    expect(field.value).toBe(shown);
    save(el).click();
    expect(sent[0]?.quantity).toBe(saved);
  });

  it("empties a refused amount once the unit changes, and still refuses it", async () => {
    const { el, sent, field, enter } = await open();
    await enter("12.5");
    const unit = { ...productUnit(el.product), hardwareUnit: "g" as const, precision: 0 };
    el.product = { ...el.product, unit };
    await el.updateComplete;
    expect(field.value).toBe("");
    save(el).click();
    await el.updateComplete;
    expect(sent).toEqual([]);
    expect(field.error).toBe(t("line.amount_whole"));
  });

  it("has nothing to save once the opening amount is typed again", async () => {
    const { el, enter } = await open();
    await enter("200");
    expect(save(el).disabled).toBe(false);
    await enter("1250");
    expect(save(el).disabled).toBe(true);
  });

  it("refuses 12.5, keeps it in the field, and never sends it as kilograms", async () => {
    const { el, sent, field, enter } = await open({ inline: true });
    const reported: ModifierChangeDetail[] = [];
    el.addEventListener("wt-modifier-change", (e) =>
      reported.push((e as CustomEvent<ModifierChangeDetail>).detail),
    );
    await enter("12.5");
    expect(reported.at(-1)).toMatchObject({ changed: true, quantity: "" });
    el.confirm();
    await el.updateComplete;
    expect(sent).toEqual([]);
    expect(reported.at(-1)).toMatchObject({ savable: false, quantity: "" });
    expect([field.value, field.error]).toEqual(["12.5", t("line.amount_whole")]);
    await enter("12.55");
    expect(field.value).toBe("12.55");
    await enter("125");
    el.confirm();
    expect(sent[0]?.quantity).toBe("0.125");
  });
});

describe("a size sold in another unit than the dish the sheet opened with", () => {
  const kilo: TillProduct = { ...product, unitPrice: "10.00", pricingUnit: "weight" };
  const unit = { ...productUnit(kilo), hardwareUnit: "g" as const, precision: 0 };
  const gram: TillProduct = { ...kilo, unitPrice: "0.05", unit };
  const plate: TillProduct = {
    ...product,
    unitPrice: "7.00",
    unit: { ...productUnit(product), id: "plate" },
  };
  const size = (id: string, sold: TillProduct, sizeOffer?: TillProduct) => ({
    ...sellingValuesOf(sold),
    id,
    name: id,
    unitPrice: sold.unitPrice,
    available: true,
    ...(sizeOffer === undefined ? {} : { sizeOffer }),
  });
  const line = (own: TillProduct, ...others: ReturnType<typeof size>[]): TillProduct => ({
    ...own,
    variantId: "small",
    variantName: "small",
    variants: [size("small", own), ...others],
  });
  const money = (amount: string) => formatMoney(amount, currentLocale());

  async function open(shown: TillProduct, props: Partial<TillModifierPicker> = {}) {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product: shown,
      lineDetails: true,
      withNote: true,
      initialSelections: {},
      ...props,
    });
    const root = el.shadowRoot!;
    const sent: ModifierConfirmDetail[] = [];
    el.addEventListener("wt-modifier-confirm", (e) =>
      sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
    );
    const press = async (selector: string) => {
      root.querySelector<HTMLElement>(selector)!.click();
      await el.updateComplete;
    };
    return {
      el,
      root,
      sent,
      field: () => root.querySelector<HTMLElementTagNameMap["wt-price-input"]>('[name="quantity"]'),
      stepper: () => root.querySelector<WtStepper>(".dish-options-foot wt-stepper"),
      heading: () => root.querySelector("wt-top-bar")!.heading,
      save: () => root.querySelector<WtButton>(".confirm")!,
      pick: (id: string) => press(`#variant-${id}`),
      confirm: () => press(".confirm"),
      enter: async (value: string) => {
        root
          .querySelector('[name="quantity"]')!
          .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
        await el.updateComplete;
      },
    };
  }

  it.each([
    ["gram", "kilo", gram, "500", kilo, "0.2", "2.00"],
    ["kilo", "gram", kilo, "200.000", gram, "200", "10.00"],
    ["piece", "kilo", product, "2", kilo, "0.2", "2.00"],
  ] as const)(
    "asks a line sold by the %s for its amount once a size sold by the %s is chosen",
    async (_from, _to, own, quantity, other, saved, price) => {
      const sheet = await open(line(own, size("large", other, other)), { quantity });
      await sheet.pick("large");
      expect(sheet.stepper()).toBeNull();
      expect([sheet.field()?.value, sheet.field()?.getAttribute("unit")]).toEqual(["", "g"]);
      expect(sheet.heading()).toBe("Staff soup (large)");
      expect(sheet.save().textContent!.trim()).toBe(t("modifier.save"));
      await sheet.confirm();
      expect(sheet.sent).toEqual([]);
      expect(sheet.field()!.error).toBe(t("line.amount_whole"));
      expect(sheet.save().disabled).toBe(true);
      await expect.poll(() => sheet.root.activeElement).toBe(sheet.field());
      await sheet.enter("200");
      expect(sheet.save().textContent).toContain(money(price));
      await sheet.confirm();
      expect(sheet.sent).toMatchObject([{ quantity: saved, product: { variantId: "large" } }]);
    },
  );

  it.each([
    ["500 g", gram, "500"],
    ["half a kilo", kilo, "0.500"],
  ])("starts a size sold by the piece at one for a line of %s", async (_name, own, quantity) => {
    const sheet = await open(line(own, size("large", product, product)), { quantity });
    await sheet.pick("large");
    expect(sheet.field()).toBeNull();
    expect([sheet.stepper()?.value, sheet.stepper()?.max]).toEqual([1, PORTIONS_AT_ONCE]);
    expect(sheet.heading()).toBe("Staff soup (large)");
    await stepPortionsTo(sheet.el, 3);
    await sheet.confirm();
    expect(sheet.sent[0]?.quantity).toBe("3");
  });

  it("keeps the count for a size sold by another counted unit", async () => {
    const sheet = await open(line(product, size("large", plate, plate)), { quantity: "2" });
    await sheet.pick("large");
    expect(sheet.save().textContent).toContain(money("14.00"));
    await sheet.confirm();
    expect(sheet.sent).toMatchObject([{ quantity: "2", product: { variantId: "large" } }]);
  });

  it("shows the line's own amount again on the way back, and keeps it for a size in the same unit", async () => {
    const others = [size("large", kilo, kilo), size("medium", gram, gram)];
    const sheet = await open(line(gram, ...others), { quantity: "500" });
    await sheet.pick("medium");
    expect(sheet.field()!.value).toBe("500");
    await sheet.pick("large");
    await sheet.enter("200");
    await sheet.pick("small");
    expect(sheet.field()!.value).toBe("500");
    expect(sheet.save().disabled).toBe(true);
    await sheet.enter("300");
    await sheet.pick("large");
    await sheet.pick("small");
    expect(sheet.field()!.value).toBe("300");
    await sheet.confirm();
    expect(sheet.sent[0]?.quantity).toBe("300");
  });

  it("asks for each unit's own amount while adding, before the first Add", async () => {
    const variants = [size("small", kilo), size("large", gram), size("whole", product)];
    const sheet = await open(
      { ...product, variants },
      { lineDetails: false, withNote: false, initialSelections: undefined },
    );
    expect(sheet.field()?.value).toBe("");
    const unitShown = sheet.field()!.shadowRoot!.querySelector("span.unit")!;
    expect(getComputedStyle(unitShown).visibility).toBe("visible");
    expect(sheet.save().textContent!.trim()).toBe(t("action.add"));
    await sheet.confirm();
    expect(sheet.sent).toEqual([]);
    expect(sheet.field()!.error).toBe(t("line.amount_whole"));
    await sheet.enter("200");
    expect(sheet.save().textContent).toContain(money("2.00"));
    await sheet.pick("whole");
    expect([sheet.field(), sheet.stepper()?.value]).toEqual([null, 1]);
    await sheet.pick("large");
    expect(sheet.field()!.value).toBe("");
    await sheet.pick("small");
    await sheet.enter("200");
    await sheet.confirm();
    expect(sheet.sent).toMatchObject([{ quantity: "0.2", product: { variantId: "small" } }]);
  });

  it("heads the add sheet with the chosen size's own price", async () => {
    const adding = { lineDetails: false, withNote: false, initialSelections: undefined };
    const variants = [size("small", kilo), size("whole", product)];
    const sheet = await open({ ...kilo, variants }, adding);
    const priced = () => sheet.root.querySelector("wt-top-bar")!.subtitle;
    expect(priced()).toBe(`${money("10.00")}/kg`);
    await sheet.pick("whole");
    expect(priced()).toBe(money("5.00"));
    await sheet.pick("small");
    expect(priced()).toBe(`${money("10.00")}/kg`);
  });

  it("asks no amount for a set menu's dish, which is added one at a time", async () => {
    const shown = { ...product, variants: [size("small", kilo)] };
    const sheet = await open(shown, { setMenuDish: true, initialSelections: undefined });
    expect(sheet.field()).toBeNull();
    await sheet.confirm();
    expect(sheet.sent).toMatchObject([{ product: { variantId: "small" } }]);
  });

  const bacon = { productId: "bacon", name: "Bacon", price: "1.50" };
  const extras: NonNullable<TillProduct["offeredModifiers"]>[number] = {
    kind: "extras",
    id: "extras",
    name: "Extras",
    customerName: {},
    kitchenName: null,
    minPicks: 0,
    maxPicks: null,
    items: [
      {
        ...bacon,
        portion: "1",
        unit: productUnit(product),
        customerName: {},
        kitchenName: null,
        maxQuantity: 1,
        preselected: false,
        addAllergens: null,
        suitableFor: [],
        presentation: {
          name: "Bacon",
          customerName: null,
          kitchenName: null,
          variantName: null,
          variantCustomerName: null,
          variantKitchenName: null,
        },
      },
    ],
  };

  it("keeps the line's own size as the line has it when another menu now sells that size by the kilo", async () => {
    const own = { ...product, offeredModifiers: [extras] };
    const picked = [{ ...bacon, listId: "extras", quantity: 1 }];
    const sheet = await open(
      { ...line(own), variants: [size("small", kilo, kilo)] },
      { quantity: "2", initialSelections: { extras: picked } },
    );
    expect([sheet.field(), sheet.stepper()?.value]).toEqual([null, 2]);
    expect(sheet.root.querySelector("wt-top-bar")!.subtitle).toContain(money("5.00"));
    await stepPortionsTo(sheet.el, 3);
    expect(sheet.save().textContent).toContain(money("19.50"));
    await sheet.confirm();
    expect(sheet.sent).toMatchObject([
      { quantity: "3", extras: [{ productId: "bacon" }], product: { pricingUnit: "each" } },
    ]);
  });

  it("offers a group of the same dish only its own size and those its count still fits", async () => {
    const others = [
      size("large", kilo, kilo),
      size("medium", product, product),
      size("plate", plate, plate),
    ];
    const shown = { ...line(product, ...others), variants: [size("small", gram, gram), ...others] };
    const sheet = await open(shown, { quantity: "1", quantityReadOnly: true });
    const offered = [...sheet.root.querySelectorAll('[id^="variant-"]')].map(({ id }) => id);
    expect(offered).toEqual(["variant-small", "variant-medium", "variant-plate"]);
    lineNoteBox(sheet.el).value = "Hot";
    lineNoteBox(sheet.el).dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await sheet.el.updateComplete;
    await sheet.confirm();
    expect(sheet.sent).toMatchObject([{ note: "Hot", product: { variantId: "small" } }]);
    expect(sheet.sent[0]).not.toHaveProperty("quantity");
  });
});

it("starts the below-sent message at the same edge as the slotted action under it", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    quantity: "2",
    lineDetails: true,
    inline: true,
    initialSelections: {},
    minQuantity: "2",
    minQuantityMessage: "The quantity cannot go below what was sent.",
  });
  const action = document.createElement("button");
  action.slot = "min-quantity-action";
  action.textContent = "Cancel…";
  el.append(action);
  const row = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-count-row"]>(
    'wt-count-row[name="quantity"]',
  )!;
  await userEvent.click(quantityButton(row.shadowRoot!.querySelector("wt-stepper")!, -1));
  el.confirm();
  await el.updateComplete;
  await row.updateComplete;

  const message = row.shadowRoot!.querySelector("[data-error]")!;
  expect(message.textContent).toBe("The quantity cannot go below what was sent.");
  const text = document.createRange();
  text.selectNodeContents(message);
  expect(text.getBoundingClientRect().left).toBe(action.getBoundingClientRect().left);
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "Change dish marks its How many count required, and says so, in %s",
  async (locale) => {
    const prior = currentLocale();
    setLocale(locale);
    const label = t("adjust.quantity");
    try {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product,
        quantity: "2",
        inline: true,
        lineDetails: true,
        initialSelections: {},
      });
      const row = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-count-row"]>(
        'wt-count-row[name="quantity"]',
      )!;
      await row.updateComplete;
      expect(row.label).toBe(label);
      expect(row.shadowRoot!.querySelector("[data-required]")?.textContent).toBe("*");
      await expect
        .element(page.getByRole("group", { name: label }))
        .toHaveAttribute("aria-description", t("form.required"));
    } finally {
      setLocale(prior);
    }
  },
);
