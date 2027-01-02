import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { codeMessage } from "../i18n/codes.js";
import { qrSvg } from "@waitron/shared/src/qr.js";
import { es } from "../i18n/strings.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { WtCombobox } from "@waitron/ui";
import { t as uiText, setLocale } from "../i18n/t.js";
import { printerDetailWords } from "@waitron/ui/src/i18n/printer-detail.js";
import {
  cleanupWidgets,
  mountWidget,
  panelBackButton,
  shownOptions,
  tokenLength,
} from "../widgets/test-helpers.js";
import { TillTicketView } from "./till-ticket-view.js";
import type {
  InvoiceDeliveryAttempt,
  InvoiceDeliveryStatus,
  OriginalReceiptPrint,
} from "../api/invoice-delivery-api.js";
import type { TillSaleResult } from "../api/payments-api.js";

// A mixed-rate ticket with a weighed line: café 2 → 3,00 (21 %), jamón 0,320 kg → 6,40 (10 %).
// Total 9,40; €10 cash tendered → 0,60 change.
const result: TillSaleResult = {
  receiptTrim: {},
  venueAddress: [],
  receiptSettings: { printAddress: false },
  orderLabel: "Table 6",
  orderNumber: 41,
  invoiceNumber: "A/1",
  issuedAt: "2026-08-05T12:34:56.000Z",
  total: "9.40",
  vatBreakdown: [
    { rate: "21.00", base: "2.48", tax: "0.52" },
    { rate: "10.00", base: "5.82", tax: "0.58" },
  ],
  lines: [
    { descriptions: { "es-ES": "Café", en: "Coffee" }, quantity: "2", gross: "3.00" },
    {
      descriptions: { "es-ES": "Jamón", en: "Ham" },
      unitName: { "es-ES": "kg" },
      unitPrecision: 3,
      quantity: "0.32",
      gross: "6.40",
    },
  ],
  tender: { method: "cash", change: "0.60" },
  qr: "https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=B12345678&numserie=A%2F1&fecha=05-08-2026&importe=9.40",
  qrText: { caption: "QR tributario:", legend: "VERI*FACTU" },
};

const mount = (over: Partial<TillSaleResult> = {}) =>
  mountWidget<TillTicketView>("till-ticket-view", {
    result: { ...result, ...over },
    // Pinned so the "operator UI is English, ticket stays Spanish" test is unambiguous.
    invoiceLocale: "es-ES",
  });

const text = (el: TillTicketView): string => el.shadowRoot!.textContent ?? "";

/** Where the browser drew `value` inside `caption`: one box for each line it takes. */
const textRects = (caption: Element, value: string): DOMRect[] => {
  const textNodes = document.createTreeWalker(caption, NodeFilter.SHOW_TEXT);
  for (let node = textNodes.nextNode(); node; node = textNodes.nextNode()) {
    const start = node.textContent!.indexOf(value);
    if (start === -1) continue;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + value.length);
    return [...range.getClientRects()];
  }
  throw new Error(`Missing receipt text: ${value}`);
};

// setLocale mutates module-level state; put the shipped default (en-GB) back for the other suites.
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

describe("till-ticket-view", () => {
  it("draws the supplied practice marks on either side of the receipt contents", async () => {
    const { el } = await mount({
      receiptPreview: [
        { kind: "text", text: "DOCUMENTO DE PRUEBA", indent: 0 },
        { kind: "rule" },
        {
          kind: "amount",
          caption: "2 × Daily special",
          amount: "9,40 A",
          indent: { after: "2 × " },
        },
        { kind: "rule" },
        { kind: "text", text: "DOCUMENTO DE PRUEBA", indent: 0 },
      ],
    });
    const article = el.shadowRoot!.querySelector("article")!;
    const body = article.textContent!;
    expect(body.match(/DOCUMENTO DE PRUEBA/g)).toHaveLength(2);
    expect(body.indexOf("Daily special")).toBeGreaterThan(body.indexOf("DOCUMENTO DE PRUEBA"));
    expect(body.indexOf("9,40 A")).toBeLessThan(body.lastIndexOf("DOCUMENTO DE PRUEBA"));
    expect(body).not.toContain("Jamón");
    const caption = getComputedStyle(article.querySelector(".receipt-amount span")!);
    expect(caption.textIndent).not.toBe("0px");
    expect(caption.paddingInlineStart).not.toBe("0px");
  });

  it("nests counted extras under the dish and wraps their names at the same inset", async () => {
    const extra = "Roasted peppers with lemon, herbs, garlic and caramelised onions";
    const { el, host } = await mount({
      receiptPreview: [
        { kind: "amount", caption: "2 × Chicken", amount: "19.00", indent: { after: "2 × " } },
        { kind: "text", text: "  Well done", indent: 2 },
        { kind: "amount", caption: `  2 × ${extra}`, amount: "4.00", indent: { after: "  2 × " } },
      ],
    });
    host.style.inlineSize = "320px";
    const [dish, option] = el.shadowRoot!.querySelectorAll(".receipt-amount > span:first-child");
    const answer = el.shadowRoot!.querySelector(".receipt-line:not(.receipt-amount) > span")!;
    const countInset = textRects(option!, "2")[0]!.left;
    expect(countInset).toBeGreaterThan(textRects(dish!, "2")[0]!.left);
    expect(countInset).toBeCloseTo(textRects(answer, "Well done")[0]!.left);
    const [firstLine, ...rest] = textRects(option!, extra);
    const continuation = rest.find((box) => box.top > firstLine!.top);
    expect(continuation).toBeDefined();
    expect(continuation!.left).toBeCloseTo(firstLine!.left);
  });

  it("keeps an extra's long unit and its name clear of the price, and a short count on one line", async () => {
    const unit = "botella retornable para llevar de la casa";
    const extra = "Roasted peppers with lemon, herbs, garlic and caramelised onions";
    const row = (lead: string, name: string, amount: string) => ({
      kind: "amount" as const,
      caption: `  ${lead}${name}`,
      amount,
      indent: { after: `  ${lead}` },
    });
    const { el, host } = await mount({
      receiptPreview: [row(`0,35 ${unit} `, "Salsa", "1,80"), row("2 × ", extra, "4,00")],
    });
    host.style.inlineSize = "320px";
    const [measured, counted] = el.shadowRoot!.querySelectorAll(".receipt-amount");
    const price = textRects(measured!, "1,80")[0]!;
    const unitBoxes = textRects(measured!, `0,35 ${unit}`);
    const nameBoxes = textRects(measured!, "Salsa");
    const rightEdge = (boxes: DOMRect[]) => Math.max(...boxes.map((box) => box.right));
    expect(rightEdge(unitBoxes)).toBeLessThanOrEqual(nameBoxes[0]!.left);
    expect(rightEdge(nameBoxes)).toBeLessThanOrEqual(price.left);
    expect(nameBoxes).toHaveLength(1);
    expect(textRects(counted!, "2 ×")).toHaveLength(1);
  });

  it("associates supplied headings with the item, continuation and tax columns", async () => {
    const header = {
      units: "Uds.",
      item: "Artículo",
      price: "Precio",
      amount: "Importe",
      rate: "IVA",
    };
    const { el } = await mount({
      receiptPreview: [
        { kind: "align", alignment: "center" },
        { kind: "text", text: "Factura", indent: 0, style: { bold: true } },
        { kind: "align", alignment: "left" },
        {
          kind: "table",
          table: {
            header,
            withRate: true,
            rows: [{ units: "4", item: "Croquettes", price: "1,00", amount: "4,00", rate: "10%" }],
          },
        },
        { kind: "text", text: "<b>Artículo a granel</b>", indent: 0 },
        {
          kind: "table",
          table: {
            withRate: true,
            rows: [
              {
                units: "",
                item: "Descuento",
                itemIndent: 2,
                price: "",
                amount: "−0,50",
                rate: "10%",
              },
            ],
          },
        },
        {
          kind: "taxTable",
          header: { rate: "IVA", base: "Base imponible", tax: "Cuota", total: "Total" },
          rows: [{ rate: "A 10%", base: "3,50", tax: "0,35", total: "3,85" }],
        },
      ],
    });
    const tables = [...el.shadowRoot!.querySelectorAll("article table")];
    expect(getComputedStyle(tables[0]!.previousElementSibling!).fontWeight).toBe("600");
    expect(
      tables.map((table) =>
        [...table.querySelectorAll("th[scope=col]")].map((cell) => cell.textContent!.trim()),
      ),
    ).toEqual([
      ["Uds.", "Artículo", "Precio", "Importe", "IVA"],
      ["Uds.", "Artículo", "Precio", "Importe", "IVA"],
      ["IVA", "Base imponible", "Cuota", "Total"],
    ]);
    expect(
      tables.map((table) => table.querySelector("th[scope=row]")?.textContent?.trim()),
    ).toEqual(["Croquettes", "Descuento", "A 10%"]);
    expect(tables[0]!.querySelector("tbody td")?.textContent).toBe("4");
    expect(el.shadowRoot!.querySelector("article")?.textContent).toContain(
      "<b>Artículo a granel</b>",
    );
    expect(el.shadowRoot!.querySelector("article b")).toBeNull();
  });

  it("leaves the receipt area empty when the answer has no preview", async () => {
    const { el } = await mount();
    expect(el.shadowRoot!.querySelector("article")?.textContent?.trim() ?? "").toBe("");
    expect(el.shadowRoot!.querySelector("[data-test=reprint]")).not.toBeNull();
  });

  it.each([
    ["en-GB", "es-ES", "Café", "9,40 €"],
    ["es-ES", "en-GB", "Coffee", "€9.40"],
  ])("uses %s controls beside the supplied %s receipt", async (ui, locale, name, total) => {
    setLocale(ui);
    const { el } = await mount({
      locale,
      receiptPreview: [{ kind: "amount", caption: name, amount: total, indent: 0 }],
    });
    const article = el.shadowRoot!.querySelector("article")!;
    expect(article.lang).toBe(locale);
    expect(article.textContent).toContain(name);
    expect(article.textContent).toContain(total);
    expect(el.shadowRoot!.querySelector("[data-test=reprint]")!.textContent).toContain(
      uiText("action.reprint", ui),
    );
  });

  it("hides drawer opening on a historical cash receipt even when the device can open it", async () => {
    const { el } = await mount();
    el.canOpenDrawer = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=open-drawer]")).not.toBeNull();
    el.historical = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=open-drawer]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=reprint]")).not.toBeNull();
  });
  it.each([
    [undefined, null, null],
    [{ status: "not_queued" }, "The original has not been sent to a printer.", "print-receipt"],
    [
      { status: "queued", jobId: "original", canRetry: false },
      "The original is waiting to print.",
      null,
    ],
    [{ status: "printing", jobId: "original", canRetry: false }, "The original is printing.", null],
    [
      { status: "failed", jobId: "original", canRetry: false },
      "Printing failed. Automatic retry is pending.",
      null,
    ],
    [{ status: "failed", jobId: "original", canRetry: true }, "Printing failed.", "retry-receipt"],
    [
      { status: "done", jobId: "original", canRetry: false },
      "Printing completed. Hand the original to the customer.",
      "reprint",
    ],
  ] as const)("keeps F1 undelivered with original status %j", async (print, message, action) => {
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result: { ...result, invoiceType: "F1" },
      originalReceiptPrint: print as OriginalReceiptPrint | undefined,
      originalReceiptAvailable: true,
    });
    const warning = el.shadowRoot!.querySelector("[data-test=original-delivery]");
    expect(warning?.textContent).toContain("Full invoice not delivered");
    if (message === null) {
      await vi.waitFor(() => expect(warning?.querySelector("wt-placeholder")).toBeTruthy());
      const shape = warning!.querySelector("wt-placeholder")!.getBoundingClientRect();
      expect(shape.width).toBeGreaterThan(0);
      expect(shape.height).toBeGreaterThan(0);
    } else expect(warning?.textContent).toContain(message);
    for (const name of ["print-receipt", "retry-receipt", "reprint"]) {
      expect(el.shadowRoot!.querySelector(`[data-test=${name}]`) !== null).toBe(name === action);
    }
    expect(el.shadowRoot!.querySelector("[data-test=refresh-receipt]")).not.toBeNull();
    expect(el.result.invoiceNumber).toBe("A/1");
  });

  it.each([
    ["en-GB", "Bar was not available, so the invoice went to Terrace."],
    ["es-ES", "Bar no estaba disponible, así que la factura se envió a Terrace."],
  ] as const)(
    "says under the original's status that it went to another printer in %s",
    async (locale, sentence) => {
      setLocale(locale);
      const print: OriginalReceiptPrint = { status: "done", jobId: "original", canRetry: false };
      const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
        result: { ...result, invoiceType: "F1" },
        originalReceiptPrint: { ...print, fallback: { chosen: "Bar", printer: "Terrace" } },
        originalReceiptAvailable: true,
      });
      const section = () =>
        el.shadowRoot!.querySelector("[data-test=original-delivery]")!.textContent!;
      const status = locale === "en-GB" ? "Printing completed" : "Impresión completada";
      expect(section()).toContain(sentence);
      expect(section().indexOf(sentence)).toBeGreaterThan(section().indexOf(status));
      el.originalReceiptPrint = print;
      await el.updateComplete;
      expect(section()).toContain(status);
      expect(section()).not.toContain(sentence.slice(0, 20));
      expect(el.shadowRoot!.querySelector("[data-test=invoice-fallback]")).toBeNull();
    },
  );

  const deletedPrinterEn = "The printer was deleted. Waitron won't retry the original there.";
  const deletedPrinterEs = es["invoice.print_failed_deleted_choose"];

  it.each([
    ["F1", "en-GB", deletedPrinterEn, "Automatic retry"],
    ["F1", "es-ES", deletedPrinterEs, es["invoice.print_auto_retry"]],
    ["F2", "en-GB", deletedPrinterEn, "Automatic retry"],
    ["F2", "es-ES", deletedPrinterEs, es["invoice.print_auto_retry"]],
    ["R1", "en-GB", deletedPrinterEn, "Automatic retry"],
    ["R1", "es-ES", deletedPrinterEs, es["invoice.print_auto_retry"]],
  ] as const)(
    "says the printer was deleted and keeps its print action available for a failed %s original in %s",
    async (invoiceType, locale, message, autoRetry) => {
      setLocale(locale);
      const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
        result: { ...result, invoiceType },
        historical: invoiceType !== "F1",
        historicalDelivery: invoiceType !== "F1",
        invoicePrintersEnabled: true,
        receiptCopiesOnly: invoiceType === "R1",
        originalReceiptPrint: {
          status: "failed",
          jobId: "original",
          canRetry: false,
          failureCode: "printer.deleted",
        },
        originalReceiptAvailable: invoiceType === "F1",
      });
      const toggle = el.shadowRoot!.querySelector<HTMLElement & { label?: string }>(
        invoiceType === "F1" ? "[data-test=document-print-toggle]" : "[data-test=reprint]",
      )!;
      const status = el.shadowRoot!.querySelector("[data-test=original-delivery]")!;
      expect(status.querySelector("p:not([role])")?.textContent?.trim()).toBe(message);
      if (invoiceType === "F1")
        expect(toggle.textContent!.trim()).toBe(
          locale === "en-GB" ? "Print/Reprint" : es["document.print"],
        );
      else expect(toggle.label).toBe(uiText("receipt_screen.print_again", locale));
      expect(status.textContent).not.toContain(autoRetry);
      for (const name of ["print-receipt", "retry-receipt"]) {
        expect(el.shadowRoot!.querySelector(`[data-test=${name}]`)).toBeNull();
      }
      if (invoiceType === "F1") {
        expect(el.shadowRoot!.querySelector("[data-test=reprint]")).toBeNull();
      }
      expect(el.shadowRoot!.querySelector("[data-test=refresh-receipt]")).not.toBeNull();
      if (invoiceType !== "F2") return;
      for (const availability of ["canPrintReceipt", "invoicePrintersEnabled"] as const) {
        el[availability] = false;
        await el.updateComplete;
        // Print again's row prints from its sheet on any device that may print.
        expect(el.shadowRoot!.querySelector("[data-test=reprint]") === null).toBe(
          availability === "canPrintReceipt",
        );
        expect(
          el.shadowRoot!.querySelector("[data-test=original-delivery] p")?.textContent?.trim(),
        ).toBe(
          locale === "en-GB"
            ? "The printer was deleted. Waitron won't retry the original there."
            : es["invoice.print_failed_deleted"],
        );
        el[availability] = true;
      }
    },
  );

  it.each(["en-GB", "es-ES"])(
    "confirms F1 customer handover independently of printing capability in %s",
    async (locale) => {
      setLocale(locale);
      const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
        result: { ...result, invoiceType: "F1" },
        originalReceiptPrint: { status: "done", jobId: "original", canRetry: false },
        canPrintReceipt: false,
      });
      const button = el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-handover]");
      expect(button).not.toBeNull();
      expect(button!.textContent).toContain(
        locale === "en-GB"
          ? "I handed the original to the customer"
          : "He entregado el original al cliente",
      );
      let event: Event | undefined;
      el.addEventListener("confirm-handover", (e) => {
        event = e;
      });
      button!.click();
      expect(event?.bubbles).toBe(true);
      expect(event?.composed).toBe(true);
      el.originalReceiptBusy = true;
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelector("[data-test=confirm-handover]")?.hasAttribute("disabled"),
      ).toBe(true);
      el.originalReceiptBusy = false;
      el.originalReceiptPrint = {
        status: "done",
        jobId: "original",
        canRetry: false,
        handover: { personId: "staff", confirmedAt: "2026-08-05T12:40:00.000Z" },
      };
      await el.updateComplete;
      const status = el.shadowRoot!.querySelector("[data-test=original-delivery]")!.textContent!;
      expect(status).toContain(
        locale === "en-GB" ? "Customer handover confirmed" : "Entrega al cliente confirmada",
      );
      expect(status).not.toContain(
        locale === "en-GB" ? "Full invoice not delivered" : "Factura completa no entregada",
      );
      expect(status).not.toContain(
        locale === "en-GB" ? "Hand the original" : "Entrega el original",
      );
      expect(el.shadowRoot!.querySelector("[data-test=confirm-handover]")).toBeNull();
      expect(el.result.invoiceNumber).toBe("A/1");
    },
  );

  it.each([
    { status: "not_queued" },
    { status: "queued", jobId: "original", canRetry: false },
    { status: "printing", jobId: "original", canRetry: false },
    { status: "failed", jobId: "original", canRetry: true },
  ] as const)(
    "does not offer customer handover before an original completes: %j",
    async (print) => {
      const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
        result: { ...result, invoiceType: "F1" },
        originalReceiptPrint: print,
      });
      expect(el.shadowRoot!.querySelector("[data-test=confirm-handover]")).toBeNull();
    },
  );

  it("keeps F1 status visible without device printing capability and exposes only the status check", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result: { ...result, invoiceType: "F1" },
      originalReceiptPrint: { status: "not_queued" },
      canPrintReceipt: false,
    });
    expect(el.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent).toContain(
      "Factura completa no entregada",
    );
    expect(el.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent).toContain(
      "El original no se ha enviado a una impresora.",
    );
    expect(el.shadowRoot!.querySelector("[data-test=print-receipt]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=retry-receipt]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=refresh-receipt]")).not.toBeNull();
  });

  it("says a bill found in Find a bill has not been sent to a printer once Print again is pressed, with a working printer", async () => {
    const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result: { ...result, invoiceType: "F2" },
      historical: true,
      historicalDelivery: true,
      invoicePrintersEnabled: true,
      originalReceiptPrint: { status: "not_queued" },
      receiptEquipment: roleOf("receipt", bar, [bar]),
      deliveries: {
        current: null,
        history: [],
        originalCompleted: false,
        originalPrinterId: null,
        actions: {
          print: null,
          receiptInstead: null,
          retryOriginal: null,
          email: { designation: "original" },
        },
      },
    });
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=reprint]")!);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=original-delivery]")?.textContent).toContain(
      "The original has not been sent to a printer.",
    );
    expect(el.shadowRoot!.querySelector("[data-test=refresh-receipt]")).toBeNull();
  });

  it("emits original retry and status check events while preserving the filed result", async () => {
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result: { ...result, invoiceType: "F1" },
      originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true },
    });
    for (const name of ["retry-receipt", "refresh-receipt"]) {
      let event: Event | undefined;
      el.addEventListener(name, (e) => {
        event = e;
      });
      el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${name}]`)!.click();
      expect(event?.bubbles).toBe(true);
      expect(event?.composed).toBe(true);
    }
    el.originalReceiptBusy = true;
    await el.updateComplete;
    expect(
      el.shadowRoot!.querySelector("[data-test=retry-receipt]")?.hasAttribute("disabled"),
    ).toBe(true);
    expect(
      el.shadowRoot!.querySelector("[data-test=refresh-receipt]")?.hasAttribute("disabled"),
    ).toBe(true);
    expect(el.result.invoiceNumber).toBe("A/1");
  });

  it("does not show an F1 delivery warning or retry action for F2", async () => {
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result: { ...result, invoiceType: "F2" },
      originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true },
      originalReceiptAvailable: true,
    });
    expect(el.shadowRoot!.querySelector("[data-test=original-delivery]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=retry-receipt]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=print-receipt]")).not.toBeNull();
  });

  it.each(["light", "dark"] as const)(
    "wraps long supplied invoice text on a phone (%s)",
    async (theme) => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const customer = "Customer".repeat(12);
      await page.viewport(390, 844);
      try {
        const { el } = await mountWidget<TillTicketView>(
          "till-ticket-view",
          {
            result: {
              ...result,
              invoiceType: "F1",
              receiptPreview: [{ kind: "text", text: customer, indent: 0 }],
            },
          },
          theme,
        );
        const row = el.shadowRoot!.querySelector<HTMLElement>("article p")!;
        expect(row.textContent).toContain(customer);
        expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
      } finally {
        await page.viewport(width, height);
      }
    },
  );

  it("registers as a custom element", () => {
    expect(customElements.get("till-ticket-view")).toBe(TillTicketView);
  });

  it("keeps the logo no wider than the ticket and no taller than its own bound", async () => {
    const { el } = await mount({
      receiptTrim: { logo: "venue.png" },
      receiptPreview: [{ kind: "logo" }],
    });
    const logo = el.shadowRoot!.querySelector<HTMLImageElement>("article img.logo")!;
    const style = getComputedStyle(logo);
    expect(style.maxWidth).toBe("100%");
    expect(style.maxHeight).not.toBe("none");
    expect(style.objectFit).toBe("contain");
  });

  it("renders the supplied QR and centers it between its caption and legend", async () => {
    const url = "https://example.test/verify/17";
    const { el } = await mount({
      receiptPreview: [
        { kind: "align", alignment: "center" },
        { kind: "text", text: "QR tributario:", indent: 0 },
        { kind: "qr", text: url },
        { kind: "text", text: "VERI*FACTU", indent: 0 },
        { kind: "rule" },
        { kind: "text", text: "Filed issuer", indent: 0 },
      ],
    });
    const qr = el.shadowRoot!.querySelector("article .qr")!;
    const expected = new DOMParser().parseFromString(qrSvg(url), "image/svg+xml");
    expect(qr.querySelector("path")?.getAttribute("d")).toBe(
      expected.querySelector("path")!.getAttribute("d"),
    );
    expect(qr.previousElementSibling?.textContent?.trim()).toBe("QR tributario:");
    expect(qr.nextElementSibling?.textContent?.trim()).toBe("VERI*FACTU");
    expect(getComputedStyle(qr).textAlign).toBe("center");
    expect(getComputedStyle(qr.previousElementSibling!).textAlign).toBe("center");
  });

  it("keeps outside-card details beside the receipt and the manual reference within it", async () => {
    const { el } = await mount({
      receiptPreview: [{ kind: "text", text: "Ref. 4471", indent: 0 }],
      tender: {
        method: "card",
        charged: "20.90",
        tip: "0.00",
        reference: "4471",
        externalProvider: "other",
        externalMachine: "Bank counter",
      },
    });
    const article = el.shadowRoot!.querySelector("article")!;
    expect(article.textContent).toContain("Ref. 4471");
    expect(article.textContent).not.toContain("Bank counter");
    expect(text(el)).toContain("Bank counter");
    expect(text(el)).toContain(uiText("tender.outside_other"));
  });

  it("emits a composed new-sale event when New sale is pressed", async () => {
    const { el } = await mount();
    let captured: Event | undefined;
    el.addEventListener("new-sale", (e) => (captured = e));
    el.shadowRoot!.querySelector<HTMLElement>("wt-button.new-sale")!.click();
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
  });

  it("emits a composed, bubbling reprint event when Reprint is pressed (no API call from the view)", async () => {
    const { el } = await mount();
    let captured: Event | undefined;
    el.addEventListener("reprint", (e) => (captured = e));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reprint]")!.click();
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
    expect(captured!.bubbles).toBe(true);
  });

  it("a found receipt's Print again prints a copy from its sheet, and its top bar's Back asks to go back", async () => {
    const printAgain = vi.fn<NonNullable<TillTicketView["printAgain"]>>();
    printAgain.mockResolvedValue(undefined);
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result,
      historical: true,
      printAgain,
    });
    const seen: string[] = [];
    for (const type of ["reprint", "back-to-find-bill"])
      el.addEventListener(type, (event) => {
        if (event.bubbles && event.composed) seen.push(type);
      });
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=reprint]")!);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!);
    await vi.waitFor(() =>
      expect(printAgain).toHaveBeenCalledExactlyOnceWith({ whole: false }, false),
    );
    await userEvent.click(
      panelBackButton(el.shadowRoot!.querySelector<HTMLElement>("[data-back-to-find-bill]")!),
    );
    expect(seen).toEqual(["back-to-find-bill"]);
  });

  it("offers the original at completion, then emits print-receipt instead of reprint", async () => {
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result,
      originalReceiptAvailable: true,
    });
    let captured: Event | undefined;
    el.addEventListener("print-receipt", (event) => (captured = event));
    expect(el.shadowRoot!.querySelector("[data-test=reprint]")).toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=print-receipt]")!.click();
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
    expect(captured!.bubbles).toBe(true);
  });

  describe("a part payment's ticket the table's ticket took off", () => {
    const takenOffBy = { saleId: "table-sale", invoiceNumber: "A/45" };

    it("names the table's ticket above the actions, outside the printed ticket", async () => {
      const { el } = await mount({
        takenOffBy,
        receiptPreview: [{ kind: "text", text: "TOTAL", indent: 0 }],
      } as Partial<TillSaleResult>);
      const note = el.shadowRoot!.querySelector("[data-taken-off-by]");
      expect(note?.textContent?.trim()).toBe(
        uiText("document.taken_off_by").replace("{number}", "A/45"),
      );
      expect(
        note!.compareDocumentPosition(el.shadowRoot!.querySelector(".receipt-actions")!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(el.shadowRoot!.querySelector("article")!.textContent).not.toContain("A/45");
    });

    it("words it in Spanish", async () => {
      setLocale("es-ES");
      const { el } = await mount({ takenOffBy } as Partial<TillSaleResult>);
      expect(el.shadowRoot!.querySelector("[data-taken-off-by]")?.textContent?.trim()).toBe(
        "Descontado en A/45",
      );
    });

    it("says nothing on a ticket nothing took off", async () => {
      const { el } = await mount();
      expect(el.shadowRoot!.querySelector("[data-taken-off-by]")).toBeNull();
    });
  });

  describe("a bill paid in parts before its invoice", () => {
    it("pairs each outside-card detail with its payment and operation number", async () => {
      const { el } = await mount({
        total: "30.00",
        receiptPreview: [{ kind: "text", text: "TOTAL", indent: 0 }],
        payments: [
          {
            method: "card",
            amount: "10.00",
            tip: "0.00",
            reference: "OP-A",
            externalProvider: "other",
            externalMachine: "Bank counter",
            refunds: [],
          },
          {
            method: "card",
            amount: "20.00",
            tip: "0.00",
            reference: "OP-B",
            externalProvider: "connected_account",
            externalMachine: "Spare Solo",
            refunds: [],
          },
        ],
      });
      const facts = [...el.shadowRoot!.querySelectorAll("[data-outside-payment-fact]")];
      expect(facts).toHaveLength(2);
      expect(facts[0]!.textContent).toContain("OP-A");
      expect(facts[0]!.textContent).toContain("Bank counter");
      expect(facts[1]!.textContent).toContain("OP-B");
      expect(facts[1]!.textContent).toContain("Spare Solo");
      expect(
        el.shadowRoot!.querySelector("article")!.querySelector("[data-outside-card-details]"),
      ).toBeNull();
    });
  });

  it("offers no payment slip for a paid sale split across two cards", async () => {
    const card = (amount: string, reference: string) => ({
      method: "card" as const,
      amount,
      tip: "0.00",
      reference,
      refunds: [],
    });
    const { el } = await mount({
      tender: { method: "card", charged: "4.40", tip: "0.00", reference: "OP-1" },
      payments: [card("4.40", "OP-1"), card("5.00", "OP-2")],
    });
    expect(el.canPrintReceipt).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-test=reprint]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=payment-slip]")).toBeNull();
    expect(el.shadowRoot!.querySelector(".payment-slips")).toBeNull();
  });

  it("hides receipt actions when this enrolled device cannot print them", async () => {
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result: {
        ...result,
        tender: { method: "card", charged: "9.40", tip: "0.00", reference: null },
      },
      originalReceiptAvailable: true,
      canPrintReceipt: false,
    });
    expect(el.shadowRoot!.querySelector("[data-test=print-receipt]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=reprint]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=open-drawer]")).not.toBeNull();
  });

  it("emits a composed, bubbling open-drawer event when Abrir cajón is pressed", async () => {
    const { el } = await mount();
    let captured: Event | undefined;
    el.addEventListener("open-drawer", (e) => (captured = e));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=open-drawer]")!.click();
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
    expect(captured!.bubbles).toBe(true);
  });

  it("hides the manual drawer action when the caller cannot open a drawer", async () => {
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result,
      canOpenDrawer: false,
    });

    expect(el.shadowRoot!.querySelector("[data-test=open-drawer]")).toBeNull();
  });

  it("labels the reprint + open-drawer buttons in the operator-UI locale, flipping with the UI language", async () => {
    // UNLIKE the fiscal ticket body, these OPERATOR actions read the operator-UI `t()`.
    setLocale("es-ES");
    const { el } = await mount();
    expect(el.shadowRoot!.querySelector("[data-test=reprint]")!.textContent).toContain(
      "Reimprimir",
    );
    expect(el.shadowRoot!.querySelector("[data-test=open-drawer]")!.textContent).toContain(
      "Abrir cajón",
    );
    setLocale("en");
    const { el: enEl } = await mount();
    expect(enEl.shadowRoot!.querySelector("[data-test=reprint]")!.textContent).toContain("Reprint");
    expect(enEl.shadowRoot!.querySelector("[data-test=open-drawer]")!.textContent).toContain(
      "Open drawer",
    );
  });

  it("names a missing receipt printer with the feminine Spanish word, and None in English", async () => {
    setLocale("es-ES");
    const props = {
      result: { ...result, invoiceType: "F2" as const },
      invoicePrintersEnabled: true,
      originalReceiptPrint: { status: "not_queued" as const },
      receiptEquipment: roleOf("receipt", null, []),
    };
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", props);
    const toggle = () =>
      el.shadowRoot!.querySelector("[data-test=invoice-printer-toggle]")!.textContent!.trim();
    await userEvent.click(
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=document-print-toggle]")!,
    );
    expect(toggle().replace(/\s+/g, " ")).toBe("Impresora de tickets: Ninguna");
    setLocale("en");
    el.requestUpdate();
    await el.updateComplete;
    expect(toggle().replace(/\s+/g, " ")).toBe("Receipt printer: None");
  });
});

describe("till-ticket-view: a full invoice's delivery (A231q B5)", () => {
  const noActions: InvoiceDeliveryStatus["actions"] = {
    retryOriginal: null,
    print: null,
    receiptInstead: null,
    email: null,
  };
  const attempt = (over: Partial<InvoiceDeliveryAttempt>): InvoiceDeliveryAttempt => ({
    id: "d1",
    medium: "a4",
    designation: "original",
    status: "queued",
    failureCode: null,
    requestedAt: "2026-08-05T12:35:00.000Z",
    at: null,
    personId: "staff",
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
    actions: { ...noActions, ...actions },
    history: current === null ? [] : [current],
  });
  const a4Offer = {
    printers: [{ id: "p1", name: "Office", kind: "a4" as const }],
    designation: "original" as const,
  };
  const mountF1 = (props: Record<string, unknown>, over: Partial<TillSaleResult> = {}) =>
    mountWidget<TillTicketView>("till-ticket-view", {
      result: { ...result, invoiceType: "F1", ...over },
      originalReceiptPrint: { status: "not_queued" },
      ...props,
    });
  const line = (el: TillTicketView) =>
    el.shadowRoot!.querySelector("[data-test=delivery-status]")?.textContent?.trim();
  const button = (el: TillTicketView, name: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${name}]`);

  it("keeps document choice folded, names A4, and saves Invoice choice without printing", async () => {
    const { el } = await mountF1({
      deliveries: statusOf(null, { print: a4Offer }),
      invoicePrintersEnabled: true,
      invoiceEquipment: {
        role: "invoice",
        selection: "default",
        chosenId: null,
        chosen: null,
        resolved: { id: "p1", name: "Office", available: true },
        default: { id: "p1", name: "Office", kind: "a4" },
        choices: [{ id: "p2", name: "Bar", kind: "receipt" }],
      },
    });
    const opened: Event[] = [];
    const picks: unknown[] = [];
    const prints: Event[] = [];
    el.addEventListener("invoice-printer-open", (event) => opened.push(event));
    el.addEventListener("equipment-change", (event) => picks.push((event as CustomEvent).detail));
    el.addEventListener("print-invoice", (event) => prints.push(event));
    expect(el.shadowRoot!.querySelector("wt-combobox")).toBeNull();
    expect(button(el, "document-print-toggle")).not.toBeNull();
    await userEvent.click(button(el, "document-print-toggle")!);
    await userEvent.click(button(el, "document-invoice")!);
    const field = el.shadowRoot!.querySelector("wt-combobox")!;
    expect(field).not.toBeNull();
    expect(field.options.map((item) => [item.value, item.label])).toEqual([
      ["", "Inherit: Office"],
      ["p2", "Bar"],
    ]);
    expect(field.options[1]!.trailing).toBe("receipt paper");
    expect(field.closest('[role="status"]')).toBeNull();
    field.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "p2" },
        bubbles: true,
        composed: true,
      }),
    );
    expect(opened).toHaveLength(1);
    expect(opened[0]!.bubbles && opened[0]!.composed).toBe(true);
    expect(picks).toEqual([{ role: "invoice", selection: { id: "p2" }, via: "list" }]);
    expect(prints).toHaveLength(0);
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Print on Office");
  });

  it("keeps the saved off-list printer fixed and lets staff retry a refused choice", async () => {
    const old = {
      id: "p1",
      name: "Old office",
      kind: "a4" as const,
      available: false,
      portable: false,
      busy: false,
      heldBy: null,
    };
    const { el } = await mountF1({
      invoicePrintersEnabled: true,
      invoiceEquipment: {
        role: "invoice",
        selection: "item",
        chosenId: old.id,
        chosen: old,
        resolved: old,
        default: null,
        choices: [{ id: "p2", name: "Bar", kind: "receipt" }],
      },
    });
    const picks = vi.fn();
    el.addEventListener("equipment-change", picks);
    await userEvent.click(button(el, "document-print-toggle")!);
    await userEvent.click(button(el, "document-invoice")!);
    const field = el.shadowRoot!.querySelector("wt-combobox")!;
    expect(field.value).toBe("p1");
    expect(field.options.at(-1)).toEqual({
      value: "p1",
      label: "Old office",
      trailing: "A4 · switched off",
      fixed: true,
    });
    const pick = (value: string) =>
      field.dispatchEvent(new CustomEvent("wt-change", { detail: { value }, bubbles: true }));
    pick("p1");
    expect(picks).not.toHaveBeenCalled();
    pick("p2");
    el.invoicePrinterValue = "p2";
    el.invoicePrinterError = "Could not save";
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-combobox")!.error).toBeFalsy();
    expect(el.shadowRoot!.querySelector(".form-message")?.textContent).toContain("Could not save");
    pick("p2");
    expect(picks).toHaveBeenCalledTimes(2);
  });

  it("shows the default and paper while keeping controls outside delivery announcements", async () => {
    const { el } = await mountF1({
      invoicePrintersEnabled: true,
      invoiceEquipment: {
        role: "invoice",
        selection: "default",
        chosenId: null,
        chosen: null,
        resolved: { id: "p1", name: "Office", available: true },
        default: { id: "p1", name: "Office", kind: "a4" },
        choices: [],
      },
      deliveries: statusOf(attempt({ status: "failed" })),
      deliveryRefusal: {},
    });
    await userEvent.click(button(el, "document-print-toggle")!);
    await userEvent.click(button(el, "document-invoice")!);
    expect(button(el, "invoice-printer-toggle")!.textContent).toContain("Office · A4");
    await el.updateComplete;
    const field = el.shadowRoot!.querySelector("wt-combobox")!;
    await field.updateComplete;
    expect(field.shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe("Office");
    expect(button(el, "delivery-status")!.closest('[role="status"]')).not.toBeNull();
    expect(
      button(el, "delivery-refused")!.closest('[role="status"], [role="alert"]'),
    ).not.toBeNull();
    expect(field.closest('[role="status"], [role="alert"]')).toBeNull();
  });

  it("does not say again when the failed A4's destination differs from the offered printer", async () => {
    const { el } = await mountF1({
      deliveries: {
        ...statusOf(attempt({ status: "failed" }), {
          print: a4Offer,
          retryOriginal: { medium: "a4" },
        }),
        originalPrinterId: "another",
      },
    });
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Print on Office");
  });

  it("keeps printing available on a failed chooser read but blocks an unconfirmed pick", async () => {
    const { el } = await mountF1({
      deliveries: statusOf(null, { print: a4Offer }),
      invoicePrintersEnabled: true,
      invoicePrinterReadFailed: true,
    });
    await userEvent.click(button(el, "document-print-toggle")!);
    await userEvent.click(button(el, "document-invoice")!);
    expect(text(el)).toContain("The invoice printers could not be loaded.");
    const reads: unknown[] = [];
    el.addEventListener("invoice-printer-open", (event) => {
      reads.push((event as CustomEvent).detail);
    });
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
    expect(reads).toEqual([{ role: "invoice" }]);
    expect(button(el, "print-invoice")!.hasAttribute("disabled")).toBe(false);
    Object.assign(el, { invoicePrinterBlocked: true });
    el.requestUpdate();
    await el.updateComplete;
    expect(button(el, "print-invoice")!.hasAttribute("disabled")).toBe(true);
    el.invoicePrinterBlocked = false;
    el.useDeviceInvoicePrinter = true;
    el.invoiceEquipment = roleOf("invoice", equipmentItem("bar", "Bar", { kind: "receipt" }), []);
    await el.updateComplete;
    expect(button(el, "print-invoice")!.hasAttribute("disabled")).toBe(true);
  });

  it.each([
    [
      { status: "queued" },
      "Waiting for the office printer.",
      "Esperando a la impresora de oficina.",
    ],
    [{ status: "sending" }, "Sending the invoice.", "Enviando la factura."],
    [{ medium: "email", status: "queued" }, "Sending the invoice.", "Enviando la factura."],
    [{ medium: "email", status: "sending" }, "Sending the invoice.", "Enviando la factura."],
    [{ status: "sent" }, "Printed on A4.", "Impresa en A4."],
    [{ medium: "email", status: "sent" }, "Sent by email.", "Enviada por correo electrónico."],
    [{ status: "failed" }, "Not delivered.", "No se ha entregado."],
    [{ medium: "email", status: "failed" }, "Not delivered.", "No se ha entregado."],
    [{ status: "unknown" }, "May not have been delivered.", "Puede que no se haya entregado."],
    [
      { medium: "email", status: "unknown" },
      "May not have been delivered.",
      "Puede que no se haya entregado.",
    ],
    [
      { status: "unknown", printerHold: "paper_out" },
      "It may still print.",
      "Puede que aún se imprima.",
    ],
  ] as const)("words the current attempt %j in English and Spanish", async (over, en, es) => {
    const { el } = await mountF1({ deliveries: statusOf(attempt(over)) });
    expect(line(el)).toBe(en);
    expect(button(el, "original-delivery")!.hasAttribute("data-warning")).toBe(
      over.status === "failed" || over.status === "unknown",
    );
    setLocale("es-ES");
    el.requestUpdate();
    await el.updateComplete;
    expect(line(el)).toBe(es);
  });

  it.each([
    ["paper_out", "out of paper", "sin papel"],
    ["paper_jam", "paper jam", "atasco de papel"],
    ["cover_open", "a cover is open", "hay una tapa abierta"],
    ["tray_missing", "a tray is missing", "falta una bandeja"],
    ["ink_or_toner_out", "out of ink or toner", "sin tinta o tóner"],
    ["output_full", "the output tray is full", "la bandeja de salida está llena"],
    ["paused", "paused", "en pausa"],
    ["stopped", "stopped", "detenida"],
  ])(
    "says what the office printer is holding the A4 for (%s), and offers nothing while it does",
    async (hold, en, es) => {
      // B1 offers no action while an A4 is sending, held or not.
      const { el } = await mountF1({
        deliveries: statusOf(attempt({ status: "sending", printerHold: hold })),
      });
      expect(line(el)).toBe(`Waiting at the office printer: ${en}.`);
      for (const name of ["print-invoice", "receipt-instead", "retry-receipt", "print-receipt"])
        expect(button(el, name)).toBeNull();
      setLocale("es-ES");
      el.requestUpdate();
      await el.updateComplete;
      expect(line(el)).toBe(`Esperando en la impresora de oficina: ${es}.`);
    },
  );

  it("says only that the A4 is waiting at the printer for a hold it has no words for", async () => {
    const { el } = await mountF1({
      deliveries: statusOf(attempt({ status: "sending", printerHold: "door_ajar" })),
    });
    expect(line(el)).toBe("Waiting at the office printer.");
    expect(line(el)).not.toContain("{reason}");
  });

  it.each(["sending", "queued"] as const)(
    "names the printer that is out of paper while its job is %s",
    async (status) => {
      const { el } = await mountF1({
        deliveries: statusOf(
          attempt({ status, printerName: "Back office", printerHold: "paper_out" }),
        ),
      });
      expect(line(el)).toBe("Back office is out of paper.");
      setLocale("es-ES");
      el.requestUpdate();
      await el.updateComplete;
      expect(line(el)).toBe("Back office se ha quedado sin papel.");
    },
  );

  it("leaves a receipt attempt to the original's print status, as before", async () => {
    const { el } = await mountF1({
      deliveries: statusOf(attempt({ medium: "receipt", status: "queued" })),
      originalReceiptPrint: { status: "queued", jobId: "original", canRetry: false },
    });
    expect(button(el, "delivery-status")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=original-delivery]")!.textContent).toContain(
      "The original is waiting to print.",
    );
  });

  describe("a found receipt's delivery box", () => {
    const done: OriginalReceiptPrint = { status: "done", jobId: "original", canRetry: false };
    const queued: OriginalReceiptPrint = { status: "queued", jobId: "original", canRetry: false };
    const offered = { email: { designation: "original" as const } };
    const notDelivered = attempt({ medium: "receipt", status: "failed" });
    const failedEmail = attempt({ medium: "email", status: "failed" });
    const completed = (current: InvoiceDeliveryAttempt) => ({
      ...statusOf(current),
      originalCompleted: true,
    });
    const mountFound = (props: Record<string, unknown>) =>
      mountF1({ historical: true, historicalDelivery: true, ...props }, { invoiceType: "F2" });
    const height = (el: TillTicketView) =>
      button(el, "original-delivery")?.getBoundingClientRect().height ?? 0;

    it.each([
      [
        "recorded as not delivered, then printed",
        { deliveries: completed(notDelivered), originalReceiptPrint: done },
      ],
      [
        "whose email failed before its original printed",
        { deliveries: completed(failedEmail), originalReceiptPrint: done },
      ],
      [
        "whose email may have arrived before its original printed",
        {
          deliveries: completed(attempt({ medium: "email", status: "unknown" })),
          originalReceiptPrint: done,
        },
      ],
      [
        "whose retried original waits to print",
        {
          deliveries: statusOf(attempt({ medium: "receipt", status: "queued" })),
          originalReceiptPrint: queued,
        },
      ],
      [
        "whose retried original printed",
        {
          deliveries: statusOf(attempt({ medium: "receipt", status: "sent" })),
          originalReceiptPrint: done,
        },
      ],
      ["recorded as not delivered on a box without email", { deliveries: statusOf(notDelivered) }],
      [
        "recorded as not delivered on a till that may not print receipts",
        { deliveries: statusOf(notDelivered, offered), canPrintReceipt: false },
      ],
    ])("is not drawn for a receipt %s", async (_, props) => {
      const { el } = await mountFound(props);
      expect(height(el)).toBe(0);
    });

    it.each([
      ["an email of the original failed", { deliveries: statusOf(failedEmail) }],
      [
        "an email of a copy failed",
        {
          deliveries: completed({ ...failedEmail, designation: "duplicate" }),
          originalReceiptPrint: done,
        },
      ],
    ])("still says Not delivered in amber when %s", async (_, props) => {
      const { el } = await mountFound(props);
      expect(line(el)).toBe("Not delivered.");
      expect(height(el)).toBeGreaterThan(0);
      expect(button(el, "original-delivery")!.hasAttribute("data-warning")).toBe(true);
    });

    it("still says a full invoice whose email failed is not delivered once its original printed", async () => {
      const { el } = await mountF1({
        deliveries: completed(failedEmail),
        originalReceiptPrint: done,
      });
      expect(line(el)).toBe("Not delivered.");
      expect(button(el, "original-delivery")!.hasAttribute("data-warning")).toBe(true);
    });

    it("says only that the original printed when Print again was pressed after a failed email", async () => {
      const { el } = await mountFound({
        deliveries: statusOf(failedEmail),
        invoicePrintersEnabled: true,
      });
      button(el, "reprint")!.click();
      el.deliveries = completed(failedEmail);
      el.originalReceiptPrint = done;
      await el.updateComplete;
      const box = button(el, "original-delivery")!;
      expect(box.textContent).toContain("Printing completed. Hand the original to the customer.");
      expect(box.textContent).not.toContain("Not delivered.");
      expect(box.hasAttribute("data-warning")).toBe(false);
    });
  });

  it("shows no delivery words before any attempt and while the status is unread", async () => {
    const { el } = await mountF1({ deliveries: statusOf(null) });
    expect(button(el, "delivery-status")).toBeNull();
    el.deliveries = undefined;
    await el.updateComplete;
    expect(button(el, "delivery-status")).toBeNull();
  });

  it("offers the named printer only when the status does, and asks for it", async () => {
    const { el } = await mountF1({ deliveries: statusOf(null) });
    expect(button(el, "print-invoice")).toBeNull();
    el.deliveries = statusOf(null, { print: a4Offer });
    await el.updateComplete;
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Print on Office");
    expect(button(el, "print-invoice")!.getAttribute("variant")).toBe("secondary");
    let event: Event | undefined;
    el.addEventListener("print-invoice", (e) => {
      event = e;
    });
    button(el, "print-invoice")!.click();
    expect(event?.bubbles).toBe(true);
    expect(event?.composed).toBe(true);
  });

  it.each(["failed", "unknown"] as const)(
    "offers one button to send a %s A4 original to the office printer again",
    async (status) => {
      const { el } = await mountF1({
        deliveries: statusOf(attempt({ status }), {
          retryOriginal: { medium: "a4" },
          print: a4Offer,
        }),
      });
      const buttons = el.shadowRoot!.querySelectorAll("[data-test=print-invoice]");
      expect(buttons).toHaveLength(1);
      expect(buttons[0]!.textContent!.trim()).toBe("Send to Office again");
      setLocale("es-ES");
      el.requestUpdate();
      await el.updateComplete;
      expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Volver a enviar a Office");
    },
  );

  it("shows an email attempt's status only, even when a retry is offered", async () => {
    const { el } = await mountF1({
      deliveries: statusOf(attempt({ medium: "email", status: "failed" }), {
        retryOriginal: { medium: "email" },
      }),
    });
    expect(line(el)).toBe("Not delivered.");
    for (const name of ["print-invoice", "receipt-instead"]) expect(button(el, name)).toBeNull();
  });

  it("offers the receipt printer instead only while the status does, naming the waiting A4", async () => {
    const { el } = await mountF1({ deliveries: statusOf(attempt({ status: "queued" })) });
    expect(button(el, "receipt-instead")).toBeNull();
    el.deliveries = statusOf(attempt({ status: "queued" }), {
      receiptInstead: { deliveryId: "d1" },
    });
    await el.updateComplete;
    expect(button(el, "receipt-instead")!.textContent!.trim()).toBe(
      "Print on the receipt printer instead",
    );
    let event: CustomEvent | undefined;
    el.addEventListener("receipt-instead", (e) => {
      event = e as CustomEvent;
    });
    button(el, "receipt-instead")!.click();
    expect(event?.detail).toEqual({ deliveryId: "d1" });
    expect(event?.bubbles).toBe(true);
    expect(event?.composed).toBe(true);
    setLocale("es-ES");
    el.requestUpdate();
    await el.updateComplete;
    expect(button(el, "receipt-instead")!.textContent!.trim()).toBe(
      "Imprimir en la impresora de tickets en su lugar",
    );
  });

  it("offers neither action on a device that may not print", async () => {
    const { el } = await mountF1({
      canPrintReceipt: false,
      deliveries: statusOf(attempt({ status: "queued" }), {
        print: a4Offer,
        receiptInstead: { deliveryId: "d1" },
      }),
    });
    expect(line(el)).toBe("Waiting for the office printer.");
    for (const name of ["print-invoice", "receipt-instead"]) expect(button(el, name)).toBeNull();
  });

  it.each(["deliveryBusy", "originalReceiptBusy"] as const)(
    "holds both actions while a request is out (%s), keeping their colour",
    async (busy) => {
      const { el } = await mountF1({
        deliveries: statusOf(attempt({ status: "queued" }), {
          print: a4Offer,
          receiptInstead: { deliveryId: "d1" },
        }),
      });
      for (const name of ["print-invoice", "receipt-instead"])
        expect(button(el, name)!.hasAttribute("disabled")).toBe(false);
      el[busy] = true;
      await el.updateComplete;
      for (const name of ["print-invoice", "receipt-instead"]) {
        expect(button(el, name)!.hasAttribute("disabled")).toBe(true);
        expect(button(el, name)!.getAttribute("variant")).toBe("secondary");
      }
    },
  );

  it("says a status read failed, keeping the last status it read and its actions", async () => {
    const { el } = await mountF1({
      deliveries: statusOf(attempt({ status: "queued" }), { receiptInstead: { deliveryId: "d1" } }),
      deliveriesReadFailed: true,
    });
    expect(
      button(el, "delivery-read-failed")!.querySelector("[role=alert]")!.textContent!.trim(),
    ).toBe("Could not check the invoice's delivery.");
    expect(line(el)).toBe("Waiting for the office printer.");
    expect(button(el, "receipt-instead")).not.toBeNull();
    const checked = vi.fn();
    el.addEventListener("refresh-receipt", checked);
    const retry = button(el, "delivery-read-failed")!.querySelector<HTMLElement>(
      "[data-first-read-retry]",
    )!;
    expect(button(el, "refresh-receipt")).toBeNull();
    retry.click();
    expect(checked).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ detail: "read-only" }),
    );
    el.originalReceiptBusy = true;
    await el.updateComplete;
    expect(retry.hasAttribute("loading")).toBe(true);
    setLocale("es-ES");
    el.requestUpdate();
    await el.updateComplete;
    expect(
      button(el, "delivery-read-failed")!.querySelector("[role=alert]")!.textContent!.trim(),
    ).toBe("No se ha podido comprobar la entrega de la factura.");
  });

  it.each([
    ["an A4 waits", { status: "queued" }],
    ["an A4 is sending", { status: "sending" }],
    ["an A4 is held", { status: "sending", printerHold: "paper_out" }],
    ["an email is sending", { medium: "email", status: "sending" }],
    ["an A4 has printed", { status: "sent" }],
    ["an email was sent", { medium: "email", status: "sent" }],
  ] as const)("offers no Print original while %s", async (_name, over) => {
    const { el } = await mountF1({ deliveries: statusOf(attempt(over)) });
    expect(button(el, "print-receipt")).toBeNull();
  });

  it.each([
    ["no attempt yet", null],
    ["an A4 failed", attempt({ status: "failed" })],
    ["an A4 may not have printed", attempt({ status: "unknown" })],
    ["an email failed", attempt({ medium: "email", status: "failed" })],
  ] as const)("still offers Print original when %s", async (_name, current) => {
    const { el } = await mountF1({ deliveries: statusOf(current) });
    expect(button(el, "print-receipt")!.textContent!.trim()).toBe("Print original");
  });

  it("says the full invoice was delivered once an A4 or email original completed", async () => {
    const { el } = await mountF1({ deliveries: statusOf(attempt({ status: "sent" })) });
    const section = () => button(el, "original-delivery")!.textContent!;
    expect(section()).toContain("Full invoice delivered");
    expect(section()).not.toContain("Full invoice not delivered");
    setLocale("es-ES");
    el.requestUpdate();
    await el.updateComplete;
    expect(section()).toContain("Factura completa entregada");
    expect(section()).not.toContain("Factura completa no entregada");
  });

  it("keeps the handover heading first when the receipt original was handed over", async () => {
    const { el } = await mountF1({
      deliveries: statusOf(attempt({ medium: "receipt", status: "sent" })),
      originalReceiptPrint: {
        status: "done",
        jobId: "original",
        canRetry: false,
        handover: { personId: "staff", confirmedAt: "2026-08-05T12:40:00.000Z" },
      },
    });
    const section = button(el, "original-delivery")!.textContent!;
    expect(section).toContain("Customer handover confirmed");
    expect(section).not.toContain("Full invoice delivered");
  });

  it.each([
    ["could be retried", { canRetry: true }],
    ["its printer was deleted", { canRetry: false, failureCode: "printer.deleted" }],
  ] as const)(
    "says delivered, and offers no receipt retry, once an email original completed after the receipt original failed and %s",
    async (_name, failed) => {
      const email = attempt({ id: "d2", medium: "email", status: "sent" });
      const { el } = await mountF1({
        deliveries: {
          current: email,
          originalCompleted: true,
          originalPrinterId: null,
          actions: noActions,
          history: [email, attempt({ id: null, medium: "receipt", status: "failed" })],
        },
        originalReceiptPrint: { status: "failed", jobId: "original", ...failed },
      });
      const section = () => button(el, "original-delivery")!.textContent!;
      expect(section()).toContain("Full invoice delivered");
      expect(section()).not.toContain("Full invoice not delivered");
      expect(section()).not.toContain("Printing failed");
      expect(section()).not.toContain("The printer was deleted");
      expect(line(el)).toBe("Sent by email.");
      expect(button(el, "retry-receipt")).toBeNull();
      expect(button(el, "print-receipt")).toBeNull();
    },
  );

  it("leaves out the other-printer sentence once an email original completed after the fallback receipt original failed", async () => {
    const email = attempt({ id: "d2", medium: "email", status: "sent" });
    const { el } = await mountF1({
      deliveries: {
        current: email,
        originalCompleted: true,
        originalPrinterId: null,
        actions: noActions,
        history: [email, attempt({ id: null, medium: "receipt", status: "failed" })],
      },
      originalReceiptPrint: {
        status: "failed",
        jobId: "original",
        canRetry: true,
        fallback: { chosen: "Bar", printer: "Terrace" },
      },
    });
    expect(line(el)).toBe("Sent by email.");
    expect(button(el, "original-delivery")!.textContent).not.toContain("Terrace");
    expect(el.shadowRoot!.querySelector("[data-test=invoice-fallback]")).toBeNull();
  });

  it.each([
    [
      "an email original waits",
      { medium: "email", status: "queued" },
      { receiptInstead: { deliveryId: "d2" } },
    ],
    ["an email original is sending", { medium: "email", status: "sending" }, {}],
    ["an A4 original waits", { status: "queued" }, {}],
    ["an A4 original is sending", { status: "sending" }, {}],
  ] as const)(
    "offers no receipt retry, and leaves out its failure line, while %s after the receipt original failed",
    async (_name, over, actions) => {
      const current = attempt({ id: "d2", ...over });
      const { el } = await mountF1({
        deliveries: {
          current,
          originalCompleted: false,
          originalPrinterId: null,
          actions: { ...noActions, ...actions },
          history: [current, attempt({ id: null, medium: "receipt", status: "failed" })],
        },
        originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true },
      });
      const section = button(el, "original-delivery")!.textContent!;
      expect(section).toContain("Full invoice not delivered");
      expect(section).not.toContain("Printing failed");
      expect(button(el, "original-delivery")!.hasAttribute("data-warning")).toBe(false);
      expect(button(el, "retry-receipt")).toBeNull();
      expect(button(el, "print-receipt")).toBeNull();
      expect(button(el, "receipt-instead") !== null).toBe("receiptInstead" in actions);
    },
  );

  it("keeps the receipt original's failure line while that receipt waits for its automatic retry", async () => {
    const current = attempt({ id: null, medium: "receipt", status: "queued" });
    const { el } = await mountF1({
      deliveries: { current, originalCompleted: false, actions: noActions, history: [current] },
      originalReceiptPrint: { status: "failed", jobId: "original", canRetry: false },
    });
    const section = button(el, "original-delivery")!.textContent!;
    expect(section).toContain("Full invoice not delivered");
    expect(section).toContain("Printing failed. Automatic retry is pending.");
    expect(button(el, "retry-receipt")).toBeNull();
  });

  it("leaves out Full invoice not delivered while Make it a full invoice's line says it is on its way", async () => {
    const queued = attempt({ id: null, medium: "receipt", status: "queued" });
    const { el } = await mountF1({
      historical: true,
      historicalDelivery: true,
      deliveries: statusOf(queued),
      originalReceiptPrint: { status: "queued", jobId: "original", canRetry: false },
      fullInvoiceLine: "Full invoice F/2 for Example Guest is printing.",
    });
    const section = () => button(el, "original-delivery")!.textContent!;
    expect(section()).not.toContain("Full invoice not delivered");
    expect(section()).toContain("The original is waiting to print.");
    el.deliveries = statusOf(attempt({ id: null, medium: "receipt", status: "failed" }));
    await el.updateComplete;
    expect(section()).toContain("Full invoice not delivered");
    el.deliveries = statusOf(queued);
    el.fullInvoiceLine = "";
    await el.updateComplete;
    expect(section()).toContain("Full invoice not delivered");
  });

  it("draws Make it a full invoice's line as the delivery panel is drawn, ringed only for keyboard focus", async () => {
    const { el } = await mountF1({
      historical: true,
      historicalDelivery: true,
      deliveries: statusOf(attempt({ id: null, medium: "receipt", status: "queued" })),
      originalReceiptPrint: { status: "queued", jobId: "original", canRetry: false },
      fullInvoiceLine: "Full invoice F/2 for Example Guest is printing.",
    });
    const answer = el.shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-line]")!;
    const panel = getComputedStyle(button(el, "original-delivery")!);
    const drawn = getComputedStyle(answer);
    expect(drawn.borderTopWidth).not.toBe("0px");
    for (const name of [
      "borderTopStyle",
      "borderTopWidth",
      "borderTopColor",
      "borderRadius",
      "paddingTop",
      "paddingLeft",
      "color",
    ] as const)
      expect(drawn[name]).toBe(panel[name]);
    await el.focusFullInvoice();
    expect(el.shadowRoot!.activeElement).toBe(answer);
    expect(drawn.outlineStyle).toBe("none");
    answer.blur();
    await userEvent.tab();
    answer.focus({ focusVisible: true } as FocusOptions);
    expect(drawn.outlineStyle).not.toBe("none");
  });

  it("offers no receipt retry for an original on a printer this till no longer prints invoices on", async () => {
    const current = attempt({ medium: "receipt", status: "failed" });
    const original = { status: "failed", jobId: "original", canRetry: true } as const;
    const { el } = await mountF1({
      deliveries: { ...statusOf(current), originalPrinterId: "counter" },
      originalReceiptPrint: original,
    });
    expect(button(el, "retry-receipt")).not.toBeNull();
    el.originalReceiptPrint = { ...original, printerWithdrawn: true };
    await el.updateComplete;
    const section = button(el, "original-delivery")!.textContent!;
    expect(section).toContain(
      "Printing failed on a printer this device does not print invoices on.",
    );
    expect(section).not.toContain("Retry the original");
    expect(section).not.toContain("Automatic retry is pending");
    expect(button(el, "retry-receipt")).toBeNull();
  });

  it.each([
    ["an A4", {}],
    ["an email", { medium: "email" }],
  ] as const)(
    "leaves out the receipt's not-sent line while %s attempt is current",
    async (_name, over) => {
      const { el } = await mountF1({ deliveries: statusOf(attempt(over)) });
      expect(button(el, "original-delivery")!.textContent).not.toContain(
        "The original has not been sent to a printer.",
      );
      el.deliveries = statusOf(null);
      await el.updateComplete;
      expect(button(el, "original-delivery")!.textContent).toContain(
        "The original has not been sent to a printer.",
      );
    },
  );

  it.each([
    ["only an email was sent", { status: "not_queued" }, [], false],
    [
      "a print is queued beside the email",
      { status: "queued", jobId: "original", canRetry: false },
      [],
      true,
    ],
    [
      "a print and an email were both sent",
      { status: "done", jobId: "original", canRetry: false },
      [],
      true,
    ],
    [
      "an office print went before the email",
      { status: "not_queued" },
      [attempt({ id: "d0", status: "sent" })],
      true,
    ],
  ] as const)(
    "offers Check print status only for a print, when %s",
    async (_name, print, before, offered) => {
      const email = attempt({ medium: "email", status: "sent" });
      const { el } = await mountF1({
        deliveries: { ...statusOf(email), history: [email, ...before] },
        originalReceiptPrint: print,
      });
      expect(button(el, "original-delivery")).not.toBeNull();
      expect(button(el, "refresh-receipt") !== null).toBe(offered);
    },
  );

  it.each([
    ["the list holds nothing", {}, false],
    ["the list could not be read", { deliveriesReadFailed: true }, true],
    ["the print status could not be read", { originalReceiptReadFailed: true }, true],
    ["the list is not here yet", { deliveries: null }, true],
  ] satisfies [string, Partial<TillTicketView>, boolean][])(
    "decides on Check print status for a print never queued, when %s",
    async (_name, over, offered) => {
      const { el } = await mountF1({
        deliveries: statusOf(null),
        originalReceiptPrint: { status: "not_queued" },
        receiptCopiesOnly: true,
        ...over,
      });
      expect(button(el, "original-delivery")).not.toBeNull();
      expect(button(el, "refresh-receipt") !== null).toBe(offered);
    },
  );

  it("holds the receipt's own buttons while a delivery request is out", async () => {
    const { el } = await mountF1({
      deliveries: statusOf(attempt({ status: "failed" })),
      originalReceiptPrint: { status: "not_queued" },
    });
    expect(button(el, "print-receipt")!.hasAttribute("disabled")).toBe(false);
    expect(button(el, "refresh-receipt")!.hasAttribute("disabled")).toBe(false);
    el.deliveryBusy = true;
    await el.updateComplete;
    expect(button(el, "print-receipt")!.hasAttribute("disabled")).toBe(true);
    expect(button(el, "refresh-receipt")!.hasAttribute("disabled")).toBe(true);
    el.originalReceiptPrint = { status: "failed", jobId: "original", canRetry: true };
    await el.updateComplete;
    expect(button(el, "retry-receipt")!.hasAttribute("disabled")).toBe(true);
    el.originalReceiptPrint = { status: "done", jobId: "original", canRetry: false };
    await el.updateComplete;
    expect(button(el, "confirm-handover")!.hasAttribute("disabled")).toBe(true);
    el.deliveryBusy = false;
    await el.updateComplete;
    expect(button(el, "confirm-handover")!.hasAttribute("disabled")).toBe(false);
  });

  it("labels the A4 action a copy when the status offers a duplicate", async () => {
    const { el } = await mountF1({
      deliveries: statusOf(attempt({ status: "sent" }), {
        print: { ...a4Offer, designation: "duplicate" },
      }),
    });
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Print a copy on Office");
    setLocale("es-ES");
    el.requestUpdate();
    await el.updateComplete;
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Imprimir una copia en Office");
    el.deliveries = statusOf(null, { print: a4Offer });
    await el.updateComplete;
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Imprimir en Office");
  });

  it("names a receipt invoice printer on its print action, a copy included, in English and Spanish", async () => {
    const receiptOffer = {
      printers: [{ id: "r1", name: "Bar printer", kind: "receipt" as const }],
      designation: "original" as const,
    };
    const { el } = await mountF1({ deliveries: statusOf(null, { print: receiptOffer }) });
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Print on Bar printer");
    el.deliveries = statusOf(attempt({ medium: "receipt", status: "sent" }), {
      print: { ...receiptOffer, designation: "duplicate" },
    });
    await el.updateComplete;
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Print a copy on Bar printer");
    setLocale("es-ES");
    el.requestUpdate();
    await el.updateComplete;
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe(
      "Imprimir una copia en Bar printer",
    );
    el.deliveries = statusOf(null, { print: receiptOffer });
    await el.updateComplete;
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Imprimir en Bar printer");
  });

  it("names an A4 invoice printer on its print action", async () => {
    const { el } = await mountF1({ deliveries: statusOf(null, { print: a4Offer }) });
    expect(button(el, "print-invoice")!.textContent!.trim()).toBe("Print on Office");
    expect(button(el, "print-invoice")!.textContent).toContain("Office");
  });

  it("says why a delivery action was refused inside the section, apart from a failed read", async () => {
    const { el } = await mountF1({
      deliveries: statusOf(attempt({}), { receiptInstead: { deliveryId: "d1" } }),
      deliveryRefusal: { code: "invoice_delivery.active" },
      deliveriesReadFailed: true,
    });
    const section = button(el, "original-delivery")!;
    expect(button(el, "delivery-refused")!.closest(".form-message")).not.toBeNull();
    expect(section.querySelector("[data-test=delivery-refused]")!.textContent!.trim()).toBe(
      "This invoice is already waiting for delivery.",
    );
    expect(section.querySelector("[data-test=delivery-read-failed]")).not.toBeNull();
    expect(section.querySelector("[data-test=receipt-instead]")).not.toBeNull();
    el.deliveryRefusal = {};
    await el.updateComplete;
    expect(button(el, "delivery-refused")!.textContent!.trim()).toBe("Could not send the invoice.");
    el.deliveryRefusal = undefined;
    await el.updateComplete;
    expect(button(el, "delivery-refused")).toBeNull();
    expect(button(el, "delivery-read-failed")).not.toBeNull();
  });

  it("shows nothing new on a simplified invoice", async () => {
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result: { ...result, invoiceType: "F2" },
      originalReceiptAvailable: true,
      deliveries: statusOf(attempt({ status: "failed" }), {
        retryOriginal: { medium: "a4" },
        print: a4Offer,
        receiptInstead: { deliveryId: "d1" },
      }),
      deliveriesReadFailed: true,
      deliveryRefusal: { code: "invoice_delivery.active" },
    });
    for (const name of [
      "delivery-status",
      "delivery-read-failed",
      "delivery-refused",
      "print-invoice",
      "receipt-instead",
      "original-delivery",
    ])
      expect(button(el, name)).toBeNull();
    expect(button(el, "print-receipt")).not.toBeNull();
  });

  it("keeps a token's space between the section's buttons when they wrap on a phone", async () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    await page.viewport(390, 844);
    setLocale("es-ES");
    try {
      const { el } = await mountF1({
        deliveries: statusOf(attempt({}), { receiptInstead: { deliveryId: "d1" } }),
      });
      const section = button(el, "original-delivery")!;
      const space = tokenLength(section, "--wt-space-2");
      const first = button(el, "receipt-instead")!.getBoundingClientRect();
      const second = button(el, "refresh-receipt")!.getBoundingClientRect();
      expect(space).toBeGreaterThan(0);
      expect(second.top).toBeGreaterThanOrEqual(first.bottom);
      expect(second.top - first.bottom).toBeGreaterThanOrEqual(space);
    } finally {
      await page.viewport(width, height);
    }
  });

  describe("email (A231q C3b)", () => {
    const emailOffer = { designation: "original" as const };
    const label = (el: TillTicketView, name: string) => button(el, name)?.textContent?.trim();
    const dialog = (el: TillTicketView) => el.shadowRoot!.querySelector("wt-invoice-email-dialog");

    it("offers Send by email when the status offers email, and asks the app to open the form", async () => {
      const { el } = await mountF1({ deliveries: statusOf(null, { email: emailOffer }) });
      expect(label(el, "email-invoice")).toBe("Send by email");
      expect(button(el, "email-invoice")!.getAttribute("variant")).toBe("secondary");
      let opened = 0;
      el.addEventListener("email-invoice", () => opened++);
      button(el, "email-invoice")!.click();
      expect(opened).toBe(1);
      setLocale("es-ES");
      el.requestUpdate();
      await el.updateComplete;
      expect(label(el, "email-invoice")).toBe("Enviar por correo electrónico");
    });

    it("labels the email action a copy once the invoice was delivered", async () => {
      const { el } = await mountF1({
        deliveries: statusOf(attempt({ status: "sent" }), {
          email: { designation: "duplicate" },
        }),
      });
      expect(label(el, "email-invoice")).toBe("Send a copy by email");
      setLocale("es-ES");
      el.requestUpdate();
      await el.updateComplete;
      expect(label(el, "email-invoice")).toBe("Enviar una copia por correo electrónico");
    });

    it("offers to send an ended email again, by its attempt, and the email action to another address", async () => {
      const { el } = await mountF1({
        deliveries: statusOf(
          attempt({
            id: "d7",
            medium: "email",
            status: "failed",
            invoiceRecipientEmail: "guest@example.test",
          }),
          { retryOriginal: { medium: "email" }, email: emailOffer },
        ),
      });
      expect(line(el)).toBe("Not delivered.");
      expect(label(el, "delivery-email-address")).toBe("Last email address: guest@example.test");
      expect(label(el, "email-again")).toBe("Send the email again");
      expect(button(el, "email-again")!.getAttribute("variant")).toBe("secondary");
      expect(label(el, "email-invoice")).toBe("Send to another address");
      const retried: unknown[] = [];
      el.addEventListener("retry-email", (e) => retried.push((e as CustomEvent).detail));
      button(el, "email-again")!.click();
      expect(retried).toEqual([{ deliveryId: "d7" }]);
      setLocale("es-ES");
      el.requestUpdate();
      await el.updateComplete;
      expect(label(el, "email-again")).toBe("Volver a enviar el correo");
      expect(label(el, "email-invoice")).toBe("Enviar a otra dirección");
    });

    it("keeps Send to another address when the server offers no resend of a refused email", async () => {
      const { el } = await mountF1({
        deliveries: statusOf(attempt({ id: "d7", medium: "email", status: "failed" }), {
          retryOriginal: null,
          email: emailOffer,
        }),
      });
      expect(button(el, "email-again")).toBeNull();
      expect(label(el, "email-invoice")).toBe("Send to another address");
    });

    it("keeps Send to another address for an unknown email the server offers to send again", async () => {
      const { el } = await mountF1({
        deliveries: statusOf(attempt({ id: "d7", medium: "email", status: "unknown" }), {
          retryOriginal: { medium: "email" },
          email: emailOffer,
        }),
      });
      expect(label(el, "email-again")).toBe("Send the email again");
      expect(label(el, "email-invoice")).toBe("Send to another address");
    });

    it("labels a copy after a copy's email failed once the invoice was delivered", async () => {
      const { el } = await mountF1({
        deliveries: {
          ...statusOf(attempt({ medium: "email", status: "failed", designation: "duplicate" }), {
            email: { designation: "duplicate" },
          }),
          originalCompleted: true,
        },
      });
      expect(button(el, "email-again")).toBeNull();
      expect(label(el, "email-invoice")).toBe("Send a copy by email");
    });

    it.each([
      ["R1", true],
      ["R4", true],
      ["R5", false],
    ] as const)(
      "a past %s from Find a bill takes a full invoice's delivery: %s",
      async (invoiceType, delivered) => {
        const { el } = await mountF1(
          {
            historical: true,
            historicalDelivery: true,
            invoicePrintersEnabled: true,
            deliveries: statusOf(null, { email: emailOffer, print: a4Offer }),
          },
          { invoiceType, invoiceNumber: "R/1" },
        );
        const title = button(el, "original-delivery")?.querySelector("strong")?.textContent?.trim();
        expect(title).toBe(delivered ? "Invoice correction not delivered" : undefined);
        if (delivered) expect(label(el, "email-invoice")).toBe("Send by email");
        await userEvent.click(button(el, "reprint")!);
        const printers = el.shadowRoot!.querySelector<WtCombobox>("wt-combobox[name=printerId]");
        expect(
          printers?.options.some(
            (option) => option.label === "Office" && option.trailing === "A4",
          ) ?? false,
        ).toBe(delivered);
      },
    );

    it("a past R1 from Find a bill names its last email address and offers no Receipt before an original has gone out", async () => {
      const { el } = await mountF1(
        {
          historical: true,
          historicalDelivery: true,
          receiptCopiesOnly: true,
          invoicePrintersEnabled: true,
          originalReceiptPrint: { status: "failed", jobId: "job", canRetry: true },
          deliveries: statusOf(
            attempt({
              id: "d7",
              medium: "email",
              status: "failed",
              invoiceRecipientEmail: "guest@example.test",
            }),
            { retryOriginal: { medium: "email" }, email: emailOffer, print: a4Offer },
          ),
        },
        { invoiceType: "R1", invoiceNumber: "R/1" },
      );
      expect(label(el, "delivery-email-address")).toBe("Last email address: guest@example.test");
      await userEvent.click(button(el, "reprint")!);
      const printers = el.shadowRoot!.querySelector<WtCombobox>("wt-combobox[name=printerId]")!;
      expect(printers.options.map((option) => [option.label, option.trailing])).toEqual([
        ["Office", "A4"],
      ]);
    });

    it.each([
      [
        "F1",
        "en-GB",
        "Full invoice not delivered",
        "Full invoice may not have been delivered",
        "Full invoice delivered",
      ],
      [
        "F1",
        "es-ES",
        "Factura completa no entregada",
        "Puede que la factura completa no se haya entregado",
        "Factura completa entregada",
      ],
      [
        "R1",
        "en-GB",
        "Invoice correction not delivered",
        "Invoice correction may not have been delivered",
        "Invoice correction delivered",
      ],
      [
        "R1",
        "es-ES",
        "Corrección de factura no entregada",
        "Puede que la corrección de la factura no se haya entregado",
        "Corrección de factura entregada",
      ],
    ] as const)(
      "a past %s's delivery title names its kind of invoice in %s",
      async (invoiceType, locale, notDelivered, uncertain, delivered) => {
        setLocale(locale);
        const late = attempt({ id: "d1", medium: "a4", status: "unknown", lateSuccess: true });
        const { el } = await mountF1(
          { historical: true, historicalDelivery: true, deliveries: statusOf(null) },
          { invoiceType, invoiceNumber: "R/1" },
        );
        const title = () =>
          button(el, "original-delivery")?.querySelector("strong")?.textContent?.trim();
        expect(title()).toBe(notDelivered);
        el.deliveries = { ...statusOf(late), history: [late] };
        await el.updateComplete;
        expect(title()).toBe(uncertain);
        el.deliveries = statusOf(attempt({ status: "sent" }));
        await el.updateComplete;
        expect(title()).toBe(delivered);
      },
    );

    it.each([
      [
        "en-GB",
        "Cancellation invoice not delivered",
        "Cancellation invoice may not have been delivered",
        "Cancellation invoice delivered",
      ],
      [
        "es-ES",
        es["invoice.cancellation_not_delivered"],
        es["invoice.cancellation_may_not_be_delivered"],
        es["invoice.cancellation_delivered"],
      ],
    ] as const)(
      "a past corrective invoice that cancelled its invoice is titled a cancellation invoice in %s",
      async (locale, notDelivered, uncertain, delivered) => {
        setLocale(locale);
        const late = attempt({ id: "d1", medium: "a4", status: "unknown", lateSuccess: true });
        const { el } = await mountF1(
          { historical: true, historicalDelivery: true, deliveries: statusOf(null) },
          { invoiceType: "R1", invoiceNumber: "R/1", cancellation: true },
        );
        const title = () =>
          button(el, "original-delivery")?.querySelector("strong")?.textContent?.trim();
        expect(title()).toBe(notDelivered);
        el.deliveries = { ...statusOf(late), history: [late] };
        await el.updateComplete;
        expect(title()).toBe(uncertain);
        el.deliveries = statusOf(attempt({ status: "sent" }));
        await el.updateComplete;
        expect(title()).toBe(delivered);
      },
    );

    it.each([
      ["F1", "Full invoice may not have been delivered"],
      ["R1", "Invoice correction may not have been delivered"],
    ] as const)(
      "a past orderless %s whose original's outcome is unknown is titled as perhaps not delivered",
      async (invoiceType, uncertain) => {
        const { el } = await mountF1(
          {
            historical: true,
            historicalDelivery: true,
            receiptCopiesOnly: true,
            deliveries: statusOf(attempt({ medium: "a4", status: "unknown" })),
          },
          { invoiceType, invoiceNumber: "R/1" },
        );
        const title = button(el, "original-delivery")?.querySelector("strong")?.textContent?.trim();
        expect(title).toBe(uncertain);
      },
    );

    it.each(["F1", "R1"] as const)(
      "a past orderless %s whose status reads failed says it is trying again, as the till re-reads it by itself",
      async (invoiceType) => {
        const { el } = await mountF1(
          {
            historical: true,
            historicalDelivery: true,
            receiptCopiesOnly: true,
            originalReceiptPrint: undefined,
            originalReceiptReadFailed: true,
            deliveries: statusOf(attempt({ medium: "a4", status: "failed" })),
            deliveriesReadFailed: true,
          },
          { invoiceType, invoiceNumber: "R/1" },
        );
        expect(button(el, "delivery-read-failed")!.textContent!.trim()).toBe(
          "Could not check the invoice's delivery. Trying again…",
        );
        const section = button(el, "original-delivery")!.textContent!;
        expect(section).toContain("Could not check the original print status. Trying again…");
        expect(section).not.toContain("Check again.");
      },
    );

    const neverPrinted = { status: "not_queued" } as const;
    const failed = { status: "failed", jobId: "job", canRetry: true } as const;
    it.each([
      ["R1", "never printed", "offers a", neverPrinted],
      ["R1", "printed on a withdrawn printer", "offers a", { ...failed, printerWithdrawn: true }],
      [
        "R1",
        "printed on a deleted printer",
        "offers a",
        { ...failed, canRetry: false, failureCode: "printer.deleted" },
      ],
      ["R1", "waiting to retry by itself", "offers no", { ...failed, canRetry: false }],
      ["R4", "never printed", "offers a", neverPrinted],
      ["F1", "never printed", "offers no", neverPrinted],
    ] as const)(
      "a past orderless %s %s, with no invoice printer or email, %s receipt original",
      async (invoiceType, _, offers, originalReceiptPrint) => {
        const printAgain = vi.fn<NonNullable<TillTicketView["printAgain"]>>();
        printAgain.mockResolvedValue(undefined);
        const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
        const { el } = await mountF1(
          {
            historical: true,
            historicalDelivery: true,
            receiptCopiesOnly: true,
            invoicePrintersEnabled: true,
            originalReceiptPrint,
            receiptEquipment: roleOf("receipt", bar, [bar]),
            deliveries: statusOf(attempt({ medium: "receipt", status: "failed" })),
            printAgain,
          },
          { invoiceType, invoiceNumber: "R/1" },
        );
        await userEvent.click(button(el, "reprint")!);
        const print = el.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!;
        if (offers === "offers no") {
          expect(el.shadowRoot!.querySelector("wt-combobox[name=printerId]")).toBeNull();
          expect(print.hasAttribute("disabled")).toBe(true);
          return;
        }
        expect(print.textContent!.trim()).toBe("Print on Bar");
        await userEvent.click(print);
        await vi.waitFor(() =>
          expect(printAgain).toHaveBeenCalledExactlyOnceWith(
            { printerId: "bar", whole: false },
            true,
          ),
        );
      },
    );

    describe("an earlier attempt that was delivered after all", () => {
      const FACT = "A delivery attempt succeeded after all.";
      const CHECK = "It may already have been delivered.";
      const fact = (el: TillTicketView) => button(el, "delivery-late-success");
      const check = (el: TillTicketView) => button(el, "delivery-late-check");
      const words = (line: HTMLElement | null) => line?.textContent?.trim();
      const delivered = attempt({ id: "d1", medium: "a4", status: "unknown", lateSuccess: true });
      const failedAgain = attempt({ id: "d2", medium: "email", status: "failed" });
      const behind = (
        current: InvoiceDeliveryAttempt,
        earlier: InvoiceDeliveryAttempt = delivered,
      ): InvoiceDeliveryStatus => ({ ...statusOf(current), history: [current, earlier] });

      it("says so beneath a newer failure, which keeps its send-again action", async () => {
        const { el } = await mountF1({
          deliveries: {
            ...behind(failedAgain),
            actions: { ...noActions, retryOriginal: { medium: "email" }, email: emailOffer },
          },
        });
        expect(line(el)).toBe("May not have been delivered.");
        expect(words(fact(el))).toBe(FACT);
        expect(fact(el)!.getAttribute("role")).toBe("status");
        expect(fact(el)!.previousElementSibling).toBe(button(el, "delivery-status"));
        expect(words(check(el))).toBe(CHECK);
        expect(check(el)!.getAttribute("role")).toBe("status");
        expect(check(el)!.previousElementSibling).toBe(fact(el));
        expect(label(el, "email-again")).toBe("Send the email again");
        expect(label(el, "email-invoice")).toBe("Send to another address");
      });

      describe("while the original is not recorded as delivered", () => {
        const heading = (el: TillTicketView) =>
          button(el, "original-delivery")!.querySelector("strong")!.textContent!.trim();

        it.each(["failed", "unknown"] as const)(
          "says it may not have arrived when the newest attempt is %s",
          async (status) => {
            const { el } = await mountF1({
              deliveries: behind(attempt({ id: "d2", medium: "email", status })),
            });
            expect(heading(el)).toBe("Full invoice may not have been delivered");
            expect(line(el)).toBe("May not have been delivered.");
            expect(button(el, "original-delivery")!.textContent).not.toContain("Not delivered.");
          },
        );

        it("says it in Spanish", async () => {
          setLocale("es-ES");
          const { el } = await mountF1({ deliveries: behind(failedAgain) });
          expect(heading(el)).toBe("Puede que la factura completa no se haya entregado");
          expect(line(el)).toBe("Puede que no se haya entregado.");
        });

        it.each([
          ["queued", "Sending the invoice."],
          ["sending", "Sending the invoice."],
        ] as const)(
          "heads a newer %s attempt the same way, which keeps its own line",
          async (status, own) => {
            const { el } = await mountF1({
              deliveries: behind(attempt({ id: "d2", medium: "email", status })),
            });
            expect(heading(el)).toBe("Full invoice may not have been delivered");
            expect(line(el)).toBe(own);
          },
        );

        it("keeps the possible earlier delivery visible when printing failed", async () => {
          const { el } = await mountF1({
            deliveries: behind(attempt({ id: "d2", medium: "receipt", status: "failed" })),
            originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true },
          });
          const section = button(el, "original-delivery")!.textContent!;
          expect(section).toContain(
            "Printing failed, but the invoice may already have been delivered.",
          );
          expect(section).not.toContain("Retry the original.");
          setLocale("es-ES");
          el.requestUpdate();
          await el.updateComplete;
          expect(button(el, "original-delivery")!.textContent).toContain(
            "La impresión falló, pero puede que la factura ya se haya entregado.",
          );
        });

        it("keeps today's words when no attempt was delivered late", async () => {
          const { el } = await mountF1({
            deliveries: behind(failedAgain, { ...delivered, lateSuccess: false }),
          });
          expect(heading(el)).toBe("Full invoice not delivered");
          expect(line(el)).toBe("Not delivered.");
        });

        it("keeps today's receipt failure line when no attempt was delivered late", async () => {
          const { el } = await mountF1({
            deliveries: behind(attempt({ id: "d2", medium: "receipt", status: "failed" }), {
              ...delivered,
              lateSuccess: false,
            }),
            originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true },
          });
          expect(button(el, "original-delivery")!.textContent).toContain("Printing failed.");
        });

        it("warns of nothing once the original was delivered", async () => {
          const copy = attempt({
            id: "d3",
            medium: "email",
            designation: "duplicate",
            status: "failed",
          });
          const original = attempt({ id: "d2", medium: "email", status: "sent" });
          const { el } = await mountF1({
            deliveries: {
              ...statusOf(copy),
              originalCompleted: true,
              history: [copy, original, delivered],
            },
          });
          expect(heading(el)).toBe("Full invoice delivered");
          expect(line(el)).toBe("Not delivered.");
        });
      });

      it.each([
        ["failed", true],
        ["unknown", true],
        ["queued", false],
        ["sending", false],
        ["sent", false],
      ] as const)("behind a newer %s attempt, asks for a check: %s", async (status, asks) => {
        const current = attempt({ id: "d2", medium: "email", status });
        const { el } = await mountF1({ deliveries: behind(current) });
        expect(words(fact(el))).toBe(FACT);
        expect(words(check(el))).toBe(asks ? CHECK : undefined);
      });

      describe("behind a newer queued attempt, with a receipt offered instead", () => {
        const offering = (medium: InvoiceDeliveryAttempt["medium"]): InvoiceDeliveryStatus => ({
          ...behind(attempt({ id: "d2", medium, status: "queued" })),
          actions: { ...noActions, receiptInstead: { deliveryId: "d2" } },
        });

        it.each(["email", "a4"] as const)("asks for a check (%s)", async (medium) => {
          const { el } = await mountF1({ deliveries: offering(medium) });
          expect(button(el, "receipt-instead")).not.toBeNull();
          expect(words(fact(el))).toBe(FACT);
          expect(words(check(el))).toBe(CHECK);
        });

        for (const language of ["en-GB", "es-ES"] as const)
          it(`offers nothing, and asks for no check, for an orderless sale with no receipt printer to name (${language})`, async () => {
            setLocale(language);
            const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
            const { el } = await mountF1({
              deliveries: offering("a4"),
              receiptCopiesOnly: true,
              receiptEquipment: roleOf("receipt", null, [bar]),
            });
            expect(button(el, "receipt-instead")).toBeNull();
            expect(text(el)).not.toContain(
              uiText("invoice.receipt_instead_on").replace(
                "{printer}",
                uiText("equipment.none_printer"),
              ),
            );
            expect(words(fact(el))).toBe(uiText("invoice.delivery_late_success"));
            expect(check(el)).toBeNull();
            el.receiptEquipment = roleOf("receipt", bar, [bar]);
            await el.updateComplete;
            expect(words(button(el, "receipt-instead"))).toBe(
              uiText("invoice.receipt_instead_on").replace("{printer}", "Bar"),
            );
            expect(words(check(el))).toBe(uiText("invoice.delivery_late_check"));
          });

        it("asks for none on a till that cannot print receipts", async () => {
          const { el } = await mountF1({ deliveries: offering("a4"), canPrintReceipt: false });
          expect(button(el, "receipt-instead")).toBeNull();
          expect(words(fact(el))).toBe(FACT);
          expect(check(el)).toBeNull();
        });
      });

      it("asks for no check when a copy failed after the original was delivered", async () => {
        const copy = attempt({
          id: "d3",
          medium: "email",
          designation: "duplicate",
          status: "failed",
        });
        const original = attempt({ id: "d2", medium: "email", status: "sent" });
        const { el } = await mountF1({
          deliveries: {
            ...statusOf(copy),
            originalCompleted: true,
            history: [copy, original, delivered],
          },
        });
        expect(words(fact(el))).toBe(FACT);
        expect(check(el)).toBeNull();
      });

      it("gives the same two lines behind a newer A4 failure", async () => {
        const { el } = await mountF1({
          deliveries: behind(attempt({ id: "d2", medium: "a4", status: "failed" })),
        });
        expect(words(fact(el))).toBe(FACT);
        expect(words(check(el))).toBe(CHECK);
      });

      it("says both lines in Spanish", async () => {
        setLocale("es-ES");
        const { el } = await mountF1({ deliveries: behind(failedAgain) });
        expect(words(fact(el))).toBe("Un intento de entrega se completó al final.");
        expect(words(check(el))).toBe("Puede que ya se haya entregado.");
      });

      it("says nothing when no attempt was delivered late", async () => {
        const { el } = await mountF1({
          deliveries: behind(failedAgain, { ...delivered, lateSuccess: false }),
        });
        expect(line(el)).toBe("Not delivered.");
        expect(fact(el)).toBeNull();
        expect(check(el)).toBeNull();
      });

      it("says both for a late receipt alone, which has no delivery words of its own", async () => {
        const receipt = attempt({ medium: "receipt", status: "unknown", lateSuccess: true });
        const { el } = await mountF1({
          deliveries: statusOf(receipt),
          originalReceiptPrint: {
            status: "failed",
            jobId: "original",
            canRetry: false,
            failureCode: "printer.deleted",
          },
        });
        expect(button(el, "delivery-status")).toBeNull();
        expect(words(fact(el))).toBe(FACT);
        expect(words(check(el))).toBe(CHECK);
        expect(check(el)!.previousElementSibling).toBe(fact(el));
      });

      // The server counts a printed receipt as a completed original, so a confirmed handover beside
      // `originalCompleted: false` is a delivery status read before the receipt finished.
      it("asks for no check under a confirmed customer handover", async () => {
        const printed = { status: "done", jobId: "original", canRetry: false } as const;
        const { el } = await mountF1({
          deliveries: behind(failedAgain),
          originalReceiptPrint: printed,
        });
        expect(words(check(el))).toBe(CHECK);
        el.originalReceiptPrint = {
          ...printed,
          handover: { personId: "staff", confirmedAt: "2026-08-05T12:40:00.000Z" },
        };
        await el.updateComplete;
        expect(button(el, "original-delivery")!.textContent).toContain(
          "Customer handover confirmed",
        );
        expect(words(fact(el))).toBe(FACT);
        expect(check(el)).toBeNull();
      });

      describe("under a confirmed customer handover", () => {
        const handedOver = {
          status: "done",
          jobId: "original",
          canRetry: false,
          handover: { personId: "staff", confirmedAt: "2026-08-05T12:40:00.000Z" },
        } as const;

        it.each(["failed", "unknown"] as const)(
          "drops the doubt about a %s attempt, keeping the fact",
          async (status) => {
            const { el } = await mountF1({
              deliveries: behind(
                attempt({
                  id: "d2",
                  medium: "email",
                  status,
                  invoiceRecipientEmail: "guest@example.test",
                }),
              ),
              originalReceiptPrint: handedOver,
            });
            const section = button(el, "original-delivery")!.textContent!;
            expect(section).toContain("Customer handover confirmed");
            expect(button(el, "delivery-status")).toBeNull();
            expect(label(el, "delivery-email-address")).toBe(
              "Last email address: guest@example.test",
            );
            expect(section).not.toContain("Not delivered.");
            expect(words(fact(el))).toBe(FACT);
          },
        );

        it("keeps saying a held page may still print", async () => {
          const held = attempt({
            id: "d2",
            medium: "a4",
            status: "unknown",
            printerHold: "paper_jam",
          });
          const { el } = await mountF1({
            deliveries: behind(held),
            originalReceiptPrint: handedOver,
          });
          expect(line(el)).toBe("It may still print.");
        });

        it("keeps a failure's words when nothing was delivered late", async () => {
          const { el } = await mountF1({
            deliveries: behind(failedAgain, { ...delivered, lateSuccess: false }),
            originalReceiptPrint: handedOver,
          });
          expect(line(el)).toBe("Not delivered.");
        });
      });
    });

    it("offers no email again when the retry offered is on paper", async () => {
      const { el } = await mountF1({
        deliveries: statusOf(attempt({ status: "failed" }), {
          retryOriginal: { medium: "a4" },
          print: a4Offer,
        }),
      });
      for (const name of ["email-again", "email-invoice"]) expect(button(el, name)).toBeNull();
    });

    it("offers paper instead of a waiting email, as for a waiting A4", async () => {
      const { el } = await mountF1({
        deliveries: statusOf(attempt({ medium: "email", status: "queued" }), {
          receiptInstead: { deliveryId: "d1" },
        }),
      });
      expect(line(el)).toBe("Sending the invoice.");
      expect(button(el, "receipt-instead")).not.toBeNull();
      expect(button(el, "email-invoice")).toBeNull();
    });

    it("draws no email action on a device without the print-receipt action", async () => {
      const { el } = await mountF1({
        canPrintReceipt: false,
        emailOpen: true,
        deliveries: statusOf(attempt({ medium: "email", status: "failed" }), {
          retryOriginal: { medium: "email" },
          email: emailOffer,
        }),
      });
      for (const name of ["email-again", "email-invoice"]) expect(button(el, name)).toBeNull();
      expect(dialog(el)).toBeNull();
    });

    it.each(["deliveryBusy", "originalReceiptBusy"] as const)(
      "holds both email actions while a request is out (%s), keeping their colour",
      async (busy) => {
        const { el } = await mountF1({
          deliveries: statusOf(attempt({ medium: "email", status: "unknown" }), {
            retryOriginal: { medium: "email" },
            email: emailOffer,
          }),
        });
        for (const name of ["email-again", "email-invoice"])
          expect(button(el, name)!.hasAttribute("disabled")).toBe(false);
        el[busy] = true;
        await el.updateComplete;
        for (const name of ["email-again", "email-invoice"]) {
          expect(button(el, name)!.hasAttribute("disabled")).toBe(true);
          expect(button(el, name)!.getAttribute("variant")).toBe("secondary");
        }
      },
    );

    it("explains email delivery only for the original ticket", async () => {
      const { el } = await mountF1(
        { emailOpen: true, deliveries: statusOf(null, { email: emailOffer }) },
        { invoiceType: "F2" },
      );
      const note = page.getByText(
        "We'll email your receipt to this address. You can ask for a paper copy at any time.",
      );
      await expect.element(note).toBeVisible();
      el.deliveries = statusOf(attempt({ status: "sent" }), {
        email: { designation: "duplicate" },
      });
      await el.updateComplete;
      expect(dialog(el)!.labels.heading).toBe(uiText("invoice.email_copy"));
      await expect.element(note).not.toBeInTheDocument();
    });

    it("shows the address form while the app has it open, headed as the offer reads", async () => {
      const { el } = await mountF1({ deliveries: statusOf(null, { email: emailOffer }) });
      expect(dialog(el)).toBeNull();
      el.emailOpen = true;
      await el.updateComplete;
      expect(dialog(el)!.labels.heading).toBe(uiText("invoice.email_send"));
      expect(dialog(el)!.labels.note).toBeUndefined();
      expect(dialog(el)!.closest("[role=status]")).toBeNull();
      el.deliveries = statusOf(attempt({ status: "sent" }), {
        email: { designation: "duplicate" },
      });
      el.deliveryBusy = true;
      el.emailRefusal = { code: "invoice_delivery.active" };
      await el.updateComplete;
      expect(dialog(el)!.labels.heading).toBe(uiText("invoice.email_copy"));
      expect(dialog(el)!.busy).toBe(true);
      expect(dialog(el)!.refusal?.message).toBe(codeMessage("invoice_delivery.active"));
      el.emailOpen = false;
      await el.updateComplete;
      expect(dialog(el)).toBeNull();
    });

    it("keeps the email status when no address was returned", async () => {
      const { el } = await mountF1({
        deliveries: statusOf(attempt({ medium: "email", status: "sent" }), {
          email: { designation: "duplicate" },
        }),
      });
      expect(line(el)).toBe("Sent by email.");
      expect(text(el)).not.toContain("@");
    });

    it.each([
      ["F1", true, "failed", "Last email address: guest@example.test · Not delivered."],
      ["F1", true, "sent", "Last email address: guest@example.test · Sent by email."],
      ["F1", false, "sent", null],
      ["F2", true, "sent", null],
    ] as const)(
      "shows the last email address and outcome after printing for %s with print capability %s and email status %s",
      async (invoiceType, canPrintReceipt, status, expected) => {
        const printed = attempt({ medium: "a4", status: "sent" });
        const lastEmail = {
          ...attempt({ id: "d2", medium: "email", status }),
          invoiceRecipientEmail: "guest@example.test",
        };
        const olderEmail = { ...lastEmail, id: "d3", invoiceRecipientEmail: "older@example.test" };
        const { el } = await mountF1(
          {
            canPrintReceipt,
            historicalDelivery: true,
            deliveries: { ...statusOf(printed), history: [printed, lastEmail, olderEmail] },
          },
          { invoiceType },
        );
        expect(button(el, "original-delivery")).not.toBeNull();
        expect(label(el, "delivery-email-address")?.replace(/\s+/g, " ") ?? null).toBe(expected);
        expect(text(el)).not.toContain(olderEmail.invoiceRecipientEmail);
      },
    );
  });
});

describe("A790 recorded document then printer", () => {
  const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
  const office = equipmentItem("office", "Office", { kind: "a4" });
  const mountChoice = (props: Record<string, unknown> = {}, invoiceType: "F1" | "F2" = "F1") =>
    mountWidget<TillTicketView>("till-ticket-view", {
      result: { ...result, invoiceType },
      invoicePrintersEnabled: true,
      originalReceiptPrint: { status: "not_queued" },
      originalReceiptAvailable: true,
      receiptEquipment: { ...roleOf("receipt", bar, [bar]), default: bar },
      invoiceEquipment: roleOf("invoice", office, [office]),
      ...props,
    });
  const part = (el: TillTicketView, key: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${key}]`);
  const press = async (el: TillTicketView, key: string) => {
    const control = part(el, key);
    expect(control, key).not.toBeNull();
    await userEvent.click(control!);
    await el.updateComplete;
  };

  it("lists the receipt printers with the default first, then the others by name", async () => {
    setLocale("es-ES");
    const [kitchen, zeta, beta, alley] = ["Kitchen", "Zeta", "beta", "Alley"].map((name) =>
      equipmentItem(name, name, { kind: "receipt" }),
    );
    const { el } = await mountChoice({
      receiptEquipment: {
        ...roleOf("receipt", null, [kitchen!, zeta!, beta!, alley!]),
        default: zeta!,
      },
    });
    await press(el, "document-print-toggle");
    await press(el, "document-receipt");
    const picker = el.shadowRoot!.querySelector<WtCombobox>("wt-combobox[name=receiptPrinterId]")!;
    const paper = printerDetailWords("es-ES").receipt;
    expect(await shownOptions(picker)).toEqual([
      "Heredar: Ninguna",
      ...["Zeta", "Alley", "beta", "Kitchen"].map((name) => `${name} ${paper}`),
    ]);
    expect(picker.options.slice(1).map((option) => [option.label, option.trailing])).toEqual(
      ["Zeta", "Alley", "beta", "Kitchen"].map((name) => [name, paper]),
    );
  });

  const englishDetail = { receipt: "receipt paper", busy: "busy", switchedOff: "switched off" };
  const receiptRows = (words: typeof englishDetail) => [
    { value: "bar", label: "Bar", trailing: words.receipt },
    { value: "patio", label: "Patio", trailing: `${words.receipt} · ${words.busy}` },
    {
      value: "old",
      label: "Old bar",
      trailing: `${words.receipt} · ${words.switchedOff}`,
      fixed: true,
    },
  ];

  it.each([
    ["en-GB", englishDetail, printerDetailWords("es-ES")],
    ["es-ES", printerDetailWords("es-ES"), englishDetail],
  ])(
    "names each paid-bill receipt printer plainly, its paper and state in grey (%s)",
    async (locale, words, otherWords) => {
      setLocale(locale);
      const holder = { deviceId: "d2", deviceName: "Till 2", personName: null };
      const patio = equipmentItem("patio", "Patio", {
        kind: "receipt",
        portable: true,
        heldBy: holder,
      });
      const old = equipmentItem("old", "Old bar", { kind: "receipt", available: false });
      const { el } = await mountChoice({ receiptEquipment: roleOf("receipt", old, [bar, patio]) });
      await press(el, "document-print-toggle");
      await press(el, "document-receipt");
      const picker = el.shadowRoot!.querySelector<WtCombobox>(
        "wt-combobox[name=receiptPrinterId]",
      )!;
      const shown = picker.options.slice(1);
      expect(shown).toEqual(receiptRows(words));
      const other = receiptRows(otherWords);
      shown.forEach((row, index) => expect(row.trailing).not.toBe(other[index]!.trailing));
    },
  );

  it("opens F1 document choices without printing, then Receipt's named destination and Back", async () => {
    const { el } = await mountChoice();
    const actions: string[] = [];
    for (const type of ["print-receipt", "reprint", "print-invoice"])
      el.addEventListener(type, () => actions.push(type));
    expect(part(el, "print-receipt")).toBeNull();
    expect(part(el, "print-invoice")).toBeNull();
    await press(el, "document-print-toggle");
    expect(part(el, "document-receipt")).not.toBeNull();
    expect(part(el, "document-invoice")).not.toBeNull();
    await press(el, "document-receipt");
    expect(el.shadowRoot!.querySelector("wt-combobox")!.name).toBe("receiptPrinterId");
    expect(part(el, "print-receipt")!.textContent!.trim()).toBe("Print on Bar");
    await press(el, "document-back");
    expect(part(el, "print-receipt")).toBeNull();
    expect(actions).toEqual([]);
    await press(el, "document-receipt");
    await press(el, "print-receipt");
    expect(actions).toEqual(["print-receipt"]);
  });

  it.each([
    ["not_queued", "print-receipt"],
    ["done", "reprint"],
    ["queued", "reprint"],
    ["printing", "reprint"],
  ] as const)("a later F2 receipt follows its server history: %s", async (status, action) => {
    const printAgain = vi.fn<NonNullable<TillTicketView["printAgain"]>>();
    printAgain.mockResolvedValue(undefined);
    const { el } = await mountChoice(
      {
        historical: true,
        historicalDelivery: true,
        originalReceiptAvailable: false,
        originalReceiptPrint:
          status === "not_queued" ? { status } : { status, jobId: "original", canRetry: false },
        printAgain,
      },
      "F2",
    );
    await press(el, "reprint");
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!);
    await vi.waitFor(() => expect(printAgain).toHaveBeenCalledOnce());
    expect(printAgain.mock.calls[0]![1]).toBe(action === "print-receipt");
  });

  it("lets a later F2 receipt retry a failed print-status read", async () => {
    const { el } = await mountChoice(
      {
        historical: true,
        historicalDelivery: true,
        originalReceiptPrint: undefined,
        originalReceiptReadFailed: true,
      },
      "F2",
    );
    expect(part(el, "refresh-receipt")).toBeNull();
    const checked = vi.fn();
    el.addEventListener("refresh-receipt", checked);
    part(el, "original-delivery")!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    expect(checked).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ detail: "read-only" }),
    );
  });

  it("keeps copies for a past F2 receipt with no order status", async () => {
    const printAgain = vi.fn<NonNullable<TillTicketView["printAgain"]>>();
    printAgain.mockResolvedValue(undefined);
    const { el } = await mountChoice({
      historical: true,
      historicalDelivery: false,
      result: { ...result, invoiceType: "F2" },
      originalReceiptPrint: undefined,
      originalReceiptAvailable: false,
      printAgain,
    });
    await press(el, "reprint");
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!);
    await vi.waitFor(() => expect(printAgain).toHaveBeenCalledOnce());
    expect(printAgain.mock.calls[0]![1]).toBe(false);
  });

  it("opens F2 directly at its Receipt printer and explicitly confirms a copy", async () => {
    const { el } = await mountChoice(
      {
        originalReceiptAvailable: false,
        originalReceiptPrint: { status: "done", jobId: "original", canRetry: false },
      },
      "F2",
    );
    const copies: Event[] = [];
    el.addEventListener("reprint", (event) => copies.push(event));
    await press(el, "document-print-toggle");
    expect(part(el, "document-invoice")).toBeNull();
    expect(part(el, "reprint")!.textContent!.trim()).toBe("Print a copy on Bar");
    await press(el, "reprint");
    expect(copies).toHaveLength(1);
  });

  it.each([
    ["not queued", { status: "not_queued" }, null, "print-receipt"],
    ["done receipt", { status: "done", jobId: "j", canRetry: false }, null, "reprint"],
    ["queued", { status: "queued", jobId: "j", canRetry: false }, null, null],
    ["failed", { status: "failed", jobId: "j", canRetry: true }, null, null],
    ["unresolved", undefined, null, null],
    ["completed email", { status: "not_queued" }, { originalCompleted: true }, "reprint"],
    ["active invoice", { status: "not_queued" }, { current: { status: "sending" } }, null],
  ])(
    "Receipt availability follows %s",
    async (_name, originalReceiptPrint, deliveries, expected) => {
      const { el } = await mountChoice({
        originalReceiptPrint,
        deliveries:
          deliveries === null
            ? null
            : {
                current: null,
                originalCompleted: false,
                originalPrinterId: null,
                history: [],
                actions: { print: null, retryOriginal: null, receiptInstead: null, email: null },
                ...deliveries,
              },
      });
      await press(el, "document-print-toggle");
      await press(el, "document-receipt");
      expect(part(el, "print-receipt") !== null).toBe(expected === "print-receipt");
      expect(part(el, "reprint") !== null).toBe(expected === "reprint");
      if (_name === "failed") expect(part(el, "retry-receipt")).not.toBeNull();
    },
  );

  it.each(["receipt", "invoice"] as const)(
    "names a free belt printer under Inherit for %s",
    async (role) => {
      const belt = { ...bar, portable: true };
      const { el } = await mountChoice({
        [role + "Equipment"]: {
          ...roleOf(role, null, [belt]),
          default: belt,
          resolved: role === "invoice" ? belt : null,
        },
      });
      await press(el, "document-print-toggle");
      await press(el, "document-" + role);
      if (role === "receipt") expect(noPrinter(el)).toBe("Free to choose");
      const field = el.shadowRoot!.querySelector("wt-combobox")!;
      expect(field.options[0]).toEqual({
        value: "",
        inherited: true,
        label: "Inherit: Bar",
        valueLabel: "Bar",
        trailing: "receipt paper",
      });
      if (role === "receipt") {
        const changes: unknown[] = [];
        el.addEventListener("equipment-change", (event) =>
          changes.push((event as CustomEvent).detail),
        );
        await userEvent.click(field.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
        await field.updateComplete;
        await userEvent.click(field.shadowRoot!.querySelector<HTMLElement>('[role="option"]')!);
        expect(changes).toEqual([{ role, selection: "default", via: "list" }]);
        expect(part(el, "invoice-printer-toggle")!.textContent!.trim().replace(/\s+/g, " ")).toBe(
          "Receipt printer: None",
        );
      }
    },
  );

  it.each([{ deviceId: "elsewhere", deviceName: "Patio till", personName: null }])(
    "shows None when another device holds the profile’s portable printer (%o)",
    async (heldBy) => {
      const held = { ...bar, portable: true, heldBy };
      const { el } = await mountChoice(
        {
          receiptEquipment: { ...roleOf("receipt", null, [held]), default: held },
        },
        "F2",
      );
      await press(el, "document-print-toggle");
      const field = el.shadowRoot!.querySelector("wt-combobox")!;
      expect(field.options[0]).toEqual({
        value: "",
        label: "Inherit: None",
        valueLabel: "None",
        inherited: true,
      });
      expect(field.inheritedSuffix).toBe("inherited");
    },
  );

  it("keeps a missing explicit selection unresolved and offers Refresh instead of choosing the only printer", async () => {
    const { el } = await mountChoice(
      {
        receiptEquipment: {
          ...roleOf("receipt", null, [bar]),
          selection: "item",
          chosenId: "removed",
          default: bar,
        },
      },
      "F2",
    );
    await press(el, "document-print-toggle");
    expect(part(el, "print-receipt")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-combobox")!.value).toBe("removed");
    expect(part(el, "invoice-printer-refresh")).not.toBeNull();
    el.receiptEquipment = roleOf("receipt", null, []);
    el.invoicePrinterReadFailed = true;
    await el.updateComplete;
    expect(part(el, "print-receipt")).toBeNull();
    expect(part(el, "document-back")).not.toBeNull();
  });

  const noPrinter = (el: TillTicketView) => part(el, "receipt-no-printer")?.textContent?.trim();
  const done: OriginalReceiptPrint = { status: "done", jobId: "original", canRetry: false };

  const positions = (el: TillTicketView) =>
    [
      part(el, "document-back")!,
      part(el, "open-drawer")!,
      el.shadowRoot!.querySelector(".new-sale")!,
    ].map((button) => button.getBoundingClientRect().top);

  for (const role of ["receipt", "invoice"] as const)
    it.each([390, 1120])(
      `keeps Back, Open drawer and New sale still for each ${role} printer result at %i px`,
      async (width) => {
        const previous = [innerWidth, innerHeight] as const;
        await page.viewport(width, 844);
        try {
          const field = `${role}Equipment` as const;
          const { el } = await mountChoice(
            {
              originalReceiptPrint: done,
              originalReceiptAvailable: false,
              [field]: undefined,
              invoicePrinterLoading: true,
            },
            role === "receipt" ? "F2" : "F1",
          );
          await press(el, "document-print-toggle");
          if (role === "invoice") await press(el, "document-invoice");
          const area = el.shadowRoot!.querySelector(".printer-options")!;
          const toggle = part(el, "invoice-printer-toggle")!.getBoundingClientRect();
          expect(toggle.top - area.getBoundingClientRect().top).toBeGreaterThanOrEqual(4);
          expect(toggle.left).toBe(part(el, "document-back")!.getBoundingClientRect().left);
          expect.soft(document.documentElement.scrollWidth).toBe(width);
          await document.fonts.ready;
          const short = role === "receipt" ? bar : office;
          const long = { ...short, name: "Dining room beside the entrance to the garden terrace" };
          for (const open of [true, false]) {
            if (!open) await press(el, "invoice-printer-toggle");
            const before = positions(el);
            for (const [name, printer, choices] of [
              ["ready", short, [short]],
              ["save failed", long, [long]],
              ["wrapped", long, [long]],
              ["unselected", null, [short]],
              ["off", { ...short, available: false }, []],
              ["wrapped message", { ...long, available: false }, []],
              ["missing", null, []],
              ["failed", null, []],
            ] as const) {
              el[field] = name === "failed" ? undefined : roleOf(role, printer, [...choices]);
              el.invoicePrinterError = name === "save failed" ? "Could not save" : "";
              el.invoicePrinterLoading = false;
              el.invoicePrinterReadFailed = name === "failed";
              await el.updateComplete;
              expect.soft(positions(el), name).toEqual(before);
              expect.soft(area.scrollHeight, name).toBe(area.clientHeight);
            }
            el[field] = undefined;
            el.invoicePrinterLoading = true;
            el.invoicePrinterReadFailed = false;
            await el.updateComplete;
          }
          el[field] = roleOf(role, { ...long, name: long.name.repeat(12) }, []);
          el.invoicePrinterLoading = false;
          await el.updateComplete;
          area.scrollTop = area.scrollHeight;
          expect(area.scrollTop).toBeGreaterThan(0);
        } finally {
          await page.viewport(...previous);
        }
      },
    );

  it("keeps actions still while refreshing an empty receipt printer list", async () => {
    const { el } = await mountChoice(
      {
        originalReceiptPrint: done,
        receiptEquipment: roleOf("receipt", null, []),
      },
      "F2",
    );
    await press(el, "document-print-toggle");
    const before = positions(el);
    el.invoicePrinterLoading = true;
    await el.updateComplete;
    expect(positions(el)).toEqual(before);
    el.invoicePrinterLoading = false;
    el.originalReceiptPrint = { ...done, status: "queued" };
    await el.updateComplete;
    expect(positions(el)).toEqual(before);
  });

  it("keeps actions still when the original finishes and the copy appears", async () => {
    const { el } = await mountChoice(
      {
        originalReceiptPrint: { ...done, status: "queued" },
      },
      "F2",
    );
    await press(el, "document-print-toggle");
    expect(part(el, "reprint")).toBeNull();
    const before = positions(el);
    el.originalReceiptPrint = done;
    await el.updateComplete;
    expect(part(el, "reprint")).not.toBeNull();
    expect(positions(el)).toEqual(before);
  });

  it.each([
    [390, true],
    [390, false],
    [844, true],
    [1280, true],
  ] as const)(
    "keeps all three actions still when the one-line copy appears at %i px (list open: %s)",
    async (width, open) => {
      const previous = [innerWidth, innerHeight] as const;
      await page.viewport(width, 844);
      try {
        const { el } = await mountChoice(
          {
            canOpenDrawer: true,
            originalReceiptAvailable: false,
            originalReceiptPrint: done,
            receiptEquipment: undefined,
            invoicePrinterLoading: true,
          },
          "F2",
        );
        await press(el, "document-print-toggle");
        if (!open) await press(el, "invoice-printer-toggle");
        expect(part(el, "reprint")).toBeNull();
        const before = positions(el);
        el.receiptEquipment = roleOf("receipt", bar, [bar]);
        el.invoicePrinterLoading = false;
        await el.updateComplete;
        expect(part(el, "reprint")!.textContent).toContain("Print a copy on Bar");
        expect(positions(el)).toEqual(before);
      } finally {
        await page.viewport(...previous);
      }
    },
  );

  it.each([
    ["an F2 copy", "F2", done, "reprint", uiText("document.no_receipt_printer_assigned_copy")],
    ["an F1 copy", "F1", done, "reprint", uiText("document.no_receipt_printer_assigned_copy")],
    [
      "an F1 original",
      "F1",
      { status: "not_queued" },
      "print-receipt",
      uiText("document.no_receipt_printer_assigned_invoice"),
    ],
    [
      "an F2 original",
      "F2",
      { status: "not_queued" },
      "print-receipt",
      uiText("document.no_receipt_printer_assigned"),
    ],
  ] as const)(
    "explains why %s's button is unavailable once the read finds no receipt printer",
    async (_name, invoiceType, originalReceiptPrint, action, words) => {
      const { el } = await mountChoice(
        {
          originalReceiptPrint,
          originalReceiptAvailable: originalReceiptPrint.status === "not_queued",
          receiptEquipment: roleOf("receipt", null, [bar]),
        },
        invoiceType,
      );
      await press(el, "document-print-toggle");
      if (invoiceType === "F1") await press(el, "document-receipt");
      expect(part(el, action)).toBeNull();
      expect(noPrinter(el)).toBe(words);
    },
  );

  for (const language of ["en-GB", "es-ES"] as const)
    it.each([
      ["an original", { status: "not_queued" }, "print-receipt"],
      ["a copy", done, "reprint"],
    ] as const)(
      `leaves out the Print button for %s with no receipt printer, keeping the reason (${language})`,
      async (_name, originalReceiptPrint, action) => {
        setLocale(language);
        const { el } = await mountChoice(
          {
            originalReceiptPrint,
            originalReceiptAvailable: originalReceiptPrint.status === "not_queued",
            receiptEquipment: roleOf("receipt", null, [bar]),
          },
          "F2",
        );
        await press(el, "document-print-toggle");
        expect(part(el, action)).toBeNull();
        const label = action === "reprint" ? "invoice.print_on_copy" : "invoice.print_on";
        expect(text(el)).not.toContain(
          uiText(label).replace("{printer}", uiText("equipment.none_printer")),
        );
        expect(noPrinter(el)).toBeTruthy();
        expect(noPrinter(el)).not.toMatch(/switched on|activada/);
      },
    );

  for (const language of ["en-GB", "es-ES"] as const)
    it.each([
      [
        "still being read",
        "invoicePrinterLoading",
        "login.loading",
        0,
        "[data-test=invoice-printer-refresh]",
      ],
      [
        "unread after a failure",
        "invoicePrinterReadFailed",
        "document.printer_read_failed",
        1,
        "[data-first-read-retry]",
      ],
    ] as const)(
      `says once that the receipt printers are %s with the printer list open, and with it closed only after a failure, beside one button to read them again (${language})`,
      async (_name, flag, key, closed, again) => {
        setLocale(language);
        const { el } = await mountChoice(
          {
            originalReceiptAvailable: false,
            originalReceiptPrint: done,
            receiptEquipment: undefined,
          },
          "F2",
        );
        const times = () =>
          flag === "invoicePrinterLoading"
            ? el.shadowRoot!.querySelectorAll(`[role="status"][aria-label="${uiText(key)}"]`).length
            : text(el).split(uiText(key)).length - 1;
        const refreshes = () => el.shadowRoot!.querySelectorAll<HTMLElement>(again);
        await press(el, "document-print-toggle");
        expect(times()).toBe(0);
        el[flag] = true;
        await el.updateComplete;
        expect(part(el, "reprint")).toBeNull();
        expect(times()).toBe(1);
        if (flag === "invoicePrinterLoading")
          await vi.waitFor(() =>
            expect(el.shadowRoot!.querySelectorAll(".invoice-printer wt-placeholder")).toHaveLength(
              1,
            ),
          );
        if (flag === "invoicePrinterLoading") {
          const field = el.shadowRoot!.querySelector(".invoice-printer wt-placeholder")!;
          expect(
            refreshes()[0]!.getBoundingClientRect().top - field.getBoundingClientRect().bottom,
          ).toBe(8);
        }
        expect(refreshes()).toHaveLength(1);
        expect(
          el.shadowRoot!.querySelectorAll(
            "[data-test=invoice-printer-refresh], [data-first-read-retry]",
          ),
        ).toHaveLength(1);
        await press(el, "invoice-printer-toggle");
        expect(part(el, "invoice-printer-toggle")!.getAttribute("aria-expanded")).toBe("false");
        expect(times()).toBe(closed);
        expect(refreshes()).toHaveLength(closed);
        if (closed === 0) return;
        expect(refreshes()[0]!.textContent!.trim()).toBe(readStateCopy(language).retry);
        const reads: unknown[] = [];
        el.addEventListener("invoice-printer-open", (event) =>
          reads.push((event as CustomEvent).detail),
        );
        await userEvent.click(refreshes()[0]!);
        expect(reads).toEqual([{ role: "receipt" }]);
        el.invoicePrinterLoading = true;
        await el.updateComplete;
        expect(times()).toBe(1);
        expect(refreshes()).toHaveLength(1);
        expect(refreshes()[0]!.hasAttribute("loading")).toBe(true);
        el.invoicePrinterLoading = false;
        el.invoicePrinterReadFailed = false;
        el.receiptEquipment = roleOf("receipt", bar, [bar]);
        await el.updateComplete;
        expect(refreshes()).toHaveLength(0);
        expect(part(el, "reprint")!.hasAttribute("disabled")).toBe(false);
      },
    );

  it("says nothing about a missing printer while the read is out, after it fails, or with a printer", async () => {
    const { el } = await mountChoice(
      { originalReceiptAvailable: false, originalReceiptPrint: done, receiptEquipment: undefined },
      "F2",
    );
    await press(el, "document-print-toggle");
    expect(part(el, "reprint")).toBeNull();
    expect(noPrinter(el)).toBeUndefined();
    el.receiptEquipment = roleOf("receipt", null, [bar]);
    el.invoicePrinterLoading = true;
    await el.updateComplete;
    expect(noPrinter(el)).toBeUndefined();
    expect(el.shadowRoot!.querySelector(".invoice-printer wt-combobox")).not.toBeNull();
    expect(el.shadowRoot!.querySelector('.invoice-printer [role="status"]')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 400));
    const saved = el.receiptEquipment;
    el.receiptEquipment = undefined;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".invoice-printer wt-placeholder")).toBeNull();
    el.receiptEquipment = saved;
    el.invoicePrinterLoading = false;
    el.invoicePrinterReadFailed = true;
    await el.updateComplete;
    expect(noPrinter(el)).toBeUndefined();
    el.invoicePrinterReadFailed = false;
    await el.updateComplete;
    expect(noPrinter(el)).toBe(uiText("document.no_receipt_printer_assigned_copy"));
    el.receiptEquipment = roleOf("receipt", bar, [bar]);
    await el.updateComplete;
    expect(part(el, "reprint")!.hasAttribute("disabled")).toBe(false);
    expect(noPrinter(el)).toBeUndefined();
  });

  const printerOff = (el: TillTicketView) => part(el, "receipt-printer-off")?.textContent?.trim();

  it("says a switched-off receipt printer is switched off, not missing, while another can be chosen", async () => {
    const off = equipmentItem("bar", "Bar", { kind: "receipt", available: false });
    const patio = equipmentItem("patio", "Patio", { kind: "receipt" });
    const { el } = await mountChoice(
      {
        originalReceiptAvailable: false,
        originalReceiptPrint: done,
        receiptEquipment: roleOf("receipt", off, [patio]),
      },
      "F2",
    );
    await press(el, "document-print-toggle");
    expect(part(el, "reprint")!.hasAttribute("disabled")).toBe(true);
    expect(noPrinter(el)).toBeUndefined();
    expect(printerOff(el)).toBe(
      "Bar is switched off. The receipt cannot print on this printer while it is off.",
    );
    expect(printerOff(el)).toBe(
      uiText("document.printer_off_choose_other").replace("{item}", "Bar"),
    );
    el.invoicePrinterLoading = true;
    await el.updateComplete;
    expect(printerOff(el)).toBeUndefined();
  });

  it("adds nothing to the empty list's own line when the profile lists no receipt printer", async () => {
    const { el } = await mountChoice(
      {
        originalReceiptAvailable: false,
        originalReceiptPrint: done,
        receiptEquipment: roleOf("receipt", null, []),
      },
      "F2",
    );
    await press(el, "document-print-toggle");
    expect(part(el, "reprint")).toBeNull();
    expect(el.shadowRoot!.querySelector(".invoice-printer .empty-read-message")?.textContent).toBe(
      uiText("document.no_printers"),
    );
    expect(noPrinter(el)).toBeUndefined();
    expect(printerOff(el)).toBeUndefined();
    expect(part(el, "receipt-no-printers")).toBeNull();
    await press(el, "invoice-printer-toggle");
    expect(part(el, "receipt-no-printers")!.textContent!.trim()).toBe(
      uiText("document.no_printers_note"),
    );
    expect(text(el)).not.toContain(uiText("document.no_printers"));
  });

  it("says the only receipt printer is switched off, with nothing else to choose", async () => {
    const off = equipmentItem("bar", "Bar", { kind: "receipt", available: false });
    const { el } = await mountChoice(
      {
        originalReceiptAvailable: false,
        originalReceiptPrint: done,
        receiptEquipment: roleOf("receipt", off, []),
      },
      "F2",
    );
    await press(el, "document-print-toggle");
    expect(part(el, "reprint")!.hasAttribute("disabled")).toBe(true);
    expect(noPrinter(el)).toBeUndefined();
    expect(part(el, "receipt-no-printers")).toBeNull();
    expect(printerOff(el)).toBe(uiText("document.printer_off_no_other").replace("{item}", "Bar"));
  });

  it("says nothing about the printer while a printer choice is being saved", async () => {
    const { el } = await mountChoice(
      {
        originalReceiptAvailable: false,
        originalReceiptPrint: done,
        receiptEquipment: roleOf("receipt", null, [bar]),
      },
      "F2",
    );
    await press(el, "document-print-toggle");
    expect(noPrinter(el)).toBe(uiText("document.no_receipt_printer_assigned_copy"));
    el.invoicePrinterBlocked = true;
    await el.updateComplete;
    expect(noPrinter(el)).toBeUndefined();
  });

  it("asks before taking another device's Receipt printer and sends takeOver only after Take", async () => {
    const carried = equipmentItem("belt", "Belt", {
      kind: "receipt",
      portable: true,
      heldBy: { deviceId: "other", deviceName: "Patio", personName: null },
    });
    const { el } = await mountChoice({ receiptEquipment: roleOf("receipt", bar, [bar, carried]) });
    const changes: unknown[] = [];
    el.addEventListener("equipment-change", (event) => changes.push((event as CustomEvent).detail));
    await press(el, "document-print-toggle");
    await press(el, "document-receipt");
    const field = el.shadowRoot!.querySelector("wt-combobox")!;
    const pick = async () => {
      await userEvent.click(field.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
      await field.updateComplete;
      const option = [...field.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (row) => row.textContent!.includes("Belt"),
      )!;
      await userEvent.click(option);
    };
    await pick();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-equipment-confirm]")!.textContent).toContain(
      "Patio",
    );
    expect(changes).toEqual([]);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-equipment-cancel]")!);
    await el.updateComplete;
    expect(changes).toEqual([]);
    expect(field.value).toBe("bar");
    expect(part(el, "print-receipt")!.textContent).toContain("Bar");
    await pick();
    await el.updateComplete;
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-equipment-take]")!);
    expect(changes).toEqual([
      { role: "receipt", selection: { id: "belt" }, via: "list", takeOver: true },
    ]);
  });
});

describe("Refund", () => {
  it("asks to open the refund window from a past receipt's Refund row", async () => {
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result,
      historical: true,
      refundable: true,
    });
    const opened: Event[] = [];
    el.addEventListener("give-back-open", (event) => opened.push(event));
    await userEvent.click(
      page.elementLocator(el.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!),
    );
    expect(opened).toHaveLength(1);
    expect(opened[0]!.bubbles && opened[0]!.composed).toBe(true);
  });
});

describe("Make it a full invoice on a past receipt", () => {
  const preview = { number: "A/1", total: "9.40", lines: [], operationDay: "2026-08-05" };
  const credits = { invoiceNumber: "A/1", issuedAt: "2026-08-05T12:34:56.000Z" };
  const mountPast = (over: Partial<TillSaleResult>, historical = true) => {
    const previewFullInvoice = vi.fn().mockResolvedValue(preview);
    const mounted = mountWidget<TillTicketView>("till-ticket-view", {
      result: { ...result, ...over },
      historical,
      refundable: true,
      fullInvoiceApi: { previewFullInvoice },
      saleId: "sale-1",
    });
    return { mounted, previewFullInvoice };
  };
  const offer = (el: TillTicketView) => el.shadowRoot!.querySelector("till-receipt-full-invoice");

  it.each([
    ["a past receipt", { invoiceType: "F2" }],
    ["a corrected receipt", { invoiceType: "R5", total: "8.00" }],
  ] as const)("asks for the preview of %s and offers it", async (_name, over) => {
    const { mounted, previewFullInvoice } = mountPast(over);
    const { el } = await mounted;
    await vi.waitFor(() =>
      expect(offer(el)?.shadowRoot!.querySelector("[data-full-invoice-make]")).not.toBeNull(),
    );
    expect(previewFullInvoice).toHaveBeenCalledWith("sale-1");
  });

  it("reads the preview again when the till asks after a refund", async () => {
    const { mounted, previewFullInvoice } = mountPast({ invoiceType: "F2" });
    const { el } = await mounted;
    await vi.waitFor(() => expect(previewFullInvoice).toHaveBeenCalledOnce());
    el.readFullInvoice();
    expect(previewFullInvoice).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a full invoice", { invoiceType: "F1" }, true],
    ["a corrected receipt left at nothing", { invoiceType: "R5", total: "0.00" }, true],
    ["a correction taking the bill to nothing", { invoiceType: "R5", total: "-12.00" }, true],
    ["a credit", { invoiceType: "F2", credits }, true],
    ["a new sale's receipt", { invoiceType: "F2" }, false],
  ] as const)("asks nothing for %s", async (_name, over, historical) => {
    const { mounted, previewFullInvoice } = mountPast(over, historical);
    const { el } = await mounted;
    expect(offer(el)).toBeNull();
    expect(previewFullInvoice).not.toHaveBeenCalled();
  });
});
