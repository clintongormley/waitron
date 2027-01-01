import { copyCheckRunning } from "./handover-integrity.js";
import { errnoOf } from "./errno.js";
import { trimTrailingSlashes } from "./trim-trailing-slashes.js";
import { HANDOVER_DIR } from "@waitron/store";
import { mkdir, rm, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import type { KeyRing } from "@waitron/credentials";
import {
  readNodeMembership,
  readNodeMembershipRow,
  type Database,
  type NodeDatabase,
} from "@waitron/db";
import { ACTIVATED_OR_LATER } from "@waitron/handover";
import type { CanonicalValue, RoutableServer } from "@waitron/membership";
import {
  readHandoverEvent,
  readMirrorLink,
  readNodeMode,
  readOpenHandoverOperation,
  type HandoverOperation,
} from "@waitron/node-db";
import { isAppError, isUuid, type ErrorCode } from "@waitron/shared";
import { askPeerStatus, boxRefusal, isOperationStatus } from "./boot-peer-check.js";
import type { CloudHandoverTarget } from "./cloud-handover-keys.js";
import type { CloudConnection } from "./cloud-client.js";
import {
  acceptedCopyPath,
  acceptFinalCopy,
  readStoredAcceptance,
  verifiedRelinquishment,
} from "./handover-acceptance.js";
import type { CompareOptions, CompareOutcome, CopyFileChecks } from "./handover-compare.js";
import type { Statfs } from "./free-bytes.js";
import { movedOnFromSource, oldBoxStillMain } from "./handover-chart.js";
import { peerKeyOf, signAsThisBox } from "./handover-signing.js";
import {
  advanceHandover,
  destinationOperationFolders,
  HANDOVER_EVENT,
  waitHandover,
} from "./handover-store.js";
import type { Logger } from "./logger.js";
import { boxDownload, boxExchange } from "./mirror-bundle-fetch.js";
import type { PeerQueryPurpose, PeerStatusBody } from "./peer-status-api.js";
import { isEncryptedOrLoopback } from "./primary-url.js";
import { lowestFreeBytes, START_FREE_SPACE_FLOOR } from "./start-space.js";
import "./errors.js";

const TICK_MS = 5000;

// A compare that fails may need a person to fix a setting.
const COMPARE_RETRY_MS = 60_000;

/** The refusals another copy of the same file could cure: every other waits on the same file. */
const REFUSALS_FETCHED_AGAIN: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "handover.copy_mismatch",
  "handover.copy_damaged",
]);

// Leave room for the indicator's other fields beside the aggregate 1 MiB prepared-revision budget.
const MAX_INDICATOR_BYTES = 4 * 1024 * 1024;

// The first request makes the old box take and digest its whole copy before it answers.
const INDICATOR_LIMIT_MS = 5 * 60_000;

/** What the source's copy routes answer that names a reason to keep waiting. */
const REFUSALS_WAITED_ON: ReadonlySet<string> = new Set<ErrorCode>([
  "handover.not_stepped_down",
  "handover.operation_unknown",
  "handover.peer_unknown",
  "handover.summary_failed",
  "handover.final_copy_changed",
]);

/** What the old box may answer an acceptance with that names a reason to keep waiting. */
const ACCEPTANCE_REFUSALS_WAITED_ON: ReadonlySet<string> = new Set<ErrorCode>([
  "handover.not_stepped_down",
  "handover.operation_unknown",
  "handover.peer_unknown",
  "handover.indicator_mismatch",
]);

// The old box writes one record and answers, so an answer this long in coming is not on its way.
const ACCEPTANCE_LIMIT_MS = 30_000;

// A relinquishment holds a binding and four short values.
const MAX_RELINQUISHMENT_BYTES = 64 * 1024;

export function receivedCopyPath(stateDir: string, operationId: string): string {
  return join(stateDir, HANDOVER_DIR, operationId, "received.db");
}

export interface DestinationDutyDeps {
  db: Database;
  node: NodeDatabase;
  ring: KeyRing;
  nodeId: string;
  stateDir: string;
  venueDir: string;
  log: Logger;
  /** The start that follows `filing_assumed` is what places the accepted copy. */
  restart: () => void;
  /** For the check of room to place the copy; a real read unless named. */
  statfs?: Statfs;
  tickMs?: number;
  cleanupIntervalMs?: number;
  /** How long a download may go without a byte before it is given up on. */
  silenceLimitMs?: number;
  /**
   * Told of a file fetched whole. A throw or a refusal has it told again of the same file, after
   * `compareRetryMs`, except a refusal in `REFUSALS_FETCHED_AGAIN`. `options.found` belongs to that
   * one file.
   */
  compare: (
    operation: HandoverOperation,
    indicator: unknown,
    copyPath: string,
    options: CompareOptions,
  ) => Promise<CompareOutcome>;
  compareRetryMs?: number;
  /** Told of a file a compare passed. `acceptFinalCopy` unless named. */
  accept?: typeof acceptFinalCopy;
  prepareHandoverTunnel?: CloudConnection["prepareHandoverTunnel"];
  acceptanceLimitMs?: number;
  /** A clock that only runs forward, for the limit on comparing again. */
  monotonicNow?: () => number;
  download?: typeof boxDownload;
}

export interface HandoverDestinationDuty {
  /** Looks for work now, rather than waiting for the next tick or for ever. */
  wake(): void;
  stop(): Promise<void>;
}

/** The address to reach `url` at, when a pinned certificate or this machine alone can vouch for it. */
export function usableBase(url: string | undefined): string | undefined {
  if (url === undefined || url === "") return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  // `boxDownload` ignores its trust over plain http, so the pin would protect nothing.
  if (isEncryptedOrLoopback(parsed)) {
    return trimTrailingSlashes(url);
  }
  return undefined;
}

/** Whether a verified status's `requestedOperation` describes this very operation, seen by its source. */
function describesOperation(
  reported: PeerStatusBody["requestedOperation"],
  operation: HandoverOperation,
): reported is NonNullable<PeerStatusBody["requestedOperation"]> {
  return (
    reported !== null &&
    isOperationStatus(reported) &&
    reported.operationId === operation.operationId &&
    reported.role === "source" &&
    reported.scenario === operation.scenario &&
    reported.sourceNodeId === operation.sourceNodeId &&
    reported.destinationNodeId === operation.destinationNodeId
  );
}

type CloudSource = Omit<CloudHandoverTarget, "successorTunnelPublicKey">;

/** A whole file this duty fetched for an operation, and how far comparing it has got. */
interface HeldCopy {
  operationId: string;
  indicator: unknown;
  path: string;
  cloudSource: CloudSource | undefined;
  compareDueAt: number;
  found: CopyFileChecks;
}

/** What a pass has to do for the operation it read: fetch and compare, post, or ask for the placing start. */
interface DutyWork {
  kind: "fetch" | "post" | "place";
  operation: HandoverOperation;
}

async function discardCopy(path: string): Promise<boolean> {
  if (copyCheckRunning(path)) return false;
  await rm(path, { force: true });
  await rm(`${path}.partial`, { force: true });
  return true;
}

function refusalReason(
  text: string,
  waitedOn: ReadonlySet<string> = REFUSALS_WAITED_ON,
): ErrorCode {
  const code = boxRefusal(text)?.code;
  return code !== undefined && waitedOn.has(code)
    ? (code as ErrorCode)
    : "handover.source_unreachable";
}

/**
 * The spare's one duty for a handover it was offered: it reads the old box's signed status, closes
 * when that box reports the operation abandoned, and otherwise fetches the indicator and the final
 * copy, one attempt at a time, until it holds them. Once a copy is accepted it posts the stored
 * acceptance, once the disk has room to place the copy, until the old box's relinquishment passes
 * its checks, and then asks for the restart that places it until that start has run, except while
 * its chart has another main box, when that start would not place. Started only on a mirror:
 * anywhere else `undefined`.
 */
export async function startHandoverDestinationDuty(
  deps: DestinationDutyDeps,
): Promise<HandoverDestinationDuty | undefined> {
  const { mode } = await readNodeMode(deps.node, deps.nodeId);
  if (mode !== "mirror") {
    await noteOperationOffMirror(deps);
    return undefined;
  }
  return runDuty(deps);
}

async function noteOperationOffMirror(deps: DestinationDutyDeps): Promise<void> {
  const open = await readOpenHandoverOperation(deps.node, deps.nodeId);
  if (open?.role === "destination" && !ACTIVATED_OR_LATER.includes(open.state)) {
    deps.log("warn", "handover-destination.not_a_mirror", { operationId: open.operationId });
  }
}

function runDuty(deps: DestinationDutyDeps): HandoverDestinationDuty {
  const stopping = new AbortController();
  const { signal } = stopping;
  const tickMs = deps.tickMs ?? TICK_MS;
  const download = deps.download ?? boxDownload;
  const compareRetryMs = deps.compareRetryMs ?? COMPARE_RETRY_MS;
  const accept = deps.accept ?? acceptFinalCopy;
  const monotonicNow = deps.monotonicNow ?? (() => performance.now());
  let woken = false;
  let rouse: () => void = () => {};
  let held: HeldCopy | undefined;
  let sweptAtStart = false;
  let phase: string | undefined;
  let fetchDueAt = 0;
  let fetchDelay = TICK_MS;
  const logged = new Set<string>();

  function logOnce(
    level: "info" | "warn" | "error",
    event: string,
    code: string,
    detail: Readonly<Record<string, unknown>>,
  ): void {
    const key = `${event}:${code}`;
    if (logged.has(key)) return;
    logged.add(key);
    deps.log(level, event, detail);
  }

  function delayFetch(): void {
    fetchDueAt = monotonicNow() + fetchDelay;
    fetchDelay = Math.min(fetchDelay * 2, 60_000);
  }

  const errorCode = (error: unknown) =>
    isAppError(error)
      ? error.code
      : (errnoOf(error) ?? (error instanceof Error ? error.name : typeof error));

  const wake = () => {
    woken = true;
    rouse();
  };
  signal.addEventListener("abort", () => rouse());

  /** Until woken, stopped, or after `ms` when it has a number. */
  async function sleep(ms: number | undefined): Promise<void> {
    if (woken || signal.aborted) return;
    await new Promise<void>((resolve) => {
      const timer = ms === undefined ? undefined : setTimeout(resolve, ms);
      rouse = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  /** The one thing this duty should be doing now, read fresh, or `null`. */
  async function readWork(): Promise<DutyWork | null> {
    const { mode } = await readNodeMode(deps.node, deps.nodeId);
    if (mode !== "mirror") {
      await noteOperationOffMirror(deps);
      return null;
    }
    const operation = await readOpenHandoverOperation(deps.node, deps.nodeId);
    if (operation?.role !== "destination" || operation.scenario !== "controlled") return null;
    if (operation.state === "prepared") return { kind: "fetch", operation };
    if (operation.state === "copy_accepted") return { kind: "post", operation };
    if (operation.state !== "filing_assumed") return null;
    // The old box has given up filing to this box, and the start that places the copy is owed until
    // it has recorded this event.
    const placed = await readHandoverEvent(
      deps.node,
      deps.nodeId,
      operation.operationId,
      HANDOVER_EVENT.copyPlaced,
    );
    return placed === null ? { kind: "place", operation } : null;
  }

  /** `operation`'s row now, unless a stop or another writer ended this duty's work on it. */
  async function stillWorkingOn(operation: HandoverOperation): Promise<HandoverOperation | null> {
    if (signal.aborted) return null;
    const work = await readWork();
    return work !== null &&
      work.kind !== "place" &&
      work.operation.operationId === operation.operationId
      ? work.operation
      : null;
  }

  /** `current` must be the row as just read. Writes and logs only when the reason changes. */
  async function recordWait(
    current: HandoverOperation,
    reason: ErrorCode | null,
    detail: Readonly<Record<string, unknown>> = {},
  ): Promise<void> {
    if (current.waitingReason === reason) return;
    if (reason !== null) {
      logOnce("info", "handover-destination.waiting", reason, {
        operationId: current.operationId,
        reason,
        ...detail,
      });
    }
    await waitHandover(deps, current.operationId, reason);
  }

  async function waitOn(
    operation: HandoverOperation,
    reason: ErrorCode,
    detail: Readonly<Record<string, unknown>> = {},
  ): Promise<void> {
    const current = await stillWorkingOn(operation);
    if (current !== null) await recordWait(current, reason, detail);
  }

  async function removeFolder(operationId: string): Promise<void> {
    const folder = dirname(receivedCopyPath(deps.stateDir, operationId));
    if (copyCheckRunning(receivedCopyPath(deps.stateDir, operationId))) return;
    await rm(folder, { recursive: true, force: true }).catch((error: unknown) => {
      deps.log("error", "handover-destination.remove_failed", {
        operationId,
        error: String(error),
      });
    });
  }

  let sweeping: Promise<void> | undefined;
  function removeClosedFolders(): Promise<void> {
    if (signal.aborted) return Promise.resolve();
    return (sweeping ??= sweepClosedFolders().finally(() => {
      sweeping = undefined;
    }));
  }

  async function sweepClosedFolders(): Promise<void> {
    try {
      for await (const { operationId, state } of destinationOperationFolders(deps, deps.stateDir)) {
        if (state === "abandoned" || state === "replaced") await removeFolder(operationId);
      }
    } catch (error) {
      if (!signal.aborted)
        logOnce("warn", "handover-destination.sweep_failed", errorCode(error), {
          error: String(error),
        });
    }
  }

  async function close(operation: HandoverOperation): Promise<void> {
    // Before the record, so a crash between the two repeats both. A failure must not keep the
    // operation open: an open operation holds up every promotion of this box.
    await removeFolder(operation.operationId);
    await advanceHandover(deps, operation.operationId, "abandoned", {
      reportedBy: operation.sourceNodeId,
    } as CanonicalValue);
    held = undefined;
    deps.log("info", "handover-destination.abandoned", { operationId: operation.operationId });
  }

  async function signedQuery(
    operationId: string,
    purpose: Exclude<PeerQueryPurpose, "status">,
  ): Promise<string> {
    const body = {
      nonce: randomBytes(16).toString("hex"),
      atMs: Date.now(),
      operationId,
      purpose,
    };
    return JSON.stringify(await signAsThisBox(deps, "query", body));
  }

  async function fetchCopy(
    operation: HandoverOperation,
    base: string,
    ca: string,
    cloudSource: CloudSource | undefined,
  ): Promise<void> {
    const { operationId } = operation;
    const path = receivedCopyPath(deps.stateDir, operationId);
    const trust = { ca, rejectUnauthorized: true };
    const routes = `${base}/api/node/handover/${operationId}`;
    const discard = () => discardCopy(path);
    let indicator: unknown;
    try {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      if (!(await discard())) return;
      // Before the record nothing is promised, and beside a leftover a second whole copy might not fit.
      await rm(acceptedCopyPath(deps.stateDir, operationId), { force: true });
      const answer = await boxExchange(
        new URL(`${routes}/indicator`),
        {
          method: "POST",
          trust,
          signal: AbortSignal.any([signal, AbortSignal.timeout(INDICATOR_LIMIT_MS)]),
          body: await signedQuery(operationId, "indicator"),
        },
        MAX_INDICATOR_BYTES,
      );
      if (answer.status !== 200) {
        const reason = refusalReason(answer.text);
        if (reason !== "handover.not_stepped_down") delayFetch();
        return await waitOn(operation, reason);
      }
      indicator = JSON.parse(answer.text);
      const copy = await download(
        new URL(`${routes}/final-copy`),
        {
          trust,
          signal,
          body: await signedQuery(operationId, "final-copy"),
          silenceLimitMs: deps.silenceLimitMs,
        },
        path,
      );
      if (copy.status !== 200) {
        delayFetch();
        return await waitOn(operation, refusalReason(copy.text));
      }
    } catch (error) {
      // A download can throw with the whole file already at its final name.
      await discard();
      if (signal.aborted) return;
      delayFetch();
      logOnce("warn", "handover-destination.fetch_failed", errorCode(error), {
        operationId,
        sourceNodeId: operation.sourceNodeId,
        error: String(error),
      });
      return waitOn(operation, "handover.source_unreachable");
    }
    // The download can outlast the operation, the box's being a mirror, or this duty.
    const current = await stillWorkingOn(operation);
    if (current === null) {
      await discard();
      return;
    }
    held = { operationId, indicator, path, cloudSource, compareDueAt: 0, found: {} };
    await recordWait(current, null);
    // Another writer may have closed the operation while the reason was being cleared.
    const cleared = await stillWorkingOn(operation);
    if (cleared === null) {
      await discard();
      return;
    }
    await compareHeld(held, cleared);
  }

  async function compareHeld(copy: HeldCopy, operation: HandoverOperation): Promise<void> {
    if (monotonicNow() < copy.compareDueAt || copyCheckRunning(copy.path)) return;
    copy.compareDueAt = monotonicNow() + compareRetryMs;
    await recordWait(operation, null);
    let outcome: CompareOutcome;
    try {
      outcome = await deps.compare(operation, copy.indicator, copy.path, {
        found: copy.found,
        signal,
      });
    } catch (error) {
      if (signal.aborted) return;
      logOnce("warn", "handover-destination.compare_failed", errorCode(error), {
        operationId: operation.operationId,
        error: String(error),
      });
      return waitOn(operation, "handover.copy_check_failed");
    }
    if (!outcome.ok) {
      if (REFUSALS_FETCHED_AGAIN.has(outcome.reason)) {
        delayFetch();
        held = undefined;
        await discardCopy(copy.path);
      }
      return waitOn(operation, outcome.reason, { detail: outcome.detail });
    }
    let current = await stillWorkingOn(operation);
    if (current?.state !== "prepared") return;
    const { cloudSource } = copy;
    const successorTunnelPublicKey = cloudSource
      ? await deps.prepareHandoverTunnel?.(signal)
      : undefined;
    if (cloudSource && deps.prepareHandoverTunnel) {
      current = await stillWorkingOn(operation);
      if (current?.state !== "prepared") return;
    }
    const cloudTarget =
      cloudSource && successorTunnelPublicKey
        ? { ...cloudSource, successorTunnelPublicKey }
        : undefined;
    await accept(deps, current, copy.indicator, copy.path, cloudTarget);
    if (deps.prepareHandoverTunnel && !cloudTarget) {
      deps.log("info", "handover-destination.cloud_keys_omitted", {
        operationId: operation.operationId,
        reason: cloudSource ? "tunnel_key_not_prepared" : "no_eligible_status",
      });
    }
    held = undefined;
  }

  /**
   * The chart read, where it puts the old box and the certificate to trust it by, or `undefined`
   * while it cannot be asked.
   */
  async function sourceAddress(operation: HandoverOperation) {
    const link = await readMirrorLink(deps.node, deps.nodeId);
    const chart = await readNodeMembership(deps.db);
    const source = chart?.body.nodes.find((n) => n.nodeId === operation.sourceNodeId);
    const base = usableBase(source?.contactUrl);
    return link === null || chart === null || source === undefined || base === undefined
      ? undefined
      : { chart, source, base, ca: link.boxCaPem };
  }

  async function postAcceptance(operation: HandoverOperation): Promise<void> {
    const { operationId } = operation;
    // Told to give up filing, the old box would stop for good with this box unable to take over.
    const copyBytes = await stat(acceptedCopyPath(deps.stateDir, operationId)).then(
      (found) => found.size,
      () => null,
    );
    if (copyBytes === null) return waitOn(operation, "handover.accepted_copy_missing");
    // Placing keeps the old database and the accepted copy while it writes a third file. No disk able
    // to say how much it has free is not taken as room: this is the step with no way back.
    const neededBytes = copyBytes + START_FREE_SPACE_FLOOR;
    const availableBytes = await lowestFreeBytes([deps.stateDir, deps.venueDir], deps.statfs);
    if (availableBytes === null || availableBytes < neededBytes) {
      return waitOn(operation, "handover.no_room_to_place", { neededBytes, availableBytes });
    }
    const address = await sourceAddress(operation);
    if (address === undefined) {
      return waitOn(operation, "handover.source_unreachable");
    }
    // Before the post, or the old box gives up filing to a box that will not take it.
    if (!oldBoxStillMain(address.chart, operation.sourceNodeId)) {
      return waitOn(operation, "handover.source_no_longer_main");
    }
    const acceptance = await readStoredAcceptance(deps, operationId);
    let answer: { status: number; text: string };
    try {
      answer = await boxExchange(
        new URL(`${address.base}/api/node/handover/${operationId}/acceptance`),
        {
          method: "POST",
          trust: { ca: address.ca, rejectUnauthorized: true },
          signal: AbortSignal.any([
            signal,
            AbortSignal.timeout(deps.acceptanceLimitMs ?? ACCEPTANCE_LIMIT_MS),
          ]),
          body: acceptance,
        },
        MAX_RELINQUISHMENT_BYTES,
      );
    } catch (error) {
      if (signal.aborted) return;
      logOnce("warn", "handover-destination.post_failed", errorCode(error), {
        operationId,
        sourceNodeId: operation.sourceNodeId,
        error: String(error),
      });
      return waitOn(operation, "handover.source_unreachable");
    }
    if (answer.status !== 200) {
      return waitOn(operation, refusalReason(answer.text, ACCEPTANCE_REFUSALS_WAITED_ON));
    }
    const relinquishment = await verifiedRelinquishment(deps, operation, acceptance, answer.text);
    if (relinquishment === null) {
      return waitOn(operation, "handover.relinquishment_invalid");
    }
    if (!oldBoxStillMain(await readNodeMembership(deps.db), operation.sourceNodeId)) {
      return waitOn(operation, "handover.source_no_longer_main");
    }
    await advanceHandover(deps, operationId, "filing_assumed", {}, relinquishment);
    deps.log("info", "handover-destination.filing_assumed", { operationId });
    deps.restart();
  }

  /** Whether this operation still has work a later tick must do. */
  async function workOn(operation: HandoverOperation): Promise<boolean> {
    const address = await sourceAddress(operation);
    if (address === undefined) {
      await waitOn(operation, "handover.source_unreachable");
      return true;
    }
    const { chart, source, base, ca } = address;
    let silentBecause: string | undefined;
    const status = await askPeerStatus({
      sign: (body) => signAsThisBox(deps, "query", body),
      publicKeyOf: await peerKeyOf(deps, chart),
      authorityOf: () => ca,
      query: { operationId: operation.operationId, purpose: "status" },
      onSilent: (_nodeId, reason) => {
        silentBecause = reason;
      },
    })({ nodeId: source.nodeId, url: base, standing: source.standing } as RoutableServer);

    const current = await stillWorkingOn(operation);
    if (current === null) return true;

    const reported = status?.requestedOperation;
    const described = reported !== undefined && describesOperation(reported, operation);
    if (described && reported.state === "abandoned") {
      await close(operation);
      return false;
    }
    const sourceInstallationId = status?.sourceCloudInstallationId;
    const eligibleSource =
      described && typeof sourceInstallationId === "string" && isUuid(sourceInstallationId)
        ? {
            sourceInstallationId,
            ...(status?.sourceCloudRemoteAccess === false && { remoteAccess: false as const }),
          }
        : undefined;
    if (held?.operationId === operation.operationId) {
      // Silence does not replace the signed status that accompanied this retained copy.
      if (status !== null) held.cloudSource = eligibleSource;
      await compareHeld(held, current);
      return true;
    }
    // A refused read goes on to the copy route, whose refusal names its reason, and which opens
    // only for a box restricted as handed over in this operation (`steppedDownBinding`).
    if (status === null && silentBecause !== "refused") {
      await waitOn(operation, "handover.source_unreachable", { silentBecause });
      return true;
    }
    if (status !== null) {
      if (reported === null) {
        await waitOn(operation, "handover.operation_unknown");
        return true;
      }
      if (!described) {
        await waitOn(operation, "handover.source_unreachable");
        return true;
      }
      // Only a box in its restricted start serves the copy, so asking now could only fail.
      if (reported.state === "prepared") {
        await waitOn(operation, "handover.not_stepped_down");
        return true;
      }
    }
    if (monotonicNow() >= fetchDueAt) await fetchCopy(operation, base, ca, eligibleSource);
    return true;
  }

  /** What the start that places would read here. A chart too broken to read says nothing there. */
  async function placingWouldStop(operation: HandoverOperation): Promise<boolean> {
    try {
      const row = await readNodeMembershipRow(deps.db);
      return movedOnFromSource(row?.document ?? null, operation.sourceNodeId);
    } catch (error) {
      deps.log("warn", "handover-destination.chart_unreadable", {
        operationId: operation.operationId,
        error: String(error),
      });
      return false;
    }
  }

  async function pass(): Promise<boolean> {
    const sweptNow = !sweptAtStart;
    if (sweptNow) {
      await removeClosedFolders();
      sweptAtStart = true;
    }
    const work = await readWork();
    if (work === null) {
      if (!sweptNow) await removeClosedFolders();
      return false;
    }
    const { kind, operation } = work;
    const nextPhase = `${operation.operationId}:${kind}`;
    if (phase !== nextPhase) {
      phase = nextPhase;
      fetchDueAt = 0;
      fetchDelay = TICK_MS;
      logged.clear();
    }
    if (kind === "place") {
      // A start that places records the event before this duty runs, and a start that refuses to
      // place is one this asks for no longer, so this cannot loop.
      if (await placingWouldStop(operation)) {
        await recordWait(operation, "handover.source_no_longer_main");
        return true;
      }
      await recordWait(operation, null);
      deps.log("warn", "handover-destination.restart_asked_again", {
        operationId: operation.operationId,
      });
      deps.restart();
      return true;
    }
    if (kind === "post") {
      await postAcceptance(operation);
      return true;
    }
    return workOn(operation);
  }

  async function loop(): Promise<void> {
    while (!signal.aborted) {
      woken = false;
      let more = true;
      try {
        more = await pass();
      } catch (error) {
        // A stop ends a comparison under way by rejecting it.
        if (!signal.aborted) {
          logOnce("error", "handover-destination.pass_failed", errorCode(error), {
            error: String(error),
          });
        }
      }
      await sleep(more ? tickMs : undefined);
    }
  }

  // Work can await a venue-sized check; folder retries must run independently of that wait.
  let cleanupTimer: NodeJS.Timeout;
  function scheduleCleanup(): void {
    cleanupTimer = setTimeout(() => {
      void removeClosedFolders().finally(() => {
        if (!signal.aborted) scheduleCleanup();
      });
    }, deps.cleanupIntervalMs ?? 60_000);
    cleanupTimer.unref();
  }
  scheduleCleanup();
  const running = loop();
  return {
    wake,
    stop: async () => {
      stopping.abort();
      clearTimeout(cleanupTimer);
      await running;
      await sweeping;
    },
  };
}
