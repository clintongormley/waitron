import { afterEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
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
    groupId: "passport-" + i,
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
  expect(download).toHaveBeenCalledExactlyOnceWith(" ab-09 /xy ", "passport-1");
  await el.updateComplete;
  await expect
    .poll(() => root.querySelector("[data-test=refusal]")?.closest("section"))
    .toBe(button.closest("section"));
  download.mockReturnValueOnce(new Promise(() => {}));
  const first = root.querySelector<HTMLElement>("[data-test=download]")!;
  first.click();
  expect(download).toHaveBeenLastCalledWith(" ab-09 /xy ", "passport-0");
  await el.updateComplete;
  const progress = root.querySelector<HTMLElement>("[data-test=preparing]")!;
  expect(progress.closest("section")).toBe(first.closest("section"));
  expect(progress.getBoundingClientRect().top - first.getBoundingClientRect().bottom).toBeCloseTo(
    16,
    0,
  );
  await edit(el, "taxId", "P123");
  expect(tables()).toHaveLength(0);
  expect(root.querySelector("[data-test=download]")).toBeNull();
});
