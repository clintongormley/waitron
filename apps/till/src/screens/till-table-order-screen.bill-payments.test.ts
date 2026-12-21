import { openSentDish, sentPanelFor } from "./till-table-order-screen.sent.test-helpers.js";
import { chooseInvoiceFromTableMenu } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { sentFacts } from "../../test/open-sent-row.js";
import { cardPaymentOf } from "../../test/bill-pay-app.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { decimal, formatMoney } from "@waitron/shared";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./till-table-order-screen.js";
import type { BillPayDetail, TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TillTenderPay } from "../widgets/tender-pay.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { CurrentOrders, OrderGroup, TabLine } from "../api/kitchen-api.js";
import { currentGroup, row } from "./till-table-order-screen.current-orders.test-helpers.js";
import { beer as draftBeer, resized, showView } from "./till-table-order-screen.test-helpers.js";
import { DraftStore } from "../state/draft-sync.js";
import { payPortionGroups } from "../state/items-paid.js";
import { payUnsent } from "../widgets/refusal-box.test-helpers.js";

const money = (amount: string) => formatMoney(decimal(amount), currentLocale());
const text = (node: Element | null) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();

const party: TableParty = {
  kitchenNote: { scope: { partyId: "v1" }, note: null, revision: 0, ownerRevision: 4 },
  id: "v1",
  revision: 4,
  guestCount: 3,
  state: "open",
  name: null,
  displayName: "4",
  openingBillId: "wo-4",
  outstanding: "45.00",
  billCount: 1,
  tableIds: ["t4"],
  unsentDrafts: [],
  reminder: null,
};

const untouched: PartyBill = {
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  workingOrderId: "wo-4",
  revision: 0,
  invoiceType: "F2",
  recipient: null,
  partyId: "v1",
  label: null,
  billNumber: 1,
  billName: null,
  status: "open",
  total: "45.00",
  outstanding: "45.00",
  hasPayments: false,
  receiptAvailable: false,
};
const partlyPaid: PartyBill = { ...untouched, outstanding: "39.00", hasPayments: true };

function line(over: Partial<TabLine>): TabLine {
  return {
    customerName: "Customer name",
    changesAfterSending: null,
    stationId: null,
    movable: false,
    id: `line-${over.lineNo}`,
    groupId: null,
    lineNo: 1,
    productId: "p",
    quantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "1.00",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: null,
    note: null,
    listId: null,
    menuItemId: null,
    parentProductId: null,
    ...over,
  };
}

const paella = line({ lineNo: 1, name: "Paella", unitPriceGross: "30.00" });
const beer = line({ lineNo: 2, name: "Beer", quantity: "3.000", unitPriceGross: "3.00" });
const tiramisu = line({ lineNo: 3, name: "Tiramisu", unitPriceGross: "6.00", groupId: "g-2" });

function balance(over: Partial<BillBalance> = {}): BillBalance {
  return {
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "45.00",
    received: "6.00",
    reserved: "0.00",
    outstanding: "39.00",
    tips: "0.00",
    payments: [],
    ...over,
  };
}

async function mountScreen(over: Partial<TillTableOrderScreen> = {}) {
  const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
    products: [],
    lines: [paella, beer, tiramisu],
    orderId: "wo-4",
    party,
    bills: [untouched],
    ...over,
  });
  return el;
}

function capture<T>(el: TillTableOrderScreen, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

const press = async (el: TillTableOrderScreen, selector: string) => {
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
};

const offeredLines = [
  { lineNo: 1, lineId: "line-1", name: "Paella", quantity: "1", total: "30.00", unitTotal: null },
  { lineNo: 2, lineId: "line-2", name: "Beer", quantity: "3", total: "9.00", unitTotal: "3.00" },
  { lineNo: 3, lineId: "line-3", name: "Tiramisu", quantity: "1", total: "6.00", unitTotal: null },
];

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("till-table-order-screen: the ways to pay part of a bill", () => {
  it("a bill offers no Full invoice while full invoices are off", async () => {
    const el = await mountScreen();

    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-choose-bill-invoice]")).toBeNull();
    expect(el.shadowRoot!.querySelector(".bill-choices")).toBeNull();
  });

  it("offers the bill's Full invoice choice only when full invoices are on", async () => {
    const off = await mountScreen();
    expect(off.shadowRoot!.querySelector("[data-choose-bill-invoice]")).toBeNull();
    cleanupWidgets();
    const on = await mountScreen({ fullInvoices: true });
    expect(on.shadowRoot!.querySelector("[data-choose-bill-invoice]")).not.toBeNull();
  });

  it("offers Full invoice in the bill menu for a partly paid bill and identifies the bill to change", async () => {
    const el = await mountScreen({
      bills: [partlyPaid],
      billBalance: balance(),
      fullInvoices: true,
    });
    const asked = capture<{ workingOrderId: string; revision: number }>(el, "choose-bill-invoice");

    const button = el.shadowRoot!.querySelector<HTMLElement>(
      "[data-table-menu] [data-choose-bill-invoice]",
    );
    expect(button?.querySelector("wt-menu-row")?.label).toBe(t("invoice.full"));
    await chooseInvoiceFromTableMenu(el);

    expect(asked).toEqual([{ workingOrderId: "wo-4", revision: 0 }]);
  });

  it("opens Whole bill for the remainder of a partly paid bill", async () => {
    const el = await mountScreen({ bills: [partlyPaid], billBalance: balance() });
    const asked = capture<BillPayDetail>(el, "bill-pay");

    const rest = el.shadowRoot!.querySelector<HTMLElement>(
      "[data-order-foot-bar] [data-pay-sheet]",
    )!;
    expect(text(rest)).toBe(`${t("action.pay")} ${money("39.00")}`);
    await press(el, "[data-pay-sheet]");

    expect(asked).toEqual([{ way: "whole", lines: offeredLines }]);
    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    expect(
      el.shadowRoot!.querySelector('[data-bill-payments] [data-open-bill-pay="items"]'),
    ).toBeNull();
  });

  it("A1762: offers two Croquettes, one made free, as two rows to pay from", async () => {
    const croquette = (lineNo: number) =>
      line({
        lineNo,
        name: "Croquettes",
        productId: "croquettes",
        unitPriceGross: "3.33",
        priceQuantity: "1.000",
        sentAt: "2026-12-07T12:00:00.000Z",
        portion: true,
      });
    const el = await mountScreen({
      lines: [croquette(1), croquette(2)],
      bills: [
        {
          ...untouched,
          discounts: [
            {
              id: "d1",
              lines: [{ lineId: "line-1", takes: "3.33" }],
              target: { kind: "line", lineId: "line-1" },
              action: "comp",
              percentBp: null,
              amount: null,
              takes: "3.33",
              holds: "yes",
              origin: "given",
              reasonName: "Free",
            },
          ],
        },
      ],
    });
    const asked = capture<BillPayDetail>(el, "bill-pay");

    await press(el, "[data-pay-sheet]");

    expect(
      payPortionGroups(asked[0]!.lines).map((group) => group.map(({ lineId }) => lineId)),
    ).toEqual([["line-1"], ["line-2"]]);
    expect(asked[0]!.lines.map(({ total, owed }) => [total, owed])).toEqual([
      ["3.33", "0.00"],
      ["3.33", undefined],
    ]);
  });

  it("says what a partly paid bill has received so far", async () => {
    const el = await mountScreen({ bills: [partlyPaid], billBalance: balance() });
    expect(text(el.shadowRoot!.querySelector("[data-bill-received]"))).toContain(money("6.00"));
  });

  it("says nothing of money received when the balance read is another bill's", async () => {
    const el = await mountScreen({
      bills: [partlyPaid],
      billBalance: balance({ workingOrderId: "wo-other" }),
    });
    expect(el.shadowRoot!.querySelector("[data-bill-received]")).toBeNull();
  });
});

describe("till-table-order-screen: Pay on a handheld (A796 default 2)", () => {
  it("draws one Pay for an open bill in place of the pay card and the part-payment buttons", async () => {
    const el = await mountScreen({ handheld: true });
    const asked = capture<BillPayDetail>(el, "bill-pay");

    const sheets = el.shadowRoot!.querySelectorAll<HTMLElement>("[data-pay-sheet]");
    expect(sheets).toHaveLength(1);
    expect(text(sheets[0]!)).toBe(`${t("action.pay")} ${money("45.00")}`);
    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-open-bill-pay]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-rest]")).toBeNull();
    await press(el, "[data-pay-sheet]");

    expect(asked).toEqual([{ way: "whole", lines: offeredLines }]);
  });

  it("draws one Pay beside a partly paid bill's amount and bill choices", async () => {
    const el = await mountScreen({
      handheld: true,
      bills: [partlyPaid],
      billBalance: balance(),
      fullInvoices: true,
    });

    expect(text(el.shadowRoot!.querySelector("[data-bill-totals] [data-last]"))).toBe(
      `Still to pay ${money("39.00")}`,
    );
    expect(el.shadowRoot!.querySelector("[data-bill-received]")).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector("[data-table-menu] [data-choose-bill-invoice]"),
    ).not.toBeNull();
    expect(el.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("[data-pay-rest]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-open-bill-pay]")).toBeNull();
  });

  it("draws one Pay for a presented bill, which asks for the presented bill's sheet", async () => {
    const el = await mountScreen({ handheld: true, bills: [{ ...untouched, status: "placed" }] });
    const presented = capture<{ workingOrderId: string }>(el, "pay-presented");
    const asked = capture<BillPayDetail>(el, "bill-pay");

    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
    await press(el, "[data-pay-sheet]");

    expect(presented).toEqual([{ workingOrderId: "wo-4" }]);
    expect(asked).toEqual([]);
  });

  it.each([false, true])(
    "a printed bill's Pay asks for the bill Pay window (holding a payment: %s)",
    async (holding) => {
      const printed: PartyBill = {
        ...untouched,
        status: "placed",
        receiptAvailable: true,
        invoiceNumber: "A/7",
        amountDue: "45.00",
        stillOwed: "45.00",
        ...(holding
          ? { outstanding: "40.00", stillOwed: "40.00", hasPayments: true, holdsMoney: true }
          : {}),
      };
      const el = await mountScreen({ handheld: true, bills: [printed] });
      const presented = capture<{ workingOrderId: string }>(el, "pay-presented");
      const asked = capture<BillPayDetail>(el, "bill-pay");

      expect(el.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
      await press(el, "[data-pay-sheet]");

      expect(presented).toEqual([]);
      expect(asked).toEqual([expect.objectContaining({ way: "whole" })]);
    },
  );

  it("draws one Pay for a presented bill's unanswered whole payment, which asks for its sheet", async () => {
    const confirmation = {
      tender: { method: "cash" as const, amount: "50.00" },
      outstanding: "45.00",
      guestCount: 3,
    };
    const el = await mountScreen({
      handheld: true,
      bills: [{ ...untouched, status: "placed" }],
      paymentConfirmation: confirmation,
      fullInvoices: true,
    });
    const presented = capture<{ workingOrderId: string }>(el, "pay-presented");

    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-choose-bill-invoice]")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
    await press(el, "[data-pay-sheet]");

    expect(presented).toEqual([{ workingOrderId: "wo-4" }]);
  });

  it("keeps the pay card's recovery for an unanswered whole payment", async () => {
    const confirmation = {
      tender: { method: "cash" as const, amount: "50.00" },
      outstanding: "45.00",
      guestCount: 3,
    };
    const el = await mountScreen({ handheld: true, paymentConfirmation: confirmation });

    const tender = el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay");
    expect(tender).not.toBeNull();
    expect(tender!.confirmation).toBe(confirmation);
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).toBeNull();
  });

  it("draws the same Pay entry without a handheld", async () => {
    const el = await mountScreen();
    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-open-bill-pay]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
  });
});

describe("till-table-order-screen: a held dish on a part-paid bill", () => {
  it("keeps a held dish held in Sent and in its ⋮ sheet", async () => {
    const held: OrderGroup = {
      courseIds: [],
      id: "g-2",
      position: 2,
      displayNumber: 2,
      numberPartyId: "v1",
      state: "held",
      lineIds: ["line-3"],
      summary: "1 × Tiramisu",
      firedAt: null,
      remindAt: null,
    };
    const currentOrders: CurrentOrders = {
      hasGroups: true,
      nextDisplayNumber: 3,
      retainedCourses: [],
      groups: [
        currentGroup("g-2", 2, "held", [
          row("line-3", "Tiramisu", "1.000", {
            lineNo: 3,
            released: false,
            kitchen: {
              stationId: null,
              movable: false,
              state: "queued",
              firedAt: null,
            },
          }),
        ]),
      ],
      ungrouped: [],
      revision: 1,
      reminder: null,
    };
    const el = await mountScreen({
      bills: [partlyPaid],
      groups: [held],
      currentOrders,
      billBalance: balance(),
    });

    await openSentDish(el, "line-3", "held");
    expect(sentFacts(await sentPanelFor(el)).subtitle).toContain(t("table.group_held"));
  });
});

describe("till-table-order-screen: a bill paid elsewhere or paid too much", () => {
  const overpaidBill: PartyBill = {
    ...untouched,
    total: "10.00",
    outstanding: "0.00",
    overpaid: "5.00",
    hasPayments: true,
  };
  /** Paid by card, which Keep as tip can put a tip on. */
  const byCard = [cardPaymentOf({ applied: "50.00" })];
  const overpaidBalance = balance({
    total: "10.00",
    received: "15.00",
    outstanding: "-5.00",
    overpaid: "5.00",
    payments: byCard,
  });
  const totalsOf = (el: TillTableOrderScreen) =>
    [...el.shadowRoot!.querySelectorAll("[data-bill-totals] dt, [data-bill-totals] dd")].map(text);

  it("shows the part payment and the amount still owed on the selected bill", async () => {
    const el = await mountScreen({ bills: [partlyPaid], billBalance: balance() });

    expect(totalsOf(el)).toEqual([
      "Total",
      money("45.00"),
      "Paid",
      money("6.00"),
      "Still to pay",
      money("39.00"),
    ]);
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-bill-payments]")).toBeNull();
    expect(
      el.shadowRoot!.querySelector("[data-bill-received]")?.closest("[data-bill-totals]"),
    ).not.toBeNull();
  });

  it("shows one amount still to pay for a person who may not take payment", async () => {
    const el = await mountScreen({
      bills: [partlyPaid],
      billBalance: balance({ outstanding: "39.0" }),
      canSettle: false,
    });

    expect(totalsOf(el)).toContain(money("39.00"));
    expect(el.shadowRoot!.querySelector("[data-order-amount], [data-pay-sheet]")).toBeNull();
  });

  it("offers Retry when an overpaid bill's balance read has failed", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(390, 844);
    const el = await mountScreen({ bills: [overpaidBill], billBalanceFailed: true });
    const right = (selector: string) =>
      el.shadowRoot!.querySelector(selector)!.getBoundingClientRect().right;
    expect(right("[data-first-read-failed]")).toBeCloseTo(right('[data-foot="send"]'));
    const retry = capture(el, "bill-balance-retry");

    expect(el.shadowRoot!.querySelector("[data-pay-sheet], [data-pay-rest]")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    await press(el, ".bill-order-totals [data-first-read-failed] [data-first-read-retry]");
    expect(retry).toHaveLength(1);
  });

  it("shows a reserved card payment separately before offering an overpayment to settle", async () => {
    const el = await mountScreen({
      bills: [overpaidBill],
      billBalance: balance({
        total: "10.00",
        received: "5.00",
        reserved: "10.00",
        outstanding: "-5.00",
        overpaid: "5.00",
      }),
      tipsEnabled: true,
    });

    expect(totalsOf(el)).toEqual([
      "Total",
      money("10.00"),
      "Paid",
      money("5.00"),
      "Card payment in progress",
      money("10.00"),
    ]);
    expect(el.shadowRoot!.querySelector("[data-give-back]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-keep-as-tip]")).toBeNull();
  });

  it("an open bill being paid elsewhere says which bill", async () => {
    const el = await mountScreen({
      bills: [partlyPaid],
      billBalance: balance({ beingPaidOn: { billId: "wo-9", billNumber: 3 } }),
    });

    expect(text(el.shadowRoot!.querySelector("[data-being-paid-on]"))).toBe("Being paid on Bill 3");
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
  });

  it("says nothing of another bill's balance", async () => {
    const el = await mountScreen({
      bills: [overpaidBill],
      billBalance: {
        ...overpaidBalance,
        workingOrderId: "wo-5",
        beingPaidOn: { billId: "wo-9", billNumber: 3 },
      },
    });

    expect(el.shadowRoot!.querySelector("[data-being-paid-on]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-overpaid]")).toBeNull();
  });

  it.each([
    ["at till width", {}],
    ["on a handheld", { handheld: true }],
  ] as const)("an overpaid bill says by how much and offers no Pay, %s", async (_case, over) => {
    const el = await mountScreen({
      ...over,
      bills: [overpaidBill],
      billBalance: overpaidBalance,
      tipsEnabled: true,
      fullInvoices: true,
    });

    expect(totalsOf(el)).toEqual([
      "Total",
      money("10.00"),
      "Paid",
      money("15.00"),
      "Overpaid",
      money("5.00"),
    ]);
    expect(el.shadowRoot!.querySelector("[data-table-menu]")?.getAttribute("sheet-heading")).toBe(
      `Bill 1 · ${money("5.00")} overpaid`,
    );
    expect(el.shadowRoot!.querySelector("[data-overpaid] p:not([data-closes-bill])")).toBeNull();
    const note = getComputedStyle(el.shadowRoot!.querySelector("[data-closes-bill]")!);
    expect([note.textAlign, note.fontSize, note.marginBlockStart]).toEqual([
      "center",
      "12px",
      "12px",
    ]);
    expect(text(el.shadowRoot!.querySelector("[data-overpaid] [data-closes-bill]"))).toBe(
      `Either one closes Bill 1 at ${money("10.00")}.`,
    );
    expect(text(el.shadowRoot!.querySelector("[data-give-back]"))).toBe(`Refund ${money("5.00")}`);
    expect(text(el.shadowRoot!.querySelector("[data-keep-as-tip]"))).toBe(
      `Keep ${money("5.00")} as tip`,
    );
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-rest]")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-bill-actions] .pay")).toBeNull();
  });

  it.each([
    ["3.00", "48.00", "Overpaid", "2.00"],
    ["5.00", "50.00", null, null],
    ["9.00", "54.00", "Still to pay", "4.00"],
  ])(
    "counts a new €%s dish in the one bill total and hides settlement",
    async (price, total, label, remainder) => {
      const draftStore = new DraftStore();
      draftStore.addProduct({ ...draftBeer, unitPrice: price }, "1");
      const el = await mountScreen({
        bills: [{ ...overpaidBill, total: "45.00" }],
        billBalance: balance({ received: "50.00", outstanding: "-5.00", overpaid: "5.00" }),
        draftStore,
        tipsEnabled: true,
      });

      expect(totalsOf(el)).toEqual([
        "Total",
        money(total),
        "Paid",
        money("50.00"),
        ...(remainder === null ? [] : [label, money(remainder)]),
      ]);
      expect(el.shadowRoot!.querySelector("[data-give-back], [data-keep-as-tip]")).toBeNull();
      expect(el.shadowRoot!.querySelector(".bill-order-totals p")).toBeNull();
      const pay = el.shadowRoot!.querySelector("[data-pay-sheet]");
      if (label !== "Still to pay" || remainder === null) {
        expect(pay).toBeNull();
      } else {
        const total = getComputedStyle(el.shadowRoot!.querySelector("[data-bill-totals] dd")!);
        const amount = getComputedStyle(el.shadowRoot!.querySelector("[data-last] dd")!);
        const term = getComputedStyle(el.shadowRoot!.querySelector("[data-last] dt")!);
        expect.soft(total.fontSize).toBe("14px");
        expect.soft(term.fontSize).toBe("22px");
        expect.soft(amount.fontSize).toBe("22px");
        expect.soft(term.color).toBe(amount.color);
        expect(text(pay)).toBe(`${t("action.pay")} ${money(remainder)}`);
        const asked = capture<BillPayDetail>(el, "bill-pay");
        await press(el, "[data-pay-sheet]");
        expect(text(await payUnsent())).toContain(
          "This bill cannot be paid while it has unsent dishes.",
        );
        expect(asked).toEqual([]);
      }
      expect(el.shadowRoot!.querySelector("[data-bill-switcher]")).toBeNull();
    },
  );

  it("with tips off Keep is offered beside Give back", async () => {
    const el = await mountScreen({ bills: [overpaidBill], billBalance: overpaidBalance });

    expect(el.shadowRoot!.querySelector("[data-give-back]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-keep-as-tip]")).not.toBeNull();
  });

  it("stacks the two refund choices on a phone and fits equal buttons side by side at till width", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    setLocale("es");
    try {
      for (const width of [390, 1024]) {
        await page.viewport(width, 860);
        const el = await mountScreen({
          bills: [{ ...overpaidBill, overpaid: "10.00" }],
          billBalance: balance({
            total: "10.00",
            received: "20.00",
            outstanding: "-10.00",
            overpaid: "10.00",
            payments: byCard,
          }),
          handheld: width === 390,
          tipsEnabled: true,
        });
        await resized(el);
        await showView(el, "order", { ifShown: true });
        const boxOf = (selector: string) =>
          el
            .shadowRoot!.querySelector(selector)!
            .shadowRoot!.querySelector("button")!
            .getBoundingClientRect();
        const refund = boxOf("[data-give-back]");
        const tip = boxOf("[data-keep-as-tip]");
        expect(refund.width).toBeCloseTo(tip.width);
        expect(refund.height).toBeGreaterThanOrEqual(44);
        expect(refund.height).toBeCloseTo(tip.height);
        if (width === 390) expect(tip.top).toBeGreaterThan(refund.bottom);
        else expect(tip.top).toBeCloseTo(refund.top);
        cleanupWidgets();
      }
    } finally {
      setLocale("en");
      await page.viewport(...viewport);
    }
  });

  it.each(["open", "placed"] as const)(
    "waiting refund includes the remaining tip (%s)",
    async (status) => {
      const bill: PartyBill = {
        ...overpaidBill,
        status,
        cancelled: true,
        total: "0.00",
        overpaid: "6.00",
      };
      const el = await mountScreen({
        bills: [bill, { ...bill, workingOrderId: "wo-5", billNumber: 2 }],
        billBalance: balance({
          status,
          cancelled: true,
          total: "0.00",
          received: "6.00",
          tips: "1.00",
          outstanding: "0.00",
          overpaid: "6.00",
          payments: [cardPaymentOf({ applied: "6.00", tip: "1.00" })],
        }),
      });
      const full = money("7.00");
      const button = el.shadowRoot!.querySelector("[data-give-back]")!;
      const totals = el.shadowRoot!.querySelector("[data-bill-totals]")!;
      expect(button.getBoundingClientRect().top).toBeGreaterThan(
        totals.getBoundingClientRect().bottom,
      );
      const row = (id: string) =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
          `[data-switch-bill="${id}"] wt-menu-row`,
        )!;
      expect.soft(totalsOf(el)).toEqual(["Total", money("0.00"), "Paid", full, "Overpaid", full]);
      expect.soft(text(el.shadowRoot!.querySelector("[data-give-back]"))).toBe(`Refund ${full}`);
      expect
        .soft(el.shadowRoot!.querySelector("[data-table-menu]")?.getAttribute("sheet-heading"))
        .toBe(`Bill 1 · ${full} overpaid`);
      expect.soft(row("wo-4").value).toBe(`${full} overpaid`);
      expect(row("wo-5").value).toBeUndefined();
    },
  );

  it("a bill that comes to nothing offers both actions", async () => {
    const el = await mountScreen({
      bills: [{ ...overpaidBill, total: "0.00", overpaid: "15.00" }],
      billBalance: balance({
        total: "0.00",
        received: "15.00",
        outstanding: "-15.00",
        overpaid: "15.00",
        payments: [cardPaymentOf({ applied: "15.00" })],
      }),
      tipsEnabled: true,
    });

    expect(text(el.shadowRoot!.querySelector("[data-give-back]"))).toBe(`Refund ${money("15.00")}`);
    expect(el.shadowRoot!.querySelector("[data-keep-as-tip]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
  });

  it.each([false, true])("closes after a full refund (handheld: %s)", async (handheld) => {
    const viewport = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(handheld ? 390 : 1280, 900);
      const el = await mountScreen({
        handheld,
        takesCash: !handheld,
        bills: [{ ...untouched, hasPayments: true, total: "0.00", outstanding: "0.00" }],
        lines: [line({ name: "Cake", unitPriceGross: "0.00" })],
        billBalance: balance({ total: "0.00", outstanding: "0.00", received: "0.00" }),
      });
      const requested = capture(el, "pay-tab");
      const tender = el.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay");
      expect(tender).not.toBeNull();
      expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).toBeNull();
      expect(tender!.shadowRoot!.querySelector('[name="guests"]')).toBeNull();
      tender!.shadowRoot!.querySelector<HTMLElement>(handheld ? ".pay-card" : ".pay")!.click();
      await tender!.updateComplete;
      tender!.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();

      expect(requested).toEqual([
        handheld
          ? { method: "card", amount: "0.00", externalProvider: "other" }
          : { method: "cash", amount: "0" },
      ]);
      expect(requested[0]).not.toHaveProperty("guestCount");
    } finally {
      await page.viewport(...viewport);
    }
  });

  it("someone who may not take payments is offered Give back but not Keep as tip", async () => {
    const el = await mountScreen({
      bills: [overpaidBill],
      billBalance: overpaidBalance,
      tipsEnabled: true,
      takesPayment: false,
    });

    expect(el.shadowRoot!.querySelector("[data-give-back]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-keep-as-tip]")).toBeNull();
  });

  it("Refund on the bill asks to open the direct refund for its excess", async () => {
    const el = await mountScreen({ bills: [overpaidBill], billBalance: overpaidBalance });
    const seen: CustomEvent[] = [];
    el.addEventListener("table-give-back", (event) => seen.push(event as CustomEvent));

    await press(el, "[data-give-back]");

    expect(seen.map((event) => event.detail)).toEqual([{ excess: "5.00" }]);
    expect(seen[0]!.bubbles).toBe(true);
    expect(seen[0]!.composed).toBe(true);
  });

  it("Keep as tip asks for the tip it shows to be kept of the excess", async () => {
    const el = await mountScreen({
      bills: [overpaidBill],
      billBalance: overpaidBalance,
      tipsEnabled: true,
    });
    const asked = capture<unknown>(el, "keep-as-tip");

    await press(el, "[data-keep-as-tip]");

    expect(asked).toEqual([{ overpaid: "5.00" }]);
  });

  it("Keep as tip is quiet while it is out", async () => {
    const el = await mountScreen({
      bills: [overpaidBill],
      billBalance: overpaidBalance,
      tipsEnabled: true,
      overpaidBusy: true,
    });
    const disabled = (selector: string) =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(selector)!.disabled;

    expect(disabled("[data-give-back]")).toBe(true);
    expect(disabled("[data-keep-as-tip]")).toBe(true);
  });
});
