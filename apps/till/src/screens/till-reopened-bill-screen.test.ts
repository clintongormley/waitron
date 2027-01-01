import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import { billOrderRows, settled } from "../../test/find-bill-fixtures.js";
import { checkBill, tabLine } from "../../test/party-app-fixture.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { OwnScreenBill } from "../state/reopened-bill-session.js";
import { mountWidget } from "../widgets/test-helpers.js";
import { TillReopenedBillScreen } from "./till-reopened-bill-screen.js";

beforeEach(() => {
  vi.setSystemTime(new Date("2026-10-17T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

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
  reopened: true,
  atTable: false,
  dishes: billOrderRows("wo-check", lines),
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

it("words a dish as an ordinary one: its options and discount, no kitchen word, no allergen", async () => {
  const held: PendingDiscountView = {
    id: "d1",
    action: "discount_amount",
    percentBp: null,
    amount: "5.00",
    origin: "given",
    reasonName: "Late",
    target: { kind: "line", lineId: "steak" },
    lines: [{ lineId: "steak", takes: "5.00" }],
    takes: "5.00",
    holds: "yes",
  };
  const nutrition = { allergens: { milk: { kinds: [] } }, dietaryDeclarations: [] } as never;
  const read = bill([
    {
      ...wine,
      id: "steak",
      name: "Steak",
      unitPriceGross: "18.00",
      servedAt: "2026-10-15T20:00:00.000Z",
      nutrition,
      optionSnapshots: [
        {
          listName: { en: "Cooked" },
          listCustomerName: null,
          listKitchenName: null,
          labelName: { en: "Rare" },
          labelCustomerName: null,
          labelKitchenName: null,
        },
      ],
    },
    { ...wine, id: "sauce", lineNo: 2, parentLineNo: 1, name: "Sauce", nutrition },
    { ...wine, id: "gone", lineNo: 3, name: "Soup", cancelledQuantity: "1", unitPriceGross: "0" },
  ]);
  read.bill = { ...read.bill, discounts: [held] };
  const { el, find } = await mount({ bill: read, discount: vi.fn() });

  expect(rows(el)).toEqual([["Steak", "Sauce · Rare", "€38.00"]]);
  expect(find(".sent-row till-bill-discount-row")).not.toBeNull();
  find("[data-sent-row]")!.click();
  const facts = find("[data-sent-facts]") as HTMLElementTagNameMap["wt-dish-facts"];
  expect(facts.subtitle).toBe("€38.00");
  expect(facts.nutrition?.allergens).toEqual({});
  expect(facts.textContent).not.toContain("allerg");
});

it("counts what is left of a free dish partly taken off, and all of one still charged", async () => {
  const beer = { ...wine, quantity: "3", cancelledQuantity: "1" };
  const { el } = await mount({
    bill: bill([
      { ...beer, id: "free", name: "Free beer", unitPriceGross: "0" },
      { ...beer, id: "charged", lineNo: 2, name: "Beer", unitPriceGross: "3.00" },
    ]),
  });
  expect(rows(el)).toEqual([
    [expect.stringMatching(/Free beer.*2/), "", "€0.00"],
    [expect.stringMatching(/Beer.*3/), "", "€9.00"],
  ]);
});

it("offers no change to a dish or the bill where nothing can take it, or while money moves", async () => {
  for (const props of [{}, { discount: vi.fn(), moneyMoves: true }]) {
    const { find } = await mount({ bill: bill([wine]), ...props });
    expect(find("[data-table-menu]")).toBeNull();
    expect(find(".served-mark")).toBeNull();
    expect(find("[data-sent-row]")!.matches(":disabled")).toBe(true);
  }
});

it("offers neither a way to close the bill nor Refund while money moves", async () => {
  const close = { waiting: false, onPress: vi.fn() };
  const offered = async (props: Partial<TillReopenedBillScreen>) => {
    const { el } = await mount({ ...props, close, refund: vi.fn() });
    const pressable = "[data-foot], [data-give-back]:not([disabled])";
    return [...el.shadowRoot!.querySelectorAll(pressable)].map((each) => each.textContent.trim());
  };
  for (const moneyMoves of [false, true])
    expect(await offered({ bill: bill([wine]), moneyMoves })).toEqual(moneyMoves ? [] : ["Close"]);

  const [paid] = overpaid.balance.payments;
  const refunds = [{ id: "r-1", appliedAmount: "20.00", tipAmount: "0.00", state: "pending" }];
  const refunding = { ...overpaid.balance, payments: [{ ...paid, refunds }] } as BillBalance;
  const paying = { ...overpaid.balance, reserved: "5.00" } as BillBalance;
  expect(await offered({ bill: bill([wine], overpaid) })).toEqual(["Refund €20.00", "Close"]);
  for (const balance of [refunding, paying])
    expect(await offered({ bill: bill([wine], { balance }), moneyMoves: true })).toEqual([]);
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
  expect(discount).toHaveBeenCalledExactlyOnceWith({
    kind: "comp",
    target: expect.objectContaining({
      lineId: "wine-1",
      total: "20.00",
      unitTotal: null,
    }) as unknown,
  });
  await expect.poll(() => dish.getAttribute("aria-expanded")).toBe("false");
  expect(el.shadowRoot!.activeElement).toBe(dish);
});

it("discounts every portion a row stands for, and offers nothing on a dish already free", async () => {
  const discount = vi.fn();
  const beer = { ...wine, id: "beer", lineNo: 3, name: "Beer", unitPriceGross: "0" };
  const read = bill([wine, { ...wine, id: "wine-2", lineNo: 2 }, beer]);
  const { find } = await mount({ bill: read, discount });
  expect(find("[data-sent-line-comp]")).not.toBeNull();
  find("[data-sent-line-comp]")!.click();
  expect(discount.mock.lastCall![0]).toMatchObject({
    target: { lineIds: ["wine-1", "wine-2"], quantity: "2", total: "40.00", unitTotal: "20.00" },
  });

  const held: PendingDiscountView = {
    id: "d1",
    action: "comp",
    percentBp: null,
    amount: null,
    origin: "given",
    reasonName: "Late",
    target: { kind: "line", lineId: "wine-1" },
    lines: [
      { lineId: "wine-1", takes: "20.00" },
      { lineId: "wine-2", takes: "20.00" },
    ],
    takes: "40.00",
    holds: "yes",
  };
  read.bill = { ...read.bill, discounts: [held] };
  const { el } = await mount({ bill: { ...read }, discount });
  expect(rows(el)).toHaveLength(2);
  expect(el.shadowRoot!.querySelector("[data-sent-facts]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-sent-line-comp]")).toBeNull();
});

it("the bill's menu holds Discount the bill alone", async () => {
  const discount = vi.fn();
  const { el, find } = await mount({ bill: bill([wine]), discount });
  expect(el.shadowRoot!.querySelectorAll("[data-table-menu] [data-row-choice]")).toHaveLength(1);
  find("[data-discount-bill]")!.click();
  expect(discount).toHaveBeenCalledExactlyOnceWith({
    kind: "discount",
    target: {
      lineId: null,
      name: "Table 12 · 15 Oct",
      quantity: null,
      total: "20.00",
      unitTotal: null,
    },
  });
});

it("offers what is overpaid once, above its foot, with no Keep as tip for who may not keep it", async () => {
  const refund = vi.fn();
  const viewPayments = vi.fn();
  const { el, find } = await mount({ bill: bill([wine], overpaid), refund, viewPayments });
  const button = find("[data-give-back]")!;
  expect(button.textContent.trim()).toBe("Refund €20.00");
  expect(find("[data-view-payments]")).not.toBeNull();
  expect(find("[data-foot], [data-keep-as-tip]")).toBeNull();
  expect(el.shadowRoot!.querySelectorAll("[data-give-back]")).toHaveLength(1);
  button.click();
  expect(refund).toHaveBeenCalledExactlyOnceWith("20.00");
  expect(viewPayments).not.toHaveBeenCalled();
  find("[data-view-payments]")!.click();
  expect(viewPayments).toHaveBeenCalledOnce();
  expect(refund).toHaveBeenCalledOnce();
});

it.each([
  ["owes and holds no money", "40.00", "0.00", "40.00", "Total €40.00 Still to pay €40.00"],
  ["owes the rest", "40.00", "15.00", "25.00", "Total €40.00 Paid €15.00 Still to pay €25.00"],
  ["owes nothing, at €0.00", "0.00", "0.00", "0.00", undefined],
])(
  "says under its dishes what a bill owes, and keeps Close: %s",
  async (_, total, received, outstanding, shown) => {
    const balance: BillBalance = {
      ...settled,
      status: "open",
      total,
      received,
      outstanding,
      payments: [],
    };
    const { find } = await mount({
      bill: bill([wine], { balance }),
      close: { waiting: false, onPress() {} },
    });
    expect(find("[data-bill-totals]")?.textContent.replace(/\s+/g, " ").trim()).toBe(shown);
    expect(find("[data-foot=reopened-close]")).not.toBeNull();
  },
);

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

it.each(["20.00", "5.00"])(
  "shows the amount once while a card refund of €%s of the €20.00 has no answer",
  async (appliedAmount) => {
    const said = (el: Element) =>
      el.shadowRoot!.querySelector(".bill-order-totals > [role=status]")?.textContent.trim();
    const { el } = await mount({ bill: bill([wine], overpaid) });
    expect(said(el)).toBeUndefined();

    const [paid] = overpaid.balance.payments;
    const refunds = [{ id: "r-1", appliedAmount, tipAmount: "0.00", state: "pending" }];
    const balance = { ...overpaid.balance, payments: [{ ...paid, refunds }] } as BillBalance;
    const waiting = await mount({ bill: bill([wine], { balance }), moneyMoves: true });
    expect(said(waiting.el)).toBeUndefined();
    expect(waiting.find("[data-pay-refunding]")?.textContent.replace(/\s+/g, " ").trim()).toBe(
      "Card refund in progress −\u2060€" + appliedAmount,
    );
  },
);

it("cuts a long place in its title, and never the day", async () => {
  const title = async (place: string) => {
    const read = bill([wine], { place: [place], paidAt: "2026-10-15T20:41:00.000Z" });
    const { el, find } = await mount({
      bill: read,
      timeZone: "Europe/Madrid",
      discount: vi.fn(),
    });
    el.style.inlineSize = "320px";
    const name = find("[data-title-name]")!;
    expect(name.textContent).toBe(`${place} · 15 Oct`);
    const [where, day] = [...name.children] as HTMLElement[];
    expect(day!.textContent).toBe(" · 15 Oct");
    expect(day!.scrollWidth).toBeLessThanOrEqual(day!.clientWidth);
    const bar = find("wt-top-bar")!.getBoundingClientRect();
    expect(day!.getBoundingClientRect().right).toBeLessThan(bar.right - 48);
    expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
    return where!.scrollWidth > where!.clientWidth;
  };
  expect(await title("Private terrace, the long table by the fountain")).toBe(true);
  expect(await title("Table 12")).toBe(false);
});

it("draws no arrow beside a dish already free, which cannot be pressed", async () => {
  const beer = { ...wine, id: "beer", lineNo: 2, name: "Beer", unitPriceGross: "0" };
  const { el } = await mount({ bill: bill([wine, beer]), discount: vi.fn() });
  const offered = [...el.shadowRoot!.querySelectorAll(".sent-row")].map((row) => [
    row.querySelector("[data-sent-row]")!.matches(":enabled"),
    row.querySelector(".served-mark") !== null,
  ]);
  expect(offered).toEqual([
    [true, true],
    [false, false],
  ]);
});
