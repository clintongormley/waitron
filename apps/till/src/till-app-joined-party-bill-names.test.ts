import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { TillApp } from "./till-app.js";
import { adjustmentStubs, cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillDeferredCloseDialog } from "./widgets/deferred-close-dialog.js";
import type { CloseWithoutPayingView } from "./api/client.js";
import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";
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

async function openJoined(
  name: string | null = null,
  over: Record<string, unknown> = {},
): Promise<TillApp> {
  const { el } = await mountWidget<TillApp>("till-app", {
    api: Object.assign(joinedApi(name), over),
  });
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

const group = { total: "0.00", dishes: [] };
const cancelView: CloseWithoutPayingView = {
  ending: "cancel",
  receipt: null,
  served: group,
  sent: {
    total: "24.50",
    dishes: [{ lineId: "l1", name: "Paella", quantity: "1", amount: "24.50", chargeKept: false }],
    cancelSlip: true,
  },
  held: { ...group, cancelSlip: false },
  payments: [],
  paid: "0.00",
  tips: "0.00",
  unpaid: "0.00",
  correctedReceiptPrints: false,
  needs: [],
  refusal: null,
  shown: "shown-cancel",
};

/** Closes the bill without paying, nothing served on it, and answers the notice it leaves. */
const cancelledName = async (name: string | null) => {
  const el = await openJoined(name, {
    readCloseWithoutPaying: vi.fn().mockResolvedValue(cancelView),
    closeWithoutPaying: vi.fn().mockResolvedValue({ state: "open", departures: [] }),
  });
  emit(tableOrder(el), "close-without-paying", { workingOrderId: "wo-4" });
  await flush(el, 5);
  el.shadowRoot!.querySelector("till-close-without-paying")!
    .shadowRoot!.querySelector<HTMLElement>("[data-close-confirm]")!
    .click();
  await flush(el, 6);
  return el.shadowRoot!.querySelector<WtToast & { message: string }>(
    "wt-toast[data-submitted-toast]",
  )?.message;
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

it("Close without paying's cancel notice names an unnamed joined party as the payment window does", async () => {
  expect(await cancelledName(null)).toBe("4 and 5 · Bill 1 cancelled.");
});

it("the Discount sheet and Close without paying's cancel notice still give a named party its name", async () => {
  expect(await adjustingName(await openJoined("Smiths"))).toBe("Smiths · Bill 1");
  cleanupWidgets();
  expect(await cancelledName("Smiths")).toBe("Smiths · Bill 1 cancelled.");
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
