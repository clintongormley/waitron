import { afterEach, expect, it, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { HandoverIntervalsScreen } from "./handover-intervals-screen.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
it.each(["light", "dark"] as const)("keeps the page accessible (%s)", async (theme) => {
  setLocale("en-GB");
  const { el, host } = await mountWidget<HandoverIntervalsScreen>(
    "dashboard-handover-intervals-screen",
    {
      api: {
        listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
      } as unknown as DashboardApi,
      canExport: true,
    },
    theme,
  );
  const list = el.shadowRoot!.querySelector("dashboard-copied-bills-list")!;
  await vi.waitFor(() =>
    expect(list.shadowRoot!.querySelector("wt-data-table")?.loading).toBe(false),
  );
  await expectNoA11yViolations(host);
});
