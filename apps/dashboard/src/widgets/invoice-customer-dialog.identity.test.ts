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

it("separates a collection, payer and resend at one address and downloads only the payer", async () => {
  const email = "shared@example.org";
  const at = "2026-10-10T12:30:00Z";
  const receipt = { saleId: "sale", invoice: "R/123", status: "sent", sentAt: at };
  const customers = [
    { groupId: "guest", name: "Alex", orders: [{ orderNumber: 34, wantedAt: at, status: "open" }] },
    {
      groupId: "payer",
      payments: [
        { orderNumber: 56, createdAt: at, state: "captured", amount: "12.00", refunded: "1.25" },
      ],
      receipts: [receipt],
    },
    {
      groupId: "resend",
      receipts: [{ ...receipt, invoice: "R/456", status: "unknown", sentAt: null }],
    },
  ].map((group) => ({ ...group, email, invoices: [] }));
  const { el, download } = await mount(vi.fn().mockResolvedValue({ customers }));
  await edit(el, "taxId", "shared");
  await press(el);
  await expect.poll(() => el.shadowRoot!.querySelectorAll("section").length).toBe(3);
  const sections = [...el.shadowRoot!.querySelectorAll("section")];
  const rows = await Promise.all(
    sections.map(async (section) => {
      const table = section.querySelector("wt-data-table")!;
      await table.updateComplete;
      return table.shadowRoot!.querySelector("tr[data-row-key]")?.textContent;
    }),
  );
  expect(rows[0]).toContain("34");
  expect(rows[0]).toContain("Open");
  expect(rows[1]).toContain("56");
  expect(rows[1]).toContain("Payment received");
  expect(rows[1]).toContain("1.25");
  expect(rows[1]).toContain("R/123");
  expect(rows[1]).toContain("Sent");
  expect(rows[2]).toContain("R/456");
  expect(rows[2]).toContain("Uncertain");
  for (const section of sections) expect(section.querySelector("h3")!.textContent).toContain(email);
  expect(sections[0]!.textContent).toContain("Alex");
  sections[1]!.querySelector<HTMLElement>("[data-test=download]")!.click();
  expect(download).toHaveBeenCalledExactlyOnceWith("shared", "payer");
});

it("shows the original recipient and delivery outcome on the matching invoice only", async () => {
  const invoices = ["A", "B"].map((saleId) => ({
    saleId,
    invoice: "F/" + saleId,
    issuedAt: "2026-10-10T12:30:00Z",
    issueDay: "2026-10-10",
    name: "Guest",
    total: "10.00",
  }));
  const receipts = [
    { saleId: "B", invoice: "F/B", email: "guest@example.org", status: "failed", sentAt: null },
  ];
  const { el } = await mount(
    vi.fn().mockResolvedValue({
      customers: [{ groupId: "one", taxId: "12345678Z", invoices, receipts }],
    }),
  );
  await edit(el, "taxId", "guest");
  await press(el);
  await expect.poll(() => el.shadowRoot!.querySelector("wt-data-table")).toBeTruthy();
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  const rows = [...table.shadowRoot!.querySelectorAll("tr[data-row-key]")];
  expect(rows[0]!.textContent).not.toContain("guest@example.org");
  expect(rows[1]!.textContent).toContain("guest@example.org");
  expect(rows[1]!.textContent).toContain("Not delivered");
});
