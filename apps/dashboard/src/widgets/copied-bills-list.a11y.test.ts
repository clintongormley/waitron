import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import type { CopiedBillRow } from "../api/reporting-api.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import type { CopiedBillsList } from "./copied-bills-list.js";
import "./copied-bills-list.js";

const locale = currentLocale();
const viewport = { width: window.innerWidth, height: window.innerHeight };
afterEach(async () => {
  cleanupWidgets();
  setLocale(locale);
  await page.viewport(viewport.width, viewport.height);
});

const at = "2026-11-30T20:14:00Z";
const bill = (billId: string, fields: Partial<CopiedBillRow>): CopiedBillRow => ({
  billId,
  openedAt: "2026-11-30T19:00:00Z",
  markedBy: "emergency_switch",
  orderNumber: 41,
  label: null,
  tables: ["7"],
  counter: false,
  total: "48.50",
  ending: "paid",
  answer: null,
  invoices: [],
  oldInvoice: null,
  twoInvoices: null,
  ...fields,
});
const rows: CopiedBillRow[] = [
  bill("asking", { ending: "not_answered" }),
  bill("sold", {
    markedBy: "restore",
    ending: "sold_on_old_box",
    answer: { kind: "sold_on_old_box", by: null, at, typedNumber: null },
    oldInvoice: { number: "T1-000412", source: "printed", paid: true, correctives: [] },
  }),
  bill("typed", {
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", by: "Marta", at, typedNumber: "T1-000415" },
    oldInvoice: { number: "T1-000415", source: "typed", paid: null, correctives: [] },
  }),
  bill("two", {
    orderNumber: 43,
    tables: ["4"],
    total: "61.00",
    invoices: [{ number: "S2-000019", correctives: ["R2-000001"] }],
    oldInvoice: { number: "T1-000411", source: "returned", paid: true, correctives: [] },
    twoInvoices: { vatOld: "5.55" },
  }),
  bill("normal", {
    answer: { kind: "normal", by: "Luis", at, typedNumber: null },
    invoices: [{ number: "S2-000022", correctives: [] }],
    oldInvoice: { number: "T1-000413", source: "returned", paid: false, correctives: [] },
  }),
  ...(
    ["open", "waiting_for_payment", "left_without_paying", "deferred_payment", "voided"] as const
  ).map((ending, index) => bill(ending, { ending, orderNumber: 50 + index })),
  bill("cancelled", {
    ending: "cancelled",
    orderNumber: null,
    label: "Bar tab",
    tables: [],
    counter: true,
    total: "0.00",
  }),
];

describe.each(["light", "dark"] as const)("copied bills list (%s)", (theme) => {
  it.each([1280, 390])("is accessible at %i px", async (width) => {
    setLocale("en-GB");
    await page.viewport(width, 900);
    const { el, host } = await mountWidget<CopiedBillsList>(
      "dashboard-copied-bills-list",
      {
        api: {
          listCopiedBills: vi.fn().mockResolvedValue({ rows, timeZone: "Europe/Madrid" }),
        } as unknown as DashboardApi,
        canExport: true,
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await vi.waitFor(() => expect(table.loading).toBe(false));
    await table.updateComplete;
    expect(table.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(rows.length);
    await expectNoA11yViolations(host);
    await page.screenshot({
      element: host,
      path: `__screenshots__/look/a1660-p4-${theme}-${width}.png`,
    });
  });
});
