import { expect, it, vi } from "vitest";
import {
  banner,
  checkBill,
  emit,
  floor,
  flush,
  held,
  lock,
  mountApp,
  openPartyTable,
  seated,
  tabBill,
  table7,
  tableOrder,
} from "../test/party-app-fixture.js";
import type { PartyBill } from "./api/floor-api.js";
import { codeMessage } from "./i18n/codes.js";
import { t } from "./i18n/t.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import type { TillApp } from "./till-app.js";
import {
  chooseApprover,
  shownRefusal,
  typeApproverPin,
} from "./widgets/approval-step.test-helpers.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";

usePressClock();

const paid: PartyBill = {
  ...checkBill,
  revision: 5,
  status: "settled",
  outstanding: "0.00",
  hasPayments: true,
  receiptAvailable: true,
  invoiceNumber: "A/12",
  reopened: false,
};
const reopened: PartyBill = { ...paid, status: "open", revision: 6, reopened: true };
const rosa = { personId: "r1", displayName: "Rosa" };
const earlierDay = { code: "authorization.not_permitted", permission: "sale.rectify", status: 403 };

const pinWindow = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>("[data-reopen-approval]");
const reopenRow = (el: TillApp) =>
  tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>(
    "[data-table-menu] [data-split-after-print]",
  );
const errorWords = (el: TillApp) => banner(el)?.textContent ?? "";

/** The bills at table 4: `reopenBill` answers each of `answers` in turn, and reopens the paid one
 * where the answer is not a refusal. */
async function openPaid(...answers: unknown[]) {
  let bills = [tabBill, paid];
  const land = () => {
    bills = [tabBill, reopened];
  };
  const api = {
    getPartyBills: vi.fn(async () => bills),
    getTablesState: vi.fn(async () => [
      seated({}, { revision: bills[1] === paid ? 3 : 4 }),
      table7,
    ]),
    reopenBill: vi.fn(async () => {
      const refusal = answers.shift();
      if (refusal !== undefined) throw refusal;
      land();
      return reopened;
    }),
    splitAfterPrint: vi.fn(),
    getInvoiceDeliveryOptions: vi
      .fn()
      .mockResolvedValue({ emailAvailable: true, printers: [], nothingToCorrect: true }),
    closeZeroBill: vi.fn().mockResolvedValue({}),
    listApprovers: vi.fn().mockResolvedValue([rosa]),
  };
  const { el } = await mountApp(api);
  await openPartyTable(el);
  await switchToBill(tableOrder(el)!, "wo-check");
  await flush(el);
  return { el, api, land };
}

async function pressReopen(el: TillApp) {
  reopenRow(el)!.click();
  await flush(el, 8);
}

async function authorise(el: TillApp, pin: string) {
  await typeApproverPin(pinWindow(el)!, pin);
  pinWindow(el)!.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
  await flush(el, 8);
}

function expectReopenedHere(el: TillApp) {
  const order = tableOrder(el)!;
  expect(order.orderId).toBe("wo-check");
  expect(order.party!.revision).toBe(4);
  expect(
    order.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      '[data-switch-bill="wo-check"] wt-menu-row',
    )!.value,
  ).toBe(t("table.bill_reopened"));
  expect(errorWords(el)).toBe("");
}

it("reopens a paid bill at its table at one press, asking nothing and cancelling no receipt", async () => {
  const { el, api } = await openPaid();

  await pressReopen(el);

  expect(api.reopenBill.mock.calls).toEqual([
    ["wo-check", { expectedRevision: 5 }, { signal: expect.any(AbortSignal) }],
  ]);
  expect(el.shadowRoot!.querySelector("till-cancel-credit-dialog")).toBeNull();
  expect(api.splitAfterPrint).not.toHaveBeenCalled();
  expect(api.listApprovers).not.toHaveBeenCalled();
  expectReopenedHere(el);

  const foot = tableOrder(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-foot]");
  expect([...foot].map((button) => button.textContent!.trim())).toEqual(["Close, no changes"]);
  pastEarlyPress();
  foot[0]!.click();
  await flush(el, 8);
  expect(api.closeZeroBill.mock.calls).toEqual([
    ["wo-check", expect.objectContaining({ revision: 6 })],
  ]);
});

it("reopens an earlier day's bill once someone with the right gives their PIN", async () => {
  const { el, api } = await openPaid(earlierDay, { code: "pin.invalid", status: 403 });

  await pressReopen(el);

  expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.rectify", {
    signal: expect.any(AbortSignal),
  });
  expect(errorWords(el)).toBe("");
  await chooseApprover(pinWindow(el)!, "r1");
  await authorise(el, "1111");
  expect(shownRefusal(pinWindow(el)!)).toBe(t("override.pin_invalid"));

  await authorise(el, "2468");

  expect(api.reopenBill.mock.calls.slice(1).map((call: unknown[]) => call[1])).toEqual([
    { expectedRevision: 5, approver: { personId: "r1", pin: "1111" } },
    { expectedRevision: 5, approver: { personId: "r1", pin: "2468" } },
  ]);
  expect(pinWindow(el)).toBeNull();
  expectReopenedHere(el);
});

it("Cancel on the PIN leaves the bill paid, and the next press asks again", async () => {
  const { el, api } = await openPaid(earlierDay, earlierDay);
  await pressReopen(el);

  emit(pinWindow(el)!, "override-cancel");
  await flush(el);

  expect(pinWindow(el)).toBeNull();
  expect(api.reopenBill).toHaveBeenCalledOnce();
  await pressReopen(el);
  expect(pinWindow(el)).not.toBeNull();
});

it("says the request failed when who may approve cannot be read", async () => {
  const { el, api } = await openPaid(earlierDay);
  api.listApprovers.mockRejectedValue(new TypeError("Failed to fetch"));

  await pressReopen(el);

  expect(pinWindow(el)).toBeNull();
  expect(errorWords(el)).toContain(codeMessage("server.internal"));
});

it.each([
  "working_order.out_of_date",
  "bill.closed_at_zero",
  "bill.reopened",
  "bill.not_closed",
  "bill.left_unpaid",
  "bill.collection_cancelled",
  "bill.refund_in_progress",
  "order.payment_in_flight",
  "invoice_correction.already_open",
  "clock.unconfirmed",
  "device.forbidden_action",
  "service_zone.not_allowed",
])("says why the box refused, in the words of %s, and reads the bills again", async (code) => {
  const { el, api } = await openPaid({ code, status: 409 });
  const reads = api.getPartyBills.mock.calls.length;

  await pressReopen(el);

  expect(codeMessage(code)).not.toBe(codeMessage("server.internal"));
  expect(errorWords(el)).toContain(codeMessage(code));
  expect(api.getPartyBills.mock.calls.length).toBeGreaterThan(reads);
  expect(pinWindow(el)).toBeNull();
});

it("a lost answer says the request failed only while the bill is still paid", async () => {
  const lost = new TypeError("Failed to fetch");
  const { el, api, land } = await openPaid(lost);
  await pressReopen(el);
  expect(errorWords(el)).toContain(codeMessage("server.internal"));

  api.reopenBill.mockImplementationOnce(async () => {
    land();
    throw lost;
  });
  await pressReopen(el);

  expectReopenedHere(el);
});

it("says the table could not be read again when the bill reopened but the read failed", async () => {
  const { el, api } = await openPaid();
  api.getPartyBills.mockRejectedValue(new TypeError("Failed to fetch"));

  await pressReopen(el);

  expect(errorWords(el)).toContain(t("table.reread_failed"));
});

it.each(["success", "refusal"] as const)(
  "a %s arriving after sign-out says nothing and reads no bills",
  async (outcome) => {
    const { el, api } = await openPaid();
    const { call, answer } = held();
    api.reopenBill.mockImplementationOnce(call as never);
    await pressReopen(el);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    expect(lock(el)).not.toBeNull();
    const reads = api.getPartyBills.mock.calls.length;

    if (outcome === "success") answer.settle(reopened);
    else answer.refuse({ code: "bill.reopened", status: 409 });
    await flush(el, 6);

    expect(api.getPartyBills).toHaveBeenCalledTimes(reads);
    expect(errorWords(el)).toBe("");
  },
);

it("a second press while the bills are read again sends nothing", async () => {
  const { el, api } = await openPaid();
  const { call, answer } = held();
  api.getPartyBills.mockImplementationOnce(call as never);
  await pressReopen(el);
  expect(call).toHaveBeenCalledOnce();

  await pressReopen(el);
  expect(api.reopenBill).toHaveBeenCalledOnce();
  answer.settle([tabBill, reopened]);
  await flush(el, 8);

  expectReopenedHere(el);
});

it("asks for no PIN once another table is open", async () => {
  const { el, api } = await openPaid(earlierDay);
  const { call, answer } = held();
  api.listApprovers.mockImplementationOnce(call);
  await pressReopen(el);
  expect(call).toHaveBeenCalledOnce();
  emit(tableOrder(el)!, "back");
  await flush(el, 6);
  emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
  await flush(el, 6);
  expect(tableOrder(el)!.party?.id).toBe(table7.party!.id);

  answer.settle([rosa]);
  await flush(el, 6);

  expect(pinWindow(el)).toBeNull();
});

it("a PIN refused after Cancel says nothing", async () => {
  const { el, api } = await openPaid(earlierDay);
  await pressReopen(el);
  const { call, answer } = held();
  api.reopenBill.mockImplementationOnce(call as never);
  await chooseApprover(pinWindow(el)!, "r1");
  await authorise(el, "1111");
  emit(pinWindow(el)!, "override-cancel");
  await flush(el);

  answer.refuse({ code: "pin.invalid", status: 403 });
  await flush(el, 8);

  expect(pinWindow(el)).toBeNull();
  expect(errorWords(el)).toBe("");
});
