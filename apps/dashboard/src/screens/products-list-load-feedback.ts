import type { DashboardApi } from "../api/client.js";
import { dashboardQuery } from "../api/live-queries.js";

export function restartSharedLanguagesRead(api: DashboardApi): Promise<void> {
  api.liveData?.invalidate(dashboardQuery(api, "getContentLanguages", []).dependencies);
  // Start the scheduled read before a new watch can reuse the shell's failed snapshot.
  return Promise.resolve();
}
