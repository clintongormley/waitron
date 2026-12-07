import { afterEach, describe, expect, it } from "vitest";
import { decimal, formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import { draftLinePrice } from "../state/draft-layout.js";
import { WorkingOrderStore, type OrderLine } from "../state/working-order.js";
import type { TillProduct } from "../api/menu-api.js";
import "./basket.js";
import type { TillBasket } from "./basket.js";
import {
  draftRowSlotStyles,
  draftSelectBox,
  draftSelectLabel,
  draftSplitChevron,
} from "./draft-row.js";
import { cleanupWidgets, mountWidget, tokenColour } from "./test-helpers.js";
import { burgerLine } from "../../test/sent-row-fixtures.js";
import { render } from "lit";

const product = (id: string, name: string, over: Partial<TillProduct> = {}): TillProduct => ({
  id,
  name,
  unitPrice: "10.00",
  pricingUnit: "each",
  category: null,
  allergens: {},
  ...over,
});

const burger = product("burger", "Burger", {
  offeredModifiers: [
    {
      kind: "extras",
      id: "toppings",
      name: "Toppings",
      customerName: null,
      kitchenName: null,
      minPicks: 0,
      maxPicks: 3,
      items: [
        {
          presentation: {
            name: "Cheese",
            customerName: null,
            kitchenName: null,
            variantName: null,
            variantCustomerName: null,
            variantKitchenName: null,
          },
          productId: "cheese",
          name: "Cheese",
          customerName: null,
          kitchenName: null,
          price: "1.00",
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
          maxQuantity: 3,
          preselected: false,
          addAllergens: { milk: {} },
          suitableFor: [],
        },
      ],
    },
  ],
});
const cheese = { listId: "toppings", productId: "cheese", name: "Cheese", price: "1.00" };
const steak = product("steak", "Steak");
/** Two sauces, each with more allergens than one options line holds. */
const sauces = [
  {
    productId: "butter-sauce",
    name: "Butter sauce",
    codes: ["milk", "eggs", "mustard", "celery", "sulphites"],
  },
  { productId: "aioli", name: "Aioli", codes: ["eggs", "mustard", "sesame", "soybeans", "lupin"] },
].map(({ productId, name, codes }) => ({
  listId: "sauces",
  productId,
  name,
  price: "1.00",
  addAllergens: Object.fromEntries(codes.map((code) => [code, {}])),
}));
const toppings = burger.offeredModifiers![0] as Extract<
  NonNullable<TillProduct["offeredModifiers"]>[number],
  { kind: "extras" }
>;
const sauced = product("sauced", "Hake", {
  offeredModifiers: [
    {
      ...toppings,
      id: "sauces",
      name: "Sauces",
      items: sauces.map((sauce) => ({
        ...toppings.items[0]!,
        presentation: { ...toppings.items[0]!.presentation, name: sauce.name },
        productId: sauce.productId,
        name: sauce.name,
        addAllergens: sauce.addAllergens,
      })),
    },
  ],
});

const wine = product("wine", "House wine", {
  unitPrice: "0.02",
  unit: {
    id: "ml",
    staffName: "Millilitre",
    staffAbbreviation: "ml",
    name: { en: "Millilitre" },
    abbreviation: { en: "ml" },
    precision: 0,
    hardwareUnit: null,
    measure: true,
  },
});
const hake = product("hake", "Hake");

async function rows(lines: OrderLine[], props: Partial<TillBasket> = {}) {
  const store = new WorkingOrderStore();
  store.loadFrom("draft", lines);
  const { el, host } = await mountWidget<TillBasket>("till-basket", {
    store,
    lineDetails: true,
    stacked: true,
    compactRows: true,
    ...props,
  });
  return { el, host, store };
}

const rowsOf = (el: TillBasket) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-row]")].map((row) =>
    row.innerText.replace(/\s+/g, " ").trim(),
  );

afterEach(cleanupWidgets);

/** Each line of a row's options, by where its first box starts and where its foot is: a word's
 * own box, or a chip's or badge's box for the words inside it. */
function optionLines(more: HTMLElement): { start: number; foot: number }[] {
  const boxes: DOMRect[] = [];
  const walker = document.createTreeWalker(more, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
    if (text.textContent!.trim() === "") continue;
    const chip = text.parentElement!.closest(".allergen-chip, .not-offered, .diet-badge");
    if (chip !== null) boxes.push(...chip.getClientRects());
    else {
      const words = document.createRange();
      words.selectNodeContents(text);
      boxes.push(...words.getClientRects());
    }
  }
  // A box whose middle is under the line before's foot starts a new line.
  const lines: { start: number; foot: number }[] = [];
  for (const box of boxes
    .filter((each) => each.width > 0)
    .sort((a, b) => a.top + a.bottom - b.top - b.bottom)) {
    const last = lines.at(-1);
    if (last !== undefined && (box.top + box.bottom) / 2 < last.foot)
      last.start = Math.min(last.start, box.left);
    else lines.push({ start: box.left, foot: box.bottom });
  }
  return lines;
}

describe("a new dish's compact row", () => {
  it("reads quantity, name, a quiet second line and price for each kind of dish", async () => {
    const { el, store } = await rows([
      { product: steak, quantity: "1" },
      {
        product: steak,
        quantity: "2",
        optionSnapshots: [
          {
            listName: { en: "Cooking" },
            listCustomerName: { en: "How would you like it?" },
            listKitchenName: "CK",
            labelName: { en: "Medium" },
            labelCustomerName: { en: "Pink in the middle" },
            labelKitchenName: "MED",
          },
        ],
        extras: [{ ...cheese, quantity: 2 }],
        note: "No salt",
      },
      { product: wine, quantity: "250" },
      { product: hake, quantity: "1", setMenuId: "daily" },
    ]);
    el.coursePrices = new Map([[store.lines[3]!, { amount: decimal("5.00"), covered: true }]]);
    await el.updateComplete;
    const money = (amount: string) => formatMoney(amount, currentLocale());
    expect(rowsOf(el)).toEqual([
      `1 Steak ${money("10.00")}`,
      `2 Steak Cheese ×2 · Medium Note for the kitchen: No salt ${money("24.00")}`,
      `250 ml House wine ${money("5.00")}`,
      `1 Hake +${money("5.00")}`,
    ]);
    const second = el.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-row] .row-more");
    expect(second).toHaveLength(1);
    expect(getComputedStyle(second[0]!).color).toBe(
      tokenColour(el.shadowRoot!, "--wt-color-text-muted"),
    );
    const font = (token: string, property: "fontSize" | "fontWeight") => {
      const probe = document.createElement("span");
      probe.style[property] = `var(${token})`;
      el.shadowRoot!.append(probe);
      const value = getComputedStyle(probe)[property];
      probe.remove();
      return value;
    };
    const drawn = (selector: string) => {
      const style = getComputedStyle(el.shadowRoot!.querySelector(selector)!);
      return [style.fontSize, style.fontWeight];
    };
    expect(drawn(".row-qty")).toEqual([
      font("--wt-font-size-lg", "fontSize"),
      font("--wt-font-weight-bold", "fontWeight"),
    ]);
    expect(drawn(".row-name")).toEqual([
      font("--wt-font-size-lg", "fontSize"),
      font("--wt-font-weight-medium", "fontWeight"),
    ]);
    expect(drawn(".row-more")[0]).toBe(font("--wt-font-size-sm", "fontSize"));
    expect(drawn(".row-price")[0]).toBe("15px");
    el.coursePrices = undefined;
    await el.updateComplete;
    expect(drawn(".row-price")[0]).toBe(font("--wt-font-size-md", "fontSize"));
  });

  it("names the selection box with each answer after its question, so two cookings read apart", () => {
    const cooked = (label: string): OrderLine => ({
      product: steak,
      quantity: "1",
      optionSnapshots: [
        {
          listName: { en: "Cooking" },
          listCustomerName: { en: "How would you like it?" },
          listKitchenName: "CK",
          labelName: { en: label },
          labelCustomerName: { en: `${label} for the guest` },
          labelKitchenName: label.slice(0, 3).toUpperCase(),
        },
      ],
    });
    expect([
      draftSelectLabel(cooked("Medium"), "Ana"),
      draftSelectLabel(cooked("Rare"), "Ana"),
    ]).toEqual([
      `${t("table.select_line")} · Steak ×1 · Ana · Cooking: Medium`,
      `${t("table.select_line")} · Steak ×1 · Ana · Cooking: Rare`,
    ]);
  });

  it("shows an extra's own allergens beside it, and an extra no longer offered with its mark", async () => {
    const { el } = await rows([
      { product: burger, quantity: "1", extras: [{ ...cheese, quantity: 1 }] },
      {
        product: burger,
        quantity: "1",
        notOfferedExtras: [{ ...cheese, productId: "bacon", name: "Bacon", quantity: 1 }],
      },
    ]);
    const [withCheese, withBacon] =
      el.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-row]");
    const pick = withCheese!.querySelector<HTMLElement>("[data-draft-extra]")!;
    expect(pick.textContent).toContain("Cheese");
    expect(pick.querySelector('[data-test^="option-allergens-"]')!.textContent).toContain("Milk");
    expect(withBacon!.querySelector("[data-draft-extra]")!.textContent).toMatch(
      /Bacon\s*Not offered now/,
    );
  });

  it.each<[string, number, OrderLine]>([
    [
      "a pick with one allergen",
      300,
      {
        product: burger,
        quantity: "1",
        extras: [{ ...cheese, quantity: 1 }],
        notOfferedExtras: [{ ...cheese, productId: "bacon", name: "Bacon", quantity: 1 }],
      },
    ],
    ...[300, 420].map(
      (width) =>
        [
          "picks with more allergens than a line holds",
          width,
          {
            product: sauced,
            quantity: "1",
            extras: sauces.map((sauce) => ({ ...sauce, quantity: 1 })),
          },
        ] as [string, number, OrderLine],
    ),
  ])(
    "starts every line of a row's options at the same place, an extra's allergens included: %s, %i px",
    async (_case, width, line) => {
      const { el } = await rows([line]);
      el.style.width = `${width}px`;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const more = el.shadowRoot!.querySelector<HTMLElement>(".row-more")!;
      const lines = optionLines(more);
      const left = more.getBoundingClientRect().left;
      expect(lines.length, "lines").toBeGreaterThan(1);
      expect(lines.map((each) => Math.round(each.start - left))).toEqual(lines.map(() => 0));
    },
  );

  it.each([
    ["the Counter's basket", false],
    ["a Counter round's basket", true],
  ])(
    "starts a set menu's and a custom item's name where a compact row's quantity starts, a menu ended or not, opened or not, in %s",
    async (_case, round) => {
      const ended = { menuId: "lunch", periodName: "Lunch" };
      const { el, store } = await rows(
        [
          { product: steak, quantity: "2" },
          { product: hake, quantity: "1", setMenuId: "daily" },
          { product: hake, quantity: "1", setMenuId: "daily", endedPeriod: ended },
          { product: steak, quantity: "2", endedPeriod: ended },
          {
            product: product("cake", "Cake"),
            quantity: "1",
            custom: { name: "Cake", unitPriceGross: "4.00", takeawayRateBp: null },
          },
        ],
        { counterTicket: true, counterRound: round },
      );
      el.style.width = "400px";
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const entries = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .entry")];
      expect(
        entries.map((entry) =>
          ["draft-row", "period-ended-entry"].map((name) => entry.classList.contains(name)),
        ),
      ).toEqual([
        [true, false],
        [false, false],
        [false, true],
        [true, true],
        [false, false],
      ]);
      const starts = [
        entries[0]!.querySelector(".row-qty")!,
        entries[1]!.querySelector(".product-name")!,
        entries[2]!.querySelector(".product-name")!,
        entries[3]!.querySelector(".row-qty")!,
        entries[4]!.querySelector(".product-name")!,
      ].map((word) => word.getBoundingClientRect().left - el.getBoundingClientRect().left);
      const inset = round ? "--wt-space-4" : "--wt-space-3";
      const probe = document.createElement("div");
      probe.style.width = `var(${inset})`;
      el.shadowRoot!.append(probe);
      const expected = probe.getBoundingClientRect().width;
      probe.remove();
      expect(starts).toEqual(starts.map(() => expected));
      for (const opened of [0, 3]) {
        el.openedLine = store.lines[opened]!;
        await el.updateComplete;
        expect(entries[opened]!.hasAttribute("data-open")).toBe(true);
        const quantity = entries[opened]!.querySelector(".row-qty")!.getBoundingClientRect().left;
        expect(quantity - el.getBoundingClientRect().left, `row ${opened} opened`).toBe(expected);
      }
    },
  );

  it.each([
    ["the Counter's basket", false],
    ["a Counter round's basket", true],
  ])(
    "boxes the row the Cancel sheet is open for at one place, a menu ended or not, its name inside the border where it was, in %s",
    async (_case, round) => {
      const ended = { menuId: "lunch", periodName: "Lunch" };
      const { el } = await rows(
        [
          { product: hake, quantity: "1", setMenuId: "daily", workingOrderLineId: "plain" },
          {
            product: hake,
            quantity: "1",
            setMenuId: "daily",
            endedPeriod: ended,
            workingOrderLineId: "ended",
          },
        ],
        { counterTicket: true, counterRound: round },
      );
      el.style.width = "400px";
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const entries = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .entry")];
      expect(entries.map((entry) => entry.classList.contains("period-ended-entry"))).toEqual([
        false,
        true,
      ]);
      const nameStart = (entry: HTMLElement) =>
        entry.querySelector(".product-name")!.getBoundingClientRect().left -
        el.getBoundingClientRect().left;
      const unboxed = entries.map(nameStart);
      const boxes: { start: number; borderEnd: number; name: number }[] = [];
      for (const [i, id] of ["plain", "ended"].entries()) {
        el.cancellingLineId = id;
        await el.updateComplete;
        const entry = entries[i]!;
        expect(entry.hasAttribute("data-cancelling")).toBe(true);
        const row = getComputedStyle(entry);
        const box = getComputedStyle(entry, "::before");
        const start =
          entry.getBoundingClientRect().left -
          el.getBoundingClientRect().left +
          parseFloat(row.borderLeftWidth) +
          parseFloat(box.left) +
          parseFloat(box.marginLeft);
        boxes.push({
          start,
          borderEnd: start + parseFloat(box.borderLeftWidth),
          name: nameStart(entry),
        });
      }
      const where = JSON.stringify(boxes);
      expect(
        boxes.map(({ name }) => name),
        where,
      ).toEqual(unboxed);
      expect(boxes[1]!.start, where).toBe(boxes[0]!.start);
      for (const { borderEnd, name } of boxes) expect(name, where).toBeGreaterThan(borderEnd);
    },
  );

  it("draws a sent dish's pick's allergens on the pick's line on the read-only Counter", async () => {
    const store = new WorkingOrderStore();
    store.loadFrom(
      "wo-9",
      [
        {
          workingOrderLineId: "burger-1",
          product: burger,
          quantity: "1",
          extras: [{ ...cheese, quantity: 1 }],
        },
      ],
      undefined,
      4,
    );
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      counterTicket: true,
      readOnly: true,
      storedLines: {
        orderId: "wo-9",
        revision: 4,
        lines: [
          burgerLine("burger-1", 1),
          {
            ...burgerLine("cheese-1", 2),
            name: "Cheese",
            productId: "cheese",
            listId: "toppings",
            parentLineNo: 1,
            menuItemId: null,
            portion: undefined,
            unitPriceGross: "1.00",
            nutrition: { allergens: { milk: {} }, dietaryDeclarations: [] },
          },
        ],
      },
    });
    el.style.width = "300px";
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const row = el.shadowRoot!.querySelector<HTMLElement>(".sent-row [data-draft-row]")!;
    const more = row.querySelector<HTMLElement>(".row-more")!;
    expect(more.querySelector(".allergen-chip")!.textContent).toBe("Milk");
    const lines = optionLines(more);
    expect(lines.length, "lines").toBe(1);
    expect(Math.round(lines[0]!.start - more.getBoundingClientRect().left)).toBe(0);
  });

  it("prints the figure the order total adds for a set-menu dish", async () => {
    const line: OrderLine = {
      product: hake,
      quantity: "1",
      setMenuId: "daily",
      extras: [{ ...cheese, quantity: 1 }],
    };
    const { el, store } = await rows([line]);
    const amount = draftLinePrice(line, () => "3.50");
    el.coursePrices = new Map([[store.lines[0]!, { amount, covered: true }]]);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".row-price")!.textContent!.trim()).toBe(
      "+" + formatMoney("4.50", currentLocale()),
    );
  });

  it("tints the dish added last, and moves the tint to the next dish added", async () => {
    const { el, store } = await rows([]);
    store.addProduct(steak, "1");
    await el.updateComplete;
    const tinted = () =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>(".draft-row")].map((row) =>
        row.hasAttribute("data-last-added"),
      );
    expect(tinted()).toEqual([true]);
    const row = el.shadowRoot!.querySelector<HTMLElement>(".draft-row")!;
    expect(getComputedStyle(row).backgroundColor).toBe(
      tokenColour(el.shadowRoot!, "--wt-color-surface-lifted"),
    );
    store.addProduct(hake, "1");
    await el.updateComplete;
    expect(tinted()).toEqual([false, true]);
    expect(getComputedStyle(row).backgroundColor).toBe(
      tokenColour(el.shadowRoot!, "--wt-color-surface"),
    );
  });

  it("keeps the screen's selection box and split control in the row's outer cells", async () => {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, draftRowSlotStyles.styleSheet!];
    try {
      const { el, host } = await rows([{ product: steak, quantity: "3" }]);
      const lead = document.createElement("button");
      lead.slot = "lead-0";
      lead.className = "draft-row-select";
      lead.setAttribute("data-draft-select", "0");
      const end = document.createElement("button");
      end.slot = "end-0";
      end.className = "draft-row-split";
      end.setAttribute("data-split-draft-line", "0");
      render(draftSelectBox(true), lead);
      render(draftSplitChevron(), end);
      el.append(lead, end);
      await el.updateComplete;
      const box = lead.querySelector<HTMLElement>(".draft-select-box")!;
      const boxStyle = getComputedStyle(box);
      expect([boxStyle.width, boxStyle.height, boxStyle.borderRadius]).toEqual([
        "24px",
        "24px",
        "6px",
      ]);
      expect(boxStyle.backgroundColor).toBe(tokenColour(host, "--wt-color-primary"));
      expect(boxStyle.borderColor).toBe(tokenColour(host, "--wt-color-primary"));
      expect(box.querySelector("wt-icon")!.getAttribute("name")).toBe("check");
      expect(getComputedStyle(box.querySelector("wt-icon")!).color).toBe(
        tokenColour(host, "--wt-color-on-primary"),
      );
      render(draftSelectBox(false), lead);
      // The grip's colour: the line colour vanished on the dark theme's tinted last-added row.
      expect(getComputedStyle(box).borderColor).toBe(tokenColour(host, "--wt-color-text-muted"));
      expect(tokenColour(host, "--wt-color-text-muted")).not.toBe(
        tokenColour(host, "--wt-color-border"),
      );
      // Unticked, the box is a border only, so a tinted row shows through it.
      expect(getComputedStyle(box).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect(box.querySelector("wt-icon")).toBeNull();
      expect(lead.textContent!.trim()).toBe("");
      const chevron = end.querySelector("wt-icon")!;
      expect(chevron.getAttribute("name")).toBe("chevron-down");
      expect(getComputedStyle(chevron).color).toBe(tokenColour(host, "--wt-color-text-muted"));
      const button = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-row]")!;
      const [leadBox, rowBox, endBox] = [lead, button, end].map((node) =>
        node.getBoundingClientRect(),
      );
      expect(leadBox.width).toBe(44);
      const drawn = box.getBoundingClientRect();
      expect(drawn.left - leadBox.left).toBeCloseTo(leadBox.right - drawn.right, 0);
      expect(leadBox.right).toBeLessThanOrEqual(rowBox.left);
      expect(endBox.left).toBeGreaterThanOrEqual(rowBox.right);
    } finally {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (sheet) => sheet !== draftRowSlotStyles.styleSheet,
      );
    }
  });

  it("ends every row's price at the same place, with or without the split control", async () => {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, draftRowSlotStyles.styleSheet!];
    try {
      const { el } = await rows([
        { product: steak, quantity: "2" },
        { product: product("croquettes", "Croquettes"), quantity: "1" },
      ]);
      const end = document.createElement("button");
      end.slot = "end-0";
      end.className = "draft-row-split";
      render(draftSplitChevron(), end);
      el.append(end);
      // The phone's row width, then the order panel's measured width beside the menu at 800×1280.
      for (const width of ["374px", "273.6px"]) {
        el.style.width = width;
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const prices = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".row-price")];
        expect(prices).toHaveLength(2);
        const [withSplit, withoutSplit] = prices.map(
          (price) => price.getBoundingClientRect().right,
        );
        expect(Math.abs(withSplit! - withoutSplit!), width).toBeLessThan(0.5);
      }
    } finally {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (sheet) => sheet !== draftRowSlotStyles.styleSheet,
      );
    }
  });

  it("keeps a one-word name on one line in the order panel beside the menu at 800×1280", async () => {
    const { el } = await rows([
      { product: product("croquettes", "Croquettes"), quantity: "1" },
      { product: product("gazpacho", "Gazpacho"), quantity: "1" },
    ]);
    // The order panel's measured width beside the menu at 800×1280.
    el.style.width = "273.6px";
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const names = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".product-name")];
    expect(names.map((name) => [name.textContent, name.getClientRects().length])).toEqual([
      ["Croquettes", 1],
      ["Gazpacho", 1],
    ]);
  });
});
