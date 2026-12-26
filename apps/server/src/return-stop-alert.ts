import { eq } from "drizzle-orm";
import { nodes, readNodeMembership } from "@waitron/db";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import { codeOf } from "@waitron/server-kit";
import { hasCode, isAppError } from "@waitron/shared";
import { checkedSender } from "./return-records-check.js";
import type { ReturnRecordsDeps } from "./return-records.js";
import "./errors.js";

type Why = { hours: boolean; clock: boolean; differs: boolean };
type Stop = { nodeId: string; index: number; since: Date; why: Why };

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
export async function watchReturn<T>(
  deps: ReturnRecordsDeps & { returnStops: ReturnStops },
  raw: unknown,
  receive: (
    sender: Awaited<ReturnType<typeof checkedSender>>,
    answered: (accounted: boolean) => void,
  ) => Promise<T>,
): Promise<T> {
  const sender = await checkedSender(deps, raw);
  const { body, source } = sender;
  const stops = deps.returnStops;
  const key = `${source} ${body.part === "others" ? "others" : "own"}`;
  const index = Number(body.index);
  const last = index === Number(body.count) - 1;
  const hours = !deps.modules.some((row) => row.name === body.module && row.fiscal !== undefined);
  const refused = (clock: boolean, differs: boolean) => {
    const since = stops.get(key)?.since ?? deps.now?.() ?? new Date();
    stops.set(key, { nodeId: source, index, since, why: { hours, clock, differs } });
  };
  try {
    return await receive(sender, (accounted) => {
      // The old box stops at an answer that says its rows differ, though this batch is stored.
      if (!accounted && !last) refused(false, !hours);
      // Every retry starts again at the first batch, so an earlier one going in proves nothing.
      else if (last || index >= (stops.get(key)?.index ?? 0)) stops.delete(key);
    });
  } catch (error) {
    if (!passesByItself(error)) refused(codeOf(error) === "fiscal.return_clock_ahead", false);
    throw error;
  }
}

export function returnStopAlertSource(stops: ReturnStops): AlertSource {
  return {
    area: "fiscal",
    permission: "fiscal.view",
    async read({ tx }) {
      const alerts = new Map<string, OngoingAlert>();
      const chart = stops.size > 0 ? await readNodeMembership(tx) : null;
      for (const { nodeId, since, why } of stops.values()) {
        const listed = chart?.body.nodes.find((row) => row.nodeId === nodeId);
        if (listed === undefined || listed.standing === "evicted" || alerts.has(nodeId)) continue;
        const [box] = await tx.select({ name: nodes.name }).from(nodes).where(eq(nodes.id, nodeId));
        alerts.set(nodeId, {
          key: `handover.return_stopped:${nodeId}`,
          code: "handover.return_stopped",
          severity: "error",
          since: since.toISOString(),
          screen: "servers",
          params: { box: box!.name, ...why },
        });
      }
      return [...alerts.values()];
    },
  };
}
