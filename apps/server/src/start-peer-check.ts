import { eq } from "drizzle-orm";
import type { KeyRing } from "@waitron/credentials";
import {
  nodes,
  readMembershipTrustSet,
  readNodeMembership,
  withNodeTransaction,
  type Database,
  type NodeDatabase,
  type NodeTransaction,
} from "@waitron/db";
import {
  standingOf,
  servingPrimaryNodeId,
  type SignedMembershipDocument,
} from "@waitron/membership";
import {
  readHandoverRestriction,
  readMirrorLink,
  readOpenHandoverOperation,
  readPairLink,
  recordHandoverRestrictionTx,
  type HandoverOperation,
  type HandoverRestriction,
} from "@waitron/node-db";
import { codeOf } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import {
  askPeerStatus,
  checkPeersAtStart,
  persistingAccept,
  readTillMembership,
  readVenueAuthority,
  type PeerAnswer,
  type SilentReason,
  type StartCheckResult,
} from "./boot-peer-check.js";
import { proposePrimaryChartAddress } from "./chart-address.js";
import { finishInterruptedActivation } from "./handover-activation-repair.js";
import { peerKeyOf, signAsThisBox } from "./handover-signing.js";
import { abandonHandover, type HandoverRefusal } from "./handover-store.js";
import type { Logger } from "./logger.js";
import type { MainAskResult } from "./main-silence-watch.js";
import { CheckedAddresses, type BoxLookup } from "./mirror-bundle-fetch.js";
import { readableTurn, type PairTurn } from "./pair-turn.js";
import { postMembershipChart } from "./membership-post.js";
import { firstStartPending } from "./restore-flow.js";
import { trimTrailingSlashes } from "./trim-trailing-slashes.js";
import { readActivatedFrom, saveVerifiedMembership, renewTakeover } from "./node-membership-api.js";
import "./errors.js";

const START_CHECK_TIMEOUT_MS = 5000;

interface NodeDeps {
  node: NodeDatabase;
  nodeId: string;
}

/** Closes a source operation that is still at `prepared` as `abandoned`, storing `code`. */
async function closePreparedSource(deps: NodeDeps, code: HandoverRefusal["code"]): Promise<void> {
  const open = await readOpenHandoverOperation(deps.node, deps.nodeId);
  if (open !== null && open.role === "source" && open.state === "prepared")
    await abandonHandover(deps, open.operationId, { code, params: {} });
}

/**
 * The repairs a non-mirror box makes before it asks its peers. A source operation still at
 * `prepared` never stepped down (the stepdown writes the next state and the restriction in one
 * node transaction, `handover-stepdown.ts` `writeRestriction`), so no copy of it can have been
 * accepted: it closes as `abandoned`. A destination's lost `activated` record is written here, ahead
 * of `readActivatedFrom`, so that operation's source is in the set.
 */
export async function repairAtStart(deps: NodeDeps & { db: Database }): Promise<void> {
  await closePreparedSource(deps, "handover.restarted_before_stepdown");
  await finishInterruptedActivation(deps);
}

/**
 * The same closing for a box a newer chart has stepped down, whose stored refusal must not say it
 * keeps selling. It never stops a start: a restricted box still answers its successor, and the
 * operation stays `prepared` until a later start's write succeeds.
 */
export async function closeSupersededOperation(deps: NodeDeps, log: Logger): Promise<void> {
  try {
    await closePreparedSource(deps, "handover.superseded_during_start");
  } catch (error) {
    log("error", "handover.superseded_close_failed", { errorCode: codeOf(error) });
  }
}

/** Whether `open`, this box's open operation, is one in which this box is the source. */
export function isOpenSourceOperation(
  open: HandoverOperation | null,
): open is HandoverOperation & { role: "source" } {
  return open !== null && open.role === "source";
}

/**
 * The box this one knows it handed over to: its restriction's successor, else the destination of
 * an open operation in which it is the source; `null` when it knows of no handover.
 */
export async function knownHandoverSuccessor(
  node: NodeDatabase | NodeTransaction,
  nodeId: string,
): Promise<string | null> {
  const restriction = await readHandoverRestriction(node, nodeId);
  if (restriction !== null) return restriction.successorNodeId;
  const open = await readOpenHandoverOperation(node, nodeId);
  return isOpenSourceOperation(open) ? open.destinationNodeId : null;
}

export { readActivatedFrom };

async function joined(db: Database, nodeId: string): Promise<boolean> {
  const rows = await db.select({ id: nodes.id }).from(nodes).where(eq(nodes.id, nodeId));
  return rows.length > 0;
}

/**
 * Whom a superseded box names: the serving primary of the chart it now holds, unless that is this
 * box (a peer's takeover can arrive before its chart), then the first peer whose own operation
 * stopped this box, then the serving primary of a peer's chart that stopped it (`chartOf`), which
 * the box does not hold when it is at the held term. `null` comes only from a newer chart that
 * fences this box and names no other serving primary, which the check handed to be saved: boot
 * then takes Ruling R7's path, with no restriction, and the held chart decides.
 */
export function successorAfterCheck(
  held: SignedMembershipDocument | null,
  nodeId: string,
  answers: readonly PeerAnswer[],
  chartOf: (peerId: string) => SignedMembershipDocument | undefined = () => undefined,
): string | null {
  const primary = held === null ? undefined : servingPrimaryNodeId(held);
  if (primary !== undefined && primary !== nodeId) return primary;
  const byOperation = answers.find((a) => a.answer === "F" && a.byOperation);
  if (byOperation !== undefined) return byOperation.nodeId;
  for (const a of answers) {
    const chart = a.answer === "F" ? chartOf(a.nodeId) : undefined;
    const named = chart === undefined ? undefined : servingPrimaryNodeId(chart);
    if (named !== undefined && named !== nodeId) return named;
  }
  return null;
}

export interface StartPeerCheckDeps {
  db: Database;
  node: NodeDatabase;
  ring: KeyRing;
  nodeId: string;
  /** Holds `tls/ca.crt`, the venue authority every peer's certificate must verify under. */
  stateDir: string;
  /** Used for this box's own address only when the held chart has no entry for it. */
  advertisedOrigin: string;
  publishAddress?: boolean;
  watching?: boolean;
  log: Logger;
  timeoutMs?: number;
  fetch?: typeof fetch;
  lookup?: BoxLookup;
}

export function createMainBoxAsk(
  deps: NodeDeps & { db: Database; ring: KeyRing },
  config: { stateDir: string; managementOrigin: string },
  lookup?: BoxLookup,
  /** Told each ask's turn: `null` for none, for silence, and from a box this one does not follow. */
  hear?: (turn: PairTurn | null) => void,
): (mainId: string) => Promise<MainAskResult> {
  const { db, nodeId } = deps;
  let mainAskAuthority: Promise<string | undefined> | undefined;
  const checked = lookup === undefined ? undefined : new CheckedAddresses();
  return async (mainId) => {
    const held = await readNodeMembership(db);
    const main = held?.body.nodes.find((n) => n.nodeId === mainId);
    const own = held?.body.nodes.find((n) => n.nodeId === nodeId);
    const authority = await (mainAskAuthority ??= readVenueAuthority(config.stateDir));
    let reason: SilentReason = "not_established";
    const answer = await askPeerStatus({
      sign: (body) => signAsThisBox(deps, "query", body),
      publicKeyOf: await peerKeyOf(deps, held),
      ownOrigin: own?.contactUrl || config.managementOrigin,
      authorityOf: () => authority,
      lookup,
      checked,
      onSilent: (_id, why) => {
        reason = why;
      },
    })({ nodeId: mainId, url: main?.contactUrl ?? "", standing: "serving-primary" });
    if (hear) {
      const link = answer?.turn === undefined ? null : await readPairLink(deps.node, nodeId);
      const isFollowed = link?.role === "serves" && link.peerNodeId === mainId;
      hear(isFollowed ? readableTurn(answer?.turn) : null);
    }
    return answer === null ? reason : "answered";
  };
}

export interface StartPeerCheckOutcome {
  result: StartCheckResult;
  pauseSales?: true;
  reply?: { urls: readonly string[]; main?: "manual" | "automatic" };
  peerAnswered?: true;
  hasCountedPeer?: true;
  /** For `superseded`, the box the restriction names, or `null` (see `successorAfterCheck`). */
  successorNodeId: string | null;
  plannedOperationId?: string;
  /** For `wait`, the joined boxes whose silence made this box wait. */
  waitingOn?: readonly string[];
}

/** The start check on a non-mirror box, with the real transport, trust and stores. */
export async function runStartPeerCheck(deps: StartPeerCheckDeps): Promise<StartPeerCheckOutcome> {
  const first = await checkStartupPeers(deps);
  if (first.outcome.result !== "proceed" || !first.outcome.hasCountedPeer || !deps.publishAddress)
    return first.outcome;
  if ((await firstStartPending(deps.stateDir)) !== null) return first.outcome;
  const proposal = await proposePrimaryChartAddress(deps).catch((error: unknown) => {
    deps.log("warn", "membership.address_refresh_failed", { errorCode: codeOf(error) });
    return undefined;
  });
  if (proposal === undefined) return first.outcome;
  const { peer, held, document } = proposal;
  const waiting: StartPeerCheckOutcome = {
    result: "wait",
    hasCountedPeer: true,
    peerAnswered: true,
    waitingOn: [peer.nodeId],
    reply: { urls: [peer.contactUrl] },
    successorNodeId: null,
  };
  const ca = await first.authority;
  const peerChart = first.agreedChart(peer.nodeId);
  if (
    ca === undefined ||
    peerChart === undefined ||
    (peerChart.body.term >= held.body.term && peerChart.signature !== held.signature)
  )
    return waiting;
  // The spare saves first. If delivery's acknowledgement is lost, its signed status can still
  // confirm the chart and the ordinary start check can save it here.
  try {
    const { accepted, status } = await postMembershipChart(
      trimTrailingSlashes(peer.contactUrl),
      document,
      {
        ca,
        lookup: deps.lookup,
        signal: AbortSignal.timeout(deps.timeoutMs ?? START_CHECK_TIMEOUT_MS),
      },
    );
    if (!accepted) deps.log("warn", "membership.address_refresh_failed", { status });
  } catch (error) {
    deps.log("warn", "membership.address_refresh_failed", { errorCode: codeOf(error) });
  }
  const second = await checkStartupPeers(deps);
  if (second.outcome.result !== "proceed") return second.outcome;
  if (second.agreedChart(peer.nodeId)?.signature !== document.signature) return waiting;
  return (await readNodeMembership(deps.db))?.signature === document.signature
    ? second.outcome
    : waiting;
}

async function checkStartupPeers(deps: StartPeerCheckDeps) {
  const { db, node, ring, nodeId } = deps;
  const timeoutMs = deps.timeoutMs ?? START_CHECK_TIMEOUT_MS;
  const [held, trustSet, activatedFrom, open] = await Promise.all([
    readNodeMembership(db),
    readMembershipTrustSet(db),
    readActivatedFrom(node, nodeId),
    readOpenHandoverOperation(node, nodeId),
  ]);
  if (held === null && (await readMirrorLink(node, nodeId)) !== null)
    throw new AppError("node.membership_missing", {});
  const ownEntry = held?.body.nodes.find((n) => n.nodeId === nodeId);
  let answers: readonly PeerAnswer[] = [];
  let keyOf: Promise<(id: string) => string | undefined> | undefined;
  let authority: Promise<string | undefined> | undefined;
  const askWhy = new Map<string, SilentReason>();
  const charts = new Map<string, SignedMembershipDocument>();
  const unknownTo = new Set<string>();
  const signedReplies = new Set<string>();
  let removedByReplacement = false;
  const decision = await checkPeersAtStart({
    watching: deps.watching === true,
    unknownTo,
    held,
    nodeId,
    ownOrigin: ownEntry?.contactUrl ?? deps.advertisedOrigin,
    joined: (id) => joined(db, id),
    activatedFrom,
    ask: async (peer) => {
      // Read only when a peer is asked: a box whose chart lists no other box needs no key.
      keyOf ??= peerKeyOf({ db, node, ring, nodeId });
      authority ??= readVenueAuthority(deps.stateDir);
      const venueAuthority = await authority;
      const status = await askPeerStatus({
        sign: (body) => signAsThisBox({ node, ring, nodeId }, "query", body),
        publicKeyOf: await keyOf,
        authorityOf: () => venueAuthority,
        onUnknown: () => unknownTo.add(peer.nodeId),
        onSilent: (id, reason) => askWhy.set(id, reason),
        ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
        lookup: deps.lookup,
        timeoutMs,
      })(peer);
      if (status !== null) signedReplies.add(peer.nodeId);
      if (status?.heldMembership != null) charts.set(peer.nodeId, status.heldMembership);
      return status;
    },
    readRefusalChart: async (peer, signal) => {
      if (askWhy.get(peer.nodeId) !== "refused") return null;
      const ca = await authority;
      if (
        unknownTo.has(peer.nodeId) &&
        peer.standing === "sell-only" &&
        held?.signerNodeId === nodeId &&
        standingOf(held, nodeId) === "serving-primary" &&
        (ca !== undefined || peer.url.startsWith("http://"))
      ) {
        const offer = await postMembershipChart(trimTrailingSlashes(peer.url), held, {
          ca: ca ?? "",
          signal,
          lookup: deps.lookup,
        }).catch(() => null);
        if (offer?.accepted) {
          unknownTo.delete(peer.nodeId);
          return null;
        }
      }
      const chart = await readTillMembership(peer.url, ca, signal, deps.lookup);
      if (chart !== null) charts.set(peer.nodeId, chart);
      return chart;
    },
    accept: persistingAccept({
      held,
      trustSet,
      persist: async (doc) => {
        if (standingOf(doc, nodeId) === "evicted") {
          // A running box only pauses. A stopped box must remember its replacement's
          // own removal even after that replacement falls silent.
          const stop = await readHandoverRestriction(node, nodeId);
          if (
            stop?.successorNodeId !== doc.signerNodeId ||
            charts.get(doc.signerNodeId) !== doc ||
            !emergencyStop(stop, held)
          )
            return;
          removedByReplacement = (await saveVerifiedMembership(db, doc)).verdict.accepted;
          return;
        }
        if (!(await renewTakeover(deps, doc, activatedFrom))) await saveVerifiedMembership(db, doc);
      },
    }),
    openOperation: isOpenSourceOperation(open),
    timeoutMs,
    onAnswers: (a) => (answers = a),
  });
  const result = removedByReplacement ? "superseded" : decision;
  deps.log(deps.watching ? "debug" : "info", "handover.start_check", {
    result,
    peers: answers.map(({ nodeId: id, answer, counted, why }) => ({
      nodeId: id,
      answer,
      counted,
      ...(why === undefined ? {} : { why: why === "no_answer" ? (askWhy.get(id) ?? why) : why }),
    })),
  });
  const replying = answers.filter((a) => a.answer === "pause" || signedReplies.has(a.nodeId));
  const urls =
    held?.body.nodes
      .filter((n) => replying.some((a) => a.nodeId === n.nodeId))
      .map((n) => n.contactUrl) ?? [];
  const automatic = !isOpenSourceOperation(open) && !answers.some((a) => a.counted);
  const reply: StartPeerCheckOutcome["reply"] = { urls };
  if (replying.length === 1 && replying[0]?.verifiedMain)
    reply.main = automatic ? "automatic" : "manual";
  const planned = answers.find((a) => a.plannedOperationId !== undefined);
  const outcome: StartPeerCheckOutcome = {
    ...(planned && { plannedOperationId: planned.plannedOperationId }),
    result,
    ...(result === "wait" && replying.length ? { peerAnswered: true as const, reply } : {}),
    ...(result === "wait" && answers.some((a) => a.answer === "pause")
      ? { pauseSales: true as const }
      : {}),
    ...(answers.some((answer) => answer.counted) ? { hasCountedPeer: true as const } : {}),
    ...(result === "wait"
      ? {
          waitingOn: answers
            .filter((a) => a.answer === "pause" || (a.counted && a.answer === "S"))
            .map((a) => a.nodeId),
        }
      : {}),
    successorNodeId:
      result === "superseded"
        ? successorAfterCheck(await readNodeMembership(db), nodeId, answers, (id) => charts.get(id))
        : null,
  };
  return {
    outcome,
    authority,
    agreedChart: (id: string) => {
      const answer = answers.find((entry) => entry.nodeId === id);
      if (answer?.counted && (answer.answer === "=" || answer.answer === "N"))
        return charts.get(id);
    },
  };
}

/** Writes nothing when a restriction is already recorded: nothing may rewrite one. */
export async function recordSupersededAtStart(
  deps: NodeDeps,
  successorNodeId: string,
  membershipTerm: number,
  operationId: string | null = null,
): Promise<void> {
  await withNodeTransaction(deps.node, async (tx) => {
    if ((await readHandoverRestriction(tx, deps.nodeId)) !== null) return;
    await recordHandoverRestrictionTx(tx, {
      nodeId: deps.nodeId,
      operationId,
      kind: "superseded",
      successorNodeId,
      membershipTerm,
    });
  });
}

// A backup stop names a term ahead of the held list. A planned switch has an operation id.
// Our own list can still be current when the spare declares an emergency before signing,
// or already renewed if we crashed between signing and clearing the stop.
export function emergencyStop(
  stop: HandoverRestriction | null,
  held: SignedMembershipDocument | null,
) {
  if (
    !stop ||
    stop.kind !== "superseded" ||
    stop.operationId !== null ||
    !held ||
    held.body.term < stop.membershipTerm ||
    held.body.revoked?.includes(stop.nodeId)
  )
    return false;
  const main = servingPrimaryNodeId(held);
  return (
    (main === stop.successorNodeId &&
      held.signerNodeId === main &&
      standingOf(held, stop.nodeId) === "sell-only") ||
    (main === stop.nodeId &&
      held.signerNodeId === main &&
      standingOf(held, stop.successorNodeId) === "serving-secondary")
  );
}
