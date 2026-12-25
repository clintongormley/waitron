import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { LitElement, html } from "lit";
import { DEFAULT_HOME_ORDER, formatMoney, PORTIONS_AT_ONCE } from "@waitron/shared";
import { LeaveController, WtDialog, type WtChoiceTile, type WtStepper } from "@waitron/ui";
import type { OfferedModifier } from "../api/client.js";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import type { TillMenuBrowser } from "./menu-browser.js";
import type { ModifierConfirmDetail, TillModifierPicker } from "./modifier-picker.js";
import {
  choiceSelected,
  cleanupWidgets,
  mountWidget,
  pageAt,
  pickerCancel,
  quantityButton,
  resetPage,
} from "./test-helpers.js";
import "./menu-browser.js";
import "./modifier-picker.js";

function item(productId: string, name: string, price: string, maxQuantity: number | null = 1) {
  return {
    presentation: {
      name,
      customerName: { es: `${name} on the menu` },
      kitchenName: `${name} KDS`,
      variantName: null,
      variantCustomerName: null,
      variantKitchenName: null,
    },
    portion: "1",
    unit: {
      id: EACH_UNIT_ID,
      staffName: "Each",
      staffAbbreviation: "ea",
      name: { en: "Each" },
      abbreviation: { en: "ea" },
      precision: 0,
      hardwareUnit: null,
    },
    productId,
    name,
    customerName: { es: `${name} on the menu` },
    kitchenName: `${name} KDS`,
    price,
    maxQuantity,
    preselected: false,
    addAllergens: null,
    suitableFor: [],
  };
}

const doneness: OfferedModifier = {
  kind: "options",
  id: "doneness",
  name: "Doneness",
  customerName: { es: "Doneness on the menu" },
  kitchenName: "Doneness KDS",
  defaultLabelId: "medium",
  labels: [
    {
      id: "rare",
      name: "Rare",
      customerName: { es: "Rare on the menu" },
      kitchenName: "Rare KDS",
      available: true,
    },
    {
      id: "medium",
      name: "Medium",
      customerName: { es: "Medium on the menu" },
      kitchenName: "Medium KDS",
      available: true,
    },
  ],
};

const sauce: OfferedModifier = {
  kind: "extras",
  id: "sauce",
  name: "Sauce",
  customerName: { es: "Sauce on the menu" },
  kitchenName: "Sauce KDS",
  minPicks: 0,
  maxPicks: 1,
  items: [item("pepper", "Pepper", "1.50"), item("bearnaise", "Bearnaise", "1.50")],
};

const sides: OfferedModifier = {
  kind: "extras",
  id: "side",
  name: "Side",
  customerName: { es: "Side on the menu" },
  kitchenName: "Side KDS",
  minPicks: 0,
  maxPicks: 2,
  items: [
    item("chips", "Chips", "0.00"),
    item("salad", "Salad", "2.00"),
    item("rice", "Rice", "1.00"),
  ],
};

const sirloin: TillProduct = {
  id: "sirloin",
  menuItemId: "offer-sirloin",
  name: "Sirloin",
  customerName: { es: "Sirloin on the menu" },
  unitPrice: "20.00",
  pricingUnit: "each",
  category: null,
  allergens: null,
  offeredModifiers: [doneness, sauce, sides],
};

/** Enough choices to scroll the body on a 1080-high screen. */
const longList: TillProduct = {
  ...sirloin,
  offeredModifiers: [
    doneness,
    ...Array.from({ length: 8 }, (_, n): OfferedModifier => ({
      kind: "extras",
      id: `side-${n}`,
      name: `Side ${n}`,
      customerName: { es: `Side ${n} on the menu` },
      kitchenName: `Side ${n} KDS`,
      minPicks: 0,
      maxPicks: 2,
      items: [
        item(`chips-${n}`, "Chips", "0.00"),
        item(`salad-${n}`, "Salad", "2.00"),
        item(`rice-${n}`, "Rice", "1.00"),
      ],
    })),
  ],
};

/** A length as Chromium resolves it inside the picker. */
function px(picker: TillModifierPicker, length: string): number {
  const probe = document.createElement("div");
  probe.style.width = length;
  picker.shadowRoot!.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

/**
 * Gives the panel's scrolling body a classic scrollbar's 16 px and returns the room it takes. This
 * headless Chromium hides scrollbars: a `::-webkit-scrollbar` width takes room only where a gutter
 * is kept for it, so `scrollbar-gutter: stable` stands in for a list long enough to scroll; without
 * it, the width stands in for a classic scrollbar on a list that does not scroll.
 */
function classicScrollbar(picker: TillModifierPicker, scrolling = true): number {
  const panel = picker.shadowRoot!.querySelector("wt-full-screen-panel")!;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    `${scrolling ? ".body { scrollbar-gutter: stable; }" : ""} .body::-webkit-scrollbar { width: 16px; }`,
  );
  panel.shadowRoot!.adoptedStyleSheets = [...panel.shadowRoot!.adoptedStyleSheets, sheet];
  const body = panel.shadowRoot!.querySelector<HTMLElement>(".body")!;
  if (scrolling) expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  else expect(body.scrollHeight).toBe(body.clientHeight);
  return body.offsetWidth - body.clientWidth;
}

/** The first row of tiles, the note, and the foot's first and last controls. */
function columnEdges(picker: TillModifierPicker) {
  const root = picker.shadowRoot!;
  const row = [...root.querySelector(".choice-tiles")!.children].map((child) =>
    child.getBoundingClientRect(),
  );
  const controls = [...root.querySelector(".dish-options-foot")!.children]
    .map((child) => child.getBoundingClientRect())
    .filter((box) => box.width > 0);
  return {
    tiles: { left: row[0]!.left, right: row[1]!.right },
    note: root.querySelector('wt-input[data-test="line-note"]')!.getBoundingClientRect(),
    foot: { left: controls[0]!.left, right: controls.at(-1)!.right },
  };
}

class PanelHost extends LitElement {
  readonly leave = new LeaveController(this);
  product: TillProduct = sirloin;
  closes = 0;
  submitted: ModifierConfirmDetail[] = [];
  override render() {
    return html`<till-modifier-picker
        .product=${this.product}
        @wt-modifier-cancel=${() => this.closes++}
        @wt-modifier-confirm=${(event: CustomEvent<ModifierConfirmDetail>) =>
          this.submitted.push(event.detail)}
      ></till-modifier-picker
      >${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("modifier-panel-test-host", PanelHost);

beforeEach(async () => {
  setLocale("en");
  await pageAt(390, 844);
});
afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

async function mount(product: TillProduct = sirloin) {
  const { el: host } = await mountWidget<PanelHost>("modifier-panel-test-host", { product });
  const picker = host.shadowRoot!.querySelector("till-modifier-picker")!;
  await picker.updateComplete;
  const dialog = picker.shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  return { host, picker, dialog };
}

const tile = (picker: TillModifierPicker, id: string) =>
  picker.shadowRoot!.querySelector<WtChoiceTile>(`#${id}`)!;
const add = (picker: TillModifierPicker) =>
  picker.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(".confirm")!;

const portions = (picker: TillModifierPicker) =>
  picker.shadowRoot!.querySelector<WtStepper>(".dish-options-foot wt-stepper");

async function tap(picker: TillModifierPicker, id: string) {
  tile(picker, id).click();
  await picker.updateComplete;
}

async function question(host: PanelHost) {
  await host.updateComplete;
  const q = host.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  return q;
}

describe("the dish options panel while adding", () => {
  it("draws a full-screen window with the dish's name, its tile price and Back at the start", async () => {
    const { picker, dialog } = await mount();
    const openWindows = [...picker.shadowRoot!.querySelectorAll("*")].filter(
      (node) => node instanceof WtDialog && node.open,
    );
    expect(openWindows).toEqual([dialog]);
    expect(dialog.fullScreen).toBe(true);
    const bar = dialog.querySelector("wt-top-bar")!;
    expect(bar.heading).toBe("Sirloin");
    expect(bar.subtitle).toBe(formatMoney("20.00", currentLocale()));
    expect(pickerCancel(picker).getAttribute("aria-label")).toBe(t("action.back"));
    expect(picker.shadowRoot!.querySelector("wt-full-screen-panel wt-foot-button-bar")).not.toBe(
      null,
    );
  });

  it.each([
    ["en-GB", "0.350", "Hake\u00a0350\u00a0g", "€16.50/kg"],
    ["es-ES", "0.350", "Hake\u00a0350\u00a0g", "16,50\u00a0€/kg"],
    ["es-ES", "1.375", "Hake\u00a01,375\u00a0kg", "16,50\u00a0€/kg"],
  ])(
    "shows the weight beside the dish in %s, for %s kg, and the price per kilo underneath",
    async (locale, quantity, heading, price) => {
      setLocale(locale);
      const { el: picker } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: {
          ...sirloin,
          id: "hake",
          name: "Hake",
          pricingUnit: "weight",
          unitPrice: "16.50",
        },
        quantity,
      });
      await picker.updateComplete;
      const bar = picker.shadowRoot!.querySelector("wt-top-bar")!;
      expect([bar.heading, bar.subtitle]).toEqual([heading, price]);
    },
  );

  it("opens Sirloin with Medium chosen and Add usable, so one tap adds one Medium Sirloin", async () => {
    const store = new WorkingOrderStore();
    const menu: TillZoneMenu = {
      id: "menu",
      name: "Menu",
      isDefault: true,
      orderable: true,
      endedPeriodName: null,
      audience: "customer",
      versionId: "v1",
      structure: {
        members: [{ kind: "product", menuItemId: "offer-sirloin", productId: "sirloin" }],
      },
      home: { shortcuts: [], order: DEFAULT_HOME_ORDER },
    };
    const { el } = await mountWidget<TillMenuBrowser>("till-menu-browser", {
      menu,
      products: [sirloin],
      store,
    });
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")]
      .find((b) => b.textContent?.includes("Sirloin"))!
      .click();
    await el.updateComplete;
    const picker = el.shadowRoot!.querySelector("till-modifier-picker")!;
    await picker.updateComplete;
    expect(choiceSelected(tile(picker, "label-doneness-medium"))).toBe(true);
    expect(choiceSelected(tile(picker, "label-doneness-rare"))).toBe(false);
    expect(add(picker).disabled).toBe(false);
    expect(add(picker).textContent!.trim()).toBe(
      fill(t("modifier.add_amount"), { amount: formatMoney("20.00", currentLocale()) }),
    );
    add(picker).click();
    await el.updateComplete;
    expect(store.lines).toHaveLength(1);
    expect(store.lines[0]!.quantity).toBe("1");
    expect(store.lines[0]!.options).toEqual([{ listId: "doneness", labelId: "medium" }]);
  });

  it("sends one portion when Add is tapped at once", async () => {
    const { host, picker } = await mount();
    expect(portions(picker)!.value).toBe(1);
    add(picker).click();
    expect(host.submitted.map((detail) => detail.quantity)).toEqual(["1"]);
  });

  it("sends 3 from the stepper, and Add shows three dishes with their extras", async () => {
    const { host, picker } = await mount();
    await tap(picker, "pick-sauce-pepper");
    await tap(picker, "pick-side-salad");
    const stepper = portions(picker)!;
    for (let i = 0; i < 2; i++) {
      quantityButton(stepper, 1).click();
      await picker.updateComplete;
      await stepper.updateComplete;
    }
    expect(stepper.value).toBe(3);
    // (20.00 + 1.50 + 2.00) × 3
    expect(add(picker).textContent!.trim()).toBe(
      fill(t("modifier.add_amount"), { amount: formatMoney("70.50", currentLocale()) }),
    );
    add(picker).click();
    expect(host.submitted.map((detail) => detail.quantity)).toEqual(["3"]);
  });

  it("counts portions from 1 to the most one send adds", async () => {
    const { picker } = await mount();
    const stepper = portions(picker)!;
    expect(stepper.min).toBe(1);
    expect(stepper.max).toBe(PORTIONS_AT_ONCE);
    expect(PORTIONS_AT_ONCE).toBe(99);
    quantityButton(stepper, -1).click();
    await picker.updateComplete;
    expect(stepper.value).toBe(1);
  });

  it("asks before dropping a changed portion count", async () => {
    const { host, picker } = await mount();
    quantityButton(portions(picker)!, 1).click();
    await picker.updateComplete;
    pickerCancel(picker).click();
    const q = await question(host);
    await expect.poll(() => q.open).toBe(true);
    expect(host.closes).toBe(0);
  });

  it("reads Add alone when the amount is zero", async () => {
    const { picker } = await mount({
      ...sirloin,
      unitPrice: "0.00",
      offeredModifiers: [doneness],
    });
    expect(add(picker).textContent!.trim()).toBe(t("action.add"));
  });

  it("keeps a chosen answer when it is tapped again, and moves it when another is tapped", async () => {
    const { picker } = await mount();
    await tap(picker, "label-doneness-medium");
    expect(choiceSelected(tile(picker, "label-doneness-medium"))).toBe(true);
    await tap(picker, "label-doneness-rare");
    expect(choiceSelected(tile(picker, "label-doneness-rare"))).toBe(true);
    expect(choiceSelected(tile(picker, "label-doneness-medium"))).toBe(false);
  });

  it("moves the pick in a list allowing one extra", async () => {
    const { picker } = await mount();
    await tap(picker, "pick-sauce-pepper");
    expect(choiceSelected(tile(picker, "pick-sauce-pepper"))).toBe(true);
    await tap(picker, "pick-sauce-bearnaise");
    expect(choiceSelected(tile(picker, "pick-sauce-bearnaise"))).toBe(true);
    expect(choiceSelected(tile(picker, "pick-sauce-pepper"))).toBe(false);
    expect(tile(picker, "pick-sauce-pepper").disabled).toBe(false);
    await tap(picker, "pick-sauce-bearnaise");
    expect(choiceSelected(tile(picker, "pick-sauce-bearnaise"))).toBe(false);
  });

  it("disables the unpicked tiles at the maximum, and a forced click changes nothing", async () => {
    const { picker } = await mount();
    await tap(picker, "pick-side-chips");
    await tap(picker, "pick-side-salad");
    expect(tile(picker, "pick-side-rice").disabled).toBe(true);
    expect(tile(picker, "pick-side-chips").disabled).toBe(false);
    await tap(picker, "pick-side-rice");
    expect(choiceSelected(tile(picker, "pick-side-rice"))).toBe(false);
    expect(choiceSelected(tile(picker, "pick-side-chips"))).toBe(true);
    expect(choiceSelected(tile(picker, "pick-side-salad"))).toBe(true);
  });

  const bread = (preselected: boolean): OfferedModifier => ({
    ...sides,
    id: "bread",
    name: "Bread",
    minPicks: 1,
    maxPicks: 1,
    items: [{ ...item("white", "White", "0.00"), preselected }, item("rye", "Rye", "0.50")],
  });

  it("keeps the group quiet when picked before pressing Add", async () => {
    const { picker } = await mount({ ...sirloin, offeredModifiers: [bread(false)] });
    expect(add(picker).disabled).toBe(false);
    const group = picker.shadowRoot!.querySelector<HTMLElement>('[role="group"]')!;
    const before = group.textContent!.replace(/\s+/g, " ").trim();
    expect(picker.shadowRoot!.querySelector(".choice-group .error")).toBeNull();
    await tap(picker, "pick-bread-rye");
    expect(add(picker).disabled).toBe(false);
    expect(group.textContent!.replace(/\s+/g, " ").trim()).toBe(before);
  });

  it("keeps the pick when the picked tile of a Choose one extras list is tapped again", async () => {
    const { picker } = await mount({ ...sirloin, offeredModifiers: [bread(true)] });
    await tap(picker, "pick-bread-white");
    expect(choiceSelected(tile(picker, "pick-bread-white"))).toBe(true);
    expect(add(picker).disabled).toBe(false);
    await tap(picker, "pick-bread-rye");
    expect(choiceSelected(tile(picker, "pick-bread-rye"))).toBe(true);
    expect(choiceSelected(tile(picker, "pick-bread-white"))).toBe(false);
    await tap(picker, "pick-bread-rye");
    expect(choiceSelected(tile(picker, "pick-bread-rye"))).toBe(true);
  });

  it("names each group by its heading and its rule", async () => {
    const { picker } = await mount({
      ...sirloin,
      variants: [
        {
          id: "250",
          name: "250 g",
          customerName: { es: "250 g on the menu" },
          kitchenName: "250 KDS",
          unitPrice: "20.00",
          available: true,
          category: null,
          allergens: null,
        },
      ],
    });
    const names = [...picker.shadowRoot!.querySelectorAll('[role="group"]')].map((group) =>
      group.getAttribute("aria-label"),
    );
    expect(names).toEqual([
      `${t("modifier.variant")}, ${t("modifier.rule_one")}`,
      `Doneness, ${t("modifier.rule_one")}`,
      `Sauce, ${t("modifier.rule_up_to_one")}`,
      `Side, ${fill(t("modifier.rule_up_to"), { n: "2" })}`,
    ]);
    expect(picker.shadowRoot!.querySelector("fieldset")).toBeNull();
    expect(picker.shadowRoot!.querySelector('input[type="radio"], input[type="checkbox"]')).toBe(
      null,
    );
    expect(picker.shadowRoot!.querySelector(".selected-total")).toBeNull();
    expect(picker.shadowRoot!.querySelector(".running")).toBeNull();
    expect(
      [...picker.shadowRoot!.querySelectorAll('[role="group"]')].map(
        (group) => group.querySelector(".required")?.textContent,
      ),
    ).toEqual(["*", "*", undefined, undefined]);
  });

  it.each([
    ["alone when its dish is counted", "each", "Sirloin"],
    ["with the weight when its dish is weighed too", "weight", "Sirloin\u00a0350\u00a0g"],
  ] as const)("names a dish with a weighed size %s", async (_name, pricingUnit, heading) => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product: {
        ...sirloin,
        pricingUnit,
        variants: [
          {
            id: "weighed",
            name: "By weight",
            customerName: null,
            kitchenName: null,
            unitPrice: "20.00",
            pricingUnit: "weight",
            available: true,
            category: null,
            allergens: null,
          },
        ],
      },
      quantity: "0.350",
    });
    expect(el.shadowRoot!.querySelector("wt-top-bar")!.heading).toBe(heading);
  });

  it("heads a sized dish being added with its own name and its sizes' price range", async () => {
    const { dialog } = await mount({
      ...sirloin,
      variants: [
        {
          id: "250",
          name: "250 g",
          customerName: null,
          kitchenName: null,
          unitPrice: "20.00",
          available: true,
          category: null,
          allergens: null,
        },
        {
          id: "400",
          name: "400 g",
          customerName: null,
          kitchenName: null,
          unitPrice: "28.00",
          available: true,
          category: null,
          allergens: null,
        },
      ],
    });
    const bar = dialog.querySelector("wt-top-bar")!;
    const locale = currentLocale();
    expect([bar.heading, bar.subtitle]).toEqual([
      "Sirloin",
      `${formatMoney("20.00", locale)}–${formatMoney("28.00", locale)}`,
    ]);
  });

  it("shows a size's full price as its hint, a paid extra as +price, and a free extra with none", async () => {
    const { picker } = await mount({
      ...sirloin,
      variants: [
        {
          id: "400",
          name: "400 g",
          customerName: { es: "400 g on the menu" },
          kitchenName: "400 KDS",
          unitPrice: "28.00",
          available: true,
          category: null,
          allergens: null,
        },
      ],
    });
    const locale = currentLocale();
    expect(tile(picker, "variant-400").hint).toBe(formatMoney("28.00", locale));
    expect(tile(picker, "pick-side-salad").hint).toBe(`+${formatMoney("2.00", locale)}`);
    expect(tile(picker, "pick-side-chips").hint).toBe("");
  });

  it("stops a counted row at its own maximum", async () => {
    const counted: OfferedModifier = {
      ...sides,
      id: "cheese",
      name: "Cheese",
      maxPicks: null,
      items: [item("cheddar", "Cheddar", "1.00", 2)],
    };
    const { picker } = await mount({ ...sirloin, offeredModifiers: [counted] });
    const stepper = picker.shadowRoot!.querySelector<WtStepper>("#pick-cheese-cheddar wt-stepper")!;
    for (let i = 0; i < 3; i++) {
      quantityButton(stepper, 1).click();
      await picker.updateComplete;
      await stepper.updateComplete;
    }
    expect(stepper.value).toBe(2);
    expect(stepper.max).toBe(2);
  });

  it("sends the trimmed note from a dashed kitchen-note field", async () => {
    const { host, picker } = await mount();
    const field = picker.shadowRoot!.querySelector<
      HTMLElement & {
        value: string;
        placeholder: string;
        maxlength: number;
        dashed: boolean;
        variant: string;
      }
    >('wt-input[data-test="line-note"]')!;
    expect(field.placeholder).toBe(t("line.note.kitchen"));
    await expect
      .element(page.elementLocator(picker).getByRole("textbox", { name: t("line.note.kitchen") }))
      .toBeVisible();
    expect(field.dashed).toBe(true);
    expect(field.variant).toBe("outlined");
    expect(field.maxlength).toBe(200);
    expect(field.querySelector('wt-icon[slot="start"][name="pencil"]')).not.toBeNull();
    await userEvent.fill(field.shadowRoot!.querySelector("input")!, "  No salt  ");
    await picker.updateComplete;
    add(picker).click();
    expect(host.submitted.map((detail) => detail.note)).toEqual(["No salt"]);
  });

  it.each([
    [390, 844, false],
    [1920, 1080, false],
    [1920, 1080, true],
  ])(
    "at %i × %i (a scrollbar taking room: %s), lines the tiles, the note and the foot's controls up in one column, centred and no wider than a form",
    async (width, height, scrollbar) => {
      await pageAt(width, height);
      const { picker } = await mount(longList);
      if (scrollbar) expect(classicScrollbar(picker)).toBeGreaterThan(0);
      const column =
        Math.min(width, px(picker, "var(--wt-form-max-width)")) -
        2 * px(picker, "var(--wt-space-3)");

      const { tiles, note, foot } = columnEdges(picker);
      const panel = picker.shadowRoot!.querySelector("wt-full-screen-panel")!;

      expect(panel.getBoundingClientRect().width).toBe(width);
      expect(tiles.right - tiles.left).toBeCloseTo(column, 0);
      expect((tiles.left + tiles.right) / 2).toBeCloseTo(width / 2, 0);
      for (const edges of [note, foot]) {
        expect(edges.left).toBeCloseTo(tiles.left, 0);
        expect(edges.right).toBeCloseTo(tiles.right, 0);
      }
    },
  );

  it("on a phone beside a scrollbar taking room, starts the tiles, the note and the foot's controls at one edge, and the scrollbar shortens only the body's end", async () => {
    await pageAt(390, 844);
    const { picker } = await mount(longList);
    const room = classicScrollbar(picker);
    expect(room).toBeGreaterThan(0);
    const side = px(picker, "var(--wt-space-3)");

    const { tiles, note, foot } = columnEdges(picker);

    for (const edges of [tiles, note, foot]) expect(edges.left).toBeCloseTo(side, 0);
    for (const edges of [tiles, note]) expect(edges.right).toBeCloseTo(390 - room - side, 0);
    expect(foot.right).toBeCloseTo(390 - side, 0);
  });

  it.each([
    [390, 844],
    [1920, 1080],
  ])(
    "at %i × %i, a list too short to scroll keeps its whole column beside a classic scrollbar",
    async (width, height) => {
      await pageAt(width, height);
      const { picker } = await mount();
      expect(classicScrollbar(picker, false)).toBe(0);
      const column =
        Math.min(width, px(picker, "var(--wt-form-max-width)")) -
        2 * px(picker, "var(--wt-space-3)");

      const { tiles, note, foot } = columnEdges(picker);

      expect(tiles.right - tiles.left).toBeCloseTo(column, 0);
      expect((tiles.left + tiles.right) / 2).toBeCloseTo(width / 2, 0);
      for (const edges of [note, foot]) {
        expect(edges.left).toBeCloseTo(tiles.left, 0);
        expect(edges.right).toBeCloseTo(tiles.right, 0);
      }
    },
  );

  it.each([false, true])(
    "docked in a 420 px column beside the menu (a scrollbar taking room: %s), keeps the panel the column's width and its 12 px sides",
    async (scrollbar) => {
      await pageAt(1280, 800);
      const { picker, dialog } = await mount(longList);
      dialog.panelInset = 1280 - 420;
      await dialog.updateComplete;
      const room = scrollbar ? classicScrollbar(picker) : 0;
      const panel = picker
        .shadowRoot!.querySelector("wt-full-screen-panel")!
        .getBoundingClientRect();
      const side = px(picker, "var(--wt-space-3)");

      const { tiles, note, foot } = columnEdges(picker);

      expect(panel.left).toBeCloseTo(1280 - 420, 0);
      expect(panel.width).toBeCloseTo(420, 0);
      for (const edges of [tiles, note, foot]) expect(edges.left).toBeCloseTo(panel.left + side, 0);
      for (const edges of [tiles, note]) expect(edges.right).toBeCloseTo(1280 - room - side, 0);
      expect(foot.right).toBeCloseTo(1280 - side, 0);
    },
  );

  describe.each([
    ["×", (picker: TillModifierPicker) => pickerCancel(picker).click()],
    ["Escape", () => userEvent.keyboard("{Escape}")],
  ] as const)("%s", (_name, leave) => {
    it("closes without asking when nothing changed", async () => {
      const { host, picker } = await mount();
      await leave(picker);
      await expect.poll(() => host.closes).toBe(1);
      const q = host.shadowRoot!.querySelector("wt-unsaved-changes");
      expect(q?.open ?? false).toBe(false);
    });

    it("asks before dropping a change", async () => {
      const { host, picker } = await mount();
      await tap(picker, "pick-sauce-pepper");
      await leave(picker);
      const q = await question(host);
      await expect.poll(() => q.open).toBe(true);
      expect(host.closes).toBe(0);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await expect.poll(() => q.open).toBe(false);
      expect(choiceSelected(tile(picker, "pick-sauce-pepper"))).toBe(true);
      await leave(picker);
      await expect.poll(() => q.open).toBe(true);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await expect.poll(() => host.closes).toBe(1);
      expect(host.submitted).toEqual([]);
    });
  });
});

it("on an opened row with a refused quantity, keeps the note and the foot's controls in one column, beside a scrollbar taking room", async () => {
  await pageAt(1920, 1080);
  const { el: picker } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: longList,
    quantity: "1.5",
    lineDetails: true,
    withNote: true,
    initialSelections: {},
  });
  expect(classicScrollbar(picker)).toBeGreaterThan(0);
  picker
    .shadowRoot!.querySelector('[name="quantity"]')!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "0" } }));
  await picker.updateComplete;
  add(picker).click();
  await picker.updateComplete;
  const { tiles, note, foot } = columnEdges(picker);

  expect((tiles.left + tiles.right) / 2).toBeCloseTo(1920 / 2, 0);
  for (const edges of [note, foot]) {
    expect(edges.left).toBeCloseTo(tiles.left, 0);
    expect(edges.right).toBeCloseTo(tiles.right, 0);
  }
});
