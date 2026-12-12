import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { seated } from "../../test/party-app-fixture.js";
import { mount, resized, showView } from "./till-table-order-screen.test-helpers.js";
import { current, groups, now } from "./till-table-order-screen.current-orders.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { CLOSED_NOTICE_GUARD_MS } from "../widgets/table-status.js";

const before = [innerWidth, innerHeight] as const;
beforeEach(async () => {
  setLocale("en");
  await page.viewport(390, 844);
});
afterEach(async () => {
  vi.useRealTimers();
  cleanupWidgets();
  await page.viewport(...before);
});

async function phoneWithForgottenOrder() {
  const forgotten = seated({ timingBand: "forgotten" });
  const { el } = await mount({
    currentOrders: current(),
    groups,
    now,
    tables: [forgotten],
    party: forgotten.party,
  });
  await resized(el);
  await showView(el, "order", { scripted: true });
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  const notice = el
    .shadowRoot!.querySelector("till-table-status")!
    .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("wt-toast")!;
  await notice.updateComplete;
  expect(notice.open).toBe(true);
  const close = notice.shadowRoot!.querySelector<HTMLButtonElement>("button.close")!;
  const serves: CustomEvent[] = [];
  el.addEventListener("serve-lines", (event) => serves.push(event as CustomEvent));
  return { el, notice, close, panel, serves };
}

/** A real pointer press at the page point `x`, `y`. */
async function tapAt(el: TillTableOrderScreen, x: number, y: number) {
  const box = el.getBoundingClientRect();
  await userEvent.click(el, { position: { x: x - box.left, y: y - box.top } });
}

function middle(element: Element) {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

it("on a phone, a tap at the forgotten-order notice's close just after it closes itself serves nothing", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el, notice, close, panel, serves } = await phoneWithForgottenOrder();
  const spot = middle(close);
  const serveAll = panel.shadowRoot!.querySelector("[data-serve-all]")!.getBoundingClientRect();
  expect(spot.y, "the notice's close sits over Serve all").toBeGreaterThan(serveAll.top);
  expect(spot.y).toBeLessThan(serveAll.bottom);

  vi.advanceTimersByTime(4000);
  await notice.updateComplete;
  expect(notice.open).toBe(false);
  await tapAt(el, spot.x, spot.y);
  await el.updateComplete;
  expect(serves).toEqual([]);

  vi.advanceTimersByTime(CLOSED_NOTICE_GUARD_MS);
  await tapAt(el, spot.x, spot.y);
  await el.updateComplete;
  expect(serves, "the spot is Serve all's again once the guard ends").toHaveLength(1);
});

it("on a phone, a tap at the notice's close just after a new reading of the tables clears it serves nothing", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el, notice, close, panel, serves } = await phoneWithForgottenOrder();
  const spot = middle(close);

  el.tables = [seated({ timingBand: "fresh" })];
  await el.updateComplete;
  await notice.updateComplete;
  expect(notice.open).toBe(false);
  const statusRoot = notice.getRootNode() as ShadowRoot;
  expect(
    statusRoot.elementFromPoint(spot.x, spot.y) === notice,
    "the old close spot is guarded",
  ).toBe(true);
  await tapAt(el, spot.x, spot.y);
  await el.updateComplete;
  expect(serves).toEqual([]);

  vi.advanceTimersByTime(CLOSED_NOTICE_GUARD_MS);
  expect(statusRoot.elementFromPoint(spot.x, spot.y) === notice).toBe(false);
  await userEvent.click(panel.shadowRoot!.querySelector<HTMLElement>("[data-serve-all]")!);
  await el.updateComplete;
  expect(serves, "Serve all works at its new position once the guard ends").toHaveLength(1);
});

it("on a phone, the notice's close still closes it, and Serve all tapped directly serves", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el, notice, close, panel, serves } = await phoneWithForgottenOrder();
  await userEvent.click(close);
  await notice.updateComplete;
  expect(notice.open).toBe(false);
  expect(serves).toEqual([]);

  vi.advanceTimersByTime(CLOSED_NOTICE_GUARD_MS);

  await userEvent.click(panel.shadowRoot!.querySelector<HTMLElement>("[data-serve-all]")!);
  await el.updateComplete;
  expect(serves).toHaveLength(1);
});
