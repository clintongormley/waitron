import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Hono } from "hono";
import { FRESH, writeRecoveryState, type RecoveryState } from "../recovery-state.js";
import { recoveryApp } from "../recovery-surface.js";
import { attachmentPath } from "../restore-flow.js";
import { NO_SECRETS } from "./no-secrets.js";

const CHOICES = ["/?safe", "/?go-back", "/?reset", "/?discard"];

/** The report of a box that did not start, and `both`: the report, the page and what the page's
 * rows open. */
export async function reportAndPage(app: Pick<Hono, "request">, language = "en-GB") {
  const read = async (path: string) => {
    const init = { headers: { "Accept-Language": language } };
    const socket = new TLSSocket(new Socket());
    const answer = await app.request(path, init, { incoming: { socket } });
    socket.destroy();
    return { status: answer.status, body: await answer.text() };
  };
  const [page, report] = [await read("/"), await read("/recovery-api/report")];
  const details = (await read("/?report")).body;
  let both = page.body + report.body + details;
  for (const path of CHOICES) both += (await read(path)).body;
  return { page, report: report.body, details, both };
}

/** Leaves a recovery waiting in `stateDir`, so that Discard's page opens. */
export async function waitingRecovery(stateDir: string) {
  const verifiers = attachmentPath(stateDir, "admin-verifiers");
  await mkdir(dirname(verifiers), { recursive: true });
  await writeFile(verifiers, JSON.stringify(["hash"]));
  return { roots: { stateDir, venueDir: stateDir }, onFinished: async () => {} };
}

/** The same, for a box that failed with `state` and whose settings hold no secret. */
export const reportAndPageOf = (state: RecoveryState, logDir: string, language?: string) =>
  reportAndPage(
    recoveryApp({ state, logDir, knownSecrets: NO_SECRETS, onRetry: async () => {} }),
    language,
  );

export async function failedTradingPage(
  roots: { stateDir: string; venueDir: string },
  baseEnv: NodeJS.ProcessEnv,
) {
  const state = {
    ...FRESH,
    failures: 3,
    level: "recovery" as const,
    lastErrorCode: "server.internal",
  };
  await writeRecoveryState(roots.stateDir, state);
  const box = { roots, baseEnv };
  return recoveryApp({
    state,
    logDir: roots.stateDir,
    knownSecrets: NO_SECRETS,
    onRetry: async () => {},
    box,
    failedStart: { ...box, onFinished: async () => {} },
  });
}
