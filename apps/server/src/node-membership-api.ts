import { mintNextMembershipDocument, type MintDeps } from "./membership-mint.js";
import { and, eq, inArray } from "drizzle-orm";
import { ACTIVATED_OR_LATER } from "@waitron/handover";
import { peerBodyLimit } from "./peer-route-limits.js";
import type { Context, Hono } from "hono";
import { EMERGENCY_CHART_MAX_BYTES } from "@waitron/contract";
import {
  persistNodeMembershipIfNewerTx,
  readMembershipTrustSetTx,
  readMembershipTrustSet,
  readNodeMembership,
  withTransaction,
  type Database,
  type NodeDatabase,
} from "@waitron/db";
import {
  acceptMembershipDocument,
  canonicalize,
  isFencedStanding,
  isMembershipDocument,
  servingPrimaryNodeId,
  standingOf,
  type AcceptResult,
  type CanonicalValue,
  type SignedMembershipDocument,
} from "@waitron/membership";
import { nodeHandoverOperations, readHandoverRestriction } from "@waitron/node-db";
import { codeOf, createErrorBoundary, readRawJsonBody } from "@waitron/server-kit";
import type { StepDownRequest, StepDownResult } from "./handover-stepdown.js";
import type { Logger } from "./logger.js";

/** The source of every operation this box activated as destination, open or closed. */
export async function readActivatedFrom(
  node: NodeDatabase,
  nodeId: string,
): Promise<ReadonlySet<string>> {
  const rows = await node
    .select({ sourceNodeId: nodeHandoverOperations.sourceNodeId })
    .from(nodeHandoverOperations)
    .where(
      and(
        eq(nodeHandoverOperations.nodeId, nodeId),
        eq(nodeHandoverOperations.role, "destination"),
        inArray(nodeHandoverOperations.state, [...ACTIVATED_OR_LATER]),
      ),
    );
  return new Set(rows.map((r) => r.sourceNodeId));
}

// Only the takeover list calls the other box sell-only. The old main box must
// accept that list, never answer it with another increase.
export async function renewTakeover(
  deps: NodeMembershipApiDeps,
  doc: SignedMembershipDocument,
  sources?: ReadonlySet<string>,
) {
  const { db, node, nodeId, ring } = deps;
  if (
    standingOf(doc, nodeId) !== "serving-secondary" ||
    !(sources ?? (await readActivatedFrom(node, nodeId))).has(doc.signerNodeId)
  )
    return false;
  const held = await readNodeMembership(db);
  if (
    !held ||
    servingPrimaryNodeId(held) !== nodeId ||
    standingOf(held, doc.signerNodeId) !== "sell-only"
  )
    return false;
  if (
    !ring ||
    !acceptMembershipDocument(doc, held.body.term, await readMembershipTrustSet(db), held).accepted
  )
    return true;

  const renewed = await mintNextMembershipDocument(
    { db, node, ring },
    {
      heldDocument: held,
      nodes: held.body.nodes,
      signerNodeId: nodeId,
      minTerm: doc.body.term + 1,
      verifyHeld: "stored-keys",
    },
  );
  await withTransaction(db, async (tx) => {
    const current = await readNodeMembership(tx);
    if (!matchesHeld(held, current)) return;
    const trust = await readMembershipTrustSetTx(tx);
    if (acceptMembershipDocument(doc, held.body.term, trust, held).accepted)
      await persistNodeMembershipIfNewerTx(tx, renewed);
  });
  return true;
}

export interface NodeMembershipApiDeps {
  db: Database;
  node: NodeDatabase;
  nodeId: string;
  ring?: MintDeps["ring"];
  /** The full start's stepdown; a start without one only holds the chart. */
  stepDown?: (request: StepDownRequest) => Promise<StepDownResult>;
  /** Whether this box is selling now: not a mirror, and not fenced when it started. */
  selling?: () => boolean;
}

function documentOf(raw: unknown): SignedMembershipDocument | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  return ((raw as { document?: unknown }).document ?? null) as SignedMembershipDocument | null;
}

/**
 * Verifies `incoming` against the chart and keys held now and saves it when it is strictly newer,
 * in one venue transaction, so no chart or key can change between the verdict and the save.
 * Answers the verdict and the chart held when that transaction ends. With `fromSpareOnly`, it also
 * refuses a signer that the held chart does not name as the spare.
 */
export function saveVerifiedMembership(
  db: Database,
  incoming: SignedMembershipDocument,
  fromSpareOnly = false,
): Promise<{
  verdict: AcceptResult | { accepted: false; reason: "signer_not_spare" };
  held: SignedMembershipDocument | null;
}> {
  return withTransaction(db, async (tx) => {
    const held = await readNodeMembership(tx);
    const trustSet = await readMembershipTrustSetTx(tx);
    // Judged against the chart held before it: a retirement chart is signed by the node it evicts.
    const verdict = acceptMembershipDocument(incoming, held?.body.term ?? null, trustSet, held);
    if (!verdict.accepted) return { verdict, held };
    if (
      fromSpareOnly &&
      (held === null || standingOf(held, incoming.signerNodeId) !== "serving-secondary")
    )
      return { verdict: { accepted: false, reason: "signer_not_spare" }, held };
    if (await persistNodeMembershipIfNewerTx(tx, incoming)) return { verdict, held: incoming };
    return { verdict: { accepted: false, reason: "not_newer" }, held };
  });
}

function matchesHeld(incoming: SignedMembershipDocument, held: SignedMembershipDocument | null) {
  return (
    held !== null &&
    canonicalize(incoming as unknown as CanonicalValue) ===
      canonicalize(held as unknown as CanonicalValue)
  );
}

async function stepDownIfFenced(
  deps: NodeMembershipApiDeps,
  held: SignedMembershipDocument,
  self?: Context,
): Promise<void> {
  // The chart is saved in venue.db before stepdown writes node.db. A replay can finish that write.
  if (
    deps.stepDown === undefined ||
    deps.selling?.() !== true ||
    !isFencedStanding(standingOf(held, deps.nodeId)) ||
    (await readHandoverRestriction(deps.node, deps.nodeId)) !== null
  )
    return;
  try {
    await deps.stepDown({
      kind: "superseded",
      successorNodeId: servingPrimaryNodeId(held) ?? null,
      membershipTerm: held.body.term,
      ...(self === undefined ? {} : { self }),
    });
  } catch (error) {
    // Another chart's stepdown can record its restriction while this one waits.
    if (codeOf(error) !== "handover.restriction_conflict") throw error;
  }
}

export function readCloudChart(encoded: unknown): SignedMembershipDocument | undefined {
  if (typeof encoded !== "string") return;
  const bytes = Buffer.from(encoded, "base64url");
  if (bytes.length > EMERGENCY_CHART_MAX_BYTES || bytes.toString("base64url") !== encoded) return;
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (isMembershipDocument(value)) return value;
  } catch {
    return;
  }
}

export async function applyCloudEmergencyChart(
  deps: NodeMembershipApiDeps,
  encoded: unknown,
  log: Logger,
): Promise<boolean> {
  const refuse = (reason: string) => {
    log("warn", "cloud.emergency_chart_refused", { reason });
    return false;
  };
  const chart = readCloudChart(encoded);
  if (!chart) return refuse("malformed");
  const { nodes } = chart.body;
  if (
    !isFencedStanding(standingOf(chart, deps.nodeId)) ||
    servingPrimaryNodeId(chart) !== chart.signerNodeId ||
    nodes.filter((entry) => entry.standing === "serving-primary").length !== 1 ||
    new Set(nodes.map((entry) => entry.nodeId)).size !== nodes.length
  )
    return refuse("standings");
  const { verdict, held } = await saveVerifiedMembership(deps.db, chart, true);
  if (held !== null) await stepDownIfFenced(deps, held);
  // A repeat after an interrupted stepdown finds this same list already held.
  if (!verdict.accepted && (verdict.reason !== "not_newer" || !matchesHeld(chart, held)))
    return refuse(verdict.reason === "invalid" ? verdict.failure : verdict.reason);
  return true;
}

/**
 * `POST /api/node/membership` acknowledges a chart just saved or already held if it verifies
 * against current trust. If the held chart fences a selling box, a repeat can repair a stepdown
 * that failed after the chart was saved.
 */
export function mountNodeMembershipApi(app: Hono, deps: NodeMembershipApiDeps, log: Logger): void {
  const run = createErrorBoundary({}, "node-membership.failed");

  app.use("/api/node/membership", peerBodyLimit(262144));
  app.post("/api/node/membership", (c) =>
    run(c, log, async () => {
      const incoming = documentOf(await readRawJsonBody<unknown>(c));
      if (incoming === null) return c.json({ accepted: false }, 200);
      // A till can repeat a removal after the other box went offline. Only the peer check knows it answered.
      if (
        deps.selling?.() === true &&
        isMembershipDocument(incoming) &&
        standingOf(incoming, deps.nodeId) === "evicted" &&
        (await readHandoverRestriction(deps.node, deps.nodeId)) === null
      )
        return c.json({ accepted: false }, 200);
      if (isMembershipDocument(incoming) && (await renewTakeover(deps, incoming)))
        return c.json({ accepted: false }, 200);
      const { verdict, held: now } = await saveVerifiedMembership(deps.db, incoming);
      if (!verdict.accepted && verdict.reason !== "not_newer")
        return c.json({ accepted: false }, 200);
      const accepted = verdict.accepted || matchesHeld(incoming, now);
      if (now !== null) await stepDownIfFenced(deps, now, c);
      return c.json({ accepted }, 200);
    }),
  );
}
