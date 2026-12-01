import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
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
      id: "each",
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
  it("draws a full-screen window with the dish's name, its tile price and a close at the start", async () => {
    const { picker, dialog } = await mount();
    const openWindows = [...picker.shadowRoot!.querySelectorAll("*")].filter(
      (node) => node instanceof WtDialog && node.open,
    );
    expect(openWindows).toEqual([dialog]);
    expect(dialog.fullScreen).toBe(true);
    const bar = dialog.querySelector("wt-top-bar")!;
    expect(bar.heading).toBe("Sirloin");
    expect(bar.subtitle).toBe(formatMoney("20.00", currentLocale()));
    expect(bar.closeLabel).toBe(t("table.submitted_close"));
    expect(picker.shadowRoot!.querySelector("wt-full-screen-panel wt-foot-button-bar")).not.toBe(
      null,
    );
  });

  it.each([
    ["en-GB", "0.350 kg · €16.50/kg"],
    ["es-ES", "0,350 kg · 16,50\u00a0€/kg"],
  ])(
    "subtitles a weighed dish in %s with its weight, then its price a kilo",
    async (locale, shown) => {
      setLocale(locale);
      const { el: picker } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: {
          ...sirloin,
          id: "hake",
          name: "Hake",
          pricingUnit: "weight",
          unitPrice: "16.50",
        },
        quantity: "0.350",
      });
      await picker.updateComplete;
      expect(picker.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe(shown);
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

  it("greys Add while a required list has no pick, with no line under the group", async () => {
    const { picker } = await mount({ ...sirloin, offeredModifiers: [bread(false)] });
    expect(add(picker).disabled).toBe(true);
    const group = picker.shadowRoot!.querySelector<HTMLElement>('[role="group"]')!;
    const before = group.textContent!.replace(/\s+/g, " ").trim();
    expect(picker.shadowRoot!.querySelector(".minimum-picks")).toBeNull();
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
    expect(picker.shadowRoot!.textContent).not.toContain("*");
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
    [390, 844],
    [1920, 1080],
  ])(
    "at %i × %i, lines the tiles, the note and the foot's buttons up in one column, centred and no wider than a form",
    async (width, height) => {
      await pageAt(width, height);
      const { picker } = await mount();
      const token = (name: string) => getComputedStyle(picker).getPropertyValue(name).trim();
      expect(token("--wt-form-max-width")).toMatch(/^\d+rem$/);
      expect(token("--wt-space-3")).toMatch(/^\d+px$/);
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const column =
        Math.min(width, parseFloat(token("--wt-form-max-width")) * rem) -
        2 * parseFloat(token("--wt-space-3"));

      const row = [...picker.shadowRoot!.querySelectorAll(".choice-tiles")[0]!.children].map(
        (child) => child.getBoundingClientRect(),
      );
      const tiles = {
        left: row[0]!.left,
        right: row[1]!.right,
        width: row[1]!.right - row[0]!.left,
      };
      const note = picker
        .shadowRoot!.querySelector('wt-input[data-test="line-note"]')!
        .getBoundingClientRect();
      const actions = picker
        .shadowRoot!.querySelector(".dish-options-foot")!
        .shadowRoot!.querySelector(".actions")!
        .getBoundingClientRect();

      expect(tiles.width).toBeCloseTo(column, 0);
      expect(tiles.left + tiles.width / 2).toBeCloseTo(width / 2, 0);
      for (const edges of [note, actions]) {
        expect(edges.left).toBeCloseTo(tiles.left, 0);
        expect(edges.right).toBeCloseTo(tiles.right, 0);
      }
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
