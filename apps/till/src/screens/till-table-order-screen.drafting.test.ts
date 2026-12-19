import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtTextarea } from "@waitron/ui";
import { cleanupWidgets, stepPortionsTo, pressTick } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import type { TillModifierPicker } from "../widgets/modifier-picker.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TillProduct } from "../api/menu-api.js";
import {
  beer,
  browser,
  draftRow,
  flan,
  ham,
  lastAddedCount,
  lastAddedStep,
  lastAddedStepper,
  menuOf,
  mount,
  openDraftLine,
  rows,
  showView,
  store,
  tap,
} from "./till-table-order-screen.test-helpers.js";
import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

const bar = (el: TillTableOrderScreen) =>
  el
    .shadowRoot!.querySelector("till-last-added")
    ?.shadowRoot?.querySelector<HTMLElement>("[data-last-added]") ?? null;
const barText = (el: TillTableOrderScreen) => bar(el)!.textContent!.replace(/\s+/g, " ").trim();

async function step(el: TillTableOrderScreen, by: "-1" | "1"): Promise<void> {
  (await lastAddedStep(bar(el)!, by)).click();
  await el.updateComplete;
}

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("till-table-order-screen: the last-added bar", () => {
  it("shows three taps on Beer as a count of 3, and + makes it 4", async () => {
    const { el } = await mount();
    expect(bar(el)).toBeNull();
    await tap(el, "Beer");
    await tap(el, "Beer");
    await tap(el, "Beer");
    expect(barText(el)).toContain("Beer");
    expect(await lastAddedCount(bar(el)!)).toBe("3");

    await step(el, "1");

    expect(barText(el)).toContain("Beer");

    expect(await lastAddedCount(bar(el)!)).toBe("4");
    expect(rows(el)).toEqual(["Beer ×4"]);
  });

  it("shows the line the latest tap grew, not the one tapped before it", async () => {
    const { el } = await mount();
    await tap(el, "Beer");
    await tap(el, "Flan");
    expect(barText(el)).toContain("Flan");
    expect(await lastAddedCount(bar(el)!)).toBe("1");
    await tap(el, "Beer");
    expect(barText(el)).toContain("Beer");
    expect(await lastAddedCount(bar(el)!)).toBe("2");
    expect(barText(el)).not.toContain("Flan");
  });

  it("takes one off with −, and at 1 the bin removes the line and shows nothing", async () => {
    const { el } = await mount();
    await tap(el, "Flan");
    await tap(el, "Beer");
    await tap(el, "Beer");
    await step(el, "-1");
    expect(barText(el)).toContain("Beer");
    expect(await lastAddedCount(bar(el)!)).toBe("1");
    expect(rows(el)).toEqual(["Flan ×1", "Beer ×1"]);

    await step(el, "-1");

    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(bar(el)).toBeNull();
  });

  it("gives its − and + a tap target of 44 px each way, and names the dish they change", async () => {
    const { el } = await mount();
    await tap(el, "Beer");
    for (const by of ["-1", "1"] as const) {
      const inner = await lastAddedStep(bar(el)!, by);
      const box = inner.getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(inner.getAttribute("aria-label")).toContain("Beer");
    }
  });

  it("opens a dish with choices in its customisation first, and shows what was chosen once it is added", async () => {
    const { el } = await mount();
    await tap(el, "Burger");
    expect(rows(el)).toEqual([]);
    const picker = browser(el).shadowRoot!.querySelector<HTMLElement>("till-modifier-picker")!;
    await (picker as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;

    picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
    await el.updateComplete;

    expect(rows(el)).toEqual(["Burger ×1"]);
    expect(barText(el)).toContain("Burger");
    expect(await lastAddedCount(bar(el)!)).toBe("1");
    expect(barText(el)).toContain("Medium");
    expect(barText(el)).toContain("Bacon");
  });

  it("shows a line's note", async () => {
    const { el } = await mount();
    await tap(el, "Beer");
    store(el).setLineExtras(0, { note: "no glass" });
    await el.updateComplete;
    expect(barText(el)).toContain("no glass");
  });

  it("asks a weighed dish's weight and adds what is entered, with no ±1", async () => {
    const { el } = await mount();
    await tap(el, "Jamón");
    expect(rows(el)).toEqual([]);
    const weigh = browser(el).shadowRoot!.querySelector<HTMLElement>("till-tender-pay")!;
    await (weigh as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const amount = weigh.shadowRoot!.querySelector("wt-price-input");
    expect(amount?.label).toBe("Jamón");
    await amount?.updateComplete;
    expect(amount?.shadowRoot!.querySelector('[part="unit"]')?.textContent).toBe("kg");
    const pad = weigh.shadowRoot!.querySelector<HTMLElement>("till-numeric-pad")!;
    pad.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "0.250" } }));
    await (weigh as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;

    weigh.shadowRoot!.querySelector<HTMLElement>("wt-button.add")!.click();
    await el.updateComplete;

    expect(rows(el)).toEqual(["Jamón ×0.250"]);
    expect(barText(el)).toContain("Jamón 0.25 kg");
    const weighed = draftRow(el, 0)!;
    expect(weighed.querySelector(".row-name .product-name")!.textContent).toBe("Jamón");
    expect(weighed.querySelector(".row-name")!.textContent!.trim().replaceAll("\u00a0", " ")).toBe(
      "Jamón 0.25 kg",
    );
    expect(lastAddedStepper(bar(el)!)).toBeNull();
  });

  it("takes an integer millilitre amount as one draft line", async () => {
    const juice: TillProduct = {
      ...beer,
      name: "Juice",
      unit: {
        id: "millilitre",
        staffName: "Millilitre",
        staffAbbreviation: "ml",
        name: { en: "Millilitre" },
        abbreviation: { en: "ml" },
        precision: 0,
        hardwareUnit: null,
        measure: true,
      },
    };
    const { el } = await mount({ products: [juice] });
    await tap(el, "Juice");
    expect(store(el).lines).toHaveLength(0);
    const panel = browser(el).shadowRoot!.querySelector("till-tender-pay")!;
    await panel.updateComplete;
    const add = () =>
      panel.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button.add")!;
    const input = panel
      .shadowRoot!.querySelector("wt-price-input")!
      .shadowRoot!.querySelector("input")!;
    await userEvent.fill(input, "1,000");
    expect(add().disabled).toBe(false);
    await userEvent.click(add());
    expect(store(el).lines).toHaveLength(0);
    expect(add().disabled).toBe(true);
    await userEvent.fill(input, "250.5");
    expect(add().disabled).toBe(true);
    expect(panel.shadowRoot!.querySelector("wt-price-input")?.error).toBe(
      t("line.quantity_invalid"),
    );
    await userEvent.keyboard("{Backspace}{Backspace}");
    expect(add().disabled).toBe(false);
    expect(getComputedStyle(input).textAlign).toBe("end");
    add().click();
    await el.updateComplete;
    expect(store(el).lines.map((line) => line.quantity)).toEqual(["250"]);
    const measured = draftRow(el, 0)!;
    expect(measured.querySelector(".row-name .product-name")!.textContent).toBe("Juice");
    expect(measured.querySelector(".row-name")!.textContent!.trim().replaceAll("\u00a0", " ")).toBe(
      "Juice 250 ml",
    );
    expect(el.shadowRoot!.querySelector("[data-split-draft-line]")).toBeNull();
    expect(barText(el)).toContain("Juice 250 ml");
    expect(lastAddedStepper(bar(el)!)).toBeNull();

    await userEvent.click(bar(el)!.querySelector<HTMLElement>("[data-last-added-detail]")!);
    const basket = [...el.shadowRoot!.querySelectorAll("till-basket")].find((each) =>
      each.lineIndexes?.includes(0),
    )!;
    await basket.updateComplete;
    expect(basket.shadowRoot!.querySelector(".stepper")).toBeNull();
    const picker = basket.shadowRoot!.querySelector("till-modifier-picker")!;
    await picker.updateComplete;
    expect(picker.shadowRoot!.querySelector("wt-dish-facts")!.heading).toBe(
      "Juice\u00a0250\u00a0ml",
    );
    const amount = picker.shadowRoot!.querySelector("wt-price-input")!;
    expect(amount.label).toBe(t("line.amount"));
    await amount.updateComplete;
    expect(amount.shadowRoot!.querySelector('[part="unit"]')?.textContent).toBe("ml");
    const field = amount.shadowRoot!.querySelector("input")!;
    expect(field.value).toBe("250");
    expect(getComputedStyle(field).textAlign).toBe("end");
    await userEvent.fill(field, "1,000");
    await userEvent.click(picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
    expect(store(el).lines.map((line) => line.quantity)).toEqual(["250"]);
    await userEvent.fill(field, "300");
    await userEvent.click(picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
    expect(store(el).lines.map((line) => line.quantity)).toEqual(["300"]);
  });

  it("shows no weighing prompt until a weighed dish is tapped", async () => {
    const { el } = await mount();
    const weigh = browser(el).shadowRoot!.querySelector<HTMLElement>("till-tender-pay");
    expect(weigh?.shadowRoot?.textContent?.trim() ?? "").toBe("");
  });
});

describe("till-table-order-screen: one view of the draft", () => {
  it("shows each line once, in its course section, with its quantity, note and remove", async () => {
    const byCourse = [
      { ...beer, courseId: "drinks" },
      { ...flan, courseId: "desserts" },
    ];
    const { el } = await mount({
      products: byCourse,
      menus: menuOf(byCourse),
      courses: [
        { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] },
        { id: "desserts", name: "Desserts", displayOrder: 1, fireNowZoneIds: [] },
      ],
    });
    await tap(el, "Beer");
    await tap(el, "Beer");
    await tap(el, "Flan");
    const baskets = [...el.shadowRoot!.querySelectorAll("till-basket")];
    const shownLines = baskets.flatMap((basket) => [
      ...basket.shadowRoot!.querySelectorAll("[data-draft-row]"),
    ]);
    expect(baskets.length).toBe(2);
    expect(shownLines.length).toBe(2);
    expect(baskets.map((basket) => basket.closest("[data-draft-section]") !== null)).toEqual(
      baskets.map(() => true),
    );
    const first = baskets[0]!.shadowRoot!;
    expect(first.querySelector(".step-inc")).toBeNull();
    expect(first.querySelector('[data-line-detail="0"]')).not.toBeNull();

    const picker = await openDraftLine(el, 0);
    await stepPortionsTo(picker, 3);
    await userEvent.click(picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
    await el.updateComplete;
    expect(rows(el)).toEqual(["Beer ×3", "Flan ×1"]);
    await pressTick(el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="0"]')!);
    await el.updateComplete;
    const remove = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-draft-remove]",
    )!;
    expect(remove.disabled).toBe(false);
    await userEvent.click(remove);
    await el.updateComplete;
    expect(rows(el)).toEqual(["Flan ×1"]);
  });
});

describe("till-table-order-screen: Split quantity on a draft line", () => {
  const split = (el: TillTableOrderScreen, index: number) =>
    el.shadowRoot!.querySelector<HTMLElement>(`[data-split-draft-line="${index}"]`);

  it("turns Beer ×3 into three rows that a further tap does not regroup", async () => {
    const { el } = await mount();
    await tap(el, "Beer");
    await tap(el, "Beer");
    await tap(el, "Beer");
    expect(split(el, 0)!.getAttribute("aria-label")).toBe(`${t("table.split_group_line")} · Beer`);

    split(el, 0)!.click();
    await el.updateComplete;
    expect(rows(el)).toEqual(["Beer ×1 apart", "Beer ×1 apart", "Beer ×1 apart"]);
    expect(el.shadowRoot!.querySelectorAll("[data-draft-select]").length).toBe(3);

    await tap(el, "Beer");
    await tap(el, "Beer");
    expect(rows(el)).toEqual(["Beer ×1 apart", "Beer ×1 apart", "Beer ×1 apart", "Beer ×2"]);
  });

  it("keeps the expanded portions' fold button styled as a till control", async () => {
    const { el } = await mount();
    await tap(el, "Beer");
    await tap(el, "Beer");
    await showView(el, "order", { ifShown: true });
    split(el, 0)!.click();
    await el.updateComplete;

    const family = el.shadowRoot!.querySelector("[data-draft-family]")!;
    const fold = el.shadowRoot!.querySelector("[data-fold-draft-family]")!;
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(fold.getAttribute("aria-label")).toBe(`${t("table.split_group_line")} · Beer`);
    expect(getComputedStyle(family).fontFamily).toBe(getComputedStyle(el).fontFamily);
    expect(getComputedStyle(family.querySelector(".row-qty")!).fontSize).toBe("16px");
    expect(getComputedStyle(family.querySelector(".row-name")!).fontSize).toBe("16px");
    expect(getComputedStyle(family.querySelector(".row-qty")!).fontWeight).toBe("500");
    expect(getComputedStyle(family.querySelector(".row-name")!).fontWeight).toBe("500");
    expect(getComputedStyle(fold).cursor).toBe("pointer");
    expect(fold.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  });

  it("is offered only on a line of more than one whole unit", async () => {
    const { el } = await mount();
    await tap(el, "Flan");
    store(el).addProduct(ham, "2");
    await el.updateComplete;
    expect(split(el, 0)).toBeNull();
    expect(split(el, 1)).toBeNull();
  });
});

describe("till-table-order-screen: a note being written while other lines move", () => {
  const cola: TillProduct = {
    ...beer,
    id: "cola",
    menuItemId: "offer-cola",
    name: "Cola",
    courseId: "drinks",
  };
  const byCourse = [{ ...flan, courseId: "desserts" }, cola, { ...beer, courseId: "drinks" }];
  const courses = [
    { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] },
    { id: "desserts", name: "Desserts", displayOrder: 1, fireNowZoneIds: [] },
  ];

  /** Flan, Cola, Beer, and Cola's note editor open, holding "no ice". */
  async function writingColasNote(): Promise<TillTableOrderScreen> {
    const { el } = await mount({ products: byCourse, menus: menuOf(byCourse), courses });
    await tap(el, "Flan");
    await tap(el, "Cola");
    await tap(el, "Beer");
    store(el).setLineExtras(1, { note: "no ice" });
    await el.updateComplete;
    await openDraftLine(el, 1);
    await settle(el);
    expect(openNote(el)).toEqual({ dish: "Cola", note: "no ice" });
    return el;
  }

  function openNote(el: TillTableOrderScreen): { dish: string; note: string } | null {
    for (const basket of el.shadowRoot!.querySelectorAll("till-basket")) {
      const picker = basket.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker");
      if (picker === null) continue;
      const dialog = picker.shadowRoot!.querySelector("wt-dialog");
      const editor = picker.shadowRoot!.querySelector<WtTextarea>('[data-test="line-note"]');
      if (!dialog?.open || editor === null) continue;
      return { dish: dialog.querySelector("wt-dish-facts")!.heading, note: editor.value };
    }
    return null;
  }

  async function settle(el: TillTableOrderScreen): Promise<void> {
    await el.updateComplete;
    for (const basket of el.shadowRoot!.querySelectorAll<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("till-basket")) {
      await basket.updateComplete;
      await basket.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")
        ?.updateComplete;
    }
    await el.updateComplete;
  }

  it("keeps its dish and note when another section loses a line", async () => {
    const el = await writingColasNote();
    el.shadowRoot!.querySelector<HTMLElement>(
      '[data-draft-select][aria-label="Select · Flan"]',
    )!.click();
    await el.updateComplete;
    pastEarlyPress();
    el.shadowRoot!.querySelector<HTMLElement>("[data-draft-remove]")!.click();
    await settle(el);

    expect(rows(el)).toEqual(["Cola ×1", "Beer ×1"]);
    expect(openNote(el)).toEqual({ dish: "Cola", note: "no ice" });
  });

  it("keeps the row's panel open when the section above it empties", async () => {
    const { el } = await mount({ products: byCourse, menus: menuOf(byCourse), courses });
    await tap(el, "Flan");
    await tap(el, "Cola");
    store(el).setLineExtras(0, { note: "no cream" });
    await el.updateComplete;
    await openDraftLine(el, 0);
    await settle(el);
    expect(openNote(el)).toEqual({ dish: "Flan", note: "no cream" });

    store(el).removeLine(1);
    await settle(el);

    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(openNote(el)).toEqual({ dish: "Flan", note: "no cream" });
  });

  it("keeps its dish and note when the last-added strip's − takes an earlier line out", async () => {
    const el = await writingColasNote();
    await tap(el, "Flan");
    await settle(el);
    expect(openNote(el)).toEqual({ dish: "Cola", note: "no ice" });

    for (let press = 0; press < 2; press++) {
      (await lastAddedStep(el.shadowRoot!, -1)).click();
      await settle(el);
    }

    expect(rows(el)).toEqual(["Cola ×1", "Beer ×1"]);
    expect(openNote(el)).toEqual({ dish: "Cola", note: "no ice" });
  });
});
