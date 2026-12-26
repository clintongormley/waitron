import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { invoiceOf } from "../../test/bill-pay-app.js";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { TillSettlementDocumentDialog } from "./settlement-document-dialog.js";
import "./settlement-document-dialog.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

function inner(host: Element): HTMLElement {
  return host.shadowRoot!.querySelector<HTMLElement>("button")!;
}

const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
const receiptEquipment = { ...roleOf("receipt", bar, [bar]), default: bar };

const cases = {
  "a receipt not yet printed": {
    props: {
      result: invoiceOf("30.00"),
      originalReceiptAvailable: true,
      originalReceiptPrint: { status: "not_queued" },
      receiptEquipment,
    },
    print: "print-receipt",
    others: ["open-drawer"],
    belowChoice: ["print-receipt", "open-drawer"],
  },
  "a full invoice whose original failed to print": {
    props: {
      result: {
        ...invoiceOf("30.00"),
        invoiceType: "F1",
        recipient: {
          legalName: "Harbour Ltd",
          taxId: "B12345678",
          countryCode: "ES",
          address: "1 Harbour Road",
        },
      },
      invoicePrintersEnabled: true,
      originalReceiptPrint: { status: "failed", jobId: "original", canRetry: true },
      deliveries: {
        current: null,
        originalCompleted: false,
        originalPrinterId: null,
        history: [],
        actions: {
          print: {
            printers: [{ id: "office", name: "Office", kind: "a4" }],
            designation: "original",
          },
          retryOriginal: null,
          receiptInstead: null,
          email: null,
        },
      },
    },
    print: "print-invoice",
    others: ["retry-receipt", "open-drawer"],
    belowChoice: [],
  },
} as const;

for (const [name, { props, print, others, belowChoice }] of Object.entries(cases))
  for (const language of ["en-GB", "es-ES"])
    for (const theme of ["light", "dark"] as const)
      for (const [width, height] of [
        [390, 844],
        [1280, 800],
      ])
        it(`${name}: every action matches Print ${language} ${theme} ${width}x${height}`, async () => {
          const incoming = { width: window.innerWidth, height: window.innerHeight };
          try {
            await page.viewport(width, height);
            expect(window.innerWidth).toBe(width);
            setLocale(language);
            const { el } = await mountWidget<TillSettlementDocumentDialog>(
              "till-settlement-document-dialog",
              props as Partial<TillSettlementDocumentDialog>,
              theme,
            );
            await el.updateComplete;
            await document.fonts.ready;
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            const root = el.shadowRoot!;
            const choice = root.querySelector<HTMLElement>("[data-settlement-choice]")!;
            const printButton = root.querySelector<HTMLElement>(`[data-test=${print}]`)!;
            expect(printButton).not.toBeNull();
            const box = (node: Element) => node.getBoundingClientRect();
            const font = (node: Element) => getComputedStyle(inner(node)).fontSize;
            const gap = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2"));
            expect(gap).toBeGreaterThan(0);
            for (const other of others) {
              const button = root.querySelector<HTMLElement>(`[data-test=${other}]`)!;
              expect(button, other).not.toBeNull();
              expect({ [other]: box(button).height }).toEqual({ [other]: box(printButton).height });
              expect({ [other]: font(button) }).toEqual({ [other]: font(printButton) });
            }
            for (const below of belowChoice) {
              const button = root.querySelector<HTMLElement>(`[data-test=${below}]`)!;
              expect(box(button).top - box(choice).bottom).toBeCloseTo(gap, 1);
            }
            if (print === "print-receipt") {
              const drawer = root.querySelector<HTMLElement>(".open-drawer")!;
              const { top, left } = box(drawer);
              const long = { ...bar, name: "Dining room near the garden entrance ".repeat(3) };
              for (const printer of [long, { ...long, available: false }, null]) {
                el.receiptEquipment = roleOf("receipt", printer, [long]);
                await el.updateComplete;
                await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
                if (printer) expect(printButton.textContent).toContain(long.name.trim());
                expect.soft(box(drawer)).toMatchObject({ top, left });
              }
              el.invoicePrintersEnabled = true;
              el.receiptEquipment = roleOf("receipt", { ...long, available: false }, [long]);
              await el.updateComplete;
              await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
              expect.soft(box(drawer)).toMatchObject({ top, left });
              const garden = { ...bar, name: "Dining room near the garden" };
              el.receiptEquipment = roleOf("receipt", garden, [garden]);
              el.deliveries = {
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
              await el.updateComplete;
              const delivery = root.querySelector<HTMLElement>(".delivery")!;
              for (const expanded of [false, true]) {
                if (expanded)
                  root.querySelector<HTMLElement>("[data-test=invoice-printer-toggle]")!.click();
                await el.updateComplete;
                await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
                expect(root.querySelector("wt-combobox") !== null).toBe(expanded);
                const currentPrint = delivery.querySelector("[data-test=print-receipt]")!;
                const email = root.querySelector("[data-test=email-invoice]")!;
                const controls = delivery.querySelector(".invoice-printer")!;
                expect.soft(box(currentPrint).top - box(controls).bottom).toBeCloseTo(gap, 1);
                if (width === 390)
                  expect.soft(box(email).top - box(currentPrint).bottom).toBeCloseTo(gap, 1);
                else expect(email).not.toBeNull();
                const closing = root.querySelector("[data-settlement-closing]")!;
                expect(box(currentPrint).bottom).toBeLessThanOrEqual(box(delivery).bottom);
                expect(box(closing).bottom).toBeLessThanOrEqual(box(delivery).bottom);
                expect.soft(delivery.scrollHeight).toBe(delivery.clientHeight);
              }
            }
          } finally {
            await page.viewport(incoming.width, incoming.height);
          }
        });
