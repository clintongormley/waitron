import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { guestBillLabelsFor } from "@waitron/country-packs";
import type { TabLine } from "../api/kitchen-api.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { guestBillView, type GuestBillSource } from "../state/guest-bill.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./guest-bill.js";
import type { TillGuestBill } from "./guest-bill.js";

const originalLocale = currentLocale();

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const burger: TabLine = {
  customerName: "Beef burger",
  name: "Burg. beef",
  id: "b1",
  lineNo: 1,
  stationId: null,
  changesAfterSending: null,
  movable: true,
  productId: "burger",
  parentProductId: null,
  parentLineNo: null,
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "14.50",
  servedAt: null,
  courseId: null,
  sentAt: null,
  firedAt: null,
  state: null,
  groupId: null,
  note: null,
  listId: null,
  menuItemId: null,
  portion: true,
};

const source: GuestBillSource = {
  lines: [burger],
  discounts: [
    {
      id: "d1",
      lines: [{ lineId: "b1", takes: "1.45" }],
      target: { kind: "line", lineId: "b1" },
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      takes: "1.45",
      holds: "yes",
      origin: "given",
      reasonName: "Regular",
    },
  ],
  receiptTradingName: "Casa Delgado",
  legalName: "Delgado e Hijos SL",
  table: "4",
  shownAt: "2026-11-26T20:58:00.000Z",
  languages: ["es-ES", "en-GB"],
  language: "es-ES",
  total: null,
};
const view = guestBillView(source);
/** Enough dishes to make the bill scroll on a phone. */
const long = guestBillView({
  ...source,
  lines: Array.from({ length: 30 }, (_, i) => ({
    ...burger,
    id: `b${i}`,
    lineNo: i + 1,
    productId: `dish-${i}`,
    customerName: `Dish ${i + 1}`,
  })),
});

describe.each(["light", "dark"] as const)("till-guest-bill a11y (%s theme)", (theme) => {
  it("has no violations on a bill that scrolls on a phone", async () => {
    await page.viewport(390, 844);
    try {
      const { el, host } = await mountWidget<TillGuestBill>(
        "till-guest-bill",
        { view: long },
        theme,
      );
      host.style.blockSize = "844px";
      await el.updateComplete;
      const body = el
        .shadowRoot!.querySelector("wt-full-screen-panel")!
        .shadowRoot!.querySelector<HTMLElement>(".body")!;
      await expect.poll(() => body.scrollHeight > body.clientHeight).toBe(true);
      await expect
        .poll(() => body.getAttribute("aria-label"))
        .toBe(guestBillLabelsFor("es-ES").heading);
      await expectNoA11yViolations(host);
      el.view = { ...long, total: "433.55" };
      el.tipOffered = true;
      await el.updateComplete;
      inner(el, "[data-guest-leave-tip]").click();
      await el.updateComplete;
      await expect
        .poll(() => el.shadowRoot!.querySelector<HTMLElement>(".dishes")?.tabIndex)
        .toBe(0);
      await expectNoA11yViolations(host);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("has no violations, marks the guest's part with the guest's language, and each language's name with its own", async () => {
    const { el, host } = await mountWidget<TillGuestBill>("till-guest-bill", { view }, theme);
    await expectNoA11yViolations(host);
    const pill = 'wt-row-actions[data-sheet="guest-language"]';
    const guest = [...el.shadowRoot!.querySelectorAll("[lang]")]
      .filter((node) => !node.closest(pill))
      .map((node) => node.getAttribute("lang"));
    expect(guest.length).toBeGreaterThanOrEqual(3);
    expect(new Set(guest)).toEqual(new Set(["es-ES"]));
    const chip = el.shadowRoot!.querySelector(pill)!;
    expect(chip.querySelector('[slot="trigger"]')!.getAttribute("lang")).toBe("es-ES");
    expect(
      [...chip.querySelectorAll<HTMLElement>("[data-choice]")].map((choice) => [
        choice.dataset.choice,
        choice.querySelector("[lang]")?.getAttribute("lang"),
      ]),
    ).toEqual([
      ["es-ES", "es-ES"],
      ["en-GB", "en-GB"],
    ]);
  });
});

it("gives the pill and Done tap boxes at least 44 px tall", async () => {
  const { el } = await mountWidget<TillGuestBill>("till-guest-bill", { view });
  const chip = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    'wt-row-actions[data-sheet="guest-language"]',
  )!;
  await chip.updateComplete;
  const pill = chip.shadowRoot!.querySelector<HTMLElement>('button[part="trigger"]')!;
  const done = el
    .shadowRoot!.querySelector<HTMLElement>("[data-guest-done]")!
    .shadowRoot!.querySelector("button")!;
  for (const button of [pill, done])
    expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
});

it("gives each choice in the open language menu at least the tap height, and ticks only the chosen one", async () => {
  const { el } = await mountWidget<TillGuestBill>("till-guest-bill", { view });
  const chip = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    'wt-row-actions[data-sheet="guest-language"]',
  )!;
  await chip.updateComplete;
  chip.shadowRoot!.querySelector<HTMLElement>('button[part="trigger"]')!.click();
  await expect
    .poll(() => chip.shadowRoot!.querySelector("[popover]")!.matches(":popover-open"))
    .toBe(true);
  const tapMin = parseFloat(getComputedStyle(el).getPropertyValue("--wt-tap-min"));
  expect(tapMin).toBeGreaterThan(0);
  const options = [...chip.querySelectorAll<HTMLElement>("[data-row-choice]")];
  expect(options).toHaveLength(2);
  for (const option of options)
    expect(option.getBoundingClientRect().height).toBeGreaterThanOrEqual(tapMin);
  const ticks = options.filter(
    (option) =>
      getComputedStyle(option.querySelector("[data-row-check]")!).visibility !== "hidden" &&
      getComputedStyle(option.querySelector("[data-row-check]")!).display !== "none",
  );
  expect(ticks.map((option) => option.dataset.choice)).toEqual(["es-ES"]);
});

describe.each(["light", "dark"] as const)("till-guest-bill's tip a11y (%s theme)", (theme) => {
  it("has no violations on the tip step and exposes each rate as an action", async () => {
    const { el, host } = await mountWidget<TillGuestBill>(
      "till-guest-bill",
      { view: guestBillView({ ...source, total: "73.20" }), tipOffered: true },
      theme,
    );
    await expectNoA11yViolations(host);
    inner(el, "[data-guest-leave-tip]").click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
    const pressed = [...el.shadowRoot!.querySelectorAll("[data-guest-tip]")].map((tile) =>
      tile.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed"),
    );
    expect(pressed).toEqual([null, null, null]);
  });
});

function inner(el: TillGuestBill, selector: string): HTMLButtonElement {
  return el.shadowRoot!.querySelector(selector)!.shadowRoot!.querySelector("button")!;
}

it("gives every control on the tip's step at least 44 px tall", async () => {
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillGuestBill>("till-guest-bill", {
      view: guestBillView({ ...source, total: "73.20" }),
      tipOffered: true,
    });
    const step1 = ["[data-guest-leave-tip]", "[data-guest-done]"];
    for (const selector of step1)
      expect(inner(el, selector).getBoundingClientRect().height, selector).toBeGreaterThanOrEqual(
        44,
      );
    inner(el, "[data-guest-leave-tip]").click();
    await el.updateComplete;
    const chip = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      'wt-row-actions[data-sheet="guest-language"]',
    )!;
    await chip.updateComplete;
    const controls = [
      chip.shadowRoot!.querySelector<HTMLElement>('button[part="trigger"]')!,
      ...["5", "10", "15"].map((percent) => inner(el, `[data-guest-tip="${percent}"]`)),
      inner(el, "[data-guest-custom]"),
      inner(el, "[data-guest-done]"),
    ];
    expect(controls).toHaveLength(6);
    for (const control of controls)
      expect(control.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  } finally {
    await page.viewport(1280, 900);
  }
});

describe.each(["light", "dark"] as const)(
  "till-guest-bill's custom amount a11y (%s theme)",
  (theme) => {
    it("has no violations on step 3, empty and with a total above the bill typed", async () => {
      const { el, host } = await mountWidget<TillGuestBill>(
        "till-guest-bill",
        { view: guestBillView({ ...source, total: "73.20" }), tipOffered: true },
        theme,
      );
      inner(el, "[data-guest-leave-tip]").click();
      el.customStep = true;
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-numeric-pad")).not.toBeNull();
      await expectNoA11yViolations(host);
      for (const key of "80") {
        const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
        pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
        await el.updateComplete;
      }
      expect(inner(el, "[data-guest-tip-done]").disabled).toBe(false);
      await expectNoA11yViolations(host);
    });
  },
);

it("gives every control on the custom amount's step at least 44 px tall", async () => {
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillGuestBill>("till-guest-bill", {
      view: guestBillView({ ...source, total: "73.20" }),
      tipOffered: true,
    });
    inner(el, "[data-guest-leave-tip]").click();
    await el.updateComplete;
    expect(inner(el, "[data-guest-custom]").getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44,
    );
    el.customStep = true;
    await el.updateComplete;
    const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
    await pad.updateComplete;
    const keys = [...pad.shadowRoot!.querySelectorAll<HTMLElement>("[data-key]")].map((key) =>
      key.shadowRoot!.querySelector("button")!,
    );
    const field = el
      .shadowRoot!.querySelector("wt-price-input")!
      .shadowRoot!.querySelector("input")!;
    const controls = [
      field,
      ...keys,
      inner(el, "[data-guest-tip-done]"),
      inner(el, "[data-guest-custom-back]"),
    ];
    expect(controls).toHaveLength(15);
    for (const control of controls)
      expect(control.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  } finally {
    await page.viewport(1280, 900);
  }
});

const share = { amount: "24.44", guest: 1, guests: 3, opens: null };
const splitBill = guestBillView({ ...source, total: "73.30" });

describe.each(["light", "dark"] as const)("a guest's share a11y (%s theme)", (theme) => {
  it.each([
    ["nothing chosen", null, [null, null, null, null]],
    ["10% chosen", { percent: 10 }, [null, "true", null, null]],
    ["a typed tip chosen", { tip: "2.24" }, [null, null, null, "true"]],
  ] as const)(
    "has no violations with %s, the chosen tile reading as pressed",
    async (_, opens, pressed) => {
      const { el, host } = await mountWidget<TillGuestBill>(
        "till-guest-bill",
        { view: splitBill, share: { ...share, opens, changes: opens !== null } },
        theme,
      );
      await expectNoA11yViolations(host);
      if (opens === null) {
        inner(el, "[data-guest-leave-tip]").click();
        await el.updateComplete;
        await expectNoA11yViolations(host);
      }
      expect(
        ["[data-guest-tip='5']", "[data-guest-tip='10']", "[data-guest-tip='15']"]
          .concat("[data-guest-custom]")
          .map((tile) => inner(el, tile).getAttribute("aria-pressed")),
      ).toEqual(pressed);
    },
  );

  it("has no violations while the share is unknown, and on its custom amount below the share", async () => {
    const { el, host } = await mountWidget<TillGuestBill>(
      "till-guest-bill",
      { view: splitBill, share: { ...share, amount: null } },
      theme,
    );
    await expectNoA11yViolations(host);
    el.share = share;
    el.customStep = true;
    await el.updateComplete;
    el.shadowRoot!.querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>('[data-key="5"]')!
      .click();
    await el.updateComplete;
    inner(el, "[data-guest-tip-done]").click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-price-input")!.error).not.toBe("");
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)(
  "the dishes one guest pays for a11y (%s theme)",
  (theme) => {
    it.each([
      ["nothing chosen", null],
      ["an agreed part of a typed tip", { tip: "1.62" }],
    ] as const)("has no violations with %s", async (_, opens) => {
      const { el, host } = await mountWidget<TillGuestBill>(
        "till-guest-bill",
        { view: splitBill, share: { amount: "17.70", items: true, opens } },
        theme,
      );
      if (opens === null) {
        await expectNoA11yViolations(host);
        inner(el, "[data-guest-leave-tip]").click();
        await el.updateComplete;
      }
      expect(el.shadowRoot!.querySelector("[data-guest-share-step]")).not.toBeNull();
      await expectNoA11yViolations(host);
    });
  },
);

it.each([
  [390, 844],
  [360, 640],
  [844, 390],
])("gives every control on a guest's share at least 44 px tall at %i×%i", async (...size) => {
  await page.viewport(...size);
  try {
    const { el } = await mountWidget<TillGuestBill>("till-guest-bill", { view: splitBill, share });
    const chip = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      'wt-row-actions[data-sheet="guest-language"]',
    )!;
    await chip.updateComplete;
    const ask = inner(el, "[data-guest-leave-tip]");
    expect(ask.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    ask.click();
    await el.updateComplete;
    const tiles = [...el.shadowRoot!.querySelectorAll("wt-choice-tile")];
    expect(tiles).toHaveLength(4);
    const controls = [
      chip.shadowRoot!.querySelector<HTMLElement>('button[part="trigger"]')!,
      ...tiles.map((tile) => tile.shadowRoot!.querySelector("button")!),
      inner(el, "[data-guest-done]"),
    ];
    for (const control of controls)
      expect(control.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  } finally {
    await page.viewport(1280, 900);
  }
});
