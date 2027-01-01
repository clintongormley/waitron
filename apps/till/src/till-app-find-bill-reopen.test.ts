import { cashField, openFoundCash, pressCashKeys } from "../test/cash-pay.js";
import { appRefusal, expectRefusal } from "../test/order-refusal.js";
import { openDialogs, pressBack, pageEntry, settledAt } from "../test/window-back.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  balanceOf,
  billOf,
  cardPaymentOf,
  inDialog,
  line,
  paymentOf,
  dialog,
  emit,
  floor,
  flush,
  heldTable,
  invoiceOf,
  lock,
  offers,
  openTable,
  openCollectionPay,
  resetBillPayDrafts,
  shell,
  stubApi,
  tableOrder,
  text,
  till,
} from "../test/bill-pay-app.js";
import { counter, defaultMenu, fixtureOffers, tenderPay } from "../test/till-app-fixture.js";
import { formatMoney } from "@waitron/shared";
import type { HeldOrderSummary } from "./api/orders-api.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import {
  billOptions,
  billRow,
  listPage,
  openPage,
  transactionRow,
} from "../test/find-bill-fixtures.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, fill, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApp } from "./till-app.js";
import type { TableState } from "./api/floor-api.js";
import type { CapabilityFlag } from "./layout.js";
import "./till-app.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const left = {
  ...billRow({
    workingOrderId: "wo-9",
    partyId: "party-9",
    orderStatus: "placed",
    collectionStatus: "left_without_paying",
    invoiceNumber: "S/101",
    saleId: "s-101",
    state: "unpaid",
    paid: "0.00",
    stillOwed: "52.00",
    total: "52.00",
  }),
  edit: null,
  close: null,
  partyClosed: true as const,
};

const free = (id: string, label: string): TableState => ({
  ...heldTable(),
  id,
  label,
  shortName: label,
  state: "free",
  condition: "free",
  hasOpenTab: false,
  party: null,
});

const root = (el: TillApp) => el.shadowRoot!;
const collection = (el: TillApp) =>
  root(el).querySelector("till-find-bill-dialog")?.shadowRoot ?? null;
const question = (el: TillApp) => root(el).querySelector("till-cancel-credit-dialog");
const questionRoot = (el: TillApp) => question(el)!.shadowRoot!;

const takesOrders = [...till.capabilities, "take-orders"] as CapabilityFlag[];

/** Opens the left-unpaid bill in Find a bill's collection window. */
async function openLeftBill(over: Record<string, unknown> = {}, shown = "[data-reopen-bill]") {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities: takesOrders }),
    getFindBill: vi.fn().mockResolvedValue(left),
    getBillBalance: vi.fn().mockResolvedValue(
      balanceOf({
        workingOrderId: left.workingOrderId,
        status: "placed",
        total: left.total,
        outstanding: left.stillOwed,
      }),
    ),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listBills: vi.fn().mockResolvedValue(listPage([left])),
    splitAfterPrint: vi.fn().mockResolvedValue({ billId: "wo-10", correctiveNumber: "R/5" }),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(root(el).querySelector("till-find-bill-screen")!, "find-bill-open", { row: left });
  await vi.waitFor(() => expect(collection(el)?.querySelector(shown)).toBeTruthy());
  return { el, api };
}

async function changeStaffDuringReopen(el: TillApp) {
  const step = await pageEntry(/\/payment\/pay\/window\/1$/);
  await pressBack(el);
  await settledAt(step.index, step.pathname);
  expect(question(el)?.busy).toBe(true);
  expect(collection(el)).toBeTruthy();
  emit(shell(el), "logout");
  await expect.poll(() => lock(el)).toBeTruthy();
  expect(root(el).querySelector("till-find-bill-dialog")).toBeNull();
  emit(lock(el), "logged-in", {
    personId: "p2",
    displayName: "Bea",
    permissions: ["payment.take"],
  });
  await expect.poll(() => shell(el)).toBeTruthy();
  emit(shell(el), "find-bill");
  await expect.poll(() => root(el).querySelector("till-find-bill-screen")).toBeTruthy();
}

async function pressTile(el: TillApp) {
  collection(el)!.querySelector<HTMLElement>("[data-reopen-bill]")!.click();
  await vi.waitFor(() => expect(collection(el)!.querySelector("[data-target]")).toBeTruthy());
}

async function tapTable(el: TillApp, id: string) {
  collection(el)!.querySelector<HTMLElement>(`[data-target="${id}"]`)!.click();
  await vi.waitFor(() => expect(question(el)).toBeTruthy());
  await question(el)!.updateComplete;
}

describe("Reopen bill from Find a bill", () => {
  it("is not offered on a till that takes payments but not orders, which the server refuses", async () => {
    const { el } = await openLeftBill(
      { getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["take-cash"] }) },
      "[data-pay]",
    );

    expect(collection(el)!.querySelector("[data-reopen-bill]")).toBeNull();
  });

  it("reads the floor afresh, and a tapped table asks first, naming it; Keep the bill leaves the tables", async () => {
    const tables = vi.fn().mockResolvedValue([heldTable(), free("t2", "2")]);
    const { el, api } = await openLeftBill({ getTablesState: tables });
    const reads = tables.mock.calls.length;

    await pressTile(el);

    expect(tables.mock.calls.length).toBeGreaterThan(reads);
    await tapTable(el, "t2");
    expect(
      questionRoot(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!.heading,
    ).toBe("Reopen bill at 2");
    expect(api.splitAfterPrint).not.toHaveBeenCalled();

    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-close]")!.click();
    await vi.waitFor(() => expect(question(el)).toBeNull());
    expect(collection(el)!.querySelector('[data-target="t2"]')).toBeTruthy();
  });

  it("names a full invoice's customer in the question, as the bill menu's Reopen bill does", async () => {
    const invoiced = {
      ...left,
      invoiceType: "F1" as const,
      recipient: { taxId: "B76543210", legalName: "Acme SL" },
    };
    const { el } = await openLeftBill({
      getFindBill: vi.fn().mockResolvedValue(invoiced),
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
    });
    await pressTile(el);
    await tapTable(el, "t2");

    expect(question(el)!.customer).toBe("Acme SL");
    expect(questionRoot(el).textContent).toContain(
      fill(t("split.scope_full"), { customer: "Acme SL" }),
    );
    expect(questionRoot(el).textContent).not.toContain(t("split.scope"));
  });

  it("names the customer a receipt was made a full invoice for, as the bill menu's Reopen bill does", async () => {
    const reissued = { ...left, reissued: true as const, latestCustomer: "Acme SL" };
    const { el } = await openLeftBill({
      getFindBill: vi.fn().mockResolvedValue(reissued),
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
    });
    await pressTile(el);
    await tapTable(el, "t2");

    expect(question(el)!.customer).toBe("Acme SL");
    expect(questionRoot(el).textContent).toContain(
      fill(t("split.scope_full"), { customer: "Acme SL" }),
    );
  });

  it("names the customer a full invoice was moved to, not the one the bill chose", async () => {
    const moved = {
      ...left,
      invoiceType: "F1" as const,
      recipient: { taxId: "B12345674", legalName: "Harbour Foods SL" },
      reissued: true as const,
      latestCustomer: "Lighthouse Supplies SA",
    };
    const { el } = await openLeftBill({
      getFindBill: vi.fn().mockResolvedValue(moved),
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
    });
    await pressTile(el);
    await tapTable(el, "t2");

    expect(question(el)!.customer).toBe("Lighthouse Supplies SA");
  });

  it("files at once with the table and who was read seated there, then opens that table", async () => {
    const seated = heldTable({ id: "v7", revision: 6 });
    const edit = { billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null };
    const { el, api } = await openLeftBill({
      getTablesState: vi.fn().mockResolvedValue([seated]),
      listDrafts: vi.fn().mockResolvedValue({ drafts: [], billEdits: [edit] }),
    });
    await pressTile(el);
    await tapTable(el, "t4");

    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

    await vi.waitFor(() => expect(api.splitAfterPrint).toHaveBeenCalled());
    expect(vi.mocked(api.splitAfterPrint).mock.calls[0]![0]).toBe("wo-9");
    expect(vi.mocked(api.splitAfterPrint).mock.calls[0]![1]).toMatchObject({
      to: { tableId: "t4" },
      revisions: { otherPartyId: "v7", expectedOtherPartyRevision: 6, expectedEdits: [edit] },
    });
    await vi.waitFor(() => expect(root(el).querySelector("till-find-bill-dialog")).toBeNull());
    await vi.waitFor(() => expect(question(el)).toBeNull());
    await vi.waitFor(() =>
      expect(root(el).querySelector("till-table-order-screen")?.hasAttribute("hidden")).toBe(false),
    );
    expect((el as unknown as { activeTableId?: string }).activeTableId).toBe("t4");
  });

  it("lists The counter first; it asks first naming the counter, files to the till's counter, then opens the bill on the Counter as Find a bill opens an unfinished Counter order", async () => {
    const reopened = billRow({ workingOrderId: "wo-10", orderStatus: "open", state: "unpaid" });
    const getFindBill = vi.fn((id: string) => Promise.resolve(id === "wo-9" ? left : reopened));
    const { el, api } = await openLeftBill({
      getFindBill,
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
      retrieveWorkingOrder: vi.fn(async (id: string) => ({
        zoneId: null,
        id,
        orderNumber: 5,
        label: "2",
        revision: 0,
        expectedEdit: null,
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
        lines: [],
      })),
    });
    await pressTile(el);
    expect(
      [...collection(el)!.querySelectorAll<HTMLElement & { label: string }>("[data-target]")].map(
        (row) => row.label,
      ),
    ).toEqual(["The counter", "2"]);
    await tapTable(el, "counter");
    expect(
      questionRoot(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!.heading,
    ).toBe("Reopen bill at the counter");

    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

    await vi.waitFor(() => expect(api.splitAfterPrint).toHaveBeenCalled());
    const counterZone = (el as unknown as { counterServiceZoneId: string }).counterServiceZoneId;
    expect(counterZone).not.toBe("");
    const sent = vi.mocked(api.splitAfterPrint).mock.calls[0]![1]!;
    expect(sent.to).toEqual({ counter: { zoneId: counterZone } });
    expect(sent.revisions).toEqual({ expectedEdits: [] });
    await vi.waitFor(() =>
      expect(api.retrieveWorkingOrder).toHaveBeenCalledWith("wo-10", expect.anything()),
    );
    expect(getFindBill).toHaveBeenLastCalledWith("wo-10", expect.anything());
    await vi.waitFor(() => expect(root(el).querySelector("till-find-bill-screen")).toBeNull());
    expect(root(el).querySelector("till-find-bill-dialog")).toBeNull();
  });

  it("shows the receipt of a bill reopened at the counter that its payments already cover", async () => {
    const getFindBill = vi.fn((id: string) =>
      id === "wo-9"
        ? Promise.resolve(left)
        : Promise.reject({ code: "working_order.not_found", status: 404 }),
    );
    const { el, api } = await openLeftBill({
      getFindBill,
      getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("6.00")),
      splitAfterPrint: vi.fn().mockResolvedValue({
        billId: "wo-10",
        correctiveNumber: "R/5",
        invoice: invoiceOf("6.00"),
      }),
    });
    await pressTile(el);
    await tapTable(el, "counter");
    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

    await vi.waitFor(() =>
      expect(api.getFiledTicket).toHaveBeenCalledWith("wo-10", { receiptPreview: true }),
    );
    await vi.waitFor(() =>
      expect(root(el).querySelector("till-ticket-view")).toMatchObject({
        result: { total: "6.00" },
      }),
    );
    expect(getFindBill).not.toHaveBeenCalledWith("wo-10", expect.anything());
    expect(appRefusal(el)).toBeNull();
    const receipt = await pageEntry(/\/view\/find-bill\/document\/open$/);
    emit(shell(el), "open-problem-report", { opener: shell(el) });
    await expect.poll(() => openDialogs()).toHaveLength(1);
    await settledAt(receipt.index + 1, receipt.pathname + "/window/1");
    await pressBack(el);
    await settledAt(receipt.index, receipt.pathname);
    expect(openDialogs()).toEqual([]);
    expect(root(el).querySelector("till-ticket-view")).toBeTruthy();
    await pressBack(el);
    await settledAt(receipt.index - 1, receipt.pathname.split("/document/")[0]!);
    expect(root(el).querySelector("till-find-bill-screen")).toBeTruthy();
    expect(root(el).querySelector("till-ticket-view")).toBeNull();
    await pressBack(el);
    await expect.poll(() => tableOrder(el)).toBeTruthy();
  });

  it("Back from cash typed on Find a bill's Pay returns to Pay's choices without asking; the next Back closes Pay and keeps the bill's window, and the third shows Find a bill", async () => {
    const { el } = await openLeftBill();
    const parent = await pageEntry(/\/payment\/pay$/);
    const pay = await openFoundCash(root(el).querySelector("till-find-bill-dialog")!);
    await settledAt(parent.index + 1, parent.pathname + "/window/1");
    await pressCashKeys(pay, ["4"]);
    expect(cashField(pay)!.value).not.toBe("");
    await pressBack(el);
    await expect.poll(() => cashField(pay)).toBeNull();
    await settledAt(parent.index + 1, parent.pathname + "/window/1");
    expect(root(el).querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(dialog(el)?.shadowRoot!.querySelector("[data-quiet-pay-cash]")).toBeTruthy();
    await pressBack(el);
    await settledAt(parent.index, parent.pathname);
    await expect.poll(() => dialog(el)).toBeNull();
    expect(collection(el)?.querySelector("[data-reopen-bill]")).toBeTruthy();
    await pressBack(el);
    await settledAt(parent.index - 1, parent.pathname.split("/payment/")[0]!);
    expect(collection(el)).toBeFalsy();
  });

  it("Back closes Find a bill's Pay and keeps the bill's window, and the next Back shows Find a bill", async () => {
    const { el } = await openLeftBill();
    const parent = await pageEntry(/\/payment\/pay$/);
    await openCollectionPay(el);
    await settledAt(parent.index + 1, parent.pathname + "/window/1");
    await pressBack(el);
    await settledAt(parent.index, parent.pathname);
    await expect.poll(() => dialog(el)).toBeNull();
    expect(collection(el)?.querySelector("[data-reopen-bill]")).toBeTruthy();
    await pressBack(el);
    await settledAt(parent.index - 1, parent.pathname.split("/payment/")[0]!);
    expect(collection(el)).toBeFalsy();
  });

  it("a bill reopened at the counter and left to pay, then not found, says so and shows no receipt", async () => {
    const getFindBill = vi.fn((id: string) =>
      id === "wo-9"
        ? Promise.resolve(left)
        : Promise.reject({ code: "working_order.not_found", status: 404 }),
    );
    const { el, api } = await openLeftBill({ getFindBill, getFiledTicket: vi.fn() });
    await pressTile(el);
    await tapTable(el, "counter");
    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

    await vi.waitFor(() => expect(getFindBill).toHaveBeenCalledWith("wo-10", expect.anything()));
    await expectRefusal(el, t("held.stale"));
    expect(appRefusal(el)?.getAttribute("role")).toBe("alert");
    expect(api.getFiledTicket).not.toHaveBeenCalled();
    expect(root(el).querySelector("till-ticket-view")).toBeNull();
  });

  it("a reopen answered after sign-out leaves the till where it is", async () => {
    let answer!: (value: { billId: string; correctiveNumber: string }) => void;
    const { el, api } = await openLeftBill({
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
      splitAfterPrint: vi.fn(() => new Promise((done) => (answer = done))),
    });
    await pressTile(el);
    await tapTable(el, "t2");
    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();
    await vi.waitFor(() => expect(api.splitAfterPrint).toHaveBeenCalled());

    await changeStaffDuringReopen(el);
    const pushes = vi.spyOn(history, "pushState");
    const tableId = (el as unknown as { activeTableId?: string }).activeTableId;
    answer({ billId: "wo-10", correctiveNumber: "R/5" });
    await flush(el);
    await new Promise((done) => setTimeout(done, 50));
    await flush(el);

    expect((el as unknown as { activeTableId?: string }).activeTableId).toBe(tableId);
    expect(tableId).not.toBe("t2");
    expect(root(el).querySelector("till-find-bill-screen")).toBeTruthy();
    expect(pushes).not.toHaveBeenCalled();
    expect(question(el)).toBeNull();
    pushes.mockRestore();
  });

  it("on a clash closes the question and shows the red line; the tile then reads the floor again and asks nothing", async () => {
    const tables = vi.fn().mockResolvedValue([heldTable(), free("t2", "2")]);
    const { el } = await openLeftBill({
      getTablesState: tables,
      splitAfterPrint: vi.fn().mockRejectedValue({ code: "party.out_of_date", status: 409 }),
    });
    await pressTile(el);
    await tapTable(el, "t2");

    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

    await vi.waitFor(() => expect(question(el)).toBeNull());
    await vi.waitFor(() =>
      expect(
        collection(el)!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error,
      ).toBe(codeMessage("party.out_of_date")),
    );
    expect(collection(el)!.querySelector("[data-target]")).toBeNull();

    const reads = tables.mock.calls.length;
    await pressTile(el);
    expect(tables.mock.calls.length).toBeGreaterThan(reads);
    expect(question(el)).toBeNull();
  });
});

describe("Reopen bill from Find a bill, on a bill holding money", () => {
  // The plan's worked example as the server reads it: Grill for two 72.00, deposit A/1 20.00 taken
  // off by receipt S/101 (52.00), left unpaid, its party closed.
  const deposit = {
    ...left,
    ...billRow({
      workingOrderId: "wo-9",
      partyId: "party-9",
      orderStatus: "placed",
      collectionStatus: "left_without_paying",
      invoiceNumber: "S/101",
      saleId: "s-101",
      state: "part-paid",
      total: "72.00",
      paid: "20.00",
      stillOwed: "52.00",
    }),
    edit: {
      billId: "wo-9",
      editorId: null,
      editorName: null,
      editorVersion: 4,
      draftId: null,
      draftRevision: null,
    },
    close: {
      revision: 3,
      total: "52.00",
      invoiceType: "F2" as const,
      recipient: null,
      receiptLanguage: "en",
    },
  };

  it.each([
    ["a deposit taken off, which Defer payment closes", deposit, true],
    [
      "a part payment, which Defer payment refuses, so the read has no close",
      { ...deposit, close: null },
      false,
    ],
  ])("offers Reopen bill on a left-unpaid bill with %s", async (_, read, defers) => {
    const { el } = await openLeftBill({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [...takesOrders, "close-deferred"],
      }),
      getFindBill: vi.fn().mockResolvedValue(read),
    });

    expect(collection(el)!.querySelector("[data-reopen-bill]")).toBeTruthy();
    expect(collection(el)!.querySelector("[data-pay]")!.textContent).toContain("52.00");
    expect(Boolean(collection(el)!.querySelector("[data-close-deferred]"))).toBe(defers);
  });
});

describe("Reopen bill from Find a bill opened on the floor", () => {
  async function fromFloor(over: Record<string, unknown>, smallScreen = false) {
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: takesOrders }),
      getFindBill: vi.fn().mockResolvedValue(left),
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listBills: vi.fn().mockResolvedValue(listPage([left])),
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
      splitAfterPrint: vi.fn().mockResolvedValue({ billId: "wo-10", correctiveNumber: "R/5" }),
      ...over,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen });
    await flush(el);
    emit(lock(el), "logged-in", {
      personId: "p1",
      displayName: "Ana",
      permissions: ["payment.take"],
    });
    await flush(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(floor(el)).toBeTruthy();
    emit(shell(el), "find-bill");
    await flush(el);
    emit(root(el).querySelector("till-find-bill-screen")!, "find-bill-open", { row: left });
    await vi.waitFor(() =>
      expect(collection(el)?.querySelector("[data-reopen-bill]")).toBeTruthy(),
    );
    await pressTile(el);
    return { el, api };
  }

  it("opens the chosen table with the reopened bill", async () => {
    const { el } = await fromFloor({});
    await tapTable(el, "t2");

    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

    await vi.waitFor(() => expect(tableOrder(el)?.hasAttribute("hidden")).toBe(false));
    expect((el as unknown as { activeTableId?: string }).activeTableId).toBe("t2");
    expect(root(el).querySelector("till-find-bill-dialog")).toBeNull();
  });

  it("opens the reopened bill on the Counter", async () => {
    const reopened = billRow({ workingOrderId: "wo-10", orderStatus: "open", state: "unpaid" });
    const { el } = await fromFloor({
      getFindBill: vi.fn((id: string) => Promise.resolve(id === "wo-9" ? left : reopened)),
      retrieveWorkingOrder: vi.fn(async (id: string) => ({
        zoneId: null,
        id,
        orderNumber: 5,
        label: "2",
        revision: 0,
        expectedEdit: null,
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
        lines: [],
      })),
    });
    await tapTable(el, "counter");

    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

    await vi.waitFor(() => expect(counter(el)?.store.id).toBe("wo-10"));
    expect(floor(el)).toBeNull();
    expect(root(el).querySelector("till-find-bill-screen")).toBeNull();
    expect(root(el).querySelector("till-find-bill-dialog")).toBeNull();
  });

  // A1914's worked example after the till's own flow: 72.00 served, 20.00 paid in cash on its own
  // receipt, left unpaid. The reopened bill carries the 20.00, so Find a bill's read of it is part-paid.
  const paidLeft = {
    ...left,
    ...billRow({
      workingOrderId: "wo-9",
      partyId: "party-9",
      orderStatus: "placed",
      collectionStatus: "left_without_paying",
      invoiceNumber: "S/101",
      saleId: "s-101",
      state: "part-paid",
      total: "72.00",
      paid: "20.00",
      stillOwed: "52.00",
    }),
  };
  const paidReopened = billRow({
    workingOrderId: "wo-10",
    orderStatus: "open",
    state: "part-paid",
    total: "72.00",
    paid: "20.00",
    stillOwed: "52.00",
  });

  /** The reads of the left-unpaid bill `source` and the bill it reopens as, on the Counter. */
  const reopenedOnCounter = (source: typeof left, reopened: ReturnType<typeof billRow>) => ({
    getFindBill: vi.fn((id: string) => Promise.resolve(id === "wo-9" ? source : reopened)),
    listBills: vi.fn().mockResolvedValue(listPage([source])),
    retrieveWorkingOrder: vi.fn(async (id: string) => ({
      zoneId: null,
      id,
      orderNumber: 5,
      label: "2",
      revision: 0,
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      lines: [],
      discounts: [],
    })),
  });

  async function confirmCounterShowsReopened(el: TillApp) {
    await tapTable(el, "counter");

    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

    await vi.waitFor(() => expect(counter(el)?.store.id).toBe("wo-10"));
    await new Promise((done) => setTimeout(done, 50));
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(floor(el)).toBeNull();
    expect(counter(el)?.store.id).toBe("wo-10");
    expect(root(el).querySelector("till-find-bill-screen")).toBeNull();
    expect(root(el).querySelector("till-find-bill-dialog")).toBeNull();
  }

  it("opens a reopened bill that carries a payment on the Counter, with no pay window", async () => {
    const { el } = await fromFloor(reopenedOnCounter(paidLeft, paidReopened));
    await confirmCounterShowsReopened(el);
  });

  it.each([
    [
      "nothing paid",
      left,
      billRow({ workingOrderId: "wo-10", orderStatus: "open", state: "unpaid" }),
    ],
    ["a payment", paidLeft, paidReopened],
  ] as const)(
    "on a phone whose Counter is permitted, opens a reopened bill with %s on the Counter, with no pay window",
    async (_, source, reopened) => {
      const { el } = await fromFloor(
        {
          getTill: vi
            .fn()
            .mockResolvedValue({ ...till, formFactor: "pos", capabilities: takesOrders }),
          getDeviceIdentity: vi
            .fn()
            .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
          getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(["z1"], ["room"], null)),
          ...reopenedOnCounter(source, reopened),
        },
        true,
      );
      await confirmCounterShowsReopened(el);
    },
  );

  describe("a reopened bill with 20.00 paid on 72.00 opens on the Counter as the Counter's own list opens it", () => {
    const grill = {
      id: "grill",
      menuItemId: "menu-item-grill-0",
      name: "Grill for two",
      pricingUnit: "each" as const,
      unitPrice: "36.00",
      category: null,
      allergens: null,
      menuId: "cat-default",
      menuName: "Carta",
    };
    const grillOffers = {
      ...fixtureOffers({ menus: [defaultMenu], products: [grill] }),
      context: offers.context,
    };
    const reopenedSummary: HeldOrderSummary = {
      zoneId: null,
      items: [],
      id: "wo-10",
      orderNumber: 5,
      label: "2",
      counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 0 },
      total: "72.00",
      outstanding: "52.00",
      hasPayments: true,
      partyId: null,
      billNumber: null,
      billName: null,
      openedAt: "2026-12-08T10:00:00.000Z",
      signals: [],
    };
    const phone = {
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos", capabilities: takesOrders }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(["z1"], ["room"], null)),
    };

    /** The server's held list gains the reopened bill only once the reopen is filed. */
    function reads(device: Record<string, unknown>, filed = false) {
      return {
        ...device,
        ...reopenedOnCounter(paidLeft, paidReopened),
        listDefaultZoneOffers: vi.fn().mockResolvedValue(grillOffers),
        listZoneOffers: vi.fn().mockResolvedValue(grillOffers),
        splitAfterPrint: vi.fn(async () => {
          filed = true;
          return { billId: "wo-10", correctiveNumber: "R/5" };
        }),
        listWorkingOrders: vi.fn(async () => (filed ? [reopenedSummary] : [])),
        getBillBalance: vi.fn(async (id: string) =>
          balanceOf({
            workingOrderId: id,
            total: "72.00",
            received: "20.00",
            outstanding: "52.00",
          }),
        ),
        retrieveWorkingOrder: vi.fn(async (id: string) => ({
          zoneId: null,
          id,
          orderNumber: 5,
          label: "2",
          revision: 0,
          expectedEdit: null,
          kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
          lines: [{ menuItemId: "menu-item-grill-0", productId: "grill", quantity: "2.000" }],
        })),
      };
    }

    const payLabel = (el: TillApp) =>
      text(tenderPay(el).shadowRoot!.querySelector("[data-counter-pay]"));
    const notice = (el: TillApp) => text(root(el).querySelector<HTMLElement>('[role="alert"]'));
    async function expectAsFromList(el: TillApp) {
      await vi.waitFor(() => expect(counter(el)?.store.id).toBe("wo-10"));
      await vi.waitFor(() => expect(payLabel(el)).toContain(formatMoney("52.00", currentLocale())));
      expect(payLabel(el)).not.toContain(formatMoney("72.00", currentLocale()));
      expect(notice(el)).toBe("");
      expect(root(el).textContent).not.toContain(t("bill.pay_with_bill_payments"));
      const totals = () => counter(el)!.shadowRoot!.querySelector("[data-bill-totals]");
      await vi.waitFor(() =>
        expect(text(totals()?.querySelector<HTMLElement>("[data-last]") ?? null)).toContain(
          formatMoney("52.00", currentLocale()),
        ),
      );
      expect(text(totals()!.querySelector<HTMLElement>("[data-last]"))).toContain(
        t("bill_pay.outstanding"),
      );
      expect(text(totals()!.querySelector<HTMLElement>("[data-bill-received]"))).toContain(
        formatMoney("20.00", currentLocale()),
      );
      const order = counter(el)!;
      expect(order.shadowRoot!.querySelector("section.sale-grid")?.getAttribute("aria-label")).toBe(
        "z1",
      );

      order.backToCounter();

      await vi.waitFor(() =>
        expect(counter(el)!.shadowRoot!.querySelector("till-counter-floor")).toBeTruthy(),
      );
    }

    const devices = [
      ["a till", {}, false],
      ["a phone whose Counter is permitted", phone, true],
    ] as const;

    it.each(devices)(
      "on %s, opened from the Counter's list of orders",
      async (_, device, small) => {
        const api = stubApi(reads(device, true));
        const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: small });
        await flush(el);
        emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
        await flush(el);
        emit(shell(el), "screen-select", { screen: "counter", counterFloor: true });
        await vi.waitFor(() =>
          expect(counter(el)?.heldOrders.map(({ id }) => id)).toEqual(["wo-10"]),
        );

        emit(counter(el)!, "retrieve-order", { id: "wo-10" });

        await expectAsFromList(el);
      },
    );

    it.each(devices)(
      "on %s, reopened to the counter from Find a bill",
      async (_, device, small) => {
        const { el } = await fromFloor(reads(device), small);
        await tapTable(el, "counter");

        questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

        await expectAsFromList(el);
      },
    );

    it("on a till, reopened to the counter while a newer read of the Counter's list overtakes the reopen's own", async () => {
      const answers: { resolve: (rows: HeldOrderSummary[]) => void }[] = [];
      let filed = false;
      const device = reads({});
      const { el } = await fromFloor({
        ...device,
        splitAfterPrint: vi.fn(async () => {
          filed = true;
          return { billId: "wo-10", correctiveNumber: "R/5" };
        }),
        listWorkingOrders: vi.fn(() => {
          // The Counter's list fails before the reopen, so its retry can start a newer read.
          if (!filed) return Promise.reject(new Error("offline"));
          if (answers.length === 2) return Promise.resolve([reopenedSummary]);
          return new Promise<HeldOrderSummary[]>((resolve) => answers.push({ resolve }));
        }),
      });
      await vi.waitFor(() =>
        expect(
          root(el).querySelector("[data-refresh-notice=held] [data-refresh-retry]"),
        ).toBeTruthy(),
      );
      await tapTable(el, "counter");

      questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      root(el)
        .querySelector<HTMLElement>("[data-refresh-notice=held] [data-refresh-retry]")!
        .click();
      await vi.waitFor(() => expect(answers).toHaveLength(2));
      answers[0]!.resolve([reopenedSummary]);

      await vi.waitFor(() => expect(counter(el)?.store.id).toBe("wo-10"));
      await flush(el);
      expect(payLabel(el)).toContain(formatMoney("52.00", currentLocale()));
      expect(notice(el)).toBe("");
      answers[1]!.resolve([reopenedSummary]);
      await expectAsFromList(el);
    });
  });

  it("on a phone whose zones could not be read, so it cannot show the Counter, opens the reopened bill on Pay as Find a bill does", async () => {
    const { el } = await fromFloor(
      {
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, formFactor: "pos", capabilities: takesOrders }),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
        getDeviceZones: vi.fn().mockRejectedValue(new Error("offline")),
        ...reopenedOnCounter(paidLeft, paidReopened),
      },
      true,
    );
    await tapTable(el, "counter");

    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    expect(counter(el)).toBeNull();
    expect(floor(el)).toBeTruthy();
  });

  it("opens the returned bill if the floor fails after Reopen", async () => {
    const { el, api } = await fromFloor({});
    await tapTable(el, "t2");
    vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));
    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();
    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-10");
  });

  it("shows only the balance on Pay when reopening onto a previously free table", async () => {
    const bill = billOf({
      reopenedFrom: "wo-9",
      total: "8.70",
      outstanding: "5.70",
      hasPayments: true,
      revision: 1,
    });
    const source = { ...paidLeft, total: "8.70", paid: "3.00", stillOwed: "5.70" };
    let seated = false;
    const { el } = await fromFloor({
      getFindBill: async () => source,
      listBills: async () => listPage([source]),
      getTablesState: async () => {
        if (seated) await new Promise((resolve) => setTimeout(resolve, 120));
        return [seated ? heldTable({ outstanding: "5.70" }) : free("t4", "4")];
      },
      splitAfterPrint: async () => {
        seated = true;
        return { billId: bill.workingOrderId, correctiveNumber: "R/5" };
      },
      getPartyBills: async () => [bill],
      getTabLines: async () => ({
        revision: 1,
        lines: [
          line({ lineNo: 1, unitPriceGross: "2.20" }),
          line({ lineNo: 2, unitPriceGross: "6.50" }),
        ],
      }),
      getBillBalance: async (workingOrderId: string) =>
        balanceOf({
          workingOrderId,
          revision: 1,
          payments: [paymentOf({ applied: "3.00", tendered: "3.00" })],
          total: "8.70",
          received: "3.00",
          outstanding: "5.70",
        }),
    });
    await tapTable(el, "t4");
    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();
    const pay = () => tableOrder(el)?.shadowRoot?.querySelector("[data-pay-sheet] .foot-amount");
    await expect.poll(() => pay()?.textContent?.trim()).toBe(formatMoney("5.70", currentLocale()));
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
  });

  it("opens the chosen table with a reopened bill that carries a payment, with no pay window", async () => {
    const { el } = await fromFloor({
      getFindBill: vi.fn((id: string) => Promise.resolve(id === "wo-9" ? paidLeft : paidReopened)),
      listBills: vi.fn().mockResolvedValue(listPage([paidLeft])),
    });
    await tapTable(el, "t2");

    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

    await vi.waitFor(() => expect(tableOrder(el)?.hasAttribute("hidden")).toBe(false));
    await new Promise((done) => setTimeout(done, 50));
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(tableOrder(el)?.hasAttribute("hidden")).toBe(false);
    expect((el as unknown as { activeTableId?: string }).activeTableId).toBe("t2");
    expect(root(el).querySelector("till-find-bill-dialog")).toBeNull();
  });
});

describe("Reopen bill from Find a bill, the move's answers", () => {
  const closed = {
    code: "service_zone.closed",
    status: 409,
    zoneId: "z2",
    closedZoneName: "Terrace",
    closesAt: "22:00",
  };
  const lateSend = (el: TillApp) => root(el).querySelector("till-late-send-dialog");
  const confirm = (el: TillApp) =>
    questionRoot(el).querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();

  it("sends the seated party's bill edits in bill order", async () => {
    const seated = heldTable({ id: "v7", revision: 6 });
    const later = { billId: "wo-8", editorVersion: 1, draftId: null, draftRevision: null };
    const earlier = { billId: "wo-3", editorVersion: 4, draftId: null, draftRevision: null };
    const { el, api } = await openLeftBill({
      getTablesState: vi.fn().mockResolvedValue([seated]),
      listDrafts: vi.fn().mockResolvedValue({ drafts: [], billEdits: [later, earlier] }),
    });
    await pressTile(el);
    await tapTable(el, "t4");
    confirm(el);

    await vi.waitFor(() => expect(api.splitAfterPrint).toHaveBeenCalled());
    expect(vi.mocked(api.splitAfterPrint).mock.calls[0]![1]!.revisions!.expectedEdits).toEqual([
      earlier,
      later,
    ]);
  });

  it("asks before reopening into a closed area, and on agreement sends again naming that area", async () => {
    const splitAfterPrint = vi
      .fn()
      .mockRejectedValueOnce(closed)
      .mockResolvedValueOnce({ billId: "wo-10", correctiveNumber: "R/5" });
    const { el } = await openLeftBill({
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
      splitAfterPrint,
    });
    await pressTile(el);
    await tapTable(el, "t2");
    confirm(el);

    await vi.waitFor(() =>
      expect(lateSend(el)?.shadowRoot?.querySelector("wt-dialog")?.heading).toBe(
        "Terrace closed at 22:00",
      ),
    );
    expect(splitAfterPrint).toHaveBeenCalledOnce();
    lateSend(el)!.shadowRoot!.querySelector<HTMLElement>("[data-late-agreed]")!.click();

    await vi.waitFor(() => expect(splitAfterPrint).toHaveBeenCalledTimes(2));
    expect(splitAfterPrint.mock.calls[0]![1].revisions).not.toHaveProperty("closedZoneId");
    expect(splitAfterPrint.mock.calls[1]![1].revisions).toEqual({
      ...splitAfterPrint.mock.calls[0]![1].revisions,
      closedZoneId: "z2",
    });
    await vi.waitFor(() =>
      expect((el as unknown as { activeTableId?: string }).activeTableId).toBe("t2"),
    );
  });

  it("declining the closed area leaves the question open to send again, and sends nothing more", async () => {
    const splitAfterPrint = vi.fn().mockRejectedValue(closed);
    const { el } = await openLeftBill({
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
      splitAfterPrint,
    });
    await pressTile(el);
    await tapTable(el, "t2");
    confirm(el);

    await vi.waitFor(() =>
      expect(lateSend(el)?.shadowRoot?.querySelector("wt-dialog")).toBeTruthy(),
    );
    lateSend(el)!.shadowRoot!.querySelector<HTMLElement>("wt-button[variant=secondary]")!.click();

    await vi.waitFor(() => expect(question(el)!.busy).toBe(false));
    expect(question(el)!.refusal).toBeNull();
    expect(splitAfterPrint).toHaveBeenCalledOnce();
    expect(root(el).querySelector("till-find-bill-dialog")).not.toBeNull();
  });

  it("keeps a refusal the question words in the question, leaving the window open", async () => {
    const { el } = await openLeftBill({
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
      splitAfterPrint: vi.fn().mockRejectedValue({ code: "bill.payments_received", status: 409 }),
    });
    await pressTile(el);
    await tapTable(el, "t2");
    confirm(el);

    await vi.waitFor(() => expect(question(el)!.refusal?.code).toBe("bill.payments_received"));
    expect(question(el)!.busy).toBe(false);
    expect(
      collection(el)!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error,
    ).toBeFalsy();
    expect(root(el).querySelector("till-find-bill-dialog")).not.toBeNull();
  });

  it("Stop these dishes and reopen refused below a payment with its own receipt keeps the dishes and the stop in the question, saying why", async () => {
    const dishes = [{ lineId: "l-1", dishName: "Steak", quantity: "1", released: true }];
    const splitAfterPrint = vi
      .fn()
      .mockRejectedValueOnce({ code: "bill.unserved_dishes", status: 409, dishes, canStop: true })
      .mockRejectedValueOnce({
        code: "bill.below_advances",
        status: 409,
        advances: "10.00",
        excess: "4.00",
      });
    const { el } = await openLeftBill({
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
      splitAfterPrint,
    });
    await pressTile(el);
    await tapTable(el, "t2");
    confirm(el);
    const stop = () =>
      questionRoot(el).querySelector<HTMLElement & { disabled: boolean }>(
        "[data-split-stop-unserved]",
      );
    await vi.waitFor(() => expect(stop()).toBeTruthy());
    stop()!.click();

    await vi.waitFor(() => expect(splitAfterPrint).toHaveBeenCalledTimes(2));
    expect(splitAfterPrint.mock.calls[1]![1]).toMatchObject({ stopUnserved: true });
    await vi.waitFor(() => expect(question(el)?.busy).toBe(false));
    await question(el)!.updateComplete;
    expect(questionRoot(el).querySelectorAll("[data-unserved-dish]")).toHaveLength(1);
    expect(stop()!.disabled).toBe(false);
    const actions = questionRoot(el).querySelector<HTMLElement & { error: string }>(
      "wt-form-actions",
    )!;
    expect(actions.error).toBe(codeMessage("bill.below_advances"));
    expect(actions.error).not.toBe(codeMessage("some.unmapped_code"));
    expect(root(el).querySelector("till-find-bill-dialog")).not.toBeNull();
  });

  it("Stop these dishes and reopen refused because an amount off would be cut down keeps the dishes and the stop in the question, naming the discount", async () => {
    const dishes = [{ lineId: "l-1", dishName: "Steak", quantity: "1", released: true }];
    const splitAfterPrint = vi
      .fn()
      .mockRejectedValueOnce({ code: "bill.unserved_dishes", status: 409, dishes, canStop: true })
      .mockRejectedValueOnce({
        code: "adjustment.no_longer_applies",
        status: 409,
        discounts: [
          {
            discountId: "d-1",
            why: "cut_down",
            on: { kind: "bill", targetName: null },
            action: "discount_amount",
            percentBp: null,
            amount: "5.00",
          },
        ],
      });
    const { el } = await openLeftBill({
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
      splitAfterPrint,
    });
    await pressTile(el);
    await tapTable(el, "t2");
    confirm(el);
    const stop = () =>
      questionRoot(el).querySelector<HTMLElement & { disabled: boolean }>(
        "[data-split-stop-unserved]",
      );
    await vi.waitFor(() => expect(stop()).toBeTruthy());
    stop()!.click();

    await vi.waitFor(() => expect(splitAfterPrint).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(question(el)?.busy).toBe(false));
    await question(el)!.updateComplete;
    expect(questionRoot(el).querySelectorAll("[data-unserved-dish]")).toHaveLength(1);
    expect(stop()!.disabled).toBe(false);
    const actions = questionRoot(el).querySelector<HTMLElement & { error: string }>(
      "wt-form-actions",
    )!;
    expect(actions.error).toBe("The €5.00 off the bill is more than its dishes cost.");
    expect(root(el).querySelector("till-find-bill-dialog")).not.toBeNull();
  });

  it("a refusal answered after sign-out leaves a question asked since untouched", async () => {
    let refuse!: (error: unknown) => void;
    const { el, api } = await openLeftBill({
      getTablesState: vi.fn().mockResolvedValue([free("t2", "2")]),
      splitAfterPrint: vi.fn(() => new Promise((_, failed) => (refuse = failed))),
    });
    await pressTile(el);
    await tapTable(el, "t2");
    confirm(el);
    await vi.waitFor(() => expect(api.splitAfterPrint).toHaveBeenCalled());
    await changeStaffDuringReopen(el);
    expect(question(el)).toBeNull();

    emit(root(el).querySelector("till-find-bill-screen")!, "find-bill-open", { row: left });
    await vi.waitFor(() =>
      expect(collection(el)?.querySelector("[data-reopen-bill]")).toBeTruthy(),
    );
    await pressTile(el);
    await tapTable(el, "t2");
    expect(question(el)!.busy).toBe(false);
    expect(question(el)!.refusal).toBeNull();

    refuse({ code: "bill.payments_received", status: 409 });
    await flush(el);
    await new Promise((done) => setTimeout(done, 50));
    await flush(el);

    expect(question(el)!.refusal).toBeNull();
    expect(question(el)!.busy).toBe(false);
    expect(
      questionRoot(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!.heading,
    ).toBe("Reopen bill at 2");
    expect(root(el).querySelector("till-find-bill-dialog")).not.toBeNull();
    expect(api.splitAfterPrint).toHaveBeenCalledOnce();
  });
});

describe("a closed bill's receipt in Bills", () => {
  const returned = {
    id: "r1",
    paymentId: "p1",
    submissionId: "found",
    appliedAmount: "26.70",
    tipAmount: "0.00",
    reason: "Refund made at the card provider",
    state: "completed" as const,
    createdAt: "2026-12-22T12:00:00.000Z",
    completedAt: "2026-12-22T12:00:00.000Z",
  };
  /** 28.90 paid 2.20 in cash and 26.70 by card, the card's 26.70 since returned. */
  const owing = balanceOf({
    workingOrderId: "wo-52",
    saleId: "s-101",
    status: "settled",
    collectedAt: "2026-12-21T22:00:00.000Z",
    total: "28.90",
    received: "2.20",
    outstanding: "26.70",
    payments: [
      paymentOf({ id: "p0", submissionId: "s0", applied: "2.20", tendered: "2.20" }),
      cardPaymentOf({ id: "p1", submissionId: "s1", applied: "26.70", refunds: [returned] }),
    ],
  });
  const unanswered = {
    ...returned,
    state: "pending" as const,
    completedAt: null,
    provider: "sumup" as const,
    sentAt: returned.createdAt,
    lastLookupAt: "2026-12-22T12:02:00.000Z",
    lastLookupAnswer: "none" as const,
  };
  const waiting = {
    ...owing,
    received: "28.90",
    outstanding: "0.00",
    payments: [
      owing.payments[0]!,
      cardPaymentOf({ id: "p1", applied: "26.70", refunds: [unanswered] }),
    ],
  };
  const receipt = {
    ...invoiceOf("28.90"),
    invoiceNumber: "S/101",
    invoiceType: "F2" as const,
  };
  const ticket = (el: TillApp) => root(el).querySelector("till-ticket-view");
  const inTicket = (el: TillApp, selector: string) =>
    ticket(el)?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
  const history = (el: TillApp) => inTicket(el, ".closed-history");

  it.each(["bill", "payment"])(
    "checks a waiting SumUp refund on a receipt opened from a %s, which then shows the money owed and no Pay",
    async (source) => {
      const api = stubApi({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: [...takesOrders, "integrated-card-payment"],
        }),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listTransactions: vi.fn().mockResolvedValue(openPage([])),
        getTransactionReceipt: vi.fn().mockResolvedValue(receipt),
        getFiledTicket: vi.fn().mockResolvedValue(receipt),
        getRefundableTenders: vi.fn().mockResolvedValue([]),
        previewFullInvoice: vi.fn().mockResolvedValue({}),
        getBillBalance: vi.fn().mockResolvedValue(waiting),
        // The box still sends this field until the rest of A2759 lands.
        checkBillRefund: vi.fn().mockResolvedValue({
          ...owing,
          payAgain: { edit: null, invoice: { invoiceType: "F2", recipient: null } },
        }),
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el, ["payment.take"]);
      emit(shell(el), "find-bill");
      await flush(el);
      const bills = root(el).querySelector("till-find-bill-screen")!;
      if (source === "bill")
        emit(bills, "find-transaction-open", {
          row: transactionRow({ workingOrderId: "wo-52", saleId: "s-101", amount: "28.90" }),
        });
      else
        emit(bills, "find-payment-open", {
          payment: { id: "p1", saleId: "s-101", workingOrderId: "wo-52", state: "received" },
          found: "",
        });
      await expect
        .poll(() => history(el)?.querySelectorAll("[data-found-payment]").length)
        .toBe(source === "payment" ? 1 : 0);
      await flush(el);

      const actions = () => history(el)?.querySelector("till-refund-waiting")?.shadowRoot;
      expect(actions()?.textContent).toContain("Count as not refunded");
      const row = history(el)!.querySelector("[data-refund-id]")!;
      expect.soft(getComputedStyle(row).borderTopWidth).toBe("1px");
      expect
        .soft(getComputedStyle(row.querySelector("[data-history]")!).borderTopWidth)
        .toBe("0px");
      expect(history(el)!.textContent).not.toContain("Still to pay");

      actions()!.querySelector<HTMLElement>("wt-button")!.click();

      await expect.poll(() => actions()).toBeUndefined();
      expect(history(el)!.textContent!.replace(/\s+/g, " ")).toContain("Still to pay €26.70");
      expect(inTicket(el, "[data-pay]")).toBeNull();
      expect(ticket(el)!.shadowRoot!.activeElement?.getAttribute("data-refund-id")).toBe("r1");
    },
  );
});
