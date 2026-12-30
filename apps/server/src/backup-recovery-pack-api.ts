import { isRemoteStaffRequest } from "./request-from-box.js";
import { isSecure } from "./encrypted-connection.js";
import { eq } from "drizzle-orm";
import type { Context, Hono } from "hono";
import { masterKeyId, masterKeyMatches, type KeyRing } from "@waitron/credentials";
import {
  insertMasterKey,
  readActivityForSubject,
  readCurrentMasterKey,
  readPackRecord,
  readSettings,
  RECOVERY_PACK_SETTINGS,
  removePackRecord,
  saveSettings,
  readVenue,
  recordActivity,
  savePackRecord,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { authorizeManager, requireFreshManagementSignIn, persons } from "@waitron/identity";
import type { ProvisionedNode } from "@waitron/module";
import { makeNewMasterKey, type MadeMasterKey, type NewMasterKey } from "@waitron/provisioning";
import {
  isPackCoverLocale,
  SETUP_PACK_MODE,
  recoveryPackFileName,
  type PackCoverLocale,
} from "@waitron/recovery-pack";
import {
  createErrorBoundary,
  readRawJsonBody,
  requireManagementSession,
} from "@waitron/server-kit";
import { AppError, decodeMasterKeyCode, encodeMasterKeyCode, isAppError } from "@waitron/shared";
import { checkBackupMasterKey, type BackupCheckConfig } from "./backup-master-key-check.js";
import { copyPlaces, readBackupDocument } from "./backup-copy-places.js";
import { errnoOf } from "./errno.js";
import { inTurn } from "./attempt-turns.js";
import { loadRecoveryKey, readHeldKey } from "./backup-config.js";
import {
  backupKeyFacts,
  backupKeyRecord,
  changeBackupKey,
  heldBackupKeyNumber,
  type BackupKeyChangeDeps,
} from "./backup-key-record.js";
import { drawRecoveryPack, nextPackNumber } from "./backup-recovery-pack-output.js";
import { packStatus } from "./backup-recovery-pack-status.js";
import { DISK_HOST_STATUS, repairDiskRoot, type WriteDiskMasterKey } from "./disk-master-key.js";
import { oldDiskRoots, pruneDiskRoots, saveDiskRoot } from "./disk-root.js";
import type { BackupRuntimeStatus } from "./backup-supervisor.js";
import type { Turns } from "./backup-turns.js";
import type { Logger } from "./logger.js";
import { createLiveOperationRateLimit } from "./live-operation-rate-limit.js";
import { checkTypedMasterKey } from "./master-key-record.js";
import { knownZone } from "./venue-time-zone.js";
import { sentFromThisOrigin } from "./own-page.js";
import type { CloudConnection } from "./cloud-client.js";
import type { WaitingMasterKey, WaitingMasterKeyHolder } from "./waiting-master-key.js";
import "./errors.js";

export interface BackupRecoveryPackMakeDeps extends BackupKeyChangeDeps {
  writeDiskMasterKey?: WriteDiskMasterKey;
  backupCheck?: BackupCheckConfig;
  cloud?: {
    connection: Pick<CloudConnection, "status" | "emergency">;
    managementOrigin: string;
    isPrimary: () => boolean;
  };
  db: Database;
  ring: KeyRing;
  node: ProvisionedNode;
  /** The backup API's own turns, so a Save or a key change waits for a pack being made. */
  turns: Turns;
  /** Shared with Change the backup key, which forgets it. */
  waitingMasterKey: WaitingMasterKeyHolder;
  readBoxEnv: () => Promise<Readonly<Record<string, string | undefined>>>;
  /** What the backup supervisor holds now; the key never leaves the server. */
  backups: () => Pick<BackupRuntimeStatus, "recoveryKey">;
  onboardingIntent?: "live" | "prepare" | "demo" | undefined;
  loadFonts: () => Promise<{ regular: Uint8Array; mono: Uint8Array }>;
  now: () => Date;
  reloadBackups: () => Promise<void>;
  /** Told as soon as the venue holds a new master key; must not reject. */
  masterKeyTaken: () => Promise<void>;
}

const makeRun = createErrorBoundary(
  {
    ...DISK_HOST_STATUS,
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "recovery.pack_connection_insecure": 403,
    "recovery.pack_origin_refused": 403,
    "recovery.pack_invalid": 400,
    "promotion.break_glass_invalid": 403,
    "recovery.rate_limited": 429,
    "backup.check_no_archive": 404,
    "backup.check_older_key": 403,
    "backup.check_secrets_unopenable": 422,
    "backup.staging_space_low": 507,
    "restore.archive_resource_limit": 507,
    "backup.archive_invalid": 422,
    "backup.destination_cancelled": 409,
    "management.request_invalid": 400,
    "password.invalid": 401,
    "password.throttled": 429,
    "totp.invalid": 401,
    "totp.required": 401,
    "passkey.not_registered": 401,
    "passkey.verification_failed": 401,
    "passkey.challenge_expired": 400,
  },
  "backup.failed",
);

/** An error's code, or a file-system error's errno; never its message. */
function failure(error: unknown): string {
  return isAppError(error) ? error.code : (errnoOf(error) ?? "unknown");
}

function invalid(reason: "shape" | "unknown_pack" | "already_taken"): never {
  throw new AppError("recovery.pack_invalid", { reason });
}

async function packKey(c: Context): Promise<string> {
  const body = await readRawJsonBody<unknown>(c);
  if (body === null || typeof body !== "object") invalid("shape");
  const typed = (body as { masterKey?: unknown }).masterKey;
  if (Object.keys(body).length !== 1 || typeof typed !== "string") invalid("shape");
  return typed;
}

function requireSecurePackRequest(c: Context): void {
  if (!isSecure(c)) {
    throw new AppError("recovery.pack_connection_insecure", {});
  }
  if (!sentFromThisOrigin(c)) {
    throw new AppError("recovery.pack_origin_refused", {});
  }
  if (c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    invalid("shape");
  }
}

/** Print a new copy with the current master key, or make a new master key, which needs no old one. */
type MakeRequest = { locale: PackCoverLocale } & (
  { masterKey: string } | { newMasterKey: true; pendingOnly?: true }
);

function makeRequest(body: unknown): MakeRequest {
  if (body === null || typeof body !== "object" || Array.isArray(body)) invalid("shape");
  const fields = body as Record<string, unknown>;
  const keys = Object.keys(fields).sort().join(",");
  if (
    !isPackCoverLocale(fields.locale) ||
    !(
      (keys === "locale,masterKey" && typeof fields.masterKey === "string") ||
      ((keys === "locale,newMasterKey" ||
        (keys === "locale,newMasterKey,pendingOnly" && fields.pendingOnly === true)) &&
        fields.newMasterKey === true)
    )
  ) {
    invalid("shape");
  }
  return fields as MakeRequest;
}

/**
 * The venue's Cloud start address, from a fresh read that says emergency start is open; `null` when
 * it is closed, stale, unreadable or not offered, of which the pack and its status say nothing.
 */
async function readCloudAddress(
  deps: BackupRecoveryPackMakeDeps,
  signal: AbortSignal,
): Promise<string | null> {
  const cloud = deps.cloud;
  if (!cloud?.isPrimary()) return null;
  try {
    if ((await cloud.connection.status()).state !== "complete") return null;
    const read = await cloud.connection.emergency(
      cloud.managementOrigin,
      AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    );
    if (!read) return null;
    const facts = read.emergency;
    return !read.stale && facts.status === "ready" && facts.open ? facts.address : null;
  } catch {
    return null;
  }
}

/** The typed key, refused unless it is the venue's current master key, as the pack prints it. */
async function printedMasterKey(tx: Transaction, typed: string): Promise<MadeMasterKey> {
  const { bytes, current } = await checkTypedMasterKey(tx, typed);
  return { masterKey: encodeMasterKeyCode(bytes), masterKeyName: current.name };
}

/** A new master key needs a confirmation given since the login; a printed pack also accepts a login
 * that counts as one. */
const freshSignInFor = (request: MakeRequest) => ({ loginCounts: !("newMasterKey" in request) });

type MakeInput = {
  cloudAddress: string | null;
  token: string;
  personId: string;
  request: MakeRequest;
  madeAt: string;
  newMasterKey: NewMasterKey | undefined;
};

/** Builds and renders one pack inside the caller's venue transaction, and records a Print. A new
 * master key's pack is recorded with the key, once the browser confirms the pack arrived. */
async function makePack(
  tx: Transaction,
  deps: BackupRecoveryPackMakeDeps,
  input: MakeInput,
): Promise<{
  fileName: string;
  number: number;
  madeAt: string;
  pdf: Uint8Array<ArrayBuffer>;
  cloudQr: boolean;
  copiesDigest?: string;
}> {
  const { request, madeAt, newMasterKey } = input;
  await authorizeManager(tx, { managementSessionId: input.token, permission: "system.manage" });
  await requireFreshManagementSignIn(tx, input.token, freshSignInFor(request));
  if (
    "newMasterKey" in request &&
    request.pendingOnly &&
    !(await readSettings(tx, RECOVERY_PACK_SETTINGS)).doc.pending
  )
    invalid("already_taken");
  const masterKey =
    newMasterKey?.made ??
    (await printedMasterKey(tx, (request as { masterKey: string }).masterKey));
  const venue = await readVenue(tx);
  const { number, record: previous, revision } = await nextPackNumber(tx);
  const mode = deps.onboardingIntent && SETUP_PACK_MODE[request.locale][deps.onboardingIntent];
  const fileName = recoveryPackFileName(mode, masterKey.masterKeyName, number);
  const { pdf, cloudQr, copiesDigest } = await drawRecoveryPack(
    {
      locale: request.locale,
      timeZone: venue.timeZone,
      loadFonts: deps.loadFonts,
      pack: { venueName: mode ? `${mode} · ${venue.name}` : venue.name, madeAt, number },
    },
    {
      cloudAddress: deps.cloud?.isPrimary() ? input.cloudAddress : null,
      masterKey,
      places: copyPlaces(await readBackupDocument(tx)),
    },
  );
  if (newMasterKey === undefined)
    await savePackRecord(
      tx,
      {
        number,
        madeAt,
        madeBy: input.personId,
        cloudQr,
        masterKeyPack: previous?.masterKeyPack ?? number,
        copiesDigest,
      },
      revision,
    );
  return { fileName, number, madeAt, pdf, cloudQr, copiesDigest };
}

export function mountBackupRecoveryPackMakeApi(
  app: Hono,
  deps: BackupRecoveryPackMakeDeps,
  log: Logger,
): void {
  const nodeId = deps.node.nodeId;
  const typedKeyAdmission = createLiveOperationRateLimit();
  const receiptAdmission = createLiveOperationRateLimit();
  const holder = deps.waitingMasterKey;
  let removalDue = false;

  // Setup can be signed out by the time the person uses the pack.
  app.post("/api/backup/recovery-pack/used", (c) => {
    c.header("Cache-Control", "no-store");
    return makeRun(c, log, async () => {
      requireSecurePackRequest(c);
      if (isRemoteStaffRequest(c))
        await authorizeManager(deps.db, {
          managementSessionId: requireManagementSession(c),
          permission: "system.manage",
          touch: false,
        });
      const typed = await packKey(c);
      // A receipt and a replacement must take turns even while confirmation writes the disk key.
      const markEnded = await receiptAdmission.withAdmission(() =>
        deps.turns(() =>
          withTransaction(deps.db, async (tx) => {
            let keyNumber: number;
            try {
              keyNumber = (await checkTypedMasterKey(tx, typed)).current.number;
            } catch (error) {
              if (isAppError(error) && error.code === "promotion.break_glass_invalid")
                throw new AppError("promotion.break_glass_invalid", {});
              throw error;
            }
            const { doc, revision } = await readSettings(tx, RECOVERY_PACK_SETTINGS);
            // A Preparation page left open through a Go live reports practice's pack here.
            if (!doc.pending || doc.carriedKey === keyNumber) return false;
            if (!("number" in doc)) {
              await removePackRecord(tx);
              return true;
            }
            const record = { ...doc };
            delete record.pending;
            delete record.carriedKey;
            await saveSettings(tx, RECOVERY_PACK_SETTINGS, {
              doc: record,
              expectedRevision: revision,
              personId: null,
            });
            return true;
          }),
        ),
      );
      // Not awaited: the disk can be slow.
      void retireOldDiskSlots(typed, markEnded).catch((error: unknown) => {
        log("warn", "backup.disk_slot_retire_failed", { errorCode: failure(error) });
      });
      return c.body(null, 204);
    });
  });

  app.post("/api/backup/recovery-pack", (c) => {
    c.header("Cache-Control", "no-store");
    return makeRun(c, log, async () => {
      requireSecurePackRequest(c);
      const token = requireManagementSession(c);
      await authorizeManager(deps.db, {
        managementSessionId: token,
        permission: "system.manage",
        touch: false,
      });
      const { personId } = await requireFreshManagementSignIn(deps.db, token);
      const request = makeRequest(await readRawJsonBody<unknown>(c));
      await requireFreshManagementSignIn(deps.db, token, freshSignInFor(request));
      const cloudAddress = await readCloudAddress(deps, c.req.raw.signal);
      c.req.raw.signal.throwIfAborted();
      const turn = <T>(body: () => Promise<T>) =>
        "masterKey" in request
          ? typedKeyAdmission.withAdmission(() => deps.turns(body))
          : deps.turns(body);
      const made = await turn(() =>
        inTurn(deps.db, `recovery-document:${nodeId}`, async () => {
          const held = await deps.readBoxEnv();
          const madeAt = deps.now().toISOString();
          const newMasterKey =
            "newMasterKey" in request ? makeNewMasterKey(madeAt.slice(0, 10)) : undefined;
          const nextKey =
            newMasterKey === undefined
              ? undefined
              : backupKeyRecord(
                  decodeMasterKeyCode(newMasterKey.made.masterKey),
                  // Any number is a fresh key under a new master key, so an unknown one is 0.
                  (heldBackupKeyNumber(held) ?? 0) + 1,
                  newMasterKey.publicKey,
                  newMasterKey.made.masterKeyName,
                );
          const pack = await withTransaction(deps.db, (tx) =>
            makePack(tx, deps, {
              cloudAddress,
              token,
              personId,
              request,
              madeAt,
              newMasterKey,
            }),
          );
          if ("masterKey" in request) {
            await repairDiskRoot(
              deps.stateDir,
              deps.writeDiskMasterKey,
              nodeId,
              request.masterKey,
            ).catch((error: unknown) => {
              log("warn", "backup.disk_root_repair_failed", { errorCode: failure(error) });
            });
          }
          if (newMasterKey === undefined || nextKey === undefined) {
            holder.forget();
          } else {
            holder.hold({
              ...("newMasterKey" in request && request.pendingOnly
                ? { pendingOnly: true as const }
                : {}),
              pack: pack.number,
              personId,
              name: newMasterKey.made.masterKeyName,
              checkValue: newMasterKey.checkValue,
              publicKey: newMasterKey.publicKey,
              madeAt: pack.madeAt,
              cloudQr: pack.cloudQr,
              copiesDigest: pack.copiesDigest,
              backupKeyNumber: nextKey.keyNumber,
            });
          }
          return { ...pack, masterKey: newMasterKey?.made };
        }),
      );
      log("info", "recovery.pack_made", {
        personId,
        number: made.number,
        cloudQr: made.cloudQr,
      });
      return c.body(made.pdf, 200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(made.fileName)}"`,
        "X-Waitron-Recovery-Pack": String(made.number),
        "X-Waitron-Recovery-Pack-Made-At": made.madeAt,
        ...(made.masterKey === undefined
          ? {}
          : {
              "X-Waitron-Master-Key": made.masterKey.masterKey,
              "X-Waitron-Master-Key-Name": encodeURIComponent(made.masterKey.masterKeyName),
            }),
      });
    });
  });

  const backupCheck = deps.backupCheck;
  let checking = false;
  if (backupCheck !== undefined)
    app.post("/api/backup/check", (c) => {
      c.header("Cache-Control", "no-store");
      return makeRun(c, log, async () => {
        requireSecurePackRequest(c);
        const token = requireManagementSession(c);
        const actor = {
          managementSessionId: token,
          permission: "system.manage",
          touch: false,
        } as const;
        await authorizeManager(deps.db, actor);
        const { personId } = await requireFreshManagementSignIn(deps.db, token);
        const body = await readRawJsonBody<unknown>(c);
        if (body === null || typeof body !== "object" || Object.keys(body).length !== 1)
          invalid("shape");
        const { masterKey } = body as { masterKey?: unknown };
        if (typeof masterKey !== "string") invalid("shape");
        return typedKeyAdmission.withAdmission(async () => {
          if (checking) throw new AppError("recovery.rate_limited", {});
          try {
            decodeMasterKeyCode(masterKey);
          } catch (error) {
            if (!isAppError(error)) throw error;
            throw new AppError("promotion.break_glass_invalid", {});
          }
          checking = true;
          const signal = c.req.raw.signal;
          try {
            const { archiveAt, keyName } = await checkBackupMasterKey({
              ...backupCheck,
              nodeId,
              db: deps.db,
              ring: deps.ring,
              stateDir: deps.stateDir,
              masterKey,
              signal,
            });
            await withTransaction(deps.db, async (tx) => {
              await authorizeManager(tx, actor);
              if (signal.aborted) throw new AppError("backup.destination_cancelled", {});
              await recordActivity(tx, {
                kind: "backup.master_key_checked",
                subjectId: nodeId,
                personId,
                at: deps.now(),
                data: { archiveAt, keyName },
              });
            });
            return c.json({ archiveAt });
          } finally {
            checking = false;
          }
        });
      });
    });

  app.get("/api/backup/recovery-pack", (c) => {
    c.header("Cache-Control", "no-store");
    return makeRun(c, log, async () => {
      const token = requireManagementSession(c);
      await authorizeManager(deps.db, {
        managementSessionId: token,
        permission: "system.manage",
        touch: false,
      });
      const cloudAddress = await readCloudAddress(deps, c.req.raw.signal);
      const env = await deps.readBoxEnv();
      const { key: fileKey } = await readHeldKey(async () => loadRecoveryKey(env));
      const status = await withTransaction(deps.db, async (tx) => {
        await authorizeManager(tx, {
          managementSessionId: token,
          permission: "system.manage",
          touch: false,
        });
        const record = await readPackRecord(tx);
        const [maker] =
          record === null || record.madeBy === null
            ? []
            : await tx
                .select({ name: persons.displayName })
                .from(persons)
                .where(eq(persons.id, record.madeBy));
        const loaded = deps.backups();
        const currentMasterKey = await readCurrentMasterKey(tx);
        const backups = await readBackupDocument(tx);
        const status = packStatus({
          record,
          madeByName: maker?.name ?? null,
          cloudOpen: deps.cloud?.isPrimary() === true && cloudAddress !== null,
          places: copyPlaces(backups),
          backupsUseOlderKey:
            loaded.recoveryKey !== undefined &&
            fileKey !== undefined &&
            loaded.recoveryKey !== fileKey,
          masterKey: currentMasterKey,
        });
        const checks = await readActivityForSubject(
          tx,
          { kind: "node", id: nodeId },
          {
            kinds: ["backup.master_key_checked"],
          },
        );
        const last = checks.at(-1);
        const lastBackupCheck =
          last?.kind === "backup.master_key_checked" &&
          last.at.getTime() >= deps.now().getTime() - 30 * 86400000
            ? { at: last.at.toISOString(), keyName: last.data.keyName }
            : null;
        return {
          ...status,
          canCheckBackup:
            backupCheck !== undefined && (backups?.archive?.destinations?.length ?? 0) > 0,
          lastBackupCheck,
          timeZone: knownZone((await readVenue(tx)).timeZone),
          backupKey: backupKeyFacts(env, currentMasterKey?.publicKey ?? null),
          ...(holder.waiting === undefined ? {} : { newKeyWaiting: true }),
        };
      });
      return c.json(status);
    });
  });

  /** Takes the waiting key as the venue's master key, and its pack as the venue's latest, once the
   * browser sends back the key its pack showed, and answers whether backups now take its backup
   * key. It does not ask the disk to remove the older slots: no page has shown the key yet. */
  async function confirmNewMasterKey(
    token: string,
    number: number,
    typed: string,
    signal: AbortSignal,
  ): Promise<boolean> {
    let bytes: Uint8Array | null = null;
    try {
      bytes = decodeMasterKeyCode(typed);
    } catch (error) {
      if (!isAppError(error)) throw error;
    }
    const waiting = holder.waiting;
    if (waiting === undefined || waiting.pack !== number) {
      const confirmed = await withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId: token,
          permission: "system.manage",
        });
        const record = await readPackRecord(tx);
        const current = await readCurrentMasterKey(tx);
        if (
          record?.masterKeyPack !== number ||
          current === null ||
          current.madeBy !== authorizedBy ||
          bytes === null ||
          !masterKeyMatches(bytes, current.checkValue)
        )
          invalid("unknown_pack");
        return { publicKey: current.publicKey, bytes };
      });
      if (deps.writeDiskMasterKey !== undefined) await saveDiskRoot(deps.stateDir, confirmed.bytes);
      return backupsTake(confirmed.publicKey);
    }
    if (bytes === null || !masterKeyMatches(bytes, waiting.checkValue)) invalid("unknown_pack");
    if (waiting.pendingOnly && !(await readSettings(deps.db, RECOVERY_PACK_SETTINGS)).doc.pending) {
      holder.forget();
      invalid("already_taken");
    }
    const authorizeWaiting = async (tx: Transaction, touch: boolean) => {
      const { authorizedBy } = await authorizeManager(tx, {
        managementSessionId: token,
        permission: "system.manage",
        touch,
      });
      // A tab already closed would never learn that the box took the key.
      if (waiting.personId !== authorizedBy || signal.aborted) invalid("unknown_pack");
    };
    if (deps.writeDiskMasterKey !== undefined) {
      // The backup turns serialize key changes. Disk work must leave the venue write lock free.
      await authorizeWaiting(deps.db, false);
      const current = await readCurrentMasterKey(deps.db);
      // A start looks for these files, not for slots, so it would never remove a slot with no file.
      await saveDiskRoot(deps.stateDir, bytes);
      await deps.writeDiskMasterKey(
        nodeId,
        bytes,
        false,
        current === null ? null : masterKeyId(current.publicKey).toString("hex"),
      );
    }
    await withTransaction(deps.db, async (tx) => {
      await authorizeWaiting(tx, true);
      await insertMasterKey(tx, {
        name: waiting.name,
        checkValue: waiting.checkValue,
        publicKey: waiting.publicKey,
        madeAt: new Date(waiting.madeAt),
        madeBy: waiting.personId,
      });
      const record = {
        number,
        madeAt: waiting.madeAt,
        madeBy: waiting.personId,
        cloudQr: waiting.cloudQr,
        masterKeyPack: number,
        copiesDigest: waiting.copiesDigest,
      };
      await savePackRecord(tx, record, undefined, true);
    });
    holder.forget();
    await deps.masterKeyTaken();
    return takeBackupKey(waiting, bytes);
  }

  /** Leaves the disk only the slot and key file of the typed key, if that is still the current one
   * and its pack is saved. A use that did not end the mark asks the disk only while a removal is
   * still due or another key's file is left. */
  async function retireOldDiskSlots(typed: string, markEnded: boolean): Promise<void> {
    const write = deps.writeDiskMasterKey;
    if (write === undefined) return;
    if (markEnded) removalDue = true;
    await deps.turns(async () => {
      const bytes = decodeMasterKeyCode(typed);
      try {
        const { doc } = await readSettings(deps.db, RECOVERY_PACK_SETTINGS);
        const current = await readCurrentMasterKey(deps.db);
        if (doc.pending || !current || !masterKeyMatches(bytes, current.checkValue)) return;
        const keyId = masterKeyId(current.publicKey).toString("hex");
        if (!removalDue && (await oldDiskRoots(deps.stateDir, keyId)).length === 0) return;
        await write(nodeId, bytes, true);
        await pruneDiskRoots(deps.stateDir, keyId);
        removalDue = false;
      } finally {
        bytes.fill(0);
      }
    });
  }

  async function takeBackupKey(waiting: WaitingMasterKey, masterKey: Uint8Array): Promise<boolean> {
    let failed = false;
    try {
      await changeBackupKey(
        deps,
        backupKeyRecord(masterKey, waiting.backupKeyNumber, waiting.publicKey, waiting.name),
        waiting.madeAt,
      );
    } catch (error) {
      log("warn", "backup.key_change_after_master_key_failed", { errorCode: failure(error) });
      failed = true;
    }
    // Also after a failure: the key file may have been replaced before a later step threw.
    try {
      await deps.reloadBackups();
    } catch (error) {
      log("warn", "backup.reload_after_write_failed", { errorCode: failure(error) });
      failed = true;
    }
    return !failed || backupsTake(waiting.publicKey);
  }

  /** Whether `backup.env` holds a backup key of this master key and the running backups, which keep
   * their old key when a reload is refused, hold the same one (the status's `backupsUseOlderKey`). */
  async function backupsTake(masterPublicKey: Uint8Array): Promise<boolean> {
    try {
      const env = await deps.readBoxEnv();
      if (backupKeyFacts(env, masterPublicKey)?.fromCurrentMasterKey !== true) return false;
      const running = deps.backups().recoveryKey;
      return running === undefined || running === loadRecoveryKey(env);
    } catch {
      return false;
    }
  }

  app.post("/api/backup/recovery-pack/:number/received", (c) => {
    c.header("Cache-Control", "no-store");
    return makeRun(c, log, async () => {
      requireSecurePackRequest(c);
      const token = requireManagementSession(c);
      await authorizeManager(deps.db, {
        managementSessionId: token,
        permission: "system.manage",
        touch: false,
      });
      // Read outside the write lock, which a slow client would otherwise hold against every sale.
      const typed = await packKey(c);
      const number = Number(c.req.param("number"));
      if (!Number.isSafeInteger(number)) invalid("unknown_pack");
      const changed = await deps.turns(() =>
        confirmNewMasterKey(token, number, typed, c.req.raw.signal),
      );
      return changed ? c.body(null, 204) : c.json({ backupKeyChanged: false });
    });
  });
}
