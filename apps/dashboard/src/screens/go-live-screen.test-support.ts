import type { DashboardModuleContext, TaxWindow } from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import type { DashboardApi } from "../api/client.js";
import type { GoLiveView } from "../api/servers-api.js";

export const goLiveIdle: GoLiveView = { status: "idle", shutdown: { phase: "idle" } };
export const goLiveChecking: GoLiveView = { ...goLiveIdle, status: "running", step: "checking" };

/** A box with no run before the press, whose run stays at its first step. */
export const goLiveApi = (api: object) =>
  ({
    getGoLiveMatches: async () => [],
    getGoLive: async () => goLiveIdle,
    goLive: async () => goLiveChecking,
    getRecoveryStatus: async () => undefined,
    ...api,
  }) as unknown as DashboardApi;

const taxWindow = async (): Promise<TaxWindow> => ({
  saved: { legalName: "Casa Delgado S.L.", taxId: "B12345674" },
  mode: "preparation",
  labels: { name: "Legal name", live: "", note: "", continue: "Continue" },
  save: async () => {},
});
/** The tax module's row and window, as the Dashboard gives them to the page. */
export const goLiveCertificate = (ctx: Partial<DashboardModuleContext> = {}) =>
  DASHBOARD_MODULES.find((module) => module.goLiveCertificate)!.goLiveCertificate!.create({
    request: () => new Promise<never>(() => {}),
    taxWindow,
    ...ctx,
  });

export const goLivePage = {
  legalName: "Casa Delgado S.L.",
  taxId: "B12345674",
  stripe: false,
  letters: "",
  certificate: {
    revision: "1",
    timeZone: "Europe/Madrid",
    installed: {
      organisation: "Casa Delgado S.L.",
      taxId: "B12345674",
      taxIdMatches: true,
      validFrom: "2026-03-14T09:00:00.000Z",
      validUntil: "2028-03-14T09:00:00.000Z",
      daysLeft: 428,
      stage: null,
    },
  },
};
export const noCertificate = {
  ...goLivePage,
  certificate: { revision: null, timeZone: "Europe/Madrid", installed: null },
};
