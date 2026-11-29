import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";
import type { CurrentOrders } from "./api/kitchen-api.js";
import type { TillProduct } from "./api/menu-api.js";
import type { TillApp } from "./till-app.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import {
  emit,
  flush,
  mountApp,
  openPartyTable,
  shell,
  till,
  tableOrder,
} from "../test/party-app-fixture.js";

const dish: TillProduct = {
  id: "flan",
  menuItemId: "flan",
  menuId: "cat-default",
  name: "Flan",
  pricingUnit: "each",
  unitPrice: "5.00",
  category: null,
  allergens: null,
};

const orders: CurrentOrders = {
  hasGroups: true,
  nextDisplayNumber: 2,
  retainedCourses: [],
  revision: 3,
  reminder: null,
  groups: [
    {
      id: "g1",
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "fired",
      firedAt: "2026-09-28T19:50:00.000Z",
      remindAt: null,
      sentAt: "2026-09-28T19:50:00.000Z",
      sentBy: "Luis",
      rows: [
        {
          billStatus: "open",
          netAmount: "30.00",
          readyAt: null,
          requestedAt: "2026-09-28T19:50:00.000Z",
          firedAt: "2026-09-28T19:50:00.000Z",
          lineId: "line-1",
          workingOrderId: "wo-4",
          lineNo: 1,
          courseId: null,
          name: "Vino",
          quantity: "2.000",
          unitPrecision: 0,
          servedQuantity: "0.000",
          servedAt: null,
          released: true,
          kitchen: null,
          note: null,
          extras: [],
        },
      ],
    },
  ],
  ungrouped: [],
};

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

function within(node: Node | null, owner: Element): boolean {
  while (node !== null) {
    if (node === owner) return true;
    node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
  }
  return false;
}

const toast = (el: TillApp, name: "served" | "submitted") =>
  el.shadowRoot!.querySelector<WtToast>(`[data-${name}-toast]`)!;
const toastBox = (el: TillApp, name: "served" | "submitted") =>
  toast(el, name).shadowRoot!.querySelector<HTMLElement>("[part=toast]")!.getBoundingClientRect();

describe("A1211 the bottom messages sit above the order's dock", () => {
  it.each([
    [390, 844, "phone-portrait"],
    [1024, 768, "till"],
  ] as const)("at %ix%i the Served message covers none of the dock's buttons", async (...size) => {
    const [width, height, formFactor] = size;
    const oldWidth = innerWidth,
      oldHeight = innerHeight;
    await page.viewport(width, height);
    try {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor }),
        readCurrentOrders: vi.fn(async () => structuredClone(orders)),
        markServed: vi.fn().mockResolvedValue({ revision: 4 }),
      });
      const order = await openPartyTable(el);
      order
        .shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!
        .store.addProduct(dish, "1");
      await flush(el);
      emit(order, "serve-lines", { items: [{ lineId: "line-1", quantity: "1" }] });
      await expect.poll(() => toast(el, "served").open).toBe(true);
      await flush(el);

      const dock = order.shadowRoot!.querySelector<HTMLElement>("[data-order-dock]")!;
      const dockTop = dock.getBoundingClientRect().top;
      await expect
        .poll(() => toastBox(el, "served").bottom <= dock.getBoundingClientRect().top)
        .toBe(true);
      for (const selector of [
        '[data-foot="pay"]',
        '[data-foot="send"]',
        '[data-draft-action="fire-selected"]',
        "[data-draft-move]",
        "[data-draft-remove]",
      ]) {
        const button = order.shadowRoot!.querySelector<HTMLElement>(selector)!;
        const box = button.getBoundingClientRect();
        expect(
          within(deepestAt(box.left + box.width / 2, box.top + box.height / 2), button),
          selector,
        ).toBe(true);
      }

      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      expect(tableOrder(el)).toBeNull();
      expect(el.style.getPropertyValue("--wt-order-dock-height")).toBe("0px");
      // The Served message closes with the order; the floor's own message takes its place.
      (el as unknown as { submittedNotice: string }).submittedNotice = "Sent";
      await expect.poll(() => toast(el, "submitted").open).toBe(true);
      const controls = shell(el).shadowRoot!.querySelector<HTMLElement>(".floor-controls");
      // A till's floor has no controls at its foot; there the message drops back to where the
      // order's dock was.
      expect(controls === null).toBe(formFactor === "till");
      const floorTop = controls?.getBoundingClientRect().top ?? innerHeight;
      await expect
        .poll(() => {
          const bottom = toastBox(el, "submitted").bottom;
          return bottom <= floorTop && bottom > dockTop;
        })
        .toBe(true);
    } finally {
      await page.viewport(oldWidth, oldHeight);
    }
  });
});
