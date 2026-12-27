import { eq } from "drizzle-orm";
import { nodes, readNodeMembership, type Transaction } from "@waitron/db";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import { codeOf } from "@waitron/server-kit";
import { hasCode, isAppError } from "@waitron/shared";
import { checkedSender } from "./return-records-check.js";
import type { ReturnRecordsDeps } from "./return-records.js";
import "./errors.js";

type Why = "hours" | "clock" | "differs" | undefined;
type Stop = { nodeId: string; since: Date; why: Why };

/** The returns this box is refusing, one for each part a box sends. Kept in memory, so a refusal
 * that rolls its batch back cannot take the alert with it. */
export type ReturnStops = Map<string, Stop>;

/** A box that cannot take records now, or whose chart moved under the batch, takes them later. */
function passesByItself(error: unknown): boolean {
  if (codeOf(error) === "node.read_only") return true;
  return (
    isAppError(error) &&
    hasCode(error, "handover.return_refused") &&
    ["activating", "membership changed"].includes(error.params.reason)
  );
}

/** Runs `receive` for a batch from a box this one trusts, and keeps whether its return is stopped. */
export async function watchReturn(
  deps: ReturnRecordsDeps & { returnStops: ReturnStops },
  raw: unknown,
  receive: (
    sender: Awaited<ReturnType<typeof checkedSender>>,
  ) => Promise<{ accounted: boolean; reply(): Promise<Response> }>,
): Promise<Response> {
  const sender = await checkedSender(deps, raw);
  const { body, source } = sender;
  const stops = deps.returnStops;
  const others = body.part === "others";
  const key = `${source} ${others ? "others" : "own"}`;
  const hours = deps.modules.some((row) => row.name === body.module && row.fiscal === undefined);
  const refused = (why: Why) => {
    const since = stops.get(key)?.since ?? deps.now?.() ?? new Date();
    stops.set(key, { nodeId: source, since, why: hours ? "hours" : why });
  };
  let done = false;
  try {
    const { accounted, reply } = await receive(sender);
    const last = body.index === (body.count as number) - 1;
    // The old box sends nothing past a batch not accounted for. After the last of its own, every
    // invoice is here all the same; of an earlier box's, a correction was held back. It does step
    // over an earlier box's record clash, so a last batch that goes in clears that stop.
    done = last && (accounted || !others);
    if (done) stops.delete(key);
    else if (!accounted) refused(others ? undefined : "differs");
    return await reply();
  } catch (error) {
    if (!done && !passesByItself(error))
      refused(codeOf(error) === "fiscal.return_clock_ahead" ? "clock" : undefined);
    throw error;
  }
}

export function returnStopAlertSource(stops: ReturnStops): AlertSource {
  return {
    area: "fiscal",
    permission: "fiscal.view",
    async read({ tx }) {
      const alerts = new Map<string, OngoingAlert>();
      for (const { nodeId, since, why } of await listedStops(tx, stops)) {
        const shown = alerts.get(nodeId);
        if (shown && (why === "hours" || shown.params.hours !== true)) continue;
        const [box] = await tx.select({ name: nodes.name }).from(nodes).where(eq(nodes.id, nodeId));
        alerts.set(nodeId, {
          key: `handover.return_stopped:${nodeId}`,
          code: "handover.return_stopped",
          severity: "error",
          since: since.toISOString(),
          screen: "servers",
          params: {
            box: box!.name,
            hours: why === "hours",
            clock: why === "clock",
            differs: why === "differs",
          },
        });
      }
      return [...alerts.values()];
    },
  };
}

async function listedStops(tx: Transaction, stops: ReturnStops) {
  const chart = stops.size > 0 ? await readNodeMembership(tx) : null;
  return [...stops.values()].filter(({ nodeId }) => {
    const listed = chart?.body.nodes.find((row) => row.nodeId === nodeId);
    return listed !== undefined && listed.standing !== "evicted";
  });
}

export async function refusedInvoices(tx: Transaction, stops: ReturnStops) {
  return (await listedStops(tx, stops)).some(({ why }) => why !== "hours" && why !== "clock");
}
