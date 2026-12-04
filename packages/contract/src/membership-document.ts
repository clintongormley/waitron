export type NodeStanding = "serving-primary" | "serving-secondary" | "sell-only" | "evicted";

export interface MembershipNode {
  readonly nodeId: string;
  readonly contactUrl: string;
  readonly standing: NodeStanding;
}

/** The signed payload. `term` is the monotonic membership generation. */
export interface MembershipDocumentBody {
  readonly term: number;
  readonly nodes: readonly MembershipNode[];
  /**
   * Node ids cleared out of `nodes`; `standingOf` answers each as `evicted`. Omitted when
   * empty, so a chart that has cleared nobody keeps the two-key body. It shuts out an ID, not a
   * key: the joining machine sends its own node id (`standbyNodeId`,
   * `apps/server/src/mirror-bundle-api.ts`), so an admin can still admit the same key again under
   * a fresh id.
   */
  readonly revoked?: readonly string[];
}

/** A member key vouched for by an already-trusted node, chaining back to setup. */
export interface Endorsement {
  readonly nodeId: string;
  readonly publicKey: string; // base64 SPKI DER of the endorsed node's identity key
  readonly endorsedBy: string; // nodeId of the endorser (must itself be trusted)
  readonly signature: string; // base64 Ed25519 over canonicalize({ nodeId, publicKey }) by endorsedBy
}

export interface SignedMembershipDocument {
  readonly body: MembershipDocumentBody;
  readonly signerNodeId: string; // the serving-primary that signed
  readonly signature: string; // base64 Ed25519 over canonicalize(body)
  readonly endorsements: readonly Endorsement[];
}

const STANDINGS: readonly NodeStanding[] = [
  "serving-primary",
  "serving-secondary",
  "sell-only",
  "evicted",
];

// Every cap bounds what an adversarial document can make us do (Ed25519 verifications, memory).
// MAX_NODES is exported because it is also the most machines one chart can list.
export const MAX_ENDORSEMENTS = 8;

export const MAX_NODES = 8;

/** Revoked ids do not count toward MAX_NODES. */
export const MAX_REVOKED = 256;

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object";
}

// The exact key COUNTS refuse any field beyond the declared ones, at every level — including an
// unsigned one beside `body`, which the signature does not cover.
function isNode(v: unknown): v is MembershipNode {
  if (!isRecord(v)) return false;
  return (
    typeof v.nodeId === "string" &&
    typeof v.contactUrl === "string" &&
    typeof v.standing === "string" &&
    STANDINGS.includes(v.standing as NodeStanding) &&
    Object.keys(v).length === 3
  );
}

/** Present only non-empty, without duplicates, and naming no id `nodes` also lists. */
function isRevokedList(v: unknown, nodes: readonly MembershipNode[]): boolean {
  if (!Array.isArray(v)) return false;
  if (v.length === 0 || v.length > MAX_REVOKED) return false;
  if (!v.every((id) => typeof id === "string")) return false;
  if (new Set(v).size !== v.length) return false;
  return !nodes.some((n) => v.includes(n.nodeId));
}

function isEndorsement(v: unknown): v is Endorsement {
  if (!isRecord(v)) return false;
  return (
    typeof v.nodeId === "string" &&
    typeof v.publicKey === "string" &&
    typeof v.endorsedBy === "string" &&
    typeof v.signature === "string" &&
    Object.keys(v).length === 4
  );
}

export function isMembershipDocument(v: unknown): v is SignedMembershipDocument {
  if (!isRecord(v)) return false;
  if (typeof v.signerNodeId !== "string" || typeof v.signature !== "string") return false;
  if (!Array.isArray(v.endorsements)) return false;
  if (v.endorsements.length > MAX_ENDORSEMENTS) return false;
  if (!v.endorsements.every(isEndorsement)) return false;
  const b = v.body;
  if (!isRecord(b)) return false;
  if (typeof b.term !== "number" || !Number.isInteger(b.term) || b.term < 0) return false;
  if (!Array.isArray(b.nodes)) return false;
  if (b.nodes.length > MAX_NODES) return false;
  if (!b.nodes.every(isNode)) return false;
  const bodyKeys = Object.keys(b).length;
  if ("revoked" in b) {
    if (bodyKeys !== 3 || !isRevokedList(b.revoked, b.nodes)) return false;
  } else if (bodyKeys !== 2) return false;
  if (Object.keys(v).length !== 4) return false;
  return true;
}
