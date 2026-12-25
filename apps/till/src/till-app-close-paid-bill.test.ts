import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { InvoiceDeliveryStatus } from "./api/invoice-delivery-api.js";
import type { PartyBill } from "./api/floor-api.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  balanceOf,
  billOf,
  drafts,
  flush,
  invoiceOf,
  openTable,
  resetBillPayDrafts,
  stubApi,
  tableOrder,
  text,
  till,
} from "../test/bill-pay-app.js";
import { BAR_PRINTER, noPrinter, receiptPrinterEquipment } from "../test/pay-equipment-fixtures.js";

const originalLocale = currentLocale();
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
const paid = { outstanding: "0.00", hasPayments: true };
const toEmail = { medium: "email" as const, recipient: ANA };
const acme = {
  invoiceType: "F1" as const,
  recipient: { legalName: "Acme SL", taxId: "B12345678", address: "Calle 1", countryCode: "ES" },
  invoiceDelivery: toEmail,
};

/** A box whose bill 1 is open and paid in full, and closes when asked. */
async function openPaid({
  bill = {},
  prints = true,
  email = true,
  equipment = receiptPrinterEquipment(),
  api: over = {},
}: {
  bill?: Partial<PartyBill>;
  prints?: boolean;
  email?: boolean;
  equipment?: object;
  api?: Record<string, unknown>;
} = {}) {
  const box = { status: "open" as PartyBill["status"] };
  const ticket = { ...invoiceOf("120.00"), invoiceType: bill.invoiceType ?? ("F2" as const) };
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      deviceId: "dev-1",
      capabilities: ["take-cash", "take-orders", ...(prints ? ["print-receipt"] : [])],
    }),
    getDeviceEquipment: vi.fn(async () => equipment),
    getPartyBills: vi.fn(async () => [billOf({ ...paid, ...bill, status: box.status })]),
    getBillBalance: vi.fn(async () =>
      balanceOf({ received: "120.00", outstanding: "0.00", status: box.status }),
    ),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
      printers: [],
      emailAvailable: email,
      emailNeedsReceiptContact: false,
    }),
    closeZeroBill: vi.fn(async () => {
      box.status = "settled";
      return ticket;
    }),
    readCurrentOrders: vi.fn().mockResolvedValue({
      revision: 3,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      reminder: null,
      groups: [],
      ungrouped: [],
    }),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await expect.poll(() => foot(el).map((button) => button.disabled)).toContain(false);
  return { el, api, box };
}
const foot = (el: TillApp) => [
  ...tableOrder(el).shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
    "[data-order-foot-bar] [data-foot]",
  ),
];
const words = (el: TillApp) => foot(el).map(text);
const press = (el: TillApp, way: string) =>
  foot(el)
    .find((button) => button.dataset.foot === `close-${way}`)!
    .click();
const footBar = (el: TillApp) =>
  text(tableOrder(el).shadowRoot!.querySelector("[data-order-foot-bar]"));
const documentWindow = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-settlement-document-dialog")?.shadowRoot;
const emailWindow = (el: TillApp) =>
  tableOrder(el).shadowRoot!.querySelector("wt-invoice-email-dialog");

it.each<[string, Parameters<typeof openPaid>[0], string[]]>([
  ["prints", {}, ["Close and print", "Close and email"]],
  ["has no printer assigned", { equipment: noPrinter }, ["Close and print", "Close and email"]],
  ["may not print", { prints: false }, ["Close and email"]],
  ["can do neither", { prints: false, email: false }, ["Close bill"]],
])("offers a device that %s its ways to close the bill", async (_, setup, expected) => {
  const { el } = await openPaid(setup);
  expect(words(el)).toEqual(expected);
});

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
  expect(emailWindow(el)!.labels.send).toBe("Close and email");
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
        box.status = "placed";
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
        way === "print"
          ? [[["wo-4", { ifOwed: true, signal: expect.any(AbortSignal) }]], []]
          : [[], [["wo-4", ANA, expect.any(String)]]],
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
