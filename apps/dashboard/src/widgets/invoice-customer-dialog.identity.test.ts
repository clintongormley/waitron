import { page } from "vitest/browser";
import { afterEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type { GuestPaymentDto } from "../api/orders-api.js";
import type { InvoiceCustomerDialog } from "./invoice-customer-dialog.js";
import "./invoice-customer-dialog.js";

afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  setLocale("en-GB");
});
async function mount(find: ReturnType<typeof vi.fn>) {
  setLocale("en-GB");
  const download = vi.fn().mockRejectedValue({ code: "authorization.not_permitted" });
  const api = {
    findCustomers: find,
    downloadInvoiceCustomerData: download,
  } as unknown as DashboardApi;
  const { el } = await mountWidget<InvoiceCustomerDialog>("dashboard-invoice-customer-dialog", {
    open: true,
    api,
  });
  return { el, find, download };
}
async function edit(el: InvoiceCustomerDialog, name: string, value: string) {
  const f = el.shadowRoot!.querySelector(`[name=${name}]`);
  expect(f, `rendered ${name}`).not.toBeNull();
  f!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
async function press(el: InvoiceCustomerDialog) {
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=find]")!.click();
  await el.updateComplete;
}
it("keeps matched passports separate for expansion and download", async () => {
  const customers = ["Ab-09 /xy", "AB-09/XY"].map((taxId, i) => ({
    taxId,
    identifierType: "passport",
    identifierCountryCode: "FR",
    invoices: Array.from({ length: 4 }, (_, j) => ({
      invoice: "F/" + i + j,
      saleId: "sale" + i + j,
      issuedAt: "2026-10-10T12:30:00Z",
      issueDay: "2026-10-10",
      name: "Guest",
      total: "10.00",
    })),
  }));
  const { el, find, download } = await mount(vi.fn().mockResolvedValue({ customers }));
  await edit(el, "taxId", " ab-09 /xy ");
  await press(el);
  expect(find).toHaveBeenCalledExactlyOnceWith(" ab-09 /xy ");
  const root = el.shadowRoot!;
  const tables = () => Array.from(root.querySelectorAll("wt-data-table"));
  expect(tables().map((t) => t.getAttribute("aria-label"))).toEqual([
    "Passport · France · Ab-09 /xy · 4 full invoices",
    "Passport · France · AB-09/XY · 4 full invoices",
  ]);
  expect(tables().map((t) => t.rows.length)).toEqual([3, 3]);
  const more = root.querySelector<HTMLElement>("[data-test=more]")!;
  more.focus();
  more.click();
  await el.updateComplete;
  expect(tables().map((t) => t.rows.length)).toEqual([4, 3]);
  expect(root.activeElement).toBe(root.querySelector("h3"));
  const button = root.querySelectorAll<HTMLElement>("[data-test=download]")[1]!;
  expect(button.getAttribute("aria-label")).toContain("AB-09/XY");
  button.click();
  expect(download).toHaveBeenCalledExactlyOnceWith("AB-09/XY", {
    identifierType: "passport",
    identifierCountryCode: "FR",
  });
  await edit(el, "taxId", "a@example.org");
  expect(tables()).toHaveLength(0);
  expect(root.querySelector("[data-test=download]")).toBeNull();
});

it.each([
  [true, 1440],
  [false, 1440],
  [true, 390],
  [false, 390],
] as const)(
  "shows the payment and refund, linking only the issued receipt with access %s at %i",
  async (canInspect, width) => {
    await page.viewport(width, 844);
    const pending: GuestPaymentDto = {
      orderNumber: 48,
      createdAt: "2026-12-01T10:00:00Z",
      amount: "12.00",
      refunded: "0.00",
      state: "initiated",
      receipt: null,
    };
    const payments: GuestPaymentDto[] = [
      pending,
      {
        ...pending,
        orderNumber: 35,
        amount: "25.00",
        refunded: "9.00",
        state: "partially_refunded",
        receipt: {
          saleId: "sale35",
          invoice: "S/35",
          issueDay: "2026-12-01",
          status: "sent",
          sentAt: "2026-12-01T10:03:00Z",
        },
      },
    ];
    const { el, find } = await mount(vi.fn().mockResolvedValue({ payments }));
    el.canInspectInvoices = canInspect;
    await edit(el, "taxId", "Alex@example.org");
    el.shadowRoot!.querySelector("wt-input")!
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await expect.poll(() => el.shadowRoot!.querySelector("wt-data-table")).not.toBeNull();
    expect(find).toHaveBeenCalledExactlyOnceWith("Alex@example.org");
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.getAttribute("aria-label")).toBe("2 online payments");
    expect(el.shadowRoot!.querySelector("h3:not([role])")?.textContent?.trim()).toBe(
      "2 online payments",
    );
    const rows = table.shadowRoot!.querySelectorAll("tbody tr");
    expect(rows[0]!.textContent).toContain("Payment pending");
    if (width === 1440) expect(rows[0]!.textContent).toContain("—");
    else expect(rows[0]!.querySelector('[part="phone-row"]')).not.toBeNull();
    expect(rows[1]!.textContent).toContain("Refund €9.00");
    expect(rows[1]!.textContent).toContain("€25.00");
    expect(rows[1]!.textContent).toContain("Sent");
    expect(rows[1]!.textContent!.split("S/35")).toHaveLength(2);
    expect(
      Array.from(table.shadowRoot!.querySelectorAll("a.row-activate"), (a) =>
        a.getAttribute("href"),
      ),
    ).toEqual(canInspect ? ["/invoices/from/2026-12-01/to/2026-12-01/invoice/sale35"] : []);
    expect(el.shadowRoot!.querySelector("[data-test=download]")).toBeNull();
  },
);
