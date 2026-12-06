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
  const list = floor.shadowRoot!.querySelector<LitElement>("till-counter-waiting")!;
  await list.updateComplete;
  const [opened, closed] = [...list.shadowRoot!.querySelectorAll<HTMLElement>(".order")];
  await userEvent.click(opened!.querySelector<HTMLButtonElement>("button.summary")!);
  await list.updateComplete;
  await userEvent.unhover(opened!);

  const item = opened!.querySelector<HTMLElement>(".order-preview li")!;
  const number = opened!.querySelector<HTMLElement>(".number")!;
  expect(getComputedStyle(item.parentElement!).listStylePosition).toBe("inside");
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
