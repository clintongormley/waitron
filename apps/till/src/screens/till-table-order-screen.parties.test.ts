import {
  billChoiceText,
  openPartyMenu,
} from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decimal, formatMoney } from "@waitron/shared";
import { cleanupWidgets, mountWidget, panelBackButton } from "../widgets/test-helpers.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./till-table-order-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TableParty, PartyBill, TableState } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";

const money = (amount: string) => formatMoney(decimal(amount), currentLocale());

const party: TableParty = {
  kitchenNote: { scope: { partyId: "v1" }, note: null, revision: 0, ownerRevision: 4 },
  id: "v1",
  revision: 4,
  guestCount: 3,
  state: "open",
  name: "Ana",
  displayName: "Ana",
  openingBillId: "wo-check",
  outstanding: "30.00",
  billCount: 2,
  tableIds: ["t4"],
  unsentDrafts: [],
  reminder: null,
};

const paidTab: PartyBill = {
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  workingOrderId: "wo-tab",
  revision: 0,
  invoiceType: "F2",
  recipient: null,
  partyId: "v1",
  label: null,
  billNumber: 1,
  billName: null,
  status: "settled",
  total: "14.00",
  outstanding: "0.00",
  hasPayments: false,
  receiptAvailable: true,
};
const check: PartyBill = {
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  workingOrderId: "wo-check",
  revision: 0,
  invoiceType: "F2",
  recipient: null,
  partyId: "v1",
  label: null,
  billNumber: 2,
  billName: null,
  status: "open",
  total: "30.00",
  outstanding: "30.00",
  hasPayments: false,
  receiptAvailable: false,
};
const abandoned: PartyBill = {
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  workingOrderId: "wo-gone",
  revision: 0,
  invoiceType: "F2",
  recipient: null,
  partyId: "v1",
  label: null,
  billNumber: null,
  billName: null,
  status: "abandoned",
  total: "0.00",
  outstanding: "0.00",
  hasPayments: false,
  receiptAvailable: false,
};

const wine: TabLine = {
  changesAfterSending: null,
  stationId: null,
  movable: false,
  id: "line-1",
  groupId: null,
  lineNo: 1,
  productId: "vino",
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "30.00",
  servedAt: null,
  courseId: null,
  sentAt: null,
  firedAt: null,
  state: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
};

async function mountScreen(over: Partial<TillTableOrderScreen> = {}) {
  const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
    products: [],
    lines: [],
    orderId: "wo-tab",
    party: party,
    bills: [paidTab, check, abandoned],
    ...over,
  });
  return el;
}

const shadow = (el: TillTableOrderScreen) => el.shadowRoot!;
/** A bill's row in the bill switcher. */
const row = (el: TillTableOrderScreen, id: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-bill-switcher] [data-switch-bill="${id}"]`);
const rowText = (el: TillTableOrderScreen, id: string, part: "label" | "owes") =>
  billChoiceText(row(el, id)!, part === "owes" ? "value" : "label");

const menu = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;

function capture(el: TillTableOrderScreen, type: string): unknown[] {
  const seen: unknown[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent).detail));
  return seen;
}

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

describe("till-table-order-screen: the party's bills", () => {
  it("lists every bill with what it still owes, and no table still-to-pay while one bill owes", async () => {
    const el = await mountScreen();

    expect(shadow(el).querySelectorAll("[data-switch-bill]")).toHaveLength(2);
    expect(rowText(el, "wo-tab", "owes")).toBe(t("table.bill_paid"));
    const paidRow = row(el, "wo-tab")!.querySelector("wt-menu-row")!.shadowRoot!;
    expect(paidRow.querySelector('wt-icon[name="check"]')).not.toBeNull();
    expect(rowText(el, "wo-check", "owes")).toBe(money("30.00"));
    expect(shadow(el).querySelector("[data-party-outstanding]")).toBeNull();
  });

  it("names each bill by the number it holds", async () => {
    const el = await mountScreen();

    expect(rowText(el, "wo-tab", "label")).toBe(t("floor.unsent_bill").replace("{n}", "1"));
    expect(rowText(el, "wo-check", "label")).toBe(t("floor.unsent_bill").replace("{n}", "2"));
  });

  it("A803 bill names: lists bills by the number each holds and adds the name staff gave one", async () => {
    const el = await mountScreen({
      bills: [
        { ...check, billName: "Clint" },
        { ...paidTab, status: "open", outstanding: "14.00" },
      ],
    });

    expect(
      [...shadow(el).querySelectorAll("[data-switch-bill]")].map((option) =>
        billChoiceText(option, "label"),
      ),
    ).toEqual([
      t("floor.unsent_bill").replace("{n}", "1"),
      `${t("floor.unsent_bill").replace("{n}", "2")} · Clint`,
    ]);
  });

  it("names an unnamed party's bills by number, and never after a bill's own label", async () => {
    const el = await mountScreen({
      party: { ...party, name: null, displayName: "Table 4, 5" },
      bills: [paidTab, { ...check, label: "Table 4" }],
    });

    expect(rowText(el, "wo-check", "label")).toBe(t("floor.unsent_bill").replace("{n}", "2"));
  });

  it.each(["en", "es"] as const)("shows no New orders tag on any bill in %s", async (locale) => {
    setLocale(locale);
    const el = await mountScreen();

    expect(row(el, "wo-check")!.querySelector("[data-bill-main]")).toBeNull();
    expect(row(el, "wo-tab")!.querySelector("[data-bill-main]")).toBeNull();
    const picker = shadow(el).querySelector("[data-bill-switcher]")!;
    const labels = [...picker.querySelectorAll("[data-switch-bill]")].map((option) =>
      billChoiceText(option, "label"),
    );
    expect([picker.textContent, ...labels].join(" ")).not.toContain(
      locale === "en" ? "New orders" : "Pedidos nuevos",
    );
  });

  it("marks no bill when the party has no main bill until its next order", async () => {
    const el = await mountScreen({ party: { ...party, openingBillId: null } });

    expect(shadow(el).querySelector("[data-bill-main]")).toBeNull();
  });

  it("leaves out a bill that was abandoned, which nobody pays", async () => {
    const el = await mountScreen();

    expect(row(el, "wo-gone")).toBeNull();
  });

  it("offers a copy of a paid bill's receipt", async () => {
    const el = await mountScreen();
    const asked = capture(el, "reprint-bill");

    menu(el).querySelector<HTMLElement>("[data-bill-receipt]")!.click();

    expect(asked).toEqual([{ workingOrderId: "wo-tab" }]);
    el.orderId = "wo-check";
    await el.updateComplete;
    expect(menu(el).querySelector("[data-bill-receipt]")).toBeNull();
  });

  it("offers to take payment for another unpaid bill of the party", async () => {
    const el = await mountScreen();
    const asked = capture(el, "switch-bill");

    row(el, "wo-check")!.click();
    row(el, "wo-tab")!.click();

    expect(asked).toEqual([{ workingOrderId: "wo-check" }]);
  });

  it("marks the bill on screen and leaves payment to Pay below", async () => {
    const el = await mountScreen({ orderId: "wo-check", lines: [wine] });
    const asked = capture(el, "switch-bill");

    expect(row(el, "wo-check")!.getAttribute("aria-checked")).toBe("true");
    row(el, "wo-check")!.click();
    expect(asked).toEqual([]);
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
  });

  it("hides Pay when the bill on screen is already paid", async () => {
    const el = await mountScreen();

    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).toBeNull();
  });

  it("shows no bill switcher for a tab that belongs to no party", async () => {
    const el = await mountScreen({ party: null, bills: [] });

    expect(el.shadowRoot!.querySelector("[data-bill-switcher]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
  });
});

describe("till-table-order-screen: paying a bill by its state", () => {
  const placed: PartyBill = { ...check, workingOrderId: "wo-placed", status: "placed" };
  const partlyPaid: PartyBill = {
    ...check,
    workingOrderId: "wo-part",
    outstanding: "10.00",
    hasPayments: true,
  };

  it("offers Take payment for a presented bill of the party", async () => {
    const el = await mountScreen({ bills: [paidTab, placed] });
    const asked = capture(el, "switch-bill");

    row(el, "wo-placed")!.click();

    expect(asked).toEqual([{ workingOrderId: "wo-placed" }]);
  });

  it("shows Pay on a presented bill on screen", async () => {
    const el = await mountScreen({ orderId: "wo-placed", bills: [paidTab, placed], lines: [wine] });

    expect(el.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-bill-payments]")).toBeNull();
  });

  it("shows what a partly paid bill still owes and offers Pay for the rest", async () => {
    const el = await mountScreen({
      orderId: "wo-part",
      bills: [paidTab, partlyPaid],
      lines: [wine],
    });

    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    const notice = el.shadowRoot!.querySelector<HTMLElement>("[data-bill-payments]")!;
    expect(notice.textContent).toContain(
      t("table.bill_to_pay").replace("{amount}", money("10.00")),
    );
    expect(
      el.shadowRoot!.querySelector("[data-order-foot-bar] [data-pay-sheet]")!.textContent,
    ).toContain(t("action.pay"));
  });

  it("offers Pay without a separate charge for a bill with a card still at the reader", async () => {
    const pending: PartyBill = { ...check, workingOrderId: "wo-pending", hasPayments: true };
    const el = await mountScreen({
      orderId: "wo-pending",
      bills: [paidTab, pending],
      lines: [wine],
    });

    expect(el.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    expect(
      el.shadowRoot!.querySelector("[data-order-foot-bar] [data-pay-sheet]")!.textContent,
    ).toContain(t("action.pay"));
  });
});

describe("till-table-order-screen: Nothing was served", () => {
  const invoiced: PartyBill = {
    ...check,
    workingOrderId: "wo-invoiced",
    status: "placed",
    receiptAvailable: true,
    invoiceNumber: "A/12",
    correctives: [],
  };

  it("offers Nothing was served on a bill whose invoice was issued and nothing is paid", async () => {
    const el = await mountScreen({ orderId: "wo-invoiced", bills: [paidTab, invoiced] });
    const asked = capture(el, "cancel-credit-bill");

    const action = menu(el).querySelector<HTMLElement>("[data-cancel-credit]")!;
    expect(action.querySelector("wt-menu-row")!.label).toBe(t("cancel_credit.action"));
    action.click();

    expect(asked).toEqual([{ workingOrderId: "wo-invoiced" }]);
  });

  it.each<[string, PartyBill]>([
    ["an open bill", { ...invoiced, status: "open" }],
    ["a paid bill", { ...invoiced, status: "settled", outstanding: "0.00" }],
    ["a presented bill with no invoice yet", { ...invoiced, receiptAvailable: false }],
    ["a presented bill holding a payment", { ...invoiced, hasPayments: true }],
  ])("offers no cancel on %s", async (_, shown) => {
    const el = await mountScreen({ orderId: "wo-invoiced", bills: [paidTab, shown] });

    expect(menu(el).querySelector("[data-table-menu-bill]")).not.toBeNull();
    expect(menu(el).querySelector("[data-cancel-credit]")).toBeNull();
  });
});

describe("till-table-order-screen: the bill request", () => {
  /** The floor's row for the party's table, as the app passes it down. */
  const floorRow = (requested: boolean): TableState => ({
    id: "t4",
    label: "4",
    shortName: "4",
    zoneId: "z1",
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    party,
    signals: requested ? [{ kind: "bill_requested", requestedAt: "2026-09-30T20:00:00.000Z" }] : [],
  });

  const requestSwitch = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>("[data-bill-request]")!;
  const input = (el: TillTableOrderScreen) => requestSwitch(el).shadowRoot!.querySelector("input")!;

  it.each([false, true])(
    "shows the saved request state %s and sends its inverse",
    async (requested) => {
      const el = await mountScreen({ tables: [floorRow(requested)] });
      const asked = capture(el, "request-bill");
      await openPartyMenu(el);
      expect(input(el).checked).toBe(requested);
      input(el).click();
      expect(asked).toEqual([{ requested: !requested }]);
      expect(shadow(el).querySelector("[data-party-menu] [data-chip='bill-requested']")).toBeNull();
    },
  );

  it.each([false, true])(
    "keeps state %s while another command on the party runs",
    async (requested) => {
      const el = await mountScreen({ tables: [floorRow(requested)], groupCommandBusy: true });
      const asked = capture(el, "request-bill");
      await openPartyMenu(el);
      expect(input(el).disabled).toBe(true);
      input(el).click();
      expect(asked).toEqual([]);
    },
  );

  it("names the switch and shows the saved request in Spanish", async () => {
    setLocale("es");
    const el = await mountScreen({ tables: [floorRow(true)] });
    await openPartyMenu(el);
    expect(input(el).getAttribute("aria-label")).toBe("Cuenta pedida");
    expect(input(el).checked).toBe(true);
  });
});

describe("till-table-order-screen: Finish table", () => {
  it("asks to finish the table", async () => {
    const el = await mountScreen();
    const asked = capture(el, "finish-table");

    shadow(el).querySelector<HTMLElement>("[data-party-menu] [data-finish-table]")!.click();

    expect(asked).toHaveLength(1);
  });

  it("shows the refusal with Take payment for the first unpaid bill when a bill is outstanding", async () => {
    const el = await mountScreen({ finishRefused: true });
    const asked = capture(el, "take-payment");

    const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
    expect(refusal.getAttribute("role")).toBe("alert");
    expect(refusal.textContent).toContain(codeMessage("party.bill_outstanding"));
    refusal.querySelector<HTMLElement>("[data-take-payment]")!.click();

    expect(asked).toEqual([{ workingOrderId: "wo-check" }]);
  });

  it("points the refusal's Take payment at a presented bill, which is collected here", async () => {
    const placed: PartyBill = { ...check, status: "placed" };
    const el = await mountScreen({ finishRefused: true, bills: [paidTab, placed] });
    const asked = capture(el, "take-payment");

    const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
    refusal.querySelector<HTMLElement>("[data-take-payment]")!.click();

    expect(asked).toEqual([{ workingOrderId: "wo-check" }]);
    expect(rowText(el, "wo-check", "owes")).toBe(money("30.00"));
  });

  it("offers no Take payment beside the refusal when every bill is paid or abandoned", async () => {
    const el = await mountScreen({ finishRefused: true, bills: [paidTab, abandoned] });

    const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
    expect(refusal.textContent).toContain(codeMessage("party.bill_outstanding"));
    expect(refusal.querySelector("[data-take-payment]")).toBeNull();
  });

  it("points the refusal's Take payment at another unpaid bill before the one on screen", async () => {
    const el = await mountScreen({
      finishRefused: true,
      orderId: "wo-check",
      bills: [
        { ...check, billNumber: 1 },
        { ...paidTab, billNumber: 2, status: "open", outstanding: "14.00" },
      ],
    });
    const asked = capture(el, "take-payment");

    shadow(el).querySelector<HTMLElement>("[data-finish-refusal] [data-take-payment]")!.click();

    expect(asked).toEqual([{ workingOrderId: "wo-tab" }]);
  });

  it("points the refusal's Take payment at the bill on screen when it is the only one unpaid", async () => {
    const el = await mountScreen({ finishRefused: true, orderId: "wo-check" });
    const asked = capture(el, "take-payment");

    shadow(el).querySelector<HTMLElement>("[data-finish-refusal] [data-take-payment]")!.click();

    expect(asked).toEqual([{ workingOrderId: "wo-check" }]);
  });

  describe("a bill paid more than it comes to stops Finish", () => {
    const overpaidCheck: PartyBill = {
      ...check,
      total: "10.00",
      outstanding: "0.00",
      overpaid: "5.00",
      hasPayments: true,
    };

    it("says it holds more than it comes to and goes to it, offering no Take payment", async () => {
      const el = await mountScreen({
        finishRefused: true,
        bills: [paidTab, overpaidCheck],
        tipsEnabled: true,
        takesPayment: true,
      });
      const asked = capture(el, "take-payment");

      const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
      expect(refusal.textContent).toContain(
        fill(t("table.finish_overpaid"), { bill: "Bill 2", amount: money("5.00") }),
      );
      expect(refusal.textContent).not.toContain(codeMessage("party.bill_outstanding"));
      expect(refusal.textContent).not.toContain(t("departure.finish_hint"));
      expect(refusal.querySelector("[data-take-payment]")).toBeNull();
      expect(refusal.querySelector("[data-print-bill]")).toBeNull();
      const go = refusal.querySelector<HTMLElement>("[data-show-overpaid-bill]")!;
      expect(go.textContent!.trim()).toBe(fill(t("table.go_to_bill"), { bill: "Bill 2" }));
      go.click();

      expect(asked).toEqual([{ workingOrderId: "wo-check" }]);
    });

    it("names only Give back when Keep as tip is not offered", async () => {
      const el = await mountScreen({ finishRefused: true, bills: [paidTab, overpaidCheck] });

      expect(shadow(el).querySelector("[data-finish-refusal]")!.textContent).toContain(
        fill(t("table.finish_overpaid_give_back"), { bill: "Bill 2", amount: money("5.00") }),
      );
    });

    it("Finish only offers the refund on another bill issued by day close", async () => {
      const issued = { ...overpaidCheck, status: "placed" as const, dayClosed: true as const };
      const el = await mountScreen({
        finishRefused: true,
        bills: [paidTab, issued],
        tipsEnabled: true,
        takesPayment: true,
      });
      const asked = capture(el, "refund-excess");
      const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
      expect(refusal.textContent).toContain(
        "Bill 2 was paid €5.00 more than it comes to. Refund it, then finish the table.",
      );
      refusal.querySelector<HTMLElement>("[data-give-back]")!.click();
      expect(asked).toEqual([{ billId: "wo-check", excess: "5.00" }]);
    });

    it("puts the two choices in one Finish refusal on the open bill", async () => {
      const el = await mountScreen({
        finishRefused: true,
        orderId: "wo-check",
        bills: [paidTab, overpaidCheck],
        tipsEnabled: true,
        takesPayment: true,
        billBalance: {
          workingOrderId: "wo-check",
          status: "open",
          total: "10.00",
          received: "15.00",
          reserved: "0.00",
          outstanding: "0.00",
          overpaid: "5.00",
          tips: "0.00",
          payments: [],
        },
      });

      const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
      const asked = capture(el, "refund-excess");
      expect(refusal.textContent).toContain(
        "Bill 2 was paid €5.00 more than it comes to. Refund it or keep it as a tip, then finish the table.",
      );
      refusal.querySelector<HTMLElement>("[data-give-back]")!.click();
      expect(asked).toEqual([{ excess: "5.00" }]);
      expect(refusal.querySelector("[data-keep-as-tip]")).not.toBeNull();
      expect(shadow(el).querySelectorAll("[data-give-back]")).toHaveLength(1);
      expect(shadow(el).querySelector("[data-overpaid-total]")?.textContent).toContain("€10.00");
      expect(shadow(el).querySelector("[data-party-outstanding]")?.textContent).toContain("€0.00");
    });

    it("names the overpaid bill, not an empty bill beside it that Finish does not wait for", async () => {
      const empty: PartyBill = {
        ...paidTab,
        workingOrderId: "wo-empty",
        billNumber: 3,
        status: "open",
        total: "0.00",
        receiptAvailable: false,
      };
      const el = await mountScreen({
        finishRefused: true,
        bills: [paidTab, overpaidCheck, empty],
      });
      const asked = capture(el, "take-payment");

      const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
      expect(refusal.textContent).toContain(
        fill(t("table.finish_overpaid_give_back"), { bill: "Bill 2", amount: money("5.00") }),
      );
      refusal.querySelector<HTMLElement>("[data-show-overpaid-bill]")!.click();

      expect(asked).toEqual([{ workingOrderId: "wo-check" }]);
    });

    it("an unpaid bill is asked for first, with Take payment", async () => {
      const el = await mountScreen({
        finishRefused: true,
        bills: [
          { ...paidTab, billNumber: 2, status: "open", outstanding: "14.00" },
          { ...overpaidCheck, billNumber: 1 },
        ],
      });
      const asked = capture(el, "take-payment");

      const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
      expect(refusal.textContent).toContain(codeMessage("party.bill_outstanding"));
      refusal.querySelector<HTMLElement>("[data-take-payment]")!.click();

      expect(asked).toEqual([{ workingOrderId: "wo-tab" }]);
    });
  });

  it("directs staff from Finish to the selected bill’s existing menu action", async () => {
    const el = await mountScreen({ finishRefused: true });
    const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
    expect(
      [...refusal.querySelectorAll<HTMLElement>("wt-button")].map((button) =>
        button.textContent!.trim(),
      ),
    ).toEqual([t("table.take_payment"), t("bill.print")]);
    expect(refusal.textContent).toContain(t("departure.finish_hint"));
    expect(refusal.querySelector("[data-record-departure]")).toBeNull();
  });

  it("offers no Record unpaid departure when no bill it shows is unpaid", async () => {
    const el = await mountScreen({ finishRefused: true, bills: [paidTab, abandoned] });

    expect(shadow(el).querySelector("[data-finish-refusal] [data-record-departure]")).toBeNull();
  });

  it("shows no refusal until Finish has been refused", async () => {
    const el = await mountScreen();

    expect(shadow(el).querySelector("[data-finish-refusal]")).toBeNull();
  });
});

describe("till-table-order-screen: Print the bill beside Finish table's refusal", () => {
  it("offers Print the bill for the bill the refusal names, which asks to show that bill and print it", async () => {
    const el = await mountScreen({ finishRefused: true });
    const asked = capture(el, "end-meal");

    const print = shadow(el).querySelector<HTMLElement>("[data-finish-refusal] [data-print-bill]")!;
    expect(print.textContent!.trim()).toBe(t("bill.print"));
    print.click();

    expect(asked).toEqual([{ workingOrderId: "wo-check", showFirst: true }]);
  });

  it("shows Print the bill unavailable while another bill's print has no answer yet", async () => {
    const el = await mountScreen({ finishRefused: true, billPrintPending: true });

    const print = shadow(el).querySelector<HTMLElement & { disabled: boolean }>(
      "[data-finish-refusal] [data-print-bill]",
    )!;

    expect(print.disabled).toBe(true);
  });

  it("shows Print anyway unavailable while another bill's print has no answer yet", async () => {
    const el = await mountScreen({
      billPrintPending: true,
      mealEnd: {
        workingOrderId: "wo-tab",
        pressNumber: 1,
        unserved: [{ lineId: "l1", dishName: "Paella", quantity: "1.000", released: false }],
      },
    });

    const anyway = shadow(el).querySelector<HTMLElement & { disabled: boolean }>(
      "[data-print-anyway]",
    )!;

    expect(anyway.disabled).toBe(true);
  });

  it("offers no Print the bill while the bill it names has a payment whose answer is unknown", async () => {
    const el = await mountScreen({
      finishRefused: true,
      orderId: "wo-check",
      lines: [wine],
      paymentConfirmation: {
        tender: { method: "cash", amount: "30.00" },
        outstanding: "30.00",
      },
    });

    const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
    expect(refusal.querySelector("[data-take-payment]")).not.toBeNull();
    expect(refusal.querySelector("[data-print-bill]")).toBeNull();
  });

  it("offers no Print the bill while the bill it names, on screen, has a part payment held", async () => {
    const el = await mountScreen({
      finishRefused: true,
      orderId: "wo-check",
      lines: [wine],
      billPaymentHeld: true,
    });

    const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
    expect(refusal.querySelector("[data-take-payment]")).not.toBeNull();
    expect(refusal.querySelector("[data-print-bill]")).toBeNull();
  });

  it("offers no Print the bill to a person who may not take payment", async () => {
    const el = await mountScreen({ finishRefused: true, takesPayment: false });

    const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
    expect(refusal.querySelector("[data-take-payment]")).not.toBeNull();
    expect(refusal.querySelector("[data-print-bill]")).toBeNull();
  });

  it("offers no Print the bill when the bill it names is a new one at 0.00 off screen, whose dishes it cannot see", async () => {
    const empty: PartyBill = { ...check, total: "0.00", outstanding: "0.00" };
    const el = await mountScreen({ finishRefused: true, bills: [paidTab, empty] });

    const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
    expect(refusal.querySelector("[data-take-payment]")).not.toBeNull();
    expect(refusal.querySelector("[data-print-bill]")).toBeNull();
  });

  it("offers Print the bill for the bill on screen at 0.00 that has dishes", async () => {
    const given: PartyBill = { ...check, total: "0.00", outstanding: "0.00" };
    const el = await mountScreen({
      finishRefused: true,
      orderId: "wo-check",
      lines: [wine],
      bills: [paidTab, given],
    });

    expect(shadow(el).querySelector("[data-finish-refusal] [data-print-bill]")).not.toBeNull();
  });

  it("offers no Print the bill for a bill that needs paper where receipts may not print", async () => {
    const el = await mountScreen({ finishRefused: true, canPrintReceipt: false });

    const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
    expect(refusal.querySelector("[data-take-payment]")).not.toBeNull();
    expect(refusal.querySelector("[data-print-bill]")).toBeNull();
  });

  it("offers no Print the bill when the bill it names already has its receipt", async () => {
    const printed: PartyBill = {
      ...check,
      status: "placed",
      receiptAvailable: true,
      invoiceNumber: "F-0009",
    };
    const el = await mountScreen({ finishRefused: true, bills: [paidTab, printed] });

    const refusal = shadow(el).querySelector<HTMLElement>("[data-finish-refusal]")!;
    expect(refusal.querySelector("[data-take-payment]")).not.toBeNull();
    expect(refusal.querySelector("[data-print-bill]")).toBeNull();
  });
});

describe("till-table-order-screen: Print the bill's outcome", () => {
  const unserved = {
    workingOrderId: "wo-check",
    pressNumber: 1,
    unserved: [
      { lineId: "line-1", dishName: "Paella", quantity: "2.000", released: true },
      { lineId: "line-2", dishName: "Flan", quantity: "1.000", released: false },
    ],
  };
  const warning = (el: TillTableOrderScreen) =>
    shadow(el).querySelector<HTMLElement>("[data-meal-end-unserved]");

  it("opens the dish choice over Finish table's unpaid notice", async () => {
    const el = await mountScreen({ finishRefused: true, mealEnd: unserved });
    const panel = shadow(el).querySelector("[data-bill-print-panel]")!;
    await expect
      .poll(() => panel.shadowRoot?.querySelector("dialog")?.matches(":modal"))
      .toBe(true);
    expect(panel.contains(warning(el))).toBe(true);
    expect(shadow(el).querySelector("[data-finish-refusal]")).not.toBeNull();
  });

  it("says the bill was printed", async () => {
    const el = await mountScreen({ mealEnd: { workingOrderId: "wo-check", printed: true } });

    const said = shadow(el).querySelector<HTMLElement>("[data-bill-printed]")!;
    expect(said.getAttribute("role")).toBe("status");
    expect(said.textContent!.trim()).toBe(t("bill.issued"));
  });

  it("announces that the invoice went to another printer beside Bill issued, spaced as Bill issued is", async () => {
    const el = await mountScreen({
      mealEnd: {
        workingOrderId: "wo-check",
        printed: true,
        fallback: { chosen: "Bar", printer: "Terrace" },
      },
    });

    const said = shadow(el).querySelector<HTMLElement>("[data-bill-printed]")!;
    const note = shadow(el).querySelector<HTMLElement>("[data-test=invoice-fallback]")!;
    expect(note.textContent!.trim()).toBe("Bar was not available, so the invoice went to Terrace.");
    expect(note.closest('[role="status"]')).not.toBeNull();
    expect(note.classList.contains("invoice-fallback")).toBe(true);
    expect(getComputedStyle(note).marginBlockStart).toBe(getComputedStyle(said).marginBlockStart);
  });

  it("lists the dishes not served by name, says what each choice does, and offers Mark served, Back and Print anyway", async () => {
    const el = await mountScreen({ mealEnd: unserved, canMarkServed: true });

    const block = warning(el)!;
    const alert = block.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain(codeMessage("meal_end.unserved_dishes"));
    expect(block.textContent).not.toContain(t("meal_end.unserved_no_mark"));
    expect(block.textContent).toContain(t("meal_end.unserved_heading"));
    const dishes = [...alert.querySelectorAll<HTMLElement>("[data-unserved-dish]")];
    expect(
      dishes.map((dish) => [...dish.children].map((part) => part.textContent?.trim())),
    ).toEqual([
      ["2 × Paella", "Sent to the kitchen"],
      ["Flan", "Still on hold"],
    ]);
    expect(dishes[0]!.getBoundingClientRect().width).toBe(block.getBoundingClientRect().width);
    expect(
      [...block.querySelectorAll<HTMLElement>("wt-button")].map((button) =>
        button.textContent!.trim(),
      ),
    ).toEqual([t("meal_end.mark_served"), t("meal_end.print_anyway")]);
    const back = panelBackButton(block.querySelector("wt-top-bar")!);
    await expect.element(back).toHaveAccessibleName(t("action.back"));
  });

  it("Back stays usable while a print is out and declines that bill's choice", async () => {
    const el = await mountScreen({ mealEnd: unserved, billPrintPending: true, busy: true });
    const declined = capture(el, "meal-end-declined");
    const panel = shadow(el).querySelector("[data-bill-print-panel]")!;
    const back = panelBackButton(warning(el)!.querySelector("wt-top-bar")!);
    expect(back).toBeEnabled();
    const closed = new Promise<void>((resolve) =>
      panel.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    back.click();
    await closed;

    expect(declined).toEqual([{ workingOrderId: "wo-check", pressNumber: 1 }]);
  });

  it("Mark served serves only the dishes the kitchen has", async () => {
    const el = await mountScreen({ mealEnd: unserved, canMarkServed: true });
    const served = capture(el, "serve-lines");

    warning(el)!.querySelector<HTMLElement>("[data-mark-served]")!.click();

    expect(served).toEqual([{ items: [{ lineId: "line-1", quantity: "2" }] }]);
  });

  it("Mark served sends nothing while the dishes on the table are unread, as every other Serve", async () => {
    const el = await mountScreen({
      mealEnd: unserved,
      canMarkServed: true,
      currentOrdersUnread: true,
    });
    const served = capture(el, "serve-lines");

    warning(el)!.querySelector<HTMLElement>("[data-mark-served]")!.click();

    expect(served).toEqual([]);
  });

  it("offers no Mark served on a device whose profile does not hand over orders", async () => {
    const el = await mountScreen({ mealEnd: unserved, canMarkServed: false });

    expect(warning(el)!.querySelector("[data-mark-served]")).toBeNull();
    expect(warning(el)!.querySelector("[data-print-anyway]")).not.toBeNull();
    expect(warning(el)!.textContent).toContain(t("meal_end.unserved_no_mark"));
    expect(warning(el)!.textContent).not.toContain(codeMessage("meal_end.unserved_dishes"));
  });

  it("offers no Mark served when the kitchen has none of the dishes", async () => {
    const el = await mountScreen({
      mealEnd: { ...unserved, unserved: [unserved.unserved[1]!] },
      canMarkServed: true,
    });

    expect(warning(el)!.querySelector("[data-mark-served]")).toBeNull();
    expect(warning(el)!.textContent).toContain(t("meal_end.unserved_no_mark"));
    expect(warning(el)!.textContent).not.toContain(codeMessage("meal_end.unserved_dishes"));
  });

  it("Print anyway sends end-meal for the bill with printAnyway", async () => {
    const el = await mountScreen({ mealEnd: unserved, canMarkServed: true });
    const asked = capture(el, "end-meal");

    warning(el)!.querySelector<HTMLElement>("[data-print-anyway]")!.click();

    expect(asked).toEqual([{ workingOrderId: "wo-check", printAnyway: true }]);
  });

  it("names the warning in Spanish", async () => {
    setLocale("es");
    const el = await mountScreen({ mealEnd: unserved, canMarkServed: true });

    expect(warning(el)!.textContent).toContain("Aún sin servir");
    expect(warning(el)!.querySelector("[data-mark-served]")!.textContent!.trim()).toBe(
      "Marcar enviados como servidos",
    );
    expect(warning(el)!.querySelector("[data-print-anyway]")!.textContent!.trim()).toBe(
      "Imprimir de todos modos",
    );
  });
});
