import { deferred } from "../test/clock-app.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import { TillApp } from "./till-app.js";
import {
  cancelReason,
  cleanupWidgets,
  mountWidget,
  segmentedButton,
  segmentedButtons,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { appRefusals, appText } from "../test/order-refusal.js";
import type { CloseWithoutPayingView, TillApi } from "./api/client.js";
import type { TillCloseWithoutPaying } from "./widgets/close-without-paying-screen.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import type {
  BillBalance,
  BillPaymentResult,
  BillPaymentView,
  BillRefundResult,
} from "./api/payments-api.js";
import type { BillRefunding } from "./state/till-app-types.js";
import type { TillBillRefundDialog } from "./widgets/bill-refund-dialog.js";
import {
  BAR_PRINTER,
  balanceOf,
  billOf,
  closeBillPay,
  dialog,
  drafts,
  emit,
  floor,
  flush,
  heldTable,
  inDialog,
  money,
  openDialog,
  openTable,
  paymentOf,
  resetBillPayDrafts,
  roleOf,
  skipGuestBill,
  stubApi,
  tableOrder,
  text,
  till,
  type,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import { pendingTransfer } from "../test/department-transfer.js";
import { heldMenu, menuGone, refused, sentences } from "./till-app-discounts.test-helpers.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const group = { total: "0.00", dishes: [] };
const unpaidView: CloseWithoutPayingView = {
  ending: "unpaid",
  receipt: null,
  served: {
    total: "24.50",
    dishes: [{ lineId: "l1", name: "Paella", quantity: "1", amount: "24.50", chargeKept: false }],
  },
  sent: { ...group, cancelSlip: false },
  held: { ...group, cancelSlip: false },
  payments: [],
  paid: "0.00",
  tips: "0.00",
  unpaid: "24.50",
  correctedReceiptPrints: false,
  needs: [],
  refusal: null,
  shown: "shown-1",
};
const cancelView: CloseWithoutPayingView = {
  ...unpaidView,
  ending: "cancel",
  served: group,
  sent: {
    total: "24.50",
    dishes: [{ lineId: "l1", name: "Paella", quantity: "1", amount: "24.50", chargeKept: false }],
    cancelSlip: true,
  },
  unpaid: "0.00",
  shown: "shown-cancel",
};
const edits = [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }];
const approvers = [{ personId: "sup-1", displayName: "Luis" }];

function closeApi(overrides: Record<string, unknown> = {}) {
  return stubApi({
    readCloseWithoutPaying: vi.fn().mockResolvedValue(unpaidView),
    closeWithoutPaying: vi.fn().mockResolvedValue({ state: "open", departures: [] }),
    listApprovers: vi.fn().mockResolvedValue(approvers),
    ...overrides,
  });
}

const screen = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCloseWithoutPaying>("till-close-without-paying");
const approval = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
    "till-supervisor-override-dialog[data-close-approval]",
  );
const footLine = (el: TillApp) =>
  screen(el)!.shadowRoot!.querySelector("[slot=message]")?.textContent?.trim() ?? "";
const confirmButton = (el: TillApp) =>
  screen(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
    "[data-close-confirm]",
  )!;
const copiedQuestion = (el: TillApp) => el.shadowRoot!.querySelector("till-copied-bill-dialog");
const unanswered = { code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" };
const sentBodies = (api: { closeWithoutPaying: unknown }) =>
  vi
    .mocked(api.closeWithoutPaying as (...args: unknown[]) => unknown)
    .mock.calls.map((call) => call[1] as Record<string, unknown>);

/** Another device opens the bill's dishes for editing and leaves them: the bill's edit state moves
 * on, as the box reads it, with no draft left on it. */
function someoneEditedTheBill(): void {
  drafts.drafts.push({
    id: "draft-p2",
    partyId: "v1",
    billId: "wo-4",
    ownerId: "p2",
    ownerName: "Luis",
    revision: 1,
    takenOverFrom: null,
    lines: [
      {
        slot: 0,
        joinGroupId: null,
        afterGroupId: null,
        id: "draft-line-p2",
        sourceLineId: null,
        source: null,
        menuItemId: "menu-item-cafe-0",
        variantId: null,
        menuVersionId: null,
        options: [],
        extras: [],
        note: null,
        quantity: "1",
        courseId: null,
        makeAt: "switched-off",
        noMerge: false,
        unavailable: false,
      },
    ],
  });
  drafts.edit("wo-4");
  drafts.drafts.pop();
}

function addWater(el: TillApp): void {
  tableOrder(el).draftStore!.addProduct(
    {
      id: "water",
      menuId: "cat-default",
      menuItemId: "menu-item-water",
      name: "Water",
      pricingUnit: "each",
      unitPrice: "1.50",
      category: null,
      allergens: null,
    },
    "1",
  );
}

async function openClose(api = closeApi(), beforeOpen = () => {}) {
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  beforeOpen();
  emit(tableOrder(el), "close-without-paying", { workingOrderId: "wo-4" });
  await flush(el, 5);
  return { el, api };
}

const said = (el: TillApp) => appRefusals(el).map((line) => line.textContent!.trim());
const NOT_QUEUED = { status: "not_queued", thisDevice: true } as const;
const OFF_PRINTER = { ...BAR_PRINTER, available: false };
const causes: [string, ReturnType<typeof roleOf> | null, string, string, string][] = [
  [
    "no printer is available to the till",
    roleOf("receipt", null, []),
    "not_queued",
    "No receipt printer is available to this device.",
    "Este dispositivo no tiene ninguna impresora de tickets disponible.",
  ],
  [
    "the till may not print receipts",
    null,
    "not_queued",
    "No receipt printer is available to this device.",
    "Este dispositivo no tiene ninguna impresora de tickets disponible.",
  ],
  [
    "no printer is assigned to the till",
    roleOf("receipt", null, [BAR_PRINTER]),
    "not_queued",
    "No receipt printer is assigned to this device.",
    "Este dispositivo no tiene ninguna impresora de tickets asignada.",
  ],
  [
    "the till's printer is switched off",
    roleOf("receipt", OFF_PRINTER, [OFF_PRINTER]),
    "not_queued",
    "Receipt could not print",
    "No se pudo imprimir el ticket",
  ],
  [
    "the box could not write the print",
    roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
    "not_queued",
    "Receipt could not print",
    "No se pudo imprimir el ticket",
  ],
  [
    "the print failed",
    roleOf("receipt", null, []),
    "failed",
    "Receipt could not print",
    "No se pudo imprimir el ticket",
  ],
];
const printsOn = (role: ReturnType<typeof roleOf> | null) => ({
  getTill: vi.fn().mockResolvedValue(role === null ? { ...till, capabilities: [] } : till),
  getDeviceEquipment: vi
    .fn()
    .mockResolvedValue({ roles: [role ?? roleOf("receipt", BAR_PRINTER, [BAR_PRINTER])] }),
});

async function press(el: TillApp): Promise<void> {
  confirmButton(el).click();
  await flush(el, 6);
}

it("reads the bill and shows what closing would do, named as Bill 1", async () => {
  const { el, api } = await openClose();
  expect(api.readCloseWithoutPaying).toHaveBeenCalledWith("wo-4", expect.anything());
  expect(screen(el)!.view).toEqual(unpaidView);
  expect(screen(el)!.backLabel).toBe("Bill 1");
  expect(screen(el)!.billName).toBe("Bill 1");
  expect(screen(el)!.refusal).toBeNull();
});

it("shows a refusal the read throws as the screen's red line, the button unavailable", async () => {
  const { el } = await openClose(
    closeApi({
      readCloseWithoutPaying: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
    }),
  );
  expect(screen(el)!.refusal).toBe("bill.payments_received");
  expect(footLine(el)).toBe("This bill holds payments.");
});

it("records the unpaid ending with the party's revision, the bill edits and one submission id, and closes the screen", async () => {
  const { el, api } = await openClose();
  await press(el);
  expect(api.listApprovers).not.toHaveBeenCalled();
  expect(api.closeWithoutPaying).toHaveBeenCalledOnce();
  const [billId, body] = vi.mocked(api.closeWithoutPaying).mock.calls[0]!;
  expect(billId).toBe("wo-4");
  expect(body).toEqual({
    submissionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    ending: "unpaid",
    shown: "shown-1",
    expectedPartyRevision: 3,
    expectedEdits: edits,
  });
  expect(screen(el)).toBeNull();
  expect(tableOrder(el)).not.toBeNull();
});

it("sends the same submission id again when a press gets no answer", async () => {
  const closeWithoutPaying = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue({ state: "open", departures: [] });
  const { el } = await openClose(closeApi({ closeWithoutPaying }));
  await press(el);
  await expect.poll(() => closeWithoutPaying.mock.calls.length, { timeout: 10_000 }).toBe(2);
  expect(closeWithoutPaying.mock.calls[1]![1]).toEqual(closeWithoutPaying.mock.calls[0]![1]);
  await expect.poll(() => screen(el)).toBeNull();
});

it("backs out of approval and dismisses Close without paying without closing the bill", async () => {
  const { el, api } = await openClose(
    closeApi({
      readCloseWithoutPaying: vi.fn().mockResolvedValue({ ...unpaidView, needs: ["sale.void"] }),
    }),
  );
  await press(el);
  const outerCancel = vi.fn();
  el.shadowRoot!.addEventListener("override-cancel", outerCancel);
  emit(approval(el)!, "override-cancel");
  expect(outerCancel).not.toHaveBeenCalled();
  await flush(el, 6);
  expect(approval(el)).toBeNull();
  expect(screen(el)!.view).toEqual({ ...unpaidView, needs: ["sale.void"] });
  const outerClose = vi.fn();
  screen(el)!.addEventListener("wt-close", outerClose);
  await screen(el)!.shadowRoot!.querySelector("wt-dialog")!.requestClose("escape");
  await vi.waitFor(() => expect(screen(el)).toBeNull());
  expect(outerClose).not.toHaveBeenCalled();
  expect(tableOrder(el)).not.toBeNull();
  expect(api.closeWithoutPaying).not.toHaveBeenCalled();
});

it("asks for approval naming only what is approved, from people holding what the view needs, and sends the PIN", async () => {
  const { el, api } = await openClose(
    closeApi({
      readCloseWithoutPaying: vi.fn().mockResolvedValue({ ...unpaidView, needs: ["sale.void"] }),
    }),
  );
  await press(el);
  expect(api.closeWithoutPaying).not.toHaveBeenCalled();
  expect(api.listApprovers).toHaveBeenCalledWith(["sale.void"], expect.anything());
  expect(approval(el)!.authorizers).toEqual(approvers);
  expect(approval(el)!.sheet!.prompt).toBe(
    `Record ${formatMoney("24.50", currentLocale())} unpaid on Bill 1.`,
  );
  emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
  await flush(el, 6);
  expect(vi.mocked(api.closeWithoutPaying).mock.calls[0]![1]).toMatchObject({
    ending: "unpaid",
    override: { personId: "sup-1", pin: "4321" },
  });
  expect(approval(el)).toBeNull();
  expect(screen(el)).toBeNull();
});

it("asks approval for a cancel as Cancel Bill 1., and closes without a confirmation", async () => {
  const { el, api } = await openClose(
    closeApi({
      readCloseWithoutPaying: vi
        .fn()
        .mockResolvedValue({ ...cancelView, needs: ["sale.void", "sale.rectify"] }),
    }),
  );
  await press(el);
  expect(api.listApprovers).toHaveBeenCalledWith(["sale.void", "sale.rectify"], expect.anything());
  expect(approval(el)!.sheet!.prompt).toBe("Cancel Bill 1.");
  emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
  await flush(el, 6);
  expect(vi.mocked(api.closeWithoutPaying).mock.calls[0]![1]).toMatchObject({
    ending: "cancel",
    shown: "shown-cancel",
  });
  expect(screen(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
});

it("closes without a confirmation in Spanish", async () => {
  const { el } = await openClose(
    closeApi({ readCloseWithoutPaying: vi.fn().mockResolvedValue(cancelView) }),
    () => setLocale("es"),
  );
  await press(el);
  expect(screen(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
});

it("names the refused approver on Close without paying", async () => {
  const { el } = await openClose(
    closeApi({
      closeWithoutPaying: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
      readCloseWithoutPaying: vi.fn().mockResolvedValue({ ...unpaidView, needs: ["sale.void"] }),
    }),
  );
  await press(el);
  emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "7777" });
  await flush(el, 6);
  expect(footLine(el)).toBe("This person does not have permission to grant approval.");
});

it("keeps a wrong PIN in the approval sheet and sends nothing more", async () => {
  const closeWithoutPaying = vi.fn().mockRejectedValue({ code: "pin.invalid", status: 401 });
  const { el } = await openClose(
    closeApi({
      closeWithoutPaying,
      readCloseWithoutPaying: vi.fn().mockResolvedValue({ ...unpaidView, needs: ["sale.void"] }),
    }),
  );
  await press(el);
  emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "0000" });
  await flush(el, 6);
  expect(closeWithoutPaying).toHaveBeenCalledOnce();
  expect(approval(el)!.error).toEqual({ code: "pin.invalid", personId: "sup-1" });
  expect(screen(el)).not.toBeNull();
});

it("reads the bill again when someone else changed it, showing the new figure with the button live", async () => {
  const fresh = { ...unpaidView, unpaid: "30.00", shown: "shown-2" };
  const readCloseWithoutPaying = vi.fn().mockResolvedValueOnce(unpaidView).mockResolvedValue(fresh);
  const closeWithoutPaying = vi
    .fn()
    .mockRejectedValueOnce({ code: "bill.changed", status: 409 })
    .mockResolvedValue({ state: "open", departures: [] });
  const { el } = await openClose(closeApi({ readCloseWithoutPaying, closeWithoutPaying }));
  await press(el);
  expect(readCloseWithoutPaying).toHaveBeenCalledTimes(2);
  expect(screen(el)!.view).toEqual(fresh);
  expect(screen(el)!.changed).toBe(true);
  expect(screen(el)!.refusal).toBeNull();
  expect(footLine(el)).toBe("Someone else changed this bill.");
  expect(confirmButton(el).disabled).toBe(false);

  await press(el);
  const [first, second] = closeWithoutPaying.mock.calls.map((call) => call[1]);
  expect(second.shown).toBe("shown-2");
  expect(second.submissionId).not.toBe(first.submissionId);
});

it("after someone else changed the bill and the fresh figures could not be read, a press only reads them, and the next sends them", async () => {
  const fresh = { ...unpaidView, unpaid: "30.00", shown: "shown-2" };
  const readCloseWithoutPaying = vi
    .fn()
    .mockResolvedValueOnce(unpaidView)
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue(fresh);
  const closeWithoutPaying = vi
    .fn()
    .mockRejectedValueOnce({ code: "bill.changed", status: 409 })
    .mockResolvedValue({ state: "open", departures: [] });
  const { el } = await openClose(closeApi({ readCloseWithoutPaying, closeWithoutPaying }));
  await press(el);
  expect(readCloseWithoutPaying).toHaveBeenCalledTimes(2);
  expect(footLine(el)).toBe("Request unsuccessful, please try again.");
  expect(confirmButton(el).disabled).toBe(false);

  await press(el);
  expect(readCloseWithoutPaying).toHaveBeenCalledTimes(3);
  expect(closeWithoutPaying).toHaveBeenCalledOnce();
  expect(screen(el)!.view).toEqual(fresh);
  expect(footLine(el)).toBe("Someone else changed this bill.");

  await press(el);
  expect(sentBodies({ closeWithoutPaying }).map((body) => body.shown)).toEqual([
    "shown-1",
    "shown-2",
  ]);
});

it("keeps the view someone else's change replaced until the next press, and clears it with the changed line", async () => {
  const fresh = { ...unpaidView, unpaid: "30.00", shown: "shown-2" };
  const { el } = await openClose(
    closeApi({
      readCloseWithoutPaying: vi.fn().mockResolvedValueOnce(unpaidView).mockResolvedValue(fresh),
      closeWithoutPaying: vi
        .fn()
        .mockRejectedValueOnce({ code: "bill.changed", status: 409 })
        .mockRejectedValue({ code: "bill.payments_received", status: 409, workingOrderId: "wo-4" }),
    }),
  );
  expect(screen(el)!.replaced).toBeNull();
  await press(el);
  expect(screen(el)!.replaced).toEqual(unpaidView);

  await press(el);
  expect(screen(el)!.replaced).toBeNull();
  expect(screen(el)!.changed).toBe(false);
  expect(footLine(el)).toBe("This bill holds payments.");
});

it("shows the box's refusal of a cancel holding money as the screen's red line, the button live", async () => {
  const { el } = await openClose(
    closeApi({
      readCloseWithoutPaying: vi.fn().mockResolvedValue(cancelView),
      closeWithoutPaying: vi
        .fn()
        .mockRejectedValue({ code: "bill.payments_received", status: 409, workingOrderId: "wo-4" }),
    }),
  );
  await press(el);
  expect(screen(el)!.refusal).toBe("bill.payments_received");
  expect(footLine(el)).toBe("This bill holds payments.");
  expect(confirmButton(el).disabled).toBe(false);
});

it.each([
  ["wo-5", "Bill 3: "],
  ["at-another-table", "Another bill: "],
  ["wo-4", ""],
])("says which other bill a refusal naming %s is about", async (workingOrderId, named) => {
  const { el } = await openClose(
    closeApi({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 3 })]),
      closeWithoutPaying: vi
        .fn()
        .mockRejectedValue({ code: "order.payment_in_flight", status: 409, workingOrderId }),
    }),
  );
  await press(el);
  expect(footLine(el)).toBe(`${named}This order already has a card payment in progress.`);
});

it("drops the other bill's name when a later refusal is not about it", async () => {
  const { el } = await openClose(
    closeApi({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 3 })]),
      closeWithoutPaying: vi
        .fn()
        .mockRejectedValueOnce({
          code: "order.payment_in_flight",
          status: 409,
          workingOrderId: "wo-5",
        })
        .mockRejectedValue({ code: "draft.out_of_date", status: 409, workingOrderId: "wo-4" }),
    }),
  );
  await press(el);
  expect(footLine(el)).toBe("Bill 3: This order already has a card payment in progress.");

  await press(el);
  await expect.poll(() => footLine(el)).toBe(codeMessage("draft.out_of_date"));
});

it("draws the box's own refusal in the view with the button unavailable", async () => {
  const { el } = await openClose(
    closeApi({
      readCloseWithoutPaying: vi.fn().mockResolvedValue({
        ...unpaidView,
        paid: "30.00",
        unpaid: "-5.50",
        refusal: { code: "bill.served_dishes_paid" },
      }),
    }),
  );
  expect(footLine(el)).toBe("The payments already cover the served dishes.");
  expect(confirmButton(el).disabled).toBe(true);
});

it("sends the next press with the table's fresh revision and the bill's fresh edit state after someone else changed the bill", async () => {
  const fresh = { ...unpaidView, unpaid: "30.00", shown: "shown-2" };
  const api = closeApi({
    readCloseWithoutPaying: vi.fn().mockResolvedValueOnce(unpaidView).mockResolvedValue(fresh),
  });
  vi.mocked(api.closeWithoutPaying)
    .mockImplementationOnce(async () => {
      vi.mocked(api.getTablesState).mockResolvedValue([heldTable({ revision: 5 })]);
      someoneEditedTheBill();
      throw { code: "bill.changed", status: 409, workingOrderId: "wo-4" };
    })
    .mockResolvedValue({ state: "open", departures: [] });
  const { el } = await openClose(api);
  await press(el);
  expect(screen(el)!.view).toEqual(fresh);
  await press(el);

  const [first, second] = sentBodies(api);
  expect(first).toMatchObject({ expectedPartyRevision: 3, expectedEdits: edits });
  expect(second).toMatchObject({
    shown: "shown-2",
    expectedPartyRevision: 5,
    expectedEdits: [{ billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null }],
  });
  expect(screen(el)).toBeNull();
});

it("reads the bill again instead of sending when its edit state moved on since it was read, closing the approval sheet", async () => {
  const fresh = { ...unpaidView, needs: ["sale.void" as const], shown: "shown-2" };
  const api = closeApi({
    readCloseWithoutPaying: vi
      .fn()
      .mockResolvedValueOnce({ ...unpaidView, needs: ["sale.void"] })
      .mockResolvedValue(fresh),
  });
  const { el } = await openClose(api);
  await press(el);
  expect(approval(el)).not.toBeNull();
  addWater(el);
  await expect.poll(() => vi.mocked(drafts.saveDraft).mock.calls.length).toBeGreaterThan(0);
  await flush(el, 6);

  emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
  await flush(el, 8);

  expect(api.closeWithoutPaying).not.toHaveBeenCalled();
  expect(approval(el)).toBeNull();
  expect(api.readCloseWithoutPaying).toHaveBeenCalledTimes(2);
  expect(screen(el)!.view).toEqual(fresh);
  expect(footLine(el)).toBe("Someone else changed this bill.");
  expect(confirmButton(el).disabled).toBe(false);
});

it("after a send no attempt of which was answered, says so with the button live, and the next press sends the same submission and body", async () => {
  const closeWithoutPaying = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue({ state: "open", departures: [] });
  const { el } = await openClose(closeApi({ closeWithoutPaying }));
  await press(el);
  await expect
    .poll(() => footLine(el), { timeout: 10_000 })
    .toBe("Request unsuccessful, please try again.");
  expect(closeWithoutPaying).toHaveBeenCalledTimes(3);
  expect(confirmButton(el).disabled).toBe(false);

  await press(el);
  await expect.poll(() => closeWithoutPaying.mock.calls.length).toBe(4);
  expect(closeWithoutPaying.mock.calls[3]![1]).toEqual(closeWithoutPaying.mock.calls[0]![1]);
  await expect.poll(() => screen(el)).toBeNull();
});

it("after an approved send with no answer, the next press sends it again with its approval, asking nobody", async () => {
  const closeWithoutPaying = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue({ state: "open", departures: [] });
  const api = closeApi({
    closeWithoutPaying,
    readCloseWithoutPaying: vi.fn().mockResolvedValue({ ...unpaidView, needs: ["sale.void"] }),
  });
  const { el } = await openClose(api);
  await press(el);
  emit(approval(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
  await expect
    .poll(() => footLine(el), { timeout: 10_000 })
    .toBe("Request unsuccessful, please try again.");
  expect(approval(el)).toBeNull();

  await press(el);
  await expect.poll(() => closeWithoutPaying.mock.calls.length).toBe(4);
  expect(api.listApprovers).toHaveBeenCalledOnce();
  expect(closeWithoutPaying.mock.calls[3]![1]).toEqual(closeWithoutPaying.mock.calls[0]![1]);
  expect(closeWithoutPaying.mock.calls[3]![1]).toMatchObject({
    override: { personId: "sup-1", pin: "4321" },
  });
});

it("a press after the box refused the last send makes a new submission", async () => {
  const closeWithoutPaying = vi
    .fn()
    .mockRejectedValueOnce({ code: "bill.payments_received", status: 409 })
    .mockResolvedValue({ state: "open", departures: [] });
  const { el } = await openClose(closeApi({ closeWithoutPaying }));
  await press(el);
  await press(el);
  const [first, second] = closeWithoutPaying.mock.calls.map((call) => call[1]);
  expect(second.submissionId).not.toBe(first.submissionId);
});

it("keeps the button live with the line said when the approvers cannot be read", async () => {
  const { el, api } = await openClose(
    closeApi({
      readCloseWithoutPaying: vi.fn().mockResolvedValue({ ...unpaidView, needs: ["sale.void"] }),
      listApprovers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    }),
  );
  await press(el);
  expect(approval(el)).toBeNull();
  expect(footLine(el)).toBe("Request unsuccessful, please try again.");
  expect(confirmButton(el).disabled).toBe(false);
  vi.mocked(api.listApprovers).mockResolvedValue(approvers);
  await press(el);
  expect(approval(el)).not.toBeNull();
});

it.each([
  ["the read", { readCloseWithoutPaying: vi.fn().mockRejectedValue(unanswered) }],
  ["the send", { closeWithoutPaying: vi.fn().mockRejectedValue(unanswered) }],
])(
  "asks Has this table paid? when %s is refused for an unanswered copied bill, and closes the screen",
  async (_, over) => {
    const { el } = await openClose(closeApi(over));
    if (screen(el)?.view != null) await press(el);
    await vi.waitFor(() => expect(copiedQuestion(el)).not.toBeNull());
    expect(screen(el)).toBeNull();
  },
);

it.each([
  ["the read", { readCloseWithoutPaying: vi.fn().mockRejectedValue(refused(menuGone)) }],
  ["the send", { closeWithoutPaying: vi.fn().mockRejectedValue(refused(menuGone)) }],
])(
  "opens Check the discount when %s is refused for a discount that no longer applies, and closes the screen",
  async (_, over) => {
    const { el } = await openClose(
      closeApi({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ discounts: [heldMenu] })]),
        ...over,
      }),
    );
    if (screen(el)?.view != null) await press(el);
    await vi.waitFor(() =>
      expect(sentences(el)).toEqual([
        "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
      ]),
    );
    expect(screen(el)).toBeNull();
  },
);

it("opens nothing while a payment is still out on the bill, and says so", async () => {
  const api = closeApi({
    takeBillPayment: vi.fn(() => new Promise<BillPaymentResult>(() => {})),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "contribution");
  await type(el, "amount", "40");
  await takeCash(el, { tendered: "50" });
  await closeBillPay(el);

  emit(tableOrder(el), "close-without-paying", { workingOrderId: "wo-4" });
  await flush(el, 5);

  expect(appText(el)).toContain(t("bill_pay.sending"));
  expect(screen(el)).toBeNull();
  expect(api.readCloseWithoutPaying).not.toHaveBeenCalled();
});

it("closes the screen and reads the table again when another device changed the table", async () => {
  const api = closeApi({
    closeWithoutPaying: vi
      .fn()
      .mockRejectedValue({ code: "party.out_of_date", partyId: "v1", revision: 5 }),
  });
  const { el } = await openClose(api);
  const reads = vi.mocked(api.getTablesState).mock.calls.length;
  await press(el);
  expect(screen(el)).toBeNull();
  expect(vi.mocked(api.getTablesState).mock.calls.length).toBeGreaterThan(reads);
});

it("Back closes the screen and sends nothing", async () => {
  const { el, api } = await openClose();
  screen(el)!.dispatchEvent(new CustomEvent("back"));
  await flush(el);
  expect(screen(el)).toBeNull();
  expect(api.closeWithoutPaying).not.toHaveBeenCalled();
  expect(tableOrder(el)).not.toBeNull();
});

it("takes the order column on a wide till, the menu side dimmed", async () => {
  await page.viewport(1280, 900);
  const { el } = await openClose();
  const inset = tableOrder(el)!.orderPaneInset;
  expect(inset).toBeGreaterThan(0);
  expect(screen(el)!.panelInset).toBe(inset);
});

describe("a receipt that was neither printed nor emailed", () => {
  const answering = (state: "open" | "closed", receiptPrint?: object) =>
    vi.fn().mockResolvedValue({ state, departures: [], ...(receiptPrint && { receiptPrint }) });

  it("leaves a finished table as soon as its print warning closes", async () => {
    const closeWithoutPaying = answering("open", { status: "failed", thisDevice: true });
    const { el, api } = await openClose(closeApi({ closeWithoutPaying }));
    await press(el);
    vi.mocked(api.getTablesState).mockResolvedValue([
      { ...heldTable(), party: null, state: "free", condition: "free", hasOpenTab: false },
    ]);
    window.dispatchEvent(new Event("focus"));
    await flush(el, 8);
    expect(said(el)).toEqual(["Receipt could not print"]);
    Object.assign(el, { errorKey: undefined });
    await expect.poll(() => said(el)).toEqual([]);
    await expect.poll(() => tableOrder(el)).toBeNull();
  });

  it("keeps the print warning when the free floor arrives before Close answers", async () => {
    const reply = deferred<unknown>();
    const closeWithoutPaying = vi.fn(() => reply.promise);
    const { el, api } = await openClose(closeApi({ closeWithoutPaying }));
    await press(el);
    expect(api.closeWithoutPaying).toHaveBeenCalledOnce();
    vi.mocked(api.getTablesState).mockResolvedValue([
      { ...heldTable(), party: null, state: "free", condition: "free", hasOpenTab: false },
    ]);
    window.dispatchEvent(new Event("focus"));
    await flush(el, 8);
    const receiptPrint = { status: "failed", thisDevice: true };
    reply.resolve({ state: "closed", departures: [], receiptPrint });
    await expect.poll(() => said(el)).toEqual(["Receipt could not print."]);
  });

  it.each(
    causes.flatMap((cause) =>
      (["open", "closed"] as const).map((state) => [state, ...cause] as const),
    ),
  )(
    "with the table left %s, says why where the person is: %s",
    async (state, _, role, status, en, es) => {
      const { el } = await openClose(
        closeApi({
          ...printsOn(role),
          closeWithoutPaying: answering(state, { status, thisDevice: true }),
        }),
      );
      await press(el);
      expect(screen(el)).toBeNull();
      const shown = (reason: string, failure: string) =>
        state === "open" ? reason : failure + "." + (reason === failure ? "" : " " + reason);
      expect(said(el)).toEqual([shown(en, "Receipt could not print")]);
      expect(floor(el) !== null && tableOrder(el) === null).toBe(state === "closed");
      setLocale("es");
      el.requestUpdate();
      await flush(el);
      expect(said(el)).toEqual([shown(es, "No se pudo imprimir el ticket")]);
    },
  );

  it.each(["open", "closed"] as const)(
    "says nothing when the box's answer names no print, the table left %s",
    async (state) => {
      const { el } = await openClose(
        closeApi({
          ...printsOn(roleOf("receipt", null, [])),
          closeWithoutPaying: answering(state),
        }),
      );
      await press(el);
      expect(screen(el)).toBeNull();
      expect(said(el)).toEqual([]);
    },
  );

  it.each(["open", "closed"] as const)(
    "says nothing on another table opened before the box answered, the first left %s",
    async (state) => {
      let answer!: (result: object) => void;
      const { el } = await openClose(
        closeApi({
          ...printsOn(roleOf("receipt", null, [])),
          closeWithoutPaying: vi.fn(() => new Promise((resolve) => (answer = resolve))),
          getTablesState: vi
            .fn()
            .mockResolvedValue([
              heldTable(),
              { ...heldTable({ id: "v5", tableIds: ["t5"] }), id: "t5", label: "5" },
            ]),
        }),
      );
      await press(el);
      emit(tableOrder(el), "back-to-floor");
      await waitForTableExit(el);
      emit(floor(el), "open-table", { tableId: "t5", seated: true });
      await expect.poll(() => tableOrder(el)?.party?.id).toBe("v5");
      answer({ state, departures: [], receiptPrint: NOT_QUEUED });
      await flush(el, 6);
      expect(tableOrder(el).party!.id).toBe("v5");
      expect(said(el)).toEqual([]);
    },
  );

  it.each(["open", "closed"] as const)(
    "says nothing on another table opened while the floor is read after the answer, the first left %s",
    async (state) => {
      let answer!: (result: object) => void;
      const table5 = { ...heldTable({ id: "v5", tableIds: ["t5"] }), id: "t5", label: "5" };
      const tables = [heldTable(), table5];
      const { el, api } = await openClose(
        closeApi({
          ...printsOn(roleOf("receipt", null, [])),
          closeWithoutPaying: vi.fn(() => new Promise((resolve) => (answer = resolve))),
          getTablesState: vi.fn().mockResolvedValue(tables),
        }),
      );
      const toFloor = async () => {
        emit(tableOrder(el), "back-to-floor");
        await waitForTableExit(el);
      };
      await press(el);
      if (state === "closed") await toFloor();
      let readFloor!: () => void;
      const held = new Promise<void>((resolve) => (readFloor = resolve));
      const reads = vi.mocked(api.getTablesState).mock.calls.length;
      vi.mocked(api.getTablesState).mockImplementationOnce(() => held.then(() => tables));
      answer({ state, departures: [], receiptPrint: NOT_QUEUED });
      await expect.poll(() => vi.mocked(api.getTablesState).mock.calls.length).toBe(reads + 1);
      if (state === "open") await toFloor();
      emit(floor(el), "open-table", { tableId: "t5", seated: true });
      await expect.poll(() => tableOrder(el)?.party?.id).toBe("v5");
      readFloor();
      await flush(el, 6);
      expect(tableOrder(el).party!.id).toBe("v5");
      expect(said(el)).toEqual([]);
    },
  );

  it("says nothing once the table's bill has gone to another department before the closed answer", async () => {
    let answer!: (result: object) => void;
    let announce!: () => void;
    const transfer = { ...pendingTransfer, tabId: "wo-4" };
    const listSent = vi.fn().mockResolvedValue({ requests: [transfer] });
    const { el } = await openClose(
      closeApi({
        ...printsOn(roleOf("receipt", null, [])),
        closeWithoutPaying: vi.fn(() => new Promise((resolve) => (answer = resolve))),
        listIncomingDepartmentTransfers: vi.fn().mockResolvedValue({ requests: [] }),
        listDepartmentSentTransfers: listSent,
        listSentDepartmentTransfers: listSent,
        readLiveEvents: vi.fn((_: unknown, onEvent: (name: string, data: string) => void) => {
          announce = () => onEvent("change", '[{"type":"department_transfer_requests"}]');
          return new Promise(() => {});
        }),
      }),
    );
    await press(el);
    expect(tableOrder(el).party!.id).toBe("v1");
    listSent.mockResolvedValue({
      requests: [
        { ...transfer, status: "accepted", currentDepartmentId: transfer.destinationDepartmentId },
      ],
    });
    announce();
    await waitForTableExit(el);
    await flush(el, 6);
    expect(said(el)).toEqual([]);
    answer({ state: "closed", departures: [], receiptPrint: NOT_QUEUED });
    await expect.poll(() => screen(el)).toBeNull();
    await flush(el, 6);
    expect(floor(el).checkVisibility()).toBe(true);
    expect(said(el)).toEqual([]);
  });

  it.each([
    ["the receipt's line", NOT_QUEUED, "No receipt printer is available to this device."],
    [
      "that the table could not be read, with no print to tell of",
      undefined,
      "The order was updated, but the table could not be read again.",
    ],
  ])(
    "on a table left open whose floor cannot be read again, says %s",
    async (_, receiptPrint, line) => {
      const { el, api } = await openClose(
        closeApi({
          ...printsOn(roleOf("receipt", null, [])),
          closeWithoutPaying: answering("open", receiptPrint),
        }),
      );
      const reads = vi.mocked(api.getTablesState).mock.calls.length;
      vi.mocked(api.getTablesState).mockRejectedValue({ code: "server.internal" });
      await press(el);
      expect(vi.mocked(api.getTablesState).mock.calls.length).toBeGreaterThan(reads);
      expect(tableOrder(el).party!.id).toBe("v1");
      expect(said(el)).toEqual([line]);
    },
  );
});

describe("a bill cancelled while it holds money", () => {
  const receipt = {
    number: "T-7",
    issuedAt: "2026-12-13T20:00:00.000Z",
    printedAt: "2026-12-13T20:40:00.000Z",
  };
  const heldView: CloseWithoutPayingView = {
    ...cancelView,
    receipt,
    payments: [{ method: "card", amount: "20.00" }],
    paid: "20.00",
    tips: "2.00",
  };
  const tipped = paymentOf({
    method: "card",
    entry: "manual",
    applied: "20.00",
    tip: "2.00",
    tendered: null,
    change: null,
    refundNeeds: { toCard: "payment.take", inCash: "payment.take" },
  });
  const appliedBack = {
    id: "r-1",
    paymentId: "pay-1",
    submissionId: "rs-1",
    appliedAmount: "20.00",
    tipAmount: "0.00",
    reason: "Charged twice",
    state: "completed" as const,
    createdAt: "2026-12-13T20:10:00.000Z",
    completedAt: "2026-12-13T20:10:00.000Z",
  };
  const tipBack = { ...appliedBack, id: "r-tip", appliedAmount: "0.00", tipAmount: "2.00" };
  /** `tipped` once its part of the bill went back, and once its tip followed. */
  const tipLeft = { ...tipped, refunds: [appliedBack] };
  const allBack = { ...tipped, refunds: [appliedBack, tipBack] };
  const waiting = (payment: BillPaymentView, over: Partial<BillBalance> = {}) =>
    balanceOf({
      status: "placed",
      saleId: "sale-7",
      cancelled: true,
      total: "0.00",
      received: "20.00",
      outstanding: "0.00",
      overpaid: "20.00",
      tips: "2.00",
      payments: [payment],
      ...over,
    });
  /** The same balance on a bill with no receipt, which stays open while it waits. */
  const unprinted = (balance: BillBalance): BillBalance => {
    const open = { ...balance, status: "open" as const };
    delete open.saleId;
    return open;
  };
  const onlyTipLeft = waiting(tipLeft, { received: "0.00", overpaid: "0.00" });
  const chargedTwice = { ...cancelReason, id: "Charged twice", name: "Charged twice" };
  const refundDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillBillRefundDialog>("till-bill-refund-dialog");
  const inRefund = (el: TillApp, selector: string) =>
    refundDialog(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
  const refunding = (el: TillApp) =>
    (el as unknown as { billRefunding: BillRefunding | null }).billRefunding;
  const refundsSent = (api: { refundBillPayment: unknown }) =>
    vi
      .mocked(api.refundBillPayment as (...args: unknown[]) => unknown)
      .mock.calls.map((call) => call[2] as Record<string, unknown>);

  /** The till's API, the bill reading `before` until the cancel is sent and `after` once it is. */
  function cancelApi(view: CloseWithoutPayingView, before: BillBalance, after: BillBalance) {
    let cancelled = false;
    return closeApi({
      readCloseWithoutPaying: vi.fn().mockResolvedValue(view),
      closeWithoutPaying: vi.fn(async () => {
        cancelled = true;
        return { state: "open", departures: [] };
      }),
      getBillBalance: vi.fn(async () => (cancelled ? after : before)),
      listAdjustmentReasons: vi.fn().mockResolvedValue([chargedTwice]),
      refundBillPayment: vi.fn(async () => {
        throw { code: "server.internal", status: 500 };
      }),
    });
  }

  /** The box takes the next refund, and its bill then reads `balance`. */
  function takesRefund(
    api: ReturnType<typeof cancelApi>,
    refund: BillRefundResult["refund"],
    balance: BillBalance,
  ): void {
    vi.mocked(api.refundBillPayment).mockImplementationOnce(async () => {
      vi.mocked(api.getBillBalance).mockResolvedValue(balance);
      return { replayed: false, refund, balance };
    });
  }

  async function closeRefund(el: TillApp): Promise<void> {
    emit(refundDialog(el)!, "bill-refund-close");
    await expect.poll(() => refundDialog(el)).toBeNull();
  }

  const parts = (el: TillApp) =>
    segmentedButtons(refundDialog(el)!.shadowRoot!, "[name=part]").map(text);

  /** Refunds what the window holds, or `part` of a payment that still holds both. */
  async function giveBack(el: TillApp, part?: "bill" | "tip"): Promise<void> {
    if (part) segmentedButton(refundDialog(el)!.shadowRoot!, "[name=part]", part)!.click();
    const combo = inRefund(
      el,
      'wt-combobox[name="reason"]',
    ) as HTMLElementTagNameMap["wt-combobox"];
    await expect
      .poll(() => combo.options.find((option) => option.label === "Charged twice"))
      .toBeDefined();
    combo.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: combo.options.find((option) => option.label === "Charged twice")!.value },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    const card = refundDialog(el)!.payment.method === "card";
    if (card) inRefund(el, `[data-way="${refundDialog(el)!.payment.id}"]`)!.click();
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    if (card) inRefund(el, "[data-refund-terminal-done]")!.click();
    await flush(el);
  }

  it.each([
    ["printed", receipt, waiting(tipped), onlyTipLeft, "settled" as const, "wo-4"],
    [
      "unprinted",
      null,
      unprinted(waiting(tipped)),
      unprinted(onlyTipLeft),
      "abandoned" as const,
      "wo-5",
    ],
  ])(
    "cancels the %s bill, then opens the payment's own refund window for its money and again by itself for its tip, which ends the bill",
    async (_, issued, whole, left, status, showing) => {
      const before = issued ? balanceOf({ status: "placed", saleId: "sale-7" }) : balanceOf();
      const api = cancelApi({ ...heldView, receipt: issued }, before, whole);
      const ended: BillBalance = { ...left, status, tips: "0.00", payments: [allBack] };
      delete ended.cancelled;
      takesRefund(api, appliedBack, left);
      takesRefund(api, tipBack, ended);
      const { el } = await openClose(api);
      await press(el);

      expect(sentBodies(api)).toMatchObject([{ ending: "cancel" }]);
      expect(screen(el)).toBeNull();
      expect(refundDialog(el)).not.toBeNull();
      expect(parts(el)).toEqual(["Bill €20.00", "Tip €2.00"]);
      expect(inRefund(el, '[name="amount"]')).toMatchObject({ value: "" });
      const first = refundDialog(el);
      await giveBack(el, "bill");
      await flush(el, 5);
      expect(refundsSent(api)).toMatchObject([
        { appliedAmount: "20.00", tipAmount: "0.00", manualConfirmed: true },
      ]);

      expect(refundDialog(el)).not.toBeNull();
      expect(refundDialog(el)).not.toBe(first);
      expect(parts(el)).toEqual([]);
      expect(text(inRefund(el, "[data-refund-payment]"))).toContain("Tip €2.00");
      expect(inRefund(el, '[name="amount"]')).toMatchObject({ value: "2.00" });
      vi.mocked(api.getPartyBills).mockResolvedValue([
        billOf({ status, hasPayments: true }),
        billOf({ workingOrderId: "wo-5", billNumber: 2, total: "0.00", outstanding: "0.00" }),
      ]);
      await giveBack(el);
      await flush(el, 5);
      expect(refundsSent(api).slice(1)).toMatchObject([
        { appliedAmount: "0.00", tipAmount: "2.00", manualConfirmed: true },
      ]);
      expect(refundDialog(el)).toBeNull();
      await expect.poll(() => tableOrder(el).orderId).toBe(showing);
      await expect.poll(() => tableOrder(el).billBalance?.status).toBe(status);
    },
  );

  it.each([false, true])(
    "says its credit did not print behind and after the refund window (completed %s)",
    async (complete) => {
      const api = cancelApi(
        heldView,
        balanceOf({ status: "placed", saleId: "sale-7" }),
        waiting(tipped),
      );
      const cancel = vi.mocked(api.closeWithoutPaying).getMockImplementation()!;
      Object.assign(api, printsOn(roleOf("receipt", null, [BAR_PRINTER])), {
        closeWithoutPaying: vi.fn(async (...args: Parameters<typeof cancel>) => ({
          ...(await cancel(...args)),
          receiptPrint: NOT_QUEUED,
        })),
      });
      const { el } = await openClose(api);
      await press(el);
      expect(refundDialog(el)).not.toBeNull();
      const line = "No receipt printer is assigned to this device.";
      expect(said(el)).toEqual([line]);
      if (complete) {
        takesRefund(api, appliedBack, onlyTipLeft);
        takesRefund(api, tipBack, {
          ...onlyTipLeft,
          status: "settled",
          tips: "0.00",
          payments: [allBack],
        });
        await giveBack(el, "bill");
        await flush(el, 5);
        expect(said(el)).toEqual([line]);
        await giveBack(el);
        await expect.poll(() => refundDialog(el)).toBeNull();
        expect(refundsSent(api)).toHaveLength(2);
      } else await closeRefund(el);
      expect(said(el)).toEqual([line]);
    },
  );

  const cash = paymentOf({ applied: "8.00", tendered: "8.00", refundNeeds: tipped.refundNeeds });
  const cashRefund = { ...appliedBack, appliedAmount: "8.00" };

  describe("refunds after cancellation", () => {
    const first = { ...tipped, tip: "0.00" };
    const second = { ...first, id: "pay-2", submissionId: "sub-2", applied: "10.00" };
    const secondBack = { ...appliedBack, id: "r-2", paymentId: "pay-2", appliedAmount: "10.00" };
    const both = waiting(first, {
      received: "30.00",
      overpaid: "30.00",
      tips: "0.00",
      payments: [first, second],
    });
    const oneLeft = waiting(first, {
      received: "10.00",
      overpaid: "10.00",
      tips: "0.00",
      payments: [{ ...first, refunds: [appliedBack] }, second],
    });
    const noneLeft = balanceOf({
      status: "settled",
      saleId: "sale-7",
      total: "0.00",
      received: "0.00",
      tips: "0.00",
      payments: [
        { ...first, refunds: [appliedBack] },
        { ...second, refunds: [secondBack] },
      ],
    });

    it.each([
      ["printed", heldView.receipt, both, oneLeft],
      ["unprinted", null, unprinted(both), unprinted(oneLeft)],
    ])(
      "opens the %s bill's payments alone, and after Back from a payment's window a refund from them opens the next one's",
      async (_, issued, balance, left) => {
        const api = cancelApi(
          { ...heldView, receipt: issued, paid: "30.00" },
          balanceOf({ status: balance.status }),
          balance,
        );
        const { el } = await openClose(api);
        await press(el);
        const paymentsAlone = () => {
          expect(inDialog(el, "wt-dialog")).toHaveProperty("heading", t("bill_pay.payments"));
          expect(inDialog(el, '[data-payment-refund="pay-1"]')).not.toBeNull();
          expect(inDialog(el, '[data-payment-refund="pay-2"]')).not.toBeNull();
          expect(text(inDialog(el, "wt-form-actions"))).toBe(t("bill_pay.close"));
          expect(inDialog(el, "[data-pay-payments]")!.textContent).not.toContain(
            "Ask the guests who gets it.",
          );
        };
        paymentsAlone();

        inDialog(el, '[data-payment-refund="pay-1"]')!.click();
        await flush(el, 5);
        await closeRefund(el);
        paymentsAlone();

        vi.mocked(api.refundBillPayment).mockResolvedValueOnce({
          replayed: false,
          refund: appliedBack,
          balance: left,
        });
        inDialog(el, '[data-payment-refund="pay-1"]')!.click();
        await flush(el, 5);
        await giveBack(el);
        await flush(el, 5);
        expect(refundsSent(api)).toHaveLength(1);
        expect(refundDialog(el)?.payment?.id).toBe("pay-2");
      },
    );

    it.each([0, 1, 2])("cash first with %i payments left", async (count) => {
      const cards = [second, { ...second, id: "pay-3", submissionId: "sub-3" }].slice(0, count);
      const paid = (8 + count * 10).toFixed(2);
      const left = (count * 10).toFixed(2);
      const balance = unprinted(
        waiting(cash, { received: paid, overpaid: paid, tips: "0.00", payments: [cash, ...cards] }),
      );
      const after: BillBalance = {
        ...balance,
        received: left,
        overpaid: left,
        payments: [{ ...cash, refunds: [cashRefund] }, ...cards],
      };
      if (!count) {
        after.status = "abandoned";
        delete after.cancelled;
      }
      const api = cancelApi({ ...heldView, receipt: null, paid }, balanceOf(), balance);
      const { el } = await openClose(api);
      await press(el);
      if (count) {
        inDialog(el, '[data-payment-refund="pay-1"]')!.click();
        await flush(el, 5);
      }
      vi.mocked(api.refundBillPayment).mockResolvedValueOnce({
        replayed: false,
        refund: cashRefund,
        balance: after,
      });
      if (!count)
        vi.mocked(api.getPartyBills).mockResolvedValue([
          billOf({ status: "abandoned" }),
          billOf({ workingOrderId: "wo-5", billNumber: 2, total: "0.00", outstanding: "0.00" }),
        ]);
      await giveBack(el);
      await flush(el, 5);
      expect(refundsSent(api)).toHaveLength(1);
      const message = "Refunded €8.00 in cash.";
      expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
      if (count === 0) {
        await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
        expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-gone]"))).toBe(
          "Bill 1 is no longer at this table. Now showing Bill 2.",
        );
      } else if (count === 1) {
        expect(refundDialog(el)?.payment.id).toBe("pay-2");
        const result = inRefund(el, "[data-pay-refunded]")!;
        expect(text(result)).toBe(message);
        const style = getComputedStyle(result);
        expect(style.fontWeight).toBe(style.getPropertyValue("--wt-font-weight-bold").trim());
        await closeRefund(el);
        expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
      } else {
        expect(refundDialog(el)).toBeNull();
        expect(text(inDialog(el, "[data-pay-refunded]"))).toBe(message);
      }
    });

    async function cancelBoth(last: BillBalance = noneLeft) {
      const api = cancelApi({ ...heldView, paid: "30.00" }, balanceOf({ status: "placed" }), both);
      vi.mocked(api.refundBillPayment)
        .mockResolvedValueOnce({ replayed: false, refund: appliedBack, balance: oneLeft })
        .mockResolvedValueOnce({ replayed: false, refund: secondBack, balance: last });
      const { el } = await openClose(api);
      await press(el);
      inDialog(el, '[data-payment-refund="pay-1"]')!.click();
      await flush(el, 5);
      await giveBack(el);
      await flush(el, 5);
      return { el, api };
    }

    it("opens the window again for the payment left after the first refund, and nothing after the last", async () => {
      const { el, api } = await cancelBoth();
      expect(refundsSent(api)).toHaveLength(1);
      expect(refundDialog(el)).not.toBeNull();
      expect(refundDialog(el)!.payment?.id).toBe("pay-2");

      await giveBack(el);
      await flush(el, 5);
      expect(refundsSent(api)).toMatchObject([
        { appliedAmount: "20.00" },
        { appliedAmount: "10.00" },
      ]);
      expect(refundDialog(el)).toBeNull();
    });

    it("gives back both payments of a bill with no receipt, the first one's tip by itself, until the bill ends", async () => {
      const whole = unprinted({ ...both, tips: "2.00", payments: [tipped, second] });
      const tipAndSecond = unprinted({ ...oneLeft, tips: "2.00", payments: [tipLeft, second] });
      const secondLeft = unprinted({ ...oneLeft, payments: [allBack, second] });
      const ended = {
        ...unprinted({ ...noneLeft, payments: [allBack, { ...second, refunds: [secondBack] }] }),
        status: "abandoned" as const,
      };
      const api = cancelApi({ ...heldView, receipt: null, paid: "30.00" }, balanceOf(), whole);
      takesRefund(api, appliedBack, tipAndSecond);
      takesRefund(api, tipBack, secondLeft);
      takesRefund(api, secondBack, ended);
      const { el } = await openClose(api);
      await press(el);
      expect(sentBodies(api)).toMatchObject([{ ending: "cancel" }]);
      inDialog(el, '[data-payment-refund="pay-1"]')!.click();
      await flush(el, 5);
      expect(parts(el)).toEqual(["Bill €20.00", "Tip €2.00"]);
      await giveBack(el, "bill");
      await flush(el, 5);
      expect(refundDialog(el)).toBeNull();
      inDialog(el, '[data-payment-refund="pay-1"]')!.click();
      await flush(el, 5);
      expect(inRefund(el, '[name="amount"]')).toMatchObject({ value: "2.00" });
      await giveBack(el);
      await flush(el, 5);
      expect(refundDialog(el)?.payment?.id).toBe("pay-2");
      await giveBack(el);
      await flush(el, 5);

      expect(refundsSent(api)).toMatchObject([
        { appliedAmount: "20.00", tipAmount: "0.00" },
        { appliedAmount: "0.00", tipAmount: "2.00" },
        { appliedAmount: "10.00", tipAmount: "0.00" },
      ]);
      expect(refundDialog(el)).toBeNull();
    });

    it("opens nothing more after Back from the window that opened for what is left, whatever a later refund leaves", async () => {
      const { el, api } = await cancelBoth(oneLeft);
      await closeRefund(el);
      expect(refundsSent(api)).toHaveLength(1);

      inDialog(el, '[data-payment-refund="pay-2"]')!.click();
      await flush(el, 5);
      await giveBack(el);
      await flush(el, 5);
      expect(refundsSent(api)).toHaveLength(2);
      expect(refundDialog(el)).toBeNull();
    });

    it.each([
      ["once Back left the cancel's list", false],
      ["once Back left a payment's window, then the cancel's list", true],
    ])("opens nothing after a refund made from Pay's payments %s", async (_, windowFirst) => {
      const api = cancelApi({ ...heldView, paid: "30.00" }, balanceOf({ status: "placed" }), both);
      vi.mocked(api.refundBillPayment).mockResolvedValueOnce({
        replayed: false,
        refund: appliedBack,
        balance: oneLeft,
      });
      const { el } = await openClose(api);
      await press(el);
      if (windowFirst) {
        inDialog(el, '[data-payment-refund="pay-1"]')!.click();
        await flush(el, 5);
        await closeRefund(el);
      }
      await closeBillPay(el);
      emit(tableOrder(el), "table-give-back", { excess: null });
      await flush(el, 5);
      inDialog(el, '[data-payment-refund="pay-1"]')!.click();
      await flush(el, 5);
      await giveBack(el);
      await flush(el, 5);

      expect(refundsSent(api)).toHaveLength(1);
      expect(refundDialog(el)).toBeNull();
    });

    describe("while the table is read again after the first refund", () => {
      /** Gives back the first payment, the bills read after it unanswered until `answer`. */
      async function firstBackUnread() {
        const api = cancelApi(
          { ...heldView, paid: "30.00" },
          balanceOf({ status: "placed" }),
          both,
        );
        const { el } = await openClose(api);
        await press(el);
        inDialog(el, '[data-payment-refund="pay-1"]')!.click();
        await flush(el, 5);
        const bills = await api.getPartyBills("v1");
        let answer!: () => void;
        const held = new Promise<typeof bills>((resolve) => (answer = () => resolve(bills)));
        vi.mocked(api.getPartyBills).mockClear().mockReturnValue(held);
        vi.mocked(api.getBillBalance).mockResolvedValue(oneLeft);
        vi.mocked(api.refundBillPayment)
          .mockResolvedValueOnce({ replayed: false, refund: appliedBack, balance: oneLeft })
          .mockResolvedValueOnce({ replayed: false, refund: secondBack, balance: noneLeft });
        await giveBack(el);
        await expect.poll(() => refundDialog(el)).toBeNull();
        await flush(el, 5);
        expect(api.getPartyBills).toHaveBeenCalled();
        expect(inDialog(el, '[data-payment-refund="pay-2"]')).not.toBeNull();
        return { el, api, answer };
      }

      it("opens nothing once Back has left the payments", async () => {
        const { el, answer } = await firstBackUnread();
        await closeBillPay(el);
        answer();
        await flush(el, 10);
        expect(refundDialog(el)).toBeNull();
        expect(dialog(el)).toBeNull();
      });

      it("keeps the window staff opened for the payment left, whose refund ends the bill's money", async () => {
        const { el, api, answer } = await firstBackUnread();
        inDialog(el, '[data-payment-refund="pay-2"]')!.click();
        await flush(el, 5);
        const opened = refunding(el);
        expect(opened).toMatchObject({ payment: { id: "pay-2" } });
        answer();
        await flush(el, 10);
        expect(refunding(el)?.id).toBe(opened!.id);

        await giveBack(el);
        await flush(el, 5);
        expect(refundsSent(api)).toMatchObject([
          { appliedAmount: "20.00" },
          { appliedAmount: "10.00" },
        ]);
        expect(refundDialog(el)).toBeNull();
        expect(dialog(el)?.balance).toEqual(noneLeft);
      });

      it("records a refund staff sent before the read answered", async () => {
        const { el, api, answer } = await firstBackUnread();
        let refunded!: () => void;
        vi.mocked(api.refundBillPayment)
          .mockReset()
          .mockReturnValueOnce(
            new Promise((resolve) => {
              refunded = () => resolve({ replayed: false, refund: secondBack, balance: noneLeft });
            }),
          );
        inDialog(el, '[data-payment-refund="pay-2"]')!.click();
        await flush(el, 5);
        await giveBack(el);
        answer();
        await flush(el, 10);
        refunded();
        await flush(el, 10);
        expect(refundsSent(api)).toMatchObject([{ appliedAmount: "10.00" }]);
        expect(refundDialog(el)).toBeNull();
        expect(dialog(el)?.balance).toEqual(noneLeft);
      });
    });
  });

  it("opens the one payment's window again when its refund leaves money on the cancelled bill", async () => {
    const api = cancelApi(
      heldView,
      balanceOf({ status: "placed", saleId: "sale-7" }),
      waiting(tipped),
    );
    const partly = { ...appliedBack, appliedAmount: "5.00" };
    takesRefund(
      api,
      partly,
      waiting({ ...tipped, refunds: [partly] }, { received: "15.00", overpaid: "15.00" }),
    );
    const { el } = await openClose(api);
    await press(el);
    await giveBack(el, "bill");
    await flush(el, 5);

    expect(refundsSent(api)).toHaveLength(1);
    expect(refundDialog(el)?.payment.id).toBe("pay-1");
    expect(parts(el)).toEqual(["Bill €15.00", "Tip €2.00"]);
  });

  it("cancels a printed bill holding only a tip, then opens its payment's window, which gives the tip back", async () => {
    const api = cancelApi(
      { ...heldView, paid: "0.00" },
      balanceOf({ status: "placed", saleId: "sale-7" }),
      onlyTipLeft,
    );
    const { el } = await openClose(api);
    await press(el);

    expect(sentBodies(api)).toMatchObject([{ ending: "cancel" }]);
    expect(refundDialog(el)).not.toBeNull();
    await giveBack(el);
    expect(refundsSent(api)).toMatchObject([{ appliedAmount: "0.00", tipAmount: "2.00" }]);
  });

  it.each([
    ["printed", waiting(tipped)],
    ["unprinted", unprinted(waiting(tipped))],
  ])(
    "gives back money, then the tip, from the order screen's Give back while the cancelled %s bill waits",
    async (_, balance) => {
      const api = cancelApi(heldView, balance, balance);
      const left = { ...onlyTipLeft, status: balance.status, saleId: balance.saleId };
      takesRefund(api, appliedBack, left);
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el);
      emit(tableOrder(el), "table-give-back", { excess: "20.00" });
      await flush(el, 5);

      expect(parts(el)).toEqual(["Bill €20.00", "Tip €2.00"]);
      await giveBack(el, "bill");
      await flush(el, 5);
      expect(refundDialog(el)).toBeNull();
      emit(tableOrder(el), "table-give-back", { excess: "0.00" });
      await flush(el, 5);
      expect(inRefund(el, '[name="amount"]')).toMatchObject({ value: "2.00" });
      await giveBack(el);
      expect(refundsSent(api)).toMatchObject([
        { appliedAmount: "20.00", tipAmount: "0.00", manualConfirmed: true },
        { appliedAmount: "0.00", tipAmount: "2.00", manualConfirmed: true },
      ]);
    },
  );

  it("Back then Refund keeps the tip separate from the bill amount", async () => {
    const card = { ...tipped, applied: "6.00", tip: "1.00" };
    const balance = waiting(card, { received: "6.00", overpaid: "6.00", tips: "1.00" });
    const api = cancelApi({ ...heldView, paid: "6.00" }, balanceOf({ status: "placed" }), balance);
    const { el } = await openClose(api);
    await press(el);
    await closeRefund(el);
    const button = tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!;
    const requested = vi.fn();
    tableOrder(el).addEventListener("table-give-back", requested);
    expect(text(button)).toBe("Refund €7.00");
    button.click();
    await flush(el, 5);
    expect(parts(el)).toEqual(["Bill €6.00", "Tip €1.00"]);
    await giveBack(el, "bill");
    expect(requested.mock.calls[0]![0].detail).toEqual({ excess: "6.00" });
    expect(refundsSent(api)).toMatchObject([{ appliedAmount: "6.00", tipAmount: "0.00" }]);
  });

  it("an ordinary bill's payments list does not repeat the cash instruction", async () => {
    const paid = balanceOf({
      total: "0.00",
      received: "8.00",
      outstanding: "-8.00",
      overpaid: "8.00",
      payments: [cash],
    });
    const api = cancelApi(heldView, paid, paid);
    vi.mocked(api.refundBillPayment).mockResolvedValueOnce({
      replayed: false,
      refund: cashRefund,
      balance: balanceOf({
        status: "settled",
        total: "0.00",
        outstanding: "0.00",
        payments: [{ ...cash, refunds: [cashRefund] }],
      }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    emit(tableOrder(el), "table-give-back", { excess: null });
    await flush(el, 5);
    inDialog(el, '[data-payment-refund="pay-1"]')!.click();
    await flush(el, 5);
    await giveBack(el);
    await flush(el, 5);
    expect(refundsSent(api)).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
    expect(inDialog(el, "[data-pay-payments]")).not.toBeNull();
    expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
  });

  it("offers a payment whose tip alone is left from Pay's payments, and gives the tip back", async () => {
    const api = cancelApi(heldView, onlyTipLeft, onlyTipLeft);
    const { status, cancelled, total, outstanding } = onlyTipLeft;
    vi.mocked(api.getPartyBills).mockResolvedValue([
      billOf({ status, cancelled, total, outstanding, hasPayments: true }),
    ]);
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    const order = tableOrder(el).shadowRoot!;
    expect(text(order.querySelector("[data-bill-totals] [data-last] dt"))).toBe("Overpaid");
    expect(text(order.querySelector("[data-bill-totals] [data-last] dd"))).toBe("€2.00");
    expect(order.querySelector("[data-pay-sheet]")).toBeNull();
    order.querySelector<HTMLElement>("[data-view-payments]")!.click();
    await flush(el, 5);
    inDialog(el, '[data-payment-refund="pay-1"]')!.click();
    await flush(el, 5);
    await giveBack(el);
    expect(refundsSent(api)).toMatchObject([{ appliedAmount: "0.00", tipAmount: "2.00" }]);
  });

  describe("with one payment, beside a second table", () => {
    const table5 = {
      ...heldTable({ id: "v5", openingBillId: "wo-5", displayName: "5", tableIds: ["t5"] }),
      id: "t5",
      label: "5",
      shortName: "5",
    };
    const paid5 = { ...tipped, id: "pay-5", submissionId: "sub-5" };

    /** Tables 4 and 5 each hold one printed bill paid by card; a cancel makes that bill wait. */
    function twoTablesApi(state: "completed" | "pending" = "completed") {
      const lastBack = { ...tipBack, state };
      const givenBack: BillBalance = {
        ...onlyTipLeft,
        tips: "0.00",
        payments: [{ ...tipped, refunds: [appliedBack, lastBack] }],
      };
      const api = cancelApi(heldView, balanceOf(), balanceOf());
      const cancelled = new Set<string>();
      vi.mocked(api.getTablesState).mockResolvedValue([heldTable(), table5]);
      vi.mocked(api.getPartyBills).mockImplementation(async (partyId: string) => [
        billOf({
          hasPayments: true,
          ...(partyId === "v5" ? { workingOrderId: "wo-5", partyId } : {}),
        }),
      ]);
      vi.mocked(api.closeWithoutPaying).mockImplementation(async (billId: string) => {
        cancelled.add(billId);
        return { state: "open", departures: [] };
      });
      vi.mocked(api.getBillBalance).mockImplementation(async (billId: string) => {
        if (billId === "wo-5")
          return cancelled.has(billId)
            ? { ...waiting(paid5), workingOrderId: "wo-5" }
            : balanceOf({ workingOrderId: "wo-5", status: "placed", saleId: "sale-5" });
        if (!cancelled.has(billId)) return balanceOf({ status: "placed", saleId: "sale-7" });
        const sent = vi.mocked(api.refundBillPayment).mock.calls.length;
        return [waiting(tipped), onlyTipLeft][sent] ?? givenBack;
      });
      vi.mocked(api.refundBillPayment)
        .mockResolvedValueOnce({ replayed: false, refund: appliedBack, balance: onlyTipLeft })
        .mockResolvedValueOnce({ replayed: false, refund: lastBack, balance: givenBack });
      return api;
    }

    /** Gives table 4's payment back whole: its part of the bill, then the tip. */
    async function giveBackWhole(el: TillApp): Promise<void> {
      await giveBack(el, "bill");
      await flush(el, 5);
      await giveBack(el);
      await flush(el, 5);
    }

    /** Cancels table 4's bill, gives its payment back whole, then goes to the floor and opens table
     * 5. */
    async function refundedThenTable5() {
      const api = twoTablesApi();
      const { el } = await openClose(api);
      await press(el);
      await giveBackWhole(el);
      expect(refundsSent(api)).toHaveLength(2);
      emit(tableOrder(el), "back-to-floor");
      await waitForTableExit(el);
      emit(floor(el), "open-table", { tableId: "t5", seated: true });
      await expect
        .poll(() => {
          const order = tableOrder(el);
          return order?.orderId === "wo-5" && !!order.shadowRoot?.querySelector("[data-pay-sheet]");
        })
        .toBe(true);
      return { el, api };
    }

    it("once its refund gives everything back, says so only in View payments", async () => {
      const api = twoTablesApi();
      const { el } = await openClose(api);
      await press(el);
      await giveBackWhole(el);

      expect(refundDialog(el)).toBeNull();
      expect(location.pathname).not.toContain("/payment");
      expect(tableOrder(el).shadowRoot!.querySelector("[data-refund-outcome]")).toBeNull();
      tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-view-payments]")!.click();
      await flush(el, 5);
      expect(dialog(el)?.balance?.payments.map(({ id }) => id)).toEqual(["pay-1"]);
      const refunded = dialog(el)!.shadowRoot!.querySelectorAll<
        HTMLElementTagNameMap["wt-menu-row"]
      >('[data-payment-refunded="pay-1"] wt-menu-row');
      expect([...refunded].map(({ label, value }) => [label, value])).toEqual([
        ["Refunded to the card", "−" + money("20.00")],
        ["Tip refunded to the card", "−" + money("2.00")],
      ]);
    });

    it("drops its waiting refund's notice once the till's box connection is replaced", async () => {
      const api = twoTablesApi("pending");
      const { el } = await openClose(api);
      await press(el);
      await giveBackWhole(el);
      const outcome = () => tableOrder(el).shadowRoot!.querySelector("[data-refund-outcome]");
      expect(outcome()).not.toBeNull();

      el.api = { ...api } as TillApi;
      await flush(el);

      expect(outcome()).toBeNull();
    });

    it("Back from the payment's refund window leaves Pay, and Give back opens the window again", async () => {
      const { el } = await openClose(twoTablesApi());
      await press(el);
      await closeRefund(el);
      expect(location.pathname).not.toContain("/payment");
      emit(tableOrder(el), "table-give-back", { excess: "20.00" });
      await flush(el, 5);
      expect(refundDialog(el)?.payment.id).toBe("pay-1");
    });

    it("Back from the payment's refund window puts focus on the table's Give back", async () => {
      const { el } = await openClose(twoTablesApi());
      await press(el);
      emit(refundDialog(el)!, "bill-refund-close");

      const giveBack = () => tableOrder(el).shadowRoot!.querySelector("[data-give-back]");
      await expect.poll(giveBack).not.toBeNull();
      await expect.poll(() => tableOrder(el).shadowRoot!.activeElement).toBe(giveBack());
    });

    it("once its refund gives everything back, the other table's Cancel and refund opens that table's refund window", async () => {
      const { el, api } = await refundedThenTable5();
      emit(tableOrder(el), "close-without-paying", { workingOrderId: "wo-5" });
      await flush(el, 5);
      await press(el);

      expect(sentBodies(api)).toHaveLength(2);
      expect(refundDialog(el)?.payment.id).toBe("pay-5");
    });

    it("once its refund gives everything back, the other table's Pay opens", async () => {
      const { el } = await refundedThenTable5();
      tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();

      await expect.poll(() => dialog(el)?.balance?.workingOrderId).toBe("wo-5");
    });
  });

  it("says the bill could not be read when its money cannot be read after the cancel", async () => {
    const api = cancelApi(heldView, balanceOf({ status: "placed", saleId: "sale-7" }), balanceOf());
    vi.mocked(api.getBillBalance).mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await openClose(api);
    await press(el);
    await flush(el, 5);

    expect(sentBodies(api)).toMatchObject([{ ending: "cancel" }]);
    expect(refundDialog(el)).toBeNull();
    await skipGuestBill(el);
    await expect.poll(() => inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.read_failed"));
  });

  describe("the food menu", () => {
    const draftTakes = (el: TillApp) => {
      addWater(el);
      const { editsLocked, lines } = tableOrder(el).draftStore!;
      return { editsLocked, dishes: lines.length };
    };
    const money = { total: "0.00", outstanding: "0.00", overpaid: "20.00", hasPayments: true };

    it("takes no dish once the cancel leaves an unprinted bill waiting", async () => {
      const api = cancelApi(
        { ...heldView, receipt: null },
        balanceOf(),
        unprinted(waiting(tipped)),
      );
      const { el } = await openClose(api);
      expect(tableOrder(el).draftStore!.editsLocked).toBe(false);
      vi.mocked(api.getPartyBills).mockResolvedValue([billOf({ ...money, cancelled: true })]);
      await press(el);
      expect(draftTakes(el)).toEqual({ editsLocked: true, dishes: 0 });
    });

    it("takes no dish when the bill list cannot be read after the cancel, and reopens with nothing unsaved", async () => {
      const api = cancelApi(
        { ...heldView, receipt: null },
        balanceOf(),
        unprinted(waiting(tipped)),
      );
      vi.mocked(api.saveDraft).mockRejectedValue({ code: "tab.not_open", status: 409 });
      const { el } = await openClose(api);
      vi.mocked(api.getPartyBills).mockRejectedValue(new TypeError("Failed to fetch"));
      await press(el);
      expect(refundDialog(el)).not.toBeNull();
      await closeRefund(el);

      expect.soft(draftTakes(el)).toEqual({ editsLocked: true, dishes: 0 });
      tableOrder(el).draftStore!.clear();
      await flush(el, 5);
      expect(api.saveDraft).not.toHaveBeenCalled();

      vi.mocked(api.getPartyBills).mockResolvedValue([billOf({ ...money, cancelled: true })]);
      emit(tableOrder(el), "back-to-floor");
      await waitForTableExit(el);
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await expect.poll(() => tableOrder(el)?.draftStore?.editsLocked).toBe(true);
      await flush(el, 5);
      expect(tableOrder(el).retainedDraft).toBeNull();
    });

    it("takes a dish on the bill that replaces a cancelled one once its money is back", async () => {
      const ended = {
        ...unprinted(waiting(allBack, { received: "0.00", tips: "0.00" })),
        status: "abandoned" as const,
      };
      delete ended.cancelled;
      const api = cancelApi(
        { ...heldView, receipt: null },
        balanceOf(),
        unprinted(waiting(tipped)),
      );
      const { el } = await openClose(api);
      vi.mocked(api.getPartyBills).mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await press(el);
      expect(tableOrder(el).draftStore!.editsLocked).toBe(true);
      takesRefund(api, appliedBack, unprinted(onlyTipLeft));
      takesRefund(api, tipBack, ended);
      await giveBack(el, "bill");
      await flush(el, 5);
      expect(tableOrder(el).draftStore!.editsLocked).toBe(true);
      vi.mocked(api.getPartyBills).mockResolvedValue([
        billOf({ ...money, overpaid: "0.00", status: "abandoned" }),
        billOf({ workingOrderId: "wo-5", billNumber: 2, total: "0.00", outstanding: "0.00" }),
      ]);
      await giveBack(el);
      await flush(el, 5);
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      await expect.poll(() => tableOrder(el).draftStore).not.toBeNull();
      expect(draftTakes(el)).toEqual({ editsLocked: false, dishes: 1 });
      expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
      expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-gone]"))).toBe(
        "Bill 1 is no longer at this table. Now showing Bill 2.",
      );
    });

    it("takes a dish on the table's other bill before its own balance is read", async () => {
      const api = cancelApi(
        { ...heldView, receipt: null },
        balanceOf(),
        unprinted(waiting(tipped)),
      );
      const other = billOf({ workingOrderId: "wo-5", billNumber: 2, hasPayments: true });
      vi.mocked(api.getPartyBills).mockResolvedValue([billOf({ hasPayments: true }), other]);
      const { el } = await openClose(api);
      vi.mocked(api.getPartyBills).mockResolvedValue([
        billOf({ ...money, cancelled: true }),
        other,
      ]);
      await press(el);
      const read = vi.mocked(api.getBillBalance).getMockImplementation()!;
      vi.mocked(api.getBillBalance).mockImplementation((billId, ...rest) =>
        billId === "wo-5" ? new Promise(() => {}) : read(billId, ...rest),
      );
      emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-5" });
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      await expect.poll(() => tableOrder(el).draftStore).not.toBeNull();
      await flush(el, 5);
      expect(draftTakes(el)).toEqual({ editsLocked: false, dishes: 1 });
    });

    it("takes a dish on an open bill whose balance shows the payments it holds", async () => {
      const balance = balanceOf({ received: "20.00", payments: [tipped] });
      const api = closeApi({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ hasPayments: true })]),
        getBillBalance: vi.fn().mockResolvedValue(balance),
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el);
      expect(tableOrder(el).billBalance).toEqual(balance);
      vi.mocked(api.getPartyBills).mockClear();
      document.dispatchEvent(new Event("visibilitychange"));
      await flush(el, 5);
      expect(api.getPartyBills).toHaveBeenCalled();
      expect(draftTakes(el)).toEqual({ editsLocked: false, dishes: 1 });
    });

    it.each([
      ["no dish on a waiting bill", { cancelled: true } as const, { editsLocked: true, dishes: 0 }],
      ["a dish on an open bill holding payments", {}, { editsLocked: false, dishes: 1 }],
    ])("takes %s whose balance cannot be read", async (_, over, taken) => {
      const api = closeApi({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ ...money, ...over })]),
        getBillBalance: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el);
      expect(draftTakes(el)).toEqual(taken);
    });
  });

  it("takes a saved dish the cancel discarded off the screen at once", async () => {
    const api = cancelApi({ ...heldView, receipt: null }, balanceOf(), unprinted(waiting(tipped)));
    const close = vi.mocked(api.closeWithoutPaying).getMockImplementation()!;
    vi.mocked(api.closeWithoutPaying).mockImplementation(async (...args) => {
      drafts.drafts = [];
      return close(...args);
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    addWater(el);
    await expect.poll(() => drafts.drafts).toHaveLength(1);
    await flush(el, 6);
    emit(tableOrder(el), "close-without-paying", { workingOrderId: "wo-4" });
    await flush(el, 5);
    await press(el);
    expect(refundDialog(el)).not.toBeNull();
    expect(tableOrder(el).draftStore!.lines).toEqual([]);
  });

  describe("while a read of the bill's saved dishes sent before the cancel is still out", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("takes the discarded dish off the screen at once, and keeps it off when that read answers", async () => {
      const api = cancelApi(
        { ...heldView, receipt: null },
        balanceOf(),
        unprinted(waiting(tipped)),
      );
      const close = vi.mocked(api.closeWithoutPaying).getMockImplementation()!;
      vi.mocked(api.closeWithoutPaying).mockImplementation(async (...args) => {
        drafts.drafts = [];
        return close(...args);
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el);
      addWater(el);
      await expect.poll(() => drafts.drafts).toHaveLength(1);
      await flush(el, 6);
      emit(tableOrder(el), "close-without-paying", { workingOrderId: "wo-4" });
      await flush(el, 5);

      const list = drafts.listDrafts.getMockImplementation()!;
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      drafts.listDrafts.mockImplementationOnce(async (partyId) => {
        const before = await list(partyId);
        await held;
        return before;
      });
      const reads = drafts.listDrafts.mock.calls.length;
      await vi.advanceTimersByTimeAsync(15_000);
      expect(drafts.listDrafts).toHaveBeenCalledTimes(reads + 1);

      await press(el);
      expect(refundDialog(el)).not.toBeNull();
      expect(tableOrder(el).draftStore!.lines).toEqual([]);

      release();
      await flush(el, 6);

      expect(tableOrder(el).draftStore!.lines).toEqual([]);
    });
  });

  it("shows the bill's dishes when staff leave it and come back before its money is read again", async () => {
    const api = cancelApi({ ...heldView, receipt: null }, balanceOf(), unprinted(waiting(tipped)));
    const bills = [billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })];
    vi.mocked(api.getPartyBills).mockResolvedValue(bills);
    const { el } = await openClose(api);
    let answerBills!: () => void;
    const billsHeld = new Promise<void>((resolve) => (answerBills = resolve));
    vi.mocked(api.getPartyBills).mockImplementation(() => billsHeld.then(() => bills));
    await press(el);
    emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-5" });
    await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
    await expect.poll(() => tableOrder(el).draftStore).not.toBeNull();

    const list = drafts.listDrafts.getMockImplementation()!;
    let answerFirstRead!: () => void;
    const firstReadHeld = new Promise<void>((resolve) => (answerFirstRead = resolve));
    const reads = drafts.listDrafts.mock.calls.length;
    drafts.listDrafts.mockImplementationOnce(async (partyId) => {
      const answer = await list(partyId);
      await firstReadHeld;
      return answer;
    });
    emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-4" });
    await expect.poll(() => drafts.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(tableOrder(el).orderId).toBe("wo-4");
    expect(tableOrder(el).draftStore).toBeNull();
    answerBills();
    await expect.poll(() => refundDialog(el)).not.toBeNull();

    answerFirstRead();
    await flush(el, 6);

    expect(tableOrder(el).draftStore).not.toBeNull();
    expect(appText(el)).not.toContain(t("table.draft_read_failed"));
  });

  it.each([
    ["tab.not_open", "That bill is no longer open."],
    ["bill.other_party", "That bill belongs to other guests"],
  ])(
    "says why a dish added to the unprinted bill that still waits was refused %s",
    async (code, sentence) => {
      const balance = unprinted(waiting(tipped));
      const api = cancelApi(heldView, balance, balance);
      vi.mocked(api.saveDraft).mockRejectedValue({ code, status: 409 });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el);
      addWater(el);
      await expect.poll(() => appText(el)).toContain(sentence);
      expect(tableOrder(el).draftStore!.lines).toHaveLength(1);
    },
  );

  it("closes to the table with no refund window when it holds nothing", async () => {
    const api = cancelApi(
      { ...heldView, payments: [], paid: "0.00", tips: "0.00" },
      balanceOf({ status: "placed", saleId: "sale-7" }),
      waiting(tipped, { received: "0.00", overpaid: "0.00", tips: "0.00", payments: [] }),
    );
    const { el } = await openClose(api);
    await press(el);
    await flush(el, 5);

    expect(sentBodies(api)).toMatchObject([{ ending: "cancel" }]);
    expect(screen(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
    expect(refundDialog(el)).toBeNull();
    expect(dialog(el)).toBeNull();
  });
});
