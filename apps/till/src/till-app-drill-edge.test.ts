import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import {
  emit,
  flush,
  floor,
  invoiceOf,
  lock,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import {
  billOptions,
  listPage,
  resolvedDates,
  transactionRow,
  upcomingBooking,
} from "../test/find-bill-fixtures.js";
import { asPage, expectAtEdges } from "../test/page-layout.js";
import { cleanupWidgets, mountWidget, tokenColour, type Theme } from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";

/** A device on the Floor, signed in, its page laid out at `width` × `height`; drawn as a till when
 * its shorter side is 600 px or more. */
async function onFloor(
  width: number,
  height: number,
  overrides: Record<string, unknown> = {},
  theme?: Theme,
): Promise<TillApp> {
  await page.viewport(width, height);
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
    getTransactionReceipt: vi.fn().mockResolvedValue({
      ...invoiceOf("80.52"),
      invoiceNumber: "T-0412",
      invoiceType: "F2",
      receiptPreview: [{ kind: "text", text: "Casa Delgado", indent: 0 }],
    }),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getRefundableTenders: vi.fn().mockResolvedValue([]),
    ...overrides,
  });
  const { el, host } = await mountWidget<TillApp>(
    "till-app",
    { api, smallScreen: Math.min(width, height) < 600 },
    theme,
  );
  asPage(host, el);
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
  await flush(el);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  return el;
}

const findBill = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-screen")!;
const ticket = (el: TillApp) => el.shadowRoot!.querySelector("till-ticket-view");
const topBar = (screen: Element) => screen.shadowRoot!.querySelector("wt-top-bar")!;

async function openFindBill(el: TillApp): Promise<void> {
  emit(shell(el), "find-bill");
  await flush(el);
  await vi.waitFor(() => expect(findBill(el)?.hasAttribute("hidden")).toBe(false));
}

async function openFoundReceipt(el: TillApp): Promise<Element> {
  emit(findBill(el), "find-transaction-open", {
    row: transactionRow({ saleId: "receipt-1", workingOrderId: "wo-4" }),
  });
  await flush(el);
  await vi.waitFor(() => expect(ticket(el)?.saleId).toBe("receipt-1"));
  const view = ticket(el)!;
  await view.updateComplete;
  return view;
}

describe("a drill screen with its own top bar reaches the window's top and sides", () => {
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  beforeEach(resetBillPayDrafts);
  afterEach(async () => {
    cleanupWidgets();
    await page.viewport(oldWidth, oldHeight);
  });

  it.each([
    [390, 844],
    [844, 390],
  ])(
    "at %i × %i, Find a bill, the receipt it opens and Back again, with no jump",
    async (width, height) => {
      const el = await onFloor(width, height);
      await openFindBill(el);
      await expectAtEdges(topBar(findBill(el)), "Find a bill's bar");
      const view = await openFoundReceipt(el);
      await expectAtEdges(topBar(view), "the receipt's bar");
      // The room till-receipt-screen.test.ts gives the receipt held sideways (SIDEWAYS_ROOM).
      if (height === 390) expect(view.getBoundingClientRect().height).toBe(390 - 63);
      emit(topBar(view), "wt-back");
      await flush(el);
      await vi.waitFor(() => expect(ticket(el)).toBeNull());
      await expectAtEdges(topBar(findBill(el)), "Find a bill's bar after Back");
    },
  );

  it("at 390 × 844, Find a bill's search and the receipt's paper sit where frames be and bf put them", async () => {
    const el = await onFloor(390, 844);
    await openFindBill(el);
    const search = findBill(el).shadowRoot!.querySelector(".search")!.getBoundingClientRect();
    expect(search.left).toBe(12);
    expect(innerWidth - search.right).toBe(12);
    const view = await openFoundReceipt(el);
    await vi.waitFor(() => expect(view.shadowRoot!.querySelector(".ticket")).not.toBeNull());
    const paper = view.shadowRoot!.querySelector(".ticket")!.getBoundingClientRect();
    expect(paper.left).toBe(16);
    expect(innerWidth - paper.right).toBe(16);
  });

  it("at 844 × 390, Bills keeps the search 12px from both window edges", async () => {
    const el = await onFloor(844, 390);
    await openFindBill(el);
    const search = findBill(el).shadowRoot!.querySelector(".search")!.getBoundingClientRect();
    expect(search.left).toBe(12);
    expect(innerWidth - search.right).toBe(12);
  });

  it("at 780 × 390, over the floor's job list, the drill stays inside the window", async () => {
    const el = await onFloor(780, 390);
    await vi.waitFor(() => expect(floor(el)!.hasAttribute("data-floor-job-list")).toBe(true));
    await openFindBill(el);
    await expectAtEdges(topBar(findBill(el)), "Find a bill's bar");
    const view = await openFoundReceipt(el);
    await expectAtEdges(topBar(view), "the receipt's bar");
  });
});

/** A mixed search shows both group headings. */
const withRows = {
  findBillOptions: vi.fn().mockResolvedValue(billOptions),
  listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
  listBills: vi.fn().mockResolvedValue(listPage([])),
  listTransactions: vi.fn(async ({ q }: { q: string }) =>
    q
      ? {
          ...listPage(
            [transactionRow({ transactionId: "a" }), transactionRow({ transactionId: "b" })],
            2,
          ),
          dates: resolvedDates,
          upcoming: [upcomingBooking()],
        }
      : { ...listPage([]), dates: null },
  ),
};

/** `box`'s start and end, from the window's sides. */
const sides = (box: Element) => {
  const rect = box.getBoundingClientRect();
  return { start: rect.left, end: innerWidth - rect.right };
};

describe("wider than a phone, Find a bill's rows and the receipt's action panel reach the window's sides as the bar does", () => {
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  beforeEach(resetBillPayDrafts);
  afterEach(async () => {
    cleanupWidgets();
    await page.viewport(oldWidth, oldHeight);
  });

  const rowFills = new Map<string, string>();
  it.each([
    [844, 390, "light"],
    [1280, 800, "light"],
    [800, 1280, "light"],
    [1280, 800, "dark"],
  ] as const)(
    "at %i × %i (%s), Find a bill's rows and their lines reach both sides; the words keep their place",
    async (width, height, theme) => {
      const el = await onFloor(width, height, withRows, theme);
      await openFindBill(el);
      const root = findBill(el).shadowRoot!;
      emit(root.querySelector(".search")!, "wt-change", { value: "Marta" });
      await vi.waitFor(() => expect(root.querySelectorAll(".sale")).toHaveLength(3));
      const order = root.querySelector(".order")!;
      expect(sides(order).start + parseFloat(getComputedStyle(order).paddingInlineStart)).toBe(16);
      for (const row of root.querySelectorAll(".sale")) {
        expect(sides(row.querySelector(".time")!).start).toBe(14);
        expect(sides(row.querySelector(".amount")!).end).toBe(14);
      }
      const surface = tokenColour(root, "--wt-color-surface");
      for (const row of root.querySelectorAll(".sale")) {
        expect(sides(row)).toEqual({ start: 0, end: 0 });
        const paint = getComputedStyle(row);
        expect(paint.backgroundColor).toBe(surface);
        expect(parseFloat(paint.borderBlockEndWidth)).toBeGreaterThan(0);
        expect(paint.borderBlockEndColor).toBe(tokenColour(root, "--wt-color-border"));
      }
      rowFills.set(`${theme}-${width}`, surface);
      if (theme === "dark") {
        expect(rowFills.get(`light-${width}`), "run with the light row").toBeDefined();
        expect(surface).not.toBe(rowFills.get(`light-${width}`));
      }
    },
  );

  it.each([
    [1280, 800],
    [800, 1280],
  ])(
    "at %i × %i, the receipt's action panel and its top line reach both sides; its buttons keep their place",
    async (width, height) => {
      const el = await onFloor(width, height);
      await openFindBill(el);
      const view = await openFoundReceipt(el);
      const foot = view.shadowRoot!.querySelector("wt-foot-button-bar")!;
      await vi.waitFor(() => expect(foot.querySelector("wt-choice-tile")).not.toBeNull());
      const line = foot.shadowRoot!.querySelector("footer")!;
      for (const tile of foot.querySelectorAll("wt-choice-tile"))
        expect(sides(tile)).toEqual(
          width === 1280 ? { start: 460, end: 460 } : { start: 220, end: 220 },
        );
      expect(parseFloat(getComputedStyle(line).borderTopWidth)).toBeGreaterThan(0);
      expect(sides(foot)).toEqual({ start: 0, end: 0 });
      expect(sides(line)).toEqual({ start: 0, end: 0 });
    },
  );

  it("at 844 × 390, the receipt's action column runs to the window's end; its buttons keep their place", async () => {
    const el = await onFloor(844, 390);
    await openFindBill(el);
    const view = await openFoundReceipt(el);
    const foot = view.shadowRoot!.querySelector("wt-foot-button-bar")!;
    await vi.waitFor(() => expect(foot.querySelector("wt-choice-tile")).not.toBeNull());
    const column = sides(foot);
    const tiles = [...foot.querySelectorAll("wt-choice-tile")].map(sides);
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) {
      expect(tile.end).toBe(24 + 12);
      expect(tile.start - column.start).toBe(1 + 12);
    }
    expect(column.end).toBe(0);
  });
});
