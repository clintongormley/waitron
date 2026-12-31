import {
  CARD,
  VIEW,
  fakeGiveBackApi,
  refundBackButton,
  openRefundMethod,
} from "./widgets/give-back-dialog.test-helpers.js";
import { page } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  banner,
  emit,
  flush,
  mountApp,
  shell,
  tableOrder,
  till,
} from "../test/party-app-fixture.js";
import { heldSummary } from "../test/till-app-shared.js";
import { transactionRow } from "../test/find-bill-fixtures.js";
import { liveReadFixture } from "../test/live-connection.js";
import type { BillRow } from "./api/find-bill-types.js";
import type { ZeroCloseResult } from "./api/payments-api.js";
import { codeMessage } from "./i18n/codes.js";
import { t } from "./i18n/t.js";
import { saleResult } from "../test/party-app-fixture.js";
import type { TillApp } from "./till-app.js";
import { ReopenedBillSession } from "./state/reopened-bill-session.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";
import { expectNoA11yViolations } from "./widgets/test-helpers.js";
import {
  chooseApprover,
  shownRefusal,
  typeApproverPin,
} from "./widgets/approval-step.test-helpers.js";
import {
  CLOSE,
  ID,
  PAID_AT,
  back,
  balance as openBalance,
  billRowOf,
  bills,
  billsShown,
  box,
  boxApi,
  card,
  closeChanged,
  closePage,
  inPage,
  foot,
  refundOffered,
  inOwn,
  line,
  openBills,
  openFromBills,
  own,
  press,
  pressClose,
  receipt,
  reopenAfterFinish,
  reopenedRow,
  resetBox,
  row,
  said,
} from "./till-app-reopen-own-screen.test-helpers.js";

usePressClock();
beforeEach(() => {
  vi.setSystemTime(new Date("2026-10-17T10:00:00Z"));
  resetBox();
});
afterEach(() => {
  vi.useRealTimers();
});

it.each<[string, Partial<BillRow>, string]>([
  ["overpaid", { total: "40.00" }, "€20.00 overpaid"],
  ["still owing", { paid: "51.00", stillOwed: "9.00", state: "part-paid" }, "€9.00 to pay"],
  [
    "changed and exactly paid",
    { offTable: { paidAt: PAID_AT, correctionDue: true } },
    "Corrected receipt to print",
  ],
  [
    "a full invoice, changed and exactly paid",
    { invoiceType: "F1", offTable: { paidAt: PAID_AT, correctionDue: true } },
    "Corrected invoice to print",
  ],
  ["unchanged", {}, ""],
])("Bills' row of a bill that is %s says what is left", async (_, patch, left) => {
  box.listed = reopenedRow(patch);
  const { el } = await mountApp(boxApi());
  await openBills(el);

  const said = billRowOf(el)!;
  expect(said.querySelector(".place")!.textContent).toBe("Table 12");
  expect(said.querySelector("[data-mark]")!.textContent).toBe("Reopened");
  expect(said.querySelector(".time")!.textContent).toContain("22:41");
  expect(said.querySelector(".number")?.textContent ?? "").toBe(left);
});

it("opens from Bills on its own screen, before any pay window, and touches no table", async () => {
  box.listed = reopenedRow({ paid: "51.00", stillOwed: "9.00", state: "part-paid" });
  const { el, api } = await openFromBills({ seatTable: vi.fn() });

  expect(inOwn(el, "[data-title-name]")!.textContent).toBe("Table 12 · 15 Oct");
  expect(inOwn(el, "[data-title-reopened]")!.textContent).toBe("Reopened");
  expect(own(el)!.shadowRoot!.textContent).toContain("Red wine");
  expect(el.shadowRoot!.querySelector("till-bill-pay-dialog, till-find-bill-dialog")).toBeNull();
  expect(tableOrder(el)).toBeNull();
  expect(api.seatTable!).not.toHaveBeenCalled();
  expect(shell(el).shadowRoot!.querySelector("[data-bills]")!.getAttribute("aria-current")).toBe(
    "page",
  );
});

const counter = () =>
  reopenedRow({
    partyId: null,
    tables: [],
    orderNumber: 41,
    offTable: { paidAt: "2026-10-16T20:41:00Z" },
  });

it("resumes yesterday’s reopened Counter order from Bills without closing it on Back", async () => {
  box.listed = counter();
  const { el, api } = await openFromBills();
  expect(inOwn(el, "[data-title-name]")!.textContent).toBe("Order 41 · Yesterday");
  back(el);
  await expect.poll(() => billsShown(el)).toBe(true);
  expect(api.closeReopenedBill!).not.toHaveBeenCalled();
});

it("resumes the reopened bill even when the Counter list still offers the basket", async () => {
  box.listed = counter();
  const api = boxApi();
  const { el } = await mountApp(api);
  await openBills(el);
  const view = bills(el)!;
  view.snapshot = {
    ...view.snapshot!,
    canOpen: () => true,
    orders: [{ ...heldSummary, id: ID, sentAt: PAID_AT }],
  };
  await view.updateComplete;
  billRowOf(el)!.click();
  await flush(el, 8);
  expect(api.getFindBill!).toHaveBeenCalledWith(ID, expect.anything());
  expect(own(el)).not.toBeNull();
});

it("has its own address, which opens the same bill after a reload", async () => {
  const { el } = await openFromBills();
  expect(location.pathname).toContain(ID);
  el.remove();

  const { el: again } = await mountApp(boxApi());
  await flush(again);
  emit(again.shadowRoot!.querySelector("till-lock-screen")!, "logged-in", {
    personId: "p1",
    displayName: "Ana",
    permissions: ["payment.take"],
  });

  await expect
    .poll(() => own(again) && inOwn(again, "[data-title-name]")?.textContent)
    .toBe("Table 12 · 15 Oct");
});

it.each<[string, () => void, [string, string][]]>([
  ["as it was last closed", () => {}, CLOSE],
  [
    "as it was last closed, and owing then too",
    () => {
      box.bill = { outstanding: "10.00" };
      box.balance = { received: "50.00", outstanding: "10.00" };
    },
    CLOSE,
  ],
  ["changed and exactly paid", () => (box.unchanged = false), CLOSE],
  [
    "changed and still owing",
    () => {
      box.unchanged = false;
      box.bill = { outstanding: "9.00" };
      box.balance = { received: "51.00", outstanding: "9.00" };
    },
    [],
  ],
  [
    "waiting for a card payment",
    () => (box.balance = { reserved: "60.00", payments: [{ ...card, state: "pending" }] }),
    [],
  ],
  [
    "waiting for a refund",
    () =>
      (box.balance = {
        payments: [
          {
            ...card,
            refunds: [
              { id: "r", state: "pending", appliedAmount: "20.00", tipAmount: "0.00" },
            ] as never,
          },
        ],
      }),
    [],
  ],
])("the foot of a bill %s", async (_, arrange, expected) => {
  arrange();
  const { el } = await openFromBills();
  await expect.poll(() => foot(el)).toEqual(expected);
});

it("offers no Close to someone without Take payments", async () => {
  box.unchanged = false;
  const { el } = await openFromBills({}, []);
  await flush(el);
  expect(foot(el)).toEqual([]);
});

it("shows Close's page with no amount for an exactly paid bill, and Back leaves the bill open", async () => {
  box.unchanged = false;
  const { el, api } = await openFromBills();
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  pressClose(el);
  await expect.poll(() => closePage(el)?.step.waiting).toBe(false);
  await closePage(el)!.updateComplete;
  expect(closePage(el)!.step).toMatchObject({
    amount: "0.00",
    overpaid: false,
    billName: "Table 12 · 15 Oct",
  });
  expect(inPage(el, "wt-amount-block")!.checkVisibility()).toBe(false);
  expect(inPage(el, "[data-quiet-pay-amount]")).toBeNull();
  closePage(el)!.step.cancel();
  await expect.poll(() => closePage(el)).toBeNull();
  expect(foot(el)).toEqual(CLOSE);
  expect(api.closeReopenedBill!).not.toHaveBeenCalled();
});

it("Close closes the bill and shows its receipt, with Bills behind it", async () => {
  const { el, api } = await openFromBills();
  pressClose(el);

  await expect.poll(() => receipt(el)).not.toBeNull();
  expect(api.closeReopenedBill!).toHaveBeenCalledExactlyOnceWith(
    ID,
    { how: "unchanged", expectedRevision: 6 },
    expect.anything(),
  );
  expect(api.closeZeroBill!).not.toHaveBeenCalled();
  expect(api.getTransactionReceipt!).toHaveBeenCalledExactlyOnceWith(
    "sale-1203",
    expect.anything(),
  );
  expect(own(el)).toBeNull();
  emit(receipt(el)!, "back-to-find-bill");
  await expect.poll(() => billsShown(el)).toBe(true);
});

describe("a bill that owed money when it was reopened", () => {
  const owes = () => {
    box.bill = { outstanding: "10.00" };
    box.balance = { received: "50.00", outstanding: "10.00" };
  };

  it("is closed by Close", async () => {
    owes();
    const { el, api } = await openFromBills();
    pressClose(el);

    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(api.closeReopenedBill!).toHaveBeenCalledExactlyOnceWith(
      ID,
      { how: "unchanged", expectedRevision: 6 },
      expect.anything(),
    );
    expect(banner(el)).toBeNull();
  });

  it("is closed by Back where this till reopened it", async () => {
    owes();
    const { el, api } = await reopenAfterFinish();
    back(el);

    await expect.poll(() => box.reopened).toBe(false);
    expect(api.closeReopenedBill!).toHaveBeenCalledExactlyOnceWith(ID, {
      how: "unchanged",
      expectedRevision: 6,
    });
    expect(billsShown(el)).toBe(true);
  });
});

it("a close whose answer was lost shows the receipt, and says nothing", async () => {
  const { el, api } = await openFromBills({
    closeReopenedBill: vi.fn(async () => {
      box.reopened = false;
      throw new TypeError("Failed to fetch");
    }),
  });
  pressClose(el);

  await expect.poll(() => receipt(el)).not.toBeNull();
  await flush(el);
  expect(api.closeReopenedBill!).toHaveBeenCalledOnce();
  expect(banner(el)).toBeNull();
});

it.each(["here", "elsewhere"])(
  "shows the correction a bill already had once it is closed unchanged %s",
  async (where) => {
    box.receipt = { saleId: "sale-earlier-correction", workingOrderId: null };
    const stream = liveReadFixture();
    const { el, api } = await openFromBills({ readLiveEvents: stream.read });
    if (where === "here") pressClose(el);
    else {
      box.reopened = false;
      stream.event("ready");
      stream.event("change", '[{"type":"working_orders"}]');
    }

    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(api.getTransactionReceipt!).toHaveBeenCalledExactlyOnceWith(
      "sale-earlier-correction",
      expect.anything(),
    );
  },
);

it("closes a full invoice by the customer the bill has", async () => {
  const recipient = {
    taxId: "B12345674",
    legalName: "Acme SL",
    address: "Calle 1",
    countryCode: "ES",
  };
  box.bill = { invoiceType: "F1", recipient };
  box.unchanged = false;
  const { el, api } = await openFromBills();
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  pressClose(el);
  await expect.poll(() => closePage(el)?.step.invoice?.name).toBe("Acme SL");
  await closeChanged(el);
  await expect
    .poll(() => api.closeReopenedBill!)
    .toHaveBeenCalledExactlyOnceWith(ID, { how: "print", expectedRevision: 6 }, expect.anything());
});

it.each([
  ["cannot be read", () => Promise.reject(new Error("down"))],
  ["does not say what closing files", async () => ({ emailAvailable: true, printers: [] })],
])("names a full invoice's customer on Close's page when the box's answer %s", async (_, read) => {
  box.bill = {
    invoiceType: "F1",
    recipient: {
      taxId: "B12345674",
      legalName: "Acme SL",
      address: "Calle 1",
      countryCode: "ES",
    },
  };
  const { el } = await openFromBills({ getInvoiceDeliveryOptions: vi.fn(read) });
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  pressClose(el);
  await expect.poll(() => closePage(el)?.step.waiting).toBe(false);
  expect(closePage(el)!.step.invoice?.name).toBe("Acme SL");
  await closePage(el)!.updateComplete;
  const ways = inPage(el, "wt-segmented-control") as HTMLElementTagNameMap["wt-segmented-control"];
  expect(ways.options.map(({ label }) => label)).toEqual(["Print invoice", "Email invoice"]);
});

it("Close on its page, printing, shows the correction the close filed", async () => {
  box.unchanged = false;
  const { el, api } = await openFromBills();
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  pressClose(el);
  await expect.poll(() => closePage(el)).not.toBeNull();
  await flush(el);
  expect(api.closeReopenedBill!).not.toHaveBeenCalled();
  await closeChanged(el);

  await expect.poll(() => receipt(el)).not.toBeNull();
  expect(api.closeReopenedBill!).toHaveBeenCalledExactlyOnceWith(
    ID,
    { how: "print", expectedRevision: 6 },
    expect.anything(),
  );
  expect(api.getTransactionReceipt!).toHaveBeenCalledExactlyOnceWith("sale-r", expect.anything());
});

it.each([
  ["", false, "0.00", "Bill closed."],
  [", also when the news of the close comes before its answer", true, "0.00", "Bill closed."],
  [", saying what is still overpaid", false, "20.00", "Bill closed. €20.00 overpaid."],
])(
  "a correction the box could not print is offered again on its own window, over Bills%s",
  async (_, newsFirst, overpaid, words) => {
    box.unchanged = false;
    box.balance = { overpaid };
    const stream = liveReadFixture();
    const { el, api } = await openFromBills({
      readLiveEvents: stream.read,
      closeReopenedBill: vi.fn(async () => {
        if (newsFirst) {
          box.reopened = false;
          const reads = api.getBillReopening!.mock.calls.length;
          stream.event("ready");
          stream.event("change", '[{"type":"working_orders"}]');
          await expect.poll(() => api.getBillReopening!.mock.calls.length).toBeGreaterThan(reads);
          await flush(el);
        }
        return {
          invoice: saleResult,
          correction: { saleId: "sale-r", way: "listed", fullInvoice: false },
        };
      }),
    });
    await expect.poll(() => foot(el)).toEqual(CLOSE);
    await closeChanged(el);

    await expect.poll(() => own(el)).toBeNull();
    await flush(el);
    expect(billsShown(el)).toBe(true);
    const shown = el.shadowRoot!.querySelector("till-settlement-document-dialog")!.shadowRoot!;
    expect(shown.querySelector("[data-undelivered]")!.textContent).toBe(t("paid.receipt_not_sent"));
    expect(shown.querySelector("[data-refund-outcome]")!.textContent!.trim()).toBe(words);
    expect(receipt(el)).toBeNull();
  },
);

it.each([
  ["listed", t("paid.receipt_not_sent") + "."],
  ["emailed", undefined],
] as const)(
  "says a correction was filed on a till that takes orders only, its document %s",
  async (way, sent) => {
    box.unchanged = false;
    // The box leaves the address out for this till.
    box.correction = { saleId: "sale-r", way, fullInvoice: false };
    const { el } = await openFromBills({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["take-orders"] }),
    });
    await expect.poll(() => foot(el)).toEqual(CLOSE);
    await closeChanged(el, way === "emailed" ? "acme@example.com" : undefined);

    await expect.poll(() => said(el)).toBeTruthy();
    expect(said(el)).toBe([t("close_paid.closed"), sent].filter(Boolean).join(" "));
  },
);

it("says why the box refused Close on its page for a bill that owes since, and offers no Close", async () => {
  box.unchanged = false;
  const { el } = await openFromBills({
    closeReopenedBill: vi.fn(async () => {
      box.bill = { outstanding: "4.00" };
      box.balance = { received: "56.00", outstanding: "4.00" };
      throw { code: "management.request_invalid", field: "amount", status: 400 };
    }),
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt", "take-cash"] }),
  });
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  await closeChanged(el);

  await expect.poll(() => closePage(el)).toBeNull();
  await flush(el);
  expect(foot(el)).toEqual([["Pay €4.00", "primary"]]);
  expect(inOwn(el, "[data-order-foot-bar] > .form-message")?.textContent).toBe(
    codeMessage("bill.allocation_changed"),
  );
});

it("Email on Close's page asks for the address and closes with it", async () => {
  box.unchanged = false;
  const { el, api } = await openFromBills();
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  await closeChanged(el, "acme@example.com");

  await expect
    .poll(() => api.closeReopenedBill!)
    .toHaveBeenCalledExactlyOnceWith(
      ID,
      {
        how: "email",
        recipient: "acme@example.com",
        requestKey: expect.any(String) as string,
        expectedRevision: 6,
      },
      expect.anything(),
    );
});

it("says why the box refused to close, and reads the bill again", async () => {
  const { el, api } = await openFromBills({
    closeReopenedBill: vi
      .fn()
      .mockRejectedValue({ code: "working_order.out_of_date", status: 409 }),
  });
  const reads = api.getBillReopening!.mock.calls.length;
  pressClose(el);

  await expect
    .poll(() => inOwn(el, "[data-order-foot-bar] > .form-message")?.textContent)
    .toBe(codeMessage("working_order.out_of_date"));
  expect(api.getBillReopening!.mock.calls.length).toBeGreaterThan(reads);
  expect(own(el)).not.toBeNull();
});

it("opens its own screen from a table another till has just finished, and leaves the tables alone", async () => {
  const { el, api } = await reopenAfterFinish();

  expect(tableOrder(el)).toBeNull();
  expect(inOwn(el, "[data-title-name]")!.textContent).toBe("Table 12 · 15 Oct");
  expect(banner(el)).toBeNull();
  expect(api.finishTable!).not.toHaveBeenCalled();
});

it("Back closes a bill this till reopened and did not change, and goes to Bills", async () => {
  const { el, api } = await reopenAfterFinish();
  back(el);

  await expect.poll(() => billsShown(el)).toBe(true);
  await expect.poll(() => api.closeReopenedBill!).toHaveBeenCalledOnce();
  await flush(el);
  expect(billsShown(el)).toBe(true);
  expect(receipt(el)).toBeNull();
  expect(banner(el)).toBeNull();
});

it("the browser's Back finds Bills behind a bill reopened at its table, and closes it too", async () => {
  const { el, api } = await reopenAfterFinish();
  history.back();
  await expect.poll(() => billsShown(el)).toBe(true);
  await expect.poll(() => api.closeReopenedBill!).toHaveBeenCalledOnce();
});

it("Back leaves a bill opened from Bills as it was", async () => {
  const { el, api } = await openFromBills();
  back(el);
  await expect.poll(() => billsShown(el)).toBe(true);
  expect(api.closeReopenedBill!).not.toHaveBeenCalled();
  expect(location.pathname).not.toContain(ID);
});

it("Back leaves the bill open on a later visit, though this till reopened it on an earlier one", async () => {
  const { el, api } = await reopenAfterFinish();
  emit(shell(el), "screen-select", { screen: "floor" });
  await expect.poll(() => own(el)).toBeNull();
  emit(shell(el), "find-bill");
  await expect.poll(() => billRowOf(el)).not.toBeNull();
  billRowOf(el)!.click();
  await expect.poll(() => own(el) && foot(el)).toEqual(CLOSE);
  back(el);
  await expect.poll(() => billsShown(el)).toBe(true);
  await flush(el);
  expect(api.closeReopenedBill!).not.toHaveBeenCalled();
});

it("Back says nothing when that close fails", async () => {
  const { el, api } = await reopenAfterFinish({
    closeReopenedBill: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  back(el);
  await expect.poll(() => api.closeReopenedBill!).toHaveBeenCalledOnce();
  await flush(el);
  expect(billsShown(el)).toBe(true);
  expect(banner(el)).toBeNull();
});

it.each<[string, () => void, [string, string][], string?]>([
  [
    "it was changed",
    () => {
      box.unchanged = false;
      box.bill = { outstanding: "-20.00", overpaid: "20.00", total: "40.00" };
      box.balance = { total: "40.00", outstanding: "-20.00", overpaid: "20.00" };
    },
    CLOSE,
    "Refund €20.00",
  ],
  [
    "a payment has no answer yet",
    () => (box.balance = { reserved: "60.00", payments: [{ ...card, state: "pending" }] }),
    [],
  ],
])("Back leaves the bill open when %s", async (_, change, left, refund) => {
  const stream = liveReadFixture();
  const { el, api } = await reopenAfterFinish({ readLiveEvents: stream.read });
  change();
  stream.event("ready");
  stream.event("change", '[{"type":"working_orders"}]');
  await expect.poll(() => [foot(el), refundOffered(el)]).toEqual([left, refund]);
  back(el);
  await expect.poll(() => billsShown(el)).toBe(true);
  await flush(el);
  expect(api.closeReopenedBill!).not.toHaveBeenCalled();
});

it("shows the receipt once the bill is found closed, and the table once it is found at one", async () => {
  const stream = liveReadFixture();
  const { el, api } = await openFromBills({ readLiveEvents: stream.read });
  box.reopened = false;
  box.balance = { status: "settled" };
  stream.event("ready");
  stream.event("change", '[{"type":"working_orders"}]');

  await expect.poll(() => receipt(el)).not.toBeNull();
  expect(api.getTransactionReceipt!).toHaveBeenCalledExactlyOnceWith(
    "sale-1203",
    expect.anything(),
  );
  expect(api.closeReopenedBill!).not.toHaveBeenCalled();
});

it("opens the table when the bill is at one after all", async () => {
  box.atTable = true;
  const api = boxApi();
  const { el } = await mountApp(api);
  await openBills(el);
  billRowOf(el)!.click();

  await expect.poll(() => tableOrder(el)?.party?.id).toBe("v1");
  expect(own(el)).toBeNull();
});

it("a bill that cannot be read says so, and Try again reads it", async () => {
  const failing = vi.fn().mockRejectedValueOnce({ code: "server.internal", status: 500 });
  const answer = boxApi().getBillReopening;
  failing.mockImplementation(answer);
  const { el } = await mountApp(boxApi({ getBillReopening: failing }));
  await openBills(el);
  billRowOf(el)!.click();
  await expect.poll(() => own(el)?.shadowRoot!.textContent).toContain(t("held.open_failed"));

  inOwn(el, "[data-first-read-failed] wt-button, [data-first-read-failed] button")!.click();
  await expect.poll(() => inOwn(el, "[data-title-name]")?.textContent).toBe("Table 12 · 15 Oct");
});

it("View payments opens the bill's payments over its screen", async () => {
  const { el } = await openFromBills();
  expect(inOwn(el, "[data-give-back], [data-keep-as-tip]")).toBeNull();
  press(el, "[data-view-payments]");
  await expect.poll(() => el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull();
  expect(own(el)).not.toBeNull();
});

it("View payments dates each refund and opens Refund on the chosen payment", async () => {
  const paid = {
    ...card,
    method: "card",
    entry: "reader",
    applied: "30.00",
    amount: "30.00",
  } as const;
  const refunds = ["10:11", "11:23"].map((time, index) => ({
    id: "refund-" + index,
    paymentId: paid.id,
    submissionId: "submission-" + index,
    appliedAmount: "5.00",
    tipAmount: "0.00",
    reason: "",
    state: "completed" as const,
    createdAt: "2026-10-16T09:00:00Z",
    completedAt: "2026-10-16T" + time + ":00Z",
  }));
  box.balance = {
    timeZone: "Europe/Madrid",
    outstanding: "-10.00",
    overpaid: "10.00",
    received: "50.00",
    total: "40.00",
    payments: [
      { ...paid, refunds },
      { ...paid, id: "pay-2" },
    ],
  };
  const { el } = await openFromBills();
  press(el, "[data-view-payments]");
  const shown = () => el.shadowRoot!.querySelector("till-bill-pay-dialog")?.shadowRoot;
  await expect.poll(() => shown()?.querySelectorAll("[data-payment]").length).toBe(2);
  expect(shown()!.querySelector('wt-button[slot="cancel"]')?.textContent.trim()).toBe(
    t("bill_pay.close"),
  );
  const rows = [...shown()!.querySelectorAll('[data-payment-refunded="pay-1"]')];
  expect(rows.map((row) => row.querySelector("wt-menu-row")!.description)).toEqual([
    expect.stringContaining("12:11"),
    expect.stringContaining("13:23"),
  ]);
  const buttons = [...shown()!.querySelectorAll<HTMLElement>("[data-payment-refund]")];
  expect(buttons.map((button) => button.dataset.paymentRefund)).toEqual(["pay-1", "pay-2"]);
  buttons[1]!.click();
  await expect
    .poll(() => el.shadowRoot!.querySelector("till-bill-refund-dialog")?.payment.id)
    .toBe("pay-2");
});

it("announces another till's revision without moving focus", async () => {
  const stream = liveReadFixture();
  const { el } = await openFromBills({ readLiveEvents: stream.read });
  const title = inOwn(el, '[slot="title"]')!;
  const message = () => inOwn(el, "[data-bill-changed]")?.textContent.trim();
  expect(message()).toBeFalsy();
  box.balance = { total: "40.00", outstanding: "-20.00", overpaid: "20.00" };
  box.bill = { revision: 7, ...box.balance };
  box.unchanged = false;
  stream.event("ready");
  stream.event("change", '[{"type":"working_orders"}]');
  await expect.poll(() => refundOffered(el)).toBe("Refund €20.00");
  expect(foot(el)).toEqual(CLOSE);
  expect(message()).toBe("Changed on another device.");
  expect(inOwn(el, "[data-bill-changed]")!.getAttribute("role")).toBe("status");
  expect(own(el)!.shadowRoot!.activeElement).toBe(title);
});

it("puts the focus on its title, read out as one line, and back on the dish after its sheet", async () => {
  const { el } = await openFromBills();
  const title = inOwn(el, '[slot="title"]')!;
  expect(own(el)!.shadowRoot!.activeElement).toBe(title);
  expect(title.querySelector(".visually-hidden")!.textContent).toBe("Table 12, 15 Oct, Reopened");
  for (const shown of title.querySelectorAll("[data-title-name], [data-title-reopened]"))
    expect(shown.closest('[aria-hidden="true"]')).not.toBeNull();
});

it.each(["light", "dark"] as const)("has no axe violation on a phone in %s", async (theme) => {
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(1280, 800));
  box.unchanged = false;
  const { el } = await openFromBills();
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  const ground = () => getComputedStyle(own(el)!).backgroundColor;
  const light = ground();
  el.parentElement!.dataset.theme = theme;
  expect(ground() === light).toBe(theme === "light");
  expect(own(el)!.scrollWidth).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(el);
});

const reopenRow = (el: TillApp) =>
  receipt(el)?.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
    '[data-test="reopen-bill"]',
  ) ?? null;
const cashPaid = {
  tenderId: "11111111-1111-4111-8111-111111111111",
  method: "cash",
  last4: null,
  appliedRemaining: "60.00",
  tipRemaining: "0.00",
  pendingRefundId: null,
  manual: false,
};
const refused = (code: string, extra = {}) => ({ code, status: 409, ...extra });

/** The closed bill's receipt, opened from its row in Bills. */
async function openReceipt(over: Record<string, unknown> = {}, workingOrderId: string | null = ID) {
  box.reopened = false;
  const api = boxApi({
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt", "take-cash"] }),
    reopenBill: vi.fn(async () => {
      box.reopened = true;
      return { ...row, partyId: "v1", ...(!box.atTable && { atTable: false }) };
    }),
    ...over,
  });
  const { el } = await mountApp(api);
  await openBills(el);
  emit(bills(el)!, "find-transaction-open", {
    row: transactionRow({ saleId: "sale-1203", workingOrderId }),
  });
  await expect.poll(() => receipt(el)).not.toBeNull();
  await expect.poll(() => api.getBillReopening!).toHaveBeenCalled();
  await flush(el, 6);
  return { el, api };
}
async function pressReopen(el: TillApp) {
  reopenRow(el)!.focus();
  reopenRow(el)!.click();
  await flush(el, 8);
}

describe("Reopen bill on a receipt opened from Bills", () => {
  it("is under Print again and Make it a full invoice, above a filled Pay and with no Refund, and opens the bill on its own screen", async () => {
    const invoice = { invoiceType: "F2", recipient: null } as const;
    box.balance = { received: "40.00", outstanding: "20.00", payAgain: { edit: null, invoice } };
    const { el, api } = await openReceipt({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["print-receipt", "take-cash", "take-orders"],
      }),
      previewFullInvoice: vi.fn().mockResolvedValue({}),
      getTransactionReceipt: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F2" }),
      getRefundableTenders: vi.fn().mockResolvedValue([cashPaid]),
    });
    const rows = reopenRow(el)!.parentElement!.querySelectorAll(
      "wt-choice-tile, till-receipt-full-invoice, [data-pay]",
    );
    const labels = [...rows].map(
      (row) =>
        (
          row.shadowRoot!.querySelector("wt-choice-tile") ??
          (row as HTMLElementTagNameMap["wt-choice-tile"])
        ).label ?? row.textContent.trim(),
    );
    expect(labels).toEqual(["Print again", "Make it a full invoice", "Reopen bill", "Pay €20.00"]);
    expect(rows[3]!.getAttribute("variant")).toBe("primary");
    await pressReopen(el);

    await expect.poll(() => own(el) && inOwn(el, "[data-title-reopened]")).toBeTruthy();
    expect(api.reopenBill!).toHaveBeenCalledExactlyOnceWith(
      ID,
      { expectedRevision: 7 },
      expect.anything(),
    );
    expect(tableOrder(el)).toBeNull();
    expect(banner(el)).toBeNull();
    await expect.poll(() => foot(el)).toHaveLength(1);
    history.back();
    await expect.poll(() => billsShown(el)).toBe(true);
    await expect.poll(() => api.closeReopenedBill!).toHaveBeenCalledOnce();
    expect(receipt(el)).toBeNull();
  });

  it("keeps the Counter number through Reopen and Close", async () => {
    box.listed = counter();
    const { el } = await openReceipt({
      reopenBill: vi.fn(async () => {
        box.reopened = true;
        return { id: ID, orderNumber: 41, atTable: false };
      }),
      getTransactionReceipt: vi.fn(async () => ({
        ...saleResult,
        issuedAt: box.listed.offTable!.paidAt,
        issuedBy: "Marcos",
      })),
    });
    await pressReopen(el);
    await expect.poll(() => own(el) && inOwn(el, "[data-foot]")).toBeTruthy();
    expect(inOwn(el, "[data-title-name]")!.textContent).toBe("Order 41 · Yesterday");
    press(el, "[data-foot]");
    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(receipt(el)!.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe(
      "Order 41 · Yesterday · Marcos",
    );
  });

  it("asks about a correction by the bill it names", async () => {
    const { el, api } = await openReceipt(
      { getTransactionReceipt: vi.fn().mockResolvedValue({ ...saleResult, billId: ID }) },
      null,
    );
    expect(api.getBillReopening!).toHaveBeenCalledWith(ID, expect.anything());
    expect(reopenRow(el)).not.toBeNull();
  });

  it("opens the table when the bill's table is still open", async () => {
    box.atTable = true;
    const { el, api } = await openReceipt();
    await pressReopen(el);
    await expect.poll(() => tableOrder(el)?.party?.id).toBe("v1");
    expect(own(el)).toBeNull();
    // The bill's own screen, which would find the table too, was never opened.
    expect(api.getBillReopening!).toHaveBeenCalledOnce();
  });

  it.each([
    ["the box would refuse it", {}],
    ["the box does not say", { getBillReopening: vi.fn().mockRejectedValue(new TypeError()) }],
  ])("is not there when %s", async (_, over) => {
    box.mayReopen = false;
    const { el } = await openReceipt(over);
    expect(reopenRow(el)).toBeNull();
    expect(line(el)).toBeNull();
  });

  it("appears once a waiting refund ends, whether staff close its window or the box says so", async () => {
    box.mayReopen = false;
    const stream = liveReadFixture();
    const { el, api } = await openReceipt({
      readLiveEvents: stream.read,
      getRefundableTenders: vi.fn().mockResolvedValue([cashPaid]),
    });
    expect(reopenRow(el)).toBeNull();
    receipt(el)!.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
    await flush(el);
    box.mayReopen = true;
    emit(el.shadowRoot!.querySelector("till-give-back-dialog")!, "give-back-close");
    await expect.poll(() => reopenRow(el)).not.toBeNull();

    const reads = api.getBillReopening!.mock.calls.length;
    stream.event("ready");
    await expect.poll(() => api.getBillReopening!.mock.calls.length).toBeGreaterThan(reads);
    box.mayReopen = false;
    stream.event("change", '[{"type":"refunds"}]');
    await expect.poll(() => reopenRow(el)).toBeNull();
    expect(receipt(el)!.shadowRoot!.querySelector("[data-give-back]")).not.toBeNull();
  });

  it("asks for a PIN on an earlier day, and keeps asking after a wrong one", async () => {
    const lacking = refused("authorization.not_permitted", { permission: "sale.rectify" });
    const { el, api } = await openReceipt({
      listApprovers: vi.fn().mockResolvedValue([{ personId: "r1", displayName: "Rosa" }]),
    });
    api.reopenBill!.mockRejectedValueOnce(lacking).mockRejectedValueOnce(refused("pin.invalid"));
    const pin = () => el.shadowRoot!.querySelector("till-supervisor-override-dialog");
    const authorise = async (digits: string) => {
      await typeApproverPin(pin()!, digits);
      pin()!.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
      await flush(el, 8);
    };
    await pressReopen(el);
    expect(pin()!.reason).toBe("Reopen bill");
    await chooseApprover(pin()!, "r1");
    await authorise("1111");
    expect(shownRefusal(pin()!)).toBe(t("override.pin_invalid"));
    await authorise("2468");

    await expect.poll(() => own(el)).not.toBeNull();
    expect(pin()).toBeNull();
    expect(api.reopenBill!.mock.lastCall![1]).toEqual({
      expectedRevision: 7,
      approver: { personId: "r1", pin: "2468" },
    });
  });

  it.each([
    ["order.payment_in_flight", "Not reopened. A card payment has no answer yet."],
    ["bill.closed_at_zero", "Not reopened. This bill was corrected to zero."],
    ["bill.refund_in_progress", `Not reopened. ${codeMessage("bill.refund_in_progress")}`],
    ["server.internal", `Not reopened. ${codeMessage("server.internal")}`],
  ])("says why above the receipt when the box refuses with %s", async (code, words) => {
    const { el } = await openReceipt({ reopenBill: vi.fn().mockRejectedValue(refused(code)) });
    await pressReopen(el);

    expect(said(el)).toBe(words);
    expect(line(el)!.querySelector('[role="alert"]')).not.toBeNull();
    expect(receipt(el)!.shadowRoot!.activeElement).toBe(reopenRow(el));
    expect(banner(el)).toBeNull();
  });

  it.each(["bill.not_closed", "working_order.out_of_date"])(
    "reads the bill again and says nothing on %s",
    async (code) => {
      const { el } = await openReceipt({
        reopenBill: vi.fn(async () => {
          box.mayReopen = false;
          throw refused(code);
        }),
      });
      await pressReopen(el);
      await expect.poll(() => reopenRow(el)).toBeNull();
      expect(line(el)).toBeNull();
      expect(banner(el)).toBeNull();
    },
  );

  it.each([
    ["somebody else reopened it first", refused("bill.reopened")],
    ["the answer was lost", new TypeError("Failed to fetch")],
  ])("opens the bill and says nothing when %s, and Back leaves it open", async (_, answer) => {
    const { el, api } = await openReceipt({
      reopenBill: vi.fn(async () => {
        box.reopened = true;
        throw answer;
      }),
    });
    await pressReopen(el);
    await expect.poll(() => own(el) && foot(el).length).toBe(1);
    expect(banner(el)).toBeNull();
    back(el);
    await expect.poll(() => billsShown(el)).toBe(true);
    expect(api.closeReopenedBill!).not.toHaveBeenCalled();
  });

  it("claims the bill was not reopened only once the box has said so", async () => {
    const { el, api } = await openReceipt({
      reopenBill: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await pressReopen(el);
    expect(said(el)).toBe("Not reopened. The box did not answer.");
    api.getBillReopening!.mockRejectedValue(new TypeError("Failed to fetch"));
    await pressReopen(el);
    expect(said(el)).toBe("The box did not answer.");
  });
});

it.each(["here, unchanged", "here, with a correction", "elsewhere"])(
  "says under the number of the receipt it closed on when that was issued and by whom: %s",
  async (closed) => {
    const issuedAt = new Date().toISOString();
    const stream = liveReadFixture();
    box.unchanged = closed !== "here, with a correction";
    const { el } = await openFromBills({
      readLiveEvents: stream.read,
      getTransactionReceipt: vi.fn(async () =>
        closed === "here, unchanged"
          ? { ...saleResult, issuedAt: PAID_AT, issuedBy: "Marcos" }
          : { ...saleResult, issuedAt, issuedBy: "Rosa" },
      ),
    });
    if (closed === "elsewhere") {
      box.reopened = false;
      stream.event("ready");
      stream.event("change", '[{"type":"working_orders"}]');
    } else {
      await expect.poll(() => foot(el)).toEqual(CLOSE);
      if (box.unchanged) pressClose(el);
      else await closeChanged(el);
    }

    await expect.poll(() => receipt(el)).not.toBeNull();
    const time = new Intl.DateTimeFormat("en-GB", {
      timeStyle: "short",
      timeZone: "Europe/Madrid",
    }).format(new Date(issuedAt));
    expect(receipt(el)!.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe(
      closed === "here, unchanged" ? "Table 12 · 15 Oct · Marcos" : `Table 12 · ${time} · Rosa`,
    );
  },
);

it.each([true, false])(
  "shows the totals and payments of the bill a correction names, and Pay only where it is offered: %s",
  async (offered) => {
    const invoice = { invoiceType: "F2", recipient: null } as const;
    box.balance = {
      total: "40.00",
      received: "30.00",
      outstanding: "10.00",
      ...(offered && { payAgain: { edit: null, invoice } }),
    };
    const { el, api } = await openReceipt(
      {
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: ["print-receipt", "take-cash", "take-orders"],
        }),
        getTransactionReceipt: vi.fn().mockResolvedValue({ ...saleResult, billId: ID }),
      },
      null,
    );
    const shown = receipt(el)!.shadowRoot!;
    expect(api.getBillBalance!).toHaveBeenCalledWith(ID);
    expect(shown.querySelector(".closed-history")!.textContent).toContain("€40.00");
    expect(shown.querySelector(".closed-history")!.textContent).toContain("€60.00");
    expect(shown.querySelector("[data-pay]")?.textContent.trim()).toBe(
      offered ? "Pay €10.00" : undefined,
    );
  },
);

it("lights Bills under a receipt opened from Bills", async () => {
  const { el } = await openReceipt();
  const lit = [...shell(el).shadowRoot!.querySelectorAll("[data-floor-bar] [aria-current]")];
  expect(lit.map((button) => button.hasAttribute("data-bills"))).toEqual([true]);
});

it("stops reading its bill once the till leaves the page", async () => {
  const stop = vi.spyOn(ReopenedBillSession.prototype, "stop");
  onTestFinished(() => stop.mockRestore());
  const { el } = await openFromBills();
  expect(stop).not.toHaveBeenCalled();
  el.remove();
  expect(stop).toHaveBeenCalledOnce();
});

describe("the line above the receipt after this till closed the bill", () => {
  const correction = { saleId: "sale-r", fullInvoice: false };
  it.each<[string, Partial<NonNullable<ZeroCloseResult["correction"]>> | null, string]>([
    ["unchanged", null, "Bill closed. Nothing changed."],
    ["printed", { way: "printed" }, "Bill closed. The corrected receipt is printing."],
    [
      "emailed",
      { way: "emailed", recipient: "a@acme.com" },
      "Bill closed. The corrected receipt is being emailed to a@acme.com.",
    ],
    [
      "printed as an invoice",
      { way: "printed", fullInvoice: true },
      "Bill closed. The corrected invoice is printing.",
    ],
    [
      "emailed as an invoice",
      { way: "emailed", recipient: "a@acme.com", fullInvoice: true },
      "Bill closed. The corrected invoice is being emailed to a@acme.com.",
    ],
  ])("says how it closed, and has the focus: %s", async (_, went, words) => {
    box.unchanged = went === null;
    const stream = liveReadFixture();
    // The box's news reaches the till before its answer.
    const news = async () => {
      box.reopened = false;
      if (went) box.correction = { ...correction, ...went };
      stream.event("ready");
      stream.event("change", '[{"type":"working_orders"}]');
      await new Promise((done) => setTimeout(done, 50));
    };
    const { el } = await openFromBills({
      readLiveEvents: stream.read,
      closeReopenedBill: vi.fn(async (_: string, { how }: { how: string }) => {
        expect(how).toBe(went === null ? "unchanged" : went.recipient ? "email" : "print");
        await news();
        return how === "print" ? { invoice: saleResult, correction: box.correction } : {};
      }),
    });
    await expect.poll(() => foot(el).length).toBeGreaterThan(0);
    if (went) await closeChanged(el, went.recipient);
    else pressClose(el);

    await expect.poll(() => said(el)).toBe(words);
    await expect.poll(() => receipt(el)!.shadowRoot!.activeElement).toBe(line(el));
    expect(line(el)!.getAttribute("role")).toBe("status");
  });

  it("shows the time a person closed the bill when this till has no close answer", async () => {
    const stream = liveReadFixture();
    const { el } = await openFromBills({ readLiveEvents: stream.read });
    box.reopened = false;
    box.closedAt = "2026-01-02T18:34:00.000Z";
    box.correction = { saleId: box.receipt.saleId, fullInvoice: false, way: "printed" };
    stream.event("ready");
    stream.event("change", '[{"type":"working_orders"}]');
    await expect.poll(() => receipt(el)).not.toBeNull();
    await flush(el);
    expect(said(el)).toBe("Closed at 19:34.");
  });

  it("is not there when the box reports no staff close time", async () => {
    const stream = liveReadFixture();
    const { el } = await openFromBills({ readLiveEvents: stream.read });
    box.reopened = false;
    stream.event("ready");
    stream.event("change", '[{"type":"working_orders"}]');
    await expect.poll(() => receipt(el)).not.toBeNull();
    await flush(el);
    expect(line(el)).toBeNull();
  });
});

it.each([false, true])(
  "refunds only a card tip beside Reopen bill without opening the bill (card held %s)",
  async (held) => {
    const reason = { code: "tender.refund_in_progress" };
    const tender = { ...cashPaid, method: "card", tipRemaining: "3.00" };
    const cash = { way: "cash", maximum: "8.00", tipLeft: "3.00", available: true, reason: null };
    const reader = { ...cash, way: CARD.way, available: !held, reason: held ? reason : null };
    const view = {
      ...VIEW,
      extraPaid: "8.00",
      refundDestinations: { dishes: [], goodwill: [], extra: held ? [reader, cash] : [reader] },
      ways: [{ ...CARD, extraLeft: "8.00", tipLeft: "3.00" }],
    };
    const refund = fakeGiveBackApi(view);
    const { el, api } = await openReceipt({
      ...refund,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["print-receipt", "take-cash", "integrated-card-payment"],
      }),
      getRefundableTenders: vi
        .fn()
        .mockResolvedValueOnce([tender])
        .mockResolvedValue([
          { ...tender, tipRemaining: "0.00" },
          { ...cashPaid, tipRemaining: "1.00" },
        ]),
    });
    const action = () =>
      receipt(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        "[data-give-back]",
      );
    expect(reopenRow(el)).not.toBeNull();
    expect(action()?.hint).toBe("Tip");
    expect(action()?.label).toBe("Refund €3.00");
    action()!.click();
    await flush(el, 6);
    const dialog = el.shadowRoot!.querySelector("till-give-back-dialog")!;
    const root = dialog.shadowRoot!;
    expect(root.querySelector("wt-top-bar")!.heading).toBe("Tip");
    expect(root.querySelector("[data-choice]")).toBeNull();
    expect(root.querySelector("wt-top-bar")!.backAccessibleLabel).toBe(dialog.invoiceNumber);
    expect(refund.previewGiveBack.mock.calls[0]?.[1]).toMatchObject({
      purpose: "extra",
      amount: "3.00",
      way: held ? "cash" : CARD.way,
    });
    if (held) {
      emit(root.querySelector("wt-combobox[name=reason]")!, "wt-change", { value: "complaint" });
      await flush(el, 4);
      await openRefundMethod(dialog);
      expect(root.querySelector('[data-way-reason="card-1"]')?.textContent?.trim()).toBe(
        codeMessage(reason.code),
      );
      refund.readGiveBack.mockResolvedValue({ ...view, refundIds: ["other"] });
      refund.giveBack.mockRejectedValueOnce({ code: "give_back.changed", status: 409 });
      root.querySelector<HTMLElement>("[data-submit]")!.click();
      const error = () => root.querySelector("wt-form-actions")?.error;
      await expect
        .poll(error)
        .toContain("There is already another refund on this receipt. Yours was not made.");
      expect(root.querySelector("wt-top-bar")!.heading).toBe("Refund method");
      refundBackButton(dialog).click();
      await flush(el, 4);
      expect(root.querySelector("wt-combobox")!.value).toBe("complaint");
      emit(dialog, "give-back-close");
    } else refundBackButton(dialog).click();
    expect(api.reopenBill!).not.toHaveBeenCalled();
    await expect.poll(action).toBeNull();
    expect(reopenRow(el)).not.toBeNull();
  },
);

describe("SumUp refund on the reopened bill", () => {
  const refund = {
    id: "refund-2",
    paymentId: card.id,
    submissionId: "send-2",
    appliedAmount: "8.00",
    tipAmount: "0.50",
    reason: "",
    provider: "sumup",
    createdAt: "2026-10-17T09:58:50Z",
    sentAt: "2026-10-17T09:59:00Z",
    completedAt: null,
    state: "pending",
    lastLookupAnswer: "none",
    lastLookupAt: "2026-10-17T10:00:00Z",
  } as const;

  async function waiting(
    sentAt: string,
    permissions = ["payment.take", "sale.refund"],
    reader = true,
    boxTime?: string,
  ) {
    const payment = { ...card, method: "card", entry: "reader" } as const;
    box.balance = {
      total: "52.00",
      outstanding: "-8.00",
      overpaid: "8.00",
      payments: [
        {
          ...payment,
          refunds: [
            {
              ...refund,
              sentAt,
              ...(boxTime ? { boxTime, lastLookupAt: undefined, lastLookupAnswer: undefined } : {}),
            },
          ],
        },
      ],
    };
    return openFromBills(
      {
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: reader ? ["integrated-card-payment", "print-receipt"] : ["print-receipt"],
        }),
        listRefundAuthorizers: vi.fn().mockResolvedValue([{ personId: "r1", displayName: "Rosa" }]),
        checkBillRefund: vi.fn(async () => ({ ...openBalance, ...box.balance })),
        countBillRefund: vi.fn(async () => {
          box.balance.payments = [
            {
              ...payment,
              refunds: [
                { ...refund, state: "failed", countedBy: "Ana", countedAt: "2026-10-17T10:00:00Z" },
              ],
            },
          ];
          return { ...openBalance, ...box.balance };
        }),
      },
      permissions,
    );
  }

  it.each([
    ["completed", "SumUp confirmed the refund of €8.50."],
    ["failed", "SumUp confirmed that €8.50 was not refunded."],
  ] as const)("shows SumUp's %s answer until the next bill action", async (state, message) => {
    const { el } = await waiting(refund.sentAt);
    const screen = own(el)!;
    const bill = screen.bill!;
    const balance = {
      ...bill.balance,
      ...(state === "completed"
        ? { received: "52.00", outstanding: "0.00", overpaid: "0.00" }
        : {}),
      payments: [
        {
          ...bill.balance.payments[0]!,
          refunds: [{ ...refund, state, completedAt: "2026-10-17T10:01:00Z" }],
        },
      ],
    };
    box.balance = balance;
    inOwn(el, "till-refund-waiting")!
      .shadowRoot!.querySelector<HTMLElement>(".ask-actions wt-button")!
      .click();
    const line = () => inOwn(el, "[data-refund-outcome]")?.textContent;
    await expect.poll(line).toBe(message);
    await screen.refundChecks!.refresh(balance);
    await screen.updateComplete;
    expect(line()).toBe(message);
    inOwn(el, "[data-view-payments]")!.click();
    await screen.updateComplete;
    expect(line()).toBeUndefined();
  });

  it("keeps a quick confirmation off the bill when no waiting message appeared", async () => {
    const { el } = await waiting("2026-10-17T09:59:50Z");
    const screen = own(el)!;
    const balance = screen.bill!.balance;
    const payment = balance.payments[0]!;
    expect(inOwn(el, "[data-waiting-refund]")).not.toBeNull();
    screen.bill = {
      ...screen.bill!,
      balance: {
        ...balance,
        overpaid: "0.00",
        outstanding: "0.00",
        payments: [
          {
            ...payment,
            refunds: [
              { ...payment.refunds[0]!, state: "completed", completedAt: "2026-10-17T10:00:00Z" },
            ],
          },
        ],
      },
    };
    await screen.updateComplete;
    expect(inOwn(el, "[data-waiting-refund]")).toBeNull();
    expect(inOwn(el, "[data-refund-outcome]")).toBeNull();
  });

  it("shows only the waiting amount before the minute", async () => {
    const { el } = await waiting("2026-10-17T09:59:01Z");
    const totals = inOwn(el, "[data-bill-totals]")!;
    expect(totals.textContent).toContain("Refund waiting for SumUp");
    expect(totals.querySelectorAll("[data-waiting-refund], [data-pay-refunding]")).toHaveLength(1);
    expect(totals.textContent).toContain("€8.50");
    expect(totals.textContent).not.toContain("Overpaid");
    expect(inOwn(el, "[data-give-back], [data-keep-as-tip]")).toBeNull();
    const actions = () => inOwn(el, "till-refund-waiting")?.shadowRoot?.querySelector("wt-button");
    expect(actions()).toBeFalsy();
    vi.setSystemTime(new Date("2026-10-17T10:00:01Z"));
    await expect.poll(actions, { timeout: 2500 }).toBeTruthy();
  });

  it("checks and counts the waiting refund from View payments without leaving the list", async () => {
    const { el, api } = await waiting(refund.sentAt);
    press(el, "[data-view-payments]");
    const list = () => el.shadowRoot!.querySelector("till-bill-pay-dialog")?.shadowRoot;
    const actions = () =>
      list()?.querySelector("[data-payment-refunded] till-refund-waiting")?.shadowRoot;
    await expect.poll(() => actions()?.textContent).toContain("Count as not refunded");
    const row = list()!.querySelector("[data-payment-refunded]")!;
    expect.soft(row.hasAttribute("tabindex")).toBe(false);
    const buttons = actions()!.querySelector(".ask-actions")!;
    expect.soft(getComputedStyle(buttons).marginTop).toBe("8px");
    expect(list()!.querySelector("[data-waiting-refund] dd")?.textContent).toBe("−\u2060€8.50");
    expect(list()!.querySelectorAll("[data-pay-refunding], [data-payment-refunded]")).toHaveLength(
      1,
    );
    expect(actions()!.querySelector("[role=status]")?.textContent).toContain(
      "SumUp does not show the refund yet.",
    );
    actions()!.querySelector<HTMLElement>(".ask-actions wt-button")!.click();
    await expect
      .poll(() => api.checkBillRefund!.mock.calls)
      .toEqual([[ID, refund.id, { signal: expect.any(AbortSignal) }]]);
    await flush(el);
    expect(actions()!.querySelector("[role=status]")?.textContent).toContain(
      "SumUp still does not show the refund.",
    );
    actions()!.querySelector<HTMLElement>(".ask-actions wt-button:last-child")!.click();
    await expect
      .poll(() => actions()?.textContent)
      .toContain("You can then refund the €8.50 again.");
    actions()!.querySelector<HTMLElement>("wt-form-actions wt-button[variant=primary]")!.click();
    await expect.poll(() => list()?.textContent).toContain("Counted as not refunded by Ana");
    expect(api.countBillRefund).toHaveBeenCalledExactlyOnceWith(ID, refund.id, undefined, {
      signal: expect.any(AbortSignal),
    });
    await flush(el);
    expect(list()?.activeElement?.getAttribute("data-refund-state")).toBe("counted");
    expect(actions()).toBeUndefined();
  });

  it("checks the named refund, then restores Refund with the box's warning after Count", async () => {
    const { el, api } = await waiting(refund.sentAt);
    const notice = () => inOwn(el, "till-refund-waiting")?.shadowRoot;
    expect(notice()?.textContent).toContain("SumUp does not show the refund yet.");
    notice()!.querySelector<HTMLElement>(".ask-actions wt-button")!.click();
    await expect
      .poll(() => notice()?.textContent)
      .toContain("SumUp still does not show the refund.");
    expect(api.checkBillRefund).toHaveBeenCalledExactlyOnceWith(ID, refund.id, {
      signal: expect.any(AbortSignal),
    });
    notice()!.querySelector<HTMLElement>(".ask-actions wt-button:last-child")!.click();
    await flush(el);
    expect(notice()!.textContent).toContain("You can then refund the €8.50 again.");
    expect(notice()!.textContent).not.toContain("keep it as a tip");
    notice()!.querySelector<HTMLElement>("wt-form-actions wt-button[variant=primary]")!.click();
    await expect.poll(() => inOwn(el, "[data-give-back]")).not.toBeNull();
    expect(api.countBillRefund).toHaveBeenCalledExactlyOnceWith(ID, refund.id, undefined, {
      signal: expect.any(AbortSignal),
    });
    expect(notice()).toBeUndefined();
    expect(own(el)!.shadowRoot!.activeElement).toBe(inOwn(el, "[data-view-payments]"));
    expect(own(el)!.shadowRoot!.textContent).toContain("€8.50 counted as not refunded by Ana");
    expect(own(el)!.shadowRoot!.textContent).toContain("The first refund may still go through.");
  });

  it.each([true, false])(
    "offers to keep the whole excess according to payment.take (%s)",
    async (takesPayment) => {
      const { el } = await waiting(refund.sentAt, takesPayment ? undefined : ["sale.refund"]);
      const screen = own(el)!;
      screen.bill = {
        ...screen.bill!,
        balance: {
          ...screen.bill!.balance,
          overpaid: "8.50",
          outstanding: "-8.50",
          total: "51.50",
          payments: [
            { ...card, refunds: [{ ...refund, appliedAmount: "8.50", tipAmount: "0.00" }] },
          ],
        },
      };
      await screen.updateComplete;
      const notice = inOwn(el, "till-refund-waiting")!.shadowRoot!;
      notice.querySelector<HTMLElement>(".ask-actions wt-button:last-child")!.click();
      await flush(el);
      expect(notice.textContent).toContain(
        takesPayment
          ? "You can then refund the €8.50 again or keep it as a tip."
          : "You can then refund the €8.50 again.",
      );
    },
  );

  it("offers only Check again on a till without reader payments", async () => {
    const { el } = await waiting(refund.sentAt, undefined, false);
    const notice = inOwn(el, "till-refund-waiting")?.shadowRoot;
    expect(notice?.textContent ?? "").toContain("Check again");
    expect(notice?.textContent).not.toContain("Count as not refunded");
  });

  it("requires a refund approver when the operator cannot refund", async () => {
    const { el, api } = await waiting(refund.sentAt, ["payment.take"]);
    const notice = inOwn(el, "till-refund-waiting")?.shadowRoot;
    expect(notice?.textContent ?? "").toContain("Count as not refunded");
    notice!.querySelector<HTMLElement>(".ask-actions wt-button:last-child")!.click();
    await flush(el);
    notice!.querySelector<HTMLElement>("wt-form-actions wt-button[variant=primary]")!.click();
    await flush(el, 8);
    expect(api.countBillRefund).not.toHaveBeenCalled();
    const pin = notice!.querySelector("till-supervisor-override-dialog")!;
    await chooseApprover(pin, "r1");
    await typeApproverPin(pin, "2468");
    pin.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
    await expect
      .poll(() => api.countBillRefund!.mock.calls)
      .toEqual([
        [ID, refund.id, { personId: "r1", pin: "2468" }, { signal: expect.any(AbortSignal) }],
      ]);
  });

  it.each(["09:50", "10:10"])(
    "waits for the box minute without a lookup on a till at %s",
    async (time) => {
      vi.setSystemTime(new Date("2026-10-17T" + time + ":00Z"));
      const { el } = await waiting(refund.sentAt, undefined, true, "2026-10-17T09:59:59Z");
      const button = () => inOwn(el, "till-refund-waiting")?.shadowRoot?.querySelector("wt-button");
      expect(button()).toBeFalsy();
      await expect.poll(button, { timeout: 2500 }).toBeTruthy();
    },
  );

  it("uses the last check on the box clock if the till is behind", async () => {
    vi.setSystemTime(new Date("2026-10-17T09:50:00Z"));
    const { el } = await waiting(refund.sentAt);
    expect(inOwn(el, "till-refund-waiting")?.shadowRoot?.textContent ?? "").toContain(
      "Check again",
    );
  });
  it("keeps the amount due beside a waiting refund", async () => {
    const { el } = await waiting(refund.sentAt);
    const screen = own(el)!;
    screen.bill = {
      ...screen.bill!,
      balance: { ...screen.bill!.balance, outstanding: "3.10", total: "63.10", overpaid: "0.00" },
    };
    await screen.updateComplete;
    expect(inOwn(el, "[data-bill-totals]")!.textContent).toContain("€3.10");
  });
  it("keeps the warning on a balanced bill until the money is kept as a tip", async () => {
    const { el } = await waiting(refund.sentAt);
    const screen = own(el)!;
    const balance = {
      ...screen.bill!.balance,
      total: "60.00",
      outstanding: "0.00",
      overpaid: "0.00",
      payments: [
        {
          ...card,
          method: "card" as const,
          entry: "reader" as const,
          refunds: [
            {
              ...refund,
              tipAmount: "0.00",
              state: "failed" as const,
              countedBy: "Ana",
              countedAt: refund.lastLookupAt,
            },
          ],
        },
      ],
    };
    screen.bill = { ...screen.bill!, balance };
    await screen.updateComplete;
    expect(inOwn(el, "[data-counted-refund]")?.textContent).toContain(
      "€8.00 counted as not refunded by Ana",
    );
    screen.bill = {
      ...screen.bill!,
      balance: {
        ...balance,
        total: "52.00",
        received: "52.00",
        tips: "8.00",
        payments: balance.payments.map((payment) => ({
          ...payment,
          applied: "52.00",
          tip: "8.00",
          keptTip: "8.00",
        })),
        keeps: [{ by: "Ana", at: "2026-10-17T10:01:00Z", amount: "8.00" }],
      },
    };
    await screen.updateComplete;
    expect(inOwn(el, "[data-counted-refund]")).toBeNull();
  });
  it.each([
    ["other guest", "62.00", "8.00"],
    ["partial", "58.00", "12.00"],
    ["tip still owed", "52.00", "18.00"],
  ] as const)(
    "keeps the warning after a later refund (%s)",
    async (kind, received, outstanding) => {
      const { el } = await waiting(refund.sentAt);
      const screen = own(el)!;
      const counted = {
        ...refund,
        state: "failed" as const,
        countedBy: "Ana",
        countedAt: refund.lastLookupAt,
      };
      const later = {
        ...refund,
        id: "later",
        state: "completed" as const,
        appliedAmount: kind === "partial" ? "2.00" : "8.00",
        tipAmount: kind === "other guest" ? "0.50" : "0.00",
        completedAt: "2026-10-17T10:01:00Z",
      };
      screen.bill = {
        ...screen.bill!,
        balance: {
          ...screen.bill!.balance,
          total: "70.00",
          overpaid: "0.00",
          received,
          outstanding,
          payments:
            kind !== "other guest"
              ? [{ ...card, tip: "0.50", refunds: [counted, later] }]
              : [
                  { ...card, tip: "0.50", refunds: [counted] },
                  {
                    ...card,
                    id: "other",
                    tip: "0.50",
                    applied: "10.00",
                    refunds: [{ ...later, paymentId: "other" }],
                  },
                ],
        },
      };
      await screen.updateComplete;
      expect(inOwn(el, "[data-counted-refund]")?.textContent).toContain(
        "The first refund may still go through.",
      );
    },
  );
  it("drops the counted warning after cash settles the excess", async () => {
    const { el } = await waiting(refund.sentAt);
    const screen = own(el)!;
    const old = screen.bill!.balance;
    screen.bill = {
      ...screen.bill!,
      balance: {
        ...old,
        outstanding: "0.00",
        overpaid: "0.00",
        received: "52.00",
        payments: [
          {
            ...card,
            refunds: [
              { ...refund, state: "failed", countedBy: "Ana", countedAt: refund.lastLookupAt },
              {
                ...refund,
                id: "cash",
                method: "cash",
                state: "completed",
                completedAt: "2026-10-17T10:01:00Z",
              },
            ],
          },
        ],
      },
    };
    await screen.updateComplete;
    expect(inOwn(el, "[data-counted-refund]")).toBeNull();
  });
});

it("uses the tip on a reopened bill and leaves closing to staff", async () => {
  box.balance = { received: "58.00", outstanding: "2.00", tips: "2.00", tipToUse: "2.00" };
  const useTip = vi.fn(async () => {
    box.balance = {};
    return boxApi().getBillBalance(ID);
  });
  const { el, api } = await openFromBills({ useTip });
  const offer = inOwn(el, "[data-use-tip]")!;
  const width = offer.getBoundingClientRect().width;
  press(el, "[data-use-tip]");
  await flush(el);
  const step = inOwn(el, "till-bill-use-tip-dialog")!;
  expect(step.closest(".bill-money-actions")).toBeNull();
  expect(offer.getBoundingClientRect().width).toBe(width);
  const dialog = step.shadowRoot!;
  dialog.querySelector<HTMLElement>("wt-button[variant=primary]")!.click();
  await expect.poll(() => inOwn(el, "[data-use-tip]")).toBeNull();
  expect(useTip).toHaveBeenCalledExactlyOnceWith(ID, {
    amount: "2.00",
    outstanding: "2.00",
    submissionId: expect.any(String),
  });
  await expect.poll(() => inOwn(el, '[data-foot="reopened-close"]')).not.toBeNull();
  expect(api.closeReopenedBill!).not.toHaveBeenCalled();
});
