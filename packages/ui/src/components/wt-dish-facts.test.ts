import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import { mountThemed } from "../a11y-helpers.js";
import type { WtDishFacts } from "./wt-dish-facts.js";
import "./wt-dish-facts.js";

afterEach(cleanup);

const FACTS =
  '<wt-dish-facts caption="Sent 13:16 by Clinton · Kitchen" heading="2 Croquettes" price="€15.60">Ham · <strong>Note:</strong> one without parsley<br>Fired 12 min ago · 0 of 2 served<span slot="pills">Gluten</span><span slot="pills">Milk</span></wt-dish-facts>';

const part = (el: Element, name: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[part="${name}"]`);

describe("content", () => {
  it("separates the price, state and order taker without a trailing dot", async () => {
    const el = await mount(
      '<wt-dish-facts heading="Salad" subtitle="€2.00 · Served · Taken by David"></wt-dish-facts>',
    );
    expect(part(el, "subtitle")?.textContent).toBe("€2.00 · Served · Taken by David");
  });

  it("keeps the sheet heading without a blank line for a dish with no supplement", async () => {
    const el = await mount('<wt-dish-facts heading="Salad" subtitle=""></wt-dish-facts>');
    expect(part(el, "title")?.textContent).toBe("Salad");
    expect(part(el, "subtitle")).toBeNull();
  });

  it("opens the named icon row to show one full name per line and closes it from the keyboard", async () => {
    const el = (await mount(
      '<wt-dish-facts style="inline-size: 390px"></wt-dish-facts>',
    )) as WtDishFacts;
    Object.assign(el, {
      nutrition: {
        allergens: { milk: {}, eggs: {}, gluten: { kinds: ["wheat"] } },
        diets: ["no_fish"],
        locale: "en-GB",
        contains: "Contains",
        dietary: "Dietary",
      },
    });
    await el.updateComplete;
    const names = ["Cereals containing gluten (Wheat)", "Eggs", "Milk", "No fish"];
    const toggle = page.getByRole("button", {
      name: /Cereals containing gluten.*Eggs.*Milk.*No fish/,
    });
    expect(toggle.query(), "the icon row exposes a named toggle").not.toBeNull();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    expect(el.shadowRoot!.querySelector('[slot="heading"]')!.textContent?.trim()).toBe("");
    expect(page.getByRole("listitem").all()).toHaveLength(0);
    await userEvent.hover(toggle.element());
    expect(getComputedStyle(toggle.element()).backgroundColor).toBe("rgba(0, 0, 0, 0)");

    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    const rows = page
      .getByRole("listitem")
      .all()
      .map((row) => row.element());
    expect(rows.map((row) => row.textContent?.trim())).toEqual(names);
    expect(new Set(rows.map((row) => row.getBoundingClientRect().top)).size).toBe(names.length);

    await userEvent.keyboard("{Enter}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard(" ");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("retains an unrecognised allergen name after the known names", async () => {
    const el = (await mount("<wt-dish-facts></wt-dish-facts>")) as WtDishFacts;
    el.nutrition = {
      allergens: { "example-allergen": {}, milk: {} },
      diets: [],
      locale: "en",
      contains: "Contains",
      dietary: "Dietary",
    };
    await el.updateComplete;
    const toggle = page.getByRole("button", { name: "Milk example-allergen" });
    expect(toggle.query()).not.toBeNull();
    await toggle.click();
    expect(
      page
        .getByRole("listitem")
        .all()
        .map((row) => row.element().textContent?.trim()),
    ).toEqual(["Milk", "example-allergen"]);
  });

  it("keeps the glyph and its round chip at their own sizes when the icon row wraps", async () => {
    const el = (await mount(
      '<wt-dish-facts style="inline-size: 390px"></wt-dish-facts>',
    )) as WtDishFacts;
    el.nutrition = {
      allergens: {
        milk: {},
        eggs: {},
        sesame: {},
        fish: {},
        molluscs: {},
        crustaceans: {},
        celery: {},
        mustard: {},
        lupin: {},
      },
      diets: ["no_meat"],
      locale: "en",
      contains: "Contains",
      dietary: "Dietary",
    };
    await el.updateComplete;
    const chips = page
      .getByRole("img")
      .all()
      .map((chip) => chip.element());
    expect(chips).toHaveLength(10);
    const boxes = chips.map((chip) => chip.getBoundingClientRect());
    expect(new Set(boxes.map((box) => box.top)).size).toBe(2);
    const first = chips[0]!;
    const edge = first.parentElement!.getBoundingClientRect();
    const icon = first.shadowRoot!.querySelector("svg")!.getBoundingClientRect();
    expect([edge.width, edge.height, icon.width, icon.height]).toEqual([40, 40, 22, 22]);
    expect(el.scrollWidth).toBe(el.clientWidth);
  });

  it("draws the caption, the title at the start and the price at the end, the lines and the pills in order", async () => {
    const el = (await mount(FACTS)) as WtDishFacts;
    expect(part(el, "caption")!.textContent!.trim()).toBe("Sent 13:16 by Clinton · Kitchen");
    expect(part(el, "title")!.textContent!.trim()).toBe("2 Croquettes");
    expect(part(el, "price")!.textContent!.trim()).toBe("€15.60");
    const title = part(el, "title")!.getBoundingClientRect();
    const price = part(el, "price")!.getBoundingClientRect();
    expect(price.left).toBeGreaterThan(title.right);
    expect(Math.abs(price.right - (el.getBoundingClientRect().right - 20))).toBeLessThan(1);
    const caption = part(el, "caption")!.getBoundingClientRect();
    const facts = part(el, "facts")!.getBoundingClientRect();
    const pills = part(el, "pills")!.getBoundingClientRect();
    expect(caption.bottom).toBeLessThanOrEqual(title.top);
    expect(title.bottom).toBeLessThanOrEqual(facts.top);
    expect(facts.bottom).toBeLessThanOrEqual(pills.top);
  });

  it("breaks a long unbroken dish name or note and keeps the price at the end, inside a 320px box", async () => {
    const el = (await mount(
      '<wt-dish-facts heading="2 Croquetasdejamonibericoconbechamelcaseraymuchomas" price="€15.60"><strong>Note:</strong> sinperejilniajonicebollaporfavormuchasgraciasamigo</wt-dish-facts>',
    )) as WtDishFacts;
    host.style.width = "320px";
    const box = el.getBoundingClientRect();
    const title = part(el, "title")!.getBoundingClientRect();
    const price = part(el, "price")!.getBoundingClientRect();
    expect(box.width).toBe(320);
    expect(title.right).toBeLessThanOrEqual(price.left);
    expect(price.right).toBeLessThanOrEqual(box.right);
    expect(Math.abs(price.right - (box.right - 20))).toBeLessThan(1);
    expect(price.height).toBeLessThan(title.height);
    expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
    const facts = part(el, "facts")!;
    expect(facts.scrollWidth).toBeLessThanOrEqual(facts.clientWidth);
  });

  it("draws no caption, title row, price or pill row it was not given", async () => {
    const el = (await mount("<wt-dish-facts>Ham</wt-dish-facts>")) as WtDishFacts;
    expect(part(el, "caption")).toBeNull();
    expect(part(el, "title")).toBeNull();
    expect(part(el, "price")).toBeNull();
    expect(getComputedStyle(part(el, "pills")!).display).toBe("none");
    el.heading = "Croquettes";
    await el.updateComplete;
    expect(part(el, "title")!.textContent!.trim()).toBe("Croquettes");
    expect(part(el, "price")).toBeNull();
  });

  it("wraps the pills onto more lines when they do not fit", async () => {
    const pills = Array.from({ length: 12 }, (_, i) => `<span slot="pills">Allergen ${i}</span>`);
    const el = (await mount(
      `<wt-dish-facts style="inline-size: 320px">Ham${pills.join("")}</wt-dish-facts>`,
    )) as WtDishFacts;
    const tops = new Set(
      [...el.querySelectorAll("span")].map((p) => p.getBoundingClientRect().top),
    );
    expect(tops.size).toBeGreaterThan(1);
    expect(el.getBoundingClientRect().width).toBe(320);
  });
});

describe.each(["light", "dark"] as const)("painted from tokens (%s theme)", (theme) => {
  it("fills the pills in a colour that stands out from the menu sheet's ground", async () => {
    const el = (await mountThemed(FACTS, theme)) as WtDishFacts;
    const probe = document.createElement("span");
    host.append(probe);
    probe.style.color = "var(--wt-color-surface)";
    const ground = getComputedStyle(probe).color;
    const fill = getComputedStyle(el.querySelector('[slot="pills"]')!).backgroundColor;
    expect(fill).not.toBe(ground);
    probe.style.color = "var(--wt-color-surface-sunken)";
    if (theme === "light") expect(fill).toBe(getComputedStyle(probe).color);
  });

  it("draws the caption, title, price, lines, the note and the pills from tokens", async () => {
    const el = (await mountThemed(FACTS, theme)) as WtDishFacts;
    const probe = document.createElement("span");
    host.append(probe);
    const read = (token: string) => {
      probe.style.color = `var(${token})`;
      return getComputedStyle(probe).color;
    };
    const muted = read("--wt-color-text-muted");
    const text = read("--wt-color-text");

    host.style.setProperty("--wt-color-sheet-pill", "rgb(4, 5, 6)");
    host.style.setProperty("--wt-font-size-md", "15px");
    host.style.setProperty("--wt-menu-row-padding-start", "21px");
    host.style.setProperty("--wt-letter-spacing-caps", "2px");

    const caption = getComputedStyle(part(el, "caption")!);
    expect([caption.color, caption.textTransform, caption.letterSpacing, caption.fontSize]).toEqual(
      [muted, "uppercase", "2px", "12px"],
    );
    expect(caption.fontWeight).toBe("600");
    expect(caption.paddingLeft).toBe("21px");
    const title = getComputedStyle(part(el, "title")!);
    expect([title.fontSize, title.fontWeight, title.color]).toEqual(["18px", "600", text]);
    const price = getComputedStyle(part(el, "price")!);
    expect([price.fontSize, price.fontWeight, price.fontVariantNumeric]).toEqual([
      "16.5px",
      "500",
      "tabular-nums",
    ]);
    const facts = getComputedStyle(part(el, "facts")!);
    expect([facts.fontSize, facts.color, facts.lineHeight]).toEqual(["15px", muted, "22.5px"]);
    expect([facts.paddingLeft, facts.paddingRight]).toEqual(["21px", "21px"]);
    const note = getComputedStyle(el.querySelector("strong")!);
    expect([note.color, note.fontWeight]).toEqual([text, "500"]);
    const pills = getComputedStyle(part(el, "pills")!);
    expect([pills.display, pills.flexWrap, pills.columnGap, pills.rowGap]).toEqual([
      "flex",
      "wrap",
      "6px",
      "6px",
    ]);
    const pill = getComputedStyle(el.querySelector('[slot="pills"]')!);
    expect([pill.backgroundColor, pill.color, pill.fontSize, pill.fontWeight]).toEqual([
      "rgb(4, 5, 6)",
      text,
      "13.5px",
      "600",
    ]);
    expect([pill.paddingTop, pill.paddingLeft, pill.borderTopLeftRadius]).toEqual([
      "3px",
      "10px",
      "9999px",
    ]);
  });
});
