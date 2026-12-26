import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { decimal, formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import { draftLinePrice } from "../state/draft-layout.js";
import { WorkingOrderStore, type OrderLine } from "../state/working-order.js";
import type { TillProduct } from "../api/menu-api.js";
import "./basket.js";
import type { TillBasket } from "./basket.js";
import { draftRowSlotStyles, draftSelectBox, draftSelectLabel } from "./row-selection.js";
import { draftSplitChevron } from "./draft-row.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  tokenColour,
  tokenLength,
} from "./test-helpers.js";
import { burgerLine } from "../../test/sent-row-fixtures.js";
import { render } from "lit";
import { applyTokens } from "@waitron/ui";
import { PHONE_SENT_QUANTITY_START } from "./row-text.js";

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
            id: EACH_UNIT_ID,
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
  it("reads name, quantity, a quiet second line and price for each kind of dish", async () => {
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
      `Steak ${money("10.00")}`,
      `Steak × 2 Cheese × 2 · Medium Note for the kitchen: No salt ${money("24.00")}`,
      `House wine 250 ml ${money("5.00")}`,
      `Hake +${money("5.00")}`,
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
    expect(drawn(".row-name .row-qty")).toEqual([
      "16px",
      font("--wt-font-weight-medium", "fontWeight"),
    ]);
    expect(drawn(".row-name")).toEqual(["16px", font("--wt-font-weight-medium", "fontWeight")]);
    expect(drawn(".row-more")[0]).toBe(font("--wt-font-size-sm", "fontSize"));
    expect(drawn(".row-price")[0]).toBe("14px");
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
      `${t("table.select_line")} · Steak · Ana · Cooking: Medium`,
      `${t("table.select_line")} · Steak · Ana · Cooking: Rare`,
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
    expect(pick.textContent?.trim()).toMatch(/^Cheese(?:\s|$)/);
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

  it.each([320, 400])(
    "in a Counter round's basket at %i px keeps each number of a quantity on one line, and starts every name at one place, before the quantities",
    async (width) => {
      const juice = product("juice", "Juice", {
        unit: {
          id: "ml",
          staffName: "Millilitre",
          staffAbbreviation: "ml",
          name: { en: "ml" },
          abbreviation: { en: "ml" },
          precision: 0,
          hardwareUnit: null,
          measure: true,
        },
      });
      const ham = product("ham", "Ham", { pricingUnit: "weight" });
      const { el } = await rows(
        [
          { product: juice, quantity: "250" },
          { product: steak, quantity: "100" },
          { product: ham, quantity: "0.375" },
          { product: steak, quantity: "2" },
          { product: steak, quantity: "12" },
          { product: steak, quantity: "99" },
        ],
        { counterTicket: true, counterRound: true },
      );
      el.style.width = `${width}px`;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const entries = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .entry")];
      const quantity = (entry: HTMLElement) => entry.querySelector(".row-qty")!;
      expect(
        entries.map((entry) =>
          entry.querySelector(".row-name")!.textContent!.trim().replaceAll("\u00a0", " "),
        ),
      ).toEqual([
        "Juice 250 ml",
        "Steak × 100",
        "Ham 375 g",
        "Steak × 2",
        "Steak × 12",
        "Steak × 99",
      ]);
      const nameLeft = (entry: HTMLElement) =>
        entry.querySelector(".product-name")!.getBoundingClientRect().left;
      for (const entry of entries) {
        const cell = quantity(entry);
        const text = [...cell.childNodes].find(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "",
        )!;
        const said = text.textContent!;
        let at = 0;
        for (const word of said.trim().split(" ")) {
          at = said.indexOf(word, at);
          const range = document.createRange();
          range.setStart(text, at);
          range.setEnd(text, at + word.length);
          expect(range.getClientRects(), `"${word}" of "${said.trim()}"`).toHaveLength(1);
          at += word.length;
        }
        const whole = document.createRange();
        whole.selectNodeContents(cell);
        expect(whole.getBoundingClientRect().left).toBeGreaterThan(nameLeft(entry));
      }
      expect(entries.map(nameLeft)).toEqual(entries.map(() => nameLeft(entries[0]!)));
      const indent = (entry: HTMLElement) =>
        nameLeft(entry) - entry.querySelector(".draft-row-open")!.getBoundingClientRect().left;
      expect(indent(entries[0]!)).toBe(0);
      el.store.loadFrom(
        "counted",
        ["2", "12", "99"].map((quantity) => ({ product: steak, quantity })),
      );
      await el.updateComplete;
      const alone = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .entry")];
      expect(alone.map(indent)).toEqual([0, 0, 0]);
    },
  );

  it.each([
    ["the Counter's basket", false],
    ["a Counter round's basket", true],
  ])(
    "starts a set menu's and a custom item's name where a compact row's name starts, a menu ended or not, opened or not, in %s",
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
        entries[0]!.querySelector(".product-name")!,
        entries[1]!.querySelector(".product-name")!,
        entries[2]!.querySelector(".product-name")!,
        entries[3]!.querySelector(".product-name")!,
        entries[4]!.querySelector(".product-name")!,
      ].map((word) => word.getBoundingClientRect().left - el.getBoundingClientRect().left);
      const expected = tokenLength(el.shadowRoot!, round ? "--wt-space-4" : "--wt-space-3");
      expect(starts).toEqual(starts.map(() => expected));
      for (const opened of [0, 3]) {
        el.openedLine = store.lines[opened]!;
        await el.updateComplete;
        expect(entries[opened]!.hasAttribute("data-open")).toBe(true);
        const quantity =
          entries[opened]!.querySelector(".product-name")!.getBoundingClientRect().left;
        expect(quantity - el.getBoundingClientRect().left, `row ${opened} opened`).toBe(expected);
      }
    },
  );

  it.each([
    ["the Counter's basket", false, "daily"],
    ["a Counter round's basket", true, "daily"],
    ["a Counter round's plain sent row", true, undefined],
  ])(
    "starts every row's name at the start a phone's Counter gives it, closed, opened, menu ended and boxed, in %s",
    async (_case, round, setMenuId) => {
      const ended = { menuId: "lunch", periodName: "Lunch" };
      const { el, store } = await rows(
        [
          { product: steak, quantity: "2", workingOrderLineId: "plain" },
          { product: hake, quantity: "1", setMenuId, workingOrderLineId: "menu" },
          { product: steak, quantity: "2", endedPeriod: ended, workingOrderLineId: "ended" },
        ],
        {
          counterTicket: true,
          counterRound: round,
          storedLines: {
            orderId: "draft",
            revision: 0,
            lines: [{ ...burgerLine("menu", 2), name: "Hake", productId: "hake" }],
          },
        },
      );
      // The phone page's padding, which reads the tokens from the document as the till's page does.
      applyTokens(document.documentElement);
      onTestFinished(() => document.documentElement.removeAttribute("data-wt-theme-root"));
      onTestFinished(resetPage);
      await pageAt(390, 844);
      el.style.width = "390px";
      el.style.setProperty("--till-counter-row-start", PHONE_SENT_QUANTITY_START.cssText);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const expected = tokenLength(el.shadowRoot!, PHONE_SENT_QUANTITY_START.cssText);
      expect(expected).toBe(52);
      const entry = (selector: string) =>
        el.shadowRoot!.querySelector<HTMLElement>(`.order-lines > .entry${selector}`)!;
      const left = (row: HTMLElement) =>
        row.querySelector(".product-name")!.getBoundingClientRect().left -
        el.getBoundingClientRect().left;
      const all = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .entry")];
      expect(all.map((row) => row.classList.contains("period-ended-entry"))).toContain(true);
      expect(all.map(left)).toEqual([expected, expected, expected]);
      for (const opened of [0, 2]) {
        el.openedLine = store.lines[opened]!;
        await el.updateComplete;
        const row = entry("[data-open]");
        expect(row.classList.contains("period-ended-entry"), `row ${opened}`).toBe(opened === 2);
        expect(left(row), `row ${opened} opened`).toBe(expected);
      }
      el.openedLine = undefined;
      el.cancellingLineId = "menu";
      await el.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(Math.abs(left(entry("[data-cancelling]")) - expected)).toBeLessThanOrEqual(0.5);
    },
  );

  it.each([
    ["the Counter's basket", false],
    ["a Counter round's basket", true],
  ])(
    "boxes the row the Cancel sheet is open for 8 px in from both its edges, a menu ended or not, its name and controls inside the border, in %s",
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
        {
          counterTicket: true,
          counterRound: round,
          storedLines: {
            orderId: "draft",
            revision: 0,
            lines: [
              { ...burgerLine("plain", 1), name: "Hake", productId: "hake" },
              { ...burgerLine("ended", 2), name: "Hake", productId: "hake" },
            ],
          },
        },
      );
      const entries = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .entry")];
      expect(entries.map((entry) => entry.classList.contains("period-ended-entry"))).toEqual([
        false,
        true,
      ]);
      const px = (token: string) => tokenLength(el.shadowRoot!, token);
      const margin = px("--wt-space-2");
      const inside = px("--wt-space-3");
      const ring = px("--wt-space-1");
      const controls =
        ".line-total, [data-line-detail], .remove, .remove-gap, [data-cancel-line], .line-actions wt-button";
      const place = (entry: HTMLElement) => {
        const left = el.getBoundingClientRect().left;
        const ends = [...entry.querySelectorAll(controls)].map(
          (control) => control.getBoundingClientRect().right - left,
        );
        return {
          name: entry.querySelector(".product-name")!.getBoundingClientRect().left - left,
          ends,
        };
      };
      const cancelOffered = (entry: HTMLElement) =>
        entry.querySelector("[data-cancel-line]") !== null;
      expect(entries.map(cancelOffered), "Cancel offered").toEqual([true, true]);
      for (const width of [340, 360, 400, 560]) {
        el.cancellingLineId = undefined;
        el.style.width = `${width}px`;
        await el.updateComplete;
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const unboxed = entries.map(place);
        const boxes: {
          rowStart: number;
          start: number;
          inner: number;
          innerEnd: number;
          end: number;
          rowEnd: number;
          name: number;
          ends: number[];
        }[] = [];
        for (const [i, id] of ["plain", "ended"].entries()) {
          el.cancellingLineId = id;
          await el.updateComplete;
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const entry = entries[i]!;
          expect(entry.hasAttribute("data-cancelling")).toBe(true);
          const other = 1 - i;
          expect(place(entries[other]!), `${width}px, row ${other} beside a boxed row`).toEqual(
            unboxed[other],
          );
          const rect = entry.getBoundingClientRect();
          const left = el.getBoundingClientRect().left;
          const lines = el.shadowRoot!.querySelector<HTMLElement>(".order-lines")!;
          const grid = lines.getBoundingClientRect();
          const gridStyle = getComputedStyle(lines);
          const row = getComputedStyle(entry);
          const box = getComputedStyle(entry, "::before");
          expect(box.boxShadow, `${width}px, row ${i}'s amber edge`).toBe(
            i === 1
              ? `${tokenColour(el.shadowRoot!, "--wt-color-warning")} ${ring}px 0px 0px 0px inset`
              : "none",
          );
          const start =
            rect.left -
            left +
            parseFloat(row.borderLeftWidth) +
            parseFloat(box.left) +
            parseFloat(box.marginLeft);
          const end =
            rect.right -
            left -
            parseFloat(row.borderRightWidth) -
            parseFloat(box.right) -
            parseFloat(box.marginRight);
          boxes.push({
            rowStart:
              grid.left -
              left +
              parseFloat(gridStyle.borderLeftWidth) +
              parseFloat(gridStyle.paddingLeft),
            start,
            inner: start + parseFloat(box.borderLeftWidth),
            innerEnd: end - parseFloat(box.borderRightWidth),
            end,
            rowEnd:
              grid.right -
              left -
              parseFloat(gridStyle.borderRightWidth) -
              parseFloat(gridStyle.paddingRight),
            ...place(entry),
          });
        }
        const where = `${width}px ${JSON.stringify(boxes)}`;
        expect(boxes[1]!.rowStart, where).toBe(boxes[0]!.rowStart);
        expect(boxes[1]!.start, where).toBe(boxes[0]!.start);
        for (const box of boxes) {
          expect(box.start - box.rowStart, where).toBeCloseTo(margin, 1);
          expect(box.rowEnd - box.end, where).toBeCloseTo(margin, 1);
          expect(Math.abs(box.name - box.inner - inside), where).toBeLessThanOrEqual(0.5);
          expect(box.ends.length, where).toBeGreaterThan(0);
          for (const end of box.ends)
            expect(box.innerEnd - end, where).toBeGreaterThanOrEqual(ring);
        }
      }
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

  it("keeps the collection ticket’s set tag when a different price needs review", async () => {
    const { el } = await rows(
      [
        {
          product: hake,
          quantity: "1",
          setMenuId: "daily",
          placementReview: {
            place: "Shop",
            zone: "Shop",
            setPrice: { name: "Lunch", now: "14.00" },
          },
        },
      ],
      { counterTicket: true, placedPrice: () => "3.00" },
    );
    expect(el.shadowRoot!.querySelector(".set-menu-tag")?.textContent).toBe(
      "+" + formatMoney("3.00", currentLocale()),
    );
  });

  it("keeps the set-menu surcharge beside the old price during review", async () => {
    const product = { ...hake, menuItemId: "hake", productPrices: { hake: "10.00" } };
    const before = {
      product: { ...product, productPrices: { hake: "7.00" } },
      quantity: "1",
      setMenuId: "daily",
    };
    const setPrice = { name: "Lunch", before: "12.00", now: "14.00" };
    const { el, store } = await rows([
      { ...before, product, placementReview: { place: "T1", zone: "Room", before, setPrice } },
    ]);
    el.coursePrices = new Map([[store.lines[0]!, { amount: decimal("4.50"), covered: true }]]);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-draft-row] .place-price s")).toBeTruthy();
    expect(el.shadowRoot!.querySelector("[data-draft-row] .place-price")!.textContent).toContain(
      "+" + formatMoney("4.50", currentLocale()),
    );
    const dish = store.lines[0]!;
    const shown = () => el.shadowRoot!.querySelector("[data-draft-row] .place-price")!.textContent;
    el.coursePrices = new Map([
      [dish, { amount: decimal("0.00"), covered: true, names: ["Lunch"] }],
    ]);
    await el.updateComplete;
    expect(shown()).toContain("in Lunch");
    dish.product = { ...dish.product, unitPrice: "3.00" };
    el.coursePrices = new Map([[dish, { amount: decimal("10.00"), covered: false }]]);
    await el.updateComplete;
    expect(shown()).toContain(formatMoney("7.00", currentLocale()));
    expect(shown()).toContain(formatMoney("10.00", currentLocale()));
    expect(el.shadowRoot!.querySelectorAll(".entry.draft-row")).toHaveLength(2);
  });

  it("wraps a moved dish’s menu name and keeps its old price together", async () => {
    const before = { product: { ...hake, menuItemId: "hake" }, quantity: "1" };
    const { el, store } = await rows([
      { ...before, placementReview: { place: "T1", zone: "Room", before } },
    ]);
    const name = "Daily menu from the kitchen garden and the morning market";
    el.coursePrices = new Map([
      [store.lines[0]!, { amount: decimal("0.00"), covered: true, names: [name] }],
    ]);
    await el.updateComplete;
    const price = el.shadowRoot!.querySelector<HTMLElement>(".place-price")!;
    expect(price.textContent).toContain(name);
    expect(getComputedStyle(price).whiteSpace).toBe("normal");
    expect(getComputedStyle(price.querySelector("s")!).whiteSpace).toBe("nowrap");
  });

  it("drops the old price when a waiter adds cheese during review", async () => {
    const product = { ...burger, menuItemId: "burger" };
    const before = { product: { ...product, unitPrice: "7.00" }, quantity: "1" };
    const { el, store } = await rows([
      { ...before, product, placementReview: { place: "T1", zone: "Room", before } },
    ]);
    expect(el.shadowRoot!.querySelector(".place-price s")).toBeTruthy();
    store.setLineDetails(0, { note: "", selection: { extras: [{ ...cheese, quantity: 1 }] } });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".row-price")!.textContent).toContain(
      formatMoney("11.00", currentLocale()),
    );
    expect(el.shadowRoot!.querySelector(".place-price, .place-reason")).toBeNull();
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

  it.each([
    ["a table's order", {}],
    ["the Counter's basket", { counterTicket: true }],
    ["a Counter round's basket", { counterTicket: true, counterRound: true }],
  ])(
    "ends an opened row's price where it ended closed, with or without the split control, in %s",
    async (_case, props) => {
      document.adoptedStyleSheets = [
        ...document.adoptedStyleSheets,
        draftRowSlotStyles.styleSheet!,
      ];
      onTestFinished(() => {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
          (sheet) => sheet !== draftRowSlotStyles.styleSheet,
        );
      });
      const { el, store } = await rows(
        [
          { product: steak, quantity: "2", workingOrderLineId: "split" },
          { product: product("cola", "Cola"), quantity: "1", workingOrderLineId: "single" },
        ],
        props,
      );
      const end = document.createElement("button");
      end.slot = "end-0";
      end.className = "draft-row-split";
      render(draftSplitChevron(), end);
      el.append(end);
      const priceEnds = () =>
        [...el.shadowRoot!.querySelectorAll<HTMLElement>(".order-lines > .entry")].map(
          (row) => row.querySelector(".row-price")!.getBoundingClientRect().right,
        );
      for (const width of [390, 700, 1024]) {
        el.openedLine = undefined;
        el.style.width = `${width}px`;
        await el.updateComplete;
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const closed = priceEnds();
        expect(closed, `${width} px closed`).toHaveLength(2);
        for (const [index, name] of ["with the split control", "without it"].entries()) {
          el.openedLine = store.lines[index]!;
          await el.updateComplete;
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const opened = priceEnds()[index]!;
          expect(
            Math.abs(opened - closed[index]!),
            `${width} px, ${name}: opened ${opened}, closed ${closed[index]}`,
          ).toBeLessThanOrEqual(1);
        }
      }
    },
  );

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
