import { expect, vi } from "vitest";
import { resizeTestWindow } from "../widgets/test-helpers.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TillBasket } from "../widgets/basket.js";
import { current, groups, now } from "./till-table-order-screen.current-orders.test-helpers.js";
import { beer, flan, mount, resized } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

/** Fire now: Beer; new 1: Flan; new 2: Pie; joined to held g3: Cake. */
export async function open(width = "1280px") {
  const draft = new DraftStore();
  draft.loadFrom("draft", [
    { product: beer, quantity: "2", place: { kind: "fire" } },
    { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
    {
      product: { ...flan, id: "pie", name: "Pie" },
      quantity: "1",
      place: { kind: "new", slot: 2 },
    },
    {
      product: { ...flan, id: "cake", name: "Cake" },
      quantity: "1",
      place: { kind: "join", groupId: "g3" },
    },
  ]);
  const { el, host } = await mount({ draftStore: draft, currentOrders: current(), groups, now });
  if (width !== "") await resizeTestWindow(parseInt(width, 10));
  el.style.width = width;
  await resized(el);
  await baskets(el);
  return { el, host, draft };
}

export async function baskets(el: TillTableOrderScreen) {
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
}

export const q = (el: TillTableOrderScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;

export function point(target: Element) {
  const box = target.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export function pointer(target: EventTarget, type: string, at: { x: number; y: number }, id = 71) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: id,
      pointerType: "touch",
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: at.x,
      clientY: at.y,
    }),
  );
}

export const places = (draft: DraftStore) => draft.lines.map((line) => line.place);

/** Presses `target` and holds it past the hold time, on fake timers the caller restores. */
export async function hold(target: Element) {
  const at = point(target);
  vi.useFakeTimers();
  pointer(target, "pointerdown", at);
  await vi.advanceTimersByTimeAsync(500);
  return at;
}
