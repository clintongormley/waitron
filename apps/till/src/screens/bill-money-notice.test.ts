import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "lit";
import { decimal, formatMoney } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { BillBalance, BillRefundView } from "../api/payments-api.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { finishOverpaidBlocks, overpaidSettlementBlock } from "../widgets/finish-overpaid-sheet.js";
import { beingPaidNotice, billOrderTotals } from "./bill-money-notice.js";
import {
  holdPressClock,
  pastEarlyPress,
  usePressClock,
} from "../widgets/early-press.test-helpers.js";
import { cardPaymentOf, completedBillRefund, paymentOf } from "../../test/bill-pay-app.js";

const money = (amount: string) => formatMoney(decimal(amount), currentLocale());
const text = (node: Element | null) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();

function card(applied: string, id = "card-1") {
  return cardPaymentOf({ id, applied });
}

function refundOf(paymentId: string): BillRefundView {
  return {
    id: `refund-${paymentId}`,
    paymentId,
    submissionId: `refund-submission-${paymentId}`,
    appliedAmount: "0.00",
    tipAmount: "0.00",
    reason: "Charged twice",
    state: "completed",
    createdAt: "2026-09-30T20:05:00.000Z",
    completedAt: "2026-09-30T20:05:00.000Z",
  };
}

function balance(over: Partial<BillBalance> = {}): BillBalance {
  return {
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "10.00",
    received: "15.00",
    reserved: "0.00",
    outstanding: "-5.00",
    overpaid: "5.00",
    tips: "0.00",
    payments: [card("15.00")],
    ...over,
  };
}

usePressClock();

let host: HTMLDivElement;
beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => host.remove());

function overpaid(over: Partial<Parameters<typeof billOrderTotals>[0]> = {}) {
  const asked: string[] = [];
  render(
    billOrderTotals({
      balance: balance(),
      takesPayment: true,
      busy: false,
      onGiveBack: (excess) => asked.push(`give back ${excess}`),
      onKeepAsTip: (excess) => asked.push(`keep ${excess} as tip`),
      ...over,
    }),
    host,
  );
  return asked;
}

describe("bill money notices", () => {
  it("includes a card tip in Paid and shows it under Total", () => {
    overpaid({
      balance: balance({
        total: "20.00",
        received: "20.00",
        tips: "2.00",
        overpaid: "0.00",
        outstanding: "0.00",
        payments: [cardPaymentOf({ applied: "20.00", tip: "2.00" })],
      }),
    });
    expect(text(host.querySelector("dl"))).toBe("Total €20.00 Tip €2.00 Paid €22.00");
  });

  it("shows what the advances of a closed bill with no dish left hold, and offers none of it", () => {
    const closed = { status: "settled", total: "0.00", received: "0.00" } as const;
    overpaid({
      balance: balance({
        ...closed,
        overpaid: "20.00",
        overpaidInAdvances: "20.00",
        keepAsTip: "0.00",
      }),
    });
    expect(text(host.querySelector("dl"))).toContain("Overpaid €20.00");
    expect(host.querySelector("[data-keep-as-tip]")).toBeNull();
  });

  it("keeps an advance even when no refund is available after a switch", () => {
    const asked = overpaid({
      balance: balance({
        status: "settled",
        overpaidInAdvances: "5.00",
        keepAsTip: "5.00",
        payments: [{ ...card("15.00"), hasTicket: true }],
      }),
    });
    expect(host.querySelector("[data-give-back]")).toBeNull();
    expect(host.querySelector("[role=status]")).toBeNull();
    host.querySelector<HTMLElement>("[data-keep-as-tip]")?.click();
    expect(asked).toEqual(["keep 5.00 as tip"]);
  });

  it("offers the whole extra including advances on the bill and in Finish", () => {
    const cash = { method: "cash", maximum: "8.00", available: true, reason: null } as const;
    const closed = balance({
      ...{ status: "settled", overpaid: "8.00", overpaidInAdvances: "3.00", keepAsTip: "8.00" },
      refundDestinations: { overpaid: [{ ...cash, paymentId: card("15.00").id }], keptTip: [] },
    });
    const buttons = () => [...host.querySelectorAll("wt-button")].map(text).slice(0, 2);
    const asked = overpaid({ balance: closed });
    expect(buttons()).toEqual(["Refund €8.00", "Keep €8.00 as tip"]);
    host.querySelectorAll<HTMLElement>("wt-button").forEach((button) => button.click());
    expect(asked.slice(0, 2)).toEqual(["give back 8.00", "keep 8.00 as tip"]);
    const options = { takesPayment: true, disabled: false, ask: () => () => {} };
    const bill = { workingOrderId: "wo-4", billNumber: 1 } as PartyBill;
    const { blocks } = finishOverpaidBlocks([bill], new Map([["wo-4", closed]]), options);
    render(overpaidSettlementBlock(blocks[0]!), host);
    expect(buttons()).toEqual(["Refund €8.00", "Keep €8.00 as tip"]);
  });

  it("shows earlier goodwill above Paid and Refunded on a reopened table", () => {
    const payment = card("30.00");
    overpaid({
      balance: balance({
        total: "20.00",
        received: "30.00",
        outstanding: "-10.00",
        overpaid: "10.00",
        alreadyRefunded: "10.00",
        payments: [{ ...payment, refunds: [{ ...refundOf(payment.id), appliedAmount: "10.00" }] }],
      }),
    });
    expect(text(host.querySelector("dl"))).toMatch(
      /^Total €20\.00 Discount −\u2060?€10\.00 Paid €30\.00 Refunded −\u2060?€10\.00 Overpaid €10\.00$/,
    );
  });

  it("names the bill the chosen items are being paid on", () => {
    render(beingPaidNotice(balance({ beingPaidOn: { billId: "wo-9", billNumber: 3 } })), host);
    expect(text(host.querySelector("[data-being-paid-on]"))).toBe("Being paid on Bill 3");
  });

  it("says nothing of another bill when none is being paid", () => {
    render(beingPaidNotice(balance()), host);
    expect(host.querySelector("[data-being-paid-on]")).toBeNull();
    render(beingPaidNotice(null), host);
    expect(host.querySelector("[data-being-paid-on]")).toBeNull();
  });

  it.each([
    { paid: "by card", payments: [card("15.00")] },
    {
      paid: "in cash",
      payments: [paymentOf({ applied: "15.00", tendered: "15.00" })],
    },
    {
      paid: "€2.00 in cash and the rest by card, the cash refunded first",
      payments: [paymentOf({ applied: "2.00", tendered: "2.00" }), card("13.00")],
    },
  ])("shows only the Refund amount when paid $paid", ({ payments }) => {
    overpaid({ balance: balance({ payments }) });
    expect(text(host.querySelector("[data-give-back]"))).toBe("Refund €5.00");
  });

  it("says by how much the bill was overpaid and offers to give it back or keep it as a tip", () => {
    const asked = overpaid();
    expect(text(host.querySelector("[data-overpaid] [data-last]"))).toBe(
      `Overpaid ${money("5.00")}`,
    );
    expect(text(host.querySelector("[data-give-back]"))).toBe(`Refund ${money("5.00")}`);
    expect(text(host.querySelector("[data-keep-as-tip]"))).toBe(`Keep ${money("5.00")} as tip`);
    host.querySelector<HTMLElement>("[data-give-back]")!.click();
    host.querySelector<HTMLElement>("[data-keep-as-tip]")!.click();
    expect(asked).toEqual(["give back 5.00", "keep 5.00 as tip"]);
  });

  it("keeps no tip on a press as soon as the button is drawn, and keeps it once on a later one", async () => {
    holdPressClock();
    const asked = overpaid();
    await userEvent.click(host.querySelector("[data-keep-as-tip]")!);
    expect(asked).toEqual([]);
    pastEarlyPress();
    await userEvent.click(host.querySelector("[data-keep-as-tip]")!);
    expect(asked).toEqual(["keep 5.00 as tip"]);
  });

  it("offers both actions on a guest advance before the bill has its own receipt", () => {
    const own = { ...paymentOf({ applied: "50.00", tendered: "50.00" }), hasTicket: true as const };
    const asked = overpaid({
      balance: balance({
        refundDestinations: {
          overpaid: [
            { method: "cash", paymentId: own.id, maximum: "10.00", available: true, reason: null },
          ],
          keptTip: [],
        },
        payments: [own],
        total: "40.00",
        received: "50.00",
        outstanding: "-10.00",
        overpaid: "10.00",
      }),
    });
    host.querySelector<HTMLElement>("[data-give-back]")!.click();
    host.querySelector<HTMLElement>("[data-keep-as-tip]")!.click();
    expect(asked).toEqual(["give back 10.00", "keep 10.00 as tip"]);
  });

  it("offers both actions on a bill paid over its total in cash only", () => {
    overpaid({
      balance: balance({ payments: [paymentOf({ applied: "15.00", tendered: "15.00" })] }),
    });
    expect(text(host.querySelector("[data-give-back]"))).toBe(`Refund ${money("5.00")}`);
    expect(host.querySelector("[data-keep-as-tip]")).not.toBeNull();
  });

  it.each([
    { account: "26.70", ordinary: "2.20", overpaid: "7.80", kept: true },
    { account: "20.00", ordinary: "8.90", overpaid: "7.80", kept: true },
    { account: "20.00", ordinary: "7.80", overpaid: "7.80", kept: true },
  ])(
    "offers to keep $overpaid of $account on account and $ordinary: $kept",
    ({ account, ordinary, overpaid: excess, kept }) => {
      const own = {
        ...paymentOf({ applied: account }),
        tendered: account,
        hasTicket: true as const,
      };
      const paid = { saleId: "bill-sale", payments: [own, card(ordinary)] };
      overpaid({ balance: balance({ ...paid, overpaid: excess, outstanding: `-${excess}` }) });
      expect(text(host.querySelector("[data-give-back]"))).toBe(`Refund ${money(excess)}`);
      expect(host.querySelector("[data-keep-as-tip]") !== null).toBe(kept);
    },
  );

  it("offers to keep as a tip the full mixed overpayment", () => {
    const asked = overpaid({
      balance: balance({
        payments: [paymentOf({ id: "cash-1", applied: "12.00", tendered: "12.00" }), card("3.00")],
      }),
    });
    expect(text(host.querySelector("[data-give-back]"))).toBe(`Refund ${money("5.00")}`);
    expect(text(host.querySelector("[data-keep-as-tip]"))).toBe(`Keep ${money("5.00")} as tip`);
    host.querySelector<HTMLElement>("[data-keep-as-tip]")!.click();
    expect(asked).toEqual(["keep 5.00 as tip"]);
  });

  it("never offers a partial tip when some money is an advance", () => {
    overpaid({
      balance: balance({
        payments: [
          card("4.00", "refunded"),
          card("9.00", "pending"),
          card("9.00", "advance"),
          card("9.00", "failed"),
        ].map((payment) =>
          payment.id === "refunded"
            ? {
                ...payment,
                refunds: [{ ...refundOf(payment.id), appliedAmount: "2.00" }],
              }
            : payment.id === "pending"
              ? { ...payment, state: "pending" as const, receivedAt: null }
              : payment.id === "advance"
                ? { ...payment, hasTicket: true as const, left: "9.00", tipLeft: "0.00" }
                : { ...payment, state: "failed" as const, receivedAt: null },
        ),
      }),
    });
    expect(text(host.querySelector("[data-keep-as-tip]"))).toBe(`Keep ${money("5.00")} as tip`);
  });

  it("offers the whole extra as a tip when a card payment can hold it, beside a cash payment", () => {
    overpaid({
      balance: balance({
        payments: [paymentOf({ id: "cash-1", applied: "5.00", tendered: "5.00" }), card("10.00")],
      }),
    });
    expect(text(host.querySelector("[data-keep-as-tip]"))).toBe(`Keep ${money("5.00")} as tip`);
  });

  it("offers only Give back without payment rights", () => {
    overpaid({ takesPayment: false });
    expect(host.querySelector("[data-give-back]")).not.toBeNull();
    expect(host.querySelector("[data-keep-as-tip]")).toBeNull();
  });

  it("offers both choices when the extra was paid in cash", () => {
    overpaid({ balance: balance({ payments: [paymentOf({ applied: "15.00" })] }) });
    expect(text(host.querySelector("[data-give-back]"))).toBe(`Refund ${money("5.00")}`);
    expect(host.querySelector("[data-keep-as-tip]")).not.toBeNull();
    expect(text(host.querySelector("[data-overpaid] [data-last]"))).toBe(
      `Overpaid ${money("5.00")}`,
    );
    expect(host.querySelector("[data-overpaid] [role=status]")).toBeNull();
  });

  it.each([false, true])("offers Keep when one refund falls short (advance %s)", (advance) => {
    overpaid({
      balance: balance({
        payments: [
          paymentOf({ applied: "3.00", tendered: "3.00" }),
          {
            ...card("12.00"),
            ...(advance ? { hasTicket: true as const, left: "12.00", tipLeft: "0.00" } : {}),
          },
        ],
      }),
    });
    expect(host.querySelector("[data-keep-as-tip]")).not.toBeNull();
  });

  it("includes the held extra on a closed bill at a still open table without denying a refund", () => {
    overpaid({
      balance: balance({
        status: "settled",
        total: "50.00",
        received: "50.00",
        outstanding: "0.00",
        overpaid: "10.00",
        payments: [{ ...card("50.00"), held: "10.00" }],
      }),
    });
    expect.soft(text(host.querySelector("[data-bill-received]"))).toContain(money("60.00"));
    expect(text(host.querySelector("[data-last]"))).toContain(money("10.00"));
    expect(host.querySelector("[role=status]")).toBeNull();
  });

  it("offers Refund and Keep on a settled bill with an overpayment", () => {
    overpaid({ balance: balance({ status: "settled" }) });
    expect(text(host.querySelector("[data-give-back]"))).toBe(`Refund ${money("5.00")}`);
    expect(host.querySelector("[data-keep-as-tip]")?.textContent?.trim()).toBe("Keep €5.00 as tip");
  });

  it("offers both choices for a mixed bill", () => {
    overpaid({
      balance: balance({
        payments: [card("3.00"), paymentOf({ id: "cash-1", applied: "12.00", tendered: "12.00" })],
      }),
    });
    expect(text(host.querySelector("[data-give-back]"))).toBe(`Refund ${money("5.00")}`);
    expect(text(host.querySelector("[data-keep-as-tip]"))).toBe(`Keep ${money("5.00")} as tip`);
  });

  it.each([
    ["1.00", "failed", "5.00", "15.00"],
    ["1.00", "completed", "4.00", "14.00"],
    ["5.00", "completed", "0.00", "10.00"],
  ] as const)(
    "holds Refund until the €%s card refund is %s",
    (appliedAmount, answer, left, received) => {
      const payment = card("15.00");
      const show = (state: BillRefundView["state"], amount: string) =>
        overpaid({
          balance: balance({
            overpaid: amount,
            outstanding: amount === "0.00" ? amount : "-" + amount,
            received: state === "pending" ? "15.00" : received,
            payments: [
              {
                ...payment,
                refunds: [
                  {
                    ...refundOf(payment.id),
                    appliedAmount,
                    state,
                    completedAt: state === "pending" ? null : "2026-09-30T20:06:00.000Z",
                  },
                ],
              },
            ],
          }),
        });
      show("pending", "5.00");
      expect(text(host.querySelector("[data-pay-refunding]"))).toBe(
        "Card refund in progress " + money("-" + appliedAmount),
      );
      expect(text(host.querySelector("[data-last]"))).toBe(
        appliedAmount === "1.00" ? "Overpaid €4.00" : "",
      );
      expect(host.querySelector("[data-give-back]")).toBeNull();
      expect(host.querySelector("[data-keep-as-tip]")).toBeNull();
      expect(host.querySelector(".bill-order-totals > [role=status]")).toBeNull();
      expect(text(host.querySelector("[data-view-payments]"))).toBe("View payments");

      const asked = show(answer, left);
      expect(host.querySelector("[data-pay-refunding]")).toBeNull();
      const refund = host.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-give-back]");
      if (left === "0.00") {
        expect(host.querySelector("[data-last]")).toBeNull();
        expect(refund).toBeNull();
      } else {
        expect(text(refund)).toBe("Refund " + money(left));
        expect(refund?.disabled).toBe(false);
        refund!.click();
        expect(asked).toEqual(["give back " + left]);
      }
    },
  );

  it.each([
    ["owing nothing", { overpaid: "0.00", outstanding: "0.00" }],
    ["refunded whole", { received: "0.00", overpaid: "0.00", outstanding: "10.00" }],
    ["changed since, its draft overpaid", {}, "8.00"],
    ["overpaid", {}],
  ])(
    "shows a pending card refund once and offers no other on a bill %s",
    (_name, over, draftTotal?: string) => {
      const pending = { appliedAmount: "5.00", state: "pending", completedAt: null } as const;
      const refunds = [{ ...refundOf("card-1"), ...pending }];
      overpaid({
        ...(draftTotal && { draftTotal }),
        balance: balance({ ...over, payments: [{ ...card("15.00"), refunds }] }),
      });
      expect([...host.querySelectorAll("[data-pay-refunding]")].map(text)).toEqual([
        "Card refund in progress " + money("-5.00"),
      ]);
      expect(host.querySelector("[role=status], [data-give-back], [data-keep-as-tip]")).toBeNull();
    },
  );

  it("offers both actions on a bill that comes to nothing", () => {
    const asked = overpaid({
      balance: balance({ total: "0.00", outstanding: "-15.00", overpaid: "15.00" }),
    });
    expect(text(host.querySelector("[data-give-back]"))).toBe(`Refund ${money("15.00")}`);
    expect(host.querySelector("[data-keep-as-tip]")).not.toBeNull();
    expect(text(host.querySelector("[data-overpaid] [data-last]"))).toBe(
      `Overpaid ${money("15.00")}`,
    );
    expect(host.querySelector("[data-overpaid] [role=status]")).toBeNull();
    host.querySelector<HTMLElement>("[data-give-back]")!.click();
    expect(asked).toEqual(["give back 15.00"]);
  });

  it("holds both choices while a Keep as tip is unanswered", () => {
    overpaid({ busy: true });
    expect(
      host.querySelector<HTMLElement & { disabled: boolean }>("[data-give-back]")!.disabled,
    ).toBe(true);
    expect(
      host.querySelector<HTMLElement & { disabled: boolean }>("[data-keep-as-tip]")!.disabled,
    ).toBe(true);
  });

  it("keeps payment history and both amounts after a full refund", async () => {
    const bill = balance({
      received: "0.00",
      outstanding: "10.00",
      overpaid: "0.00",
    });
    const refunded = await completedBillRefund(bill).getBillBalance(bill.workingOrderId);
    const actions = overpaid({ balance: refunded });

    expect(text(host.querySelector("[data-bill-received]"))).toBe("Paid €1.00");
    expect(text(host.querySelector("[data-pay-refund-total]"))).toBe("Refunded " + money("-1.00"));
    host.querySelector<HTMLElement>("[data-view-payments]")!.click();
    expect(actions).toEqual(["give back null"]);
  });

  it("offers neither overpayment action when the balance names no excess", () => {
    overpaid({ balance: balance({ overpaid: "0.00", outstanding: "0.00" }) });
    expect(host.querySelector("[data-overpaid], [data-give-back], [data-keep-as-tip]")).toBeNull();
    const unnamed = balance();
    delete unnamed.overpaid;
    overpaid({ balance: unnamed });
    expect(host.querySelector("[data-overpaid], [data-give-back], [data-keep-as-tip]")).toBeNull();
  });
});

it.each([
  ["0.00", "24.00", "Overpaid", "€6.00"],
  ["8.00", "24.00", "Overpaid", "€6.00"],
  ["24.00", "34.00", "Still to pay", "€4.00"],
  ["0.00", "8.00", "Overpaid", "€22.00"],
  ["0.00", "10.00", "Overpaid", "€20.00"],
])("counts both payments on a draft from €%s to €%s", (total, draftTotal, label, amount) => {
  overpaid({
    draftTotal,
    balance: balance({
      total,
      received: "30.00",
      outstanding: (Number(total) - 30).toFixed(2),
      overpaid: total === "0.00" ? "20.00" : (30 - Number(total)).toFixed(2),
      payments: [card("10.00"), cardPaymentOf({ id: "phone", entry: "online", applied: "20.00" })],
    }),
  });
  expect(text(host.querySelector("[data-bill-received]"))).toContain("€30.00");
  expect(text(host.querySelector("[data-last]"))).toContain(label);
  expect(text(host.querySelector("[data-last]"))).toContain(amount);
  expect(host.querySelector(".bill-money-notice")).toBeNull();
});
