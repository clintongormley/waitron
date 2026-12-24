import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  segmentedButton,
} from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { invoiceOf } from "../../test/bill-pay-app.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { TillSettlementDocumentDialog } from "./settlement-document-dialog.js";

const originalLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

for (const language of ["en-GB", "es-ES"])
  for (const theme of ["light", "dark"] as const)
    for (const width of [390, 1280])
      it(`document choice is accessible and fits ${language} ${theme} ${width}`, async () => {
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        try {
          await page.viewport(width, 900);
          setLocale(language);
          const print = vi.fn();
          const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
          const { el, host } = await mountWidget<TillSettlementDocumentDialog>(
            "till-settlement-document-dialog",
            {
              cashChange: "30.00",
              paymentSlip: { print },
              result: {
                ...invoiceOf("120.00"),
                invoiceType: "F2",
                tender: { method: "cash", change: "30.00" },
              },
              invoicePrintersEnabled: true,
              originalReceiptAvailable: true,
              originalReceiptPrint: { status: "not_queued" },
              receiptEquipment: { ...roleOf("receipt", bar, [bar]), default: bar },
            },
            theme,
          );
          const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
          await dialog.updateComplete;
          await document.fonts.ready;
          await expectNoA11yViolations(host);
          const slip = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
            "[data-print-payment-slip]",
          )!;
          await slip.updateComplete;
          const printButton = slip.shadowRoot!.querySelector("button")!;
          expect(slip.textContent?.trim()).toBe(t("payment_slip.request"));
          printButton.focus();
          await userEvent.keyboard(" ");
          expect(print).toHaveBeenCalledOnce();
          const done =
            el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
              "[data-settlement-done]",
            )!;
          await done.updateComplete;
          expect(
            done.shadowRoot!.querySelector("button")!.getBoundingClientRect().width,
          ).toBeGreaterThan(0);
          const box = dialog.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width);
          await page.screenshot({
            path: `../../__screenshots__/a739-documents/${language}-${theme}-${width}.png`,
          });

          const receipt = segmentedButton(el.shadowRoot!, "[data-settlement-choice]", "receipt")!;
          const invoice = segmentedButton(el.shadowRoot!, "[data-settlement-choice]", "invoice")!;
          receipt.focus();
          await userEvent.keyboard("{ArrowRight}");
          expect(invoice.getRootNode()).toHaveProperty("activeElement", invoice);
          expect(receipt.getAttribute("aria-checked")).toBe("true");
          await userEvent.keyboard(" ");
          expect(invoice.getAttribute("aria-checked")).toBe("true");
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `../../__screenshots__/a739-documents/${language}-${theme}-${width}-f2.png`,
          });
          el.cashChange = null;
          el.result = {
            ...invoiceOf("30.00"),
            invoiceType: "F1",
            recipient: {
              legalName: "Harbour Ltd",
              taxId: "B12345678",
              address: "1 Harbour Road",
              countryCode: "ES",
            },
          };
          const office = equipmentItem("office", "Office", { kind: "a4" });
          el.invoiceEquipment = roleOf("invoice", office, [office]);
          el.deliveries = {
            current: null,
            originalCompleted: false,
            history: [],
            originalPrinterId: null,
            actions: {
              print: {
                printers: [{ id: "office", name: "Office", kind: "a4" }],
                designation: "original",
              },
              email: { designation: "original" },
              retryOriginal: null,
              receiptInstead: null,
            },
          };
          await el.updateComplete;
          receipt.click();
          await el.updateComplete;
          invoice.click();
          await el.updateComplete;
          expect(
            el.shadowRoot!.querySelector("[data-test=invoice-printer-toggle]")!.textContent,
          ).toContain("Office");
          expect(el.shadowRoot!.querySelector("[data-test=print-invoice]")!.textContent).toContain(
            "Office",
          );
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `../../__screenshots__/a739-documents/${language}-${theme}-${width}-f1.png`,
          });
        } finally {
          await page.viewport(viewport.width, viewport.height);
        }
      });

for (const language of ["en-GB", "es-ES"])
  for (const theme of ["light", "dark"] as const)
    for (const [state, email] of [
      ["prints", true],
      ["prints", false],
      ["switched-off", true],
      ["no-printer", true],
      ["no-printer", false],
      ["not-allowed", true],
    ] as const)
      it(`closing line ${state}${email ? "" : " without email"} is accessible in ${language} ${theme}`, async () => {
        setLocale(language);
        const bar = equipmentItem("bar", "Bar", {
          kind: "receipt",
          available: state !== "switched-off",
        });
        const { el, host } = await mountWidget<TillSettlementDocumentDialog>(
          "till-settlement-document-dialog",
          {
            result: { ...invoiceOf("30.00"), invoiceType: "F2" },
            invoicePrintersEnabled: true,
            originalReceiptAvailable: true,
            originalReceiptPrint: { status: "not_queued" },
            canPrintReceipt: state !== "not-allowed",
            receiptEquipment:
              state === "no-printer"
                ? roleOf("receipt", null, [bar])
                : roleOf("receipt", bar, [bar]),
            deliveries: {
              current: null,
              history: [],
              originalCompleted: false,
              originalPrinterId: null,
              actions: {
                print: null,
                receiptInstead: null,
                retryOriginal: null,
                email: email ? { designation: "original" } : null,
              },
            },
          },
          theme,
        );
        await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
        expect(el.shadowRoot!.querySelector(`[data-settlement-closing="${state}"]`)).not.toBeNull();
        await expectNoA11yViolations(host);
      });

for (const language of ["en-GB", "es-ES"])
  for (const theme of ["light", "dark"] as const)
    it(`document choice is accessible once the slip is sent, in ${language} ${theme}`, async () => {
      setLocale(language);
      const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
      const { el, host } = await mountWidget<TillSettlementDocumentDialog>(
        "till-settlement-document-dialog",
        {
          cashChange: "30.00",
          paymentSlip: { print: () => {}, state: "queued" },
          result: {
            ...invoiceOf("120.00"),
            invoiceType: "F2",
            tender: { method: "cash", change: "30.00" },
          },
          invoicePrintersEnabled: true,
          originalReceiptAvailable: true,
          originalReceiptPrint: { status: "not_queued" },
          receiptEquipment: { ...roleOf("receipt", bar, [bar]), default: bar },
        },
        theme,
      );
      await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
      await document.fonts.ready;
      expect(el.shadowRoot!.querySelector("[data-payment-slip-queued]")?.textContent?.trim()).toBe(
        t("payment_slip.queued"),
      );
      await expectNoA11yViolations(host);
    });

for (const theme of ["light", "dark"] as const)
  it(`Paid and its delivery screen are accessible in ${theme}`, async () => {
    setLocale("en-GB");
    const { host } = await mountWidget<TillSettlementDocumentDialog>(
      "till-settlement-document-dialog",
      {
        result: { ...invoiceOf("30.00"), invoiceType: "F2" },
        paid: { amount: "30.00", method: "cash", change: "10.00", tip: "0.00" },
        paidTable: { table: "Table 4", bill: "Bill 1", checking: false },
        canPrintReceipt: true,
        originalReceiptPrint: { status: "failed", jobId: "job-1", canRetry: true },
      },
      theme,
    );
    await expectNoA11yViolations(host);
    await page.getByRole("button", { name: "Receipt could not print" }).click({ timeout: 2000 });
    await expectNoA11yViolations(host);
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByRole("button", { name: "Receipt could not print" }), { timeout: 2000 })
      .toBeVisible();
  });

for (const language of ["en-GB", "es-ES"])
  for (const theme of ["light", "dark"] as const)
    it(`the window after a close with no printer is accessible, before and after one is picked, ${language} ${theme}`, async () => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(390, 844);
        setLocale(language);
        const bar = equipmentItem("bar", "Barra", { kind: "receipt" });
        const { el, host } = await mountWidget<TillSettlementDocumentDialog>(
          "till-settlement-document-dialog",
          {
            result: { ...invoiceOf("40.50"), invoiceType: "F2" },
            undelivered: {
              refunded: t("close_paid.closed"),
              why: t("document.no_receipt_printer_assigned"),
              closed: "unassigned",
              print: { send: async () => {} },
            },
            invoicePrintersEnabled: true,
            originalReceiptAvailable: true,
            originalReceiptPrint: { status: "not_queued" },
            receiptEquipment: roleOf("receipt", null, [bar]),
            deliveries: {
              current: null,
              originalCompleted: false,
              history: [],
              originalPrinterId: null,
              actions: {
                print: null,
                email: { designation: "original" },
                retryOriginal: null,
                receiptInstead: null,
              },
            },
          },
          theme,
        );
        const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
        await dialog.updateComplete;
        await expectNoA11yViolations(host);
        el.receiptEquipment = roleOf("receipt", bar, [bar]);
        await el.updateComplete;
        expect(el.shadowRoot!.querySelector("[data-print-undelivered]")).not.toBeNull();
        await expectNoA11yViolations(host);
        const box = dialog.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(390);
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    });
