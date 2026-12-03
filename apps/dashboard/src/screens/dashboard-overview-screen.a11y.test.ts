import { afterEach, describe, it, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./dashboard-overview-screen.js";
import type { OverviewScreen } from "./dashboard-overview-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { OverdueOrder, SalesOverview } from "../api/reporting-api.js";

const overview: SalesOverview = {
  businessDay: "2026-08-29",
  takings: { tenderTotal: "1234.50", tipTotal: "45.00", grossTotal: "1279.50" },
  departmentTakings: [
    {
      departmentId: "dining",
      departmentName: "Dining",
      active: true,
      byMethod: [{ method: "cash", amount: "50.00", tip: "0.00" }],
      billsClosed: { count: 2, total: "50.00" },
    },
  ],
  closureSummary: {
    billsClosed: { count: 42, total: "1279.50" },
    deferredPayments: "0.00",
    received: "1234.50",
  },
  counts: { sales: 42, corrections: 2, voids: 1 },
  openTables: { open: 3, total: 12 },
  topSellers: [
    {
      name: "Coffee with milk",
      quantity: "18",
      total: "36.00",
      variants: [
        { name: "Large coffee with milk", quantity: "10", total: "22.00" },
        { name: "Small coffee with milk", quantity: "8", total: "14.00" },
      ],
    },
    { name: "Croissant", quantity: "12", total: "24.00", variants: [] },
  ],
};

const overdue = {
  orderId: "order-1",
  orderNumber: 12,
  tableLabel: "Terrace 4",
  stationName: "Grill",
  ageMinutes: 24,
  band: "overdue",
} satisfies OverdueOrder;

function stubApi(populated: boolean): DashboardApi {
  return {
    getSalesOverview: vi
      .fn()
      .mockResolvedValue(populated ? overview : { ...overview, topSellers: [] }),
    getOverdueOrders: vi.fn().mockResolvedValue({ orders: populated ? [overdue] : [] }),
  } as unknown as DashboardApi;
}
async function flush(el: OverviewScreen): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}
afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("dashboard-overview-screen a11y (%s theme)", (theme) => {
  it("renders the populated overview accessibly", async () => {
    const { el, host } = await mountWidget<OverviewScreen>(
      "dashboard-overview-screen",
      { api: stubApi(true) },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders the empty top-sellers state accessibly", async () => {
    const { el, host } = await mountWidget<OverviewScreen>(
      "dashboard-overview-screen",
      { api: stubApi(false) },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });
});
