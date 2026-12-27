import { eq } from "drizzle-orm";
import { nodes, readNodeMembership, type Transaction } from "@waitron/db";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import { codeOf } from "@waitron/server-kit";
import { hasCode, isAppError } from "@waitron/shared";
import { checkedSender } from "./return-records-check.js";
import type { ReturnRecordsDeps } from "./return-records.js";
import "./errors.js";

type Why = "hours" | "clock" | "differs" | undefined;
type Bill = { invoice: string; document: string; payment?: boolean };
type Stop = { nodeId: string; since: Date; why: Why; missed?: boolean; bill?: Bill };

/** The returns this box is refusing, one for each part a box sends. Kept in memory, so a refusal
 * that rolls its batch back cannot take the alert with it. */
export type ReturnStops = Map<string, Stop> & { refusedInvoices?: Set<string> };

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
    paymentWaiting: (bill: Bill) => void,
  ) => Promise<{ accounted: boolean; reply(): Promise<Response> }>,
): Promise<Response> {
  const sender = await checkedSender(deps, raw);
  const { body, source } = sender;
  const stops = deps.returnStops;
  const others = body.part === "others";
  const key = `${source} ${others ? "others" : "own"}`;
  const hours = deps.modules.some((row) => row.name === body.module && row.fiscal === undefined);
  const refused = (why: Why) => {
    if (!hours && why !== "clock") (stops.refusedInvoices ??= new Set()).add(source);
    const prior = stops.get(key);
    if (hours && prior?.missed) {
      if (prior.bill) prior.bill.payment = true;
      return;
    }
    const since = stops.get(key)?.since ?? deps.now?.() ?? new Date();
    stops.set(key, { nodeId: source, since, why: hours ? "hours" : why });
  };
  let done = false;
  try {
    let bill = body.index === 0 ? undefined : stops.get(key)?.bill;
    const { accounted, reply } = await receive(sender, (waiting) => {
      bill ??= waiting;
    });
    const last = body.index === (body.count as number) - 1;
    // A later invoice can arrive before an earlier payment fits. Only a fresh pass clears that gap.
    const missed = !others && body.index !== 0 && stops.get(key)?.missed;
    done = last && accounted && !missed;
    if (done) {
      stops.delete(key);
      // Earlier boxes go first. A later batch can succeed despite an earlier invoice clash.
      if (!others && !stops.has(`${source} others`)) stops.refusedInvoices?.delete(source);
    } else if (!accounted) {
      refused(others ? undefined : "differs");
      if (!others) stops.get(key)!.missed = true;
    } else if (body.index === 0 && stops.has(key)) stops.get(key)!.missed = false;
    const stop = stops.get(key);
    if (stop) stop.bill = bill && { ...bill, payment: last };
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
      const listed = await listedBoxes(tx, stops.size);
      if (!listed) return [];
      for (const { nodeId, since, why, bill } of stops.values()) {
        if (!listed(nodeId)) continue;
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
            ...bill,
          },
        });
      }
      return [...alerts.values()];
    },
  };
}

async function listedBoxes(tx: Transaction, size: number) {
  const chart = size > 0 ? await readNodeMembership(tx) : null;
  if (!chart) return null;
  return (nodeId: string) => {
    const listed = chart.body.nodes.find((row) => row.nodeId === nodeId);
    return listed !== undefined && listed.standing !== "evicted";
  };
}

export async function refusedInvoices(tx: Transaction, stops: ReturnStops) {
  const refused = stops.refusedInvoices;
  if (!refused?.size) return false;
  const listed = await listedBoxes(tx, refused.size);
  if (!listed) return false;
  for (const id of refused) if (!listed(id)) refused.delete(id);
  return refused.size > 0;
}
