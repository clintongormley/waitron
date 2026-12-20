import { SUPPORTED_LOCALES } from "@waitron/shared";
import { vi, type Mock } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { SalesOverview } from "../api/reporting-api.js";

export { nextLogoLoad, png } from "@waitron/ui/test/venue-logo-fixture.js";

export type ShellLocale = "en-GB" | "es-ES";

export type ShellApi = DashboardApi & {
  readonly liveData: LiveData;
  readonly getMe: Mock;
  readonly getVenueTheme: Mock;
};

/** The shell's reads, each resolving; signed out, the session read is refused. */
export function stubShellApi(signedIn: boolean, locale: ShellLocale = "es-ES"): ShellApi {
  const api = {
    liveData: new LiveData(),
    getGoogleConfig: async () => ({ configured: false }),
    forgetLocales: () => {},
    getLocales: async () => ({
      locales: [
        { code: "es-ES", label: SUPPORTED_LOCALES[0].label },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: locale,
      loginDefault: locale,
      venueName: "Deli Test SL",
      onboardingIntent: "prepare",
    }),
    getMe: signedIn
      ? vi.fn().mockResolvedValue({
          personId: "p1",
          role: "manager",
          email: "manager@example.com",
          locale,
          venueLocale: locale,
          sessionDefault: locale,
          venueName: "Deli Test SL",
          onboardingIntent: "prepare",
          permissions: ["venue.view", "hardware.manage", "system.manage", "person.manage"],
          modules: [],
        })
      : vi.fn().mockRejectedValue({ code: "management_session.required" }),
    // Pending, so the theme a test stored or answered is not replaced by this stub.
    getVenueTheme: vi.fn(() => new Promise<unknown>(() => {})),
    getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "test" }),
    getContentLanguages: async () => ({ defaultLanguage: "es", languages: ["es"] }),
    listAlerts: async () => ({ visible: false, alerts: [] }),
    getDiskStop: async () => ({ stopped: false, deleted: null }),
    getSalesOverview: async (): Promise<SalesOverview> => ({
      businessDay: "2026-08-30",
      takings: { tenderTotal: "0.00", tipTotal: "0.00", grossTotal: "0.00" },
      departmentTakings: [],
      closureSummary: {
        billsClosed: { count: 0, total: "0.00" },
        deferredPayments: "0.00",
        received: "0.00",
      },
      counts: { sales: 0, corrections: 0, voids: 0 },
      openTables: { open: 0, total: 0 },
      topSellers: [],
    }),
    getOverdueOrders: async () => ({ orders: [] }),
    getRecentLogs: async () => ({ lines: [], timeZone: "Europe/Madrid", oldestScannedAt: null }),
    getVerbosity: async () => ({ level: "info", revertsAt: null }),
  };
  return api as unknown as ShellApi;
}
