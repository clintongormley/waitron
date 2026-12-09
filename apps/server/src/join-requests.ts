import "./errors.js";
import { randomBytes, randomInt } from "node:crypto";
import { and, eq, gt, gte, inArray, lt, lte, ne, or, sql } from "drizzle-orm";
import {
  type Database,
  type Transaction,
  deviceApprovedProfiles,
  deviceNotDeleted,
  deviceProfiles,
  devices,
  joinRequests,
  nowIso,
  printAgents,
  withTransaction,
  newId,
} from "@waitron/db";
import { deviceTokenMatches, endDeviceSessions, hashDeviceToken } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import type { FormFactor } from "@waitron/layouts";
import type { ResolvedKitchenScreen } from "@waitron/module";
import { insertDevice, requireDeviceProfile, updateDeviceSettings } from "./device.js";
import { VENUE_SERVICE } from "./modules.js";
import { settleDevice } from "./device-equipment.js";
import { JOIN_TTL_MS, type PairingMode } from "./pairing-mode.js";
import type { TradingContext } from "./trading-context.js";

/** The predicate every statement here carries: a pending request belongs to the node that received
 * it (`join_requests.node_id`). */
const ownedBy = (cfg: Pick<TradingContext, "nodeId">) => eq(joinRequests.nodeId, cfg.nodeId);

/** Both surfaces' pending joins live in one table; this is which one a row is for. */
export type JoinRequestKind = "device" | "print_agent";

export { JOIN_TTL_MS } from "./pairing-mode.js";

/** Pending rows per kind, across this node's requests. It also bounds the numbers the decoy rule
 * must avoid. */
export const PENDING_CAP = 10;

/** A request made more than {@link JOIN_TTL_MS} before now has lapsed, and so has one stamped more
 * than that AHEAD of now: after the clock steps back it would otherwise stay approvable for the
 * step's length. */
const lapsedAt = () => {
  const now = Date.now();
  return {
    from: new Date(now - JOIN_TTL_MS).toISOString(),
    to: new Date(now + JOIN_TTL_MS).toISOString(),
  };
};

/** Delete every lapsed request this node holds, so a lapsed row never occupies the cap, never
 * blocks a number, and never appears in the pending list. */
async function sweepLapsed(tx: Transaction, cfg: TradingContext): Promise<void> {
  const { from, to } = lapsedAt();
  await tx
    .delete(joinRequests)
    .where(and(ownedBy(cfg), or(lt(joinRequests.createdAt, from), gt(joinRequests.createdAt, to))));
}

export type RequestWindow = Pick<PairingMode, "openSince" | "orphanedClaims">;

/**
 * Discard requests made before the window last shut and device requests whose claim has ended.
 *
 * Returns the ids of the claims whose hold has ended. The caller drops those claims only after its
 * transaction commits: dropped here, a rolled-back transaction would bring the row back unclaimed.
 */
export async function discardLapsedRequests(
  tx: Transaction,
  cfg: TradingContext,
  window: RequestWindow,
): Promise<string[]> {
  const since = window.openSince();
  const owned = ownedBy(cfg);
  await tx
    .delete(joinRequests)
    .where(since === null ? owned : and(owned, lt(joinRequests.createdAt, since)));
  const orphaned = window.orphanedClaims();
  if (orphaned.length > 0)
    await tx
      .delete(joinRequests)
      .where(and(owned, eq(joinRequests.kind, "device"), inArray(joinRequests.id, orphaned)));
  return orphaned;
}

/** Every number currently spoken for among this node's requests, EITHER kind, split by role. The
 * cross-surface scope is the point (design §1.2 rule 3): an agent request and a device request must
 * never show the same number, or an admin comparing across two screens can be honestly misled. */
export async function pendingNumbers(
  tx: Transaction,
  cfg: TradingContext,
): Promise<{ reals: Set<string>; decoys: Set<string> }> {
  const rows = await tx
    .select({ n: joinRequests.verificationNumber, d: joinRequests.decoyNumbers })
    .from(joinRequests)
    .where(ownedBy(cfg));
  return {
    reals: new Set(rows.map((r) => r.n)),
    decoys: new Set(rows.flatMap((r) => r.d)),
  };
}

/** `00`–`99`. Two digits because the number is COMPARED across a room, never typed — its job is
 * legibility, and what defends a mix-up is the distinctness rule plus deny-on-wrong, not entropy. */
function twoDigits(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Mint a pending join request: one real number and two decoys, obeying the cross-surface exclusion
 * (design §1.2 rule 3) and the per-kind cap.
 *
 * INVARIANT: the whole sweep → count → pick → insert sequence is atomic against every other
 * creator, or two creators pick off a stale reserved set (colliding numbers) and both pass the cap.
 * What arranges it is the venue file's write queue, which `withTransaction`
 * (`packages/db/src/tenancy.ts`) runs its body inside, not a lock this function takes. Receipt:
 * `assertExtraListForWrite` (`packages/menu/src/extras.ts`).
 */
export async function createJoinRequest(
  tx: Transaction,
  cfg: TradingContext,
  input: {
    kind: JoinRequestKind;
    label: string;
    /** Injectable for tests, and used only for the REAL number; production uses `randomInt(0, 100)`,
     * as decoys always do. */
    numbers?: () => number;
    /** A disabled device the knocking browser proved it is ({@link provenDisabledDevice}). */
    returning?: ReturningDevice | null;
    window?: RequestWindow & Pick<PairingMode, "nextDeviceAskAt">;
  },
): Promise<{
  joinId: string;
  verificationNumber: string;
  token: string;
  createdAt: string;
  droppedClaims: string[];
}> {
  const returningId = input.returning?.deviceId;
  if (input.returning != null) {
    // Check the observation before the sweeps can remove the pending request themselves.
    const row = await returningDeviceHashes(tx, cfg, input.returning.deviceId);
    if (
      row?.tokenHash !== input.returning.tokenHash ||
      row.pendingTokenHash !== input.returning.pendingTokenHash
    )
      throw new AppError("device.join_stale", {});
  }
  const droppedClaims =
    input.window === undefined ? [] : await discardLapsedRequests(tx, cfg, input.window);
  await sweepLapsed(tx, cfg);
  if (returningId !== undefined) {
    await tx
      .delete(joinRequests)
      .where(and(ownedBy(cfg), eq(joinRequests.id, returningId), eq(joinRequests.kind, "device")));
  }

  const [{ count }] = await tx
    .select({ count: sql<number>`count(*)` })
    .from(joinRequests)
    .where(and(ownedBy(cfg), eq(joinRequests.kind, input.kind)));
  if (count >= PENDING_CAP) throw new AppError("device.join_full", {});

  // The REAL number avoids every existing real AND every issued decoy; the DECOYS avoid every real.
  // Both directions matter because the decoys live as long as the row: otherwise a decoy issued at
  // 10:01 becomes somebody's real number at 10:02. The cap keeps the reserved values to sixty of a
  // hundred.
  const { reals, decoys } = await pendingNumbers(tx, cfg);
  // `input.numbers` drives only the REAL pick: a constant test generator would starve the decoy
  // loop on its own picks.
  const pick = (source: () => number, forbidden: ReadonlySet<string>): string | undefined => {
    for (let attempt = 0; attempt < 400; attempt++) {
      const candidate = twoDigits(source() % 100);
      if (!forbidden.has(candidate)) return candidate;
    }
    /* v8 ignore start */
    return undefined;
    /* v8 ignore stop */
  };
  const spokenFor = new Set([...reals, ...decoys]);
  const nextReal = input.numbers ?? (() => randomInt(0, 100));
  const verificationNumber = pick(nextReal, spokenFor);
  /* v8 ignore start */
  if (verificationNumber === undefined) throw new AppError("device.join_full", {});
  /* v8 ignore stop */
  const decoyNumbers: string[] = [];
  const decoyForbidden = new Set([...reals, verificationNumber]);
  while (decoyNumbers.length < 2) {
    const d = pick(() => randomInt(0, 100), decoyForbidden);
    /* v8 ignore start */
    if (d === undefined) throw new AppError("device.join_full", {});
    /* v8 ignore stop */
    decoyNumbers.push(d);
    decoyForbidden.add(d);
  }

  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashDeviceToken(token);
  const createdAt =
    returningId !== undefined && input.window !== undefined
      ? input.window.nextDeviceAskAt()
      : nowIso();
  const [row] = await tx
    .insert(joinRequests)
    .values({
      ...(returningId === undefined ? {} : { id: returningId }),
      nodeId: cfg.nodeId,
      kind: input.kind,
      label: input.label,
      tokenHash,
      verificationNumber,
      decoyNumbers,
      createdAt,
    })
    .returning({ id: joinRequests.id });
  // Keep the current proof until the browser presents the new one or a manager pairs the device.
  return { joinId: row!.id, verificationNumber, token, createdAt, droppedClaims };
}

interface ReturningDevice {
  deviceId: string;
  tokenHash: string;
  pendingTokenHash: string | null;
}

async function returningDeviceHashes(
  db: Database | Transaction,
  cfg: TradingContext,
  id: string,
): Promise<Omit<ReturningDevice, "deviceId"> | undefined> {
  const [row] = await db
    .select({ tokenHash: devices.tokenHash, pendingTokenHash: joinRequests.tokenHash })
    .from(devices)
    .leftJoin(
      joinRequests,
      and(ownedBy(cfg), eq(joinRequests.id, devices.id), eq(joinRequests.kind, "device")),
    )
    .where(and(eq(devices.id, id), eq(devices.active, false), deviceNotDeleted()));
  return row;
}

/** Only a returning join can match the prior proof, and only while the device is disabled. */
export async function provenDisabledDevice(
  db: Database,
  cfg: TradingContext,
  parsed: { id: string; token: string; prior?: string } | null,
): Promise<(ReturningDevice & { token: string }) | null> {
  if (parsed === null) return null;
  const row = await returningDeviceHashes(db, cfg, parsed.id);
  if (row === undefined) return null;
  let token = parsed.token;
  if (!deviceTokenMatches(token, row.tokenHash)) {
    if (parsed.prior === undefined || !deviceTokenMatches(parsed.prior, row.tokenHash)) return null;
    token = parsed.prior;
  }
  return { deviceId: parsed.id, ...row, token };
}

/**
 * What the Pair step offers for a returning device: the disabled row's own name, profile and
 * kitchen screens, and whether its profile was retired.
 */
export interface ReturningDetails {
  name: string;
  profileId: string;
  kitchenScreens: ResolvedKitchenScreen[];
  /** The profile was deleted while only disabled devices held it, so Pair cannot reuse it. */
  profileRetired: boolean;
}

/**
 * The pending device requests among `ids` that are a disabled device coming back, by id. A request
 * takes a device's id only after its knock proved the device's token ({@link createJoinRequest}).
 */
export async function returningDevicesOf(
  tx: Transaction,
  ids: readonly string[],
): Promise<Map<string, ReturningDetails>> {
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({
      id: devices.id,
      name: devices.label,
      profileId: devices.deviceProfileId,
      retiredAt: deviceProfiles.retiredAt,
    })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(and(inArray(devices.id, [...ids]), eq(devices.active, false), deviceNotDeleted()));
  const screens = await VENUE_SERVICE.readDevicesKitchenScreens(
    tx,
    rows.map((row) => row.id),
  );
  return new Map(
    rows.map(({ id, retiredAt, ...details }) => [
      id,
      { ...details, kitchenScreens: screens.get(id)!, profileRetired: retiredAt !== null },
    ]),
  );
}

/** The pending list the dashboard renders. The return type deliberately has NO number field: the list
 * must never carry the answer beside the question (design §1.2 rule 1), and a type that cannot express
 * it is a stronger guarantee than a `select` that happens not to ask for it. */
export async function listPendingJoinRequests(
  tx: Transaction,
  cfg: TradingContext,
  kind: JoinRequestKind,
): Promise<{ id: string; kind: JoinRequestKind; label: string; createdAt: string }[]> {
  await sweepLapsed(tx, cfg);
  return tx
    .select({
      id: joinRequests.id,
      kind: joinRequests.kind,
      label: joinRequests.label,
      createdAt: joinRequests.createdAt,
    })
    .from(joinRequests)
    .where(and(ownedBy(cfg), eq(joinRequests.kind, kind)))
    .orderBy(joinRequests.createdAt);
}

/** Fetch one of this node's pending requests by id, or throw `join_request.not_found`. */
async function requirePending(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
): Promise<{
  id: string;
  kind: JoinRequestKind;
  label: string;
  verificationNumber: string;
  decoyNumbers: string[];
  tokenHash: string;
}> {
  await sweepLapsed(tx, cfg);
  const [row] = await tx
    .select({
      id: joinRequests.id,
      kind: joinRequests.kind,
      label: joinRequests.label,
      verificationNumber: joinRequests.verificationNumber,
      decoyNumbers: joinRequests.decoyNumbers,
      tokenHash: joinRequests.tokenHash,
    })
    .from(joinRequests)
    .where(and(ownedBy(cfg), eq(joinRequests.id, id)));
  if (row === undefined) throw new AppError("join_request.not_found", {});
  return row;
}

/**
 * The kind and createdAt of one of this node's pending requests, or `undefined` when this node holds
 * no such row. The dashboard carries both fields when it checks a number or cancels an ask.
 *
 * Deliberately not {@link requirePending}'s throw: the by-id routes (`join-api.ts`) read the kind
 * BEFORE they authorize, and must refuse a caller without hardware administration whether or not the id
 * is live, or the status code enumerates pending requests. So the miss is a VALUE held until after
 * the gate.
 */
export async function findJoinRequest(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
): Promise<{ kind: JoinRequestKind; createdAt: string } | undefined> {
  await sweepLapsed(tx, cfg);
  const [row] = await tx
    .select({ kind: joinRequests.kind, createdAt: joinRequests.createdAt })
    .from(joinRequests)
    .where(and(ownedBy(cfg), eq(joinRequests.id, id)));
  return row;
}

/**
 * The three numbers the admin picks from: this request's own, plus its two stored decoys.
 *
 * The server builds the set and does not say which is real — the dashboard receives three
 * indistinguishable strings and posts back the one the admin tapped, so the check is server-side and
 * the page cannot leak the answer. The person is what is being tested, not the browser.
 *
 * The membership is fixed at join time and READ here, never re-rolled: two independently-rolled calls
 * would intersect in exactly one value — the real one — which hands the answer to any client with a
 * management session (design §1.2 rule 2). Only the shuffle order varies per call.
 */
export async function challengeFor(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
): Promise<{ choices: string[] }> {
  const row = await requirePending(tx, cfg, id);
  const choices = [row.verificationNumber, ...row.decoyNumbers];

  // Fisher-Yates over a cryptographic source: a predictable position would let a careless admin learn
  // "the real one is always first" and stop comparing, which is the whole failure this guards against.
  for (let i = choices.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [choices[i], choices[j]] = [choices[j]!, choices[i]!];
  }
  return { choices };
}

async function approvedDeviceWithToken(
  tx: Transaction,
  id: string,
  token: string,
): Promise<boolean> {
  const [accepted] = await tx
    .select({ tokenHash: devices.tokenHash })
    .from(devices)
    .where(and(eq(devices.id, id), eq(devices.active, true)));
  return accepted !== undefined && deviceTokenMatches(token, accepted.tokenHash);
}

export function withdrawDeviceJoin(
  db: Database,
  cfg: TradingContext,
  { id, token }: { id: string; token: string },
  window: Pick<PairingMode, "dropClaim">,
): Promise<"ended" | "approved"> {
  return withTransaction(db, async (tx) => {
    const [withdrawn] = await tx
      .delete(joinRequests)
      .where(
        and(
          ownedBy(cfg),
          eq(joinRequests.id, id),
          eq(joinRequests.kind, "device"),
          eq(joinRequests.tokenHash, hashDeviceToken(token)),
        ),
      )
      .returning({ id: joinRequests.id });
    if (withdrawn !== undefined) {
      // Drop the check in this write turn, before a replacement can claim the same id.
      window.dropClaim(id);
      return "ended";
    }
    return (await approvedDeviceWithToken(tx, id, token)) ? "approved" : "ended";
  });
}

type JoinStatus = "pending" | "approved" | "not_approved";

/** A pending request whose token does not verify is `not_approved`; it never falls through to an
 * accepted row. */
async function pendingStatus(
  tx: Transaction,
  cfg: TradingContext,
  joinId: string,
  token: string,
  confirmDevice = false,
): Promise<JoinStatus | undefined> {
  const [pending] = await tx
    .select({ tokenHash: joinRequests.tokenHash, kind: joinRequests.kind })
    .from(joinRequests)
    .where(and(ownedBy(cfg), eq(joinRequests.id, joinId)));
  if (pending === undefined) return undefined;
  if (!deviceTokenMatches(token, pending.tokenHash)) return "not_approved";
  if (confirmDevice && pending.kind === "device") {
    await tx
      .update(devices)
      .set({ tokenHash: pending.tokenHash })
      .where(
        and(
          eq(devices.id, joinId),
          eq(devices.active, false),
          deviceNotDeleted(),
          ne(devices.tokenHash, pending.tokenHash),
        ),
      );
  }
  return "pending";
}

/**
 * What a joiner polling with `${joinId}.${token}` should be told.
 *
 * The id is carried THROUGH accept — an accepted request becomes a `devices` row with the same id and
 * the same token hash — so one selector answers both questions and the joiner's cookie is set once, at
 * join, and never re-issued. Denied, lapsed and never-existed all fold into `not_approved`: the
 * joiner's recovery is identical in every case.
 */
export async function readJoinStatus(
  db: Database,
  cfg: TradingContext,
  joinId: string,
  token: string,
  window: RequestWindow & Pick<PairingMode, "dropClaim">,
): Promise<JoinStatus> {
  let dropped: string[] = [];
  const status = await withTransaction(db, async (tx): Promise<JoinStatus> => {
    await sweepLapsed(tx, cfg);
    dropped = await discardLapsedRequests(tx, cfg, window);
    const pending = await pendingStatus(tx, cfg, joinId, token, true);
    if (pending !== undefined) return pending;
    return (await approvedDeviceWithToken(tx, joinId, token)) ? "approved" : "not_approved";
  });
  for (const id of dropped) window.dropClaim(id);
  return status;
}

/**
 * Compare the tapped number with a device request's own. A mismatch DELETES the request and is
 * returned, not thrown, so the deletion commits and a wrong tap cannot be retried.
 *
 * `ask` names the ask the manager was shown ({@link findJoinRequest}); one another ask has replaced
 * is `join_request.not_found`, and the request now under its id is neither deleted nor matched.
 */
export async function checkDeviceJoinNumber(
  tx: Transaction,
  cfg: TradingContext,
  ask: { id: string; createdAt: string },
  choice: string,
): Promise<{ ok: boolean }> {
  await sweepLapsed(tx, cfg);
  const where = and(
    ownedBy(cfg),
    eq(joinRequests.id, ask.id),
    eq(joinRequests.createdAt, ask.createdAt),
    eq(joinRequests.kind, "device"),
  );
  const [row] = await tx
    .select({ n: joinRequests.verificationNumber })
    .from(joinRequests)
    .where(where);
  if (row === undefined) throw new AppError("join_request.not_found", {});
  if (choice === row.n) return { ok: true };
  await tx.delete(joinRequests).where(where);
  return { ok: false };
}

/**
 * Approve a device's ask-to-join.
 *
 * SINGLE-USE IS STRUCTURAL: the first thing this does is a `DELETE … RETURNING` — CONSUME before
 * deciding anything. The venue file's write queue (`packages/store/src/write-queue.ts`) admits one
 * write transaction at a time, so a second accept of the same request runs after the first commits,
 * matches zero rows, and throws `join_request.not_found` rather than colliding on the device
 * insert, which reuses the request's id. That queue is this process's; a second process on the file
 * is outside it. The kind predicate rides the SAME delete, so a device accept can never consume an
 * agent's request.
 *
 * ONE transaction: a later failure (an unknown profile, a missing station, a taken device name)
 * rolls the consumption back too, so the request survives for a genuine retry.
 *
 * The number is not compared here: {@link checkDeviceJoinNumber} compared it earlier, and the
 * accept route refuses a login that holds no live claim from that check. The device is named
 * `input.label`, not the label the request was made with.
 *
 * A request holding a disabled device's id (a returning knock, {@link createJoinRequest}) enables
 * that row, under the request's token, rather than inserting one. One holding a deleted device's id
 * is refused `join_request.not_found`, and the request stays until it lapses.
 */
export async function acceptDeviceJoinRequest(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
  input: {
    label: string;
    profileId: string;
  },
): Promise<{ deviceId: string; name: string; formFactor: FormFactor }> {
  await sweepLapsed(tx, cfg);

  const [row] = await tx
    .delete(joinRequests)
    .where(and(ownedBy(cfg), eq(joinRequests.id, id), eq(joinRequests.kind, "device")))
    .returning({
      id: joinRequests.id,
      tokenHash: joinRequests.tokenHash,
    });
  if (row === undefined) throw new AppError("join_request.not_found", {});
  const [existing] = await tx
    .select({
      id: devices.id,
      active: devices.active,
      deletedAt: devices.deletedAt,
      profileId: devices.deviceProfileId,
    })
    .from(devices)
    .where(eq(devices.id, row.id));
  if (existing !== undefined && existing.deletedAt !== null)
    throw new AppError("join_request.not_found", {});

  const { formFactor } = await requireDeviceProfile(tx, input.profileId);

  if (existing !== undefined && !existing.active) {
    // An ACTIVE row with this id is left to the insert below, which refuses it.
    await updateDeviceSettings(
      tx,
      existing,
      { label: input.label, profileId: input.profileId },
      { active: true, tokenHash: row.tokenHash },
    );
    if (existing.profileId !== input.profileId) {
      // The manager chose a replacement profile, so the former active profile loses its approval.
      await tx
        .delete(deviceApprovedProfiles)
        .where(
          and(
            eq(deviceApprovedProfiles.deviceId, row.id),
            eq(deviceApprovedProfiles.deviceProfileId, existing.profileId),
          ),
        );
    }
    // A device switched off outside Delete may still have open sessions.
    await endDeviceSessions(tx, row.id);
    return { deviceId: row.id, name: input.label, formFactor };
  }

  await insertDevice(tx, {
    id: row.id,
    deviceProfileId: input.profileId,
    label: input.label,
    tokenHash: row.tokenHash,
    active: true,
  });
  await settleDevice(tx, row.id, { acquire: true });

  return { deviceId: row.id, name: input.label, formFactor };
}

/** What {@link acceptPrintAgentJoinRequest} hands back. A wrong choice is a RESULT, never a throw:
 * an AppError would roll the consuming delete back into existence and turn a wrong tap into an
 * unlimited retry (design §1.2). */
export type AgentAcceptResult =
  { ok: true; agentId: string; name: string } | { ok: false; reason: "mismatch" };

/**
 * Approve a print agent's ask-to-join. Unlike {@link acceptDeviceJoinRequest}, it compares the
 * number itself, after the consuming delete, and binds nothing. The `print_agents` row takes the
 * request's own id and token hash, so the bearer the agent has held since join keeps working.
 */
export async function acceptPrintAgentJoinRequest(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
  input: { choice: string },
): Promise<AgentAcceptResult> {
  await sweepLapsed(tx, cfg);
  const [row] = await tx
    .delete(joinRequests)
    .where(and(ownedBy(cfg), eq(joinRequests.id, id), eq(joinRequests.kind, "print_agent")))
    .returning({
      id: joinRequests.id,
      label: joinRequests.label,
      verificationNumber: joinRequests.verificationNumber,
      tokenHash: joinRequests.tokenHash,
    });
  if (row === undefined) throw new AppError("join_request.not_found", {});
  if (input.choice !== row.verificationNumber) {
    // Already consumed by the delete above — a wrong tap is single-use, same as `checkDeviceJoinNumber`.
    return { ok: false, reason: "mismatch" };
  }

  await tx.insert(printAgents).values({
    id: row.id,
    name: row.label,
    tokenHash: row.tokenHash,
    active: true,
  });
  return { ok: true, agentId: row.id, name: row.label };
}

/**
 * Pending requests belong to this node. An approved agent can follow another box, so look it up
 * by id across nodes. Tell it about revocation or denial only after its token matches.
 */
export async function readAgentJoinStatus(
  db: Database,
  cfg: TradingContext,
  joinId: string,
  token: string,
  window?: RequestWindow & Pick<PairingMode, "dropClaim" | "deniedAgentHash">,
): Promise<JoinStatus | "denied" | "revoked"> {
  let dropped: string[] = [];
  const status = await withTransaction(
    db,
    async (tx): Promise<JoinStatus | "denied" | "revoked"> => {
      if (window !== undefined) dropped = await discardLapsedRequests(tx, cfg, window);
      await sweepLapsed(tx, cfg);
      const pending = await pendingStatus(tx, cfg, joinId, token);
      if (pending !== undefined) return pending;
      const [accepted] = await tx
        .select({ tokenHash: printAgents.tokenHash, active: printAgents.active })
        .from(printAgents)
        .where(eq(printAgents.id, joinId));
      if (accepted !== undefined && deviceTokenMatches(token, accepted.tokenHash))
        return accepted.active ? "approved" : "revoked";
      const deniedHash = window?.deniedAgentHash(joinId);
      return deniedHash !== undefined && deviceTokenMatches(token, deniedHash)
        ? "denied"
        : "not_approved";
    },
  );
  for (const id of dropped) window?.dropClaim(id);
  return status;
}

export async function denyJoinRequest(
  tx: Transaction,
  cfg: TradingContext,
  id: string,
  rememberDenial?: (tokenHash: string) => void,
): Promise<JoinRequestKind> {
  const row = await requirePending(tx, cfg, id);
  await tx.delete(joinRequests).where(and(ownedBy(cfg), eq(joinRequests.id, id)));
  if (row.kind === "print_agent") rememberDenial?.(row.tokenHash);
  return row.kind;
}

const returningOf = (cfg: TradingContext, deviceId: string) => {
  const { from, to } = lapsedAt();
  return and(
    ownedBy(cfg),
    eq(joinRequests.id, deviceId),
    eq(joinRequests.kind, "device"),
    gte(joinRequests.createdAt, from),
    lte(joinRequests.createdAt, to),
  );
};

/** Whether this node holds a pending request from the device to come back. */
export async function hasReturningRequest(
  tx: Transaction,
  cfg: TradingContext,
  deviceId: string,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: joinRequests.id })
    .from(joinRequests)
    .where(returningOf(cfg, deviceId));
  return row !== undefined;
}

/** Deletes this node's pending request from the device to come back; false when there was none. */
export async function endReturningRequest(
  tx: Transaction,
  cfg: TradingContext,
  deviceId: string,
): Promise<boolean> {
  const ended = await tx
    .delete(joinRequests)
    .where(returningOf(cfg, deviceId))
    .returning({ id: joinRequests.id });
  return ended.length > 0;
}

/**
 * Enrol the print agent running on box `nodeId`: this box's own over loopback, or a box its chart
 * lists through `print-agent-enrol-api.ts`. Idempotent per box: a box that has lost its token re-asks,
 * and this refreshes the existing row's token, so the agent id is stable and its printer bindings
 * survive. A REVOKED row is refused with `device.join_revoked`, never reactivated, so a deliberate
 * revoke sticks. The token has the accept shape `${agentId}.${secret}`.
 */
export async function selfEnrolNodeAgent(
  tx: Transaction,
  input: { nodeId: string; name: string },
): Promise<{ agentId: string; token: string }> {
  const [existing] = await tx
    .select({ id: printAgents.id, active: printAgents.active })
    .from(printAgents)
    .where(eq(printAgents.nodeId, input.nodeId));

  if (existing !== undefined && !existing.active) throw new AppError("device.join_revoked", {});

  const secret = randomBytes(32).toString("base64url");
  const tokenHash = hashDeviceToken(secret);

  if (existing !== undefined) {
    await tx.update(printAgents).set({ tokenHash }).where(eq(printAgents.id, existing.id));
    return { agentId: existing.id, token: `${existing.id}.${secret}` };
  }

  // The `(node_id)` unique index refuses a second row for the same node.
  const agentId = newId();
  await tx.insert(printAgents).values({
    id: agentId,
    nodeId: input.nodeId,
    name: input.name,
    tokenHash,
    active: true,
  });
  return { agentId, token: `${agentId}.${secret}` };
}
