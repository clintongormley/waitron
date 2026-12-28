import type { Hono } from "hono";
import type { RecoveryState } from "../recovery-state.js";
import { recoveryApp } from "../recovery-surface.js";
import { NO_SECRETS } from "./no-secrets.js";

/** The report of a box that did not start, and `both`: the report and the page together. */
export async function reportAndPage(app: Pick<Hono, "request">, language = "en-GB") {
  const read = async (path: string) => {
    const answer = await app.request(path, { headers: { "Accept-Language": language } });
    return { status: answer.status, body: await answer.text() };
  };
  const [page, report] = [await read("/"), await read("/recovery-api/report")];
  return { page, report: report.body, both: page.body + report.body };
}

/** The same, for a box that failed with `state` and whose settings hold no secret. */
export const reportAndPageOf = (state: RecoveryState, logDir: string, language?: string) =>
  reportAndPage(
    recoveryApp({ state, logDir, knownSecrets: NO_SECRETS, onRetry: async () => {} }),
    language,
  );
