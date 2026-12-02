import { afterEach, describe, expect, it } from "vitest";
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
    probe.style.color = "var(--wt-color-menu-sheet-ground)";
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
