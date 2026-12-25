import type { Hono } from "hono";
import type { CloudConnection } from "./cloud-client.js";
import { isRemoteStaffRequest } from "./request-from-box.js";

/** The Cloud worker tries at the start and then once a minute. */
const TIME_TO_CONNECT_MS = 120_000;

/**
 * Tells setup's last page, still open while the box restarts with its venue, whether the box has
 * connected to Cloud. It needs no sign-in, so it says nothing else, and only on the venue's network.
 */
export function mountSetupCloudResult(
  app: Hono,
  deps: {
    practice: boolean;
    connection: Pick<CloudConnection, "status"> | undefined;
    clockUnconfirmed: () => boolean;
    monotonic?: () => number;
  },
): void {
  const { connection, monotonic = () => performance.now() } = deps;
  // Moved on at each look while the box waits for its time; the page looks throughout.
  let mayTradeSince = monotonic();
  app.get("/setup-api/cloud/result", async (c) => {
    if (!deps.practice || !connection || isRemoteStaffRequest(c)) return c.notFound();
    c.header("Cache-Control", "no-store");
    // The Cloud worker already logs why a connection cannot be read.
    const status = await connection.status().catch(() => undefined);
    if (status?.state === "complete") return c.json({ connected: "yes" });
    if (deps.clockUnconfirmed()) mayTradeSince = monotonic();
    const late = monotonic() - mayTradeSince >= TIME_TO_CONNECT_MS;
    return c.json({ connected: late ? "no" : "not_yet" });
  });
}
