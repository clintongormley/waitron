import { currentLocale, setLocale } from "../i18n/t.js";
import { applyTokens } from "@waitron/ui";
import { html, nothing, render } from "lit";
import { afterEach, expect, it, onTestFinished } from "vitest";
import { commands } from "vitest/browser";
import { kitchenCard, kitchenCardStyles } from "./kitchen-card.js";
import { rgbContrast, tokenColour } from "./test-helpers.js";

const now = 26 * 60 * 60_000 + 5 * 60_000;
const mounted: HTMLElement[] = [];

function draw(options: Partial<Parameters<typeof kitchenCard>[0]> = {}, theme = "light") {
  const host = document.createElement("div");
  mounted.push(host);
  document.body.append(host);
  applyTokens(host);
  host.dataset.theme = theme;
  host.style.background = "var(--wt-color-bg)";
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = kitchenCardStyles.map((style) => style.styleSheet!);
  render(
    kitchenCard({
      key: "order",
      orders: [{ orderNumber: 1, dining: "eat_in", places: ["T4"] }],
      allergy: false,
      held: false,
      ready: false,
      band: "fresh",
      ageFrom: 0,
      now,
      reducedMotion: true,
      body: html`<p>Fish</p>`,
      actions: [],
      help: nothing,
      ...options,
    }),
    root,
  );
  return { host, root, card: root.querySelector("article")! };
}

afterEach(async () => {
  for (const host of mounted.splice(0)) host.remove();
  await commands.emulateReducedMotion(false);
});

it.each([true, false])(
  "wraps the age before breaking the Spanish place name, Counter=%s",
  async (counter) => {
    const previous = currentLocale();
    try {
      setLocale("es");
      const { host, card } = draw({
        orders: [
          { orderNumber: 1, dining: "eat_in", counter, places: [counter ? "4" : "Escenario"] },
        ],
        now: 120000,
      });
      host.style.width = "230px";
      await document.fonts.ready;
      const range = document.createRange();
      range.selectNodeContents(card.querySelector(counter ? ".counter" : ".label")!);
      expect(range.getClientRects()).toHaveLength(1);
      expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
    } finally {
      setLocale(previous);
    }
  },
);

it("keeps the station dot and rounded corners when the name wraps", () => {
  const { root, card } = draw({
    station: "Downstairs kitchen and pastry counter",
    stationColour: "blue",
  });
  const tag = card.querySelector<HTMLElement>(".station-tag")!;
  tag.style.width = "140px";
  expect(tag.getBoundingClientRect().height).toBeGreaterThan(30);
  expect(getComputedStyle(tag).borderTopLeftRadius).toBe("15px");
  expect(getComputedStyle(tag).paddingTop).toBe("4px");
  expect(getComputedStyle(tag.querySelector(".station-dot")!).backgroundColor).toBe(
    tokenColour(root, "--wt-color-station-blue-dot"),
  );
});

it.each([
  ["fresh", false, "--wt-color-border", "--wt-color-badge-neutral-tint", "1px"],
  ["warm", false, "--wt-color-warning", "--wt-color-warning", "3px"],
  ["overdue", false, "--wt-color-danger", "--wt-color-danger", "3px"],
  ["fresh", true, "--wt-color-success", "--wt-color-tab-ready-tint", "3px"],
  ["warm", true, "--wt-color-success", "--wt-color-tab-ready-tint", "3px"],
  ["overdue", true, "--wt-color-danger", "--wt-color-danger", "3px"],
  ["forgotten", true, "--wt-color-danger", "--wt-color-danger", "3px"],
] as const)(
  "draws %s (Ready: %s) around the whole card and paints its age label",
  (band, ready, edge, fill, width) => {
    const { root, card } = draw({ band, ready });
    const style = getComputedStyle(card);
    expect(style.borderRadius).toBe("10px");
    expect(style.borderTopWidth).toBe(width);
    for (const side of ["Top", "Right", "Bottom", "Left"] as const)
      expect(style[`border${side}Color`]).toBe(tokenColour(root, edge));
    const age = card.querySelector(".age")!;
    expect(age.textContent).toBe(ready ? "Ready 26 h 5 min" : "26 h 5 min");
    expect(getComputedStyle(age).backgroundColor).toBe(tokenColour(root, fill));
  },
);

it.each(["light", "dark"])(
  "draws an untimed held card with a legible dashed border (%s)",
  (theme) => {
    const { host, root, card } = draw({ held: true, band: null, ageFrom: null }, theme);
    const style = getComputedStyle(card);
    const line = tokenColour(root, "--wt-color-field-line");
    expect(style.borderTopWidth).toBe("2px");
    for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
      expect(style[`border${side}Style`]).toBe("dashed");
      expect(style[`border${side}Color`]).toBe(line);
    }
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(rgbContrast(line, getComputedStyle(host).backgroundColor)).toBeGreaterThanOrEqual(3);
    expect(card.querySelector(".age")).toBeNull();
  },
);

it("draws the heading’s divider right up to the card border", () => {
  const { card } = draw();
  const heading = card.querySelector(".ticket-head")!;
  const box = card.getBoundingClientRect();
  const divider = heading.getBoundingClientRect();
  expect(divider.left - box.left).toBeCloseTo(1);
  expect(box.right - divider.right).toBeCloseTo(1);
  expect(getComputedStyle(heading).paddingInlineStart).toBe("16px");
});

it("adds a divider only when the card has an action", () => {
  expect(draw({ actions: [nothing] }).card.querySelector("footer")).toBeNull();
  const footer = draw({ actions: [nothing, html`<button>Fire</button>`] }).card.querySelector(
    "footer",
  )!;
  expect(getComputedStyle(footer).borderTopWidth).toBe("1px");
  expect(footer.querySelector("button")!.textContent).toBe("Fire");
});

it("pulses the forgotten border at the configured speed and stops when reduced motion is enabled", async () => {
  await commands.emulateReducedMotion(false);
  const { host, root, card } = draw({ band: "forgotten", reducedMotion: undefined });
  expect(getComputedStyle(card).animationName).toBe("age-forgotten-flash");
  expect(getComputedStyle(card).animationDuration).toBe("1s");
  const [animation] = card.getAnimations();
  animation!.pause();
  animation!.currentTime = 500;
  const dim = tokenColour(root, "--wt-color-danger-pulse-dim");
  expect(getComputedStyle(card).borderTopColor).toBe(dim);
  expect(getComputedStyle(card).borderLeftColor).toBe(dim);
  host.style.setProperty("--wt-duration-pulse-fast", "3000ms");
  expect(getComputedStyle(card).animationDuration).toBe("3s");
  await commands.emulateReducedMotion(true);
  expect(getComputedStyle(card).animationName).toBe("none");
  expect(getComputedStyle(card).borderTopColor).toBe(tokenColour(root, "--wt-color-danger"));
});

it.each(["en-GB", "es-ES"])(
  "keeps the %s Counter title whole beside a long age or moves the age below",
  (locale) => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale(locale);
    const { host, card } = draw({
      orders: [{ orderNumber: 1, dining: "eat_in", counter: true, places: [] }],
    });
    host.style.width = "230px";
    const label = card.querySelector(".counter")!;
    const range = document.createRange();
    range.selectNodeContents(label);
    expect(range.getClientRects()).toHaveLength(1);
    const title = label.getBoundingClientRect();
    const age = card.querySelector(".age")!.getBoundingClientRect();
    expect(age.left >= title.right || age.top >= title.bottom).toBe(true);
    expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
  },
);

it("keeps a single name wider than the whole card inside it", () => {
  const { host, card } = draw({
    orders: [{ orderNumber: 1, dining: "eat_in", places: ["GardenTerraceOutside12"] }],
  });
  host.style.width = "230px";
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
});

it.each(["light", "dark"])(
  "wraps held answers before notes without a dish marker in %s",
  async (theme) => {
    const { host, card, root } = draw(
      {
        held: true,
        heldAllergies: [
          { who: "May", allergens: { milk: {}, eggs: {} } },
          { who: "A".repeat(90), allergens: { milk: {} } },
        ],
        notes: [html`<span>Note</span>`],
      },
      theme,
    );
    host.style.width = "230px";
    await document.fonts.ready;
    const band = card.querySelector(".table-allergy")!;
    expect(getComputedStyle(band).color).toBe(tokenColour(root, "--wt-color-danger"));
    expect(getComputedStyle(band).backgroundColor).toBe(
      tokenColour(root, "--wt-color-notice-danger-tint"),
    );
    expect.soft(band.textContent?.match(/Table allergy/g)).toHaveLength(1);
    expect.soft(getComputedStyle(band).borderBottomWidth).toBe("1px");
    expect(band.textContent).toContain("May: milk, eggs");
    expect(band.querySelectorAll("p")).toHaveLength(2);
    expect(band.scrollWidth).toBeLessThanOrEqual(band.clientWidth);
    expect(band.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      card.querySelector(".ticket-notes")!.getBoundingClientRect().top,
    );
    expect(card.querySelector("[data-allergy-marker]")).toBeNull();
  },
);
