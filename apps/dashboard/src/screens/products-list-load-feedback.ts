import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { DashboardApi } from "../api/client.js";
import { dashboardQuery } from "../api/live-queries.js";
import { currentLocale } from "../i18n/t.js";
import { dashboardReadError } from "../widgets/dashboard-read-notice.js";

export function productsListLoadFeedback(error: unknown, retrying: boolean, retry: () => void) {
  const { message, unreachable } = dashboardReadError(error);
  return firstReadNotice(
    unreachable ? "unreachable" : { failed: message },
    readStateCopy(currentLocale()),
    retry,
    true,
    retrying,
  );
}

export function restartSharedLanguagesRead(api: DashboardApi): Promise<void> {
  api.liveData?.invalidate(dashboardQuery(api, "getContentLanguages", []).dependencies);
  // Start the scheduled read before a new watch can reuse the shell's failed snapshot.
  return Promise.resolve();
}
