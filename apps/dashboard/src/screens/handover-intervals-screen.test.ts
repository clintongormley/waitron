import { afterEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { HandoverIntervalsScreen } from "./handover-intervals-screen.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

it.each([
  ["en-GB", "Handover intervals", "en"],
  ["es-ES", "Intervalos del traspaso", "es"],
] as const)("keeps its title and its link to the guide (%s)", async (language, title, guide) => {
  setLocale(language);
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
    } as unknown as DashboardApi,
  });
  expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(title);
  expect(el.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe(
    `/help/${guide}/servers#reconciliation`,
  );
});

it("passes on to the bills whether the session may export", async () => {
  const listCopiedBills = vi.fn().mockResolvedValue({ rows: [], timeZone: "Europe/Madrid" });
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: { listCopiedBills } as unknown as DashboardApi,
    canExport: true,
  });
  const list = el.shadowRoot!.querySelector("dashboard-copied-bills-list")!;
  expect(list.api).toBe(el.api);
  expect(list.canExport).toBe(true);
  await vi.waitFor(() => expect(listCopiedBills).toHaveBeenCalledOnce());
  el.canExport = false;
  await el.updateComplete;
  expect(list.canExport).toBe(false);
});
