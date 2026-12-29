import { page } from "vitest/browser";
import { beforeEach, describe, expect, it, onTestFinished, vi, type Mock } from "vitest";
import {
  banner,
  checkBill,
  emit,
  flush,
  mountApp,
  openPartyTable,
  seated,
  shell,
  tabBill,
  tabLine,
  table7,
  tableOrder,
  till,
  toFloor,
} from "../test/party-app-fixture.js";
import {
  billOptions,
  billOrderRows,
  billRow,
  openPage,
  settled,
  transactionRow,
} from "../test/find-bill-fixtures.js";
import { liveReadFixture } from "../test/live-connection.js";
import type { BillRow } from "./api/find-bill-types.js";
import type { NewestReceipt } from "./api/orders-api.js";
import type { PartyBill } from "./api/floor-api.js";
import type { BillBalance, BillPaymentView, ZeroCloseResult } from "./api/payments-api.js";
import { codeMessage } from "./i18n/codes.js";
import { t } from "./i18n/t.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { saleResult } from "../test/party-app-fixture.js";
import type { TillApp } from "./till-app.js";
import { expectNoA11yViolations } from "./widgets/test-helpers.js";
import {
  chooseApprover,
  shownRefusal,
  typeApproverPin,
} from "./widgets/approval-step.test-helpers.js";

const ID = "wo-check";
const PAID_AT = "2026-10-15T20:41:00.000Z";
const row: PartyBill = {
  ...checkBill,
  workingOrderId: ID,
  status: "open",
  revision: 6,
  total: "60.00",
  outstanding: "0.00",
  hasPayments: true,
  invoiceNumber: "S/1203",
  reopened: true,
};
const card = {
  id: "pay-1",
  tender: "card",
  state: "received",
  applied: "60.00",
  tip: "0.00",
  amount: "60.00",
  createdAt: PAID_AT,
  receivedAt: PAID_AT,
  refunds: [],
} as unknown as BillPaymentView;
const balance: BillBalance = {
  ...settled,
  workingOrderId: ID,
  status: "open",
  saleId: "sale-1203",
  total: "60.00",
  received: "60.00",
  payments: [card],
};
const wine = { ...tabLine, id: "wine", name: "Red wine", quantity: "1", unitPriceGross: "60.00" };
const reopenedRow = (patch: Partial<BillRow> = {}): BillRow =>
  billRow({
    workingOrderId: ID,
    partyId: "v1",
    label: null,
    openedAt: PAID_AT,
    tables: ["Table 12"],
    total: "60.00",
    paid: "60.00",
    stillOwed: "0.00",
    state: "paid-not-handed-over",
    reopenedAway: { paidAt: PAID_AT },
    ...patch,
  });

let box: {
  bill: Partial<PartyBill>;
  balance: Partial<BillBalance>;
  reopened: boolean;
  atTable: boolean;
  mayReopen: boolean;
  unchanged: boolean;
  listed: BillRow;
  receipt: NewestReceipt;
};
beforeEach(() => {
  history.replaceState(null, "", "/app/");
  box = {
    bill: {},
    balance: {},
    reopened: true,
    atTable: false,
    mayReopen: true,
    unchanged: true,
    listed: reopenedRow(),
    receipt: { saleId: "sale-1203", workingOrderId: ID },
  };
});

const boxApi = (over: Record<string, unknown> = {}): Record<string, Mock> => ({
  findBillOptions: vi.fn().mockResolvedValue({ ...billOptions, timeZone: "Europe/Madrid" }),
  listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
  listTransactions: vi.fn(async () => openPage([box.listed])),
  getFindBill: vi.fn(async () => ({ ...box.listed, edit: null, close: null })),
  getBillReopening: vi.fn(async () =>
    box.reopened
      ? {
          reopened: true,
          bill: { ...row, ...box.bill },
          place: ["Table 12"],
          paidAt: PAID_AT,
          atTable: box.atTable,
          receipt: box.receipt,
          dishes: billOrderRows(ID, [wine]),
          edit: {
            billId: ID,
            editorId: null,
            editorName: null,
            editorVersion: 2,
            draftId: null,
            draftRevision: null,
          },
          removable: [],
        }
      : { reopened: false, revision: 7, mayReopen: box.mayReopen, receipt: box.receipt },
  ),
  getTabLines: vi.fn(async () => ({
    lines: [wine],
    revision: 6,
    receiptTradingName: null,
  })),
  getBillBalance: vi.fn(async () => ({ ...balance, ...box.balance })),
  getInvoiceDeliveryOptions: vi.fn(async () => ({
    emailAvailable: true,
    printers: [],
    ...(box.unchanged ? { nothingToCorrect: true } : { correctionDue: { fullInvoice: false } }),
  })),
  closeZeroBill: vi.fn(async (): Promise<ZeroCloseResult> => {
    box.reopened = false;
    box.balance = { status: "settled" };
    return box.unchanged
      ? saleResult
      : ({
          ...saleResult,
          correction: { saleId: "sale-r", way: "printed", fullInvoice: false },
        } as unknown as ZeroCloseResult);
  }),
  closeReopenedUnchanged: vi.fn(async () => {
    box.reopened = false;
    box.balance = { status: "settled" };
    return { ...row, status: "settled", reopened: false };
  }),
  getTransactionReceipt: vi.fn().mockResolvedValue(saleResult),
  getRefundableTenders: vi.fn().mockResolvedValue([]),
  ...(over as Record<string, Mock>),
});

const own = (el: TillApp) => el.shadowRoot!.querySelector("till-reopened-bill-screen");
const inOwn = (el: TillApp, selector: string) =>
  own(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
const bills = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-screen");
const billsShown = (el: TillApp) => bills(el) !== null && !bills(el)!.hidden;
const receipt = (el: TillApp) => el.shadowRoot!.querySelector("till-ticket-view");
const foot = (el: TillApp) =>
  [...own(el)!.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("[data-foot]")].map(
    (button) => [button.textContent.trim(), button.variant],
  );
const press = (el: TillApp, selector: string) => inOwn(el, selector)!.click();
const back = (el: TillApp) =>
  inOwn(el, "wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back", { bubbles: true }));

async function openBills(el: TillApp) {
  await toFloor(el);
  emit(shell(el), "find-bill");
  await expect.poll(() => billRowOf(el)).not.toBeNull();
}
const billRowOf = (el: TillApp) =>
  bills(el)?.shadowRoot!.querySelector<HTMLElement>(`[data-bill="${ID}"]`) ?? null;

/** The bill on its own screen, opened from its row in Bills. */
async function openFromBills(over: Record<string, unknown> = {}) {
  const api = boxApi(over);
  const { el } = await mountApp(api);
  await openBills(el);
  billRowOf(el)!.click();
  await expect.poll(() => own(el) && inOwn(el, "[data-title-reopened]")).toBeTruthy();
  await flush(el);
  return { el, api };
}

/** The bill reopened from its table's menu, which another till finished meanwhile. */
async function reopenAfterFinish(over: Record<string, unknown> = {}) {
  let answered = false;
  const paid = {
    ...row,
    status: "settled" as const,
    revision: 5,
    receiptAvailable: true,
    reopened: false,
  };
  const api = boxApi({
    finishTable: vi.fn(),
    getPartyBills: vi.fn(async () => [tabBill, paid]),
    getTablesState: vi.fn(async () => (answered ? [table7] : [seated(), table7])),
    reopenBill: vi.fn(async () => {
      answered = true;
      return { ...row, atTable: false };
    }),
    ...over,
  });
  const { el } = await mountApp(api);
  await openPartyTable(el);
  await switchToBill(tableOrder(el)!, ID);
  await flush(el);
  api.getTablesState!.mockClear();
  tableOrder(el)!
    .shadowRoot!.querySelector<HTMLElement>("[data-table-menu] [data-split-after-print]")!
    .click();
  await expect.poll(() => own(el) && inOwn(el, "[data-foot]")).toBeTruthy();
  await flush(el);
  return { el, api };
}

it.each<[string, Partial<BillRow>, string]>([
  ["overpaid", { total: "40.00" }, "€20.00 overpaid"],
  ["still owing", { paid: "51.00", stillOwed: "9.00", state: "part-paid" }, "€9.00 to pay"],
  [
    "changed and exactly paid",
    { reopenedAway: { paidAt: PAID_AT, correctionDue: true } },
    "Corrected receipt to print",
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
  ["as it was last closed", () => {}, [["Close, no changes", "secondary"]]],
  [
    "as it was last closed, and owing then too",
    () => {
      box.bill = { outstanding: "10.00" };
      box.balance = { received: "50.00", outstanding: "10.00" };
    },
    [["Close, no changes", "secondary"]],
  ],
  [
    "changed and exactly paid",
    () => (box.unchanged = false),
    [
      ["Print corrected receipt", "primary"],
      ["Email corrected receipt", "secondary"],
    ],
  ],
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
        payments: [{ ...card, refunds: [{ id: "r", state: "pending" }] as never }],
      }),
    [],
  ],
])("the foot of a bill %s", async (_, arrange, expected) => {
  arrange();
  const { el } = await openFromBills();
  await expect.poll(() => foot(el)).toEqual(expected);
});

it("Close, no changes closes the bill and shows its receipt, with Bills behind it", async () => {
  const { el, api } = await openFromBills();
  press(el, '[data-foot="close-close"]');

  await expect.poll(() => receipt(el)).not.toBeNull();
  expect(api.closeReopenedUnchanged!).toHaveBeenCalledExactlyOnceWith(ID, 6, expect.anything());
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
  // The box takes no ordinary close of a bill that owes.
  const refused = () =>
    vi.fn().mockRejectedValue({
      code: "management.request_invalid",
      field: "amount",
      status: 400,
    });

  it("is closed by Close, no changes", async () => {
    owes();
    const { el, api } = await openFromBills({ closeZeroBill: refused() });
    press(el, '[data-foot="close-close"]');

    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(api.closeReopenedUnchanged!).toHaveBeenCalledExactlyOnceWith(ID, 6, expect.anything());
    expect(banner(el)).toBeNull();
  });

  it("is closed by Back where this till reopened it", async () => {
    owes();
    const { el, api } = await reopenAfterFinish({ closeZeroBill: refused() });
    back(el);

    await expect.poll(() => box.reopened).toBe(false);
    expect(api.closeReopenedUnchanged!).toHaveBeenCalledExactlyOnceWith(ID, 6);
    expect(billsShown(el)).toBe(true);
  });
});

it("a close whose answer was lost shows the receipt, and says nothing", async () => {
  const { el, api } = await openFromBills({
    closeReopenedUnchanged: vi.fn(async () => {
      box.reopened = false;
      throw new TypeError("Failed to fetch");
    }),
  });
  press(el, '[data-foot="close-close"]');

  await expect.poll(() => receipt(el)).not.toBeNull();
  await flush(el);
  expect(api.closeReopenedUnchanged!).toHaveBeenCalledOnce();
  expect(banner(el)).toBeNull();
});

it.each(["here", "elsewhere"])(
  "shows the correction a bill already had once it is closed unchanged %s",
  async (where) => {
    box.receipt = { saleId: "sale-earlier-correction", workingOrderId: null };
    const stream = liveReadFixture();
    const { el, api } = await openFromBills({ readLiveEvents: stream.read });
    if (where === "here") press(el, '[data-foot="close-close"]');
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
  await expect.poll(() => foot(el)).toHaveLength(2);
  press(el, '[data-foot="close-print"]');
  await expect
    .poll(() => api.closeZeroBill!.mock.calls[0]?.[1])
    .toMatchObject({
      method: "card",
      entry: "reader",
      revision: 6,
      expectedEdit: { billId: ID, editorVersion: 2, draftId: null, draftRevision: null },
      shownInvoice: { taxId: "B12345674" },
    });
});

it("Print corrected receipt shows the correction the close filed", async () => {
  box.unchanged = false;
  const { el, api } = await openFromBills();
  await expect.poll(() => foot(el)).toHaveLength(2);
  press(el, '[data-foot="close-print"]');

  await expect.poll(() => receipt(el)).not.toBeNull();
  expect(vi.mocked(api.closeZeroBill!)).toHaveBeenCalledExactlyOnceWith(
    ID,
    expect.objectContaining({ receipt: { medium: "print" } }),
  );
  expect(api.getTransactionReceipt!).toHaveBeenCalledExactlyOnceWith("sale-r", expect.anything());
});

it("a correction the box could not print is offered again on its own window, over Bills", async () => {
  box.unchanged = false;
  const { el } = await openFromBills({
    closeZeroBill: vi.fn(async () => ({
      ...saleResult,
      correction: { saleId: "sale-r", way: "listed", fullInvoice: false },
    })),
  });
  await expect.poll(() => foot(el)).toHaveLength(2);
  press(el, '[data-foot="close-print"]');

  await expect.poll(() => own(el)).toBeNull();
  await flush(el);
  expect(billsShown(el)).toBe(true);
  const shown = el.shadowRoot!.querySelector("till-settlement-document-dialog")!.shadowRoot!;
  expect(shown.querySelector("[data-undelivered]")!.textContent).toBe(t("paid.receipt_not_sent"));
});

it("Email corrected receipt asks for the address and closes with it", async () => {
  box.unchanged = false;
  const { el, api } = await openFromBills();
  await expect.poll(() => foot(el)).toHaveLength(2);
  press(el, '[data-foot="close-email"]');
  await flush(el);
  void el.shadowRoot!.querySelector("wt-invoice-email-dialog")!.send!("acme@example.com");

  await expect
    .poll(() => api.closeZeroBill!)
    .toHaveBeenCalledExactlyOnceWith(
      ID,
      expect.objectContaining({ receipt: { medium: "email", recipient: "acme@example.com" } }),
    );
});

it("says why the box refused to close, and reads the bill again", async () => {
  const { el, api } = await openFromBills({
    closeReopenedUnchanged: vi
      .fn()
      .mockRejectedValue({ code: "working_order.out_of_date", status: 409 }),
  });
  const reads = api.getBillReopening!.mock.calls.length;
  press(el, '[data-foot="close-close"]');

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
  await expect.poll(() => api.closeReopenedUnchanged!).toHaveBeenCalledOnce();
  await flush(el);
  expect(billsShown(el)).toBe(true);
  expect(receipt(el)).toBeNull();
  expect(banner(el)).toBeNull();
});

it("the browser's Back finds Bills behind a bill reopened at its table, and closes it too", async () => {
  const { el, api } = await reopenAfterFinish();
  history.back();
  await expect.poll(() => billsShown(el)).toBe(true);
  await expect.poll(() => api.closeReopenedUnchanged!).toHaveBeenCalledOnce();
});

it("Back leaves a bill opened from Bills as it was", async () => {
  const { el, api } = await openFromBills();
  back(el);
  await expect.poll(() => billsShown(el)).toBe(true);
  expect(api.closeReopenedUnchanged!).not.toHaveBeenCalled();
  expect(location.pathname).not.toContain(ID);
});

it("Back says nothing when that close fails", async () => {
  const { el, api } = await reopenAfterFinish({
    closeReopenedUnchanged: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  back(el);
  await expect.poll(() => api.closeReopenedUnchanged!).toHaveBeenCalledOnce();
  await flush(el);
  expect(billsShown(el)).toBe(true);
  expect(banner(el)).toBeNull();
});

it.each<[string, () => void]>([
  [
    "it was changed",
    () => {
      box.unchanged = false;
      box.bill = { outstanding: "-20.00", overpaid: "20.00", total: "40.00" };
      box.balance = { total: "40.00", outstanding: "-20.00", overpaid: "20.00" };
    },
  ],
  [
    "a payment has no answer yet",
    () => (box.balance = { reserved: "60.00", payments: [{ ...card, state: "pending" }] }),
  ],
])("Back leaves the bill open when %s", async (_, change) => {
  const stream = liveReadFixture();
  const { el, api } = await reopenAfterFinish({ readLiveEvents: stream.read });
  change();
  stream.event("ready");
  stream.event("change", '[{"type":"working_orders"}]');
  await expect.poll(() => foot(el)).toEqual([]);
  back(el);
  await expect.poll(() => billsShown(el)).toBe(true);
  await flush(el);
  expect(api.closeReopenedUnchanged!).not.toHaveBeenCalled();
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
  expect(api.closeReopenedUnchanged!).not.toHaveBeenCalled();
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
  await expect.poll(() => foot(el)).toHaveLength(2);
  const ground = () => getComputedStyle(own(el)!).backgroundColor;
  const light = ground();
  el.parentElement!.dataset.theme = theme;
  expect(ground() === light).toBe(theme === "light");
  expect(own(el)!.scrollWidth).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(el);
});

const line = (el: TillApp) => receipt(el)?.shadowRoot!.querySelector("[data-full-invoice-line]");
const said = (el: TillApp) => line(el)?.textContent.trim();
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
  it("is the first action, above Refund, and opens the bill on its own screen", async () => {
    const { el, api } = await openReceipt({
      getRefundableTenders: vi.fn().mockResolvedValue([cashPaid]),
    });
    const rows = [...reopenRow(el)!.parentElement!.querySelectorAll("wt-choice-tile, wt-button")];
    expect(rows[0]).toBe(reopenRow(el));
    expect(rows.at(-1)!.matches("[data-give-back]")).toBe(true);
    expect(reopenRow(el)!.label).toBe("Reopen bill");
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
    await expect.poll(() => api.closeReopenedUnchanged!).toHaveBeenCalledOnce();
    expect(receipt(el)).toBeNull();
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
    expect(api.closeReopenedUnchanged!).not.toHaveBeenCalled();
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
      stream.event("ready");
      stream.event("change", '[{"type":"working_orders"}]');
      await new Promise((done) => setTimeout(done, 50));
    };
    const { el } = await openFromBills({
      readLiveEvents: stream.read,
      closeReopenedUnchanged: vi.fn(news),
      closeZeroBill: vi.fn(async () => {
        await news();
        return { ...saleResult, correction: { ...correction, ...went } };
      }),
    });
    await expect.poll(() => foot(el).length).toBeGreaterThan(0);
    press(el, went ? `[data-foot="close-${went.recipient ? "email" : "print"}"]` : "[data-foot]");
    if (went?.recipient) {
      await flush(el);
      void el.shadowRoot!.querySelector("wt-invoice-email-dialog")!.send!(went.recipient);
    }

    await expect.poll(() => said(el)).toBe(words);
    await expect.poll(() => receipt(el)!.shadowRoot!.activeElement).toBe(line(el));
    expect(line(el)!.getAttribute("role")).toBe("status");
  });

  it("is not there when the bill was closed elsewhere", async () => {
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
