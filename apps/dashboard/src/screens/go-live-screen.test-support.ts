import type { DashboardApi } from "../api/client.js";
import type { GoLiveView } from "../api/servers-api.js";

export const goLiveIdle: GoLiveView = { status: "idle", shutdown: { phase: "idle" } };
export const goLiveChecking: GoLiveView = { ...goLiveIdle, status: "running", step: "checking" };

/** A box with no run before the press, whose run stays at its first step. */
export const goLiveApi = (api: object) =>
  ({
    getGoLive: async () => goLiveIdle,
    goLive: async () => goLiveChecking,
    getRecoveryStatus: async () => undefined,
    ...api,
  }) as unknown as DashboardApi;

export const goLivePage = {
  legalName: "Casa Delgado S.L.",
  taxId: "B12345674",
  stripe: false,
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
