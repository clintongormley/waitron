import { expect, it, vi } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import { settled } from "../../test/find-bill-fixtures.js";
import { checkBill, tabLine } from "../../test/party-app-fixture.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { OwnScreenBill } from "../state/reopened-bill-session.js";
import { mountWidget } from "../widgets/test-helpers.js";
import { TillReopenedBillScreen } from "./till-reopened-bill-screen.js";

const wine: TabLine = {
  ...tabLine,
  id: "wine-1",
  lineNo: 1,
  name: "Red wine",
  productId: "p-wine",
  quantity: "1",
  unitPriceGross: "20.00",
  unitPrecision: 0,
  portion: true,
  parentLineNo: null,
};
const bill = (lines: TabLine[], over: Partial<OwnScreenBill> = {}): OwnScreenBill => ({
  bill: { ...checkBill, status: "open", reopened: true, discounts: [] },
  place: ["Table 12"],
  paidAt: null,
  earlierDay: false,
  atTable: false,
  edit: {
    billId: "wo-check",
    editorId: null,
    editorName: null,
    editorVersion: 1,
    draftId: null,
    draftRevision: null,
  },
  removable: [],
  tab: { lines, revision: 6, receiptTradingName: null },
  balance: { ...settled, status: "open", total: "40.00", received: "40.00", payments: [] },
  ...over,
});
async function mount(props: Partial<TillReopenedBillScreen>) {
  const { el } = await mountWidget<TillReopenedBillScreen>("till-reopened-bill-screen", {
    billId: "wo-check",
    back() {},
    viewPayments() {},
    ...props,
  });
  return { el, find: (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector) };
}
const overpaid = {
  balance: {
    ...settled,
    status: "open",
    total: "20.00",
    received: "40.00",
    outstanding: "-20.00",
    overpaid: "20.00",
    payments: [
      {
        id: "pay-1",
        tender: "card",
        state: "received",
        applied: "40.00",
        tip: "0.00",
        amount: "40.00",
        createdAt: "2026-10-15T20:41:00.000Z",
        receivedAt: "2026-10-15T20:41:00.000Z",
        refunds: [],
      },
    ],
  } as unknown as BillBalance,
};
const rows = (el: Element) =>
  [...el.shadowRoot!.querySelectorAll(".sent-row")].map((row) =>
    [".row-name", ".row-more", ".row-price"].map(
      (part) => row.querySelector(part)?.textContent?.replace(/\s+/g, " ").trim() ?? "",
    ),
  );

it("lists the bill's dishes once each, with their extras, and none cancelled at no charge", async () => {
  const { el } = await mount({
    bill: bill([
      wine,
      { ...wine, id: "wine-2", lineNo: 2 },
      { ...wine, id: "steak", lineNo: 3, name: "Steak", productId: "p-s", unitPriceGross: "18.00" },
      { ...wine, id: "sauce", lineNo: 4, parentLineNo: 3, name: "Sauce", unitPriceGross: "2.00" },
      { ...wine, id: "gone", lineNo: 5, name: "Soup", cancelledQuantity: "1", unitPriceGross: "0" },
    ]),
  });
  const listed = rows(el);
  expect(listed).toHaveLength(2);
  expect(listed[0]![0]).toContain("Red wine");
  expect(listed[0]![0]).toContain("2");
  expect(listed[0]![2]).toBe("€40.00");
  expect(listed[1]![0]).toContain("Steak");
  expect(listed[1]![1]).toContain("Sauce");
  expect(listed[1]![2]).toBe("€20.00");
});

it("offers no change to a dish or the bill where nothing can take it, or while money moves", async () => {
  for (const props of [{}, { discount: vi.fn(), moneyMoves: true }]) {
    const { find } = await mount({ bill: bill([wine]), ...props });
    expect(find("[data-table-menu]")).toBeNull();
    expect(find(".served-mark")).toBeNull();
    expect(find("[data-sent-row]")!.matches(":disabled")).toBe(true);
  }
});

it("a dish opens its sheet, whose Discount names it, and gives the focus back", async () => {
  const discount = vi.fn();
  const { el, find } = await mount({ bill: bill([wine]), discount });
  const dish = find("[data-sent-row]")!;
  dish.focus();
  dish.click();
  await expect.poll(() => dish.getAttribute("aria-expanded")).toBe("true");
  expect(find("[data-sent-facts]")!.textContent).not.toBeNull();
  find("[data-sent-line-comp]")!.click();
  expect(discount).toHaveBeenCalledExactlyOnceWith("wine-1");
  await expect.poll(() => dish.getAttribute("aria-expanded")).toBe("false");
  expect(el.shadowRoot!.activeElement).toBe(dish);
});

it("the bill's menu holds Discount the bill alone", async () => {
  const discount = vi.fn();
  const { el, find } = await mount({ bill: bill([wine]), discount });
  expect(el.shadowRoot!.querySelectorAll("[data-table-menu] [data-row-choice]")).toHaveLength(1);
  find("[data-discount-bill]")!.click();
  expect(discount).toHaveBeenCalledExactlyOnceWith(null);
});

it("offers what is overpaid in its foot, and no second Refund or Keep as tip above it", async () => {
  const refund = vi.fn();
  const { find } = await mount({ bill: bill([wine], overpaid), refund });
  const button = find('[data-foot="refund"]')!;
  expect(button.textContent.trim()).toBe("Refund €20.00");
  expect(find("[data-view-payments]")).not.toBeNull();
  expect(find("[data-give-back], [data-keep-as-tip]")).toBeNull();
  button.click();
  expect(refund).toHaveBeenCalledExactlyOnceWith("20.00");
});

it("shows the discounts the bill holds, with nothing to take them off", async () => {
  const held: PendingDiscountView = {
    id: "d1",
    action: "discount_amount",
    percentBp: null,
    amount: "5.00",
    origin: "given",
    reasonName: "Late",
    target: { kind: "line", lineId: "wine-1" },
    lines: [{ lineId: "wine-1", takes: "5.00" }],
    takes: "5.00",
    holds: "yes",
  };
  const whole: PendingDiscountView = { ...held, id: "d2", target: { kind: "bill" } };
  const read = bill([wine]);
  read.bill = { ...read.bill, discounts: [held, whole] };
  const { el } = await mount({ bill: read });
  const shown = [...el.shadowRoot!.querySelectorAll("till-bill-discount-row")];
  expect(shown.map((row) => row.closest(".sent-row") !== null)).toEqual([true, false]);
  for (const row of shown) {
    await row.updateComplete;
    expect(row.shadowRoot!.querySelector("[data-discount-remove]")).toBeNull();
  }
});
