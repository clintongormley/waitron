import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./purchases-screen.js";
import type { PurchasesScreen } from "./purchases-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { PurchaseInvoice } from "../api/reporting-api.js";

// The form stays closed here; its dialog is scanned in `purchase-form.a11y.test.ts`.
const invoices: PurchaseInvoice[] = [
  {
    id: "pi-1",
    supplierTaxId: "B12345678",
    supplierName: "Westfield Distribution Ltd",
    supplierInvoiceNumber: "F-2026/001",
    issuedOn: "2026-08-10",
    receivedOn: "2026-08-12",
    total: "121.00",
    regime: "general",
    deductibleProportion: "100.00",
    note: null,
    lines: [{ rate: "21.00", base: "100.00", tax: "21.00", kind: "ordinary" }],
  },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listPurchaseInvoices: vi.fn().mockResolvedValue(invoices),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: PurchasesScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("purchases-screen a11y (%s theme)", (theme) => {
  it("renders accessibly with invoices loaded", async () => {
    const { el, host } = await mountWidget<PurchasesScreen>(
      "dashboard-purchases-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with the delete dialog open", async () => {
    const { el, host } = await mountWidget<PurchasesScreen>(
      "dashboard-purchases-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector("dashboard-purchase-list")!.dispatchEvent(
      new CustomEvent("delete-purchase", { detail: { id: "pi-1" }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    await dialog.updateComplete;
    await vi.waitFor(() => expect(dialog.open).toBe(true));
    await expectNoA11yViolations(host);
  });

  it("renders accessibly when no invoices exist yet", async () => {
    const api = stubApi({ listPurchaseInvoices: vi.fn().mockResolvedValue([]) });
    const { el, host } = await mountWidget<PurchasesScreen>(
      "dashboard-purchases-screen",
      { api },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });
});
