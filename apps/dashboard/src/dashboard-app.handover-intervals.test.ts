import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { DashboardApi } from "./api/client.js";
import { DashboardApp } from "./dashboard-app.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
it.each([true, false, "bell", "already open"] as const)(
  "gates navigation and the direct address by report.view (%s)",
  async (allowed) => {
    history.replaceState(null, "", allowed === "bell" ? "/overview" : "/handover-intervals");
    let available = allowed !== "already open";
    const list = vi.fn(async () => ({
      rows: [],
      differences: !available
        ? []
        : [{ invoice: "A/1", sourceName: "Old", destinationName: "New", oldBox: [], newBox: [] }],
      timeZone: "Europe/Madrid",
    }));
    const api = {
      liveData: new LiveData(),
      getMe: async () => ({
        personId: "reader",
        roleIds: ["supervisor"],
        email: "reader@example.test",
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        venueName: "Test venue",
        modules: [],
        permissions: allowed ? ["venue.view", "report.view"] : ["venue.view"],
        sessionExpiresInSeconds: 1800,
        sessionIdleTimeoutSeconds: 1800,
      }),
      getGoogleConfig: async () => ({ configured: false }),
      getVenueTheme: async () => ({ hash: "waitron", css: "", logo: null }),
      getLegalAbout: async () => ({ release: null, build: "test" }),
      getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
      listAlerts: async () => ({ visible: typeof allowed === "string", alerts: [] }),
      getDiskStop: async () => ({ stopped: false, deleted: null }),
      getSalesOverview: () => new Promise(() => {}),
      listCopiedBills: list,
    } as unknown as DashboardApi;
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    await vi.waitFor(() => expect(el.shadowRoot?.querySelector(".shell")).not.toBeNull());
    if (typeof allowed === "string") {
      if (!available) {
        await vi.waitFor(() =>
          expect(
            el
              .shadowRoot!.querySelector("dashboard-handover-intervals-screen")
              ?.shadowRoot?.querySelector("dashboard-copied-bills-list")
              ?.shadowRoot?.querySelector("wt-data-table")?.loading,
          ).toBe(false),
        );
        available = true;
      }
      const bell = await vi.waitFor(() => {
        const b = el.shadowRoot!.querySelector("dashboard-alerts-bell");
        expect(b).toBeTruthy();
        return b!;
      });
      bell.dispatchEvent(
        new CustomEvent("wt-alert-go-to", { detail: { screen: "handover-intervals" } }),
      );
      await vi.waitFor(() =>
        expect(
          el
            .shadowRoot!.querySelector("dashboard-handover-intervals-screen")
            ?.shadowRoot?.querySelector("dashboard-copied-bills-list")?.shadowRoot?.activeElement
            ?.textContent,
        ).toBe("Payment differences"),
      );
    }
    if (allowed) {
      await vi.waitFor(() =>
        expect(el.shadowRoot?.querySelector("dashboard-handover-intervals-screen")).not.toBeNull(),
      );
      expect(el.shadowRoot!.querySelector('[data-test="nav-handover-intervals"]')).not.toBeNull();
      expect(location.pathname).toBe("/handover-intervals");
      await vi.waitFor(() => expect(list).toHaveBeenCalled());
      const screen = el.shadowRoot!.querySelector("dashboard-handover-intervals-screen")!;
      expect(screen.shadowRoot!.querySelectorAll("wt-data-table")).toHaveLength(0);
      expect(screen.shadowRoot!.querySelectorAll("h2")).toHaveLength(0);
      if (allowed === true) expect(list).toHaveBeenCalledOnce();
    } else {
      await vi.waitFor(() => expect(location.pathname).toBe("/overview"));
      expect(el.shadowRoot!.querySelector('[data-test="nav-handover-intervals"]')).toBeNull();
      expect(el.shadowRoot!.querySelector("dashboard-handover-intervals-screen")).toBeNull();
      expect(list).not.toHaveBeenCalled();
    }
  },
);
