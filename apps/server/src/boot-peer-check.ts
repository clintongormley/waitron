import { trimTrailingSlashes } from "./trim-trailing-slashes.js";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  HANDOVER_STATES,
  initialState,
  nextState,
  verifyEnvelope,
  type HandoverRole,
  type HandoverScenario,
  type HandoverState,
  type SignedHandoverEnvelope,
} from "@waitron/handover";
import {
  acceptMembershipDocument,
  canonicalize,
  isFencedStanding,
  isMembershipDocument,
  servingPrimaryNodeId,
  standingOf,
  type AcceptResult,
  type CanonicalValue,
  type NodeStanding,
  type RoutableServer,
  type SignedMembershipDocument,
  type TrustSet,
} from "@waitron/membership";
import { firstCodeInCauseChain, hasCode, isAppError } from "@waitron/shared";
import { caCertPath } from "./box-secrets.js";
import {
  AnswerTooLarge,
  boxExchange,
  CheckedAddressUnreached,
  hasCertificateRefusalCode,
  type BoxLookup,
  type CheckedAddresses,
} from "./mirror-bundle-fetch.js";
import type { EmergencySpareBinding } from "./cloud-emergency-spare.js";
import type { PeerOperationStatus, PeerStatusBody } from "./peer-status-api.js";

export type StartCheckResult = "proceed" | "superseded" | "wait";

/**
 * The caller runs this only on a box whose mode is not `mirror`: a mirror files nothing, so it
 * has nothing to wait for.
 */
export interface CheckPeersDeps {
  held: SignedMembershipDocument | null;
  nodeId: string;
  ownOrigin: string;
  /** Whether this box's venue.db holds a `nodes` row with that id (a standby's row is written once
   * its store answers its main box, `spare-join.ts`). */
  joined: (nodeId: string) => Promise<boolean>;
  /** The source of every operation this box activated as destination, open or closed. */
  activatedFrom: ReadonlySet<string>;
  /** A verified status, or `null` for any refusal, error or answer that does not verify. */
  ask: (peer: RoutableServer) => Promise<PeerStatusBody | null>;
  unknownTo?: ReadonlySet<string>;
  readRefusalChart?: (
    peer: RoutableServer,
    signal: AbortSignal,
  ) => Promise<SignedMembershipDocument | null>;
  /**
   * Verifies the chart against `held`, the chart held before the check, and persists it when it
   * also verifies against, and is newer than, the chart held at that moment. The verdict never depends on whether it was saved,
   * and `not_newer` is only ever a chart that verified (`persistingAccept` builds the real one).
   */
  accept: (doc: SignedMembershipDocument) => Promise<AcceptResult>;
  /** An open operation in which this box is the source. */
  openOperation: boolean;
  watching?: boolean;
  timeoutMs?: number;
  /** Handed every asked peer's answer, in the held chart's order, before the result is decided. */
  onAnswers?: (answers: readonly PeerAnswer[]) => void;
}

/** `J`: a spare still joining, set aside — neither agreement nor silence. */
export type Answer = "pause" | "F" | "N" | "=" | "S" | "J";

export interface PeerAnswer {
  nodeId: string;
  answer: Answer;
  counted: boolean;
  /** An F read from the peer's operation naming this box as its source, not from a chart. */
  byOperation: boolean;
  plannedOperationId?: string;
  verifiedMain?: true;
  /** For an S only: why the answer counts as silent. */
  why?: SilentWhy;
}

export type SilentWhy =
  | "no_address"
  | "own_address"
  | "timed_out"
  | "no_answer"
  | "unreadable_part"
  | "no_chart"
  | "untrusted_chart";

const ROUTABLE: readonly NodeStanding[] = ["serving-primary", "serving-secondary", "sell-only"];

const DEFAULT_TIMEOUT_MS = 5000;

export function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | "timed_out"> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<"timed_out">((resolve) => {
    timer = setTimeout(() => resolve("timed_out"), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * A destination's open states past the point where its source could still be selling safely:
 * `copy_accepted` or later for a controlled operation, `emergency_declared` or later for an
 * emergency one (`packages/handover/src/states.ts`'s destination steps).
 */
const FENCING_STATES: Readonly<Record<"controlled" | "emergency", readonly HandoverState[]>> = {
  controlled: ["copy_accepted", "filing_assumed", "activated", "return_pending"],
  emergency: ["emergency_declared", "activated", "return_pending"],
};

function operationFences(op: PeerOperationStatus | null, nodeId: string): boolean {
  if (!isOperationStatus(op) || op === null) return false;
  if (op.role !== "destination" || op.sourceNodeId !== nodeId) return false;
  return FENCING_STATES[op.scenario].includes(op.state);
}

export async function checkPeersAtStart(deps: CheckPeersDeps): Promise<StartCheckResult> {
  const { held, nodeId } = deps;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ownOrigin = originOf(deps.ownOrigin);

  // `sell-only` enters a chart only through a promotion (packages/membership/src/standings.ts:15),
  // and every promotion first requires the old box to be neutralised (promote.ts assertFenced).
  const ownPromotion =
    held !== null && held.signerNodeId === nodeId && standingOf(held, nodeId) === "serving-primary";
  const peers: { server: RoutableServer; counted: boolean }[] = [];
  for (const n of held?.body.nodes ?? []) {
    if (n.nodeId === nodeId) continue;
    const standing = standingOf(held!, n.nodeId);
    if (standing === undefined || !ROUTABLE.includes(standing)) continue;
    const server: RoutableServer = { nodeId: n.nodeId, url: n.contactUrl, standing };
    const demoted = ownPromotion && standing === "sell-only";
    if (demoted || deps.activatedFrom.has(n.nodeId)) peers.push({ server, counted: false });
    else if (await deps.joined(n.nodeId)) peers.push({ server, counted: true });
  }

  const why = new Map<number, SilentWhy>();
  const replies = await Promise.all(
    peers.map(async ({ server }, index) => {
      const unasked: SilentWhy | null =
        server.url === ""
          ? "no_address"
          : originOf(server.url) === ownOrigin
            ? "own_address"
            : null;
      if (unasked !== null) {
        why.set(index, unasked);
        return null;
      }
      const signal = AbortSignal.timeout(timeoutMs);
      const reply = await withTimeout(
        deps
          .ask(server)
          .then(async (status) => ({
            status,
            refusalChart:
              status === null && !signal.aborted
                ? ((await deps.readRefusalChart?.(server, signal)) ?? null)
                : null,
          }))
          .catch(() => null),
        timeoutMs,
      );
      if (reply !== "timed_out") return reply;
      why.set(index, reply);
      return null;
    }),
  );

  const fences = (chart: SignedMembershipDocument) => isFencedStanding(standingOf(chart, nodeId));
  // Newest first, and at one term a chart fencing this box first, so the chart saved is the newest
  // and, of two charts at that term, the one that stops this box.
  const verdicts = new Map<number, AcceptResult>();
  const charted = replies
    .map((reply, index) => ({
      chart: reply?.status?.heldMembership ?? reply?.refusalChart ?? null,
      fromTill: reply?.refusalChart != null,
      index,
    }))
    .filter(
      (c): c is typeof c & { chart: SignedMembershipDocument } =>
        isMembershipDocument(c.chart) && (!c.fromTill || fences(c.chart)),
    )
    .sort(
      (a, b) =>
        b.chart.body.term - a.chart.body.term || Number(fences(b.chart)) - Number(fences(a.chart)),
    );
  for (const { chart, index } of charted) verdicts.set(index, await deps.accept(chart));
  let newest = held?.body.term ?? 0;
  for (const v of verdicts.values())
    if (v.accepted) newest = Math.max(newest, v.document.body.term);
  // A chart older than the newest verified one is overtaken by it, so it cannot stop this box. At
  // the held term, a verified chart with another body was minted for that term apart from the held
  // one; it is never saved, so it stops this box only when it names another box as serving primary.
  const decides = (verdict: AcceptResult, chart: SignedMembershipDocument) => {
    if (chart.body.term !== newest) return false;
    if (verdict.accepted) return true;
    const primary = servingPrimaryNodeId(chart);
    return (
      verdict.reason === "not_newer" &&
      primary !== undefined &&
      primary !== nodeId &&
      canonicalize(chart.body as unknown as CanonicalValue) !==
        canonicalize(held!.body as unknown as CanonicalValue)
    );
  };

  const answers: PeerAnswer[] = replies.map((reply, index) => {
    const status = reply?.status ?? null;
    const { server, counted } = peers[index]!;
    const of = (answer: Answer, byOperation = false): PeerAnswer => ({
      nodeId: server.nodeId,
      answer,
      counted,
      byOperation,
    });
    const silent = (reason: SilentWhy): PeerAnswer => ({ ...of("S"), why: reason });
    const verdict = verdicts.get(index);
    const chart = status?.heldMembership ?? reply?.refusalChart;
    const signedNewerList =
      held?.signerNodeId === nodeId &&
      verdict?.accepted === false &&
      verdict.reason === "not_newer" &&
      status?.heldMembership != null &&
      status.heldMembership.body.term < held.body.term;
    if (
      status !== null &&
      operationFences(status.openOperation, nodeId) &&
      !((deps.watching || signedNewerList) && status.openOperation?.state === "emergency_declared")
    )
      return status.openOperation?.scenario === "controlled"
        ? { ...of("F", true), plannedOperationId: status.openOperation.operationId }
        : of("F", true);
    if (verdict !== undefined && chart != null && decides(verdict, chart) && fences(chart)) {
      if (standingOf(chart, nodeId) !== "evicted") return of("F");
      return {
        ...of("pause"),
        ...(servingPrimaryNodeId(chart) === server.nodeId ? { verifiedMain: true as const } : {}),
      };
    }
    if (deps.unknownTo?.has(server.nodeId)) return of("pause");
    // Only a status tied to this check can vouch that the venue still agrees.
    if (status === null) return silent(why.get(index) ?? "no_answer");
    // A part this box cannot read may report a takeover, so it cannot clear a wait. Nor can no
    // chart, or one this box cannot trust: neither vouches that no handover happened.
    if (!partsReadable(status)) return silent("unreadable_part");
    if (status.joining === true) return { ...of("J"), counted: false };
    if (verdict === undefined) return silent("no_chart");
    if (verdict.accepted) return of(verdict.document.body.term === newest ? "N" : "=");
    return verdict.reason === "invalid" ? silent("untrusted_chart") : of("=");
  });
  deps.onAnswers?.(answers);

  if (answers.some((a) => a.answer === "F")) return "superseded";
  if (answers.some((a) => a.answer === "pause")) return "wait";
  if (deps.openOperation) return "wait";
  const counted = answers.filter((a) => a.counted);
  if (counted.length === 0) return "proceed";
  if (counted.some((a) => a.answer === "N" || a.answer === "=")) return "proceed";
  return "wait";
}

/**
 * The real `accept`: verify against the stored trust set, judged against the chart held before
 * the check (a retirement chart is signed by the node it evicts), then hand an accepted chart to
 * `persist`, which judges it again against what is held at that moment before it saves it.
 */
export function persistingAccept(deps: {
  held: SignedMembershipDocument | null;
  trustSet: TrustSet;
  persist: (doc: SignedMembershipDocument) => Promise<unknown>;
}): (doc: SignedMembershipDocument) => Promise<AcceptResult> {
  return async (doc) => {
    const verdict = acceptMembershipDocument(
      doc,
      deps.held?.body.term ?? null,
      deps.trustSet,
      deps.held,
    );
    if (verdict.accepted) await deps.persist(doc);
    return verdict;
  };
}

/** Why an ask has no answer to judge; logged by node id, never with the answer's contents. */
export type SilentReason =
  | "certificate"
  | "unreachable"
  | "unresolved"
  | "not_established"
  | "refused"
  | "not_json"
  | "not_verified"
  | "wrong_signer"
  | "wrong_nonce";

export interface AskPeerStatusDeps {
  /** This server's origin, when the caller must refuse its own address before asking. */
  ownOrigin?: string;
  /** Signs a query envelope with this box's node key (`signAsThisBox(deps, "query", body)`). */
  sign: (body: Record<string, CanonicalValue>) => Promise<SignedHandoverEnvelope<unknown>>;
  /**
   * A key this box stores for that node or the held chart vouches for, from a node the held chart
   * neither evicts nor clears (`peerKeyOf`).
   */
  publicKeyOf: (nodeId: string) => string | undefined;
  /** The authority a peer's certificate must verify under; with none, no https peer is asked. */
  authorityOf?: (nodeId: string) => string | undefined;
  /** Replaces the box transport. */
  fetch?: typeof fetch;
  /** Resolves a peer's name for the box transport; unset, `lookupBoxName`. */
  lookup?: BoxLookup;
  checked?: CheckedAddresses;
  onUnknown?: () => void;
  onSilent?: (nodeId: string, reason: SilentReason) => void;
  nonce?: () => string;
  now?: () => number;
  timeoutMs?: number;
  /** The operation to read: its state comes back as `requestedOperation`. */
  query?:
    | { operationId: string; purpose: "status" }
    | (EmergencySpareBinding & { purpose: "cloud-emergency-spare" });
}

// A status holds at most one chart and two operations; anything far larger is not one.
const MAX_STATUS_BYTES = 1024 * 1024;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const MAX_TILL_ANSWER_BYTES = 1024 * 1024;

export async function readTillMembership(
  peerUrl: string,
  ca: string | undefined,
  signal: AbortSignal,
  lookup: BoxLookup | undefined,
): Promise<SignedMembershipDocument | null> {
  const url = new URL(`${trimTrailingSlashes(peerUrl)}/api/till`);
  if (url.protocol === "https:" && ca === undefined) return null;
  const { status, text } = await boxExchange(
    url,
    { method: "GET", signal, lookup, trust: { ca, rejectUnauthorized: true } },
    MAX_TILL_ANSWER_BYTES,
  );
  if (status !== 200) return null;
  const body: unknown = JSON.parse(text);
  return isRecord(body) && isMembershipDocument(body.membership) ? body.membership : null;
}

/** Whether a box in `role` can ever hold `state` in this scenario (`nextState`'s steps). */
function stateFits(role: HandoverRole, scenario: HandoverScenario, state: HandoverState): boolean {
  if (initialState(role, scenario) === state) return true;
  return HANDOVER_STATES.some((from) => {
    try {
      nextState(role, scenario, from, state);
      return true;
    } catch {
      return false;
    }
  });
}

export function isOperationStatus(value: unknown): value is PeerOperationStatus | null {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  return (
    typeof value.operationId === "string" &&
    (value.role === "source" || value.role === "destination") &&
    (value.scenario === "controlled" || value.scenario === "emergency") &&
    (HANDOVER_STATES as readonly unknown[]).includes(value.state) &&
    stateFits(value.role, value.scenario, value.state as HandoverState) &&
    typeof value.sourceNodeId === "string" &&
    typeof value.destinationNodeId === "string"
  );
}

export function isRestriction(value: unknown): value is PeerStatusBody["restriction"] {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  return (
    (value.kind === "handed-over" || value.kind === "superseded") &&
    typeof value.successorNodeId === "string" &&
    (value.operationId === null || typeof value.operationId === "string")
  );
}

/** The chart is judged on its own (`isMembershipDocument`); these are the status's other parts. */
function partsReadable(status: PeerStatusBody): boolean {
  return (
    isOperationStatus(status.openOperation) &&
    isOperationStatus(status.requestedOperation) &&
    isRestriction(status.restriction) &&
    (status.joining === undefined || status.joining === true)
  );
}

/** The code and params of a refusal another box answered, or `null` when `text` is not one. */
export function boxRefusal(text: string): { code: string; params: unknown } | null {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    return null;
  }
  const error = isRecord(answer) ? answer.error : undefined;
  if (!isRecord(error) || typeof error.code !== "string") return null;
  return { code: error.code, params: error.params };
}

class PeerSilenceUnestablished extends Error {}

/** Whether `postToBox` failed after reaching the box (or, with a `fetch` stand-in, timed out). */
export function isSilenceAfterConnecting(error: unknown): boolean {
  return error instanceof PeerSilenceUnestablished;
}

class PeerCertificateRefused extends Error {}

/** Whether `postToBox` refused the box's certificate, or had no authority to check it under. */
export function isCertificateRefusal(error: unknown): boolean {
  return error instanceof PeerCertificateRefused;
}

/** This box's venue authority, the box CA certificate; `undefined` when it cannot be read. */
export async function readVenueAuthority(stateDir: string): Promise<string | undefined> {
  try {
    return await readFile(caCertPath(stateDir), "utf8");
  } catch {
    return undefined;
  }
}

/** One signed exchange with another box, stopped at `timeoutMs`; a failure is thrown. */
export async function postToBox(
  deps: Pick<AskPeerStatusDeps, "fetch" | "authorityOf" | "lookup" | "checked"> & {
    timeoutMs: number;
  },
  nodeId: string,
  url: string,
  body: string,
  { maxBytes = MAX_STATUS_BYTES }: { maxBytes?: number } = {},
): Promise<{ status: number; text: string }> {
  const signal = AbortSignal.timeout(deps.timeoutMs);
  let connected = false;
  try {
    if (deps.fetch !== undefined) {
      const res = await deps.fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal,
      });
      connected = true;
      return { status: res.status, text: await res.text() };
    }
    const ca = deps.authorityOf?.(nodeId);
    const target = new URL(url);
    if (target.protocol === "https:" && ca === undefined)
      throw new PeerCertificateRefused("no authority to check the certificate under");
    return await boxExchange(
      target,
      {
        method: "POST",
        trust: { ca, rejectUnauthorized: true },
        signal,
        body,
        lookup: deps.lookup,
        checked: deps.checked,
        onConnected: () => {
          connected = true;
        },
      },
      maxBytes,
    );
  } catch (error) {
    if (error instanceof PeerCertificateRefused || error instanceof AnswerTooLarge) throw error;
    if (deps.fetch === undefined && hasCertificateRefusalCode(error))
      throw new PeerCertificateRefused("certificate refused", { cause: error });
    // A connected peer may still sell. A fetch replacement exposes no connection phase.
    if (connected || (signal.aborted && deps.fetch !== undefined))
      throw new PeerSilenceUnestablished(
        error instanceof Error ? error.message : "peer exchange did not finish",
        { cause: error },
      );
    if (signal.aborted && !(error instanceof CheckedAddressUnreached)) throw signal.reason;
    throw error;
  }
}

/**
 * The real `ask`: POST a signed query to the peer's `/api/node/peer-status` and keep the answer
 * only when it is signed as a status by the box asked, under a key this box trusts, and echoes
 * the query's nonce. Every other outcome is `null`.
 */
export function askPeerStatus(
  deps: AskPeerStatusDeps,
): (peer: RoutableServer) => Promise<PeerStatusBody | null> {
  const nonceOf = deps.nonce ?? (() => randomBytes(16).toString("hex"));
  const now = deps.now ?? Date.now;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return async (peer) => {
    const silent = (reason: SilentReason) => {
      deps.onSilent?.(peer.nodeId, reason);
      return null;
    };
    if (
      peer.url === "" ||
      (deps.ownOrigin !== undefined && originOf(peer.url) === originOf(deps.ownOrigin))
    ) {
      return silent("not_established");
    }
    const nonce = nonceOf();
    let query: SignedHandoverEnvelope<unknown>;
    try {
      query = await deps.sign({ nonce, atMs: now(), ...deps.query });
    } catch {
      return silent("not_established");
    }
    let answer: { status: number; text: string };
    try {
      answer = await postToBox(
        { ...deps, timeoutMs },
        peer.nodeId,
        `${trimTrailingSlashes(peer.url)}/api/node/peer-status`,
        JSON.stringify(query),
      );
    } catch (error) {
      if (error instanceof PeerCertificateRefused) return silent("certificate");
      if (error instanceof PeerSilenceUnestablished) return silent("not_established");
      // Only the address this box last reached the box at under its pinned authority speaks for
      // that box: any other may be another device's claim, or one this box never reached it at.
      if (error instanceof CheckedAddressUnreached) return silent("unreachable");
      if (isAppError(error) && hasCode(error, "mirror.peer_unresolved"))
        return silent("unresolved");
      if (deps.fetch === undefined) return silent("not_established");
      const code = firstCodeInCauseChain(error, () => true);
      const unreachable = ["ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH"].includes(code ?? "");
      return silent(unreachable ? "unreachable" : "not_established");
    }
    if (answer.status === 401 && boxRefusal(answer.text)?.code === "handover.peer_unknown")
      deps.onUnknown?.();
    if (answer.status < 200 || answer.status > 299) return silent("refused");
    let raw: unknown;
    try {
      raw = JSON.parse(answer.text);
    } catch {
      return silent("not_json");
    }
    const verdict = verifyEnvelope<unknown>(raw, "status", deps.publicKeyOf);
    if (!verdict.valid) return silent("not_verified");
    if (verdict.signerNodeId !== peer.nodeId) return silent("wrong_signer");
    // Passed on whole: `checkPeersAtStart` judges each part, so an unreadable one cannot hide
    // what a readable one says.
    if (!isRecord(verdict.body) || verdict.body.nonce !== nonce) return silent("wrong_nonce");
    return verdict.body as unknown as PeerStatusBody;
  };
}
