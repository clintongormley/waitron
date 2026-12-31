import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page as browserPage, userEvent } from "vitest/browser";
import { pageEntry } from "../test/window-back.js";
import type { TillApi } from "./api/client.js";
import type { InvoiceDeliveryStatus } from "./api/invoice-delivery-api.js";
import type { PartyBill } from "./api/floor-api.js";
import type { BillBalance } from "./api/payments-api.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import {
  currentGroup,
  row,
} from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import {
  cancellationStubs,
  cleanupWidgets,
  discountSheet,
  mountWidget,
  resizeTestWindow,
} from "./widgets/test-helpers.js";
import { MOVED_PRESS_GUARD_MS } from "@waitron/ui/src/busy-press.js";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "./i18n/codes.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import {
  balanceOf,
  bill120,
  billOf,
  cardPaymentOf,
  dialog,
  drafts,
  emit,
  equipmentItem,
  floor,
  flush,
  heldTable,
  invoiceOf,
  openDialog,
  openTable,
  paymentOf,
  resetBillPayDrafts,
  roleOf,
  shell,
  stubApi,
  tableOrder,
  tarta,
  text,
  till,
  zone,
  OWED_PRINT,
} from "../test/bill-pay-app.js";
import {
  holdPressClock,
  pastEarlyPress,
  usePressClock,
} from "./widgets/early-press.test-helpers.js";
import { billRow, openPage as billsPage } from "../test/find-bill-fixtures.js";
import {
  ACME as ACME_SL,
  OTHER_TAX_ID,
  changeView,
  confirmButton,
  fill as fillChange,
} from "../test/customer-change-screen.js";
import {
  fill as fillInvoice,
  SPANISH_CUSTOMER,
  receiptInstead,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { allergyView } from "../test/allergy-app-fixture.js";
import { answeredPartyAllergy } from "../test/answered-party-allergy.js";
import { deferred, holdNext } from "../test/clock-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { heldMenu } from "./till-app-discounts.test-helpers.js";
import { BAR_PRINTER, noPrinter, receiptPrinterEquipment } from "../test/pay-equipment-fixtures.js";

const originalLocale = currentLocale();
usePressClock();

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const ANA = "ana@example.com";
const NOT_DELIVERED: InvoiceDeliveryStatus = {
  current: null,
  originalCompleted: false,
  originalPrinterId: null,
  history: [],
  actions: {
    print: null,
    retryOriginal: null,
    receiptInstead: null,
    email: { designation: "original" },
  },
};
const EMAILED: InvoiceDeliveryStatus["history"][number] = {
  id: "mail-1",
  medium: "email",
  designation: "original",
  status: "sent",
  failureCode: null,
  requestedAt: "2026-12-30T12:00:00.000Z",
  at: "2026-12-30T12:00:01.000Z",
  personId: null,
  printerHold: null,
  lateSuccess: false,
};
const UNSURE = { ...EMAILED, status: "unknown" as const };
const paid = { outstanding: "0.00", hasPayments: true };
const toEmail = { medium: "email" as const, recipient: ANA };
const acme = {
  invoiceType: "F1" as const,
  recipient: { legalName: "Acme SL", taxId: "B12345678", address: "Calle 1", countryCode: "ES" },
  invoiceDelivery: toEmail,
};

const NO_ORDERS = {
  revision: 3,
  hasGroups: false,
  nextDisplayNumber: 1,
  retainedCourses: [],
  reminder: null,
  groups: [],
  ungrouped: [],
};

type InvoiceChoice = Parameters<TillApi["setOrderInvoiceChoice"]>[1];

/** A box whose bill 1 is open and paid in full, and closes when asked. */
async function openPaid({
  bill = {},
  prints = true,
  email = true,
  equipment = receiptPrinterEquipment(),
  api: over = {},
  balance = {},
  orders = true,
  limit,
  smallScreen = false,
  others = [],
}: {
  bill?: Partial<PartyBill>;
  prints?: boolean;
  email?: boolean;
  equipment?: object;
  api?: Record<string, unknown>;
  balance?: Partial<BillBalance>;
  /** Whether the till may take orders. */
  orders?: boolean;
  /** The highest total a receipt may have. */
  limit?: string;
  smallScreen?: boolean;
  others?: PartyBill[];
} = {}) {
  const box: Partial<PartyBill> & { revision: number } = {
    ...paid,
    revision: 0,
    status: "open",
    ...bill,
  };
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      deviceId: "dev-1",
      fullInvoices: true,
      ...(limit && { simplifiedInvoiceLimit: limit }),
      capabilities: [
        "take-cash",
        ...(orders ? ["take-orders"] : []),
        ...(prints ? ["print-receipt"] : []),
      ],
    }),
    getDeviceEquipment: vi.fn(async () => equipment),
    getPartyBills: vi.fn(async () => [billOf(box), ...others]),
    getTabLines: vi.fn(async () => ({ lines: bill120, revision: box.revision })),
    getBillBalance: vi.fn(async () =>
      balanceOf({ received: "120.00", outstanding: "0.00", status: box.status!, ...balance }),
    ),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
      printers: [],
      emailAvailable: email,
      emailNeedsReceiptContact: false,
    }),
    closeZeroBill: vi.fn(async () => {
      box.status = "settled";
      return { ...invoiceOf("120.00"), invoiceType: box.invoiceType ?? ("F2" as const) };
    }),
    setOrderInvoiceChoice: vi.fn(async (_: string, choice: InvoiceChoice) => {
      const { invoiceType, recipient, delivery } = choice;
      Object.assign(box, { invoiceType, recipient, invoiceDelivery: delivery });
      return { revision: ++box.revision };
    }),
    readCurrentOrders: vi.fn().mockResolvedValue(NO_ORDERS),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen });
  await openTable(el);
  // An overpaid bill's foot has only Send, greyed, so wait for its Refund.
  if (bill.overpaid)
    await expect
      .poll(() => tableOrder(el).shadowRoot!.querySelector("[data-give-back]"))
      .not.toBeNull();
  else await expect.poll(() => foot(el).map((button) => button.disabled)).toContain(false);
  return { el, api, box };
}
const foot = (el: TillApp) => [
  ...tableOrder(el).shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
    "[data-order-foot-bar] [data-foot]",
  ),
];
/** The invoice box: its words, then its choices; null when the foot draws none. */
const invoiceShown = (el: TillApp) => {
  const root = invoiceLine(el)?.shadowRoot;
  return root
    ? [root.querySelector("[data-pay-invoice-text]"), ...root.querySelectorAll("wt-button")].map(
        text,
      )
    : null;
};
const invoiceLine = (el: TillApp) =>
  tableOrder(el).shadowRoot!.querySelector<HTMLElementTagNameMap["till-pay-invoice-line"]>(
    "[data-order-foot-bar] till-pay-invoice-line",
  );
const words = (el: TillApp) => foot(el).map(text);
const press = (el: TillApp, way: string) =>
  foot(el)
    .find((button) => button.dataset.foot === `close-${way}`)!
    .click();
/** A finger's press, which starts with a pointerdown. */
const pressFinish = (el: TillApp) => {
  const [button] = foot(el);
  button!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
  button!.click();
};
const footBar = (el: TillApp) =>
  text(tableOrder(el).shadowRoot!.querySelector("[data-order-foot-bar]"));
const documentWindow = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-settlement-document-dialog")?.shadowRoot;
const redLine = (el: TillApp) =>
  text(tableOrder(el).shadowRoot!.querySelector("[data-order-foot-bar] [data-error]"));
const emailWindow = (el: TillApp) =>
  tableOrder(el).shadowRoot!.querySelector("wt-invoice-email-dialog");

it.each<[string, Parameters<typeof openPaid>[0], string[]]>([
  ["prints", {}, ["Print receipt", "Email receipt"]],
  ["has no printer assigned", { equipment: noPrinter }, ["Print receipt", "Email receipt"]],
  ["may not print", { prints: false }, ["Email receipt"]],
  ["can do neither", { prints: false, email: false }, ["Close bill"]],
])("offers a device that %s its ways to close the bill", async (_, setup, expected) => {
  const { el } = await openPaid(setup);
  expect(words(el)).toEqual(expected);
});

it.each([true, false])(
  "follows a replacement party only for the reopened bill (%s)",
  async (matches) => {
    const stream = liveReadFixture();
    const { el, api } = await openPaid({
      smallScreen: true,
      bill: { status: "placed", leftUnpaid: true, outstanding: "5.70" },
      api: { readLiveEvents: stream.read },
    });
    stream.event("ready");
    await flush(el, 6);
    drafts.bills.add("wo-9");
    vi.mocked(api.getTablesState).mockResolvedValue([
      heldTable({ id: "v9", openingBillId: "wo-9" }),
    ]);
    vi.mocked(api.getPartyBills).mockImplementation(async (id) => [
      id === "v9"
        ? billOf({
            partyId: id,
            workingOrderId: "wo-9",
            reopenedFrom: matches ? "wo-4" : "another",
          })
        : billOf({ status: "placed", leftUnpaid: true }),
    ]);
    stream.event("change", '[{"type":"party_tables"}]');
    if (matches) await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-9");
    else await expect.poll(() => floor(el)?.checkVisibility()).toBe(true);
  },
);

const freed = {
  ...heldTable(),
  state: "free",
  condition: "free",
  hasOpenTab: false,
  party: null,
} as const;

it.each([true, false])(
  "returns to the free table when someone else finishes it (phone %s)",
  async (smallScreen) => {
    const stream = liveReadFixture();
    const { el, api } = await openPaid({
      smallScreen,
      bill: { status: "settled", receiptAvailable: true },
      api: { readLiveEvents: stream.read },
    });
    stream.event("ready");
    await flush(el, 6);
    expect(words(el)).toEqual(["Finish table"]);
    vi.mocked(api.getTablesState).mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return [freed];
    });
    stream.event("change", '[{"type":"party_tables"}]');
    await expect.poll(() => floor(el)?.checkVisibility()).toBe(true);
    await expect.poll(() => tableOrder(el)?.checkVisibility()).toBeFalsy();
  },
);

it.each([true, false])(
  "leaves after payment elsewhere even when the bill arrives late (Pay open %s)",
  async (pay) => {
    const { el, api } = await openPaid({
      smallScreen: true,
      bill: { outstanding: "120.00", hasPayments: false },
      balance: { outstanding: "120.00", received: "0.00" },
    });
    if (pay) {
      tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
      await expect.poll(() => dialog(el)).toBeTruthy();
    }
    vi.mocked(api.getTablesState).mockResolvedValue([freed]);
    vi.mocked(api.getPartyBills).mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return [billOf({ status: "settled", receiptAvailable: true, ...paid })];
    });
    window.dispatchEvent(new Event("focus"));
    if (pay) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(dialog(el)).toBeTruthy();
      emit(dialog(el)!, "bill-pay-close");
    }
    await expect.poll(() => floor(el)?.checkVisibility()).toBe(true);
  },
);

it("closes and prints with one press, then offers Finish table", async () => {
  const { el, api } = await openPaid();
  press(el, "print");
  press(el, "print");
  await expect.poll(() => words(el)).toEqual(["Finish table"]);
  expect(vi.mocked(api.closeZeroBill).mock.calls).toEqual([
    [
      "wo-4",
      {
        method: "cash",
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        dining: "eat_in",
        shownInvoice: null,
      },
    ],
  ]);
  expect(api.printReceipt).toHaveBeenCalledOnce();
  expect(documentWindow(el)).toBeUndefined();
});

const CORRECTED = ["Print corrected receipt", "Email corrected receipt"];
const corrects = (over: object) => ({
  getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], ...over }),
});
const due = corrects({ emailAvailable: true, correctionDue: { fullInvoice: false } });

describe("a reopened bill with nothing owed", () => {
  type Opened = Awaited<ReturnType<typeof openPaid>>;
  const closesWith = (way: "printed" | "listed", api: Opened["api"], box: Opened["box"]) =>
    vi.mocked(api.closeZeroBill).mockImplementation(async () => {
      box.status = "settled";
      const correction = { saleId: "sale-2", fullInvoice: false, way };
      return { ...invoiceOf("120.00"), correction };
    });

  it("follows the box, reading it again after another till's change", async () => {
    const stream = liveReadFixture();
    const api = {
      readLiveEvents: stream.read,
      ...corrects({ emailAvailable: true, nothingToCorrect: true }),
    };
    const { el, box } = await openPaid({ bill: { reopened: true }, api });
    expect(words(el)).toEqual(["Close, no changes"]);
    stream.event("ready");
    api.getInvoiceDeliveryOptions.mockResolvedValue({ emailAvailable: true, printers: [] });
    box.revision++;
    stream.event("change", '[{"type":"working_orders"}]');
    await expect.poll(() => words(el)).toEqual(CORRECTED);
    await expect.poll(() => foot(el).map((button) => button.disabled)).toEqual([false, false]);
  });

  it("ignores a second press of Close, no changes 0.6 seconds after Finish table appears, and takes a later one", async () => {
    const { el, api, box } = await openPaid({
      bill: { reopened: true },
      api: corrects({ nothingToCorrect: true }),
    });
    const finish = vi.fn();
    tableOrder(el).addEventListener("finish-table", finish);
    closesWith("printed", api, box);
    pastEarlyPress();
    holdPressClock();
    press(el, "close");
    await expect.poll(() => words(el)).toEqual(["Finish table"]);
    await expect.poll(() => foot(el)[0]!.disabled).toBe(false);
    pastEarlyPress(600);
    pressFinish(el);
    expect(finish).not.toHaveBeenCalled();
    pastEarlyPress(MOVED_PRESS_GUARD_MS - 600);
    pressFinish(el);
    expect(finish).toHaveBeenCalledOnce();
  });

  it("takes a press of Finish table at once on a bill opened already closed", async () => {
    const finishTable = vi.fn().mockReturnValue(new Promise(() => {}));
    holdPressClock();
    const { el } = await openPaid({
      bill: { status: "settled", receiptAvailable: true },
      api: { finishTable },
    });
    pressFinish(el);
    await expect.poll(() => finishTable.mock.calls.length).toBe(1);
  });

  it("closes with one press, the box printing its one document, once read again when it had changed", async () => {
    const requestEmailDelivery = vi.fn();
    const { el, api, box } = await openPaid({
      bill: { reopened: true },
      api: { ...due, requestEmailDelivery },
    });
    closesWith("printed", api, box);
    box.revision = 7;
    vi.mocked(api.closeZeroBill).mockRejectedValueOnce({ code: "working_order.out_of_date" });
    press(el, "print");
    await expect.poll(() => tableOrder(el).bills[0]!.revision).toBe(7);
    await expect.poll(() => foot(el).map((button) => button.disabled)).toEqual([false, false]);
    press(el, "print");
    press(el, "print");
    await expect.poll(() => words(el)).toEqual(["Finish table"]);
    const sent = vi.mocked(api.closeZeroBill).mock.calls.map(([, asked]) => asked);
    const receipt = { medium: "print" };
    expect(sent).toMatchObject([0, 7].map((revision) => ({ revision, receipt })));
    expect(api.printReceipt).not.toHaveBeenCalled();
    expect(requestEmailDelivery).not.toHaveBeenCalled();
    expect(documentWindow(el)).toBeUndefined();
  });

  it("says an email the box printed instead was not sent, and offers it again", async () => {
    const { el, api, box } = await openPaid({
      bill: { reopened: true },
      api: {
        ...due,
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "done" }),
        getReceiptEmailDeliveries: vi.fn().mockResolvedValue({
          ...NOT_DELIVERED,
          actions: { ...NOT_DELIVERED.actions, email: { designation: "duplicate" } },
        }),
      },
    });
    closesWith("printed", api, box);
    press(el, "email");
    await expect.poll(() => emailWindow(el)).toBeTruthy();
    void emailWindow(el)!.send!("ana@example.com");
    const shown = () => documentWindow(el);
    await expect
      .poll(() => text(shown()?.querySelector("[data-undelivered]")))
      .toBe("Receipt not sent");
    await expect
      .poll(() => text(shown()?.querySelector("[data-test=email-invoice]")))
      .toBe("Send by email");
    expect(shown()!.querySelector("[data-print-undelivered]")).toBeNull();
  });

  it("opens the window that prints the correction no printer took, by its sale", async () => {
    const reprintTransaction = vi.fn().mockResolvedValue(undefined);
    const { el, api, box } = await openPaid({
      bill: { reopened: true },
      equipment: noPrinter,
      api: {
        ...due,
        reprintTransaction,
        setDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "done" }),
        getReceiptEmailDeliveries: vi.fn().mockResolvedValue(NOT_DELIVERED),
      },
    });
    closesWith("listed", api, box);
    press(el, "print");
    await expect
      .poll(() => text(documentWindow(el)?.querySelector("[data-undelivered]")))
      .toBe("No receipt printer is assigned to this device.");
    const shown = documentWindow(el)!;
    const picker = () => shown.querySelector<HTMLElement>("[data-test=invoice-printer-toggle]");
    await expect.poll(() => text(picker())).toBe("Receipt printer: None");
    picker()!.click();
    await expect.poll(() => shown.querySelector("wt-combobox")).not.toBeNull();
    await chooseOption(shown.querySelector("wt-combobox")!, BAR_PRINTER.id);
    const print = () => shown.querySelector<HTMLElement>("[data-print-undelivered]");
    await expect.poll(() => text(print())).toBe(`Print on ${BAR_PRINTER.name}`);
    print()!.click();
    await expect
      .poll(() => reprintTransaction.mock.calls)
      .toEqual([["sale-2", undefined, BAR_PRINTER.id]]);
    expect(api.printReceipt).not.toHaveBeenCalled();
  });
});

describe("Close on a reopened bill with money left to pay or give back", () => {
  const owes = {
    reopened: true as const,
    receiptAvailable: true,
    invoiceNumber: "A/1",
    outstanding: "9.50",
    revision: 7,
  };
  const extra = { outstanding: "-9.50", overpaid: "9.50" };
  const overpaid = {
    bill: extra,
    balance: { ...extra, received: "129.50", payments: [paymentOf({ applied: "129.50" })] },
  };
  const order = (el: TillApp) => tableOrder(el).shadowRoot!;
  const menuRow = (el: TillApp, action: string) =>
    order(el).querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
  const right = (el: TillApp) =>
    foot(el).find((button) => button.dataset.foot === "reopened-close");
  /** Presses the foot's Close once it takes a press. */
  const pressClose = async (el: TillApp) => {
    await expect.poll(() => right(el)?.disabled).toBe(false);
    pastEarlyPress();
    right(el)!.click();
  };
  const step = (el: TillApp) => order(el).querySelector("till-close-bill-dialog");
  const onStep = <K extends keyof HTMLElementTagNameMap>(el: TillApp, selector: K) =>
    step(el)!.shadowRoot!.querySelector(selector)!;
  const stepButton = (el: TillApp) =>
    step(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-close-bill]")!;
  const stepRefusal = (el: TillApp) => step(el)?.step.refusal;
  const stepLine = (el: TillApp) => onStep(el, "till-pay-invoice-line").shadowRoot!;
  async function openStep(el: TillApp) {
    await pressClose(el);
    await expect.poll(() => step(el)?.step.waiting).toBe(false);
    await step(el)!.updateComplete;
    pastEarlyPress();
    return step(el)!;
  }
  async function byEmail(el: TillApp, address?: string) {
    onStep(el, "wt-segmented-control").dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "email" } }),
    );
    await step(el)!.updateComplete;
    if (address === undefined) return;
    onStep(el, "wt-input").dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: address } }),
    );
    await step(el)!.updateComplete;
  }
  const issued = (el: TillApp) => text(order(el).querySelector("[data-bill-printed]"));
  const same = () => corrects({ emailAvailable: true, nothingToCorrect: true });
  const changed = async (api: TillApi) =>
    vi
      .mocked(api.getInvoiceDeliveryOptions)
      .mockResolvedValue(await due.getInvoiceDeliveryOptions());
  const copied = { code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" };
  const lostAnswer = () => new TypeError("Failed to fetch");
  const closedRow = { status: "placed", reopened: false, revision: 8 } as const;

  async function openOwing(
    { bill, balance, api: over, ...setup }: Setup = {},
    answers: unknown[] = [],
    /** What Print did; or, with nothing filed, the document the bill has. */
    way: "printed" | "listed" | "nothing filed" | ReturnType<typeof invoiceOf> = "printed",
  ) {
    const held: { box?: Awaited<ReturnType<typeof openPaid>>["box"] } = {};
    const closeReopenedBill = vi.fn(async (_id: string, { how }: { how: string }) => {
      const refusal = answers.shift();
      if (refusal !== undefined) throw refusal;
      const bill = Object.assign(held.box!, closedRow);
      if (how !== "print") return bill;
      const invoice = invoiceOf("120.00");
      if (typeof way === "object") return { ...bill, invoice: way };
      if (way === "nothing filed") return { ...bill, invoice };
      return { ...bill, invoice, correction: { saleId: "sale-2", fullInvoice: false, way } };
    });
    const opened = await openPaid({
      ...setup,
      bill: { ...owes, ...bill },
      balance: { outstanding: "9.50", received: "110.50", ...balance },
      api: {
        ...corrects({
          emailAvailable: true,
          correctionDue: { fullInvoice: false, emailedTo: ANA },
        }),
        ...over,
        closeReopenedBill,
      },
    });
    held.box = opened.box;
    await expect.poll(() => right(opened.el)?.disabled).toBe(false);
    return { ...opened, closeReopenedBill };
  }
  const signal = { signal: expect.any(AbortSignal) };
  const emailed = (recipient: string, expectedRevision = 7) => [
    "wo-4",
    { how: "email", recipient, requestKey: expect.any(String), expectedRevision },
    signal,
  ];
  const printed = (expectedRevision = 7) => ["wo-4", { how: "print", expectedRevision }, signal];
  const unchanged = ["wo-4", { how: "unchanged", expectedRevision: 7 }, signal];

  it("closes an unchanged bill at once, once at two presses, opening no page and saying nothing", async () => {
    const { el, closeReopenedBill } = await openOwing({ api: same() });
    expect(words(el)).toEqual(["Pay €9.50", "Close"]);
    const close = right(el)!;
    pastEarlyPress();
    close.click();
    close.click();
    expect(step(el)).toBeNull();
    await expect.poll(() => tableOrder(el).bills[0]!.status).toBe("placed");
    expect(closeReopenedBill.mock.calls).toEqual([unchanged]);
    expect([step(el), right(el), issued(el), redLine(el)]).toEqual([null, undefined, "", ""]);
  });

  it("opens the page on a changed bill, prints, and closes it still owing", async () => {
    const { el, api, closeReopenedBill } = await openOwing();
    expect(words(el)).toEqual(["Pay €9.50", "Close"]);
    const shown = await openStep(el);
    expect([shown.step.amount, shown.step.overpaid, shown.tableName]).toEqual([
      "9.50",
      false,
      tableOrder(el).tableHeading,
    ]);
    expect(closeReopenedBill).not.toHaveBeenCalled();

    stepButton(el).click();
    stepButton(el).click();

    await expect.poll(() => step(el)).toBeNull();
    expect(closeReopenedBill.mock.calls).toEqual([printed()]);
    expect(api.closeZeroBill).not.toHaveBeenCalled();
    await expect.poll(() => tableOrder(el).bills[0]!.status).toBe("placed");
    expect([right(el), issued(el), documentWindow(el)]).toEqual([
      undefined,
      "Bill issued",
      undefined,
    ]);
  });

  it("emails to the address the last receipt went to", async () => {
    const { el, closeReopenedBill } = await openOwing();
    await openStep(el);
    await byEmail(el);
    expect(onStep(el, "wt-input").value).toBe(ANA);
    stepButton(el).click();
    await expect.poll(() => step(el)).toBeNull();
    expect(closeReopenedBill.mock.calls).toEqual([emailed(ANA)]);
    await expect.poll(() => issued(el)).toBe("Bill issued");
  });

  function refundBalance(state: "pending" | "failed" | "completed") {
    const card = cardPaymentOf({ applied: "129.50" });
    const refund = {
      id: "refund-1",
      paymentId: card.id,
      submissionId: "sent",
      appliedAmount: "9.50",
      tipAmount: "0.00",
      reason: "",
      createdAt: "2026-12-30T12:00:00Z",
      state,
      completedAt: state === "completed" ? "2026-12-30T12:01:00Z" : null,
    };
    return balanceOf({
      ...overpaid.balance,
      ...(state === "completed" && { outstanding: "0.00", overpaid: "0.00", received: "120.00" }),
      payments: [{ ...card, refunds: [refund] }],
    });
  }

  it.each(["failed", "completed"] as const)(
    "removes Close during a card refund and updates the buttons when it is %s",
    async (answer) => {
      const stream = liveReadFixture();
      const { el, api, box } = await openOwing({
        ...overpaid,
        api: { readLiveEvents: stream.read },
      });
      if (answer === "completed") await openStep(el);
      stream.event("ready");
      const update = (state: "pending" | "failed" | "completed") => {
        vi.mocked(api.getBillBalance).mockResolvedValue(refundBalance(state));
        stream.event("change", '[{"type":"bill_payments"}]');
      };
      const totals = () => text(order(el).querySelector("[data-bill-totals]"));
      update("pending");
      await expect.poll(totals).toContain("Card refund in progress");
      expect(totals()).not.toContain("Overpaid");
      expect(right(el)).toBeUndefined();
      expect(step(el)).toBeNull();
      if (answer === "completed") Object.assign(box, { outstanding: "0.00", overpaid: "0.00" });
      update(answer);
      if (answer === "failed") {
        await expect.poll(totals).toContain("Overpaid");
        expect(words(el)).toEqual(["Close"]);
      } else {
        await expect
          .poll(() => words(el))
          .toEqual(["Print corrected receipt", "Email corrected receipt"]);
      }
    },
  );

  it("closes an overpaid bill the same way, from a foot with Close alone", async () => {
    const { el, closeReopenedBill } = await openOwing(overpaid);
    expect(words(el)).toEqual(["Close"]);
    expect(right(el)!.variant).toBe("primary");
    const shown = await openStep(el);
    expect([shown.step.amount, shown.step.overpaid]).toEqual(["9.50", true]);
    stepButton(el).click();
    await expect.poll(() => step(el)).toBeNull();
    expect(closeReopenedBill.mock.calls).toEqual([printed()]);
  });

  it("goes back to the order, closing nothing", async () => {
    const { el, closeReopenedBill } = await openOwing();
    await openStep(el);
    await pageEntry(/\/bill\/wo-4\/window\/1$/);
    history.back();
    await expect.poll(() => step(el)).toBeNull();
    await flush(el, 6);
    expect(closeReopenedBill).not.toHaveBeenCalled();
    expect(words(el)).toEqual(["Pay €9.50", "Close"]);
  });

  it("asks before going back drops a typed address, and not once the bill is closed", async () => {
    const { el, closeReopenedBill } = await openOwing();
    await openStep(el);
    await byEmail(el, "eva@example.com");
    const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    onStep(el, "wt-top-bar").dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await expect.poll(() => question().open).toBe(true);
    question().shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => question().open).toBe(false);
    stepButton(el).click();
    await expect.poll(() => step(el)).toBeNull();
    expect(closeReopenedBill.mock.calls).toEqual([emailed("eva@example.com")]);
    expect(question().open).toBe(false);
  });

  it.each(["print", "email"])(
    "sends a %s that got no answer only once, and says so on the order once the bill reads closed",
    async (way) => {
      const { el, box, closeReopenedBill } = await openOwing();
      closeReopenedBill.mockImplementationOnce(async () => {
        Object.assign(box, closedRow);
        throw lostAnswer();
      });
      await openStep(el);
      if (way === "email") await byEmail(el);
      stepButton(el).click();
      await expect.poll(() => step(el)).toBeNull();
      expect(closeReopenedBill).toHaveBeenCalledOnce();
      await expect.poll(() => redLine(el)).toBe("The box did not answer.");
      expect([tableOrder(el).bills[0]!.status, issued(el)]).toEqual(["placed", ""]);
    },
  );

  it("keeps the page over a lost answer while the bill still reads reopened", async () => {
    const { el, closeReopenedBill } = await openOwing({}, [lostAnswer()]);
    await openStep(el);
    stepButton(el).click();
    await expect.poll(() => stepRefusal(el)).toBe("The box did not answer.");
    await expect.poll(() => step(el)!.busy).toBe(false);
    expect(closeReopenedBill).toHaveBeenCalledOnce();
  });

  it.each([
    ["receipt", {}],
    ["invoice", { invoiceType: "F1" as const, recipient: acme.recipient }],
  ])(
    "says why the box refused to email the %s, keeps the choice and the address, and sends the new revision",
    async (document, bill) => {
      const correctionDue = { fullInvoice: document === "invoice" };
      const api = corrects({ emailAvailable: true, correctionDue });
      const { el, box, closeReopenedBill } = await openOwing({ bill, api }, [
        { code: "invoice_delivery.email_unavailable", status: 409 },
      ]);
      await openStep(el);
      await byEmail(el, "eva@example.com");
      box.revision = 9;
      stepButton(el).click();
      await expect
        .poll(() => stepRefusal(el))
        .toBe(`This ${document} can't be emailed from this box.`);
      await expect.poll(() => [step(el)!.busy, step(el)!.step.waiting]).toEqual([false, false]);
      expect(tableOrder(el).bills[0]!.revision).toBe(9);
      await step(el)!.updateComplete;
      expect(onStep(el, "wt-segmented-control").value).toBe("email");
      expect(onStep(el, "wt-input").value).toBe("eva@example.com");
      stepButton(el).click();
      await expect.poll(() => step(el)).toBeNull();
      expect(closeReopenedBill.mock.calls).toEqual([
        emailed("eva@example.com"),
        emailed("eva@example.com", 9),
      ]);
    },
  );

  it("closes the page and says why on the order when another till closed the bill", async () => {
    const { el, box, closeReopenedBill } = await openOwing();
    closeReopenedBill.mockImplementationOnce(async () => {
      Object.assign(box, closedRow);
      throw { code: "working_order.out_of_date", status: 409 };
    });
    await openStep(el);
    stepButton(el).click();
    await expect.poll(() => step(el)).toBeNull();
    await expect.poll(() => redLine(el)).toBe(codeMessage("working_order.out_of_date"));
    expect(closeReopenedBill).toHaveBeenCalledOnce();
  });

  it("goes from the screen once the bill is closed at another till", async () => {
    const stream = liveReadFixture();
    const { el, box, closeReopenedBill } = await openOwing({
      api: { readLiveEvents: stream.read },
    });
    await openStep(el);
    stream.event("ready");
    Object.assign(box, closedRow);
    stream.event("change", '[{"type":"working_orders"}]');
    await expect.poll(() => step(el)).toBeNull();
    expect(closeReopenedBill).not.toHaveBeenCalled();
  });

  const OFFICE = { id: "pp-office", name: "Office", kind: "a4" };
  const officeTakes = (emailAvailable = true) => ({
    bill: { invoiceType: "F1" as const, recipient: ACME_SL },
    api: corrects({ emailAvailable, correctionDue: { fullInvoice: true }, printers: [OFFICE] }),
  });

  it("asks only for an address on a till that may not print, though an office printer takes the full invoice", async () => {
    const { el, closeReopenedBill } = await openOwing({ prints: false, ...officeTakes() });
    await openStep(el);
    expect(onStep(el, "wt-segmented-control")).toBeNull();
    expect(onStep(el, "wt-input").value).toBe("");
    stepButton(el).click();
    await expect.poll(() => step(el)).toBeNull();
    expect(closeReopenedBill.mock.calls).toEqual([printed()]);
  });

  it("says a full invoice can go no way on a till that may not print or email, though there is an office printer, and still changes its customer", async () => {
    const { bill, api } = officeTakes(false);
    const { el } = await openOwing({
      prints: false,
      bill,
      api: {
        ...api,
        getFindBill: vi.fn(async () => billRow({ workingOrderId: "wo-4", saleId: "sale-1" })),
        readCustomerChange: vi.fn(async () => changeView({ reopened: true })),
      },
    });
    await openStep(el);
    expect(text(onStep(el, ".receipt-unavailable" as "p"))).toBe(
      t("customer_change.correction_unsendable"),
    );
    expect(text(stepLine(el).querySelector("[data-pay-invoice-text]"))).toBe(
      "Full invoice · Acme SL",
    );
    expect(stepLine(el).querySelector("[data-receipt-instead]")).toBeNull();
    const customerPage = () => el.shadowRoot!.querySelector("till-customer-change-screen");
    stepLine(el).querySelector<HTMLElement>("[data-change-invoice]")!.click();
    await expect.poll(() => customerPage()).not.toBeNull();
    await customerPage()!.updateComplete;
    expect(customerPage()!.backLabel).toBe("Close");
    await pageEntry(/\/bill\/wo-4\/window\/2$/);
    history.back();
    await expect.poll(() => customerPage()).toBeNull();
    await expect
      .poll(() => stepLine(el).activeElement?.hasAttribute("data-change-invoice"))
      .toBe(true);
  });

  it.each([
    ["and email", true],
    ["with no email", false],
  ])(
    "prints a full invoice on the office printer from a till that may print but has no receipt printer, %s",
    async (_, emailAvailable) => {
      const { el, closeReopenedBill } = await openOwing({
        equipment: noPrinter,
        ...officeTakes(emailAvailable),
      });
      await openStep(el);
      expect(onStep(el, "wt-segmented-control")?.value).toBe(emailAvailable ? "print" : undefined);
      expect(onStep(el, ".receipt-unavailable" as "p")).toBeNull();
      stepButton(el).click();
      await expect.poll(() => closeReopenedBill.mock.calls).toEqual([printed()]);
    },
  );

  it.each([
    ["another customer of the same name", { taxId: OTHER_TAX_ID }, printed(8)],
    [
      "the same number in another country",
      { identifierType: "vat", identifierCountryCode: "FR" },
      printed(8),
    ],
    [
      "the same customer's name corrected",
      { legalName: "Acme Foods SL" },
      emailed("first@example.com", 8),
    ],
  ])("keeps a typed address for the same customer only: %s", async (_, change, sent) => {
    const stream = liveReadFixture();
    const { el, box, closeReopenedBill } = await openOwing({
      bill: { invoiceType: "F1", recipient: ACME_SL },
      api: {
        readLiveEvents: stream.read,
        ...corrects({ emailAvailable: true, correctionDue: { fullInvoice: true } }),
      },
    });
    await openStep(el);
    stream.event("ready");
    await byEmail(el, "first@example.com");
    Object.assign(box, { recipient: { ...ACME_SL, ...change }, revision: 8 });
    stream.event("change", '[{"type":"working_orders"}]');
    await expect.poll(() => tableOrder(el).bills[0]?.revision).toBe(8);
    await expect.poll(() => step(el)?.step.waiting).toBe(false);
    await step(el)!.updateComplete;
    stepButton(el).click();
    await expect.poll(() => closeReopenedBill.mock.calls).toEqual([sent]);
  });

  it("refuses, sending nothing, while a dish is not yet saved", async () => {
    const { el, closeReopenedBill } = await openOwing();
    await openStep(el);
    tableOrder(el).draftStore!.addProduct(tea, "1");
    stepButton(el).click();
    await expect.poll(() => stepRefusal(el)).toBe(codeMessage("draft.out_of_date"));
    expect(closeReopenedBill).not.toHaveBeenCalled();
  });

  it("closes the page and asks whether the table paid when the box refuses a copied bill", async () => {
    const { el } = await openOwing({ bill: { fromCopy: true } }, [copied]);
    await openStep(el);
    stepButton(el).click();
    await expect.poll(() => el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull();
    expect([step(el), redLine(el)]).toEqual([null, ""]);
  });

  it("asks the next person nothing about a copied bill when the one who pressed has signed out", async () => {
    const { el, closeReopenedBill } = await openOwing({ bill: { fromCopy: true } });
    const answer = deferred<never>();
    closeReopenedBill.mockImplementationOnce(() => answer.promise);
    await openStep(el);
    stepButton(el).click();
    emit(shell(el), "logout");
    await flush(el, 6);
    await openTable(el);
    answer.reject(copied);
    await flush(el, 6);
    expect(el.shadowRoot!.querySelector("till-copied-bill-dialog")).toBeNull();
    expect(step(el)).toBeNull();
  });

  it("says a late Bill issued only on the bill closed, once staff are back on it", async () => {
    const others = [billOf({ workingOrderId: "wo-5", billNumber: 2 })];
    const { el, box, closeReopenedBill } = await openOwing({ others });
    const answer = deferred<never>();
    closeReopenedBill.mockImplementationOnce(() => answer.promise);
    await openStep(el);
    stepButton(el).click();
    emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-5" });
    await flush(el, 6);
    answer.resolve(Object.assign(box, closedRow) as never);
    await flush(el, 6);
    expect([tableOrder(el).orderId, issued(el)]).toEqual(["wo-5", ""]);
    emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-4" });
    await expect.poll(() => issued(el)).toBe("Bill issued");
  });

  it("holds Finish table, Back and Reopen bill until the closed bill has been read", async () => {
    const { el, api } = await openOwing();
    await openStep(el);
    const read = holdNext(api.getPartyBills);
    stepButton(el).click();
    await read.asked;
    await flush(el);
    expect([tableOrder(el).billPrintPending, tableOrder(el).busy]).toEqual([true, true]);
    read.release();
    await expect
      .poll(() => [tableOrder(el).billPrintPending, tableOrder(el).busy])
      .toEqual([false, false]);
  });

  it("stops saying Bill issued once Reopen bill is pressed", async () => {
    const { el, api, box } = await openOwing();
    await openStep(el);
    stepButton(el).click();
    await expect.poll(() => issued(el)).toBe("Bill issued");
    api.reopenBill = vi.fn(
      async () => Object.assign(box, owes, { status: "open", revision: 9 }) as never,
    );
    emit(tableOrder(el), "split-after-print-bill", { workingOrderId: "wo-4" });
    await expect.poll(() => tableOrder(el).bills[0]!.reopened).toBe(true);
    expect([issued(el), redLine(el)]).toEqual(["", ""]);
  });

  it.each([7, 9])(
    "says why an unchanged close was refused, and opens the page at the next press (revision %s)",
    async (revision) => {
      const refusal = { code: "bill.changed_since_last_close", status: 409 };
      const { el, api, box, closeReopenedBill } = await openOwing({ api: same() }, [refusal]);
      box.revision = revision;
      if (revision !== 7) await changed(api);
      await pressClose(el);
      await expect.poll(() => redLine(el)).toBe(codeMessage("bill.changed_since_last_close"));
      await openStep(el);
      expect(redLine(el)).toBe("");
      expect(onStep(el, "wt-segmented-control").value).toBe("print");
      stepButton(el).click();
      await expect.poll(() => step(el)).toBeNull();
      expect(closeReopenedBill.mock.calls).toEqual([unchanged, printed(revision)]);
    },
  );

  it.each([
    ["nothing when the bill then reads closed", true, ""],
    ["that the box did not answer while it still reads reopened", false, "The box did not answer."],
  ])("says, after a lost answer to an unchanged close, %s", async (_, closes, said) => {
    const { el, box, closeReopenedBill } = await openOwing({ api: same() });
    closeReopenedBill.mockImplementationOnce(async () => {
      if (closes) Object.assign(box, closedRow);
      throw lostAnswer();
    });
    await pressClose(el);
    await expect.poll(() => right(el)?.disabled).toBe(closes ? undefined : false);
    await expect.poll(() => redLine(el)).toBe(said);
    expect(closeReopenedBill).toHaveBeenCalledOnce();
  });

  it("asks whether the table paid when an unchanged close is refused on a copied bill", async () => {
    const { el } = await openOwing({ bill: { fromCopy: true }, api: same() }, [copied]);
    await pressClose(el);
    await expect.poll(() => el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull();
    expect(redLine(el)).toBe("");
  });

  it.each([
    ["phone", true],
    ["wide till", false],
  ])("on a %s goes from Close to Send, Close and a closed bill", async (_, smallScreen) => {
    const { el, api, box, closeReopenedBill } = await openOwing({
      smallScreen,
      api: {
        ...same(),
        submitDraft: async (...[id, draft, body]: Parameters<TillApi["submitDraft"]>) => {
          const answer = await drafts.submitDraft(id, draft, body);
          box.revision = 9;
          await changed(api);
          return answer;
        },
      },
    });
    Object.assign(api, answeredPartyAllergy(el), {
      readCurrentOrders: vi.fn().mockResolvedValue({ ...NO_ORDERS, revision: 9 }),
    });
    const unlisted = () => [menuRow(el, "print-bill"), menuRow(el, "email-bill")];
    expect(words(el)).toEqual(["Pay €9.50", "Close"]);
    expect(unlisted()).toEqual([null, null]);

    tableOrder(el).draftStore!.addProduct(tea, "1");
    await expect.poll(() => words(el)[1]).toBe("Send 1");
    expect(unlisted()).toEqual([null, null]);
    pastEarlyPress();
    foot(el)[1]!.click();
    if (!smallScreen) {
      // A wide till goes back to Tables once it has sent.
      await expect.poll(() => tableOrder(el)).toBeNull();
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await expect.poll(() => tableOrder(el)).not.toBeNull();
    }
    await expect.poll(() => words(el)[1]).toBe("Close");
    expect(closeReopenedBill).not.toHaveBeenCalled();

    await openStep(el);
    stepButton(el).click();
    await expect.poll(() => tableOrder(el).bills[0]!.status).toBe("placed");
    expect(closeReopenedBill.mock.calls).toEqual([printed(9)]);
    await expect.poll(() => issued(el)).toBe("Bill issued");
    expect(foot(el).map((button) => button.dataset.foot)).toEqual(["pay", "send"]);
  });

  it("ignores a second tap on Send that lands on Close", async () => {
    const { el, closeReopenedBill } = await openOwing({ api: same() });
    tableOrder(el).draftStore!.addProduct(tea, "1");
    await expect.poll(() => words(el)[1]).toBe("Send 1");
    holdPressClock();
    tableOrder(el).draftStore!.clear();
    await expect.poll(() => right(el)?.disabled).toBe(false);
    right(el)!.click();
    await flush(el, 6);
    expect(closeReopenedBill).not.toHaveBeenCalled();
  });

  it("opens Customer document where no printer is assigned, saying Bill issued", async () => {
    const reprintTransaction = vi.fn().mockResolvedValue(undefined);
    const { el } = await openOwing(
      {
        equipment: noPrinter,
        api: {
          reprintTransaction,
          getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "done" }),
          getReceiptEmailDeliveries: vi.fn().mockResolvedValue(NOT_DELIVERED),
        },
      },
      [],
      "listed",
    );
    await openStep(el);
    expect(onStep(el, "wt-segmented-control").value).toBe("print");
    stepButton(el).click();
    await expect
      .poll(() => text(documentWindow(el)?.querySelector("[data-undelivered]")))
      .toBe("No receipt printer is assigned to this device.");
    expect(text(documentWindow(el)!.querySelector("wt-dialog"))).toContain("Bill issued");
    expect(text(documentWindow(el)!.querySelector("wt-dialog"))).not.toContain("Bill closed");
    expect(step(el)).toBeNull();
    documentWindow(el)!.querySelector<HTMLElement>("[data-settlement-done]")!.click();
    await expect.poll(() => documentWindow(el)).toBeUndefined();
    await expect.poll(() => issued(el)).toBe("Bill issued");
    expect(foot(el).map((button) => button.dataset.foot)).toEqual(["pay", "send"]);
  });

  it("opens Customer document where no printer is assigned and nothing was filed, to print a copy", async () => {
    const [reprint, reprintTransaction] = [vi.fn().mockResolvedValue(undefined), vi.fn()];
    const setDeviceEquipment = vi.fn().mockResolvedValue(receiptPrinterEquipment());
    const alreadyPrinted: InvoiceDeliveryStatus = { ...NOT_DELIVERED, originalCompleted: true };
    const { el, api } = await openOwing(
      {
        equipment: noPrinter,
        api: {
          reprint,
          reprintTransaction,
          setDeviceEquipment,
          getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "done" }),
          getReceiptEmailDeliveries: vi.fn().mockResolvedValue(alreadyPrinted),
        },
      },
      [],
      "nothing filed",
    );
    await openStep(el);
    stepButton(el).click();
    await expect
      .poll(() => text(documentWindow(el)?.querySelector("[data-undelivered]")))
      .toBe("No receipt printer is assigned to this device.");
    const shown = documentWindow(el)!;
    expect(text(shown.querySelector("wt-dialog"))).toContain("Bill issued");
    const picker = () => shown.querySelector<HTMLElement>("[data-test=invoice-printer-toggle]");
    await expect.poll(() => text(picker())).toBe("Receipt printer: None");
    picker()!.click();
    await expect.poll(() => shown.querySelector("wt-combobox")).not.toBeNull();
    await chooseOption(shown.querySelector("wt-combobox")!, BAR_PRINTER.id);
    const print = () => shown.querySelector<HTMLElement>("[data-print-undelivered]");
    await expect.poll(() => text(print())).toBe(`Print on ${BAR_PRINTER.name}`);
    print()!.click();
    await expect.poll(() => reprint.mock.calls).toEqual([["wo-4"]]);
    expect(reprintTransaction).not.toHaveBeenCalled();
    expect(api.printReceipt).not.toHaveBeenCalled();
  });

  it.each([
    ["F1", "never sent", NOT_DELIVERED],
    ["R4", "never sent", NOT_DELIVERED],
    [
      "F1",
      "whose email may not have arrived",
      { ...NOT_DELIVERED, current: UNSURE, history: [UNSURE] },
    ],
  ] as const)(
    "prints the original of a full invoice (%s) %s, on the printer picked, where nothing was filed",
    async (invoiceType, _, deliveries) => {
      const invoicesOn = (printer: typeof BAR_PRINTER | null) => ({
        roles: [...noPrinter.roles, roleOf("invoice", printer, [BAR_PRINTER])],
      });
      const setDeviceEquipment = vi.fn().mockResolvedValue(invoicesOn(BAR_PRINTER));
      const { actions } = NOT_DELIVERED;
      const bar = { id: BAR_PRINTER.id, name: BAR_PRINTER.name, kind: "receipt" as const };
      const print = () =>
        setDeviceEquipment.mock.calls.length === 0
          ? null
          : { printers: [bar], designation: "original" as const };
      const [reprint, requestPrintDelivery] = [vi.fn(), vi.fn().mockResolvedValue({})];
      const { el, api } = await openOwing(
        {
          equipment: invoicesOn(null),
          bill: { invoiceType: "F1", recipient: ACME_SL },
          api: {
            ...corrects({ emailAvailable: true, correctionDue: { fullInvoice: true } }),
            reprint,
            requestPrintDelivery,
            setDeviceEquipment,
            getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "failed" }),
            getInvoiceDeliveries: vi.fn(async () => ({
              ...deliveries,
              actions: { ...actions, print: print() },
            })),
          },
        },
        [],
        { ...invoiceOf("120.00"), invoiceType },
      );
      await openStep(el);
      stepButton(el).click();
      await expect
        .poll(() => text(documentWindow(el)?.querySelector("[data-undelivered]")))
        .toBe(t("document.no_receipt_printer_assigned_invoice"));
      const shown = documentWindow(el)!;
      expect(text(shown.querySelector("wt-dialog"))).toContain("Bill issued");
      const picker = () => shown.querySelector<HTMLElement>("[data-test=invoice-printer-toggle]");
      await expect.poll(() => text(picker())).toContain("None");
      picker()!.click();
      await expect.poll(() => shown.querySelector("wt-combobox")).not.toBeNull();
      await chooseOption(shown.querySelector("wt-combobox")!, BAR_PRINTER.id);
      const button = () => shown.querySelector<HTMLElement>("[data-test=print-invoice]");
      await expect.poll(() => text(button())).toBe(`Print on ${BAR_PRINTER.name}`);
      expect(shown.querySelector("[data-undelivered]")).toBeNull();
      button()!.click();
      await expect
        .poll(() => requestPrintDelivery.mock.calls)
        .toEqual([["wo-4", BAR_PRINTER.id, expect.any(String)]]);
      expect([reprint.mock.calls, vi.mocked(api.printReceipt).mock.calls]).toEqual([[], []]);
    },
  );

  type Filed = Parameters<typeof openOwing>[2];
  it.each<[string, object, InvoiceDeliveryStatus | null, "printReceipt" | "reprint", Filed?]>([
    ["no printer was ever sent", { status: "not_queued" }, null, "printReceipt"],
    [
      "no printer was ever sent, correcting an earlier one",
      { status: "not_queued" },
      null,
      "reprint",
      {
        ...invoiceOf("120.00"),
        corrects: { invoiceNumber: "A/11", issuedAt: EMAILED.requestedAt },
      },
    ],
    ["whose print failed", { status: "failed", canRetry: false }, null, "reprint"],
    [
      "emailed, never printed",
      { status: "not_queued" },
      { ...NOT_DELIVERED, originalCompleted: true, history: [EMAILED] },
      "reprint",
    ],
  ])(
    "prints a receipt %s from Customer document, where nothing was filed",
    async (_, status, deliveries, by, filed) => {
      const reprint = vi.fn().mockResolvedValue(undefined);
      const { el, api } = await openOwing(
        {
          equipment: noPrinter,
          api: {
            reprint,
            setDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
            getReceiptPrintStatus: vi.fn().mockResolvedValue(status),
            getReceiptEmailDeliveries: vi.fn().mockResolvedValue(deliveries),
          },
        },
        [],
        filed ?? "nothing filed",
      );
      await openStep(el);
      stepButton(el).click();
      await expect
        .poll(() => text(documentWindow(el)?.querySelector("[data-test=invoice-printer-toggle]")))
        .toBe("Receipt printer: None");
      const shown = documentWindow(el)!;
      shown.querySelector<HTMLElement>("[data-test=invoice-printer-toggle]")!.click();
      await expect.poll(() => shown.querySelector("wt-combobox")).not.toBeNull();
      await chooseOption(shown.querySelector("wt-combobox")!, BAR_PRINTER.id);
      const print = () => shown.querySelector<HTMLElement>("[data-print-undelivered]");
      await expect.poll(() => text(print())).toBe(`Print on ${BAR_PRINTER.name}`);
      print()!.click();
      const calls = () => ({
        reprint: reprint.mock.calls,
        printReceipt: vi.mocked(api.printReceipt).mock.calls,
      });
      await expect.poll(calls).toEqual({ reprint: [], printReceipt: [], [by]: [["wo-4"]] });
    },
  );

  it.each([
    ["with a printer, saying Bill issued", true, "Bill issued"],
    ["that may not print, saying nothing, as nothing was issued or printed", false, ""],
  ])("closes with nothing filed on a till %s", async (_, prints, says) => {
    const api = corrects({ emailAvailable: true, correctionDue: { fullInvoice: false } });
    const { el, closeReopenedBill } = await openOwing({ prints, api }, [], "nothing filed");
    await openStep(el);
    stepButton(el).click();
    await expect.poll(() => step(el)).toBeNull();
    expect(closeReopenedBill.mock.calls).toEqual([printed()]);
    await expect.poll(() => tableOrder(el).bills[0]!.status).toBe("placed");
    await flush(el, 6);
    expect([issued(el), redLine(el), documentWindow(el)]).toEqual([says, "", undefined]);
  });

  it.each([
    ["with no address typed", true],
    ["where nothing can be emailed either", false],
  ])("closes on a till that may not print, %s, saying only Bill issued", async (_, email) => {
    const correctionDue = { fullInvoice: false };
    const { el, closeReopenedBill } = await openOwing(
      { prints: false, api: corrects({ emailAvailable: email, correctionDue }) },
      [],
      "listed",
    );
    expect(words(el)).toEqual(["Pay €9.50", "Close"]);
    await openStep(el);
    expect(onStep(el, "wt-segmented-control")).toBeNull();
    expect(step(el)!.step.invoiceOffered).toBe(email);
    stepButton(el).click();
    await expect.poll(() => step(el)).toBeNull();
    expect(closeReopenedBill.mock.calls).toEqual([printed()]);
    await expect.poll(() => issued(el)).toBe("Bill issued");
    expect([redLine(el), documentWindow(el)]).toEqual(["", undefined]);
  });

  it.each([
    ["pressed on it", true],
    ["pressed with the focus elsewhere", false],
  ])("puts the focus an unchanged Close held on the order's menu: %s", async (_, onButton) => {
    const { el } = await openOwing({ api: same() });
    pastEarlyPress();
    if (onButton) {
      right(el)!.focus();
      await userEvent.keyboard("{Enter}");
    } else right(el)!.click();
    await expect.poll(() => tableOrder(el).bills[0]!.status).toBe("placed");
    await expect.poll(() => right(el)).toBeUndefined();
    await flush(el, 6);
    expect(focused(el)?.hasAttribute("data-table-menu") ?? false).toBe(onButton);
  });

  it("puts the focus on the order's menu once the page has closed the bill", async () => {
    const { el } = await openOwing();
    await openStep(el);
    stepButton(el).focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => step(el)).toBeNull();
    await expect.poll(() => focused(el)?.hasAttribute("data-table-menu")).toBe(true);
  });

  it("leaves focus in the window that asks whether the table paid", async () => {
    const { el } = await openOwing({ bill: { fromCopy: true }, api: same() }, [copied]);
    pastEarlyPress();
    right(el)!.focus();
    await userEvent.keyboard("{Enter}");
    const asks = () => el.shadowRoot!.querySelector("till-copied-bill-dialog");
    await expect.poll(asks).not.toBeNull();
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(asks());
    await flush(el, 6);
    expect(el.shadowRoot!.activeElement).toBe(asks());
  });

  describe("beside Take payment, where Finish table is refused", () => {
    const refusal = (el: TillApp) =>
      order(el).querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-finish-refusal] [data-close-bill]",
      );
    const finishTable = () => vi.fn().mockRejectedValue({ code: "party.bill_outstanding" });
    async function finish(el: TillApp) {
      emit(tableOrder(el), "finish-table", {});
      await expect.poll(() => refusal(el)).not.toBeNull();
      expect(text(refusal(el))).toBe("Close");
      expect(order(el).querySelector("[data-finish-refusal] [data-print-bill]")).toBeNull();
      refusal(el)!.click();
    }

    it("opens the page for the bill on screen, and the refusal goes once it is issued", async () => {
      const { el } = await openOwing({ api: { finishTable: finishTable() } });
      await finish(el);
      await expect.poll(() => step(el)).not.toBeNull();
      await step(el)!.updateComplete;
      pastEarlyPress();
      stepButton(el).click();
      await expect.poll(() => issued(el)).toBe("Bill issued");
      expect(order(el).querySelector("[data-finish-refusal]")).toBeNull();
    });

    it.each([
      ["opens the page", due],
      ["closes an unchanged one", same()],
    ])("%s for a bill that is not on screen, once it is shown and read", async (_, options) => {
      const other = { ...billOf({ ...owes, workingOrderId: "wo-5", billNumber: 2 }) };
      const getInvoiceDeliveryOptions = vi.fn(async () => options.getInvoiceDeliveryOptions());
      const { el, closeReopenedBill } = await openOwing({
        others: [other],
        api: { finishTable: finishTable(), getInvoiceDeliveryOptions },
      });
      await flush(el, 6);
      const reads = () => getInvoiceDeliveryOptions.mock.calls.length;
      const before = reads();
      emit(tableOrder(el), "finish-table", {});
      await expect.poll(() => refusal(el)).not.toBeNull();
      await flush(el, 6);
      expect(reads()).toBe(before);
      refusal(el)!.click();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      if (options === due) await expect.poll(() => step(el)?.step.billName).toBe("Bill 2");
      else
        await expect
          .poll(() => closeReopenedBill.mock.calls)
          .toEqual([["wo-5", { how: "unchanged", expectedRevision: 7 }, signal]]);
    });

    it("leaves Close shut when the other bill has a pending refund", async () => {
      const other = billOf({ ...owes, hasPayments: true, workingOrderId: "wo-5", billNumber: 2 });
      const { el } = await openOwing({
        others: [other],
        api: {
          finishTable: finishTable(),
          getBillBalance: async (workingOrderId: string) =>
            balanceOf({
              ...(workingOrderId === "wo-5" && refundBalance("pending")),
              workingOrderId,
              outstanding: "9.50",
              overpaid: "0.00",
            }),
        },
      });
      await finish(el);
      await expect.poll(() => order(el).querySelector("[data-pay-refunding]")).not.toBeNull();
      await flush(el, 6);
      expect(step(el)).toBeNull();
    });

    it("waits for the bill just shown to be read before it closes", async () => {
      const other = { ...billOf({ ...owes, workingOrderId: "wo-5", billNumber: 2 }) };
      const read = deferred<void>();
      const getInvoiceDeliveryOptions = vi.fn(async (billId: string) => {
        if (billId === "wo-5") await read.promise;
        return same().getInvoiceDeliveryOptions();
      });
      const { el, closeReopenedBill } = await openOwing({
        others: [other],
        api: { finishTable: finishTable(), getInvoiceDeliveryOptions },
      });
      await finish(el);
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      await expect
        .poll(() => getInvoiceDeliveryOptions.mock.calls.some(([billId]) => billId === "wo-5"))
        .toBe(true);
      await flush(el, 6);
      expect(closeReopenedBill).not.toHaveBeenCalled();
      read.resolve();
      await expect
        .poll(() => closeReopenedBill.mock.calls)
        .toEqual([["wo-5", { how: "unchanged", expectedRevision: 7 }, signal]]);
    });
  });

  describe("and its customer", () => {
    const invoiced = { invoiceType: "F1" as const, recipient: ACME_SL };
    const NEW = { fullInvoice: false, files: "new" as const };
    const page = (el: TillApp) => el.shadowRoot!.querySelector("till-invoice-details-screen");

    /** A box that lets a customer wait on the bill, or takes them back. With nobody left waiting it
     * has `left` to correct. */
    async function openWaiting(setup: Setup, left: object) {
      const held: { box?: Awaited<ReturnType<typeof openPaid>>["box"] } = {};
      const waiting = () => held.box?.recipient ?? null;
      const makeFullInvoice = vi.fn(
        async (_: string, { recipient }: { recipient: typeof ACME_SL | null }) => {
          const invoiceType = recipient === null ? ("F2" as const) : ("F1" as const);
          Object.assign(held.box!, { recipient, invoiceType });
          held.box!.revision++;
          return { kind: recipient === null ? "changed_back" : "waiting" };
        },
      );
      const opened = await openOwing({
        ...setup,
        api: {
          getInvoiceDeliveryOptions: vi.fn(async () => ({
            printers: [],
            emailAvailable: true,
            ...((held.box ? waiting() : setup.bill?.recipient) ? { correctionDue: NEW } : left),
          })),
          getFindBill: vi.fn(async () => billRow({ workingOrderId: "wo-4", saleId: "sale-1" })),
          readCustomerChange: vi.fn(async () =>
            changeView({ reopened: true, customer: null, offered: false }),
          ),
          previewFullInvoice: vi.fn(async () => ({
            reopened: true,
            ...(waiting() && { waiting: { customer: waiting() } }),
          })),
          makeFullInvoice,
          ...setup.api,
        },
      });
      held.box = opened.box;
      return { ...opened, makeFullInvoice };
    }
    const boxWords = (el: TillApp) => text(stepLine(el).querySelector("[data-pay-invoice-text]"));
    const settled = (el: TillApp) =>
      expect
        .poll(() => [step(el)?.busy, step(el)?.step.waiting])
        .toEqual([false, false])
        .then(() => step(el)!.updateComplete);

    it("opens the page when only a new customer waits, and prints their invoice", async () => {
      const { el, closeReopenedBill } = await openWaiting({ bill: invoiced }, {});
      await openStep(el);
      expect(boxWords(el)).toBe("Full invoice · Acme SL");
      expect(onStep(el, "wt-segmented-control").options.map(({ label }) => label)).toEqual([
        "Print invoice",
        "Email invoice",
      ]);
      stepButton(el).click();
      await expect.poll(() => step(el)).toBeNull();
      expect(closeReopenedBill.mock.calls).toEqual([printed()]);
    });

    it("chooses a customer over the page, comes back to it, and closes at the new revision", async () => {
      const correctionDue = { fullInvoice: false };
      const { el, closeReopenedBill } = await openWaiting({}, { correctionDue });
      await openStep(el);
      stepLine(el).querySelector<HTMLElement>("[data-full-invoice-instead]")!.click();
      await expect.poll(() => page(el)).not.toBeNull();
      await page(el)!.updateComplete;
      expect([page(el)!.backLabel, page(el)!.overPay]).toEqual(["Close", true]);
      expect(step(el)).not.toBeNull();
      await fillInvoice(page(el)!, { ...SPANISH_CUSTOMER, legalName: "Beta SL" });
      await useFullInvoice(el, page(el)!);
      await expect.poll(() => page(el)).toBeNull();
      await settled(el);
      expect(boxWords(el)).toBe("Full invoice · Beta SL");
      await expect
        .poll(() => stepLine(el).activeElement?.hasAttribute("data-change-invoice"))
        .toBe(true);
      pastEarlyPress();
      stepButton(el).click();
      await expect.poll(() => step(el)).toBeNull();
      expect(closeReopenedBill.mock.calls).toEqual([printed(8)]);
    });

    it.each([
      [
        "prints the receipt where something else changed",
        { correctionDue: { fullInvoice: false } },
      ],
      ["issues nothing where nothing else changed", { nothingToCorrect: true }],
    ])("takes the receipt instead, and %s", async (_, left) => {
      const { el, makeFullInvoice, closeReopenedBill } = await openWaiting(
        { bill: invoiced },
        left,
      );
      await openStep(el);
      stepLine(el).querySelector<HTMLElement>("[data-receipt-instead]")!.click();
      await expect.poll(() => makeFullInvoice.mock.calls.length).toBe(1);
      expect(makeFullInvoice.mock.calls[0]!.slice(0, 2)).toEqual([
        "sale-1",
        { recipient: null, reopened: true },
      ]);
      await expect.poll(() => step(el)!.step.invoice).toBeNull();
      await settled(el);
      await expect
        .poll(() => stepLine(el).activeElement?.hasAttribute("data-full-invoice-instead"))
        .toBe(true);
      const prints = "correctionDue" in left;
      expect(onStep(el, "wt-segmented-control") !== null).toBe(prints);
      pastEarlyPress();
      stepButton(el).click();
      await expect.poll(() => step(el)).toBeNull();
      expect(closeReopenedBill.mock.calls).toEqual([
        prints ? printed(8) : ["wo-4", { how: "unchanged", expectedRevision: 8 }, signal],
      ]);
      await flush(el, 6);
      expect(issued(el)).toBe(prints ? "Bill issued" : "");
    });

    it("takes the receipt instead where neither can be printed or emailed, then offers no full invoice", async () => {
      let receipt = false;
      const { el, makeFullInvoice } = await openWaiting(
        {
          prints: false,
          bill: invoiced,
          api: {
            getInvoiceDeliveryOptions: vi.fn(async () => ({
              printers: [],
              emailAvailable: false,
              correctionDue: receipt ? { fullInvoice: false } : NEW,
            })),
          },
        },
        {},
      );
      await openStep(el);
      expect(text(onStep(el, ".receipt-unavailable" as "p"))).toBe(
        "The invoice cannot be printed or emailed.",
      );
      receipt = true;
      stepLine(el).querySelector<HTMLElement>("[data-receipt-instead]")!.click();
      await expect.poll(() => makeFullInvoice.mock.calls.length).toBe(1);
      await expect.poll(() => step(el)!.step.invoice).toBeNull();
      await settled(el);
      expect(text(onStep(el, ".receipt-unavailable" as "p"))).toBe(
        "The receipt cannot be printed or emailed.",
      );
      expect(onStep(el, "till-pay-invoice-line")).toBeNull();
      await expect
        .poll(() => step(el)!.shadowRoot!.activeElement?.hasAttribute("data-close-bill"))
        .toBe(true);
    });

    it("offers no receipt over the simplified-invoice limit", async () => {
      const { el } = await openWaiting({ bill: invoiced, limit: "100.00" }, {});
      await openStep(el);
      expect(step(el)!.step.invoice?.receiptAllowed).toBe(false);
    });

    it("offers no receipt for a bill that already has a full invoice", async () => {
      const correctionDue = { fullInvoice: true };
      const { el } = await openOwing({
        bill: invoiced,
        api: corrects({ emailAvailable: true, correctionDue }),
      });
      await openStep(el);
      expect(step(el)!.step.invoice).toMatchObject({ name: "Acme SL", receiptAllowed: false });
    });

    it("says on the page why the customer could not be read or taken back", async () => {
      const getFindBill = vi.fn().mockRejectedValue(lostAnswer());
      const { el } = await openWaiting({ bill: invoiced, api: { getFindBill } }, {});
      await openStep(el);
      for (const choice of ["change-invoice", "receipt-instead"]) {
        stepLine(el).querySelector<HTMLElement>(`[data-${choice}]`)!.click();
        await expect.poll(() => stepRefusal(el)).toBe("The box did not answer.");
        await settled(el);
      }
      expect([page(el), redLine(el)]).toEqual([null, ""]);
      expect(getFindBill).toHaveBeenCalledTimes(2);
    });
  });
});

it("keeps the buttons greyed until the closed bill has been read again", async () => {
  const { el, api, box } = await openPaid();
  let answer!: () => void;
  const read = new Promise<PartyBill[]>((resolve) => {
    answer = () => resolve([billOf({ ...paid, status: box.status })]);
  });
  vi.mocked(api.getPartyBills).mockReturnValue(read);
  press(el, "print");
  await expect.poll(() => api.printReceipt).toHaveBeenCalled();
  await flush(el);
  expect(foot(el).map((button) => button.disabled)).toEqual([true, true]);
  answer();
  await expect.poll(() => words(el)).toEqual(["Finish table"]);
});

it("with no printer, closes the bill and opens the window that prints on the one picked", async () => {
  const setDeviceEquipment = vi.fn().mockResolvedValue(receiptPrinterEquipment());
  const { el, api } = await openPaid({
    equipment: noPrinter,
    api: {
      setDeviceEquipment,
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      getReceiptEmailDeliveries: vi.fn().mockResolvedValue(NOT_DELIVERED),
    },
  });
  press(el, "print");
  await expect
    .poll(() => text(documentWindow(el)?.querySelector("wt-dialog")))
    .toContain("Bill closed.");
  const shown = documentWindow(el)!;
  expect(text(shown.querySelector("[data-undelivered]"))).toBe(
    "No receipt printer is assigned to this device.",
  );
  await expect.poll(() => words(el)).toEqual(["Finish table"]);
  expect(api.printReceipt).not.toHaveBeenCalled();
  const picker = () => shown.querySelector<HTMLElement>("[data-test=invoice-printer-toggle]");
  await expect.poll(() => text(picker())).toBe("Receipt printer: None");
  picker()!.click();
  await expect.poll(() => shown.querySelector("wt-combobox")).not.toBeNull();
  await chooseOption(shown.querySelector("wt-combobox")!, BAR_PRINTER.id);
  const print = () => shown.querySelector<HTMLElement>("[data-print-undelivered]");
  await expect.poll(() => text(print())).toBe(`Print on ${BAR_PRINTER.name}`);
  print()!.click();
  await expect.poll(() => vi.mocked(api.printReceipt).mock.calls).toEqual([["wo-4"]]);
});

it("closes and emails from the window, which says so on its button", async () => {
  const requestEmailDelivery = vi.fn().mockResolvedValue({ status: "queued" });
  const { el, api } = await openPaid({ prints: false, api: { requestEmailDelivery } });
  press(el, "email");
  await expect.poll(() => emailWindow(el)).not.toBeNull();
  expect(emailWindow(el)!.labels.send).toBe("Email receipt");
  expect(api.closeZeroBill).not.toHaveBeenCalled();
  void emailWindow(el)!.send!(ANA);
  await expect.poll(() => words(el)).toEqual(["Finish table"]);
  expect(emailWindow(el)).toBeNull();
  expect(requestEmailDelivery.mock.calls).toEqual([["wo-4", ANA, expect.any(String)]]);
});

it("saves a full invoice's way at the bill's revision before it closes", async () => {
  const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 8 });
  const { el, api } = await openPaid({
    bill: { ...acme, revision: 7 },
    api: { setOrderInvoiceChoice },
  });
  press(el, "print");
  await expect.poll(() => api.closeZeroBill).toHaveBeenCalledOnce();
  expect(setOrderInvoiceChoice.mock.calls[0]!.slice(0, 2)).toEqual([
    "wo-4",
    {
      revision: 7,
      invoiceType: "F1",
      recipient: acme.recipient,
      delivery: { medium: "receipt" },
      expectedEdit: expect.objectContaining({ billId: "wo-4" }),
    },
  ]);
  expect(vi.mocked(api.closeZeroBill).mock.calls[0]![1]).toMatchObject({
    shownInvoice: { taxId: "B12345678" },
  });
});

it("says why the box refused, and draws the bill as it now is", async () => {
  const { el, box } = await openPaid({
    api: {
      closeZeroBill: vi.fn(async () => {
        Object.assign(box, { status: "placed", invoiceNumber: "A/1" });
        throw { code: "working_order.not_open", status: 409 };
      }),
    },
  });
  press(el, "print");
  await expect.poll(() => words(el)).toContainEqual(expect.stringContaining("Pay"));
  expect(footBar(el)).toContain("This bill is no longer open");
});

it.each(["print", "email"])(
  "delivers the receipt of a bill closed by a press that got no answer (%s)",
  async (way) => {
    const requestEmailDelivery = vi.fn().mockResolvedValue({ status: "queued" });
    const { el, api, box } = await openPaid({ api: { requestEmailDelivery } });
    vi.mocked(api.closeZeroBill).mockImplementationOnce(async () => {
      box.status = "settled";
      throw new TypeError("Failed to fetch");
    });
    press(el, way);
    if (way === "email") {
      await expect.poll(() => emailWindow(el)).not.toBeNull();
      void emailWindow(el)!.send!(ANA);
    }
    await expect.poll(() => words(el)).toEqual(["Finish table"]);
    await expect
      .poll(() => [vi.mocked(api.printReceipt).mock.calls, requestEmailDelivery.mock.calls])
      .toEqual(
        way === "print" ? [[["wo-4", OWED_PRINT]], []] : [[], [["wo-4", ANA, expect.any(String)]]],
      );
    await expect.poll(() => emailWindow(el)).toBeNull();
    expect(footBar(el)).not.toContain("did not answer");
  },
);

it("asks about a bill copied from the old box instead of refusing it", async () => {
  const cause = { code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" };
  const { el } = await openPaid({
    bill: { fromCopy: true },
    api: { closeZeroBill: vi.fn().mockRejectedValue(cause) },
  });
  press(el, "print");
  await expect.poll(() => el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull();
  expect(tableOrder(el).shadowRoot!.querySelector("[data-order-foot-bar] [role=alert]")).toBeNull();
});

/** A box that closes the bill only once its table has answered about allergies. */
async function openUnanswered() {
  const requestEmailDelivery = vi.fn().mockResolvedValue({ status: "queued" });
  const target = { kind: "lines" as const, orderId: "wo-4", lineNos: [] };
  const previewPartyAllergy = vi.fn().mockResolvedValue(allergyView(null, target));
  const savePartyAllergy = vi.fn().mockResolvedValue(allergyView("none"));
  const opened = await openPaid({
    api: { requestEmailDelivery, previewPartyAllergy, savePartyAllergy },
  });
  vi.mocked(opened.api.closeZeroBill).mockRejectedValueOnce({
    code: "allergy.unanswered",
    status: 409,
    partyId: "v1",
  });
  const question = () => opened.el.shadowRoot!.querySelector("till-party-allergy-dialog");
  const answer = (button: string) =>
    userEvent.click(question()!.shadowRoot!.querySelector<HTMLElement>(button)!);
  return { ...opened, requestEmailDelivery, savePartyAllergy, question, answer };
}

it.each(["print", "email"])(
  "asks about allergies before closing a bill that still has a dish to send, then closes it once (%s)",
  async (way) => {
    const { el, api, requestEmailDelivery, savePartyAllergy, question, answer } =
      await openUnanswered();
    press(el, way);
    if (way === "email") {
      await expect.poll(() => emailWindow(el)).not.toBeNull();
      void emailWindow(el)!.send!(ANA);
    }
    await expect.poll(question).not.toBeNull();
    expect(footBar(el)).not.toContain("allergy answer");
    await answer("[data-none]");
    await expect.poll(() => words(el)).toEqual(["Finish table"]);
    expect(savePartyAllergy.mock.calls[0]).toMatchObject([
      "v1",
      { paymentOrderId: "wo-4", allergy: { party: { answer: "none" } } },
      {},
    ]);
    const closes = vi.mocked(api.closeZeroBill).mock.calls;
    expect(closes).toHaveLength(2);
    expect(closes[1]).toEqual(closes[0]);
    expect([
      vi.mocked(api.printReceipt).mock.calls.length,
      requestEmailDelivery.mock.calls.length,
    ]).toEqual(way === "print" ? [1, 0] : [0, 1]);
  },
);

it("leaves the bill open, its buttons ready, when the question about allergies is cancelled", async () => {
  const { el, api, savePartyAllergy, question, answer } = await openUnanswered();
  press(el, "print");
  await expect.poll(question).not.toBeNull();
  await answer("[data-cancel]");
  await expect.poll(() => foot(el).map((button) => button.disabled)).toEqual([false, false]);
  expect(question()).toBeNull();
  expect(words(el)).toEqual(PAIR);
  expect(api.closeZeroBill).toHaveBeenCalledOnce();
  expect(savePartyAllergy).not.toHaveBeenCalled();
  expect(api.printReceipt).not.toHaveBeenCalled();
});

it("closes nothing while the bill's edit is unknown", async () => {
  const { el, api } = await openPaid();
  drafts.drafts.length = 0;
  vi.spyOn(
    (el as unknown as { viewOptions: { draftSync: { expectedEditFor(id: string): unknown } } })
      .viewOptions.draftSync,
    "expectedEditFor",
  ).mockReturnValue(null);
  press(el, "print");
  await expect.poll(() => footBar(el)).toContain("changed");
  expect(api.closeZeroBill).not.toHaveBeenCalled();
});

const ACME = "Full invoice · Acme SL";
const WITH_RECEIPT = [ACME, "Change", "Receipt instead"];
const NO_RECEIPT = [ACME, "Change"];
const PAIR = ["Print receipt", "Email receipt"];
const INVOICE_PAIR = ["Print invoice", "Email invoice"];
type Setup = NonNullable<Parameters<typeof openPaid>[0]>;
const toPaper = { ...acme, invoiceDelivery: { medium: "receipt" as const } };
/** The €120.00 bill brought to €0.00 by a discount. */
const free = { ...toPaper, total: "0.00", hasPayments: false };
const advance = { payments: [{ ...paymentOf({ applied: "120.00" }), hasTicket: true as const }] };
const ordinary = { payments: [paymentOf({ applied: "120.00" })] };
const givenBack = {
  total: "0.00",
  received: "0.00",
  payments: [
    paymentOf({
      applied: "120.00",
      refunds: [{ state: "completed", appliedAmount: "120.00", tipAmount: "0.00" }] as never,
    }),
  ],
};
it.each([
  [true, true],
  [false, true],
  [true, false],
])("closes a table bill, empty %s, kept tip %s", async (empty, kept) => {
  const { innerWidth, innerHeight } = window;
  await browserPage.viewport(390, 844);
  try {
    const { el, api } = await openPaid({
      smallScreen: true,
      bill: { total: "0.00", ...(kept && { holdsMoney: true }) },
      balance: !kept
        ? givenBack
        : {
            ...givenBack,
            tips: "1.00",
            payments: [paymentOf({ applied: "0.00", tip: "1.00" })],
          },
      api: {
        readCurrentOrders: vi.fn(async () => ({
          ...NO_ORDERS,
          ungrouped: empty ? [] : [row(tarta.id, "Cake", "1.000", { netAmount: "0.00" })],
        })),
        getTabLines: vi.fn(async () => ({
          lines: empty ? [] : [{ ...tarta, unitPriceGross: "0.00" }],
          revision: 0,
        })),
        ...(empty && { closeZeroBill: vi.fn(async () => undefined) }),
      },
    });
    expect(tableOrder(el).shadowRoot!.querySelector("[data-menu-sheet]:not([hidden])")).toBeNull();
    expect(words(el)).toEqual(empty ? ["Close bill"] : PAIR);
    press(el, empty ? "close" : "print");
    await expect.poll(() => vi.mocked(api.closeZeroBill).mock.calls.length).toBe(1);
    expect(vi.mocked(api.closeZeroBill).mock.calls[0]![1].emptyAfterPayment).toBe(
      empty || undefined,
    );
  } finally {
    await browserPage.viewport(innerWidth, innerHeight);
  }
});

const FREE: Setup = { bill: free };
const ADVANCE: Setup = { bill: toPaper, balance: advance, limit: "120.00" };
const ORDINARY: Setup = { bill: toPaper, balance: ordinary };
const UNREAD: Setup = {
  bill: toPaper,
  api: { getBillBalance: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) },
};
const OVER_LIMIT: Setup = { bill: toPaper, balance: advance, limit: "119.99" };
const GIVEN_BACK: Setup = { bill: { ...toPaper, total: "0.00" }, balance: givenBack };
const sent = (setup: Setup): Setup => ({ ...setup, bill: { ...setup.bill, status: "placed" } });

it.each<[string, Setup, string[] | null]>([
  ["at 0.00 with no payment", FREE, WITH_RECEIPT],
  ["an advance covers, at the most a receipt may be", ADVANCE, WITH_RECEIPT],
  ["an advance covers, too large for a receipt", OVER_LIMIT, NO_RECEIPT],
  ["at 0.00 whose payment was given back in full", GIVEN_BACK, NO_RECEIPT],
  ["ordinary money covers", ORDINARY, NO_RECEIPT],
  ["whose payments could not be read", UNREAD, NO_RECEIPT],
  ["set up as a receipt", {}, null],
])("shows the full invoice above the closing buttons of a bill %s", async (_, setup, expected) => {
  const { el } = await openPaid(setup);
  expect(invoiceShown(el)).toEqual(expected);
  expect(words(el)).toEqual(expected === null ? PAIR : INVOICE_PAIR);
  if (expected === null) return;
  const { bottom } = invoiceLine(el)!.getBoundingClientRect();
  expect(bottom).toBeLessThanOrEqual(foot(el)[0]!.getBoundingClientRect().top);
});

const tea = {
  id: "tea",
  menuItemId: "offer-tea",
  menuId: "cat-default",
  name: "Tea",
  pricingUnit: "each" as const,
  unitPrice: "2.00",
  category: null,
  allergens: null,
};

it("asks for the address in a window that says it emails the full invoice", async () => {
  const { el } = await openPaid({ bill: toPaper });
  press(el, "email");
  await expect.poll(() => emailWindow(el)?.labels.send).toBe("Email invoice");
});

it("draws no invoice box while a dish is not sent", async () => {
  const { el } = await openPaid(FREE);
  expect(invoiceShown(el)).toEqual(WITH_RECEIPT);
  tableOrder(el).draftStore!.addProduct(tea, "1");
  await expect.poll(() => words(el)).not.toEqual(INVOICE_PAIR);
  expect(invoiceShown(el)).toBeNull();
});

it("shows each bill's own invoice once that bill is open", async () => {
  const recipient = { ...acme.recipient, legalName: "Beta SL" };
  const second = { ...paid, ...free, recipient, workingOrderId: "wo-5", billNumber: 2 };
  const { el } = await openPaid({ ...FREE, others: [billOf(second)] });
  expect(invoiceShown(el)![0]).toBe(ACME);
  emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-5" });
  await expect.poll(() => invoiceShown(el)?.[0]).toBe("Full invoice · Beta SL");
  expect(words(el)).toEqual(INVOICE_PAIR);
});

it.each([
  ["paper", "print", toPaper, "Print invoice", ACME],
  ["email", "email", acme, "Email invoice", `${ACME}Emailed to ${ANA}`],
])(
  "closes an invoice saved for %s only that way, saving nothing, on a till that may not take orders",
  async (_, way, bill, word, box) => {
    const setOrderInvoiceChoice = vi.fn();
    const { el, api } = await openPaid({ bill, orders: false, api: { setOrderInvoiceChoice } });
    expect(words(el)).toEqual([word]);
    expect(invoiceShown(el)).toEqual([box]);
    press(el, way);
    await expect.poll(() => words(el)).toEqual(["Finish table"]);
    expect(emailWindow(el)).toBeNull();
    expect(setOrderInvoiceChoice).not.toHaveBeenCalled();
    expect(vi.mocked(api.closeZeroBill).mock.calls).toEqual([
      ["wo-4", expect.objectContaining({ shownInvoice: { taxId: "B12345678" } })],
    ]);
    if (way === "print") return expect(api.printReceipt).toHaveBeenCalledOnce();
    expect(api.getInvoiceDeliveries).toHaveBeenCalledWith("wo-4");
    expect(api.printReceipt).not.toHaveBeenCalled();
  },
);

it("offers a receipt both ways on a till that may not take orders", async () => {
  const { el } = await openPaid({ orders: false });
  expect(words(el)).toEqual(PAIR);
  expect(invoiceShown(el)).toBeNull();
});

const choose = (el: TillApp, choice: "change-invoice" | "receipt-instead") =>
  invoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-${choice}]`)!.click();
const off = (el: TillApp) => foot(el).map(({ disabled }) => disabled);
const greyed = (el: TillApp) =>
  [...invoiceLine(el)!.shadowRoot!.querySelectorAll("wt-button")].map((each) => each.unavailable);
const focused = (el: TillApp) => tableOrder(el).shadowRoot!.activeElement;
const lostAnswer = new TypeError("Failed to fetch");
/** Presses everything in the foot, which must do nothing. */
const pressAll = async (el: TillApp) => {
  press(el, "print");
  press(el, "email");
  choose(el, "receipt-instead");
  choose(el, "change-invoice");
  await flush(el, 6);
};

it("saves a receipt instead, waits for the bill and its dishes, then closes it as a receipt", async () => {
  const { el, api } = await openPaid({ bill: { ...free, revision: 7 } });
  const save = vi.mocked(api.setOrderInvoiceChoice);
  const [answer, dishes] = [deferred<void>(), deferred<void>()];
  const saveNow = save.getMockImplementation()!;
  save.mockImplementationOnce(async (...args) => {
    await answer.promise;
    return saveNow(...args);
  });
  choose(el, "receipt-instead");
  await expect.poll(() => off(el)).toEqual([true, true]);
  await expect.poll(() => greyed(el)).toEqual([true, true]);
  await pressAll(el);
  const readDishes = vi.mocked(api.getTabLines).getMockImplementation()!;
  vi.mocked(api.getTabLines).mockImplementation(async (id) => {
    await dishes.promise;
    return readDishes(id);
  });
  const reads = vi.mocked(api.getPartyBills).mock.calls.length;
  answer.resolve();
  await expect.poll(() => vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  await flush(el, 6);
  expect([words(el), off(el)]).toEqual([PAIR, [true, true]]);
  press(el, "print");
  await flush(el, 6);
  expect(api.closeZeroBill).not.toHaveBeenCalled();
  dishes.resolve();
  await expect.poll(() => off(el)).toEqual([false, false]);
  expect([words(el), invoiceShown(el)]).toEqual([PAIR, null]);
  await expect.poll(() => focused(el)?.hasAttribute("data-table-menu")).toBe(true);
  expect(emailWindow(el)).toBeNull();
  press(el, "print");
  await expect.poll(() => words(el)).toEqual(["Finish table"]);
  const expectedEdit = expect.objectContaining({ billId: "wo-4" });
  expect(save.mock.calls.map((call) => call.slice(0, 2))).toEqual([
    ["wo-4", { revision: 7, invoiceType: "F2", recipient: null, expectedEdit }],
  ]);
  expect(vi.mocked(api.closeZeroBill).mock.calls).toEqual([
    ["wo-4", expect.objectContaining({ shownInvoice: null })],
  ]);
});

it("refuses Finish table while a receipt instead is being saved, then closes as a receipt", async () => {
  const stillOpen = { code: "party.bill_outstanding", status: 409 };
  const finishTable = vi.fn().mockRejectedValue(stillOpen);
  const { el, api } = await openPaid({ ...ADVANCE, api: { finishTable } });
  const finish = async () => {
    emit(tableOrder(el), "finish-table");
    await flush(el, 10);
    el.shadowRoot!.querySelector<HTMLElement>("[data-finish-settled]")?.click();
    await flush(el, 10);
  };
  const save = holdBack(api, "setOrderInvoiceChoice");
  choose(el, "receipt-instead");
  await finish();
  expect(api.closeZeroBill).not.toHaveBeenCalled();
  const said = tableOrder(el).shadowRoot!.querySelector("[data-finish-refusal]");
  expect(text(said)).toContain("A bill for this table is still unpaid.");
  save.resolve();
  await expect.poll(() => off(el)).toEqual([false, false]);
  await finish();
  await expect
    .poll(() => vi.mocked(api.closeZeroBill).mock.calls)
    .toEqual([["wo-4", expect.objectContaining({ shownInvoice: null })]]);
});

const beta = { ...acme.recipient, legalName: "Beta SL", taxId: "B87654321" };
it.each<[string, unknown, Partial<PartyBill>, string, string | undefined]>([
  ["no answer, though it was saved", lostAnswer, {}, "The box did not answer.", undefined],
  ["no answer, and not saved", lostAnswer, toPaper, "The box did not answer.", ACME],
  [
    "a refusal because a payment is held",
    { code: "invoice.choice_locked", status: 409 },
    toPaper,
    codeMessage("invoice.choice_locked"),
    ACME,
  ],
  [
    "a refusal because another till changed the bill",
    { code: "working_order.out_of_date", status: 409 },
    { ...toPaper, recipient: beta, revision: 1 },
    "Someone else changed this order.",
    "Full invoice · Beta SL",
  ],
])(
  "says why a receipt instead failed, and closes nothing: %s",
  async (_, cause, now, said, box) => {
    const { el, api, box: stored } = await openPaid(FREE);
    vi.mocked(api.setOrderInvoiceChoice).mockImplementationOnce(async () => {
      Object.assign(stored, { invoiceType: "F2", recipient: null, ...now });
      throw cause;
    });
    choose(el, "receipt-instead");
    await expect.poll(() => footBar(el)).toContain(said);
    await expect.poll(() => off(el)).toEqual([false, false]);
    expect(invoiceShown(el)?.[0]).toBe(box);
    expect(words(el)).toEqual(box === undefined ? PAIR : INVOICE_PAIR);
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
    expect(api.closeZeroBill).not.toHaveBeenCalled();
  },
);

const page = (el: TillApp) => el.shadowRoot!.querySelector("till-invoice-details-screen");
const receiptOnPage = (el: TillApp) =>
  page(el)!.shadowRoot!.querySelector<HTMLElement>("[data-invoice-simplified]");
/** Opens the customer page from the invoice box, or from the order's own menu. */
async function openPage(el: TillApp, from: "box" | "menu" = "box") {
  if (from === "box") choose(el, "change-invoice");
  else emit(tableOrder(el), "choose-bill-invoice", { workingOrderId: "wo-4", revision: 0 });
  await expect.poll(() => page(el)).not.toBeNull();
  await page(el)!.updateComplete;
}
const saveBeta = (el: TillApp) =>
  emit(page(el)!, "invoice-recipient-confirm", {
    invoiceType: "F1",
    recipient: beta,
    delivery: { medium: "receipt" },
  });
const onChange = (el: TillApp) =>
  expect
    .poll(() => invoiceLine(el)?.shadowRoot!.activeElement?.hasAttribute("data-change-invoice"))
    .toBe(true);
/** Holds back the next answer to `method`, which is worked out once it is let go. */
function holdBack(
  api: TillApi,
  method: "setOrderInvoiceChoice" | "getPartyBills" | "closeZeroBill",
) {
  const gate = deferred<void>();
  const answer = vi.mocked(api[method] as (...args: unknown[]) => Promise<unknown>);
  const now = answer.getMockImplementation()!;
  answer.mockImplementationOnce(async (...args) => {
    await gate.promise;
    return now(...args);
  });
  return gate;
}

it.each<[string, Setup, boolean]>([
  ["at 0.00 with no payment", FREE, true],
  ["an advance covers, within the limit", ADVANCE, true],
  ["an advance covers, too large for a receipt", OVER_LIMIT, false],
  ["at 0.00 whose payment was given back in full", GIVEN_BACK, false],
  ["ordinary money covers", ORDINARY, false],
  ["whose payments could not be read", UNREAD, false],
  ["sent from a Counter, at 0.00 with no payment", sent(FREE), true],
  ["sent from a Counter, ordinary money covers", sent(ORDINARY), false],
  ["sent from a Counter, at 0.00 whose payment was given back in full", sent(GIVEN_BACK), false],
])("offers a receipt on the customer page of a bill %s only where the box does", async (...row) => {
  const [, setup, offered] = row;
  for (const from of ["box", "menu"] as const) {
    const { el } = await openPaid(setup);
    await openPage(el, from);
    expect(receiptOnPage(el) !== null).toBe(offered);
    cleanupWidgets();
  }
});

it("keeps the page's receipt on a bill with money left to pay", async () => {
  const bill = { ...toPaper, outstanding: "20.00" };
  const { el } = await openPaid({ bill, balance: { ...ordinary, outstanding: "20.00" } });
  expect(invoiceShown(el)).toBeNull();
  await openPage(el, "menu");
  expect(receiptOnPage(el)).not.toBeNull();
});

it("saves a receipt chosen on the customer page, and leaves focus on the order's menu", async () => {
  const { el, api } = await openPaid(FREE);
  await openPage(el);
  receiptOnPage(el)!.click();
  await expect.poll(() => page(el)).toBeNull();
  await expect.poll(() => [off(el), invoiceShown(el)]).toEqual([[false, false], null]);
  expect(words(el)).toEqual(PAIR);
  await expect.poll(() => focused(el)?.hasAttribute("data-table-menu")).toBe(true);
  expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
  expect(api.closeZeroBill).not.toHaveBeenCalled();
});

it("closes nothing between a changed customer's save and the bill being read again", async () => {
  const { el, api } = await openPaid(FREE);
  await openPage(el);
  const read = holdBack(api, "getPartyBills");
  saveBeta(el);
  await expect.poll(() => page(el)).toBeNull();
  expect([words(el), off(el)]).toEqual([INVOICE_PAIR, [true, true]]);
  await expect.poll(() => greyed(el)).toEqual([true, true]);
  await pressAll(el);
  expect(page(el)).toBeNull();
  read.resolve();
  await expect.poll(() => off(el)).toEqual([false, false]);
  expect([words(el), invoiceShown(el)?.[0]]).toEqual([INVOICE_PAIR, "Full invoice · Beta SL"]);
  await onChange(el);
  press(el, "print");
  await expect.poll(() => words(el)).toEqual(["Finish table"]);
  expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
  expect(vi.mocked(api.closeZeroBill).mock.calls).toEqual([
    ["wo-4", expect.objectContaining({ shownInvoice: { taxId: "B87654321" } })],
  ]);
});

/** Goes back from the customer page, dropping what was typed. */
async function leavePage(el: TillApp) {
  await pageEntry(/\/bill\/wo-4\/window\/1$/);
  history.back();
  await flush(el, 6);
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
  question?.shadowRoot?.querySelector<HTMLElement>("[data-choice=discard]")?.click();
  await expect.poll(() => page(el)).toBeNull();
}

it.each([
  ["Receipt instead", "setOrderInvoiceChoice"],
  ["Print receipt", "closeZeroBill"],
] as const)("keeps a bill's buttons grey over a visit to another bill: %s", async (_, method) => {
  const second = { ...paid, ...free, recipient: beta, workingOrderId: "wo-5", billNumber: 2 };
  const { el, api } = await openPaid({ ...FREE, others: [billOf(second)] });
  const answer = holdBack(api, method);
  if (method === "closeZeroBill") press(el, "print");
  else choose(el, "receipt-instead");
  await expect.poll(() => api[method]).toHaveBeenCalledOnce();
  await switchToBill(tableOrder(el), "wo-5");
  await expect.poll(() => invoiceShown(el)?.[0]).toBe("Full invoice · Beta SL");
  await expect.poll(() => off(el)).toEqual([false, false]);
  await switchToBill(tableOrder(el), "wo-4");
  await expect.poll(() => invoiceShown(el)?.[0]).toBe(ACME);
  await flush(el, 6);
  expect(off(el)).toEqual([true, true]);
  await pressAll(el);
  const calls = [api.setOrderInvoiceChoice, api.closeZeroBill].map(
    (each) => vi.mocked(each).mock.calls.length,
  );
  expect(calls).toEqual(method === "closeZeroBill" ? [0, 1] : [1, 0]);
  answer.resolve();
  if (method === "closeZeroBill") return expect.poll(() => words(el)).toEqual(["Finish table"]);
  await expect.poll(() => [off(el), invoiceShown(el)]).toEqual([[false, false], null]);
});

it("ignores a second receipt on the customer page until the first is known", async () => {
  const { el, api } = await openPaid(FREE);
  await openPage(el);
  const read = holdBack(api, "getPartyBills");
  const save = vi.mocked(api.setOrderInvoiceChoice).mockRejectedValueOnce(lostAnswer);
  const reads = vi.mocked(api.getPartyBills).mock.calls.length;
  receiptOnPage(el)!.click();
  await expect.poll(() => vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  receiptOnPage(el)!.click();
  await flush(el, 6);
  expect(save).toHaveBeenCalledOnce();
  await leavePage(el);
  expect(off(el)).toEqual([true, true]);
  read.resolve();
  await expect.poll(() => off(el)).toEqual([false, false]);
  expect(invoiceShown(el)?.[0]).toBe(ACME);
  expect(api.closeZeroBill).not.toHaveBeenCalled();
});

it("reads the bill again when staff go back while a changed customer is being saved", async () => {
  const { el, api } = await openPaid(FREE);
  await openPage(el);
  const save = holdBack(api, "setOrderInvoiceChoice");
  saveBeta(el);
  await flush(el);
  await leavePage(el);
  await expect.poll(() => off(el)).toEqual([true, true]);
  save.resolve();
  await expect.poll(() => off(el)).toEqual([false, false]);
  expect(invoiceShown(el)?.[0]).toBe("Full invoice · Beta SL");
  expect(api.closeZeroBill).not.toHaveBeenCalled();
});

it("reads the bill again when a changed customer's save gets no answer", async () => {
  const { el, api, box } = await openPaid(FREE);
  await openPage(el);
  vi.mocked(api.setOrderInvoiceChoice).mockImplementationOnce(async () => {
    Object.assign(box, { recipient: beta, revision: 1 });
    throw lostAnswer;
  });
  saveBeta(el);
  await expect.poll(() => invoiceShown(el)?.[0]).toBe("Full invoice · Beta SL");
  expect(words(el)).toEqual(INVOICE_PAIR);
  expect(page(el)).not.toBeNull();
});

it("gives focus back to Change when staff leave the customer page", async () => {
  const { el } = await openPaid(FREE);
  await openPage(el);
  await pageEntry(/\/bill\/wo-4\/window\/1$/);
  history.back();
  await expect.poll(() => page(el)).toBeNull();
  await onChange(el);
});

it.each<[string, () => Promise<never>]>([
  ["waits", () => new Promise<never>(() => {})],
  ["fails", () => Promise.reject(lostAnswer)],
])(
  "keeps the discounted amount on Pay after a changed customer when the dishes' read %s",
  async (_, dishes) => {
    const half = { ...toPaper, total: "60.00", outstanding: "60.00", hasPayments: false };
    const { el, api } = await openPaid({ bill: half });
    const pay = () => words(el).find((each) => each.startsWith("Pay"));
    expect(pay()).toBe("Pay €60.00");
    await openPage(el, "menu");
    const readAgain = billOf({ ...half, recipient: beta, revision: 1 });
    const bills = deferred<PartyBill[]>();
    vi.mocked(api.getPartyBills).mockReturnValueOnce(bills.promise);
    vi.mocked(api.getTabLines).mockImplementation(dishes);
    const drawn = new Set<string>();
    const watch = new MutationObserver(() => drawn.add(words(el).join()));
    const seen = { childList: true, characterData: true, subtree: true };
    watch.observe(tableOrder(el).shadowRoot!, seen);
    for (const button of foot(el)) watch.observe(button, seen);
    saveBeta(el);
    await expect.poll(() => page(el)).toBeNull();
    await flush(el, 6);
    expect(pay()).toBe("Pay €60.00");
    bills.resolve([readAgain]);
    await expect.poll(() => tableOrder(el).bills[0]).toBe(readAgain);
    await flush(el, 6);
    watch.disconnect();
    expect(pay()).toBe("Pay €60.00");
    expect([...drawn].filter((each) => each.includes("120.00"))).toEqual([]);
  },
);

it.each<[string, Partial<InvoiceChoice>, Partial<PartyBill>]>([
  [
    "another customer",
    { invoiceType: "F1", recipient: beta, delivery: { medium: "receipt" } },
    { invoiceType: "F1", recipient: beta, invoiceDelivery: { medium: "receipt" } },
  ],
  [
    "another customer with no delivery named",
    { invoiceType: "F1", recipient: beta },
    { invoiceType: "F1", recipient: beta, invoiceDelivery: undefined },
  ],
  [
    "a receipt",
    { invoiceType: "F2", recipient: null },
    { invoiceType: "F2", recipient: null, invoiceDelivery: undefined },
  ],
])("holds %s as saved, at €0.00, when the bills cannot be read again", async (_, choice, row) => {
  const { el, api } = await openPaid({ bill: { ...free, invoiceDelivery: toEmail } });
  await openPage(el);
  vi.mocked(api.getPartyBills).mockRejectedValue(lostAnswer);
  if (choice.invoiceType === "F1") emit(page(el)!, "invoice-recipient-confirm", choice);
  else receiptOnPage(el)!.click();
  await expect.poll(() => footBar(el)).toContain(t("table.reread_failed"));
  expect(tableOrder(el).bills[0]).toMatchObject({ ...row, revision: 1, total: "0.00" });
  expect([words(el), off(el)]).toEqual([
    choice.invoiceType === "F1" ? INVOICE_PAIR : PAIR,
    [false, false],
  ]);
});

/** The bill is still open and exactly paid, with no window, and one press closes it. */
async function expectOneCloseLeft(el: TillApp, api: TillApi, sent = false, pair = PAIR) {
  await expect.poll(() => [words(el), off(el)]).toEqual([pair, [false, false]]);
  expect(documentWindow(el)).toBeUndefined();
  expect(api.closeZeroBill).not.toHaveBeenCalled();
  pastEarlyPress();
  press(el, "print");
  press(el, "print");
  await expect.poll(() => words(el)).toEqual(["Finish table"]);
  expect(documentWindow(el)).toBeUndefined();
  const calls = vi.mocked(api.closeZeroBill).mock.calls;
  expect(calls).toHaveLength(1);
  expect(calls[0]![1].sent).toBe(sent ? true : undefined);
}

const sentOrders: [string, Setup][] = [
  ["free", { bill: { total: "0.00", hasPayments: false }, balance: { total: "0.00" } }],
  ["paid", { balance: ordinary }],
  ["whose money was all given back", { bill: { total: "0.00" }, balance: givenBack }],
];

it.each(sentOrders)(
  "closes an order %s, sent from a Counter and moved to the table, once",
  async (_, setup) => {
    const { el, api } = await openPaid({ ...setup, bill: { ...setup.bill, status: "placed" } });
    await expectOneCloseLeft(el, api, true);
  },
);

it.each(sentOrders)(
  "offers no way to close a placed bill %s that has its receipt",
  async (_, setup) => {
    const { el } = await openPaid({
      ...setup,
      bill: { ...setup.bill, status: "placed", invoiceNumber: "A/1", receiptAvailable: true },
      balance: { ...setup.balance, saleId: "sale-1" },
    });
    await flush(el, 6);
    expect(words(el).filter((word) => word.startsWith("Close"))).toEqual([]);
  },
);

const UNSENT = { released: false, firedAt: null, kitchen: null };
const paysFirst = () => vi.fn().mockResolvedValue([{ ...zone, tablePayFirst: true }]);
/** The table pays first, and its dishes wait for payment before they go to the kitchen. */
const dishesWait = (lines: typeof bill120) => ({
  listZones: paysFirst(),
  readCurrentOrders: vi.fn().mockResolvedValue({
    ...NO_ORDERS,
    ungrouped: lines.map(({ id, name }) => row(id, name!, "1.000", UNSENT)),
  }),
});

/** A bill that owes the €12.00 of its Tarta until staff change it by `route`: of €120.00 holding
 * €108.00, or of its Tarta `alone`. The box then holds it open with nothing to pay. */
async function openOwing(
  route: string,
  answer: object,
  more: Record<string, unknown> = {},
  { waits = false, alone = false } = {},
) {
  const [total, received] = alone ? ["12.00", "0.00"] : ["120.00", "108.00"];
  const lines = (alone ? [tarta] : bill120).map((dish) =>
    waits ? { ...dish, sentAt: null, firedAt: null, state: null } : dish,
  );
  const changed = alone
    ? lines.map((dish) => ({ ...dish, unitPriceGross: "0.00" }))
    : lines.filter(({ id }) => id !== tarta.id);
  const balance = {
    total,
    received,
    outstanding: "12.00",
    payments: alone ? [] : [paymentOf({ applied: received })],
  };
  const held: { box?: Awaited<ReturnType<typeof openPaid>>["box"] } = {};
  const change = vi.fn(async () => {
    Object.assign(held.box!, { total: received, outstanding: "0.00", revision: 1 });
    Object.assign(balance, { total: received, outstanding: "0.00" });
    return answer;
  });
  const opened = await openPaid({
    bill: { total, outstanding: "12.00", hasPayments: !alone },
    balance,
    api: {
      ...cancellationStubs(),
      getTabLines: vi.fn(async () => {
        const revision = held.box?.revision ?? 0;
        return { lines: revision === 0 ? lines : changed, revision };
      }),
      ...(waits && dishesWait(lines)),
      [route]: change,
      ...more,
    },
  });
  held.box = opened.box;
  expect(words(opened.el)).toContain("Pay €12.00");
  if (waits)
    await expect
      .poll(() =>
        text(
          tableOrder(opened.el)
            .shadowRoot!.querySelector("till-sent-orders")
            ?.shadowRoot!.querySelector("[data-sent-panel]"),
        ),
      )
      .toContain("Waiting for payment");
  return { ...opened, change };
}

it.each([
  ["a table", false],
  ["a table that pays first, whose dishes wait for payment", true],
])(
  "offers the ways to close, and opens no window, once a cancel leaves nothing to pay at %s",
  async (_, waits) => {
    const answer = { revision: 4, party: { id: "v1", revision: 4 } };
    const { el, api, change } = await openOwing("cancelItem", answer, {}, { waits });
    emit(tableOrder(el), "cancel-item", { lineId: tarta.id });
    const cancel = () => el.shadowRoot!.querySelector("till-cancel-sheet:not([inert])");
    await expect.poll(cancel).not.toBeNull();
    emit(cancel()!, "cancel-item-choice", {
      lineId: tarta.id,
      quantity: "1",
      outcome: "remove_charge",
      consent: el.shadowRoot!.querySelector("till-cancel-sheet")!.consent,
    });
    await expect.poll(() => change.mock.calls.length).toBe(1);
    await expectOneCloseLeft(el, api);
  },
);

const complaint = {
  id: "r-1",
  name: "Complaint",
  kind: "comp",
  actions: ["comp"],
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
};

it.each<[string, { waits?: boolean; alone?: boolean }]>([
  ["on a part-paid bill at a table", {}],
  [
    "alone on its bill, waiting for payment at a table that pays first",
    { waits: true, alone: true },
  ],
])(
  "offers the ways to close, and opens no window, once a discount makes free a dish %s",
  async (_, setup) => {
    const { el, api, change } = await openOwing(
      "applyAdjustment",
      { adjustmentIds: ["a-1"], revision: 1, party: { id: "v1", revision: 4 } },
      {
        listAdjustmentReasons: vi.fn().mockResolvedValue([complaint]),
        previewAdjustment: vi.fn().mockResolvedValue({
          reduction: "12.00",
          nominalValue: "12.00",
          billTotal: { before: "120.00", after: "108.00" },
          needsApproval: null,
          lines: [],
        }),
      },
      setup,
    );
    emit(tableOrder(el), "adjust", {
      kind: "comp",
      target: {
        lineId: tarta.id,
        name: "Tarta",
        quantity: "1",
        total: "12.00",
        unitTotal: "12.00",
      },
    });
    await expect.poll(() => discountSheet(el)).not.toBeNull();
    emit(discountSheet(el)!, "adjust-preview", { action: "comp", reasonId: "r-1", note: null });
    await expect.poll(() => vi.mocked(api.previewAdjustment).mock.calls.length).toBe(1);
    await expect.poll(() => discountSheet(el)!.busy).toBe(false);
    emit(discountSheet(el)!, "adjust-confirm");
    await expect.poll(() => change.mock.calls.length).toBe(1);
    await expectOneCloseLeft(el, api);
  },
);

it("offers the ways to close, and opens no window, once a move leaves nothing to pay", async () => {
  const { el, api, change } = await openOwing("moveDishes", { billId: "wo-4" });
  emit(tableOrder(el), "move-dishes", { lineIds: [tarta.id], toBillId: "wo-5" });
  await expect.poll(() => change.mock.calls.length).toBe(1);
  await expectOneCloseLeft(el, api);
});

it("offers the ways to close, and opens no window, once a dish not sent is taken off and saved", async () => {
  const saveDraft = vi.fn((...args: Parameters<typeof drafts.saveDraft>) =>
    drafts.saveDraft(...args),
  );
  const { el, api } = await openPaid({ balance: ordinary, api: { saveDraft } });
  tableOrder(el).draftStore!.addProduct(tea, "1");
  await expect.poll(() => saveDraft.mock.calls.length).toBe(1);
  await expect.poll(() => words(el)).not.toEqual(PAIR);
  tableOrder(el).draftStore!.removeLine(0);
  await expect.poll(() => saveDraft.mock.calls.length).toBe(2);
  await expectOneCloseLeft(el, api);
});

it.each<[string, Setup, string[]]>([
  ["free", FREE, INVOICE_PAIR],
  ["exactly paid, its payments not read", UNREAD, INVOICE_PAIR],
  ["exactly paid, its payments read", { balance: ordinary }, PAIR],
  ["reopened and paid", { bill: { reopened: true }, balance: ordinary, api: due }, CORRECTED],
])(
  "shows the ways to close, and no payment window, once a free dish is sent on a bill that is %s at a table that pays first",
  async (_, setup, pair) => {
    const submitDraft = vi.fn(async (...args: Parameters<typeof drafts.submitDraft>) =>
      drafts.submitDraft(...args),
    );
    const { el, api } = await openPaid({
      ...setup,
      api: { ...setup.api, submitDraft, listZones: paysFirst() },
    });
    if (setup.balance) await expect.poll(() => tableOrder(el).billBalance).not.toBeNull();
    const orders = await api.readCurrentOrders("v1");
    Object.assign(api, answeredPartyAllergy(el), {
      readCurrentOrders: vi.fn().mockResolvedValue({ ...orders, revision: 9 }),
    });
    tableOrder(el).draftStore!.addProduct({ ...tea, unitPrice: "0.00" }, "1");
    await expect.poll(() => words(el)).toEqual(["Pay and send €0.00"]);
    pastEarlyPress();
    foot(el)[0]!.click();
    await expect.poll(() => submitDraft.mock.calls.length, { timeout: 5000 }).toBe(1);
    expect(submitDraft.mock.calls[0]![2]).toMatchObject({ intent: "pay-and-send" });
    await flush(el, 10);
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
    await expectOneCloseLeft(el, api, false, pair);
  },
);

it.each<[string, Setup, string]>([
  ["is exactly paid", { balance: ordinary }, "Pay and send €0.00"],
  [
    "owes",
    {
      bill: { outstanding: "20.00" },
      balance: { received: "100.00", outstanding: "20.00" },
    },
    "Pay and send €20.00",
  ],
])(
  "opens no payment window by itself, and leaves Pay to press, when the bill cannot be read after a free dish is sent on one that %s",
  async (_, setup, pay) => {
    const submitDraft = vi.fn(async (...args: Parameters<typeof drafts.submitDraft>) =>
      drafts.submitDraft(...args),
    );
    const { el, api } = await openPaid({
      ...setup,
      api: { submitDraft, listZones: paysFirst() },
    });
    await expect.poll(() => tableOrder(el).billBalance).not.toBeNull();
    const orders = await api.readCurrentOrders("v1");
    Object.assign(api, answeredPartyAllergy(el), {
      readCurrentOrders: vi.fn().mockResolvedValue({ ...orders, revision: 9 }),
    });
    tableOrder(el).draftStore!.addProduct({ ...tea, unitPrice: "0.00" }, "1");
    await expect.poll(() => words(el)).toEqual([pay]);
    const bills = vi.mocked(api.getPartyBills);
    bills.mockClear();
    bills.mockRejectedValue(lostAnswer);
    pastEarlyPress();
    foot(el)[0]!.click();
    await expect.poll(() => submitDraft.mock.calls.length, { timeout: 5000 }).toBe(1);
    await expect.poll(() => bills.mock.calls.length).toBeGreaterThan(0);
    await flush(el, 20);
    const payment = () => el.shadowRoot!.querySelector("till-bill-pay-dialog");
    expect(payment()).toBeNull();
    expect((el as unknown as { errorKey: unknown }).errorKey).toBe("table.reread_failed");
    const button = foot(el).find(({ dataset, disabled }) => dataset.foot === "pay" && !disabled)!;
    expect(text(button.querySelector("[data-held-label] > span"))).toBe("Pay");
    expect(getComputedStyle(button.querySelector(".foot-amount-held")!).visibility).toBe("hidden");
    pastEarlyPress();
    button.click();
    await expect
      .poll(() => payment()?.balance?.outstanding)
      .toBe(setup.balance!.outstanding ?? "0.00");
  },
);

const sentDish = row("l-1", "Lubina", "1.000");
const waitingDish = row("l-2", "Tarta", "1.000", { ...UNSENT, lineNo: 2 });
const heldCourse = currentGroup("g1", 1, "held", [row("l-3", "Flan", "1.000", UNSENT)]);
const otherBills = row("l-4", "Bravas", "1.000", { ...UNSENT, workingOrderId: "wo-5" });

describe("the closing buttons and headings at a table that pays before sending", () => {
  const openDishes = async (orders: object, setup: Setup = {}, payFirst = true) => {
    const { el } = await openPaid({
      balance: ordinary,
      ...setup,
      api: {
        ...(payFirst && { listZones: paysFirst() }),
        readCurrentOrders: vi.fn().mockResolvedValue({ ...NO_ORDERS, ...orders }),
      },
    });
    const headings = () => [
      ...tableOrder(el)
        .shadowRoot!.querySelector("till-sent-orders")!
        .shadowRoot!.querySelectorAll("[data-section-title]"),
    ];
    await expect.poll(() => headings().length).toBeGreaterThan(0);
    return { el, headings: () => headings().map(text) };
  };

  it.each<[string, object, boolean]>([
    ["every dish is sent", { ungrouped: [sentDish] }, true],
    ["only a held course is left", { groups: [heldCourse], ungrouped: [sentDish] }, true],
    ["only another bill's dish waits", { ungrouped: [sentDish, otherBills] }, true],
    ["one dish waits beside a sent one", { ungrouped: [sentDish, waitingDish] }, true],
    ["the table does not pay first", { ungrouped: [sentDish, waitingDish] }, false],
  ])(
    "are the receipt's own words, in the email window too, when %s",
    async (_, orders, payFirst) => {
      const { el, headings } = await openDishes(orders, {}, payFirst);
      expect(words(el)).toEqual(PAIR);
      expect(headings().join()).not.toContain("Not sent");
      press(el, "email");
      await expect.poll(() => emailWindow(el)?.labels.send).toBe("Email receipt");
      expect(emailWindow(el)!.labels.heading).toBe(t("invoice.email_send"));
    },
  );

  it("say Close bill where the receipt can go neither way", async () => {
    const { el } = await openDishes({ ungrouped: [waitingDish] }, { prints: false, email: false });
    expect(words(el)).toEqual(["Close bill"]);
  });

  it("head the waiting dishes Waiting for payment while something is owed", async () => {
    const { el, headings } = await openDishes(
      { ungrouped: [waitingDish] },
      {
        bill: { outstanding: "20.00", hasPayments: true },
        balance: { received: "100.00", outstanding: "20.00" },
      },
    );
    expect(words(el)).toEqual(["Pay €20.00", "Send"]);
    expect(headings()).toEqual([expect.stringContaining("Waiting for payment")]);
  });
});

describe("while the dishes shown are newer than the bill's total", () => {
  const payWord = (el: TillApp) =>
    text(tableOrder(el).shadowRoot!.querySelector('[data-foot="pay"] [data-held-label] > span'));

  /** Another till changes the bill; the read of its dishes is answered, that of its total is held. */
  async function changedElsewhere(
    before: Partial<PartyBill>,
    after: Partial<PartyBill>,
    failure?: Error,
  ) {
    const stream = liveReadFixture();
    const opened = await openPaid({ bill: before, api: { readLiveEvents: stream.read } });
    const { el, api, box } = opened;
    stream.event("ready");
    await flush(el, 6);
    const drawn = words(el);
    const held = holdNext(api.getPartyBills, failure);
    Object.assign(box, { ...after, revision: 1 });
    stream.event("change", '[{"type":"working_orders"}]');
    await held.asked;
    await flush(el, 6);
    return { ...opened, held, drawn };
  }

  it("leaves the sum out of Pay and a percentage's Discount row until the total is read", async () => {
    const at = (sum: string) => ({
      total: sum,
      outstanding: sum,
      hasPayments: false,
      discounts: [
        { ...heldMenu, target: { kind: "bill" as const }, holds: "yes" as const, takes: sum },
      ],
    });
    const { el, held, drawn } = await changedElsewhere(at("60.00"), at("65.00"));
    const off = () =>
      text(
        tableOrder(el)
          .shadowRoot!.querySelector("[data-bill-discounts] till-bill-discount-row")!
          .shadowRoot!.querySelector("[data-discount-amount]"),
      );
    expect(drawn).toContain("Pay €60.00");
    expect([payWord(el), off()]).toEqual(["Pay", ""]);
    held.release();
    await expect.poll(() => words(el)).toContain("Pay €65.00");
    expect(off()).toBe("−\u2060€65.00");
  });

  it("offers Pay, not the ways to close, on a bill another till's dish makes owe, its total unread", async () => {
    const owes = { total: "125.00", outstanding: "5.00" };
    const { el, held, drawn } = await changedElsewhere({}, owes, new Error("offline"));
    expect(drawn).toEqual(["Print receipt", "Email receipt"]);
    held.release();
    await flush(el, 6);
    expect(foot(el).map(({ dataset }) => dataset.foot)).toEqual(["pay", "send"]);
    expect(payWord(el)).toBe("Pay");
  });

  it("keeps the ways to close, greyed, while this till's own change is read back, but offers Send for a new dish", async () => {
    const { el, api } = await openPaid({ bill: { ...free, ...acme } });
    const held = holdNext(api.getPartyBills);
    choose(el, "receipt-instead");
    await held.asked;
    await flush(el, 6);
    expect(tableOrder(el).revision).toBe(1);
    expect([words(el), off(el)]).toEqual([INVOICE_PAIR, [true, true]]);
    tableOrder(el).draftStore!.addProduct(tea, "1");
    await expect.poll(() => foot(el).map(({ dataset }) => dataset.foot)).toContain("send");
    held.release();
  });
});

describe("the customer box of a reopened bill", () => {
  const OTHER = { ...ACME_SL, taxId: OTHER_TAX_ID, legalName: "Beta SL" };
  const BETA = "Full invoice · Beta SL";
  const invoiced = { invoiceType: "F1" as const, recipient: ACME_SL };
  const toOther = { ...invoiced, recipient: OTHER };
  const emailed = { ...invoiced, invoiceDelivery: toEmail };
  const FULL = { fullInvoice: true };
  const FIXED = { ...FULL, files: "corrected" };
  const MOVED = { ...FULL, files: "new" };
  const CORRECTED_INVOICE = ["Print corrected invoice", "Email corrected invoice"];
  const RECEIPT = { fullInvoice: false };
  const NEW = { ...RECEIPT, files: "new" as const };
  const isAdvance = { code: "sale.reissue_not_admitted", reason: "is_advance" };
  const IS_ADVANCE = "This invoice is an advance payment, so it cannot go to another customer.";
  const FAILED = "Request unsuccessful, please try again.";
  const gone = { code: "sale.reissue_not_admitted", reason: "already_reissued" };

  /** A reopened bill set up as `bill`, whose sale is `sale-1`. A change saved leaves its customer on
   * the bill, or the receipt it was. */
  async function openReopened({ bill, ...setup }: Setup = {}, correctionDue: object = NEW) {
    const held: { box?: Awaited<ReturnType<typeof openPaid>>["box"] } = {};
    const waits = async (_: string, { recipient }: { recipient: typeof ACME_SL | null }) => {
      const invoiceType = recipient === null ? ("F2" as const) : ("F1" as const);
      Object.assign(held.box!, { recipient, invoiceType });
      held.box!.revision++;
      return { kind: recipient === null ? "changed_back" : "waiting" };
    };
    const full = bill?.invoiceType === "F1" && !("files" in correctionDue);
    const api = {
      ...corrects({ emailAvailable: true, correctionDue }),
      getFindBill: vi.fn(async () => billRow({ workingOrderId: "wo-4", saleId: "sale-1" })),
      readCustomerChange: vi.fn(async () =>
        changeView({ reopened: true, ...(full ? {} : { customer: null, offered: false }) }),
      ),
      previewFullInvoice: vi.fn(async () => ({
        reopened: true,
        ...(held.box!.recipient && { waiting: { customer: held.box!.recipient } }),
      })),
      changeCustomer: vi.fn(waits),
      makeFullInvoice: vi.fn(waits),
      listApprovers: vi.fn().mockResolvedValue([]),
      ...setup.api,
    };
    const shown = { reopened: true, invoiceNumber: "A-1", ...bill };
    const opened = await openPaid({ ...setup, bill: shown, api });
    held.box = opened.box;
    return { ...opened, api: opened.api as typeof opened.api & typeof api };
  }
  const changes = (el: TillApp) => el.shadowRoot!.querySelector("till-customer-change-screen");

  it.each<[string, Setup, object, string[] | null, string[]]>([
    ["a receipt", {}, RECEIPT, null, CORRECTED],
    ["a full invoice", { bill: invoiced }, FULL, NO_RECEIPT, CORRECTED_INVOICE],
    ["fixed details", { bill: invoiced }, FIXED, NO_RECEIPT, CORRECTED_INVOICE],
    ["a customer waiting for a receipt", { bill: invoiced }, NEW, NO_RECEIPT, INVOICE_PAIR],
    ["another customer", { bill: toOther }, MOVED, [BETA, "Change"], INVOICE_PAIR],
    ["no right to take orders", { bill: emailed, orders: false }, NEW, [ACME], INVOICE_PAIR],
  ])("stands above unchanged closing buttons: %s", async (_, setup, due, box, buttons) => {
    const { el } = await openReopened(setup, due);
    expect([invoiceShown(el), words(el)]).toEqual([box, buttons]);
    if (box === null) return;
    const { bottom } = invoiceLine(el)!.getBoundingClientRect();
    expect(bottom).toBeLessThanOrEqual(foot(el)[0]!.getBoundingClientRect().top);
  });

  it("names a full invoice's customer above Close, no changes", async () => {
    const { el } = await openPaid({
      bill: { ...invoiced, reopened: true },
      api: corrects({ nothingToCorrect: true }),
    });
    expect([invoiceShown(el), words(el)]).toEqual([NO_RECEIPT, ["Close, no changes"]]);
  });

  it("changes the invoice's customer, greyed while it reads, and names the new one", async () => {
    const setup = { bill: invoiced, balance: { ...advance, total: "0.00" } };
    const { el, api } = await openReopened(setup, FULL);
    const row = deferred<ReturnType<typeof billRow>>();
    api.getFindBill.mockReturnValueOnce(row.promise);
    choose(el, "change-invoice");
    await expect.poll(() => [off(el), greyed(el)]).toEqual([[true, true], [true]]);
    choose(el, "change-invoice");
    row.resolve(billRow({ workingOrderId: "wo-4", saleId: "sale-1" }));
    await expect.poll(() => changes(el)).not.toBeNull();
    expect(api.getFindBill).toHaveBeenCalledOnce();
    const screen = changes(el)!;
    await screen.updateComplete;
    expect(screen.backLabel).toBe(tableOrder(el).tableHeading);
    expect(screen.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe("Bill 1");

    await fillChange(screen, "taxId", OTHER_TAX_ID);
    await fillChange(screen, "legalName", "Beta SL");
    confirmButton(screen).click();

    await expect.poll(() => changes(el)).toBeNull();
    await expect.poll(() => invoiceShown(el)).toEqual([BETA, "Change"]);
    await expect.poll(() => off(el)).toEqual([false, false]);
    await onChange(el);
    expect(api.changeCustomer.mock.calls).toEqual([
      ["sale-1", expect.objectContaining({ recipient: OTHER, reopened: true }), expect.anything()],
    ]);
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    expect(api.closeZeroBill).not.toHaveBeenCalled();
  });

  const balance = {
    received: "100.00",
    outstanding: "20.00",
    payments: [paymentOf({ applied: "100.00" })],
  };
  const line = (el: TillApp) => dialog(el)!.shadowRoot!.querySelector("till-pay-invoice-line")!;
  const invoiceText = (el: TillApp) =>
    text(line(el).shadowRoot!.querySelector("[data-pay-invoice-text]"));
  const changeOnPay = (el: TillApp) =>
    line(el).shadowRoot!.querySelector<HTMLElement>("[data-change-invoice]")!.click();
  async function openPay(setup: Setup, due?: object) {
    const bill = { ...invoiced, outstanding: "20.00", ...setup.bill };
    const opened = await openReopened({ balance, ...setup, bill }, due);
    expect(invoiceShown(opened.el)).toBeNull();
    await openDialog(opened.el, "rest");
    await expect.poll(() => dialog(opened.el)?.busy).toBe(false);
    return opened;
  }

  it.each(["the bill", "Pay"])("opens its windows in the order's column, from %s", async (from) => {
    await resizeTestWindow(1180, 820);
    const forbidden = { code: "authorization.not_permitted", status: 403 };
    const changeCustomer = vi.fn().mockRejectedValue(forbidden);
    const delivery = { ...changeView().delivery, emailAvailable: true };
    const readCustomerChange = async () => changeView({ reopened: true, delivery });
    const setup = { bill: invoiced, api: { changeCustomer, readCustomerChange } };
    const { el, api } = await (from === "Pay" ? openPay : openReopened)(setup, FULL);
    if (from === "Pay") changeOnPay(el);
    else choose(el, "change-invoice");
    await expect.poll(() => changes(el)).not.toBeNull();
    await changes(el)!.updateComplete;
    await fillChange(changes(el)!, "legalName", "Acme Catering SL");
    confirmButton(changes(el)!).click();
    const pin = () => changes(el)!.shadowRoot!.querySelector("till-supervisor-override-dialog");
    await expect.poll(pin).not.toBeNull();
    expect(api.listApprovers).toHaveBeenCalledOnce();
    const windowOf = (host: Element) =>
      host.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
    const box = (host: () => Element | null) => windowOf(host()!).getBoundingClientRect();
    const middle = (host: () => Element | null) => box(host).left + box(host).width / 2;
    const way = changes(el)!.shadowRoot!.querySelector("till-corrective-choice")!.shadowRoot!;
    way.querySelector<HTMLElement>("[data-corrective-change]")!.click();
    const column = tableOrder(el).orderPaneInset;
    expect(column).toBeGreaterThan(0);
    for (const host of [() => changes(el), pin, () => way.querySelector("till-corrective-sheet")])
      await expect.poll(() => middle(host)).toBeCloseTo((column + innerWidth) / 2, 0);
    const scrim = getComputedStyle(windowOf(changes(el)!), "::backdrop").backgroundColor;
    expect(scrim === "rgba(0, 0, 0, 0)").toBe(from === "Pay");
  });

  it("changes the customer of the full invoice an earlier close made from the receipt", async () => {
    const readCustomerChange = vi.fn(async (saleId: string) =>
      saleId === "invoice-9"
        ? changeView({ reopened: true })
        : changeView({ customer: null, offered: false }),
    );
    const previewFullInvoice = vi.fn().mockRejectedValue({ ...gone, invoiceSaleId: "invoice-9" });
    const setup = { bill: invoiced, api: { readCustomerChange, previewFullInvoice } };
    const { el } = await openReopened(setup, FULL);
    expect(invoiceShown(el)).toEqual(NO_RECEIPT);
    choose(el, "change-invoice");
    await expect.poll(() => changes(el)?.change.saleId).toBe("invoice-9");
    expect(changes(el)!.change.view.customer).toEqual(ACME_SL);
  });

  it("names no receipt printer, which the box refuses here, where one is the till's own", async () => {
    const { el, api } = await openReopened({ bill: invoiced });
    const own = { id: "p-1", name: "Bar", kind: "receipt", own: "invoice" };
    api.getInvoiceDeliveryOptions.mockResolvedValue({ printers: [own], emailAvailable: false });
    await openPage(el);
    await fillInvoice(page(el)!, { taxId: OTHER_TAX_ID, legalName: "Beta SL" });
    await useFullInvoice(el, page(el)!);
    await expect.poll(() => page(el)).toBeNull();
    const sent = { recipient: OTHER, delivery: { medium: "receipt" }, reopened: true };
    expect(api.makeFullInvoice.mock.calls[0]![1]).toEqual(sent);
  });

  it("opens the details waiting for a receipt, names another customer, then takes the receipt back", async () => {
    const { el, api } = await openReopened({ bill: invoiced });
    await openPage(el);
    expect(page(el)!.savedRecipient).toEqual(ACME_SL);
    await fillInvoice(page(el)!, { taxId: OTHER_TAX_ID, legalName: "Beta SL" });
    await useFullInvoice(el, page(el)!);
    await expect.poll(() => page(el)).toBeNull();
    await expect.poll(() => invoiceShown(el)).toEqual([BETA, "Change"]);
    await expect.poll(() => off(el)).toEqual([false, false]);
    await onChange(el);

    const options = { printers: [], emailAvailable: true, correctionDue: RECEIPT };
    api.getInvoiceDeliveryOptions.mockResolvedValue(options);
    await openPage(el);
    await receiptInstead(el, page(el)!);
    await expect.poll(() => page(el)).toBeNull();
    await expect
      .poll(() => [off(el), invoiceShown(el), words(el)])
      .toEqual([[false, false], null, CORRECTED]);
    await expect.poll(() => focused(el)?.hasAttribute("data-table-menu")).toBe(true);
    expect(api.makeFullInvoice.mock.calls.map(([saleId, asked]) => [saleId, asked])).toEqual([
      ["sale-1", expect.objectContaining({ recipient: OTHER, reopened: true })],
      ["sale-1", { recipient: null, reopened: true }],
    ]);
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  const receipt = { invoiceType: "F2" as const, receiptAvailable: true };
  const fullInvoiceRow = (el: TillApp) =>
    tableOrder(el).shadowRoot!.querySelector<HTMLElement>(
      "[data-table-menu] [data-choose-bill-invoice]",
    );
  async function openFromMenu(el: TillApp) {
    fullInvoiceRow(el)!.click();
    await expect.poll(() => page(el)).not.toBeNull();
    await page(el)!.updateComplete;
  }
  const overpaid = {
    bill: { outstanding: "-10.00", overpaid: "10.00" },
    balance: {
      ...{ received: "130.00", outstanding: "-10.00", overpaid: "10.00" },
      payments: [paymentOf({ applied: "130.00" })],
    },
  };
  const onMenu = (el: TillApp) =>
    expect.poll(() => focused(el)?.closest("[data-table-menu]") != null).toBe(true);

  it.each<[string, Setup, (el: TillApp) => void, typeof onMenu, string[] | null]>([
    ["Change", {}, (el) => choose(el, "change-invoice"), onChange, NO_RECEIPT],
    ["⋮ where the bill is overpaid", overpaid, (el) => fullInvoiceRow(el)!.click(), onMenu, null],
  ])("goes back to %s, changing nothing", async (_, setup, open, onOpener, box) => {
    const bill = { ...setup.bill, ...receipt, ...invoiced };
    const { el, api } = await openReopened({ ...setup, bill }, FULL);
    open(el);
    await expect.poll(() => changes(el)?.change.view.customer).toEqual(ACME_SL);
    await pageEntry(/\/bill\/wo-4\/window\/1$/);
    history.back();
    await expect.poll(() => changes(el)).toBeNull();
    if (box) await expect.poll(() => off(el)).toEqual([false, false]);
    await onOpener(el);
    expect(invoiceShown(el)).toEqual(box);
    expect(api.changeCustomer).not.toHaveBeenCalled();
  });

  /** Names Beta SL from the menu, then prints: only Print invoice closes the bill. */
  async function closesForBeta({ el, api }: Awaited<ReturnType<typeof openReopened>>) {
    await openFromMenu(el);
    expect(page(el)!.savedRecipient ?? null).toBeNull();
    await fillInvoice(page(el)!, { ...SPANISH_CUSTOMER, legalName: "Beta SL" });
    await useFullInvoice(el, page(el)!);
    await expect.poll(() => invoiceShown(el)).toEqual([BETA, "Change"]);
    await expect.poll(() => [off(el), words(el)]).toEqual([[false, false], INVOICE_PAIR]);
    expect(api.closeZeroBill).not.toHaveBeenCalled();
    press(el, "print");
    await expect.poll(() => words(el)).toEqual(["Finish table"]);
    expect(vi.mocked(api.closeZeroBill).mock.calls).toEqual([
      ["wo-4", expect.objectContaining({ shownInvoice: { taxId: SPANISH_CUSTOMER.taxId } })],
    ]);
    expect([invoiceShown(el), fullInvoiceRow(el)]).toEqual([null, null]);
  }

  it("closes with the full invoice asked for from the menu, once Print invoice is pressed", async () =>
    closesForBeta(await openReopened({ bill: receipt })));

  it("closes a reopened bill opened from Bills with the full invoice asked for at its table", async () => {
    const found = billRow({
      ...{ workingOrderId: "wo-4", partyId: "v1", saleId: "sale-1", invoiceNumber: "A-1" },
      ...{ total: "120.00", paid: "120.00", stillOwed: "0.00" },
    });
    const getFindBill = vi.fn().mockResolvedValue(found);
    const listTransactions = vi.fn().mockResolvedValue(billsPage([found]));
    const api = { getFindBill, listTransactions };
    const opened = await openReopened({ bill: receipt, api });
    const { el } = opened;
    const order = () => el.shadowRoot!.querySelector("till-table-order-screen");
    const inBills = () =>
      el
        .shadowRoot!.querySelector("till-find-bill-screen")
        ?.shadowRoot!.querySelector<HTMLElement>("[data-bill=wo-4]");
    emit(shell(el), "find-bill");
    await expect.poll(inBills).toBeTruthy();
    expect(order()?.checkVisibility() ?? false).toBe(false);
    inBills()!.click();
    await expect.poll(() => order()?.checkVisibility()).toBe(true);
    await expect.poll(() => fullInvoiceRow(el)).not.toBeNull();
    await closesForBeta(opened);
  });

  it("greys Full invoice in the menu while the bill's customer is read", async () => {
    const { el, api } = await openReopened({ bill: receipt });
    const row = deferred<ReturnType<typeof billRow>>();
    api.getFindBill.mockReturnValueOnce(row.promise);
    const greyed = () => fullInvoiceRow(el)!.hasAttribute("disabled");
    expect(greyed()).toBe(false);
    fullInvoiceRow(el)!.click();
    await expect.poll(greyed).toBe(true);
    row.resolve(billRow({ workingOrderId: "wo-4", saleId: "sale-1" }));
    await expect.poll(() => page(el)).not.toBeNull();
    expect(greyed()).toBe(false);
  });

  it.each<[string, Setup, unknown[] | null]>([
    ["paid exactly", {}, [BETA, "Change"]],
    ["still owing", { bill: { outstanding: "20.00" }, balance }, null],
    ["overpaid", overpaid, null],
  ])("makes the receipt of a bill %s a full invoice from its menu", async (_, setup, box) => {
    const bill = { ...setup.bill, ...receipt };
    const { el, api } = await openReopened({ ...setup, bill });
    await openFromMenu(el);
    expect(page(el)!.savedRecipient ?? null).toBeNull();
    await leavePage(el);
    await onMenu(el);
    expect(api.makeFullInvoice).not.toHaveBeenCalled();

    await expect.poll(() => fullInvoiceRow(el)!.hasAttribute("disabled")).toBe(false);
    await openFromMenu(el);
    await fillInvoice(page(el)!, { ...SPANISH_CUSTOMER, legalName: "Beta SL" });
    await useFullInvoice(el, page(el)!);
    await expect.poll(() => page(el)).toBeNull();
    await expect.poll(() => invoiceShown(el)).toEqual(box);
    await (box === null ? onMenu(el) : onChange(el));
    expect(api.makeFullInvoice.mock.calls).toEqual([
      [
        "sale-1",
        expect.objectContaining({
          recipient: expect.objectContaining({ legalName: "Beta SL" }),
          reopened: true,
        }),
        expect.anything(),
      ],
    ]);

    await expect.poll(() => fullInvoiceRow(el)?.hasAttribute("disabled")).toBe(false);
    await openFromMenu(el);
    expect(page(el)!.savedRecipient?.legalName).toBe("Beta SL");
    await fillInvoice(page(el)!, { taxId: OTHER_TAX_ID, legalName: "Gamma SL" });
    await useFullInvoice(el, page(el)!);
    await expect.poll(() => page(el)).toBeNull();
    expect(api.makeFullInvoice.mock.calls[1]![1].recipient?.legalName).toBe("Gamma SL");
    expect(api.closeZeroBill).not.toHaveBeenCalled();
  });

  it("keeps the details over a save the box refuses or does not answer, then goes back to Change", async () => {
    const { el, api } = await openReopened({ bill: invoiced });
    await openPage(el);
    api.makeFullInvoice.mockRejectedValueOnce({ code: "bill.changed", status: 409 } as never);
    await fillInvoice(page(el)!, { legalName: "Acme Catering SL" });
    await useFullInvoice(el, page(el)!);
    await expect.poll(() => page(el)!.refusal).toBe("Someone else changed this bill.");
    await expect.poll(() => off(el)).toEqual([false, false]);
    api.makeFullInvoice.mockRejectedValueOnce({ ...unsound, status: 409 } as never);
    await useFullInvoice(el, page(el)!);
    await expect.poll(() => page(el)!.refusal).toBe(FAILED);
    const answered = api.makeFullInvoice.getMockImplementation()!;
    api.makeFullInvoice.mockImplementationOnce(async (...asked) => {
      await answered(...asked);
      throw lostAnswer;
    });
    await expect.poll(() => off(el)).toEqual([false, false]);
    await useFullInvoice(el, page(el)!);
    await expect.poll(() => page(el)!.refusal).toContain("did not answer");
    await expect.poll(() => invoiceShown(el)?.[0]).toBe("Full invoice · Acme Catering SL");
    await leavePage(el);
    await onChange(el);
  });

  const inFlight = { code: "order.payment_in_flight", status: 409 };
  const unsound = { code: "invoice_correction.chain_unsound" };
  it.each<[string, object, unknown, string]>([
    ["the read is refused", {}, inFlight, codeMessage("order.payment_in_flight")],
    ["the box does not answer", {}, lostAnswer, "The box did not answer."],
    ["its history is unsound", { offered: false, refusal: unsound }, null, FAILED],
    ["the invoice is an advance", { offered: false, refusal: isAdvance }, null, IS_ADVANCE],
    ["another till closed it", { reopened: undefined }, null, "Someone else changed this bill."],
  ])("says why on the red line, opening nothing, when %s", async (_, view, error, said) => {
    const readCustomerChange = vi.fn(async () => {
      if (error !== null) throw error;
      return changeView({ reopened: true, ...view });
    });
    const setup = { bill: invoiced, api: { readCustomerChange } };
    const { el, api } = await openReopened(setup, FULL);
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;
    choose(el, "change-invoice");
    await expect.poll(() => redLine(el)).toBe(said);
    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
    await expect.poll(() => off(el)).toEqual([false, false]);
    expect(changes(el)).toBeNull();
  });

  it.each<[string, (el: TillApp) => Promise<unknown>]>([
    ["signed out", (el) => flush(el).then(() => emit(shell(el), "logout"))],
    ["moved to another bill", (el) => switchToBill(tableOrder(el), "wo-5")],
  ])("opens nothing from a read answered after staff %s", async (_, leave) => {
    const others = [billOf({ ...paid, ...free, workingOrderId: "wo-5", billNumber: 2 })];
    const { el, api } = await openReopened({ bill: invoiced, others }, FULL);
    const view = deferred<ReturnType<typeof changeView>>();
    api.readCustomerChange.mockReturnValueOnce(view.promise);
    choose(el, "change-invoice");
    await expect.poll(() => api.readCustomerChange).toHaveBeenCalledOnce();
    await leave(el);
    await flush(el);
    view.resolve(changeView({ reopened: true }));
    await flush(el, 6);
    expect(changes(el)).toBeNull();
  });

  const office = equipmentItem("pp-office", "Office", { kind: "a4" });
  const onOffice = { medium: "a4" as const, pagePrinterId: "pp-office" };

  it.each([toEmail, onOffice])(
    "names only who waits on Pay, not how it goes",
    async (invoiceDelivery) => {
      const equipment = { roles: [roleOf("invoice", office, [office])] };
      const { el, api } = await openPay({ bill: { invoiceDelivery }, equipment });
      expect(invoiceText(el)).toBe(ACME);
      expect(dialog(el)!.invoicePrinter).toBeNull();
      expect(line(el).shadowRoot!.querySelector("[data-receipt-instead]")).toBeNull();
      changeOnPay(el);
      await expect.poll(() => page(el)).not.toBeNull();
      await page(el)!.updateComplete;
      await fillInvoice(page(el)!, { taxId: OTHER_TAX_ID, legalName: "Beta SL" });
      await useFullInvoice(el, page(el)!);
      await expect.poll(() => page(el)).toBeNull();
      await expect.poll(() => invoiceText(el)).toContain(BETA);
      await expect
        .poll(() => line(el).shadowRoot!.activeElement?.hasAttribute("data-change-invoice"))
        .toBe(true);
      expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    },
  );

  it.each([
    [lostAnswer, "The box did not answer."],
    [isAdvance, IS_ADVANCE],
  ])("says in Pay why the customer could not be read", async (error, said) => {
    const { el, api } = await openPay({});
    api.getFindBill.mockRejectedValueOnce(error);
    changeOnPay(el);
    await expect.poll(() => dialog(el)!.refusal?.text).toBe(said);
    expect([page(el), dialog(el)!.busy]).toEqual([null, false]);
  });

  it.each<[string, (el: TillApp) => void]>([
    ["left the page", (el) => el.remove()],
    ["signed out", (el) => emit(shell(el), "logout")],
    ["took another box's API", (el) => (el.api = { ...el.api } as TillApi)],
  ])("opens nothing from Pay once the till %s", async (_, leave) => {
    const { el, api } = await openPay({});
    const row = deferred<ReturnType<typeof billRow>>();
    api.getFindBill.mockReturnValueOnce(row.promise);
    changeOnPay(el);
    await expect.poll(() => dialog(el)!.busy).toBe(true);
    leave(el);
    row.resolve(billRow({ workingOrderId: "wo-4", saleId: "sale-1" }));
    await flush(el, 6);
    expect(page(el)).toBeNull();
  });
});
