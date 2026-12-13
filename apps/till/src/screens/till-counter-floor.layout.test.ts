import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { currentLocale, setLocale } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import type { LitElement } from "lit";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  placeGlyphsFractionally,
  resetPage,
  servedMenus,
} from "../widgets/test-helpers.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import type { TillCounterFloor } from "./till-counter-floor.js";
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
  const bounds = row.getBoundingClientRect();
  await userEvent.click(row, { position: { x: bounds.width - 6, y: 3 } });
  expect(row.querySelector(".order-preview")!.checkVisibility()).toBe(true);
});

it("keeps the amount and elapsed time inside the phone list when the dishes and name are long", async () => {
  await pageAt(390, 844);
  const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
    zoneId: "zone-counter",
    waiting: [
      {
        ...paidNotHandedOver,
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
  const elapsed = summary.querySelector(".elapsed")!;
  expect(elapsed.textContent).toContain("2 min");
  expect(elapsed.getBoundingClientRect().right).toBeLessThan(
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
  expect(summary.querySelector(".elapsed")?.textContent).toBe("2 min");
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
  "on a 390 px phone in %s, an opened Counter order's three buttons sit in one row",
  async (locale) => {
    setLocale(locale);
    await pageAt(390, 844);
    const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
      store: new WorkingOrderStore(),
      products: [],
      menus: servedMenus([{ id: "lunch", name: "Lunch", isDefault: true, versionId: "v1" }], []),
      counterFloor: true,
      selectedServiceZoneId: "zone-counter",
      counterWaiting: [paidNotHandedOver],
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

it("on a 390 px phone, an opened Counter order's items start on its 16 px text column and its highlight covers them", async () => {
  await pageAt(390, 844);
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store: new WorkingOrderStore(),
    products: [],
    menus: servedMenus([{ id: "lunch", name: "Lunch", isDefault: true, versionId: "v1" }], []),
    counterFloor: true,
    selectedServiceZoneId: "zone-counter",
    counterWaiting: [
      paidNotHandedOver,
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

it.each([390, 1024])(
  "at %s px, an unpaid order forgotten for over an hour shortens its dishes and keeps its words clear of ⋮ and the amount",
  async (width) => {
    setLocale("es-ES");
    await pageAt(width, 768);
    const now = Date.now();
    const unpaidForgotten = {
      ...paidNotHandedOver,
      id: "unpaid",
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
      preparationTiming: {
        overdueAt: now - 70 * 60_000,
        forgottenAt: now - 60 * 60_000,
        forgottenStationName: "Bar",
      },
    };
    const { el } = await mountWidget<TillCounterFloor>("till-counter-floor", {
      zoneId: "zone-counter",
      parked: [
        unpaidForgotten,
        {
          ...unpaidForgotten,
          id: "short",
          items: [unpaidForgotten.items[0]!],
          preparationTiming: undefined,
        },
      ],
    });
    const lists = [...el.shadowRoot!.querySelectorAll("till-held-orders")];
    await Promise.all(lists.map((list) => list.updateComplete));
    const rowOf = (id: string) =>
      lists
        .map((list) => list.shadowRoot!.querySelector<HTMLElement>(`[data-waiting-order="${id}"]`))
        .find((found) => found !== null)!;
    const row = rowOf("unpaid");
    const dishes = row.querySelector(".dishes")!;
    const words = row.querySelector<HTMLElement>(".lateness")!;
    const unpaid = row.querySelector<HTMLElement>(".unpaid")!;
    expect(words.textContent).toBe("Olvidado 1 h 23 min");
    expect(unpaid.textContent).toBe("sin pagar");
    expect(dishes.scrollWidth).toBeGreaterThan(dishes.clientWidth);
    const menu = row.querySelector("wt-row-actions")!.getBoundingClientRect();
    const amount = row.querySelector(".meta")!.getBoundingClientRect();
    for (const piece of [words, unpaid]) {
      const box = piece.getBoundingClientRect();
      expect(new Set([...piece.getClientRects()].map(({ top }) => Math.round(top))).size).toBe(1);
      expect(box.width).toBeGreaterThanOrEqual(piece.scrollWidth - 0.5);
      expect(box.right).toBeLessThanOrEqual(Math.min(menu.left, amount.left));
    }
    expect(dishes.getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
    const lineHeight = words.getBoundingClientRect().height;
    const lines = new Set(
      [unpaid, words].map((piece) => Math.round(piece.getBoundingClientRect().top)),
    ).size;
    const shortRow = rowOf("short");
    const amountDrop =
      amount.top -
      row.getBoundingClientRect().top -
      (shortRow.querySelector(".meta")!.getBoundingClientRect().top -
        shortRow.getBoundingClientRect().top);
    expect(amountDrop).toBeLessThanOrEqual(((lines - 1) * lineHeight) / 2 + 0.5);
    const elapsed = row.querySelector<HTMLElement>(".elapsed")!;
    const left = elapsed.getBoundingClientRect().left;
    const walker = document.createTreeWalker(elapsed, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.indexOf("·");
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      expect(range.getBoundingClientRect().left).toBeGreaterThan(left + 1);
    }
  },
);
