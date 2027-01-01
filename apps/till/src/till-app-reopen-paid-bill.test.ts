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
const printed: PartyBill = { ...paid, status: "placed", outstanding: "30.00", hasPayments: false };
const rosa = { personId: "r1", displayName: "Rosa" };
const earlierDay = { code: "authorization.not_permitted", permission: "sale.rectify", status: 403 };

const pinWindow = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>("[data-reopen-approval]");
const reopenRow = (el: TillApp) =>
  tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>(
    "[data-table-menu] [data-split-after-print]",
  );
const errorWords = (el: TillApp) => banner(el)?.textContent ?? "";

const openPaid = (...answers: unknown[]) => openBill(paid, ...answers);

/** The bills at table 4: `reopenBill` answers each of `answers` in turn, and reopens `bill`
 * where the answer is not a refusal. */
async function openBill(bill: PartyBill, ...answers: unknown[]) {
  let bills = [tabBill, bill];
  const land = () => (bills = [tabBill, reopened]);
  const api = {
    getPartyBills: vi.fn(async () => bills),
    getTablesState: vi.fn(async () => [
      seated({}, { revision: bills[1] === bill ? 3 : 4 }),
      table7,
    ]),
    reopenBill: vi.fn(async () => {
      const refusal = answers.shift();
      if (refusal !== undefined) throw refusal;
      land();
      return reopened;
    }),
    splitAfterPrint: vi.fn(),
    finishTable: vi.fn().mockResolvedValue({ state: "closed" }),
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
  expect(order.busy).toBe(false);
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
});

it("reopens a paid bill that owes again from the order's foot, at one press", async () => {
  const { el, api } = await openBill({ ...paid, outstanding: "10.00" });
  pastEarlyPress();

  tableOrder(el)!
    .shadowRoot!.querySelector<HTMLElement>('[data-order-foot-bar] [data-foot="reopen"]')!
    .click();
  await flush(el, 8);

  expect(api.reopenBill.mock.calls).toEqual([
    ["wo-check", { expectedRevision: 5 }, { signal: expect.any(AbortSignal) }],
  ]);
  expectReopenedHere(el);
});

it("reopens a printed, unpaid bill at one press, asking nothing and cancelling no receipt", async () => {
  const { el, api } = await openBill(printed);
  expect(reopenRow(el)!.querySelector("wt-menu-row")!.hasAttribute("chevron")).toBe(false);

  await pressReopen(el);

  expect(api.reopenBill.mock.calls).toEqual([
    ["wo-check", { expectedRevision: 5 }, { signal: expect.any(AbortSignal) }],
  ]);
  expect(el.shadowRoot!.querySelector("till-cancel-credit-dialog")).toBeNull();
  expect(api.splitAfterPrint).not.toHaveBeenCalled();
  expect(api.listApprovers).not.toHaveBeenCalled();
  expect(tableOrder(el)!.orderId).toBe("wo-check");
  expect(tableOrder(el)!.bills).toEqual([tabBill, reopened]);
  expect(errorWords(el)).toBe("");
});

it("asks for a PIN when the printed bill is from an earlier business day", async () => {
  const { el, api } = await openBill(printed, earlierDay);

  await pressReopen(el);

  expect(pinWindow(el)).not.toBeNull();
  await chooseApprover(pinWindow(el)!, "r1");
  await authorise(el, "2468");

  expect(api.reopenBill.mock.calls.map((call: unknown[]) => call[1])).toEqual([
    { expectedRevision: 5 },
    { expectedRevision: 5, approver: { personId: "r1", pin: "2468" } },
  ]);
  expect(pinWindow(el)).toBeNull();
  expect(tableOrder(el)!.bills).toEqual([tabBill, reopened]);
});

it("closes the PIN window and asks whether the table paid when the box refuses a copied bill after the PIN", async () => {
  const cause = { code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-check" };
  const { el, api } = await openBill({ ...printed, fromCopy: true }, earlierDay, cause);
  await pressReopen(el);
  await chooseApprover(pinWindow(el)!, "r1");

  await authorise(el, "2468");

  expect(api.reopenBill).toHaveBeenCalledTimes(2);
  await expect.poll(() => el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull();
  expect(pinWindow(el)).toBeNull();
  expect(errorWords(el)).toBe("");
});

it("a bill recorded as left unpaid still opens the old window", async () => {
  const { el, api } = await openBill({ ...printed, leftUnpaid: true });
  expect(reopenRow(el)!.querySelector("wt-menu-row")!.hasAttribute("chevron")).toBe(true);

  await pressReopen(el);

  expect(el.shadowRoot!.querySelector("till-cancel-credit-dialog")).not.toBeNull();
  expect(api.reopenBill).not.toHaveBeenCalled();
});

it("reopens an earlier day's bill once someone with the right gives their PIN", async () => {
  const { el, api } = await openPaid(earlierDay, { code: "pin.invalid", status: 403 });

  await pressReopen(el);

  expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("sale.rectify", {
    signal: expect.any(AbortSignal),
  });
  expect(errorWords(el)).toBe("");
  expect(
    pinWindow(el)!.shadowRoot!.querySelector("[data-override-reason]")?.textContent?.trim(),
  ).toBe(t("split.action"));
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

it.each(["working_order.out_of_date", "bill.left_unpaid"])(
  "says why the box refused, in the words of %s, and reads the bills again",
  async (code) => {
    const { el, api } = await openPaid({ code, status: 409 });
    const reads = api.getPartyBills.mock.calls.length;

    await pressReopen(el);

    expect(codeMessage(code)).not.toBe(codeMessage("server.internal"));
    expect(errorWords(el)).toContain(codeMessage(code));
    expect(api.getPartyBills.mock.calls.length).toBeGreaterThan(reads);
    expect(tableOrder(el)!.busy).toBe(false);
    expect(pinWindow(el)).toBeNull();
  },
);

it("a failed answer says the request failed only while the bill is still paid", async () => {
  const { el, api, land } = await openPaid(new TypeError("Failed to fetch"));
  await pressReopen(el);
  expect(errorWords(el)).toContain(codeMessage("server.internal"));
  expect(tableOrder(el)!.busy).toBe(false);

  api.reopenBill.mockImplementationOnce(async () => {
    land();
    throw { code: "server.internal", status: 503 };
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

it("the order's buttons wait, and a second press sends nothing, until the bills are read again", async () => {
  const { el, api } = await openPaid();
  const { call, answer } = held();
  api.getPartyBills.mockImplementationOnce(call as never);
  expect(tableOrder(el)!.busy).toBe(false);
  await pressReopen(el);
  expect(call).toHaveBeenCalledOnce();
  expect(tableOrder(el)!.busy).toBe(true);
  expect(reopenRow(el)).toHaveProperty("disabled", true);

  emit(tableOrder(el)!, "split-after-print-bill", { workingOrderId: "wo-check" });
  emit(tableOrder(el)!, "finish-table");
  await flush(el, 8);
  expect(api.reopenBill).toHaveBeenCalledOnce();
  expect(api.finishTable).not.toHaveBeenCalled();
  answer.settle([tabBill, reopened]);
  await flush(el, 8);

  expectReopenedHere(el);
  emit(tableOrder(el)!, "finish-table");
  await flush(el, 8);
  expect(api.finishTable).toHaveBeenCalledOnce();
});

it("lets another table be finished meanwhile, and asks for no PIN there", async () => {
  const { el, api } = await openPaid(earlierDay);
  const { call, answer } = held();
  api.listApprovers.mockImplementationOnce(call);
  await pressReopen(el);
  expect(tableOrder(el)!.busy).toBe(true);
  expect(call).toHaveBeenCalledOnce();
  api.getPartyBills.mockResolvedValue([{ ...tabBill, partyId: "v7", workingOrderId: "wo-7" }]);
  emit(tableOrder(el)!, "back");
  await flush(el, 6);
  emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
  await flush(el, 6);
  expect(tableOrder(el)!.party?.id).toBe(table7.party!.id);
  expect(tableOrder(el)!.busy).toBe(false);
  api.finishTable.mockImplementationOnce(held().call as never);
  emit(tableOrder(el)!, "finish-table");
  await flush(el);
  expect(api.finishTable).toHaveBeenCalledOnce();

  answer.settle([rosa]);
  await flush(el, 6);

  expect(pinWindow(el)).toBeNull();
});

it.each([
  ["another bill is shown", { activeTabId: "wo-4" }],
  ["another party is shown", { orderParty: table7.party }],
])("asks for no PIN once %s", async (_, change) => {
  const { el, api } = await openPaid(earlierDay);
  const { call, answer } = held();
  api.listApprovers.mockImplementationOnce(call);
  await pressReopen(el);
  Object.assign(el, change);
  answer.settle([rosa]);
  await flush(el, 6);

  expect(pinWindow(el)).toBeNull();
});

it.each([
  ["before a refusal", "pin.invalid"],
  ["while the bills are read again after one", "bill.left_unpaid"],
])("Cancel on the PIN %s leaves nothing said", async (_, code) => {
  const { el, api } = await openPaid(earlierDay);
  await pressReopen(el);
  const { call, answer } = held();
  api.reopenBill.mockImplementationOnce(call as never);
  await chooseApprover(pinWindow(el)!, "r1");
  await authorise(el, "1111");
  const reread = held();
  api.getPartyBills.mockImplementationOnce(reread.call as never);
  if (code === "pin.invalid") emit(pinWindow(el)!, "override-cancel");
  answer.refuse({ code, status: 409 });
  await flush(el, 8);
  expect(reread.call).toHaveBeenCalledOnce();
  if (code !== "pin.invalid") emit(pinWindow(el)!, "override-cancel");
  await flush(el);
  expect(tableOrder(el)!.busy).toBe(false);
  reread.answer.settle([tabBill, paid]);
  await flush(el, 8);

  expect(pinWindow(el)).toBeNull();
  expect(errorWords(el)).toBe("");
});

it.each([
  ["the bill has left the table", { partyBills: [tabBill] }],
  ["another party is shown", { orderParty: table7.party }],
  ["another bill is shown", { activeTabId: "wo-4" }],
])("a PIN given once %s sends nothing and closes its window", async (_, change) => {
  const { el, api } = await openPaid(earlierDay);
  await pressReopen(el);
  Object.assign(el, change);
  emit(pinWindow(el)!, "override-confirm", { personId: "r1", pin: "2468" });
  await flush(el);

  expect(api.reopenBill).toHaveBeenCalledOnce();
  expect(pinWindow(el)).toBeNull();
});
