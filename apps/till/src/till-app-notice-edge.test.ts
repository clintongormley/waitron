import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { TillApp } from "./till-app.js";
import { resized } from "./screens/till-table-order-screen.test-helpers.js";
import {
  flush,
  mountApp,
  openPartyTable,
  tableOrder,
  till,
  toFloor,
} from "../test/party-app-fixture.js";
import { asPage } from "../test/page-layout.js";

/** What a person's pointer would land on there, through every shadow root. */
function deepestAt(x: number, y: number): Element | null {
  let hit = document.elementFromPoint(x, y);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === hit) break;
    hit = inner;
  }
  return hit;
}

/** Lays the app out as index.html does on a 1024x768 till: the page padded by 24px each side. */
async function tillApp(): Promise<TillApp> {
  await page.viewport(1024, 768);
  const { el, host } = await mountApp({
    getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "till" }),
  });
  asPage(host, el);
  return el;
}

const notice = (el: TillApp, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;

/** The notice's own box answers the pointer down to its last pixel row, and the next thing below
 * starts the same gap under it as the notice's margin. */
function expectWhole(el: TillApp, box: HTMLElement): void {
  const rect = box.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  for (const y of [rect.top + 1, rect.bottom - 1]) {
    const hit = deepestAt(x, y);
    expect(hit === box || box.contains(hit), `y ${y} hits ${hit?.outerHTML.slice(0, 80)}`).toBe(
      true,
    );
  }
  const head = tableOrder(el)!.shadowRoot!.querySelector("wt-top-bar")!.getBoundingClientRect();
  expect(head.top - rect.bottom).toBe(12);
}

describe("on a 1024x768 till the app's notices stay whole above an open table's order", () => {
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  afterEach(async () => {
    await page.viewport(oldWidth, oldHeight);
  });

  it("draws the red notice whole, 12px above the bar of an order still loading", async () => {
    const el = await tillApp();
    const order = await openPartyTable(el);
    Object.assign(el, { tableOpening: true, errorKey: "held.stale" });
    await flush(el);
    await resized(order);
    expect(order.shadowRoot!.querySelector(".loading-screen")).not.toBeNull();
    expectWhole(el, notice(el, "p.error"));
  });

  it("leaves an open order's bar where it was when a refusal comes", async () => {
    const el = await tillApp();
    const order = await openPartyTable(el);
    await resized(order);
    const bar = order.shadowRoot!.querySelector("wt-top-bar")!;
    const before = bar.getBoundingClientRect().top;
    Object.assign(el, { errorKey: "held.stale" });
    await flush(el);
    await resized(order);
    expect(notice(el, "wt-banner.error").checkVisibility()).toBe(true);
    expect(bar.getBoundingClientRect().top).toBe(before);
  });

  it("draws the yellow menu-change notice whole at the top while the refusal floats above the order's foot", async () => {
    const el = await tillApp();
    const order = await openPartyTable(el);
    Object.assign(el, { errorKey: "held.stale", basketStale: true });
    await flush(el);
    await resized(order);
    const refresh = notice(el, ".refresh-notice[data-active]");
    expect(refresh.querySelector("[role=status]")?.textContent?.trim()).toBe(
      "The menu has changed.",
    );
    expectWhole(el, refresh);
    const error = notice(el, "wt-banner.error").getBoundingClientRect();
    const dock = order.shadowRoot!.querySelector(".order-dock")!.getBoundingClientRect();
    expect(dock.top - error.bottom).toBeCloseTo(8);
    expect(error.top).toBeGreaterThan(refresh.getBoundingClientRect().bottom);
  });

  it("keeps the notices' own 12px margin on the floor, with no table's order open", async () => {
    const el = await tillApp();
    await toFloor(el);
    Object.assign(el, { errorKey: "held.stale", basketStale: true });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    for (const selector of ["p.error", ".refresh-notice[data-active]"])
      expect(getComputedStyle(notice(el, selector)).marginBlockEnd).toBe("12px");
  });
});
