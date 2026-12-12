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

for (const [width, height] of [
  [390, 844],
  [1280, 800],
])
  it(`Open drawer matches the Print button beside it at ${width}x${height}`, async () => {
    const incoming = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, height);
      setLocale("en-GB");
      const bar = equipmentItem("bar", "Bar", { kind: "receipt" });
      const { el } = await mountWidget<TillSettlementDocumentDialog>(
        "till-settlement-document-dialog",
        {
          result: invoiceOf("30.00"),
          originalReceiptAvailable: true,
          originalReceiptPrint: { status: "not_queued" },
          receiptEquipment: { ...roleOf("receipt", bar, [bar]), default: bar },
        },
      );
      await el.updateComplete;
      await document.fonts.ready;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const root = el.shadowRoot!;
      const choice = root.querySelector<HTMLElement>("[data-settlement-choice]")!;
      const print = root.querySelector<HTMLElement>("[data-test=print-receipt]")!;
      const drawer = root.querySelector<HTMLElement>("[data-test=open-drawer]")!;
      const box = (node: Element) => node.getBoundingClientRect();
      const font = (node: Element) => getComputedStyle(inner(node)).fontSize;
      const gap = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2"));
      expect(gap).toBeGreaterThan(0);
      expect(box(drawer).height).toBe(box(print).height);
      expect(font(drawer)).toBe(font(print));
      expect(box(print).top - box(choice).bottom).toBeCloseTo(gap, 1);
      expect(box(drawer).top - box(choice).bottom).toBeCloseTo(gap, 1);
    } finally {
      await page.viewport(incoming.width, incoming.height);
    }
  });
