import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { TillApp } from "./till-app.js";
import { adjustmentStubs, cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillDeferredCloseDialog } from "./widgets/deferred-close-dialog.js";
import type { TillUnpaidDepartureDialog } from "./widgets/unpaid-departure-dialog.js";
import {
  emit,
  flush,
  heldTable,
  openDialog,
  openTable,
  press,
  resetBillPayDrafts,
  stubApi,
  tableOrder,
  till,
} from "../test/bill-pay-app.js";
import { openTableMenu } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import type { AdjustDetail } from "./screens/till-table-order-screen.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

/** One unnamed party seated across tables 4 and 5; the till opens it from table 4. */
function joinedApi(name: string | null = null) {
  const party = { tableIds: ["t4", "t5"], displayName: "4, 5", name };
  const four = heldTable(party);
  const five = { ...heldTable(party), id: "t5", label: "5", shortName: "5" };
  return stubApi({
    ...adjustmentStubs(),
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: [...till.capabilities, "close-deferred"] as CapabilityFlag[],
    }),
    getTablesState: vi.fn().mockResolvedValue([four, five]),
    readCurrentOrders: vi.fn().mockResolvedValue({
      revision: 3,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      reminder: null,
      groups: [],
      ungrouped: [],
    }),
  });
}

async function openJoined(name: string | null = null): Promise<TillApp> {
  const { el } = await mountWidget<TillApp>("till-app", { api: joinedApi(name) });
  await openTable(el);
  expect(el.shadowRoot!.querySelector("till-table-order-screen")).not.toBeNull();
  return el;
}

const adjustingName = async (el: TillApp) => {
  emit(tableOrder(el), "adjust", {
    kind: "discount",
    target: { lineId: null, name: "Whole bill", quantity: null, total: "120.00", unitTotal: null },
  });
  await flush(el, 6);
  return el
    .shadowRoot!.querySelector("till-discount-sheet")
    ?.shadowRoot!.querySelector("[data-discount-title]")
    ?.textContent?.trim();
};

const departingName = async (el: TillApp) => {
  emit(tableOrder(el), "record-unpaid-departure", { workingOrderId: "wo-4" });
  await flush(el);
  return el.shadowRoot!.querySelector<TillUnpaidDepartureDialog>("till-unpaid-departure-dialog")
    ?.bill?.name;
};

it("the payment window names an unnamed joined party by its tables", async () => {
  const el = await openJoined();
  await openDialog(el, "rest");
  await press(el, "[data-pay-deferred]");
  expect(
    el.shadowRoot!.querySelector<TillDeferredCloseDialog>("till-deferred-close-dialog")?.bill
      ?.label,
  ).toBe("4 and 5 · Bill 1");
});

it("the Discount sheet names an unnamed joined party as the payment window does", async () => {
  expect(await adjustingName(await openJoined())).toBe("4 and 5 · Bill 1");
});

it("the leave-unpaid window names an unnamed joined party as the payment window does", async () => {
  expect(await departingName(await openJoined())).toBe("4 and 5 · Bill 1");
});

it("the Discount sheet and the leave-unpaid window still give a named party its name", async () => {
  expect(await adjustingName(await openJoined("Smiths"))).toBe("Smiths · Bill 1");
  cleanupWidgets();
  expect(await departingName(await openJoined("Smiths"))).toBe("Smiths · Bill 1");
});

it("the order screen's bill ⋮ names an unnamed joined party's bill by its tables", async () => {
  const el = await openJoined();
  const order = tableOrder(el);
  const asked: string[] = [];
  order.addEventListener("adjust", (event) =>
    asked.push((event as CustomEvent<AdjustDetail>).detail.target.name),
  );
  await openTableMenu(order);
  await userEvent.click(
    order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu] [data-discount-bill]")!,
  );
  expect(asked).toEqual(["4 and 5 · Bill 1"]);
});

it("the order screen's Name bill window names an unnamed joined party's bill by its tables", async () => {
  const el = await openJoined();
  const order = tableOrder(el);
  await openTableMenu(order);
  await userEvent.click(
    order.shadowRoot!.querySelector<HTMLElement>('[data-table-menu] [data-action="name-bill"]')!,
  );
  await flush(el);
  expect(
    order.shadowRoot!.querySelector<HTMLElement & { bill: string }>("till-bill-name-dialog")?.bill,
  ).toBe("4 and 5 · Bill 1");
});
