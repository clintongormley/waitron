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
import { transactionRow } from "../test/find-bill-fixtures.js";
import { asPage, expectAtEdges } from "../test/drill-edge-layout.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";

/** A phone on the Floor, signed in, its page laid out at `width` × `height`. */
async function phoneOnFloor(width: number, height: number): Promise<TillApp> {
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
  });
  const { el, host } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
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
      const el = await phoneOnFloor(width, height);
      await openFindBill(el);
      await expectAtEdges(topBar(findBill(el)), "Find a bill's bar");
      const view = await openFoundReceipt(el);
      await expectAtEdges(topBar(view), "the receipt's bar");
      // The room till-receipt-screen.test.ts gives the receipt held sideways (SIDEWAYS_ROOM).
      if (height === 390) expect(view.getBoundingClientRect().height).toBe(390 - 73);
      emit(topBar(view), "wt-back");
      await flush(el);
      await vi.waitFor(() => expect(ticket(el)).toBeNull());
      await expectAtEdges(topBar(findBill(el)), "Find a bill's bar after Back");
    },
  );

  it("at 390 × 844, Find a bill's search and the receipt's paper sit where frames be and bf put them", async () => {
    const el = await phoneOnFloor(390, 844);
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

  it("at 844 × 390, Find a bill's search keeps today's place inside the page's padding", async () => {
    const el = await phoneOnFloor(844, 390);
    await openFindBill(el);
    const search = findBill(el).shadowRoot!.querySelector(".search")!.getBoundingClientRect();
    expect(search.left).toBe(24 + 12);
    expect(innerWidth - search.right).toBe(24 + 12);
  });

  it("at 780 × 390, over the floor's job list, the drill stays inside the window", async () => {
    const el = await phoneOnFloor(780, 390);
    await vi.waitFor(() => expect(floor(el)!.hasAttribute("data-floor-job-list")).toBe(true));
    await openFindBill(el);
    await expectAtEdges(topBar(findBill(el)), "Find a bill's bar");
    const view = await openFoundReceipt(el);
    await expectAtEdges(topBar(view), "the receipt's bar");
  });
});
