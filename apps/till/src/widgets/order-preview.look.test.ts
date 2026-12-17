import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "../screens/till-counter-floor.js";
import type { TillCounterFloor } from "../screens/till-counter-floor.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";

afterEach(cleanupWidgets);
const items = [
  {
    lineId: "dish",
    name: "Roasted pumpkin soup (Large portion)",
    quantity: "2.000",
    note: "No salt. Serve the cheese separately on a small plate, please.",
    extras: [
      {
        lineId: "extra",
        name: "Mature farmhouse sheep cheese",
        quantity: "0.750",
        unitName: { en: "kg", es: "kg" },
      },
    ],
  },
  { lineId: "plain", name: "Mineral water", quantity: "2.000", note: null, extras: [] },
  { lineId: "blank", name: "Pan", quantity: "1.000", note: "", extras: [] },
];
const waiting: CounterWaitingOrder = {
  items,
  id: "sent",
  orderNumber: 42,
  label: "Alex Morgan Smith Jones — covered garden terrace dining area",
  status: "settled",
  closedDeferred: true,
  total: "18.50",
  counts: { ordered: 4, unsent: 0, held: 0, waiting: 0, ready: 4 },
  openedAt: "2026-10-19T10:00:00.000Z",
  settledAt: "2026-10-19T10:02:00.000Z",
  readyAt: "2026-10-19T10:03:00.000Z",
  zoneId: "zone-counter",
  collectedAt: null,
  canHandOver: true,
  serviceMode: null,
  movableDishes: [],
};

describe.each(["en-GB", "es-ES"])("A738 native previews %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([390, 1280])("A738 preview bounds accessibility and LOOK at %i", async (width) => {
      const before = { width: innerWidth, height: innerHeight, locale: currentLocale() };
      await page.viewport(width, 844);
      setLocale(locale);
      try {
        expect(innerWidth).toBe(width);
        const { el, host } = await mountWidget<TillCounterFloor>(
          "till-counter-floor",
          {
            zoneId: "zone-counter",
            waiting: [
              waiting,
              {
                ...waiting,
                id: "empty",
                orderNumber: 43,
                items: [],
                label: null,
                counts: { ordered: 0, unsent: 0, held: 0, waiting: 0, ready: 0 },
                readyAt: null,
                canHandOver: false,
              },
            ],
          },
          theme,
        );
        const row = el.shadowRoot!.querySelector('till-counter-waiting[slot="sent"]')!;
        const summary = row.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
        await userEvent.click(summary);
        expect(summary.getAttribute("aria-expanded")).toBe("true");
        const preview = row.shadowRoot!.querySelector<HTMLElement>(".order-preview")!;
        expect(preview.checkVisibility()).toBe(true);
        expect(preview.querySelectorAll(".preview-note")).toHaveLength(1);
        expect(preview.querySelectorAll("[data-preview-dish]")).toHaveLength(3);
        const extras = preview.querySelectorAll<HTMLElement>("[data-preview-extra]");
        expect(extras).toHaveLength(1);
        const extra = extras[0]!;
        const dishName = preview.querySelector<HTMLElement>(".preview-quantity")!;
        expect.soft(getComputedStyle(extra).listStyleType).toBe("none");
        expect
          .soft(parseFloat(getComputedStyle(extra).fontSize))
          .toBeLessThan(parseFloat(getComputedStyle(dishName).fontSize));
        expect.soft(getComputedStyle(extra).color).not.toBe(getComputedStyle(dishName).color);
        expect(
          [...preview.querySelectorAll(".preview-quantity")].map((quantity) =>
            quantity.textContent!.trim(),
          ),
        ).toEqual([
          "Roasted pumpkin soup (Large portion)\u00a0×\u00a02",
          "Mineral water\u00a0×\u00a02",
          "Pan",
        ]);
        expect(extra.textContent?.trim()).toBe(
          `+ Mature farmhouse sheep cheese\u00a0${locale === "es-ES" ? "0,375" : "0.375"}\u00a0kg`,
        );
        expect(summary.getBoundingClientRect().height).toBeGreaterThanOrEqual(
          parseFloat(getComputedStyle(row).getPropertyValue("--wt-tap-min")),
        );
        expect(preview.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
        await expectNoA11yViolations(host);

        await page.screenshot({
          path: `__screenshots__/a738-previews/${locale}-${theme}-${width}.png`,
        });

        const empty = el.shadowRoot!.querySelector('till-counter-waiting[slot="empty"]')!;
        const emptySummary = empty.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
        await userEvent.click(emptySummary);
        expect(emptySummary.getAttribute("aria-expanded")).toBe("true");
        expect(empty.shadowRoot!.querySelector(".order-preview")!.textContent!.trim()).toBe("");
        await expectNoA11yViolations(host);
      } finally {
        setLocale(before.locale);
        await page.viewport(before.width, before.height);
      }
    });
  });
});
