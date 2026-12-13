import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setMenuCopyOf, type BillSetMenuState } from "@waitron/shared";
import {
  api,
  emit,
  floor,
  flush,
  menu,
  mountApp,
  openTable,
  resetAllergyFixture,
  shell,
  tableOrder,
  till,
} from "../test/allergy-app-fixture.js";
import { balanceOf, cash, handBackGuestBill, invoiceOf, takenOf } from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import { openSentDetails } from "../test/open-sent-row.js";
import { at, burgerLine, sentCurrent, sentDish } from "../test/sent-row-fixtures.js";
import { daily } from "../test/set-menu-widgets.js";
import type { CurrentOrderRow, TabLine } from "./api/kitchen-api.js";
import { showView, shownView } from "./screens/till-table-order-screen.test-helpers.js";
import type { TillApp } from "./till-app.js";
import { cleanupWidgets, partyBillOf, resizeTestWindow } from "./widgets/test-helpers.js";

beforeEach(async () => {
  resetAllergyFixture();
  await resizeTestWindow(390);
});
afterEach(cleanupWidgets);

const copy = {
  ...setMenuCopyOf(daily, "lunch"),
  lines: [
    { id: "first", count: 1, courseIds: ["drinks"] },
    { id: "second", count: 1, courseIds: ["mains"] },
  ],
};
const placed = (lineId: string, place: number, course: string) => ({
  lineId,
  setMenuLineId: "menu-1",
  place,
  productId: lineId,
  variantId: null,
  priceCents: 0,
  countsAsCourseId: course,
  movable: true,
});
const setMenus: BillSetMenuState = {
  recorded: { daily: "lunch" },
  exact: true,
  copies: [copy],
  setMenus: [{ lineId: "menu-1", lineNo: 4, copyId: copy.id }],
  dishes: [placed("soup", 0, "drinks"), placed("sirloin", 1, "mains")],
};

const line = (id: string, lineNo: number, name: string, over: Partial<TabLine>): TabLine => ({
  ...burgerLine(id, lineNo),
  name,
  productId: id,
  servedAt: at(50),
  movable: false,
  ...over,
});
const lines = [
  line("soup", 1, "Soup", { unitPriceGross: "0.00", courseId: "drinks" }),
  line("sirloin", 2, "Sirloin", { unitPriceGross: "0.00", courseId: "mains" }),
  line("burger", 3, "Burger", { unitPriceGross: "10.00", courseId: "mains" }),
  line("menu-1", 4, "Daily menu", {
    unitPriceGross: "14.00",
    sentAt: null,
    firedAt: null,
    state: null,
  }),
];

const rows = (billStatus: CurrentOrderRow["billStatus"]) =>
  sentCurrent(
    lines.slice(0, 3).map((each) =>
      sentDish(each.id, {
        workingOrderId: "wo-4",
        billStatus,
        lineNo: each.lineNo,
        name: each.name!,
        courseId: each.courseId,
        netAmount: each.unitPriceGross,
        servedQuantity: "1.000",
        servedAt: each.servedAt,
      }),
    ),
  );

const unpaid = { total: "24.00", outstanding: "24.00", revision: 2 };
const paid = {
  status: "settled",
  total: "24.00",
  received: "24.00",
  outstanding: "0.00",
  revision: 2,
} as const;

async function open() {
  const bill = { settled: false };
  const { el } = await mountApp(
    {
      getTill: vi.fn(async () => ({
        ...till("pos"),
        capabilities: [...till("pos").capabilities, "take-cash"],
      })),
      listZoneOffers: vi.fn(async () => menu("lunch")),
      getTabLines: vi.fn(async () => ({
        lines,
        revision: 2,
        receiptTradingName: null,
        ...(bill.settled && { settled: true as const }),
      })),
      getPartyBills: vi.fn(async () => [
        partyBillOf("v1", "wo-4", 1, {
          setMenus,
          ...unpaid,
          ...(bill.settled
            ? { status: "settled", outstanding: "0.00", hasPayments: true, invoiceNumber: "A/1" }
            : {}),
        }),
      ]),
      readCurrentOrders: vi.fn(async () => rows(bill.settled ? "settled" : "open")),
      getBillBalance: vi.fn(async () => balanceOf(bill.settled ? paid : unpaid)),
      previewBillPayment: vi.fn(async () => cash("24.00", "0.00")),
      takeBillPayment: vi.fn(async () => {
        bill.settled = true;
        return takenOf(
          { applied: "24.00", tendered: "24.00", change: "0.00" },
          paid,
          invoiceOf("24.00"),
        );
      }),
      printReceipt: vi.fn().mockResolvedValue({ outcome: "queued" }),
    },
    undefined,
    undefined,
    true,
  );
  return { el, bill };
}

async function payInFull(el: TillApp) {
  await userEvent.click(find(el, "[data-pay-sheet]")!);
  await flush(el, 6);
  await handBackGuestBill(el);
  await takeCash(el, { tendered: "24.00" });
  await flush(el, 10);
  expect(api.takeBillPayment).toHaveBeenCalledOnce();
  await userEvent.click(page.getByRole("button", { name: "Back to 4" }));
  await flush(el, 10);
}

async function reopenTable(el: TillApp) {
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el, 6);
  emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
  await flush(el, 6);
}

const find = (el: TillApp, selector: string) =>
  tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
const words = (of: Element | null | undefined) =>
  of &&
  [...of.childNodes]
    .filter((node) => node.nodeType !== Node.COMMENT_NODE)
    .flatMap((node) => node.textContent?.trim() || [])
    .join(" ");
const sent = (el: TillApp) =>
  tableOrder(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["till-sent-orders"]>(
    "till-sent-orders",
  )!;

async function coursePrices(el: TillApp) {
  await sent(el).updateComplete;
  return lines
    .slice(0, 3)
    .map(({ id }) =>
      words(
        sent(el)
          .shadowRoot!.querySelector(`[data-sent-row="${id}"]`)
          ?.closest("li")
          ?.querySelector(".row-price"),
      ),
    );
}

/** The places drawn inside the bill's set menu, after choosing Bill. */
async function menuPlaces(el: TillApp) {
  const order = page.elementLocator(tableOrder(el)!);
  await userEvent.click(order.getByRole("radio", { name: "Bill", exact: true }));
  await flush(el);
  const view = tableOrder(el)!.shadowRoot!.querySelector("till-set-menu-bill-view")!;
  await view.updateComplete;
  const places = [...view.shadowRoot!.querySelectorAll("[data-bill-menu] .plate .name")].map(words);
  await userEvent.click(order.getByRole("radio", { name: "Courses", exact: true }));
  await flush(el);
  return places;
}

const IN_MENU = ["Soup Drinks", "Sirloin Mains"];
const COURSES = ["in menu", "in menu", "€10.00"];

const OFFERS = [
  "[data-pay-sheet]",
  "[data-discount-bill]",
  '[data-action="print-bill"]',
  '[data-action="move-dishes"]',
  '[data-action="move-bill"]',
];
const offered = (el: TillApp) => OFFERS.filter((selector) => find(el, selector) !== null);

async function dishActions(el: TillApp, id: string) {
  await openSentDetails(sent(el), id);
  return [
    ...sent(el).shadowRoot!.querySelectorAll<HTMLElement>(
      "li[data-open] [data-sent-action] wt-menu-row, li[data-open] [data-sent-line-change] wt-menu-row",
    ),
  ].map((action) => action.getAttribute("label"));
}

it("keeps a paid bill's dishes inside their set menu, in their course", async () => {
  const { el } = await open();
  await openTable(el);
  expect(await menuPlaces(el)).toEqual(IN_MENU);
  expect(await coursePrices(el)).toEqual(COURSES);

  await payInFull(el);
  expect(tableOrder(el)!.bills[0]!.status).toBe("settled");
  expect(await menuPlaces(el)).toEqual(IN_MENU);
  expect(await coursePrices(el)).toEqual(COURSES);

  await reopenTable(el);
  expect(shownView(tableOrder(el)!)).toBe("order");
  expect(await menuPlaces(el)).toEqual(IN_MENU);
  expect(await coursePrices(el)).toEqual(COURSES);
});

it("offers nothing on a paid bill whose dishes are listed that changes it, and keeps its Total and Paid", async () => {
  const { el, bill } = await open();
  await openTable(el);
  expect(offered(el)).toEqual(OFFERS);
  expect(await dishActions(el, "burger")).toEqual(["Undo served", "Discount…", "Cancel…"]);

  bill.settled = true;
  await reopenTable(el);
  expect(tableOrder(el)!.lines).toHaveLength(4);
  expect(offered(el)).toEqual([]);
  expect(await dishActions(el, "burger")).toEqual([]);
  expect([...find(el, "[data-bill-totals]")!.children].map(words)).toEqual([
    "Total €24.00",
    "Paid €24.00",
  ]);
  tableOrder(el)!.openPay();
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
});

it("offers nothing that changes a paid bill when the bills cannot be read", async () => {
  const { el, bill } = await open();
  await openTable(el);
  bill.settled = true;
  api.getPartyBills!.mockRejectedValue(new TypeError("Failed to fetch"));
  await reopenTable(el);
  expect(tableOrder(el)!.bills).toEqual([]);
  expect(tableOrder(el)!.lines).toHaveLength(4);
  expect(offered(el)).toEqual([]);
});

it("keeps the dishes in their set menu when the lines cannot be read after payment", async () => {
  const { el } = await open();
  await openTable(el);
  api.getTabLines!.mockRejectedValue(new TypeError("Failed to fetch"));
  await payInFull(el);
  expect(tableOrder(el)!.lines).toEqual([]);
  expect(await menuPlaces(el)).toEqual(IN_MENU);
  expect(await coursePrices(el)).toEqual(COURSES);
});

it("prices a paid bill's dishes as Courses does when only the current orders cannot be read", async () => {
  const { el, bill } = await open();
  bill.settled = true;
  api.readCurrentOrders!.mockRejectedValue(new TypeError("Failed to fetch"));
  await openTable(el);
  await reopenTable(el);
  expect(tableOrder(el)!.currentOrders).toBeNull();
  const fallback = find(el, "[data-sent-fallback]")!;
  expect(fallback.checkVisibility()).toBe(true);
  expect(
    [...fallback.querySelectorAll<HTMLElement>("[data-sent-fallback-line]")].map((row) => [
      row.dataset.sentFallbackLine,
      words(row.querySelector("[data-sent-fallback-price]")),
    ]),
  ).toEqual(lines.slice(0, 3).map(({ id }, index) => [id, COURSES[index]]));
  expect(fallback.textContent).not.toContain("€14.00");
  expect(fallback.querySelector("wt-button, button, wt-row-actions, input")).toBeNull();
  expect(await menuPlaces(el)).toEqual(IN_MENU);
});

it("draws no set menu for an open bill whose lines have not been read, and draws it once they are", async () => {
  const { el } = await open();
  await openTable(el);
  expect(await menuPlaces(el)).toEqual(IN_MENU);

  api.getTabLines!.mockRejectedValue(new TypeError("Failed to fetch"));
  await reopenTable(el);
  await showView(tableOrder(el)!, "order");
  expect(tableOrder(el)!.bills[0]!.setMenus).toBeDefined();
  expect(tableOrder(el)!.lines).toEqual([]);
  expect(find(el, "[data-sent-orders]")!.checkVisibility()).toBe(true);
  expect(find(el, ".set-menu-views")).toBeNull();

  api.getTabLines!.mockResolvedValue({ lines, revision: 2, receiptTradingName: null });
  await reopenTable(el);
  expect(await menuPlaces(el)).toEqual(IN_MENU);
});
