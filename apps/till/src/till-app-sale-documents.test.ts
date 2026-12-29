import { pressBack } from "../test/window-back.js";
import { appRefusal, appText, receiptLine } from "../test/order-refusal.js";
import {
  spanishCatalanTicketLabel,
  spanishSpanishTicketLabel,
  spanishOpenItHint,
  spanishFullInvoiceNotDelivered,
  spanishOriginalWaitingToPrint,
  spanishHandOriginalToCustomer,
  spanishHandoverConfirmed,
  spanishHandoverNotConfirmed,
  spanishSendingInvoice,
  spanishInvoiceNotSent,
  spanishDrawerNotOpened,
  spanishPrinterHasNoDrawer,
} from "../test/i18n/till-app-text.js";
import { deferred } from "../test/clock-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import {
  BAR_PRINTER,
  equipmentItem,
  receiptPrinterEquipment,
  roleOf,
} from "../test/pay-equipment-fixtures.js";
import { userEvent } from "vitest/browser";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
  type MockInstance,
} from "vitest";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import {
  counterTicketMenu,
  startCounterBasket,
  counterInvoiceAction,
  mountWidget,
  segmentedButton,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { TillApi as CollectApi } from "./api/client.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { ServerRouter, withServerTarget } from "./api/server-router.js";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { InvoiceDeliveryAttempt, InvoiceDeliveryStatus } from "./api/invoice-delivery-api.js";
import type { TillSaleResult } from "./api/payments-api.js";
import {
  coffee,
  counter,
  currentApi,
  placedResult,
  emit,
  flush,
  lock,
  mountApp,
  saleResult,
  stubApi,
  tenderPay,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import { chooseApprover, shownRefusal } from "./widgets/approval-step.test-helpers.js";
import {
  alertShown,
  sendCounterAndReopen,
  heldSummary,
  floorZone,
  openTable,
  phoneFormFactor,
  ticket,
  closeTicket,
  openFiledReceipt,
  floor,
  tableOrder,
  zonesWithoutNamedStart,
  memoryStorage,
} from "../test/till-app-shared.js";

async function showTicketDocument(el: TillApp, document: "receipt" | "invoice") {
  const view = ticket(el)!;
  if (view.localName === "till-settlement-document-dialog") {
    await userEvent.click(segmentedButton(view.shadowRoot!, "[data-settlement-choice]", document)!);
    await flush(el);
    return;
  }
  const toggle = view.shadowRoot!.querySelector<HTMLElement>("[data-test=document-print-toggle]");
  if (toggle === null || toggle.getAttribute("aria-expanded") === "true") return;
  await userEvent.click(toggle);
  if (view.result.invoiceType === "F1")
    await userEvent.click(
      view.shadowRoot!.querySelector<HTMLElement>(`[data-test=document-${document}]`)!,
    );
  await flush(el);
}

const overrideDialog = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-supervisor-override-dialog");

/** Boots, logs in, rings a cash sale — leaving the app on the ticket screen where the Reprint / Open
 * drawer levers live. */
async function toTicket(el: TillApp): Promise<void> {
  const c = await toCounter(el);
  c.store.addProduct(coffee, "2");
  await el.updateComplete;
  emit(c, "confirm-payment", { method: "cash", amount: "5" });
  await flush(el);
}

describe("till-app", () => {
  describe("reprint in another receipt language", () => {
    const SPAIN = ["es-ES", "ca-ES", "gl-ES", "eu-ES"];
    const languageDialog = (el: TillApp) =>
      el.shadowRoot!.querySelector<HTMLElement>("till-reprint-language-dialog");
    const radio = (el: TillApp, language: string) =>
      languageDialog(el)!.shadowRoot!.querySelector<HTMLInputElement>(
        `input[name="language"][value="${language}"]`,
      )!;
    const dialogButton = (el: TillApp, name: string) =>
      languageDialog(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-reprint-${name}]`)!;

    async function soldWith(
      tillOverrides: Record<string, unknown>,
      api: Record<string, unknown> = {},
    ) {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, ...tillOverrides }),
        ...api,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      const workingOrderId = c.store.id;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      return { el, workingOrderId };
    }

    it("asks which language, starting on the one the sale was filed in, and reprints in the one chosen", async () => {
      const { el, workingOrderId } = await soldWith(
        { invoiceLocale: "eu-ES", receiptLanguages: SPAIN },
        { recordSale: vi.fn().mockResolvedValue({ ...saleResult, locale: "ca-ES" }) },
      );

      emit(ticket(el)!, "reprint");
      await flush(el);

      expect(currentApi.reprint).not.toHaveBeenCalled();
      expect(radio(el, "ca-ES").checked).toBe(true);
      radio(el, "gl-ES").click();
      dialogButton(el, "confirm").click();
      await flush(el);

      expect(vi.mocked(currentApi.reprint).mock.calls).toEqual([[workingOrderId, "gl-ES"]]);
      expect(languageDialog(el)).toBeNull();
      expect(alertShown(el)).toBeNull();
    });

    it("starts on the venue's language when the sale names none", async () => {
      const { el } = await soldWith(
        { invoiceLocale: "eu-ES", receiptLanguages: SPAIN },
        { recordSale: vi.fn().mockResolvedValue({ ...saleResult, locale: undefined }) },
      );

      emit(ticket(el)!, "reprint");
      await flush(el);

      expect(radio(el, "eu-ES").checked).toBe(true);
    });

    it("offers the sale's own language, and starts on it, when it is not one of the receipt languages", async () => {
      const { el, workingOrderId } = await soldWith(
        { invoiceLocale: "eu-ES", receiptLanguages: SPAIN },
        { recordSale: vi.fn().mockResolvedValue({ ...saleResult, locale: "en-GB" }) },
      );

      emit(ticket(el)!, "reprint");
      await flush(el);

      expect(
        [
          ...languageDialog(el)!.shadowRoot!.querySelectorAll<HTMLInputElement>(
            'input[name="language"]',
          ),
        ].map((input) => input.value),
      ).toEqual([...SPAIN, "en-GB"]);
      expect(radio(el, "en-GB").checked).toBe(true);
      dialogButton(el, "confirm").click();
      await flush(el);
      expect(vi.mocked(currentApi.reprint).mock.calls).toEqual([[workingOrderId, "en-GB"]]);
    });

    it("asks with one receipt language offered when the sale was filed in another", async () => {
      const { el } = await soldWith(
        { invoiceLocale: "es-ES", receiptLanguages: ["es-ES"] },
        { recordSale: vi.fn().mockResolvedValue({ ...saleResult, locale: "ca-ES" }) },
      );

      emit(ticket(el)!, "reprint");
      await flush(el);

      expect(currentApi.reprint).not.toHaveBeenCalled();
      expect(radio(el, "ca-ES").checked).toBe(true);
      expect(radio(el, "es-ES").checked).toBe(false);
    });

    it("reprints nothing when the language question is cancelled", async () => {
      const { el } = await soldWith({ receiptLanguages: SPAIN });

      emit(ticket(el)!, "reprint");
      await flush(el);
      dialogButton(el, "cancel").click();
      await flush(el);

      expect(languageDialog(el)).toBeNull();
      expect(currentApi.reprint).not.toHaveBeenCalled();
    });

    it("says so when the copy in the chosen language could not be printed", async () => {
      const { el } = await soldWith(
        { receiptLanguages: SPAIN },
        { reprint: vi.fn().mockRejectedValue({ code: "server.internal" }) },
      );

      emit(ticket(el)!, "reprint");
      await flush(el);
      dialogButton(el, "confirm").click();
      await flush(el);

      expect(currentApi.reprint).toHaveBeenCalledOnce();
      expect(alertShown(el)!.textContent).toContain(t("reprint.error"));
    });

    it("closes the language question when the till locks, reprinting nothing", async () => {
      const { el } = await soldWith({ receiptLanguages: SPAIN });

      emit(ticket(el)!, "reprint");
      await flush(el);
      expect(languageDialog(el)).not.toBeNull();
      emit(ticket(el)!, "logout");
      await flush(el);

      expect(languageDialog(el)).toBeNull();
      expect(currentApi.reprint).not.toHaveBeenCalled();
    });

    it("reprints at once, in the language the sale was filed in, when there is one receipt language", async () => {
      const { el, workingOrderId } = await soldWith({
        invoiceLocale: "en-GB",
        receiptLanguages: ["en-GB"],
      });

      emit(ticket(el)!, "reprint");
      await flush(el);

      expect(languageDialog(el)).toBeNull();
      expect(vi.mocked(currentApi.reprint).mock.calls).toEqual([[workingOrderId]]);
    });
  });

  describe("the counter's receipt language", () => {
    const OFFERED = ["ca-ES", "es-ES"];
    const languageButton = (el: TillApp) =>
      tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-receipt-language]");
    const languageDialog = (el: TillApp) =>
      el.shadowRoot!.querySelector<HTMLElement & { purpose: string }>(
        "till-reprint-language-dialog",
      );
    const checkedLanguage = (el: TillApp) =>
      languageDialog(el)!.shadowRoot!.querySelector<HTMLInputElement>("input:checked")!.value;
    const alert = (el: TillApp) => alertShown(el) as HTMLElement | null;

    async function choose(el: TillApp, language: string): Promise<void> {
      languageButton(el)!.click();
      await flush(el);
      const dialog = languageDialog(el)!;
      dialog.shadowRoot!.querySelector<HTMLInputElement>(`input[value="${language}"]`)!.click();
      dialog.shadowRoot!.querySelector<HTMLElement>("[data-reprint-confirm]")!.click();
      await flush(el);
    }

    async function counterWith(overrides: Record<string, unknown> = {}, ring = true) {
      const { el } = await mountApp({
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, invoiceLocale: "ca-ES", receiptLanguages: OFFERED }),
        setOrderReceiptLanguage: vi.fn().mockResolvedValue({ revision: 1 }),
        ...overrides,
      });
      const c = await toCounter(el);
      if (ring) c.store.addProduct(coffee, "2");
      await flush(el);
      return { el, c };
    }

    it("offers no language button when the venue offers one receipt language", async () => {
      const { el, c } = await counterWith({
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, fullInvoices: true, receiptLanguages: ["es-ES"] }),
      });

      expect(counterInvoiceAction(c)).not.toBeNull();
      expect(languageButton(el)).toBeNull();
    });

    it("shows the venue's language until staff choose another, then sends the chosen one with the sale", async () => {
      const { el, c } = await counterWith();
      const id = c.store.id;
      expect(languageButton(el)!.textContent!.trim()).toBe(spanishCatalanTicketLabel);

      languageButton(el)!.click();
      await flush(el);
      expect(languageDialog(el)!.purpose).toBe("receipt");
      expect(checkedLanguage(el)).toBe("ca-ES");
      languageDialog(el)!
        .shadowRoot!.querySelector<HTMLInputElement>('input[value="es-ES"]')!
        .click();
      languageDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-reprint-confirm]")!.click();
      await flush(el);

      expect(languageDialog(el)).toBeNull();
      expect(languageButton(el)!.textContent!.trim()).toBe(spanishSpanishTicketLabel);
      expect(currentApi.setOrderReceiptLanguage).not.toHaveBeenCalled();
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(currentApi.recordSale).toHaveBeenCalledWith(
        expect.anything(),
        { method: "cash", amount: "5" },
        id,
        undefined,
        undefined,
        "es-ES",
        undefined,
        null,
        "eat_in",
        null,
        undefined,
        undefined,
      );
    });

    it("keeps Move closed if the receipt language cannot be saved", async () => {
      const { el, c } = await counterWith({
        setOrderReceiptLanguage: vi.fn().mockRejectedValue({ code: "server.internal" }),
      });
      await choose(el, "es-ES");
      const menu = counterTicketMenu(c);
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      await userEvent.click(menu.querySelector('[data-action="move"]')!);
      await expect
        .poll(() => alertShown(el)?.textContent)
        .toContain(t("receipt_language.held_unsaved"));
      expect(
        c
          .shadowRoot!.querySelector("till-held-orders")
          ?.shadowRoot?.querySelector("[data-table-picker]"),
      ).toBeFalsy();
    });

    it("keeps the language when the question is cancelled", async () => {
      const { el } = await counterWith();

      languageButton(el)!.click();
      await flush(el);
      languageDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-reprint-cancel]")!.click();
      await flush(el);

      expect(languageDialog(el)).toBeNull();
      expect(languageButton(el)!.textContent!.trim()).toBe(spanishCatalanTicketLabel);
    });

    it("sends the chosen language with an integrated card payment", async () => {
      const { el, c } = await counterWith();
      const id = c.store.id;

      await choose(el, "es-ES");
      emit(c, "collect-card", {});
      await flush(el);

      expect(currentApi.pay).toHaveBeenCalledWith(
        expect.objectContaining({ id, receiptLanguage: "es-ES" }),
      );
    });

    it("saves the chosen language when the order is placed, and sends it again when it is collected", async () => {
      const placeOrder = vi.fn().mockResolvedValue({ id: "placed", status: "placed" });
      const { el, c } = await counterWith({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        placeOrder,
      });
      const id = c.store.id;

      await choose(el, "es-ES");
      await sendCounterAndReopen(el, { receiptLanguage: "es-ES" });
      await flush(el);

      expect(currentApi.setOrderReceiptLanguage).toHaveBeenCalledWith(id, {
        expectedEdit: null,
        revision: 0,
        language: "es-ES",
      });
      expect(
        vi.mocked(currentApi.setOrderReceiptLanguage).mock.invocationCallOrder[0],
      ).toBeGreaterThan(vi.mocked(currentApi.parkOrder).mock.invocationCallOrder[0]!);
      expect(
        vi.mocked(currentApi.setOrderReceiptLanguage).mock.invocationCallOrder[0],
      ).toBeLessThan(placeOrder.mock.invocationCallOrder[0]!);
      expect(languageButton(el)!.textContent!.trim()).toBe(spanishSpanishTicketLabel);
      emit(c, "collect-order", { method: "cash", amount: "5" });
      await flush(el);
      expect(currentApi.collectOrder).toHaveBeenCalledWith(
        id,
        { method: "cash", amount: "5" },
        "es-ES",
        null,
        null,
      );
    });

    it("keeps each order's own language: a held order keeps its choice and the next sale starts on the venue's", async () => {
      const { el, c } = await counterWith({
        retrieveWorkingOrder: vi.fn(async (id: string) => ({
          zoneId: null,
          kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 1 },
          id,
          orderNumber: 5,
          label: null,
          revision: 1,
          receiptLanguage: "es-ES",
          discounts: [],
          lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
        })),
      });
      const held = c.store.id;

      await choose(el, "es-ES");
      emit(c, "park-order", {});
      await flush(el);

      expect(currentApi.setOrderReceiptLanguage).toHaveBeenCalledWith(held, {
        expectedEdit: null,
        revision: 0,
        language: "es-ES",
      });
      expect(c.store.id).not.toBe(held);
      c.store.addProduct(coffee, "1");
      await flush(el);
      expect(languageButton(el)!.textContent!.trim()).toBe(spanishCatalanTicketLabel);
      c.store.removeLine(0);
      await flush(el);

      emit(c, "retrieve-order", { id: held });
      await flush(el);
      expect(c.store.id).toBe(held);
      expect(languageButton(el)!.textContent!.trim()).toBe(spanishSpanishTicketLabel);
    });

    it("waits for a held order's chosen language to be saved before a pressed Reload reloads", async () => {
      const reload = vi.fn();
      let answer!: (value: unknown) => void;
      const { el, c } = await counterWith({
        setOrderReceiptLanguage: vi.fn(() => new Promise((resolve) => (answer = resolve))),
      });
      el.reload = reload;
      await choose(el, "es-ES");
      emit(c, "park-order", {});
      await flush(el);
      expect(currentApi.parkOrder).toHaveBeenCalledOnce();
      expect(currentApi.setOrderReceiptLanguage).toHaveBeenCalledOnce();
      window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
      await flush(el);
      await userEvent.click(
        el
          .shadowRoot!.querySelector("wt-banner[data-test=update-bar]")!
          .shadowRoot!.querySelector("wt-button")!
          .shadowRoot!.querySelector("button")!,
      );
      await flush(el);
      expect(reload).not.toHaveBeenCalled();
      answer({ revision: 1 });
      await flush(el);
      expect(reload).toHaveBeenCalledOnce();
    });

    it("holds the order, and says so, when its chosen language could not be saved", async () => {
      const { el, c } = await counterWith({
        setOrderReceiptLanguage: vi.fn().mockRejectedValue({ code: "server.internal" }),
      });
      const held = c.store.id;

      await choose(el, "es-ES");
      emit(c, "park-order", {});
      await flush(el);

      expect(currentApi.parkOrder).toHaveBeenCalledWith(expect.objectContaining({ id: held }));
      expect(c.store.id).not.toBe(held);
      expect(c.store.lineCount).toBe(0);
      expect(alert(el)!.textContent).toContain("Aparcado sin su idioma del ticket");
      expect(alert(el)!.textContent).not.toContain(spanishOpenItHint);
    });

    it("starts a retrieved order on its stored language, saves a new choice at once, and saves later edits from the revision that answered", async () => {
      const setOrderReceiptLanguage = vi.fn().mockResolvedValue({ revision: 4 });
      const { el, c } = await counterWith(
        {
          setOrderReceiptLanguage,
          retrieveWorkingOrder: vi.fn().mockResolvedValue({
            zoneId: null,
            kitchenNote: {
              scope: { workingOrderId: "wo-1" },
              note: null,
              revision: 0,
              ownerRevision: 3,
            },
            id: "wo-1",
            orderNumber: 5,
            label: null,
            revision: 3,
            receiptLanguage: "es-ES",
            discounts: [],
            lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
          }),
        },
        false,
      );
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      expect(languageButton(el)!.textContent!.trim()).toBe(spanishSpanishTicketLabel);

      await choose(el, "ca-ES");

      expect(setOrderReceiptLanguage).toHaveBeenCalledWith("wo-1", {
        expectedEdit: null,
        revision: 3,
        language: "ca-ES",
      });
      expect(languageButton(el)!.textContent!.trim()).toBe(spanishCatalanTicketLabel);
      expect(c.store.revision).toBe(4);
      c.store.addProduct(coffee, "1");
      await flush(el);
      emit(c, "confirm-payment", { method: "cash", amount: "10" });
      await flush(el);
      expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
      expect(currentApi.recordSale).toHaveBeenCalledWith(
        expect.anything(),
        { method: "cash", amount: "10" },
        "wo-1",
        undefined,
        undefined,
        "ca-ES",
        undefined,
        null,
        "eat_in",
        null,
        undefined,
        { revision: 4, label: undefined },
      );
    });

    it("keeps charging the box's total once only the receipt language of a retrieved order is saved", async () => {
      const { el, c } = await counterWith(
        {
          setOrderReceiptLanguage: vi.fn().mockResolvedValue({ revision: 4 }),
          retrieveWorkingOrder: vi.fn().mockResolvedValue({
            zoneId: null,
            kitchenNote: {
              scope: { workingOrderId: "wo-1" },
              note: null,
              revision: 0,
              ownerRevision: 3,
            },
            id: "wo-1",
            orderNumber: 5,
            label: null,
            revision: 3,
            // Two coffees add up to 3.00; the box's figure is 2.70.
            total: "2.70",
            discounts: [],
            lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
          }),
        },
        false,
      );
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      expect(tenderPay(el).store.total).toBe("2.70");

      await choose(el, "es-ES");

      expect(c.store.revision).toBe(4);
      expect(tenderPay(el).store.total).toBe("2.70");
    });

    it("keeps charging the box's total once placing saves only a language the box did not take before", async () => {
      const setOrderReceiptLanguage = vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue({ revision: 5 });
      const { el, c } = await counterWith(
        {
          zonePolicy: { serviceMode: "ticket_then_pay" },
          setOrderReceiptLanguage,
          retrieveWorkingOrder: vi.fn(async (id: string) => ({
            zoneId: null,
            kitchenNote: {
              scope: { workingOrderId: id },
              note: null,
              revision: 0,
              ownerRevision: 4,
            },
            id,
            orderNumber: 5,
            label: null,
            revision: 4,
            // Two coffees add up to 3.00; the box's figure is 2.70.
            total: "2.70",
            discounts: [],
            lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
          })),
        },
        false,
      );
      c.store.addProduct(coffee, "1");
      await flush(el);
      await choose(el, "es-ES");
      // Pay saves the order and then fails to save its language, so the order is saved without it.
      tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
      await flush(el);
      expect(currentApi.parkOrder).toHaveBeenCalledOnce();
      expect(setOrderReceiptLanguage).toHaveBeenCalledOnce();

      // The changed dish is saved and read back at the box's figure, then the language is saved.
      c.store.setLineQuantity(0, "2");
      await flush(el);
      let atSend;
      vi.mocked(currentApi.placeOrder).mockImplementationOnce(async () => {
        atSend = { revision: c.store.revision, total: c.store.total };
        return placedResult;
      });
      await sendCounterAndReopen(el, { receiptLanguage: "es-ES", revision: 5, total: "2.70" });
      expect(atSend).toEqual({ revision: 5, total: "2.70" });
      await flush(el);

      expect(currentApi.updateWorkingOrder).toHaveBeenCalledOnce();
      expect(setOrderReceiptLanguage).toHaveBeenLastCalledWith(
        c.store.id,
        expect.objectContaining({ revision: 4, language: "es-ES" }),
      );
      expect(currentApi.placeOrder).toHaveBeenCalledWith(c.store.id, null);
      expect(c.store.revision).toBe(5);
      expect(tenderPay(el).store.total).toBe("2.70");
    });

    it("starts a retrieved order on the venue's language when its stored one is no longer offered", async () => {
      const { el, c } = await counterWith(
        {
          retrieveWorkingOrder: vi.fn().mockResolvedValue({
            zoneId: null,
            kitchenNote: {
              scope: { workingOrderId: "wo-1" },
              note: null,
              revision: 0,
              ownerRevision: 3,
            },
            id: "wo-1",
            orderNumber: 5,
            label: null,
            revision: 3,
            receiptLanguage: "gl-ES",
            discounts: [],
            lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
          }),
        },
        false,
      );
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);

      expect(languageButton(el)!.textContent!.trim()).toBe(spanishCatalanTicketLabel);
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(currentApi.recordSale).toHaveBeenCalledWith(
        expect.anything(),
        { method: "cash", amount: "5" },
        "wo-1",
        undefined,
        undefined,
        undefined,
        undefined,
        null,
        "eat_in",
        null,
        undefined,
        undefined,
      );
    });

    it("saves nothing when staff confirm the language already shown", async () => {
      const { el, c } = await counterWith({}, false);
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);

      await choose(el, "ca-ES");

      expect(currentApi.setOrderReceiptLanguage).not.toHaveBeenCalled();
      expect(c.store.revision).toBe(3);
      expect(languageButton(el)!.textContent!.trim()).toBe(spanishCatalanTicketLabel);
    });

    it("reads the order again when its language was saved from a copy changed elsewhere", async () => {
      const retrieveWorkingOrder = vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 3,
        },
        id: "wo-1",
        orderNumber: 5,
        label: null,
        revision: 3,
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      });
      const { el, c } = await counterWith(
        {
          retrieveWorkingOrder,
          setOrderReceiptLanguage: vi
            .fn()
            .mockRejectedValue({ code: "working_order.out_of_date", revision: 5 }),
        },
        false,
      );
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      retrieveWorkingOrder.mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 5,
        },
        id: "wo-1",
        orderNumber: 5,
        label: null,
        revision: 5,
        receiptLanguage: "es-ES",
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      });

      await choose(el, "es-ES");

      expect(c.store.revision).toBe(5);
      expect(languageButton(el)!.textContent!.trim()).toBe(spanishSpanishTicketLabel);
      expect(alert(el)!.textContent).toContain(t("held.changed_elsewhere"));
    });

    it("says so, keeping the language shown, when the choice could not be saved", async () => {
      const { el, c } = await counterWith(
        {
          setOrderReceiptLanguage: vi.fn().mockRejectedValue({ code: "server.internal" }),
        },
        false,
      );
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);

      await choose(el, "es-ES");

      expect(languageButton(el)!.textContent!.trim()).toBe(spanishCatalanTicketLabel);
      expect(c.store.revision).toBe(3);
      expect(alert(el)!.textContent).toContain("No se ha podido guardar el idioma del ticket.");
    });
  });

  it("shows a printerless F1 original and rereads its status after later printing", async () => {
    let printed = false;
    const getReceiptPrintStatus = vi.fn(async () =>
      printed ? { status: "queued", jobId: "original", canRetry: false } : { status: "not_queued" },
    );
    const printReceipt = vi.fn(async () => {
      printed = true;
    });
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValue({ roles: [roleOf("receipt", null, [BAR_PRINTER])] });
    const { el } = await mountApp({
      recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      getReceiptPrintStatus,
      getDeviceEquipment,
      printReceipt,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    const id = c.store.id;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
    ).toContain(spanishFullInvoiceNotDelivered);
    await showTicketDocument(el, "receipt");
    const part = (key: string) =>
      ticket(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-test=${key}]`);
    expect(part("print-receipt")).toBeNull();
    await userEvent.click(part("invoice-printer-toggle")!);
    await flush(el);
    expect(part("print-receipt")).toBeNull();
    getDeviceEquipment.mockResolvedValue(receiptPrinterEquipment());
    await userEvent.click(part("invoice-printer-refresh")!);
    await flush(el);
    await userEvent.click(part("print-receipt")!);
    await flush(el);
    expect(printReceipt).toHaveBeenCalledWith(id);
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
    ).toContain(spanishOriginalWaitingToPrint);
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=print-receipt]")).toBeNull();
    expect(getReceiptPrintStatus.mock.calls).toEqual([[id], [id]]);
    expect(currentApi.recordSale).toHaveBeenCalledOnce();
  });

  describe("while the open printer list's read is out", () => {
    const openReceiptPrinters = async (firstRead: "fails" | "answers") => {
      const getDeviceEquipment = vi
        .fn()
        .mockResolvedValue({ roles: [roleOf("receipt", null, [BAR_PRINTER])] });
      const { el } = await mountApp({
        recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
        getDeviceEquipment,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      await showTicketDocument(el, "receipt");
      const view = ticket(el)!;
      if (firstRead === "fails") getDeviceEquipment.mockRejectedValueOnce(new Error("offline"));
      await userEvent.click(
        view.shadowRoot!.querySelector<HTMLElement>("[data-test=invoice-printer-toggle]")!,
      );
      await flush(el);
      return { el, view, getDeviceEquipment };
    };
    const pressAndHold = async (
      el: TillApp,
      getDeviceEquipment: ReturnType<typeof vi.fn>,
      button: HTMLElement,
    ) => {
      const held = deferred<ReturnType<typeof receiptPrinterEquipment>>();
      getDeviceEquipment.mockReturnValueOnce(held.promise);
      await userEvent.click(button);
      await flush(el);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return held;
    };
    const busy = (button: HTMLElement) =>
      button.shadowRoot!.querySelector("button")!.getAttribute("aria-disabled");

    it("keeps Try again in place, focused and ignoring presses, showing progress on the button after a failure", async () => {
      const { el, view, getDeviceEquipment } = await openReceiptPrinters("fails");
      const retry = () => view.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
      expect(view.shadowRoot!.textContent).toContain(t("document.printer_read_failed"));
      expect(view.shadowRoot!.textContent).not.toContain(t("login.loading"));
      const button = retry()!;
      const held = await pressAndHold(el, getDeviceEquipment, button);
      const reads = getDeviceEquipment.mock.calls.length;
      expect(view.shadowRoot!.textContent).not.toContain(t("login.loading"));
      expect(
        view.shadowRoot!.querySelector(`[role="status"][aria-label="${t("login.loading")}"]`),
      ).toBeNull();
      expect(button.hasAttribute("loading")).toBe(true);
      expect(view.shadowRoot!.textContent).toContain(t("document.printer_read_failed"));
      expect(retry()).toBe(button);
      expect(busy(button)).toBe("true");
      expect(view.shadowRoot!.activeElement).toBe(button);
      await userEvent.click(button);
      await flush(el);
      expect(getDeviceEquipment.mock.calls.length).toBe(reads);
      held.resolve(receiptPrinterEquipment());
      await flush(el);
      expect(retry()).toBeNull();
      expect(view.shadowRoot!.textContent).not.toContain(t("login.loading"));
    });

    it("keeps Refresh focused and ignoring presses", async () => {
      const { el, view, getDeviceEquipment } = await openReceiptPrinters("answers");
      const button = view.shadowRoot!.querySelector<HTMLElement>(
        "[data-test=invoice-printer-refresh]",
      )!;
      const held = await pressAndHold(el, getDeviceEquipment, button);
      const reads = getDeviceEquipment.mock.calls.length;
      expect(busy(button)).toBe("true");
      expect(view.shadowRoot!.activeElement).toBe(button);
      await userEvent.click(button);
      await flush(el);
      expect(getDeviceEquipment.mock.calls.length).toBe(reads);
      held.resolve(receiptPrinterEquipment());
      await flush(el);
      expect(busy(button)).toBeNull();
    });
  });

  it("retries the exhausted F1 original once while busy, then checks without filing again", async () => {
    let release!: () => void;
    let retried = false;
    const retryReceipt = vi.fn(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      retried = true;
      return { jobId: "retry" };
    });
    const { el } = await mountApp({
      recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      getReceiptPrintStatus: vi.fn(async () => ({
        status: retried ? "done" : "failed",
        jobId: retried ? "retry" : "original",
        canRetry: !retried,
      })),
      retryReceipt,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    const id = c.store.id;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=retry-receipt]")).not.toBeNull();
    emit(ticket(el)!, "retry-receipt");
    emit(ticket(el)!, "retry-receipt");
    await flush(el);
    expect(retryReceipt).toHaveBeenCalledExactlyOnceWith(id);
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=retry-receipt]")?.hasAttribute("disabled"),
    ).toBe(true);
    release();
    await flush(el);
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
    ).toContain(spanishHandOriginalToCustomer);
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
    ).toContain(spanishFullInvoiceNotDelivered);
    expect(currentApi.recordSale).toHaveBeenCalledOnce();
  });

  it("sends no F1 retry for an original whose printer is not this till's invoice printer", async () => {
    const retryReceipt = vi.fn().mockResolvedValue({ jobId: "retry" });
    const { el } = await mountApp({
      recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({
        status: "failed",
        jobId: "original",
        canRetry: true,
        printerWithdrawn: true,
      }),
      retryReceipt,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=retry-receipt]")).toBeNull();
    emit(ticket(el)!, "retry-receipt");
    await flush(el);
    expect(retryReceipt).not.toHaveBeenCalled();
    expect(alertShown(el)).toBeNull();
  });

  it("keeps a refused F1 retry visible when a later status read recovers", async () => {
    const getReceiptPrintStatus = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue({ status: "failed", jobId: "original", canRetry: true });
    const { el } = await mountApp({
      recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      getReceiptPrintStatus,
      retryReceipt: vi.fn().mockRejectedValue({ code: "print_queue.failed" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
    ).toContain(t("invoice.print_rechecking"));
    await vi.advanceTimersByTimeAsync(5_000);
    await el.updateComplete;
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
    ).not.toContain(t("invoice.print_rechecking"));
    emit(ticket(el)!, "retry-receipt");
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    expect(alertShown(el)?.textContent).toContain(t("receipt.error"));
    await vi.advanceTimersByTimeAsync(5_000);
    await el.updateComplete;
    expect(alertShown(el)?.textContent).toContain(t("receipt.error"));
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=retry-receipt]")?.hasAttribute("disabled"),
    ).toBe(false);
    expect(currentApi.recordSale).toHaveBeenCalledOnce();
  });

  it("a successful F1 original enqueue followed by a failed read does not offer another original", async () => {
    const { el } = await mountApp({
      recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValueOnce({ status: "not_queued" })
        .mockRejectedValue({ code: "connection.failed" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    emit(ticket(el)!, "print-receipt");
    await flush(el);
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
    ).toContain(t("invoice.print_rechecking"));
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=print-receipt]")).toBeNull();
    expect(alertShown(el)).toBeNull();
    expect(currentApi.printReceipt).toHaveBeenCalledOnce();
  });

  it.each(["different", "same"])(
    "ignores an earlier F1 status response after reopening a %s working order",
    async (order) => {
      let release!: (value: unknown) => void;
      const { el } = await mountApp({
        recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
        getReceiptPrintStatus: vi
          .fn()
          .mockImplementationOnce(
            () =>
              new Promise((resolve) => {
                release = resolve;
              }),
          )
          .mockResolvedValue({ status: "not_queued" }),
      });
      let c = await toCounter(el);
      if (order === "same") {
        emit(c, "retrieve-order", { id: "wo-1" });
        await flush(el);
      } else c.store.addProduct(coffee, "2");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      await pressBack(el, () => closeTicket(el));
      await startCounterBasket(el);
      c = counter(el)!;
      if (order === "same") {
        emit(c, "retrieve-order", { id: "wo-1" });
        await flush(el);
      } else c.store.addProduct(coffee, "2");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      release({ status: "done", jobId: "old-original", canRetry: false });
      await flush(el);
      expect(
        ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
      ).toContain("El original no se ha enviado");
      expect(ticket(el)!.originalReceiptPrint).toEqual({ status: "not_queued" });
    },
  );

  it("confirms customer handover once while busy without device printing capability or refiling", async () => {
    let release!: (value: unknown) => void;
    const confirmed = {
      status: "done",
      jobId: "original",
      canRetry: false,
      handover: { personId: "staff-1", confirmedAt: "2026-08-05T12:40:00.000Z" },
    };
    const confirmReceiptHandover = vi.fn(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const { el } = await mountApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, deviceId: "dev-1", capabilities: ["take-cash"] }),
      recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValue({ status: "done", jobId: "original", canRetry: false }),
      confirmReceiptHandover,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    const id = c.store.id;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(ticket(el)!.canPrintReceipt).toBe(false);
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=confirm-handover]")).not.toBeNull();
    emit(ticket(el)!, "confirm-handover");
    emit(ticket(el)!, "confirm-handover");
    await flush(el);
    expect(confirmReceiptHandover).toHaveBeenCalledExactlyOnceWith(id);
    expect(
      ticket(el)!
        .shadowRoot!.querySelector("[data-test=confirm-handover]")
        ?.hasAttribute("disabled"),
    ).toBe(true);
    release(confirmed);
    await flush(el);
    expect(ticket(el)!.originalReceiptPrint).toEqual(confirmed);
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
    ).toContain(spanishHandoverConfirmed);
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=confirm-handover]")).toBeNull();
    emit(ticket(el)!, "confirm-handover");
    await flush(el);
    expect(confirmReceiptHandover).toHaveBeenCalledOnce();
    expect(currentApi.recordSale).toHaveBeenCalledOnce();
    expect(currentApi.printReceipt).not.toHaveBeenCalled();
    expect(currentApi.reprint).not.toHaveBeenCalled();
  });

  it("keeps a refused customer handover visible after a status read recovers and allows retry", async () => {
    const done = { status: "done", jobId: "original", canRetry: false };
    const confirmReceiptHandover = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue({
        ...done,
        handover: { personId: "staff", confirmedAt: "2026-08-05T12:40:00.000Z" },
      });
    const stream = liveReadFixture();
    const { el } = await mountApp({
      readLiveEvents: vi.fn(stream.read),
      recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValueOnce(done)
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(done),
      confirmReceiptHandover,
    });
    const c = await toCounter(el);
    stream.event("ready");
    await flush(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    c.store.addProduct(coffee, "2");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    emit(ticket(el)!, "confirm-handover");
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    expect(alertShown(el)?.textContent).toContain(spanishHandoverNotConfirmed);
    stream.event("change", '[{"type":"print_jobs"}]');
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
    ).toContain(t("invoice.print_rechecking"));
    await vi.advanceTimersByTimeAsync(5_000);
    await el.updateComplete;
    expect(
      ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent,
    ).not.toContain(t("invoice.print_rechecking"));
    expect(alertShown(el)?.textContent).toContain(spanishHandoverNotConfirmed);
    emit(ticket(el)!, "confirm-handover");
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    expect(alertShown(el)).toBeNull();
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=confirm-handover]")).toBeNull();
    expect(confirmReceiptHandover).toHaveBeenCalledTimes(2);
    expect(currentApi.recordSale).toHaveBeenCalledOnce();
  });

  it.each(["not_queued", "queued", "printing", "failed"])(
    "refuses an emitted customer handover event while the original is %s",
    async (status) => {
      const confirmReceiptHandover = vi.fn();
      const { el } = await mountApp({
        recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
        getReceiptPrintStatus: vi
          .fn()
          .mockResolvedValue(
            status === "not_queued"
              ? { status }
              : { status, jobId: "original", canRetry: status === "failed" },
          ),
        confirmReceiptHandover,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      emit(ticket(el)!, "confirm-handover");
      await flush(el);
      expect(confirmReceiptHandover).not.toHaveBeenCalled();
      expect(currentApi.recordSale).toHaveBeenCalledOnce();
    },
  );

  it.each(["different", "same"])(
    "ignores customer handover completion after reopening a %s working order",
    async (order) => {
      let release!: (value: unknown) => void;
      const { el } = await mountApp({
        recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
        getReceiptPrintStatus: vi
          .fn()
          .mockResolvedValue({ status: "done", jobId: "original", canRetry: false }),
        confirmReceiptHandover: vi.fn(
          () =>
            new Promise((resolve) => {
              release = resolve;
            }),
        ),
      });
      let c = await toCounter(el);
      if (order === "same") {
        emit(c, "retrieve-order", { id: "wo-1" });
        await flush(el);
      } else c.store.addProduct(coffee, "2");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      emit(ticket(el)!, "confirm-handover");
      await flush(el);
      expect(currentApi.confirmReceiptHandover).toHaveBeenCalledOnce();
      closeTicket(el);
      await flush(el);
      c = counter(el)!;
      if (order === "same") {
        emit(c, "retrieve-order", { id: "wo-1" });
        await flush(el);
      } else c.store.addProduct(coffee, "2");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      release({
        status: "done",
        jobId: "old-original",
        canRetry: false,
        handover: { personId: "old-staff", confirmedAt: "2026-08-05T12:40:00.000Z" },
      });
      await flush(el);
      expect(ticket(el)!.originalReceiptPrint).toEqual({
        status: "done",
        jobId: "original",
        canRetry: false,
      });
      expect(ticket(el)!.shadowRoot!.querySelector("[data-test=confirm-handover]")).not.toBeNull();
      expect(ticket(el)!.originalReceiptBusy).toBe(false);
    },
  );

  it("does not confirm customer handover for F2 even when its print state says done", async () => {
    const confirmReceiptHandover = vi.fn();
    const { el } = await mountApp({ confirmReceiptHandover });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    Object.assign(el, {
      originalReceiptPrint: { status: "done", jobId: "original", canRetry: false },
    });
    await flush(el);
    emit(ticket(el)!, "confirm-handover");
    await flush(el);
    expect(confirmReceiptHandover).not.toHaveBeenCalled();
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=confirm-handover]")).toBeNull();
  });

  it("ignores a refused customer handover after locking the till", async () => {
    let refuse!: (value: unknown) => void;
    const { el } = await mountApp({
      recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValue({ status: "done", jobId: "original", canRetry: false }),
      confirmReceiptHandover: vi.fn(
        () =>
          new Promise((_resolve, reject) => {
            refuse = reject;
          }),
      ),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    emit(ticket(el)!, "confirm-handover");
    await flush(el);
    expect(currentApi.confirmReceiptHandover).toHaveBeenCalledOnce();
    emit(ticket(el)!, "logout");
    await flush(el);
    refuse({ code: "connection.failed" });
    await flush(el);
    expect(ticket(el)).toBeNull();
    expect(alertShown(el)).toBeNull();
  });

  it("fetches the F2 original print status before offering a document", async () => {
    const getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "not_queued" });
    const { el } = await mountApp({ getReceiptPrintStatus });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(getReceiptPrintStatus).toHaveBeenCalledExactlyOnceWith(c.store.id);
    expect(ticket(el)!.deliveriesReadFailed).toBe(false);
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=original-delivery]")).toBeNull();
  });

  describe("a full invoice's delivery on the sale view (A231q B5)", () => {
    const none = { retryOriginal: null, print: null, receiptInstead: null, email: null };
    const a4Offer = {
      printers: [{ id: "p1", name: "Office", kind: "a4" as const }],
      designation: "original" as const,
    };
    const attempt = (over: Partial<InvoiceDeliveryAttempt> = {}): InvoiceDeliveryAttempt => ({
      id: "d1",
      medium: "a4",
      designation: "original",
      status: "queued",
      failureCode: null,
      requestedAt: "2026-08-05T12:35:00.000Z",
      at: null,
      personId: "p1",
      printerHold: null,
      lateSuccess: false,
      ...over,
    });
    const statusOf = (
      current: InvoiceDeliveryAttempt | null,
      actions: Partial<InvoiceDeliveryStatus["actions"]> = {},
    ): InvoiceDeliveryStatus => ({
      current,
      originalCompleted: current?.status === "sent",
      originalPrinterId: current?.medium === "a4" ? "p1" : null,
      actions: { ...none, ...actions },
      history: current === null ? [] : [current],
    });
    const deliveryLine = (el: TillApp) =>
      ticket(el)!.shadowRoot!.querySelector("[data-test=delivery-status]")?.textContent?.trim();
    const part = (el: TillApp, name: string) =>
      ticket(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-test=${name}]`);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

    /**
     * Mounts the app and completes an F1 sale, leaving its sale view open. With `fakeClock`, the
     * clock is faked just before the sale, as `flush` needs a real one until then.
     */
    async function soldF1(
      overrides: Record<string, unknown>,
      fakeClock = false,
      beforePayment?: () => void,
    ) {
      const { el } = await mountApp({
        recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
        ...overrides,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      const id = c.store.id;
      if (fakeClock)
        vi.useFakeTimers({
          toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
        });
      beforePayment?.();
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      return { el, id };
    }

    /** Lets the fake clock run `ms` and the app redraw. */
    async function pass(el: TillApp, ms: number): Promise<void> {
      await vi.advanceTimersByTimeAsync(ms);
      await el.updateComplete;
    }

    it("live delivery changes reread receipt and invoice status and keep the five-second chain", async () => {
      const stream = liveReadFixture();
      const getInvoiceDeliveries = vi.fn().mockResolvedValue(statusOf(attempt()));
      const { el } = await soldF1(
        { readLiveEvents: vi.fn(stream.read), getInvoiceDeliveries },
        true,
      );
      try {
        await pass(el, 0);
        stream.event("ready");
        await pass(el, 0);
        const reads = getInvoiceDeliveries.mock.calls.length;
        const receiptReads = vi.mocked(currentApi.getReceiptPrintStatus).mock.calls.length;
        getInvoiceDeliveries.mockResolvedValue(statusOf(attempt({ status: "sending" })));
        stream.event("change", '[{"type":"outgoing_mail"}]');
        await pass(el, 0);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(reads + 1);
        expect(currentApi.getReceiptPrintStatus).toHaveBeenCalledTimes(receiptReads + 1);
        expect(ticket(el)!.deliveries?.current?.status).toBe("sending");
        await pass(el, 5_000);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(reads + 2);
        let release!: (answer: InvoiceDeliveryStatus) => void;
        getInvoiceDeliveries.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              release = resolve;
            }),
        );
        stream.event("change", '[{"type":"print_jobs"}]');
        await pass(el, 0);
        expect(ticket(el)!.originalReceiptBusy).toBe(false);
        stream.event("change", '[{"type":"invoice_deliveries"}]');
        await pass(el, 0);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(reads + 3);
        getInvoiceDeliveries.mockResolvedValue(statusOf(attempt({ status: "sent" })));
        release(statusOf(attempt({ status: "sending" })));
        await pass(el, 0);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(reads + 4);
        expect(deliveryLine(el)).toBe("Impresa en A4.");
        closeTicket(el);
        await pass(el, 0);
        stream.event("change", '[{"type":"invoice_deliveries"}]');
        await pass(el, 5_000);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(reads + 4);
      } finally {
        vi.useRealTimers();
      }
    });

    it("reads the status on opening, and every 5 s while an attempt waits or sends, until it ends", async () => {
      try {
        const sending = deferred<InvoiceDeliveryStatus>();
        const getInvoiceDeliveries = vi
          .fn()
          .mockResolvedValueOnce(statusOf(attempt()))
          .mockReturnValueOnce(sending.promise)
          .mockResolvedValue(statusOf(attempt({ status: "sent" })));
        const { el, id } = await soldF1({ getInvoiceDeliveries }, true);
        await pass(el, 0);
        expect(getInvoiceDeliveries.mock.calls).toEqual([[id]]);
        expect(deliveryLine(el)).toBe("Esperando a la impresora de oficina.");
        await pass(el, 4_999);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(1);
        await pass(el, 1);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(2);
        await pass(el, 5_000);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(2);
        sending.resolve(statusOf(attempt({ status: "sending", printerHold: "paper_out" })));
        await pass(el, 0);
        expect(deliveryLine(el)).toBe("Esperando en la impresora de oficina: sin papel.");
        await pass(el, 5_000);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(3);
        expect(deliveryLine(el)).toBe("Impresa en A4.");
        await pass(el, 30_000);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(3);
        expect(currentApi.recordSale).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    });

    it("stops re-reading when the sale view closes", async () => {
      let intervals: MockInstance<typeof globalThis.setInterval> | undefined;
      let clears: MockInstance<typeof globalThis.clearInterval> | undefined;
      try {
        const getInvoiceDeliveries = vi.fn().mockResolvedValue(statusOf(attempt()));
        const { el } = await soldF1({ getInvoiceDeliveries }, true, () => {
          intervals = vi.spyOn(globalThis, "setInterval");
        });
        await pass(el, 0);
        expect(getInvoiceDeliveries).toHaveBeenCalledOnce();
        const delivery = intervals!.mock.calls.map(([, delay]) => delay).lastIndexOf(5_000);
        expect(delivery).toBeGreaterThanOrEqual(0);
        const timer = intervals!.mock.results[delivery]!.value;
        clears = vi.spyOn(globalThis, "clearInterval");
        closeTicket(el);
        await pass(el, 0);
        expect(ticket(el)).toBeNull();
        expect(clears).toHaveBeenCalledWith(timer);
        await pass(el, 20_000);
        expect(getInvoiceDeliveries).toHaveBeenCalledOnce();
      } finally {
        clears?.mockRestore();
        intervals?.mockRestore();
        vi.useRealTimers();
      }
    });

    it("keeps re-reading a waiting attempt through a failed read, which it reports beside the status", async () => {
      try {
        const getInvoiceDeliveries = vi
          .fn()
          .mockResolvedValueOnce(statusOf(attempt()))
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(statusOf(attempt()));
        const { el } = await soldF1({ getInvoiceDeliveries }, true);
        await pass(el, 5_000);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(2);
        expect(part(el, "delivery-read-failed")).not.toBeNull();
        expect(deliveryLine(el)).toBe("Esperando a la impresora de oficina.");
        expect(alertShown(el)).toBeNull();
        await pass(el, 5_000);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(3);
        expect(part(el, "delivery-read-failed")).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("re-reads the status automatically while the original remains open", async () => {
      const getInvoiceDeliveries = vi
        .fn()
        .mockResolvedValueOnce(statusOf(null))
        .mockResolvedValue(statusOf(attempt({ status: "failed" })));
      const { el, id } = await soldF1({ getInvoiceDeliveries }, true);
      onTestFinished(() => void vi.useRealTimers());
      await pass(el, 0);
      expect(deliveryLine(el)).toBeUndefined();
      await pass(el, 5_000);
      expect(getInvoiceDeliveries.mock.calls).toEqual([[id], [id]]);
      expect(deliveryLine(el)).toBe("No se ha entregado.");
    });

    it("prints on A4 once per press under a new request key, holding the actions until the status is read again", async () => {
      let release!: () => void;
      let requested = 0;
      const requestPrintDelivery = vi.fn(async () => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        requested++;
        return attempt();
      });
      const getInvoiceDeliveries = vi.fn(async () =>
        requested === 0
          ? statusOf(null, { print: a4Offer })
          : statusOf(attempt({ status: "failed" }), {
              retryOriginal: { medium: "a4" },
              print: a4Offer,
            }),
      );
      const { el, id } = await soldF1({ getInvoiceDeliveries, requestPrintDelivery });
      await flush(el);
      await showTicketDocument(el, "invoice");
      emit(ticket(el)!, "print-invoice");
      emit(ticket(el)!, "print-invoice");
      await flush(el);
      expect(requestPrintDelivery).toHaveBeenCalledOnce();
      expect(part(el, "print-invoice")!.hasAttribute("disabled")).toBe(true);
      release();
      await flush(el);
      expect(part(el, "print-invoice")!.hasAttribute("disabled")).toBe(false);
      expect(deliveryLine(el)).toBe("No se ha entregado.");
      expect(part(el, "print-invoice")!.textContent!.trim()).toBe("Volver a enviar a Office");
      emit(ticket(el)!, "print-invoice");
      await flush(el);
      release();
      await flush(el);
      const [first, second] = requestPrintDelivery.mock.calls as unknown as [
        string,
        string,
        string,
      ][];
      expect(first!.slice(0, 2)).toEqual([id, "p1"]);
      expect(first![2]).toMatch(uuid);
      expect(second!.slice(0, 2)).toEqual([id, "p1"]);
      expect(second![2]).toMatch(uuid);
      expect(second![2]).not.toBe(first![2]);
      expect(currentApi.recordSale).toHaveBeenCalledOnce();
    });

    it("prints on the receipt printer the status offers, naming it on the button", async () => {
      const receiptOffer = {
        printers: [{ id: "r1", name: "Bar printer", kind: "receipt" as const }],
        designation: "original" as const,
      };
      const requestPrintDelivery = vi.fn().mockResolvedValue(attempt({ medium: "receipt" }));
      const { el, id } = await soldF1({
        getInvoiceDeliveries: vi.fn().mockResolvedValue(statusOf(null, { print: receiptOffer })),
        requestPrintDelivery,
      });
      await flush(el);
      await showTicketDocument(el, "invoice");
      expect(part(el, "print-invoice")!.textContent!.trim()).toBe("Imprimir en Bar printer");
      emit(ticket(el)!, "print-invoice");
      await flush(el);
      expect(requestPrintDelivery).toHaveBeenCalledExactlyOnceWith(id, "r1", expect.any(String));
    });

    it("keeps the view after a refused action, saying why, and no later status read clears or replaces that", async () => {
      const getInvoiceDeliveries = vi
        .fn()
        .mockResolvedValueOnce(statusOf(attempt(), { receiptInstead: { deliveryId: "d1" } }))
        .mockResolvedValueOnce(statusOf(attempt({ status: "sending" })))
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(statusOf(attempt({ status: "sending" })));
      const switchA4ToReceipt = vi.fn().mockRejectedValue({ code: "invoice_delivery.active" });
      const { el } = await soldF1({ getInvoiceDeliveries, switchA4ToReceipt }, true);
      onTestFinished(() => void vi.useRealTimers());
      await pass(el, 0);
      emit(ticket(el)!, "receipt-instead", { deliveryId: "d1" });
      await pass(el, 0);
      const refusal = () => part(el, "delivery-refused")?.textContent?.trim();
      expect(refusal()).toBe(codeMessage("invoice_delivery.active"));
      expect(alertShown(el)).toBeNull();
      expect(ticket(el)).not.toBeNull();
      expect(deliveryLine(el)).toBe(spanishSendingInvoice);
      expect(part(el, "receipt-instead")).toBeNull();
      await pass(el, 5_000);
      expect(part(el, "delivery-read-failed")).not.toBeNull();
      expect(refusal()).toBe(codeMessage("invoice_delivery.active"));
      await pass(el, 5_000);
      expect(part(el, "delivery-read-failed")).toBeNull();
      expect(refusal()).toBe(codeMessage("invoice_delivery.active"));
    });

    it("clears a refused action's message once a later action succeeds", async () => {
      const requestPrintDelivery = vi
        .fn()
        .mockRejectedValueOnce({ code: "invoice_delivery.printer_invalid" })
        .mockResolvedValue(attempt());
      const { el } = await soldF1({
        getInvoiceDeliveries: vi.fn().mockResolvedValue(statusOf(null, { print: a4Offer })),
        requestPrintDelivery,
      });
      await flush(el);
      emit(ticket(el)!, "print-invoice");
      await flush(el);
      expect(part(el, "delivery-refused")?.textContent?.trim()).toBe(
        codeMessage("invoice_delivery.printer_invalid"),
      );
      emit(ticket(el)!, "print-invoice");
      await flush(el);
      expect(requestPrintDelivery).toHaveBeenCalledTimes(2);
      expect(part(el, "delivery-refused")).toBeNull();
    });

    it("says a request that got no answer could not send the invoice", async () => {
      const { el } = await soldF1({
        getInvoiceDeliveries: vi.fn().mockResolvedValue(statusOf(null, { print: a4Offer })),
        requestPrintDelivery: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      });
      await flush(el);
      emit(ticket(el)!, "print-invoice");
      await flush(el);
      expect(part(el, "delivery-refused")?.textContent?.trim()).toBe(spanishInvoiceNotSent);
      expect(ticket(el)).not.toBeNull();
    });

    it("moves a waiting A4 to the receipt printer under a new request key, then reads both statuses again", async () => {
      const getReceiptPrintStatus = vi
        .fn()
        .mockResolvedValueOnce({ status: "not_queued" })
        .mockResolvedValue({ status: "queued", jobId: "original", canRetry: false });
      const getInvoiceDeliveries = vi
        .fn()
        .mockResolvedValueOnce(statusOf(attempt(), { receiptInstead: { deliveryId: "d1" } }))
        .mockResolvedValue(statusOf(attempt({ id: "d2", medium: "receipt" })));
      const switchA4ToReceipt = vi.fn().mockResolvedValue(attempt({ id: "d2", medium: "receipt" }));
      const { el, id } = await soldF1({
        getReceiptPrintStatus,
        getInvoiceDeliveries,
        switchA4ToReceipt,
      });
      await flush(el);
      emit(ticket(el)!, "receipt-instead", { deliveryId: "d1" });
      await flush(el);
      expect(switchA4ToReceipt).toHaveBeenCalledOnce();
      const [order, deliveryId, key] = switchA4ToReceipt.mock.calls[0] as [string, string, string];
      expect([order, deliveryId]).toEqual([id, "d1"]);
      expect(key).toMatch(uuid);
      expect(getReceiptPrintStatus).toHaveBeenCalledTimes(2);
      expect(getInvoiceDeliveries).toHaveBeenCalledTimes(2);
      expect(part(el, "original-delivery")!.textContent).toContain(spanishOriginalWaitingToPrint);
      expect(part(el, "receipt-instead")).toBeNull();
      expect(alertShown(el)).toBeNull();
    });

    it("reads the status again once the receipt original is sent to print", async () => {
      const getInvoiceDeliveries = vi
        .fn()
        .mockResolvedValueOnce(statusOf(null, { print: a4Offer }))
        .mockResolvedValue(statusOf(attempt({ medium: "receipt", status: "queued" })));
      const { el, id } = await soldF1({ getInvoiceDeliveries });
      await flush(el);
      await showTicketDocument(el, "invoice");
      expect(part(el, "print-invoice")).not.toBeNull();
      emit(ticket(el)!, "print-receipt");
      await flush(el);
      expect(currentApi.printReceipt).toHaveBeenCalledExactlyOnceWith(id);
      expect(getInvoiceDeliveries.mock.calls).toEqual([[id], [id]]);
      expect(part(el, "print-invoice")).toBeNull();
    });

    it("drops a refusal that arrives after the sale view closed, reading nothing more", async () => {
      let refuse!: (error: unknown) => void;
      const getInvoiceDeliveries = vi.fn().mockResolvedValue(statusOf(null, { print: a4Offer }));
      const requestPrintDelivery = vi.fn(
        () =>
          new Promise((_resolve, reject) => {
            refuse = reject;
          }),
      );
      const { el } = await soldF1({ getInvoiceDeliveries, requestPrintDelivery });
      await flush(el);
      emit(ticket(el)!, "print-invoice");
      await flush(el);
      closeTicket(el);
      await flush(el);
      refuse({ code: "invoice_delivery.active" });
      await flush(el);
      expect(alertShown(el)).toBeNull();
      expect(getInvoiceDeliveries).toHaveBeenCalledOnce();
    });

    it.each([
      [
        "answer",
        (settle: { resolve: (v: unknown) => void }) => settle.resolve(statusOf(attempt())),
      ],
      [
        "failure",
        (settle: { reject: (e: unknown) => void }) => settle.reject({ code: "connection.failed" }),
      ],
    ] as const)(
      "drops a status %s that arrives after the sale view closed",
      async (_kind, finish) => {
        try {
          let settle!: { resolve: (v: unknown) => void; reject: (e: unknown) => void };
          const getInvoiceDeliveries = vi.fn(
            () =>
              new Promise((resolve, reject) => {
                settle = { resolve, reject };
              }),
          );
          const { el } = await soldF1({ getInvoiceDeliveries }, true);
          await vi.advanceTimersByTimeAsync(0);
          closeTicket(el);
          await vi.advanceTimersByTimeAsync(0);
          finish(settle as never);
          await vi.advanceTimersByTimeAsync(20_000);
          expect(getInvoiceDeliveries).toHaveBeenCalledOnce();
          expect(ticket(el)).toBeNull();
        } finally {
          vi.useRealTimers();
        }
      },
    );

    it("re-reads the receipt status on the same 5 s timer, so Confirm handover appears without a Check", async () => {
      try {
        const getReceiptPrintStatus = vi
          .fn()
          .mockResolvedValueOnce({ status: "queued", jobId: "original", canRetry: false })
          .mockResolvedValue({ status: "done", jobId: "original", canRetry: false });
        const getInvoiceDeliveries = vi
          .fn()
          .mockResolvedValueOnce(statusOf(attempt({ id: "d2", medium: "receipt" })))
          .mockResolvedValue(statusOf(attempt({ id: "d2", medium: "receipt", status: "sent" })));
        const { el, id } = await soldF1({ getReceiptPrintStatus, getInvoiceDeliveries }, true);
        await pass(el, 0);
        expect(part(el, "confirm-handover")).toBeNull();
        await pass(el, 5_000);
        expect(getReceiptPrintStatus.mock.calls).toEqual([[id], [id]]);
        expect(getInvoiceDeliveries.mock.calls).toEqual([[id], [id]]);
        expect(part(el, "confirm-handover")).not.toBeNull();
        await pass(el, 20_000);
        expect(getReceiptPrintStatus).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("holds the receipt's own actions while a delivery request is out", async () => {
      let release!: () => void;
      const requestPrintDelivery = vi.fn(
        () =>
          new Promise((resolve) => {
            release = () => resolve(attempt());
          }),
      );
      const printReceipt = vi.fn().mockResolvedValue(undefined);
      const { el } = await soldF1({
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [roleOf("receipt", equipmentItem("bar", "Bar", { kind: "receipt" }), [])],
        }),
        getInvoiceDeliveries: vi.fn().mockResolvedValue(statusOf(null, { print: a4Offer })),
        requestPrintDelivery,
        printReceipt,
      });
      await flush(el);
      await showTicketDocument(el, "receipt");
      expect(part(el, "print-receipt")!.hasAttribute("disabled")).toBe(false);
      emit(ticket(el)!, "print-invoice");
      await flush(el);
      expect(part(el, "print-receipt")!.hasAttribute("disabled")).toBe(true);
      // Closing would print the receipt, so the window offers no print status to check.
      expect(part(el, "refresh-receipt")).toBeNull();
      emit(ticket(el)!, "print-receipt");
      await flush(el);
      expect(printReceipt).not.toHaveBeenCalled();
      release();
      await flush(el);
      expect(part(el, "print-receipt")!.hasAttribute("disabled")).toBe(false);
    });

    it("asks for nothing the status does not offer", async () => {
      const requestPrintDelivery = vi.fn();
      const switchA4ToReceipt = vi.fn();
      const { el } = await soldF1({
        getInvoiceDeliveries: vi.fn().mockResolvedValue(statusOf(attempt({ status: "sending" }))),
        requestPrintDelivery,
        switchA4ToReceipt,
      });
      await flush(el);
      emit(ticket(el)!, "print-invoice");
      emit(ticket(el)!, "receipt-instead", { deliveryId: "d1" });
      await flush(el);
      expect(requestPrintDelivery).not.toHaveBeenCalled();
      expect(switchA4ToReceipt).not.toHaveBeenCalled();
    });

    it("does not read a delivery status for a simplified invoice", async () => {
      const getInvoiceDeliveries = vi.fn();
      const { el } = await mountApp({ getInvoiceDeliveries });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(ticket(el)).not.toBeNull();
      expect(getInvoiceDeliveries).not.toHaveBeenCalled();
    });

    describe("email (A231q C3b)", () => {
      const emailOffer = { email: { designation: "original" as const } };
      const form = (el: TillApp) =>
        ticket(el)!.shadowRoot!.querySelector("wt-invoice-email-dialog");
      const emailing = attempt({ id: "d5", medium: "email", status: "queued" });
      const addressError = (el: TillApp) => form(el)!.shadowRoot!.querySelector("wt-input")!.error;
      const message = (el: TillApp) =>
        form(el)!.shadowRoot!.querySelector("wt-form-actions")!.error;

      it("opens the address form, sends the address under a new request key, closes the form and reads both statuses again", async () => {
        const getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "not_queued" });
        const getInvoiceDeliveries = vi
          .fn()
          .mockResolvedValueOnce(statusOf(null, emailOffer))
          .mockResolvedValue(statusOf(emailing, { receiptInstead: { deliveryId: "d5" } }));
        const requestEmailDelivery = vi.fn().mockResolvedValue(emailing);
        const { el, id } = await soldF1({
          getReceiptPrintStatus,
          getInvoiceDeliveries,
          requestEmailDelivery,
        });
        await flush(el);
        expect(form(el)).toBeNull();
        emit(ticket(el)!, "email-invoice");
        await flush(el);
        expect(form(el)).not.toBeNull();
        emit(form(el)!, "invoice-email-send", { recipient: "ana@example.com" });
        await flush(el);
        expect(requestEmailDelivery).toHaveBeenCalledOnce();
        const [order, recipient, key] = requestEmailDelivery.mock.calls[0] as [
          string,
          string,
          string,
        ];
        expect([order, recipient]).toEqual([id, "ana@example.com"]);
        expect(key).toMatch(uuid);
        expect(form(el)).toBeNull();
        expect(getReceiptPrintStatus).toHaveBeenCalledTimes(2);
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(2);
        expect(deliveryLine(el)).toBe(spanishSendingInvoice);
        expect(part(el, "delivery-refused")).toBeNull();
        expect(ticket(el)!.shadowRoot!.textContent).not.toContain("ana@example.com");
      });

      it("sends once while a request is out, holding the form's Send", async () => {
        let release!: () => void;
        const requestEmailDelivery = vi.fn(
          () =>
            new Promise((resolve) => {
              release = () => resolve(emailing);
            }),
        );
        const { el } = await soldF1({
          getInvoiceDeliveries: vi.fn().mockResolvedValue(statusOf(null, emailOffer)),
          requestEmailDelivery,
        });
        await flush(el);
        emit(ticket(el)!, "email-invoice");
        await flush(el);
        emit(form(el)!, "invoice-email-send", { recipient: "ana@example.com" });
        emit(form(el)!, "invoice-email-send", { recipient: "ana@example.com" });
        await flush(el);
        expect(requestEmailDelivery).toHaveBeenCalledOnce();
        expect(form(el)!.busy).toBe(true);
        release();
        await flush(el);
        expect(form(el)).toBeNull();
      });

      it("keeps the form open after a refusal: an address under its field, any other at the bottom", async () => {
        const requestEmailDelivery = vi
          .fn()
          .mockRejectedValueOnce({ code: "management.request_invalid", field: "recipient" })
          .mockRejectedValueOnce({ code: "invoice_delivery.email_unavailable" })
          .mockRejectedValueOnce(new TypeError("Failed to fetch"))
          .mockResolvedValue(emailing);
        const { el } = await soldF1({
          getInvoiceDeliveries: vi.fn().mockResolvedValue(statusOf(null, emailOffer)),
          requestEmailDelivery,
        });
        await flush(el);
        emit(ticket(el)!, "email-invoice");
        await flush(el);
        const send = async () => {
          emit(form(el)!, "invoice-email-send", { recipient: "ana@example.com" });
          await flush(el);
        };
        await send();
        expect(addressError(el)).toBe(t("invoice.email_invalid"));
        expect(message(el)).toBe("");
        expect(form(el)!.busy).toBe(false);
        expect(part(el, "delivery-refused")).toBeNull();
        expect(alertShown(el)).toBeNull();
        await send();
        expect(addressError(el)).toBe("");
        expect(message(el)).toBe(codeMessage("invoice_delivery.email_unavailable"));
        await send();
        expect(message(el)).toBe(t("invoice.delivery_error"));
        await send();
        expect(form(el)).toBeNull();
        expect(part(el, "delivery-refused")).toBeNull();
      });

      it("clears the form's refusal when the address is sent again", async () => {
        let release!: () => void;
        const requestEmailDelivery = vi
          .fn()
          .mockRejectedValueOnce({ code: "invoice_delivery.email_unavailable" })
          .mockImplementation(
            () =>
              new Promise((resolve) => {
                release = () => resolve(emailing);
              }),
          );
        const { el } = await soldF1({
          getInvoiceDeliveries: vi.fn().mockResolvedValue(statusOf(null, emailOffer)),
          requestEmailDelivery,
        });
        await flush(el);
        emit(ticket(el)!, "email-invoice");
        await flush(el);
        emit(form(el)!, "invoice-email-send", { recipient: "ana@example.com" });
        await flush(el);
        expect(addressError(el)).toBe("");
        expect(message(el)).toBe(codeMessage("invoice_delivery.email_unavailable"));
        emit(form(el)!, "invoice-email-send", { recipient: "ana@example.com" });
        await flush(el);
        expect(form(el)!.busy).toBe(true);
        expect(message(el)).toBe("");
        release();
        await flush(el);
        expect(form(el)).toBeNull();
      });

      it("keeps the form open while a send is out, Escape and Cancel included, and puts its refusal in the form", async () => {
        let reject!: (error: unknown) => void;
        const requestEmailDelivery = vi.fn(
          () =>
            new Promise((_resolve, fail) => {
              reject = fail;
            }),
        );
        const { el } = await soldF1({
          getInvoiceDeliveries: vi.fn().mockResolvedValue(statusOf(null, emailOffer)),
          requestEmailDelivery,
        });
        await flush(el);
        emit(ticket(el)!, "email-invoice");
        await flush(el);
        emit(form(el)!, "invoice-email-send", { recipient: "ana@example.com" });
        await flush(el);
        const cancel = form(el)!.shadowRoot!.querySelector<HTMLElement>("[data-email-cancel]")!;
        expect(cancel.hasAttribute("disabled")).toBe(true);
        cancel.click();
        await userEvent.keyboard("{Escape}");
        await flush(el);
        expect(form(el)!.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
        reject({ code: "invoice_delivery.active" });
        await flush(el);
        expect(message(el)).toBe(codeMessage("invoice_delivery.active"));
        expect(part(el, "delivery-refused")).toBeNull();
      });

      it("sends an ended email again by its attempt under a new request key, saying why in the section when refused", async () => {
        const ended = attempt({ id: "d7", medium: "email", status: "failed" });
        const offers = { retryOriginal: { medium: "email" as const }, ...emailOffer };
        const getInvoiceDeliveries = vi.fn().mockResolvedValue(statusOf(ended, offers));
        const retryEmailDelivery = vi
          .fn()
          .mockRejectedValueOnce({ code: "invoice_delivery.email_unavailable" })
          .mockResolvedValue(emailing);
        const { el, id } = await soldF1({ getInvoiceDeliveries, retryEmailDelivery });
        await flush(el);
        emit(ticket(el)!, "retry-email", { deliveryId: "d7" });
        await flush(el);
        expect(part(el, "delivery-refused")?.textContent?.trim()).toBe(
          codeMessage("invoice_delivery.email_unavailable"),
        );
        emit(ticket(el)!, "retry-email", { deliveryId: "d7" });
        await flush(el);
        expect(retryEmailDelivery).toHaveBeenCalledTimes(2);
        const [first, second] = retryEmailDelivery.mock.calls as unknown as [
          string,
          string,
          string,
        ][];
        expect([first![0], first![1]]).toEqual([id, "d7"]);
        expect(first![2]).toMatch(uuid);
        expect(second![2]).toMatch(uuid);
        expect(second![2]).not.toBe(first![2]);
        expect(part(el, "delivery-refused")).toBeNull();
        expect(getInvoiceDeliveries).toHaveBeenCalledTimes(3);
      });

      it("asks for no email the status does not offer", async () => {
        const requestEmailDelivery = vi.fn();
        const retryEmailDelivery = vi.fn();
        const { el } = await soldF1({
          getInvoiceDeliveries: vi
            .fn()
            .mockResolvedValue(statusOf(attempt({ id: "d7", medium: "email", status: "sending" }))),
          requestEmailDelivery,
          retryEmailDelivery,
        });
        await flush(el);
        emit(ticket(el)!, "email-invoice");
        emit(ticket(el)!, "retry-email", { deliveryId: "d7" });
        await flush(el);
        expect(form(el)).toBeNull();
        expect(retryEmailDelivery).not.toHaveBeenCalled();
        expect(requestEmailDelivery).not.toHaveBeenCalled();
      });

      it("does not carry an open form into the next sale's view", async () => {
        const { el } = await soldF1({
          getInvoiceDeliveries: vi.fn().mockResolvedValue(statusOf(null, emailOffer)),
        });
        await flush(el);
        emit(ticket(el)!, "email-invoice");
        await flush(el);
        expect(form(el)).not.toBeNull();
        closeTicket(el);
        await flush(el);
        const c = counter(el)!;
        c.store.addProduct(coffee, "2");
        emit(c, "confirm-payment", { method: "cash", amount: "5" });
        await flush(el);
        expect(ticket(el)).not.toBeNull();
        expect(form(el)).toBeNull();
      });
    });
  });

  it("offers an original at completion and switches to duplicate reprint after it succeeds", async () => {
    const printReceipt = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountApp({
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValueOnce({ status: "not_queued" })
        .mockResolvedValue({ status: "done" }),
      zonePolicy: {},
      getTill: vi.fn().mockResolvedValue(till),
      getDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
      printReceipt,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    const workingOrderId = c.store.id;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    await showTicketDocument(el, "receipt");
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=print-receipt]")).not.toBeNull();
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=reprint]")).toBeNull();

    emit(ticket(el)!, "print-receipt");
    await flush(el);
    expect(printReceipt).toHaveBeenCalledWith(workingOrderId);
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=print-receipt]")).toBeNull();
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=reprint]")).not.toBeNull();
  });

  it("collection offers the original receipt after payment, then a duplicate after printing", async () => {
    const { el } = await mountApp({
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValueOnce({ status: "not_queued" })
        .mockResolvedValue({ status: "done" }),
      zonePolicy: { serviceMode: "ticket_then_pay" },
      getTill: vi.fn().mockResolvedValue({
        ...till,
        orderFlow: "ticket_then_pay",
      }),
      getDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");

    emit(c, "place-order");
    await flush(el);
    emit(c, "collect-order", { method: "cash", amount: "5" });
    await flush(el);

    await showTicketDocument(el, "receipt");
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=print-receipt]")).not.toBeNull();
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=reprint]")).toBeNull();
    emit(ticket(el)!, "print-receipt");
    await flush(el);
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=print-receipt]")).toBeNull();
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=reprint]")).not.toBeNull();
  });

  it("an enrolled device without print-receipt gets no receipt actions", async () => {
    const filed: TillSaleResult = {
      ...saleResult,
      tender: { method: "card", charged: "3.00", tip: "0.00", reference: null },
    };
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["open-cash-drawer"] }),
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [], opensDrawer: true }),
      recordSale: vi.fn().mockResolvedValue(filed),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "confirm-payment", { method: "card", amount: "3.00" });
    await flush(el);

    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=reprint]")).toBeNull();
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=open-drawer]")).not.toBeNull();
  });

  it("open-drawer (from the ticket view) calls TillApi.openDrawer with no argument", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    emit(ticket(el)!, "open-drawer");
    await flush(el);
    expect(currentApi.openDrawer).toHaveBeenCalledTimes(1);
    expect(currentApi.openDrawer).toHaveBeenCalledWith();
    expect(alertShown(el)).toBeNull();
  });

  it("a handheld whose profile allows the drawer shows Open drawer, and it opens the drawer", async () => {
    const openDrawer = vi.fn().mockResolvedValue(undefined);
    const recordSale = vi.fn().mockResolvedValue(saleResult);
    const { el } = await mountApp({
      getDeviceZones: zonesWithoutNamedStart(),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        formFactor: phoneFormFactor,
        capabilities: ["open-cash-drawer", "print-receipt", "take-cash"],
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
      getTablesState: vi.fn().mockResolvedValue([openTable]),
      listZones: vi.fn().mockResolvedValue([floorZone]),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [], opensDrawer: true }),
      recordSale,
      openDrawer,
      smallScreen: true,
    });
    await flush(el);
    emit(lock(el)!, "logged-in", {
      personId: "p1",
      displayName: "Ana",
      permissions: [],
    });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: openTable.id, seated: true });
    await flush(el);

    emit(tableOrder(el)!, "pay-tab", { method: "cash", amount: "20.00" });
    await flush(el);
    expect(recordSale).toHaveBeenCalledWith(
      [],
      { method: "cash", amount: "20.00" },
      "wo-7",
      undefined,
      undefined,
      undefined,
      undefined,
      { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
      "eat_in",
      null,
    );
    ticket(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=open-drawer]")!.click();
    await flush(el);
    expect(openDrawer).toHaveBeenCalledTimes(1);
    expect(openDrawer).toHaveBeenCalledWith();
  });

  it("a till whose profile allows the drawer but which has no drawer it may open shows no Open drawer on the ticket", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["open-cash-drawer", "print-receipt", "take-cash"],
      }),
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [], opensDrawer: false }),
    });
    await toTicket(el);

    expect(ticket(el)).not.toBeNull();
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=open-drawer]")).toBeNull();
  });

  it("a till whose profile does not allow the drawer shows no Open drawer on the ticket", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt", "take-cash"] }),
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [], opensDrawer: false }),
    });
    await toTicket(el);

    expect(ticket(el)).not.toBeNull();
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=open-drawer]")).toBeNull();
  });

  it("a device whose profile does not take cash offers no Cash on the counter's pay card", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt"] }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);

    const pay = tenderPay(el);
    expect(pay.shadowRoot!.querySelector(".pay")).toBeNull();
    expect(pay.takesCash).toBe(false);
    expect(pay.shadowRoot!.querySelector("[data-counter-pay]")).not.toBeNull();
  });

  it("too many wrong override PINs keep the dialog open, saying so when the refusal carries no seconds", async () => {
    const openDrawer = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted" })
      .mockRejectedValueOnce({ code: "pin.throttled" });
    const { el } = await mountApp({ openDrawer });
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await flush(el);

    emit(overrideDialog(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
    await flush(el);

    const dialog = overrideDialog(el);
    expect(dialog).not.toBeNull();
    expect(dialog!.error?.code).toBe("pin.throttled");
    expect(alertShown(el)).toBeNull();
  });

  it("counts the approver's wait down in the drawer's PIN prompt after too many wrong PINs", async () => {
    const openDrawer = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted" })
      .mockRejectedValueOnce({ code: "pin.throttled", retryAfterSeconds: 5, status: 429 });
    const { el } = await mountApp({ openDrawer });
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await flush(el);
    await chooseApprover(overrideDialog(el)!, overrideDialog(el)!.authorizers[0]!.personId);

    emit(overrideDialog(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
    await flush(el);

    expect(shownRefusal(overrideDialog(el)!)).toBe(
      `${t("override.pin_throttled")} ${t("login.throttled").replace("{n}", "5")}`,
    );
  });

  it("does not lock out the next approver with the first one's late refusal in the drawer's PIN prompt", async () => {
    let answerFirst!: (refusal: unknown) => void;
    const openDrawer = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted" })
      .mockReturnValueOnce(new Promise((_resolve, reject) => (answerFirst = reject)));
    const { el } = await mountApp({
      openDrawer,
      listDrawerAuthorizers: vi.fn().mockResolvedValue([
        { personId: "sup-1", displayName: "Responsable" },
        { personId: "sup-2", displayName: "Encargada" },
      ]),
    });
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await flush(el);
    const prompt = overrideDialog(el)!;
    const inPrompt = (selector: string) =>
      prompt.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(selector)!;
    const typePin = async (digits: string) => {
      const pad = prompt.shadowRoot!.querySelector("till-numeric-pad")!;
      await pad.updateComplete;
      for (const digit of digits) {
        pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!.click();
        await flush(el);
      }
    };

    await chooseApprover(prompt, "sup-1");
    await flush(el);
    await typePin("1111");
    inPrompt(".authorize").click();
    await flush(el);
    expect(openDrawer).toHaveBeenLastCalledWith({ personId: "sup-1", pin: "1111" });
    await chooseApprover(prompt, "sup-2");
    await flush(el);
    await typePin("2222");

    answerFirst({ code: "pin.throttled", retryAfterSeconds: 30, status: 429 });
    await flush(el);

    expect(overrideDialog(el)).toBe(prompt);
    expect(shownRefusal(prompt)).toBe("");
    expect(inPrompt(".pad-wrap").hasAttribute("inert")).toBe(false);
    expect(inPrompt(".authorize").disabled).toBe(false);
  });

  it.each([
    ["drawer.no_printer", spanishDrawerNotOpened],
    ["drawer.not_attached", spanishPrinterHasNoDrawer],
    [
      "storage.disk_full",
      "No se ha guardado: el servidor no tiene espacio en disco. Avisa al encargado.",
    ],
  ])(
    "open-drawer: %s surfaces a helpful banner and leaves the ticket open",
    async (code, message) => {
      const { el } = await mountApp({
        openDrawer: vi.fn().mockRejectedValue({ code }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);

      emit(ticket(el)!, "open-drawer");
      await flush(el);
      const banner = receiptLine(el);
      expect(banner).not.toBeNull();
      await expect.poll(() => banner?.checkVisibility()).toBe(true);
      expect(appRefusal(el)).toBeNull();
      expect(banner!.textContent).toContain(message);
      expect(ticket(el)).not.toBeNull();
    },
  );

  it("a direct open (200 first try) never opens the override dialog and fetches no authorizers", async () => {
    const { el } = await mountApp(); // openDrawer resolves by default
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await flush(el);
    expect(currentApi.openDrawer).toHaveBeenCalledWith();
    expect(overrideDialog(el)).toBeNull();
    expect(currentApi.listDrawerAuthorizers).not.toHaveBeenCalled();
    expect(alertShown(el)).toBeNull();
  });

  it("a drawer open the till refuses itself while no box answers says so, asks no supervisor, and is not sent again when a box answers", async () => {
    let answering = false;
    const router = new ServerRouter({
      origin: "https://deli.test",
      storage: memoryStorage(),
      fetchImpl: async () => {
        if (!answering) throw new TypeError("Failed to fetch");
        return Response.json({ acceptingSales: true, term: 1 });
      },
    });
    await router.probeNow();
    const wire = vi.fn(async () => new Response(null, { status: 204 }));
    const client = new CollectApi("", withServerTarget(wire, router));
    const openDrawer = vi.fn(client.openDrawer.bind(client));
    const { el } = await mountApp({ openDrawer });
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await expect.poll(() => openDrawer.mock.calls.length).toBe(1);
    await expect(openDrawer.mock.results[0]!.value).rejects.toMatchObject({
      code: "server.waiting_sales",
      status: 503,
    });
    await flush(el);
    const said = alertShown(el)?.textContent ?? "";
    expect(said).toContain(codeMessage("server.waiting_sales"));
    expect(said).not.toContain(t("drawer.error"));
    expect(wire).not.toHaveBeenCalled();
    expect(overrideDialog(el)).toBeNull();
    expect(currentApi.listDrawerAuthorizers).not.toHaveBeenCalled();

    answering = true;
    await router.probeNow();
    await flush(el);
    expect(openDrawer).toHaveBeenCalledTimes(1);
    expect(wire).not.toHaveBeenCalled();
  });

  it("a permission refusal fetches the eligible supervisors and opens the override dialog", async () => {
    const { el } = await mountApp({
      openDrawer: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await flush(el);

    // The 403 sent the operator into the override flow: authorizers fetched, dialog open with them.
    expect(currentApi.listDrawerAuthorizers).toHaveBeenCalledTimes(1);
    const dialog = overrideDialog(el);
    expect(dialog).not.toBeNull();
    expect(dialog!.authorizers).toEqual([{ personId: "sup-1", displayName: "Responsable" }]);
    // No error banner yet — the 403 is an expected branch, not a failure to surface.
    expect(alertShown(el)).toBeNull();
  });

  it("override-confirm retries openDrawer with { personId, pin } and closes the dialog on success", async () => {
    // First (direct) open is refused 403; the override retry succeeds.
    const openDrawer = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted" })
      .mockResolvedValueOnce(undefined);
    const { el } = await mountApp({ openDrawer });
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await flush(el);
    expect(overrideDialog(el)).not.toBeNull();

    // The dialog emits the picked supervisor + PIN; the app retries with it as the override.
    emit(overrideDialog(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
    await flush(el);

    expect(openDrawer).toHaveBeenNthCalledWith(2, { personId: "sup-1", pin: "4321" });
    expect(overrideDialog(el)).toBeNull();
    expect(alertShown(el)).toBeNull();
  });

  it("an approval PIN meant for something else never opens the drawer, which asked for none", async () => {
    const openDrawer = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountApp({ openDrawer });
    await toTicket(el);
    emit(ticket(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
    await flush(el);
    expect(openDrawer).not.toHaveBeenCalled();
  });

  describe("manual drawer across idle sign-outs", () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] }));
    afterEach(() => vi.useRealTimers());

    const idleSeconds = 20;
    const approver = { personId: "sup-1", displayName: "Responsable" };
    const refused = { code: "authorization.not_permitted" };

    async function signIn(el: TillApp, personId: string, displayName: string) {
      await vi.advanceTimersByTimeAsync(0);
      emit(lock(el)!, "logged-in", { personId, displayName, permissions: [] });
      await vi.advanceTimersByTimeAsync(0);
      expect(counter(el)).not.toBeNull();
    }

    async function drawerTill(overrides: Record<string, unknown> = {}) {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: idleSeconds }),
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [],
          opensDrawer: true,
          notices: [
            {
              owner: "drawers",
              key: "one",
              code: "print_job.drawer_expired",
              severity: "warning",
              params: {},
            },
          ],
        }),
        openDrawer: vi.fn().mockRejectedValue(refused),
        ...overrides,
      });
      await signIn(el, "p1", "Ana");
      return el;
    }

    function drawerButton(el: TillApp) {
      const strip = el.shadowRoot!.querySelector("till-notice-strip")!;
      return strip.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        "[data-open-drawer]",
      )!;
    }

    async function requestDrawer(el: TillApp) {
      const button = drawerButton(el);
      expect(button.disabled).toBe(false);
      button.click();
      await vi.advanceTimersByTimeAsync(0);
    }

    async function changeOperator(el: TillApp) {
      await vi.advanceTimersByTimeAsync(idleSeconds * 1000);
      expect(currentApi.logout).toHaveBeenCalledOnce();
      expect(lock(el)).not.toBeNull();
      await signIn(el, "p2", "Luis");
    }

    it("closes the visible drawer approval prompt before the next operator starts", async () => {
      const el = await drawerTill();
      await requestDrawer(el);
      expect(overrideDialog(el)?.shadowRoot?.querySelector("wt-dialog")?.open).toBe(true);

      await changeOperator(el);

      expect(overrideDialog(el)).toBeNull();
    });

    it.each(["returns", "fails"])(
      "ignores a previous operator's approver list that %s late",
      async (answer) => {
        const previous = deferred<(typeof approver)[]>();
        const listDrawerAuthorizers = vi
          .fn()
          .mockReturnValueOnce(previous.promise)
          .mockResolvedValueOnce([approver]);
        const openDrawer = vi.fn().mockRejectedValue(refused);
        const el = await drawerTill({ listDrawerAuthorizers, openDrawer });
        await requestDrawer(el);
        expect(listDrawerAuthorizers).toHaveBeenCalledOnce();
        await changeOperator(el);

        if (answer === "returns") {
          previous.resolve([{ personId: "sup-old", displayName: "Previous approver" }]);
        } else {
          previous.reject(new TypeError("Failed to fetch"));
        }
        await vi.advanceTimersByTimeAsync(0);
        expect(overrideDialog(el)).toBeNull();
        expect(alertShown(el)).toBeNull();

        await requestDrawer(el);
        expect(overrideDialog(el)?.authorizers).toEqual([approver]);
        openDrawer.mockResolvedValueOnce(undefined);
        emit(overrideDialog(el)!, "override-confirm", { personId: approver.personId, pin: "4321" });
        await vi.advanceTimersByTimeAsync(0);
        expect(openDrawer).toHaveBeenLastCalledWith({ personId: approver.personId, pin: "4321" });
        expect(overrideDialog(el)).toBeNull();
      },
    );

    it.each(["authorization.not_permitted", "drawer.no_printer"])(
      "keeps the next operator's drawer request independent of a late %s",
      async (code) => {
        const previous = deferred<void>();
        const current = deferred<void>();
        const openDrawer = vi
          .fn()
          .mockReturnValueOnce(previous.promise)
          .mockReturnValueOnce(current.promise);
        const el = await drawerTill({ openDrawer });
        await requestDrawer(el);
        await changeOperator(el);
        await requestDrawer(el);
        expect(drawerButton(el).disabled).toBe(true);

        previous.reject({ code });
        await vi.advanceTimersByTimeAsync(0);

        expect(drawerButton(el).disabled).toBe(true);
        expect(overrideDialog(el)).toBeNull();
        expect(alertShown(el)).toBeNull();

        expect(currentApi.listDrawerAuthorizers).not.toHaveBeenCalled();

        current.reject(refused);
        await vi.advanceTimersByTimeAsync(0);
        expect(overrideDialog(el)?.authorizers).toEqual([approver]);
        expect(drawerButton(el).disabled).toBe(false);
      },
    );

    it.each(["succeeds", "fails"])(
      "keeps the next drawer prompt when an earlier approval %s",
      async (answer) => {
        const previous = deferred<void>();
        const openDrawer = vi.fn().mockRejectedValue(refused);
        const el = await drawerTill({ openDrawer });
        await requestDrawer(el);
        openDrawer.mockReturnValueOnce(previous.promise);
        emit(overrideDialog(el)!, "override-confirm", { personId: approver.personId, pin: "4321" });
        await changeOperator(el);
        await requestDrawer(el);
        const prompt = overrideDialog(el);
        expect(prompt).not.toBeNull();

        if (answer === "succeeds") previous.resolve();
        else previous.reject({ code: "pin.invalid" });
        await vi.advanceTimersByTimeAsync(0);

        expect(overrideDialog(el)).toBe(prompt);
        expect(prompt?.error).toBeNull();
      },
    );
  });

  it("a wrong override PIN keeps the dialog open showing the pin.invalid retry error", async () => {
    const openDrawer = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted" })
      .mockRejectedValueOnce({ code: "pin.invalid" });
    const { el } = await mountApp({ openDrawer });
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await flush(el);

    emit(overrideDialog(el)!, "override-confirm", { personId: "sup-1", pin: "0000" });
    await flush(el);

    // Still open for a retry, told to show the wrong-PIN error; no app-level banner.
    const dialog = overrideDialog(el);
    expect(dialog).not.toBeNull();
    expect(dialog!.error?.code).toBe("pin.invalid");
    expect(alertShown(el)).toBeNull();
  });

  it.each([
    ["drawer.no_printer", spanishDrawerNotOpened],
    ["drawer.not_attached", spanishPrinterHasNoDrawer],
    [
      "storage.disk_full",
      "No se ha guardado: el servidor no tiene espacio en disco. Avisa al encargado.",
    ],
  ])(
    "%s on the override closes the dialog and surfaces a helpful banner",
    async (code, message) => {
      const openDrawer = vi
        .fn()
        .mockRejectedValueOnce({ code: "authorization.not_permitted" })
        .mockRejectedValueOnce({ code });
      const { el } = await mountApp({ openDrawer });
      await toTicket(el);
      emit(ticket(el)!, "open-drawer");
      await flush(el);

      emit(overrideDialog(el)!, "override-confirm", { personId: "sup-1", pin: "4321" });
      await flush(el);

      expect(overrideDialog(el)).toBeNull();
      const banner = alertShown(el);
      expect(banner).not.toBeNull();
      expect(banner!.textContent).toContain(message);
    },
  );

  it("override-cancel closes the dialog with no banner and no further openDrawer call", async () => {
    const openDrawer = vi.fn().mockRejectedValue({ code: "authorization.not_permitted" });
    const { el } = await mountApp({ openDrawer });
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await flush(el);
    expect(overrideDialog(el)).not.toBeNull();

    emit(overrideDialog(el)!, "override-cancel");
    await flush(el);
    expect(overrideDialog(el)).toBeNull();
    expect(openDrawer).toHaveBeenCalledTimes(1); // only the initial direct attempt
    expect(alertShown(el)).toBeNull();
  });

  it("drawer approval Escape keeps an unsubmitted PIN, then discards without another drawer request", async () => {
    const openDrawer = vi.fn().mockRejectedValue({ code: "authorization.not_permitted" });
    const { el } = await mountApp({ openDrawer });
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await flush(el);
    const proof = el.shadowRoot!.querySelector("till-supervisor-override-dialog")!;
    await chooseApprover(proof, proof.authorizers[0]!.personId);
    const pad = proof.shadowRoot!.querySelector("till-numeric-pad")!;
    await pad.updateComplete;
    pad.shadowRoot!.querySelector<HTMLElement>("[data-key='0']")!.click();
    await proof.updateComplete;
    await userEvent.keyboard("{Escape}");
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await question.updateComplete;
    expect(question.open).toBe(true);
    expect(overrideDialog(el)).toBe(proof);
    expect(openDrawer).toHaveBeenCalledTimes(1);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => question.open).toBe(false);
    expect(pad.value).toBe("0");
    expect(overrideDialog(el)).toBe(proof);
    await userEvent.keyboard("{Escape}");
    await flush(el);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => overrideDialog(el)).toBeNull();
    expect(openDrawer).toHaveBeenCalledTimes(1);
    expect(alertShown(el)).toBeNull();
    expect(ticket(el)).not.toBeNull();
  });

  it("a failed authorizers fetch degrades to the drawer.error banner, opening no dialog", async () => {
    const { el } = await mountApp({
      openDrawer: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
      listDrawerAuthorizers: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    await toTicket(el);
    emit(ticket(el)!, "open-drawer");
    await flush(el);

    expect(overrideDialog(el)).toBeNull();
    const banner = alertShown(el);
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain(t("drawer.error"));
  });

  it("gives up reading the drawer's supervisors at the time limit and shows the drawer.error banner", async () => {
    const { el } = await mountApp({
      openDrawer: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
      listDrawerAuthorizers: vi.fn(
        (options?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      ),
    });
    await toTicket(el);
    const strip = el.shadowRoot!.querySelector<HTMLElement & { drawerBusy: boolean }>(
      "till-notice-strip",
    )!;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(ticket(el)!, "open-drawer");
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await el.updateComplete;
      expect(currentApi.listDrawerAuthorizers).toHaveBeenCalledOnce();
      expect(strip.drawerBusy).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;

      expect(strip.drawerBusy).toBe(false);
      expect(overrideDialog(el)).toBeNull();
      expect(alertShown(el)!.textContent).toContain(t("drawer.error"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("reprint: a rejection surfaces the reprint.error banner, never an unhandled rejection", async () => {
    const { el } = await mountApp({
      reprint: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    emit(ticket(el)!, "reprint");
    await flush(el);
    const banner = alertShown(el);
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain(t("reprint.error"));
    expect(ticket(el)).not.toBeNull();
  });

  it("reprint: a device with no receipt printer says so instead of the generic reprint error", async () => {
    const { el } = await mountApp({
      reprint: vi.fn().mockRejectedValue({ code: "receipt.no_printer", status: 409 }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    emit(ticket(el)!, "reprint");
    await flush(el);
    const banner = alertShown(el);
    expect(banner!.textContent).toContain(codeMessage("receipt.no_printer"));
    expect(banner!.textContent).not.toContain(t("reprint.error"));
  });

  it("print receipt: a device with no receipt printer says so, without the copy's wording", async () => {
    const printReceipt = vi.fn().mockRejectedValue({ code: "receipt.no_printer", status: 409 });
    const { el } = await mountApp({ printReceipt });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    emit(ticket(el)!, "print-receipt");
    await flush(el);
    expect(printReceipt).toHaveBeenCalledOnce();
    const banner = alertShown(el);
    expect(banner!.textContent).toContain(t("document.no_receipt_printer"));
    expect(banner!.textContent).not.toContain(t("receipt.error"));
    expect(banner!.textContent).not.toContain(codeMessage("receipt.no_printer"));
  });

  it("print receipt: a full invoice's original with no receipt printer uses the invoice wording", async () => {
    const printReceipt = vi.fn().mockRejectedValue({ code: "receipt.no_printer", status: 409 });
    const { el } = await mountApp({
      recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      printReceipt,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    emit(ticket(el)!, "print-receipt");
    await flush(el);
    expect(printReceipt).toHaveBeenCalledOnce();
    const banner = alertShown(el);
    expect(banner!.textContent).toContain(codeMessage("invoice_delivery.receipt_unavailable"));
    expect(banner!.textContent).not.toContain(t("document.no_receipt_printer"));
  });

  it("confirm-payment: a CARD tender forwards intact (method, amount, externalRef) with the store's stable id", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    const store = c.store;
    store.addProduct(coffee, "1");
    await el.updateComplete;
    const workingOrderId = store.id; // the walk-up's STABLE client-minted id — the pay-idempotency key

    emit(c, "confirm-payment", { method: "card", amount: "1.50", externalRef: "OP-42" });
    await flush(el);

    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "1" }],
      { method: "card", amount: "1.50", externalRef: "OP-42" },
      workingOrderId,
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
    const view = ticket(el)!;
    expect(view).not.toBeNull();
    expect(view.result).toBe(saleResult);
  });

  it("confirm-payment success: refreshes the held-orders list so a just-paid parked order drops off", async () => {
    // Paying a RETRIEVED parked order must drop it off the cross-till held list immediately, like
    // park/retrieve/discard already do. `listWorkingOrders` returns the order first, then an empty list
    // after it is settled — so a successful pay re-reads and the settled order is gone.
    const { el } = await mountApp({
      listWorkingOrders: vi.fn().mockResolvedValueOnce([heldSummary]).mockResolvedValue([]),
    });
    const c = await toCounter(el);
    expect(c.heldOrders).toEqual([heldSummary]); // one call on entering the counter
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    // once on entering the counter, once after the successful pay — the settled order drops off.
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(2);
    expect(ticket(el)).not.toBeNull();

    closeTicket(el);
    await flush(el);
    expect(counter(el)!.heldOrders).toEqual([]);
  });

  it("threads the RECEIPT invoiceLocale from getTill to the ticket, DECOUPLED from the UI locale", async () => {
    // The ticket's receipt locale (till-ticket-view.invoiceLocale) is threaded from getTill's OWN
    // `invoiceLocale` field — NOT the UI-driving `locale`. Drive the two APART (UI en-GB, receipt ca-ES)
    // to prove the receipt follows `invoiceLocale`, never the operator UI.
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, locale: "en-GB", invoiceLocale: "ca-ES" }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(ticket(el)!.invoiceLocale).toBe("ca-ES");
  });

  it("shows no practice box on a preparation installation's Paid screen", async () => {
    const { el } = await mountWidget<TillApp>("till-app", {
      api: stubApi({
        getTill: vi.fn().mockResolvedValue({ ...till, onboardingIntent: "prepare" }),
      }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "2.00" });
    await flush(el);
    expect(ticket(el)).not.toBeNull();
    expect(ticket(el)!.shadowRoot!.querySelector("[data-test=simulation-notice]")).toBeNull();
    expect(ticket(el)!.shadowRoot!.textContent).not.toContain("DOCUMENTO DE PRUEBA");
  });

  it("retrieve then pay: recordSale settles under the RETRIEVED order's own id, not a fresh one", async () => {
    // Paying a retrieved order must send that order's adopted id (wo-1), so the server takes the
    // pay-the-parked-order branch and settles it. A random id would take the walk-up branch → wo-1 left
    // `open` and re-payable → double-charge + a second unrepairable chained record.
    // `retrieveWorkingOrder` defaults to id "wo-1" + a cafe line.
    const { el } = await mountApp();
    const c = await toCounter(el);
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(store.id).toBe("wo-1"); // loadFrom adopted the retrieved order's id

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    // the adopted id is the pay-idempotency key.
    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
      { method: "cash", amount: "5" },
      "wo-1",
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
    // The order was retrieved but NOT edited, so it must NOT be re-synced: an unedited retrieve→pay
    // files from the stored lines (recordSale straight through).
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
  });

  it("sends edits to a retrieved basket with its cash payment", async () => {
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
    const recordSale = vi.fn().mockResolvedValue(saleResult);
    const { el } = await mountApp({ updateWorkingOrder, recordSale });
    const c = await toCounter(el);
    const store = c.store;

    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(store.persisted).toBe(true); // a retrieved order is persisted server-side

    store.addProduct(coffee, "1"); // the edit AFTER retrieve
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(updateWorkingOrder).not.toHaveBeenCalled();
    expect(recordSale).toHaveBeenCalledWith(
      [
        { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" },
        { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "1" },
      ],
      { method: "cash", amount: "5" },
      "wo-1",
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      { revision: 3, label: "Table 4" },
    );
  });

  it("a save that lands moves the copy on a revision, so a pay retried after a decline saves again from it", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockResolvedValueOnce({ revision: 4 })
      .mockResolvedValue({ revision: 5 });
    const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
    const stored = (revision: number, quantities: string[]) => ({
      zoneId: null,
      kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 3 },
      id: "wo-1",
      orderNumber: 5,
      label: "Table 4",
      revision,
      discounts: [],
      lines: quantities.map((quantity, index) => ({
        workingOrderLineId: `wl-${index + 1}`,
        menuItemId: "menu-item-cafe-0",
        productId: "cafe",
        quantity,
      })),
    });
    // The added coffee is a new dish, so the first save reads the order back as it now stands.
    const retrieveWorkingOrder = vi
      .fn()
      .mockResolvedValueOnce(stored(3, ["2.000"]))
      .mockResolvedValue(stored(4, ["2.000", "1.000"]));
    const { el } = await mountApp({ updateWorkingOrder, pay, retrieveWorkingOrder });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;

    emit(c, "collect-card", {});
    await flush(el);
    expect(c.store.revision).toBe(4);
    c.store.setLineExtras(1, { note: "Decaf" });
    emit(c, "collect-card", {});
    await flush(el);

    expect(updateWorkingOrder).not.toHaveBeenCalled();
    expect(pay.mock.calls.map(([req]) => req.edit?.revision)).toEqual([3, 4]);
  });

  it("a save the server says changed nothing keeps the copy at the server's revision, so the retried pay is not refused as out of date", async () => {
    // The server counts a save on the revision only when it changed something, and answers the
    // revision the order is at.
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 3 });
    const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
    // A stored coffee line the listing shows as one line of two, which a save raises in place.
    const retrieveWorkingOrder = vi.fn().mockResolvedValue({
      zoneId: null,
      kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 3 },
      id: "wo-1",
      orderNumber: 5,
      label: "Table 4",
      revision: 3,
      discounts: [],
      lines: [
        {
          workingOrderLineId: "wl-1",
          menuItemId: "menu-item-cafe-0",
          productId: "cafe",
          quantity: "2.000",
        },
      ],
    });
    const getTabLines = vi.fn().mockResolvedValue({
      revision: 3,
      lines: [
        {
          changesAfterSending: "held-or-waiting",
          stationId: null,
          movable: false,
          id: "wl-1",
          groupId: null,
          lineNo: 1,
          productId: "cafe",
          quantity: "2.000",
          unitPriceGross: "1.50",
          servedAt: null,
          courseId: null,
          sentAt: null,
          firedAt: null,
          state: null,
          note: null,
          listId: null,
          menuItemId: "menu-item-cafe-0",
          parentProductId: null,
        },
      ],
    });
    const { el } = await mountApp({ updateWorkingOrder, pay, retrieveWorkingOrder, getTabLines });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    c.store.addProduct(coffee, "1");
    c.store.removeLine(1);
    await el.updateComplete;

    emit(c, "collect-card", {});
    await flush(el);
    emit(c, "collect-card", {});
    await flush(el);

    expect(updateWorkingOrder).not.toHaveBeenCalled();
    expect(pay.mock.calls.map(([req]) => req.edit?.revision)).toEqual([3, undefined]);
    expect(c.store.revision).toBe(3);
  });

  describe("receipt trim", () => {
    it("replaces each received preview without keeping boot or previous receipt text", async () => {
      const previews = [
        ["Terraza", "Current Street", "910001111", "Hasta pronto"],
        ["Comedor", "comedor@example.com"],
        ["Filed issuer"],
      ];
      const recordSale = vi.fn().mockResolvedValue(saleResult);
      const getTransactionReceipt = vi.fn();
      for (const words of previews)
        getTransactionReceipt.mockResolvedValueOnce({
          ...saleResult,
          receiptPreview: words.map((text) => ({ kind: "text", text, indent: 0 })),
        });
      const { el } = await mountApp({
        recordSale,
        getTransactionReceipt,
        getTill: vi.fn().mockResolvedValue({
          ...till,
          receipt: { headerSubtitle: "Stale boot" },
          venueAddress: ["Stale boot street"],
        }),
      });
      await toCounter(el);
      for (const words of previews) {
        await startCounterBasket(el);
        const c = counter(el)!;
        c.store.addProduct(coffee, "2");
        await flush(el);
        emit(c, "confirm-payment", { method: "cash", amount: "5" });
        await flush(el);
        expect(ticket(el)!.result).toEqual(saleResult);
        await openFiledReceipt(el);
        const view = ticket(el)!;
        const article = view.shadowRoot!.querySelector("article")!;
        expect([...article.querySelectorAll("p")].map((p) => p.textContent!.trim())).toEqual(words);
        expect(article.textContent).not.toContain("Stale boot");
        expect(view.result.tender).toEqual(saleResult.tender);
        emit(view, "new-sale");
        await flush(el);
      }
      expect(recordSale).toHaveBeenCalledTimes(3);
    });
    it("threads the invoice answer receipt trim through to the ticket view", async () => {
      const receipt = { headerSubtitle: "1 Main Street", footerMessage: "Gracias por su visita" };
      const { el } = await mountApp({
        recordSale: vi.fn().mockResolvedValue({ ...saleResult, receiptTrim: receipt }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(ticket(el)!.result.receiptTrim).toEqual(receipt);
    });

    it("threads the invoice answer current address through to the ticket view", async () => {
      const venueAddress = ["1 Main Street", "28013 Madrid"];
      const { el } = await mountApp({
        recordSale: vi.fn().mockResolvedValue({ ...saleResult, venueAddress }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(ticket(el)!.result.venueAddress).toEqual(venueAddress);
    });

    it("keeps the empty address supplied by the invoice answer", async () => {
      const { el } = await mountApp();
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(ticket(el)!.result.venueAddress).toEqual([]);
    });

    it("keeps the empty trim supplied by the invoice answer", async () => {
      const { el } = await mountApp();
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      expect(ticket(el)!.result.receiptTrim).toEqual({});
    });
  });
});

it("shows a cash-sale ticket without technical clock notices", async () => {
  const { el } = await mountApp();
  await toTicket(el);
  setLocale("en-GB");
  await el.updateComplete;
  expect(appText(el)).not.toContain("Check the server's date and time");
  expect(appText(el)).not.toContain("has not been verified");
  expect(ticket(el)).not.toBeNull();
});
