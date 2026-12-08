import { afterEach, expect, it, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import { setLocale } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { catalanPaymentChecks } from "../i18n/strings/payment-checks.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./payments-screen.js";
import type { PaymentsScreen } from "./payments-screen.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

it.each([
  ["en", "Refund confirmed", "Check SumUp before refunding"],
  ["es", es["payments.abandoned.confirmed"], es["payments.abandoned.unconfirmed"]],
  [
    "ca-ES",
    catalanPaymentChecks["payments.abandoned.confirmed"],
    "Comprova-ho a SumUp abans de retornar els diners",
  ],
  [
    "ca-ES-valencia",
    catalanPaymentChecks["payments.abandoned.confirmed"],
    "Comprova-ho a SumUp abans de retornar els diners",
  ],
] as const)(
  "shows confirmed and unconfirmed refunds in %s and refreshes passively",
  async (locale, confirmed, warning) => {
    setLocale(locale);
    const rows = ["confirmed", "unconfirmed"].map((outcome) => ({
      paymentRef: `lost-${outcome}`,
      workingOrderId: "order-1",
      externalRef: `charge-${outcome}`,
      amount: "10.00",
      claimedAt: "2026-07-25T12:00:00.000Z",
      settledAt: "2026-07-01T12:00:00.000Z",
      outcome,
    }));
    const liveData = new LiveData();
    const read = vi.fn().mockResolvedValue(rows);
    const api = {
      liveData,
      background: { listAbandonedRefunds: read },
      listPaymentProviders: async () => [],
      listReaders: async () => [],
      listReaderHolders: async () => [],
      listStuckBillPayments: async () => [],
      listStuckTenderRefunds: async () => [],
      listStuckBillRefunds: async () => [],
      listHeldPayments: async () => [],
      listAbandonedRefunds: vi.fn(() => {
        throw new Error("active read");
      }),
    } as unknown as DashboardApi;
    const { el } = await mountWidget<PaymentsScreen>("dashboard-payments-screen", {
      api,
      panels: [],
      surface: "checks",
    });
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector('[data-test="abandoned-refunds"]')?.textContent,
      ).toContain("charge-unconfirmed"),
    );
    const section = el.shadowRoot!.querySelector('[data-test="abandoned-refunds"]')!;
    expect(section.textContent).toContain("lost-confirmed");
    expect(section.textContent).toContain(confirmed);
    expect(section.textContent).toContain(warning);
    expect(section.querySelectorAll("button, wt-button")).toHaveLength(0);
    expect(section.querySelector("time")?.getAttribute("datetime")).toBe(
      "2026-07-01T12:00:00.000Z",
    );
    read.mockResolvedValue([]);
    liveData.refresh();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector('[data-test="abandoned-refunds"]')).toBeNull(),
    );
  },
);
