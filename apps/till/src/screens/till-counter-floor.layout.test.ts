import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import type { LitElement } from "lit";
import {
  cleanupWidgets,
  drawnLines,
  drawnRange,
  linesOf,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  placeGlyphsFractionally,
  resetPage,
  servedMenus,
  tokenLength,
  usePhoneFont,
} from "../widgets/test-helpers.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import type { TillCounterFloor } from "./till-counter-floor.js";
import type { TillHeldOrders } from "../widgets/held-orders.js";
import "./till-counter-screen.js";

const originalLocale = currentLocale();

let phoneFont: FontFace;
beforeAll(async () => {
  phoneFont = await loadPhoneFont();
});
afterAll(() => {
  document.fonts.delete(phoneFont);
});
afterEach(async () => {
  cleanupWidgets();
  setLocale(originalLocale);
  await resetPage();
});

const paidNotHandedOver: CounterWaitingOrder = {
  items: [{ lineId: "line-1", name: "Croquetas", quantity: "2", note: null, extras: [] }],
  id: "waiting-436",
  orderNumber: 436,
  label: null,
  status: "settled",
  openedAt: "2026-12-05T10:00:00.000Z",
  settledAt: "2026-12-05T10:01:00.000Z",
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "7.80",
  counts: { ordered: 2, unsent: 0, held: 0, waiting: 2, ready: 0 },
  canHandOver: true,
  serviceMode: null,
  movableDishes: [{ lineId: "line-1", stationId: "kitchen" }],
};

it.each([390, 1024])("keeps New order at the Counter's foot at %s px", async (width) => {
  await pageAt(width, 768);
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [paidNotHandedOver],
  });
  el.style.blockSize = "600px";
  const groups = el.shadowRoot!.querySelector("till-counter-sections")!;
  await groups.updateComplete;
  const sections = [...groups.shadowRoot!.querySelectorAll("section")];
  const visible = sections.filter((section) => section.checkVisibility());
  expect(visible.map((section) => section.getAttribute("aria-labelledby"))).toEqual(
    width === 390 ? ["preparing"] : ["ready", "preparing", "parked"],
  );
  const rects = visible.map((section) => section.getBoundingClientRect());
  if (width === 1024) {
    expect(rects.map(({ top }) => top)).toEqual(rects.map(() => rects[0]!.top));
    for (const rect of rects) expect(rect.width).toBeCloseTo(rects[0]!.width, 0);
  }
  const sectionBounds = el.shadowRoot!.querySelector(".sections")!.getBoundingClientRect();
  const foot = el.shadowRoot!.querySelector(".new-order")!.getBoundingClientRect();
  const footButton = el.shadowRoot!.querySelector<LitElement>(".new-order wt-button")!;
  const list = el.shadowRoot!.querySelector("till-counter-waiting")!;
  await footButton.updateComplete;
  await list.updateComplete;
  const control = footButton.shadowRoot!.querySelector("button")!;
  const button = control.getBoundingClientRect();
  const row = list.shadowRoot!.querySelector(".order")!;
  expect.soft(button.height).toBe(52);
  expect.soft(getComputedStyle(control).fontSize).toBe("16px");
  expect.soft(row.getBoundingClientRect().height).toBe(64);
  expect.soft(getComputedStyle(row.querySelector(".number")!).fontSize).toBe("16px");
  expect
    .soft(groups.shadowRoot!.querySelector("#preparing")!.getBoundingClientRect().height)
    .toBe(48);
  expect(foot.top).toBeGreaterThanOrEqual(sectionBounds.bottom - 0.5);
  expect(foot.bottom).toBeCloseTo(el.getBoundingClientRect().bottom, 0);
  if (width === 390) {
    expect(button.width).toBeGreaterThan(foot.width - 40);
  } else {
    expect(button.left).toBeGreaterThan(foot.left + foot.width / 2);
  }
});

it("opens a paid order from the row space beside its amount", async () => {
  await pageAt(390, 844);
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [paidNotHandedOver],
  });
  const list = el.shadowRoot!.querySelector("till-counter-waiting")!;
  await list.updateComplete;
  const row = list.shadowRoot!.querySelector(".order")!;
  const opened: unknown[] = [];
  el.addEventListener("open-paid-order", (event) => opened.push((event as CustomEvent).detail));
  const bounds = row.getBoundingClientRect();
  await userEvent.click(row, { position: { x: bounds.width - 6, y: 3 } });
  expect(opened).toEqual([{ id: paidNotHandedOver.id }]);
});

it("keeps the amount and elapsed time inside the phone list when the dishes and name are long", async () => {
  await pageAt(390, 844);
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [
      {
        ...paidNotHandedOver,
        closedDeferred: true,
        label: "Alex Morgan Smith Jones, covered garden terrace",
        items: [
          {
            lineId: "one",
            name: "Seasonal roasted vegetables and garden herbs with pumpkin soup",
            quantity: "4",
            note: null,
            extras: [],
          },
        ],
        total: "125.95",
        sentAt: new Date(Date.now() - 150_000).toISOString(),
      },
    ],
  });
  const list = el.shadowRoot!.querySelector("till-counter-waiting")!;
  await list.updateComplete;
  const row = list.shadowRoot!.querySelector(".order")!;
  const summary = row.querySelector<HTMLButtonElement>(".summary")!;
  const dish = summary.querySelector(".dishes")!;
  expect(dish.scrollWidth).toBeGreaterThan(dish.clientWidth);
  const minutes = summary.querySelector(".minutes")!;
  expect(minutes.textContent).toBe("2 min");
  expect(minutes.getBoundingClientRect().right).toBeLessThan(
    summary.getBoundingClientRect().right + 0.5,
  );
  const amount = row.querySelector(".meta")!;
  expect(amount.textContent).toContain("€125.95");
  expect(amount.getBoundingClientRect().right).toBeLessThanOrEqual(
    el.getBoundingClientRect().right,
  );
  await userEvent.click(summary);
  await list.updateComplete;
  expect(summary.querySelector(".dishes")).toBeNull();
  expect(summary.querySelector(".elapsed")?.textContent).toBe("not paid · 2 min");
  expect(row.querySelector(".meta")?.textContent).toContain("€125.95");
});

it("keeps former order numbers away from the move and Pay controls in a till column", async () => {
  await pageAt(1024, 768);
  const moved = {
    ...paidNotHandedOver,
    label: "Julia",
    formerNumbers: [412, 420, 425],
    partyId: null,
    billNumber: null,
    billName: null,
    signals: [],
    outstanding: "1234.50",
    hasPayments: false,
    sentAt: "2026-12-05T10:01:00.000Z",
    readyAt: "2026-12-05T10:02:00.000Z",
    counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 2 },
  };
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    parked: [moved],
  });
  const list = el.shadowRoot!.querySelector("till-held-orders")!;
  await list.updateComplete;
  const row = list.shadowRoot!;
  const former = row.querySelector(".was")!.getBoundingClientRect();
  const name = row.querySelector(".order-name")!.getBoundingClientRect();
  const move = row.querySelector("wt-row-actions")!.getBoundingClientRect();
  expect.soft(former.right).toBeLessThanOrEqual(move.left);
  expect.soft(name.width).toBeGreaterThan(0);
  expect(name.right).toBeLessThanOrEqual(move.left);
});

it.each(["en-GB", "es-ES"])(
  "on a 390 px phone in %s, a deferred Counter order's three buttons sit in one row",
  async (locale) => {
    setLocale(locale);
    await pageAt(390, 844);
    const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
      store: new WorkingOrderStore(),
      products: [],
      menus: servedMenus([{ id: "lunch", name: "Lunch", isDefault: true, versionId: "v1" }], []),
      counterFloor: true,
      selectedServiceZoneId: "zone-counter",
      counterWaiting: [{ ...paidNotHandedOver, closedDeferred: true }],
      canEditKitchenNote: true,
      canMoveStation: true,
    });
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    const floor = el.shadowRoot!.querySelector<LitElement>("till-counter-floor")!;
    await floor.updateComplete;
    const list = floor.shadowRoot!.querySelector<LitElement>("till-counter-waiting")!;
    await list.updateComplete;
    await userEvent.click(list.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!);
    await list.updateComplete;
    const buttons = [
      ...list.shadowRoot!.querySelectorAll<LitElement>(".order-preview .controls wt-button"),
    ];
    expect(buttons.map((button) => button.textContent!.trim())).toHaveLength(3);
    placeGlyphsFractionally(list.shadowRoot!);
    for (const button of buttons) {
      await button.updateComplete;
      placeGlyphsFractionally(button.shadowRoot!);
    }
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(getComputedStyle(buttons[0]!).fontFamily).toBe(PHONE_FONT);
    const rects = buttons.map((button) => button.getBoundingClientRect());
    expect(
      rects.map((rect) => Math.round(rect.top)),
      buttons.map((button) => button.textContent!.trim()).join(" | "),
    ).toEqual(rects.map(() => Math.round(rects[0]!.top)));
    for (const rect of rects) expect(rect.right).toBeLessThanOrEqual(390);
  },
);

it("on a 390 px phone, a deferred Counter order's items start on its 16 px text column and its highlight covers them", async () => {
  await pageAt(390, 844);
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store: new WorkingOrderStore(),
    products: [],
    menus: servedMenus([{ id: "lunch", name: "Lunch", isDefault: true, versionId: "v1" }], []),
    counterFloor: true,
    selectedServiceZoneId: "zone-counter",
    counterWaiting: [
      { ...paidNotHandedOver, closedDeferred: true },
      { ...paidNotHandedOver, id: "waiting-437", orderNumber: 437 },
    ],
    canEditKitchenNote: true,
    canMoveStation: true,
  });
  const floor = el.shadowRoot!.querySelector<LitElement>("till-counter-floor")!;
  await floor.updateComplete;
  const lists = [...floor.shadowRoot!.querySelectorAll<LitElement>("till-counter-waiting")];
  await Promise.all(lists.map((list) => list.updateComplete));
  const [opened, closed] = lists.map((list) =>
    list.shadowRoot!.querySelector<HTMLElement>(".order")!,
  );
  await userEvent.click(opened!.querySelector<HTMLButtonElement>("button.summary")!);
  await lists[0]!.updateComplete;
  await userEvent.unhover(opened!);

  const item = opened!.querySelector<HTMLElement>(".order-preview li")!;
  const number = opened!.querySelector<HTMLElement>(".number")!;
  expect(getComputedStyle(item).listStyleType).toBe("none");
  expect(item.getBoundingClientRect().left).toBeCloseTo(number.getBoundingClientRect().left, 0);
  expect(number.getBoundingClientRect().left - opened!.getBoundingClientRect().left).toBeCloseTo(
    16,
    0,
  );
  const lifted = getComputedStyle(opened!).getPropertyValue("--wt-color-surface-lifted").trim();
  const probe = document.createElement("div");
  probe.style.background = lifted;
  document.body.append(probe);
  const liftedColour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  expect(getComputedStyle(opened!).backgroundColor).toBe(liftedColour);
  expect(getComputedStyle(closed!).backgroundColor).not.toBe(liftedColour);
});

/** The room the dishes keep beside the words, read from the tokens the row's style adds up. */
const dishesMinimum = (row: HTMLElement) => {
  const root = row.getRootNode() as ShadowRoot;
  return tokenLength(root, "--wt-space-5") + tokenLength(root, "--wt-space-1");
};

const LATE_WORD: Record<string, string> = { "en-GB": "Forgotten", "es-ES": "Olvidado" };

/** An unpaid order of four dishes sent 1 h 23 min ago, forgotten since 1 h ago unless `plain`. */
function unpaidOrder(id: string, plain = false) {
  const now = Date.now();
  return {
    ...paidNotHandedOver,
    id,
    items: ["Bacalao", "Ensalada", "Croquetas", "Patatas bravas"].map((name, index) => ({
      lineId: `line-${index}`,
      name,
      quantity: "1",
      note: null,
      extras: [],
    })),
    partyId: null,
    billNumber: null,
    billName: null,
    signals: [],
    outstanding: "14.90",
    hasPayments: false,
    total: "14.90",
    sentAt: new Date(now - 83 * 60_000).toISOString(),
    readyAt: null,
    ...(plain
      ? {}
      : {
          preparationTiming: {
            overdueAt: now - 70 * 60_000,
            forgottenAt: now - 60 * 60_000,
            forgottenStationName: "Bar",
          },
        }),
  };
}

function expectNoLineStartsWithADot(row: HTMLElement, where = ""): void {
  const firsts = drawnLines(row.querySelector(".state")!).map((line) => line[0]);
  expect(firsts, `${where}no line starts with a dot`).not.toContain("·");
}

/**
 * The design review's rule for an order's line: the dishes shorten first, down to `minimum`; each
 * of `words` is drawn whole on one line, clear of the ⋮ and the amount; and no line starts with a
 * dot.
 */
function expectLineRule(row: HTMLElement, words: string[], minimum: number, where = ""): void {
  const state = row.querySelector<HTMLElement>(".state")!;
  const menu = row.querySelector("wt-row-actions")!.getBoundingClientRect();
  const amount = row.querySelector(".meta")!.getBoundingClientRect();
  const edge = Math.min(menu.left, amount.left, state.getBoundingClientRect().right + 0.5);
  for (const text of words) {
    const range = drawnRange(state, text);
    expect(linesOf(range), `${where}"${text}" on one line`).toBe(1);
    expect(
      range.getBoundingClientRect().right,
      `${where}"${text}" clear of ⋮ and the amount`,
    ).toBeLessThanOrEqual(edge);
  }
  expectNoLineStartsWithADot(row, where);
  expect(
    row.querySelector(".dishes")!.getBoundingClientRect().width,
    `${where}the dishes keep their minimum`,
  ).toBeGreaterThanOrEqual(minimum - 0.5);
}

/** How many lines the order's dishes and words take in `row`. */
const lineCount = (row: HTMLElement) => drawnLines(row.querySelector(".state")!).length;

describe.each([100, 130])("with text at %i per cent", (scale) => {
  it.each(
    [390, 1024].flatMap((width) => ["en-GB", "es-ES"].map((locale) => [width, locale] as const)),
  )(
    "at %s px in %s, an unpaid order forgotten for over an hour shortens its dishes and keeps its words clear of ⋮ and the amount",
    async (width, locale) => {
      setLocale(locale);
      await pageAt(width, 768, scale);
      await usePhoneFont();
      const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
        zoneId: "zone-counter",
        parked: [
          unpaidOrder("unpaid"),
          unpaidOrder("plain", true),
          { ...unpaidOrder("short", true), items: [unpaidOrder("short").items[0]!] },
        ],
      });
      const lists = [...el.shadowRoot!.querySelectorAll("till-held-orders")];
      await Promise.all(lists.map((list) => list.updateComplete));
      await document.fonts.ready;
      const rowOf = (id: string) =>
        lists
          .map((list) =>
            list.shadowRoot!.querySelector<HTMLElement>(`[data-waiting-order="${id}"]`),
          )
          .find((found) => found !== null)!;
      const row = rowOf("unpaid");
      expect(getComputedStyle(row).fontFamily).toBe(PHONE_FONT);
      const unpaidWord = t("counter.floor_not_paid");
      expect(row.querySelector(".lateness")!.textContent).toBe(`${LATE_WORD[locale]} 1 h 23 min`);
      const dishes = row.querySelector(".dishes")!;
      expect(dishes.scrollWidth).toBeGreaterThan(dishes.clientWidth);
      const minimum = dishesMinimum(row);
      expectLineRule(row, [unpaidWord, LATE_WORD[locale]!, "1 h 23 min"], minimum);
      expectLineRule(rowOf("plain"), [unpaidWord, "1 h 23 min"], minimum);

      const lineHeight = row.querySelector(".lateness")!.getBoundingClientRect().height;
      const shortRow = rowOf("short");
      const amountDrop =
        row.querySelector(".meta")!.getBoundingClientRect().top -
        row.getBoundingClientRect().top -
        (shortRow.querySelector(".meta")!.getBoundingClientRect().top -
          shortRow.getBoundingClientRect().top);
      expect(amountDrop).toBeLessThanOrEqual(((lineCount(row) - 1) * lineHeight) / 2 + 0.5);
    },
  );

  it.each(["en-GB", "es-ES"])(
    "in %s, at every list width from 300 to 480 px, an unpaid order's line keeps the review's rule, and from 200 px no line starts with a dot",
    async (locale) => {
      setLocale(locale);
      await pageAt(1024, 768, scale);
      await usePhoneFont();
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [unpaidOrder("unpaid"), unpaidOrder("plain", true)],
        now: Date.now(),
      });
      await document.fonts.ready;
      const row = (id: string) =>
        el.shadowRoot!.querySelector<HTMLElement>(`[data-waiting-order="${id}"]`)!;
      expect(getComputedStyle(row("unpaid")).fontFamily).toBe(PHONE_FONT);
      const unpaidWord = t("counter.floor_not_paid");
      const minimum = dishesMinimum(row("unpaid"));
      const plainState = () => row("plain").querySelector(".state")!;
      const lateWords = `${LATE_WORD[locale]} 1 h 23 min`;
      const lateState = () => row("unpaid").querySelector(".state")!;
      el.style.inlineSize = "800px";
      const plainWords =
        drawnRange(plainState(), "1 h 23 min").getBoundingClientRect().right -
        row("plain").querySelector(".dishes")!.getBoundingClientRect().right;
      const lateWordsWidth = drawnRange(lateState(), lateWords).getBoundingClientRect().width;
      const linesSeen = new Set<number>();
      for (let width = 200; width <= 480; width += 1) {
        el.style.inlineSize = `${width}px`;
        expectNoLineStartsWithADot(row("unpaid"), `${width} px: `);
        expectNoLineStartsWithADot(row("plain"), `${width} px, plain: `);
        if (width < 300) continue;
        expectLineRule(
          row("unpaid"),
          [unpaidWord, LATE_WORD[locale]!, "1 h 23 min"],
          minimum,
          `${width} px: `,
        );
        expectLineRule(row("plain"), [unpaidWord, "1 h 23 min"], minimum, `${width} px, plain: `);
        if (lateState().getBoundingClientRect().width > lateWordsWidth + 1)
          expect(
            linesOf(drawnRange(lateState(), lateWords)),
            `${width} px: "${lateWords}" on one line where a line holds it`,
          ).toBe(1);
        const room = plainState().getBoundingClientRect().width - plainWords;
        if (Math.abs(room - minimum) > 1)
          expect(lineCount(row("plain")), `${width} px: the plain row's lines`).toBe(
            room > minimum ? 1 : 2,
          );
        linesSeen.add(lineCount(row("unpaid")));
      }
      expect([...linesSeen], "the sweep reaches one line and two").toEqual(
        expect.arrayContaining([1, 2]),
      );
    },
  );
});
