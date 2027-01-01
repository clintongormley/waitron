import { peerBodyLimit } from "./peer-route-limits.js";
import type { Context, Hono } from "hono";
import type { KeyRing } from "@waitron/credentials";
import { readNodeMembership, type Database, type NodeDatabase } from "@waitron/db";
import {
  refuseRequest,
  isOperationId,
  verifyEnvelope,
  type HandoverRole,
  type HandoverState,
} from "@waitron/handover";
import type { CanonicalValue, SignedMembershipDocument } from "@waitron/membership";
import {
  readHandoverOperation,
  readHandoverRestriction,
  readOpenHandoverOperation,
  readPairLink,
  type HandoverOperation,
} from "@waitron/node-db";
import { codeOf, createErrorBoundary, readRawJsonBody } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { plannedHandoverSourceReader } from "./cloud-client.js";
import {
  readEmergencySpareBinding,
  type EmergencySpareBinding,
  type EmergencySpareReply,
} from "./cloud-emergency-spare.js";
import { confirmCloudHandover } from "./cloud-handover-confirmation.js";
import { readCloudHandoverKeys, type CloudHandoverKeys } from "./cloud-handover-keys.js";
import { peerKeyOf, signAsThisBox } from "./handover-signing.js";
import type { PairTurn } from "./pair-turn.js";
import type { PeerUpgrade } from "./peer-status-upgrade.js";
import type { FollowProgress } from "@waitron/stream";
import type { Logger } from "./logger.js";
import "./errors.js";

export interface PeerStatusApiDeps {
  db: Database;
  node: NodeDatabase;
  ring: KeyRing;
  nodeId: string;
  /** Set only by the latch start: never inferred from a missing chart, which a lost venue.db also has. */
  joining?: boolean;
  readFollow?: () => FollowProgress | null;
  followNow?: () => Date;
  readUpgrade?: () => PeerUpgrade;
  /** Told only to the spare this box is sending its copy to. */
  readTurn?: () => PairTurn | null;
  readEmergencySpare?: (
    binding: EmergencySpareBinding,
    signerNodeId: string,
  ) => Promise<EmergencySpareReply | undefined>;
}

export type PeerQueryPurpose = "status" | "indicator" | "final-copy";

export interface PeerQueryBody {
  nonce: string;
  atMs: number;
  operationId?: string;
  /**
   * The route this query is for, present exactly when `operationId` is, so a query signed for one
   * route opens no other.
   */
  purpose?: PeerQueryPurpose;
}

type CloudHandoverQuery = {
  purpose: "cloud-handover";
  operationId: string;
  nonce: string;
  atMs: number;
  cloudKeys: CloudHandoverKeys;
};

type EmergencySpareQuery = Pick<PeerQueryBody, "nonce" | "atMs"> & {
  purpose: "cloud-emergency-spare";
  operationId?: never;
  binding: EmergencySpareBinding;
};

export interface PeerOperationStatus {
  operationId: string;
  role: HandoverRole;
  scenario: "controlled" | "emergency";
  state: HandoverState;
  sourceNodeId: string;
  destinationNodeId: string;
}

export interface PeerStatusBody {
  heldMembership: SignedMembershipDocument | null;
  restriction: {
    kind: "handed-over" | "superseded";
    successorNodeId: string;
    operationId: string | null;
  } | null;
  openOperation: PeerOperationStatus | null;
  /** The operation the query names, open or closed. */
  requestedOperation: PeerOperationStatus | null;
  sourceCloudInstallationId?: string;
  /** Present only when access from outside is off, so the successor keeps it off. */
  sourceCloudRemoteAccess?: false;
  emergencySpare?: EmergencySpareReply | null;
  nonce: string;
  /** A spare still in its latch start: it cannot sell or file, so a start check sets it aside. */
  joining?: true;
  follow?: FollowProgress & { clockAt: string };
  upgrade?: PeerUpgrade;
  turn?: PairTurn;
}

const STATUS = {
  "handover.peer_unknown": 401,
  "handover.request_invalid": 400,
} as const;

const QUERY_KEYS = new Set(["nonce", "atMs", "operationId", "purpose"]);
const CLOUD_QUERY_KEYS = new Set([
  ...QUERY_KEYS,
  "successorCloudPublicKey",
  "successorTunnelPublicKey",
]);

const EMERGENCY_QUERY_KEYS = new Set([
  "purpose",
  "nonce",
  "atMs",
  "origin",
  "venueId",
  "sourceInstallationId",
  "sourceNodeId",
  "nodeId",
  "remoteAccess",
]);

function isPurpose(value: unknown): value is PeerQueryPurpose {
  return value === "status" || value === "indicator" || value === "final-copy";
}

function parseQuery(body: unknown): PeerQueryBody | CloudHandoverQuery | EmergencySpareQuery {
  if (body === null || typeof body !== "object" || Array.isArray(body)) refuseRequest("body");
  const fields = body as Record<string, unknown>;
  const { nonce, atMs, operationId, purpose } = fields;
  const keys =
    purpose === "cloud-handover"
      ? CLOUD_QUERY_KEYS
      : purpose === "cloud-emergency-spare"
        ? EMERGENCY_QUERY_KEYS
        : QUERY_KEYS;
  if (Object.keys(fields).some((key) => !keys.has(key))) refuseRequest("body");
  if (typeof nonce !== "string" || nonce.length < 16 || nonce.length > 64) refuseRequest("nonce");
  if (typeof atMs !== "number" || !Number.isFinite(atMs)) refuseRequest("atMs");
  if (purpose === "cloud-emergency-spare") {
    const binding = readEmergencySpareBinding(fields);
    if (!binding) refuseRequest("body");
    return { nonce, atMs, purpose, binding };
  }
  if (operationId === undefined) {
    if (purpose !== undefined) refuseRequest("purpose");
    return { nonce, atMs };
  }
  if (!isOperationId(operationId)) refuseRequest("operationId");
  if (purpose === "cloud-handover") {
    const cloudKeys = readCloudHandoverKeys(fields);
    if (!cloudKeys) refuseRequest("cloudKeys");
    const bytes = Buffer.from(nonce, "base64url");
    if (bytes.length !== 32 || bytes.toString("base64url") !== nonce) refuseRequest("nonce");
    return { nonce, atMs, operationId, purpose, cloudKeys };
  }
  if (!isPurpose(purpose)) refuseRequest("purpose");
  return { nonce, atMs, operationId, purpose };
}

/**
 * The request's `query` envelope, verified against the keys `peerKeyOf` vouches for, and its body.
 * A malformed envelope or body is `handover.request_invalid`; any other failed check is
 * `handover.peer_unknown`.
 */
export async function verifiedPeerQuery(
  c: Context,
  deps: PeerStatusApiDeps,
): Promise<{
  signerNodeId: string;
  query: PeerQueryBody | CloudHandoverQuery | EmergencySpareQuery;
}> {
  const raw = await readRawJsonBody<unknown>(c);
  const verdict = verifyEnvelope<unknown>(raw, "query", await peerKeyOf(deps));
  if (!verdict.valid) {
    if (verdict.reason === "malformed" || verdict.reason === "wrong_purpose")
      refuseRequest("envelope");
    throw new AppError("handover.peer_unknown", {});
  }
  return { signerNodeId: verdict.signerNodeId, query: parseQuery(verdict.body) };
}

function operationStatus(row: HandoverOperation | null): PeerOperationStatus | null {
  if (row === null) return null;
  return {
    operationId: row.operationId,
    role: row.role,
    scenario: row.scenario,
    state: row.state,
    sourceNodeId: row.sourceNodeId,
    destinationNodeId: row.destinationNodeId,
  };
}

/**
 * `POST /api/node/peer-status` — another box asks for this box's signed status (`PeerStatusBody`)
 * with a query signed by its own node key. The chart is answered only to a signer this box's stored
 * keys and held chart vouch for, never to an unsigned caller.
 */
export function mountPeerStatusApi(
  app: Hono,
  deps: PeerStatusApiDeps,
  log: Logger,
  cloud?: {
    config: Parameters<typeof plannedHandoverSourceReader>[0];
    origin: string | undefined;
    venue: Parameters<typeof plannedHandoverSourceReader>[2];
  },
): void {
  const readCloudSource =
    cloud && plannedHandoverSourceReader(cloud.config, cloud.origin, cloud.venue);
  const run = createErrorBoundary(STATUS, "peer-status.failed");

  app.use("/api/node/peer-status", peerBodyLimit(65536));
  app.post("/api/node/peer-status", (c) =>
    run(c, log, async () => {
      const { signerNodeId, query } = await verifiedPeerQuery(c, deps);
      if (query.purpose === "cloud-handover") {
        if (!cloud || !readCloudSource) refuseRequest("purpose");
        return c.json(
          await confirmCloudHandover(
            deps,
            signerNodeId,
            query,
            cloud.config.stateDir,
            readCloudSource,
          ),
          200,
        );
      }
      if (query.operationId !== undefined && query.purpose !== "status") refuseRequest("purpose");
      const held = await readNodeMembership(deps.db);
      const restriction = await readHandoverRestriction(deps.node, deps.nodeId);
      const open = await readOpenHandoverOperation(deps.node, deps.nodeId);
      const requested =
        query.operationId === undefined
          ? null
          : await readHandoverOperation(deps.node, deps.nodeId, query.operationId);
      const sourceCloud =
        requested?.role === "source" &&
        requested.scenario === "controlled" &&
        requested.state === "source_stepped_down" &&
        requested.sourceNodeId === deps.nodeId &&
        requested.destinationNodeId === signerNodeId &&
        restriction?.kind === "handed-over" &&
        restriction.operationId === requested.operationId &&
        restriction.successorNodeId === signerNodeId
          ? await readCloudSource?.().catch(() => undefined)
          : undefined;
      const follow = deps.readFollow?.();
      const upgrade = deps.readUpgrade?.();
      const turn = deps.readTurn?.() ?? null;
      const link = turn === null ? null : await readPairLink(deps.node, deps.nodeId);
      const isOwnSpare = link?.state === "streaming" && link.peerNodeId === signerNodeId;
      const emergencySpare =
        query.purpose === "cloud-emergency-spare" &&
        !deps.joining &&
        deps.readEmergencySpare &&
        Math.abs(Date.now() - query.atMs) <= 60_000
          ? await deps
              .readEmergencySpare(query.binding, signerNodeId)
              .then((reply) => reply ?? null)
              .catch((error: unknown) => {
                log("warn", "cloud.emergency_spare_read_failed", { errorCode: codeOf(error) });
                return undefined;
              })
          : undefined;
      const body: PeerStatusBody = {
        heldMembership: held,
        restriction:
          restriction === null
            ? null
            : {
                kind: restriction.kind,
                successorNodeId: restriction.successorNodeId,
                operationId: restriction.operationId,
              },
        openOperation: operationStatus(open),
        requestedOperation: operationStatus(requested),
        ...(sourceCloud && {
          sourceCloudInstallationId: sourceCloud.sourceInstallationId,
          ...(!sourceCloud.remoteAccess && { sourceCloudRemoteAccess: false as const }),
        }),
        nonce: query.nonce,
        ...(emergencySpare === undefined ? {} : { emergencySpare }),
        ...(follow == null
          ? {}
          : { follow: { ...follow, clockAt: (deps.followNow?.() ?? new Date()).toISOString() } }),
        ...(upgrade === undefined ? {} : { upgrade }),
        ...(turn !== null && isOwnSpare ? { turn } : {}),
        ...(deps.joining === true ? { joining: true as const } : {}),
      };
      return c.json(await signAsThisBox(deps, "status", body as unknown as CanonicalValue), 200);
    }),
  );
}
