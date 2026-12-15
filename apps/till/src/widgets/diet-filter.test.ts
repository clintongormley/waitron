import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { ALLERGEN_CODES } from "@waitron/shared";
import { EMPTY_MENU_FILTERS, type MenuFilters } from "../menu-filter.js";
import { setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import {
  cleanupWidgets,
  expectActionsSideBySide,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { dialogOpenUnder } from "./track-dialog.js";
import { TillDietFilter } from "./diet-filter.js";

async function open(el: TillDietFilter) {
  const trigger = el.shadowRoot!.querySelector<HTMLElement>("[data-filter-open]");
  expect(trigger).not.toBeNull();
  await userEvent.click(trigger!);
  await el.updateComplete;
}
function option(el: TillDietFilter, name: string) {
  return el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${name}"]`)!;
}
afterEach(cleanupWidgets);

describe("till-diet-filter", () => {
  it.each([390, 1024])(
    "puts Cerrar at the window's left and Borrar todos at its right on the shared row, at %i px",
    async (width) => {
      onTestFinished(resetPage);
      onTestFinished(() => setLocale("en"));
      await usePhoneFont();
      setLocale("es");
      await pageAt(width, 844);
      const { el } = await mountWidget<TillDietFilter>("till-diet-filter", {});
      sizeActionsAsTheTill(el);
      await open(el);
      const row = el.shadowRoot!.querySelector('wt-form-actions[slot="footer"]')!;
      expect(row).not.toBeNull();
      await vi.waitFor(
        () => expectActionsSideBySide(row, [es["equipment.close"], es["menu.filter.clear"]]),
        5_000,
      );
      expect(row.querySelector('[slot="cancel"]')).toBe(
        el.shadowRoot!.querySelector("[data-filter-close]"),
      );
    },
  );

  it("registers as a custom element", () => {
    expect(customElements.get("till-diet-filter")).toBe(TillDietFilter);
  });

  it("shows three lines that get shorter and names the filter with its active count", async () => {
    const { el } = await mountWidget<TillDietFilter>("till-diet-filter", {});
    const button = page.getByRole("button", { name: "Filter", exact: true });
    await expect.element(button).toBeVisible();
    const icon = el.shadowRoot!.querySelector("[data-filter-open] wt-icon");
    expect(icon?.getAttribute("name")).toBe("menu-filter");
    expect(icon?.shadowRoot?.querySelector("path")?.getAttribute("d")).toBeTruthy();
    // Frame m draws it in a 20 px box; 18 px is the nearest icon size.
    expect(icon!.getBoundingClientRect().width).toBe(18);
    el.selected = { diets: ["vegan"], exclude: { milk: "all" } };
    await el.updateComplete;
    await expect.element(page.getByRole("button", { name: "Filter 2", exact: true })).toBeVisible();
    expect(el.shadowRoot!.querySelector("[data-filter-count]")?.textContent).toBe("2");
    await open(el);
    expect(dialogOpenUnder(el)).toBe(true);
  });

  it("A738 Filter opens the two groups and four ordered diet choices, marking every selected diet", async () => {
    const { el } = await mountWidget<TillDietFilter>("till-diet-filter", {
      selected: { diets: ["vegan", "no-fish"], exclude: {} },
    });
    await open(el);
    expect(dialogOpenUnder(el)).toBe(true);
    const opts = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-test^="diet-filter-"]')];
    expect(opts.map((o) => o.dataset.test)).toEqual([
      "diet-filter-vegan",
      "diet-filter-vegetarian",
      "diet-filter-no-meat",
      "diet-filter-no-fish",
    ]);
    expect(opts.map((o) => o.textContent?.trim())).toEqual([
      t("diet.vegan"),
      t("diet.vegetarian"),
      t("diet.filter.no_meat"),
      t("diet.filter.no_fish"),
    ]);
    expect(opts.map((o) => o.getAttribute("aria-pressed"))).toEqual([
      "true",
      "false",
      "false",
      "true",
    ]);
    expect(el.shadowRoot!.textContent).toContain("Only show dishes that are");
    expect(el.shadowRoot!.textContent).toContain("Hide dishes that contain");
    expect(el.shadowRoot!.querySelector("[data-allergen] wt-icon")).toBeNull();
    expect(
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-allergen]")].map(
        (o) => o.dataset.allergen,
      ),
    ).toEqual([...ALLERGEN_CODES]);
  });

  it("draws the choices as wrapping pills, filled with a tick when on, and keeps Back a plain button", async () => {
    const { el } = await mountWidget<TillDietFilter>("till-diet-filter", {
      selected: { diets: ["vegan"], exclude: { nuts: "all" } },
    });
    await open(el);
    const root = el.shadowRoot!;
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-text)";
    probe.style.background = "var(--wt-color-surface)";
    probe.style.borderRadius = "var(--wt-radius-full)";
    root.append(probe);
    const ink = getComputedStyle(probe);
    const groups = [...root.querySelectorAll<HTMLElement>('[role="group"]')];
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      expect(getComputedStyle(group).display).toBe("flex");
      expect(getComputedStyle(group).flexWrap).toBe("wrap");
    }
    const vegan = option(el, "diet-filter-vegan");
    const vegetarian = option(el, "diet-filter-vegetarian");
    expect(getComputedStyle(vegan).backgroundColor).toBe(ink.color);
    expect(getComputedStyle(vegan).color).toBe(ink.backgroundColor);
    expect(getComputedStyle(vegan).borderTopLeftRadius).toBe(ink.borderTopLeftRadius);
    expect(vegan.querySelector(".toggle-pill-tick")).not.toBeNull();
    expect(getComputedStyle(vegetarian).backgroundColor).toBe(ink.backgroundColor);
    expect(vegetarian.querySelector(".toggle-pill-tick")).toBeNull();
    const nuts = root.querySelector<HTMLElement>('[data-allergen="nuts"]')!;
    expect(getComputedStyle(nuts).backgroundColor).toBe(ink.color);
    await userEvent.click(nuts);
    await el.updateComplete;
    const all = option(el, "kind-all");
    expect(all.classList.contains("toggle-pill")).toBe(true);
    expect(getComputedStyle(all).backgroundColor).toBe(ink.color);
    expect(getComputedStyle(option(el, "kind-walnuts")).borderTopLeftRadius).toBe(
      ink.borderTopLeftRadius,
    );
    const back = root.querySelector<HTMLElement>("[data-filter-back]")!;
    expect(back.classList.contains("toggle-pill")).toBe(false);
    expect(back.hasAttribute("aria-pressed")).toBe(false);
    expect(getComputedStyle(back).borderTopLeftRadius).not.toBe(ink.borderTopLeftRadius);
    probe.remove();
  });

  it("A738 emits a bubbling composed immutable selection, keeping the parent in control", async () => {
    const selected: MenuFilters = { diets: ["vegan"], exclude: { milk: "all" } };
    const { el } = await mountWidget<TillDietFilter>("till-diet-filter", { selected });
    let captured: CustomEvent<{ filters: MenuFilters }> | undefined;
    el.addEventListener("menu-filters-selected", (e) => {
      captured = e as CustomEvent<{ filters: MenuFilters }>;
    });
    await open(el);
    await userEvent.click(option(el, "diet-filter-no-meat"));
    await el.updateComplete;
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
    expect(captured!.bubbles).toBe(true);
    expect(captured!.detail).toEqual({
      filters: { diets: ["vegan", "no-meat"], exclude: { milk: "all" } },
    });
    expect(selected).toEqual({ diets: ["vegan"], exclude: { milk: "all" } });
    expect(option(el, "diet-filter-no-meat").getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(option(el, "diet-filter-vegan"));
    expect(captured!.detail).toEqual({ filters: { diets: [], exclude: { milk: "all" } } });
  });

  it("A738 selects kinds or All, counts allergen groups once, and clears every filter", async () => {
    const { el } = await mountWidget<TillDietFilter>("till-diet-filter", {
      selected: EMPTY_MENU_FILTERS,
    });
    const choices: MenuFilters[] = [];
    el.addEventListener("menu-filters-selected", (e) => {
      el.selected = (e as CustomEvent<{ filters: MenuFilters }>).detail.filters;
      choices.push(el.selected);
    });
    await open(el);
    await userEvent.click(option(el, "diet-filter-vegan"));
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-allergen="nuts"]')!);
    expect(el.shadowRoot!.querySelector("[data-kind-step]")).not.toBeNull();
    await userEvent.click(option(el, "kind-walnuts"));
    await userEvent.click(option(el, "kind-almonds"));
    expect(choices.at(-1)).toEqual({ diets: ["vegan"], exclude: { nuts: ["walnuts", "almonds"] } });
    expect(el.shadowRoot!.querySelector("[data-filter-count]")?.textContent?.trim()).toBe("2");
    await userEvent.click(option(el, "kind-all"));
    expect(choices.at(-1)).toEqual({ diets: ["vegan"], exclude: { nuts: "all" } });
    await userEvent.click(option(el, "kind-all"));
    expect(choices.at(-1)).toEqual({ diets: ["vegan"], exclude: {} });
    await userEvent.click(option(el, "kind-all"));
    await userEvent.click(option(el, "kind-walnuts"));
    expect(choices.at(-1)).toEqual({ diets: ["vegan"], exclude: { nuts: ["walnuts"] } });
    await userEvent.click(option(el, "kind-all"));
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-filter-back]")!);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-allergen="gluten"]')!);
    await userEvent.click(option(el, "kind-wheat"));
    expect(choices.at(-1)).toEqual({
      diets: ["vegan"],
      exclude: { nuts: "all", gluten: ["wheat"] },
    });
    await userEvent.click(option(el, "kind-wheat"));
    expect(choices.at(-1)).toEqual({ diets: ["vegan"], exclude: { nuts: "all" } });
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-filter-back]")!);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-allergen="milk"]')!);
    expect(choices.at(-1)).toEqual({ diets: ["vegan"], exclude: { nuts: "all", milk: "all" } });
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-allergen="milk"]')!);
    expect(choices.at(-1)).toEqual({ diets: ["vegan"], exclude: { nuts: "all" } });
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-filter-clear]")!);
    expect(choices.at(-1)).toEqual({ diets: [], exclude: {} });
    expect(el.shadowRoot!.querySelector("[data-filter-count]")).toBeNull();
  });
});
