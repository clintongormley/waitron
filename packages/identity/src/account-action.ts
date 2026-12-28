import { hashCode, matchesCode, liveRecoveryCode } from "./account-action-code.js";
import { purposeKeys, type KeyRing } from "@waitron/credentials";
import { checkManagerPassword, outsideCodeRecipient, outsideResetProof } from "./manager-login.js";
import { shouldOfferPasskey } from "./passkey-offer.js";
import { queueSecurityChangeMail } from "./security-change-mail.js";
import "./errors.js";
import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import {
  cancelMail,
  enqueueMail,
  outgoingMail,
  refusalOn,
  UNIQUE_VIOLATION,
  type Database,
  type Transaction,
  withRecoverableWrite,
  withTransaction,
  accountActions,
  passwordResetAttempts,
  dashboardSessions,
  recordActivity,
  loginEmailKey,
  persons,
  withFoldedPersonChanges,
} from "@waitron/db";
import { AppError, isAppError } from "@waitron/shared";
import { activateWithFirstPin, authorizePersonLoginChange, replacePersonPin } from "./staff.js";
import { normalizeEmail, isValidEmail } from "./email.js";
import { assertPasswordLength, hashPasswordAsync } from "./verify-password.js";
import { assertPinLength, hashPinAsync } from "./verify-pin.js";
import {
  dashboardAddress,
  startManagementSession,
  type ManagementSession,
} from "./management-session.js";
import { foldForUniqueness } from "./fold.js";
import { PERSONS_EMAIL } from "./person-constraints.js";

export type AccountActionPurpose =
  "invitation" | "password_reset" | "email_change" | "pin_recovery" | "sign_in";
type CredentialActionPurpose = "invitation" | "password_reset";

export const ACCOUNT_ACTION_TTL_MS = {
  invitation: 24 * 60 * 60 * 1000,
  password_reset: 30 * 60 * 1000,
  email_change: 30 * 60 * 1000,
  pin_recovery: 10 * 60 * 1000,
  sign_in: 10 * 60 * 1000,
} as const;
export const ACCOUNT_ACTION_CODE_TTL_MS = 10 * 60 * 1000;
export const ACCOUNT_ACTION_CODE_ATTEMPTS = 5;

/** A later expiry was stamped before a backward clock step, and counts as passed. */
function latestLiveExpiry(nowIso: string, purpose: AccountActionPurpose): string {
  return new Date(Date.parse(nowIso) + ACCOUNT_ACTION_TTL_MS[purpose]).toISOString();
}

function temporaryPassword(): string {
  const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  const group = () =>
    Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("");
  return [group(), group(), group()].join("-");
}

export function isResetPassword(value: string): boolean {
  return /^[2-9A-HJKMNP-Z]{4}-?[2-9A-HJKMNP-Z]{4}-?[2-9A-HJKMNP-Z]{4}$/i.test(value);
}

function recoveryInput(code: string, purpose?: RecoveryPurpose): boolean {
  return (
    (purpose !== "password_reset" && /^[0-9]{6}$/.test(code)) ||
    ((purpose === undefined || purpose === "password_reset") && isResetPassword(code))
  );
}

export interface IssuedAccountAction {
  id: string;
  personId: string;
  email: string;
  displayName: string;
  locale: string | null;
  purpose: AccountActionPurpose;
  code: string;
  codeExpiresAt: string;
  expiresAt: string;
}

/**
 * Issue a fresh action and invalidate any still-live predecessor of the same purpose. It also
 * deletes the person's used or expired actions of that purpose, so retiring a known person's code
 * walks no history the unknown-address decoy lacks (A159, #986).
 */
export async function issueAccountAction(
  tx: Transaction,
  input: {
    personId: string;
    purpose: AccountActionPurpose;
    keyRing: KeyRing;
    now?: Date;
  },
): Promise<IssuedAccountAction> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const [person] = await tx
    .select({
      email: persons.email,
      pendingEmail: persons.pendingEmail,
      displayName: persons.displayName,
      locale: persons.locale,
      status: persons.status,
      pinHash: persons.pinHash,
    })
    .from(persons)
    .where(eq(persons.id, input.personId));
  if (person === undefined) throw new AppError("person.not_found", { personId: input.personId });
  if (person.status === "suspended") {
    throw new AppError("person.suspended", { personId: input.personId });
  }
  if (input.purpose === "invitation" && person.status !== "pending") {
    throw new AppError("person.transition_invalid", {});
  }
  if (
    (input.purpose === "email_change" && person.status !== "active") ||
    (input.purpose === "pin_recovery" && (person.status !== "active" || person.pinHash === null))
  ) {
    throw new AppError("person.transition_invalid", {});
  }
  if (person.email === null) throw new AppError("person.email_invalid", {});
  const deliveryEmail =
    input.purpose === "email_change" ? normalizeEmail(person.pendingEmail ?? "") : person.email;
  if (!isValidEmail(deliveryEmail)) throw new AppError("person.email_invalid", {});

  if (input.purpose === "password_reset" || input.purpose === "pin_recovery")
    await assertRecoveryAttemptAvailable(tx, deliveryEmail, input.purpose, now);
  await deleteDeadActions(tx, input.personId, input.purpose, nowIso);
  await tx
    .update(accountActions)
    .set({ usedAt: nowIso })
    .where(
      and(
        eq(accountActions.personId, input.personId),
        eq(accountActions.purpose, input.purpose),
        isNull(accountActions.usedAt),
      ),
    );

  const code =
    input.purpose === "password_reset"
      ? temporaryPassword()
      : String(randomInt(1_000_000)).padStart(6, "0");
  const expiresAt = latestLiveExpiry(nowIso, input.purpose);
  const codeExpiresAt =
    input.purpose === "invitation"
      ? expiresAt
      : new Date(now.getTime() + ACCOUNT_ACTION_CODE_TTL_MS).toISOString();
  const [row] = await tx
    .insert(accountActions)
    .values({
      personId: input.personId,
      purpose: input.purpose,
      codeHash: hashCode(
        purposeKeys(input.keyRing, "account-action-code")[0]!,
        deliveryEmail,
        input.purpose,
        code,
      ),
      codeExpiresAt,
      createdAt: nowIso,
      expiresAt,
    })
    .returning({ id: accountActions.id });
  return {
    id: row!.id,
    personId: input.personId,
    email: deliveryEmail,
    displayName: person.displayName,
    locale: person.locale,
    purpose: input.purpose,
    code,
    codeExpiresAt,
    expiresAt,
  };
}

async function deleteDeadActions(
  tx: Transaction,
  personId: string,
  purpose: AccountActionPurpose,
  nowIso: string,
): Promise<void> {
  await tx
    .delete(accountActions)
    .where(
      and(
        eq(accountActions.personId, personId),
        eq(accountActions.purpose, purpose),
        or(
          isNotNull(accountActions.usedAt),
          lte(accountActions.expiresAt, nowIso),
          gt(accountActions.expiresAt, latestLiveExpiry(nowIso, purpose)),
        ),
      ),
    );
}

interface CompletionInput {
  purpose: CredentialActionPurpose;
  password: string;
  pin?: string;
  now?: Date;
}

export async function confirmEmailChangeByCode(
  tx: Transaction,
  input: { personId: string; code: string; keyRing: KeyRing; now?: Date },
): Promise<string | null> {
  const nowIso = (input.now ?? new Date()).toISOString();
  const [action] = await tx
    .select({
      id: accountActions.id,
      codeHash: accountActions.codeHash,
      pendingEmail: persons.pendingEmail,
    })
    .from(accountActions)
    .innerJoin(persons, eq(persons.id, accountActions.personId))
    .where(
      and(
        eq(accountActions.personId, input.personId),
        eq(accountActions.purpose, "email_change"),
        isNull(accountActions.usedAt),
        gt(accountActions.expiresAt, nowIso),
        lte(accountActions.expiresAt, latestLiveExpiry(nowIso, "email_change")),
        gt(accountActions.codeExpiresAt, nowIso),
        lt(accountActions.codeAttempts, ACCOUNT_ACTION_CODE_ATTEMPTS),
      ),
    )
    .orderBy(sql`${accountActions.createdAt} desc`)
    .limit(1);
  if (action === undefined || action.pendingEmail === null) return null;
  if (
    !matchesCode(input.keyRing, action.pendingEmail, "email_change", input.code, action.codeHash)
  ) {
    await tx
      .update(accountActions)
      .set({ codeAttempts: sql`${accountActions.codeAttempts} + 1` })
      .where(eq(accountActions.id, action.id));
    return null;
  }
  const claimed = await tx
    .update(accountActions)
    .set({ usedAt: nowIso })
    .where(and(eq(accountActions.id, action.id), isNull(accountActions.usedAt)))
    .returning({ id: accountActions.id });
  if (claimed.length !== 1) return null;
  try {
    const changed = await tx
      .update(persons)
      .set(
        withFoldedPersonChanges({
          email: action.pendingEmail,
          emailFolded: foldForUniqueness(action.pendingEmail),
          pendingEmail: null,
          pendingEmailFolded: null,
          emailVerifiedAt: nowIso,
        }),
      )
      .where(and(eq(persons.id, input.personId), eq(persons.pendingEmail, action.pendingEmail)))
      .returning({ email: persons.email });
    if (changed.length !== 1) return null;
    return changed[0]!.email;
  } catch (error) {
    if (refusalOn(error, UNIQUE_VIOLATION, PERSONS_EMAIL)) {
      throw new AppError("person.email_taken", { email: action.pendingEmail });
    }
    throw error;
  }
}

export interface AccountActionCompletion {
  personId: string;
  session: ManagementSession | null;
  offerPasskey?: boolean;
}

async function finishClaimedAction(
  tx: Transaction,
  input: CompletionInput,
  personId: string,
  nowIso: string,
  preparedHash?: string,
): Promise<AccountActionCompletion> {
  const passwordHash = preparedHash ?? (await hashPasswordAsync(input.password));
  const updated = await tx
    .update(persons)
    .set(
      withFoldedPersonChanges({
        passwordHash,
        emailVerifiedAt: nowIso,
        ...(input.purpose === "invitation"
          ? { pinHash: await hashPinAsync(input.pin!), status: "active" as const }
          : {}),
      }),
    )
    .where(eq(persons.id, personId))
    .returning({ id: persons.id });
  if (updated.length !== 1) throw new AppError("account_action.invalid", {});
  const ended = await tx
    .delete(dashboardSessions)
    .where(and(eq(dashboardSessions.personId, personId), isNull(dashboardSessions.endedAt)))
    .returning({ personId: dashboardSessions.personId });
  for (const row of ended)
    await recordActivity(tx, {
      kind: "dashboard.signed_out",
      subjectId: row.personId,
      personId: row.personId,
      data: { reason: "account_action_completed" },
    });
  if (input.purpose === "password_reset") {
    await queueSecurityChangeMail(tx, { personId, change: "password_changed" });
    if (dashboardAddress() === null) return { personId, session: null };
    return {
      personId,
      session: await startManagementSession(tx, { method: "password", personId }),
      offerPasskey: await shouldOfferPasskey(tx, { personId }),
    };
  }
  return {
    personId,
    session: await startManagementSession(tx, { method: "invitation", personId }),
  };
}

type RecoveryPurpose = "invitation" | "password_reset" | "pin_recovery";
type TillPinAction = Exclude<RecoveryPurpose, "password_reset">;

function recoveryEmailDigest(email: string, purpose: RecoveryPurpose | "outside_reset"): string {
  const folded = foldForUniqueness(email);
  return createHash("sha256")
    .update(
      purpose === "pin_recovery" || purpose === "outside_reset" ? `${purpose}\0${folded}` : folded,
      "utf8",
    )
    .digest("hex");
}

async function readAvailableResetAttempts(
  tx: Transaction,
  emailDigest: string,
  nowIso: string,
  includeRetryAfter: boolean,
  outside = false,
) {
  const expiresAt = outside
    ? new Date(Date.parse(nowIso) + 15 * 60_000).toISOString()
    : latestLiveExpiry(nowIso, "password_reset");
  const [attempts] = await tx
    .select({ count: passwordResetAttempts.count, expiresAt: passwordResetAttempts.expiresAt })
    .from(passwordResetAttempts)
    .where(
      and(
        eq(passwordResetAttempts.emailDigest, emailDigest),
        gt(passwordResetAttempts.expiresAt, nowIso),
        lte(passwordResetAttempts.expiresAt, expiresAt),
      ),
    );
  if (!outside && attempts?.count === ACCOUNT_ACTION_CODE_ATTEMPTS)
    throw new AppError(
      "account_action.rate_limited",
      includeRetryAfter
        ? {
            retryAfterSeconds: Math.ceil(
              (Date.parse(attempts.expiresAt) - Date.parse(nowIso)) / 1000,
            ),
          }
        : {},
    );
  return { attempts, expiresAt };
}

export async function assertRecoveryAttemptAvailable(
  db: Transaction,
  email: string,
  purpose: RecoveryPurpose,
  now = new Date(),
): Promise<void> {
  if (isValidEmail(email))
    await readAvailableResetAttempts(
      db,
      recoveryEmailDigest(email, purpose),
      now.toISOString(),
      purpose !== "password_reset",
    );
}

export async function assertPasswordResetAttemptAvailable(
  db: Transaction,
  email: string,
  now = new Date(),
) {
  email = normalizeEmail(email);
  await assertRecoveryAttemptAvailable(db, email, "password_reset", now);
  if (dashboardAddress() !== null && isValidEmail(email)) {
    const { attempts } = await readAvailableResetAttempts(
      db,
      recoveryEmailDigest(email, "outside_reset"),
      now.toISOString(),
      false,
      true,
    );
    if (attempts?.count === ACCOUNT_ACTION_CODE_ATTEMPTS)
      throw new AppError("account_action.rate_limited", {});
  }
}

const MISSING_RESET_CODE_HASH = "0".repeat(64);
type RecoveryCode = {
  email: string;
  code: string;
  keyRing: KeyRing;
  now?: Date;
  personId?: string;
};

async function findRecoveryCode(
  tx: Transaction,
  input: RecoveryCode,
  purpose?: RecoveryPurpose,
  includeRetryAfter = false,
  login = false,
) {
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email) || !recoveryInput(input.code, purpose)) return null;
  const nowIso = (input.now ?? new Date()).toISOString();
  const outside = purpose === "password_reset" && dashboardAddress() !== null;
  const emailDigest = recoveryEmailDigest(
    email,
    outside ? "outside_reset" : (purpose ?? "password_reset"),
  );
  const { attempts, expiresAt } = await readAvailableResetAttempts(
    tx,
    emailDigest,
    nowIso,
    includeRetryAfter,
    outside,
  );
  await tx
    .delete(passwordResetAttempts)
    .where(
      or(
        lte(passwordResetAttempts.expiresAt, nowIso),
        gt(passwordResetAttempts.expiresAt, latestLiveExpiry(nowIso, "password_reset")),
      ),
    );
  const [action] = await tx
    .select({
      id: accountActions.id,
      personId: accountActions.personId,
      codeHash: accountActions.codeHash,
      codeExpiresAt: accountActions.codeExpiresAt,
      totpSecret: persons.totpSecret,
      email: persons.email,
      status: persons.status,
    })
    .from(accountActions)
    .innerJoin(persons, eq(persons.id, accountActions.personId))
    .where(
      and(
        eq(loginEmailKey(), foldForUniqueness(email)),
        input.personId === undefined ? undefined : eq(persons.id, input.personId),
        purpose === undefined
          ? or(
              and(eq(persons.status, "pending"), eq(accountActions.purpose, "invitation")),
              and(eq(persons.status, "active"), eq(accountActions.purpose, "password_reset")),
            )
          : and(
              eq(persons.status, purpose === "invitation" ? "pending" : "active"),
              eq(accountActions.purpose, purpose),
            ),
        purpose === "pin_recovery" ? isNotNull(persons.pinHash) : undefined,
        liveRecoveryCode(nowIso),
      ),
    )
    .limit(1);
  const dashboardPurpose: CredentialActionPurpose =
    action?.status === "pending" ? "invitation" : "password_reset";
  const valid = matchesCode(
    input.keyRing,
    action?.email ?? email,
    purpose ?? dashboardPurpose,
    input.code,
    action?.codeHash ?? MISSING_RESET_CODE_HASH,
  );
  if (attempts?.count === ACCOUNT_ACTION_CODE_ATTEMPTS) return null;
  if (action === undefined || !valid) {
    const count = (attempts?.count ?? 0) + 1;
    const discard = Symbol();
    const target = passwordResetAttempts.emailDigest;
    await withRecoverableWrite(
      tx,
      async () => {
        await tx
          .insert(passwordResetAttempts)
          .values({ emailDigest, count, expiresAt })
          .onConflictDoUpdate({ target, set: { count, expiresAt } });
        // Do the same write for every address, but only a pending action can spend a login attempt.
        if (!action && login) throw discard;
      },
      (error) => {
        if (error !== discard) throw error;
      },
    );
    // An invitation can outlive the address block, so exhaust the outstanding proof as well.
    if (action?.status === "pending" && count === ACCOUNT_ACTION_CODE_ATTEMPTS)
      await tx
        .update(accountActions)
        .set({ usedAt: nowIso })
        .where(eq(accountActions.id, action.id));
    return null;
  }
  return {
    action,
    nowIso,
    emailDigest,
    clearAttempts: !outside && attempts !== undefined,
    dashboardPurpose,
  };
}

async function consumeRecoveryCode(
  tx: Transaction,
  proof: NonNullable<Awaited<ReturnType<typeof findRecoveryCode>>>,
): Promise<void> {
  await tx
    .update(accountActions)
    .set({ usedAt: proof.nowIso })
    .where(eq(accountActions.id, proof.action.id));
  if (proof.clearAttempts)
    await tx
      .delete(passwordResetAttempts)
      .where(eq(passwordResetAttempts.emailDigest, proof.emailDigest));
}

async function completeCredentialActionByCode(
  tx: Transaction,
  input: ResetInput & CompletionInput,
  preparedHash?: string,
): Promise<AccountActionCompletion | null> {
  const outside = dashboardAddress() !== null;
  if (outside && (input.purpose === "invitation" || !preparedHash)) return null;
  if (
    !outside &&
    (!isValidEmail(normalizeEmail(input.email)) || !recoveryInput(input.code, input.purpose))
  )
    return null;
  assertPasswordLength(input.password);
  if (input.purpose === "invitation") assertPinLength(input.pin ?? "");
  const proof = outside
    ? await outsideTemporaryPassword(tx, input, true)
    : await findRecoveryCode(tx, input, input.purpose);
  if (proof === null) return null;
  await consumeRecoveryCode(tx, proof);
  return finishClaimedAction(tx, input, proof.action.personId, proof.nowIso, preparedHash);
}

type ResetInput = RecoveryCode & {
  resetCookie?: string;
  issueCookie?: (value: string, expires: Date) => void;
  onRefusal?: (reason: string) => void;
  totp?: string;
  recoveryCode?: string;
};

async function outsideTemporaryPassword(tx: Transaction, input: ResetInput, saving: boolean) {
  const proof = await findRecoveryCode(tx, input, "password_reset", false, !saving);
  const expected = createHmac("sha256", purposeKeys(input.keyRing, "account-action-code")[0]!)
    .update(
      JSON.stringify([
        "outside-reset",
        dashboardAddress(),
        proof?.action.id,
        proof?.action.totpSecret,
      ]),
    )
    .digest("base64url");
  const supplied = Buffer.from(input.resetCookie ?? "");
  const accepted = await outsideResetProof(
    tx,
    { ...input, totpKeyRing: input.keyRing },
    proof?.action.personId,
    saving
      ? supplied.length === expected.length && timingSafeEqual(supplied, Buffer.from(expected))
      : undefined,
  );
  if (!accepted || !proof) return null;
  return { ...proof, resetCookie: expected };
}

export function completeInvitationByCode(
  tx: Transaction,
  input: RecoveryCode & { password: string; pin: string },
): Promise<AccountActionCompletion | null> {
  return completeCredentialActionByCode(tx, { ...input, purpose: "invitation" });
}

export async function completeDashboardPasswordReset(
  db: Database,
  input: ResetInput & { password: string },
) {
  let hash: string | undefined;
  if (dashboardAddress() !== null) {
    assertPasswordLength(input.password);
    hash = await hashPasswordAsync(input.password);
  }
  return withTransaction(db, (tx) =>
    completeCredentialActionByCode(tx, { ...input, purpose: "password_reset" }, hash),
  );
}

export function completePasswordResetByCode(
  tx: Transaction,
  input: ResetInput & { password: string },
): Promise<AccountActionCompletion | null> {
  return completeCredentialActionByCode(tx, { ...input, purpose: "password_reset" });
}

export async function checkTemporaryPassword(
  db: Database,
  input: ResetInput,
  checked?: Awaited<ReturnType<typeof checkManagerPassword>>,
): Promise<CredentialActionPurpose | null> {
  if (!checked) await checkManagerPassword(db, { email: input.email }, input.code);
  try {
    const proof = await withTransaction(db, (tx) =>
      dashboardAddress() === null
        ? findRecoveryCode(tx, input, undefined, false, true)
        : outsideTemporaryPassword(tx, input, false),
    );
    if (proof && "resetCookie" in proof && typeof proof.resetCookie === "string")
      input.issueCookie?.(proof.resetCookie, new Date(proof.action.codeExpiresAt));
    return proof?.dashboardPurpose ?? null;
  } catch (error) {
    if (isAppError(error) && error.code === "account_action.rate_limited") return null;
    throw error;
  }
}

export async function checkPinRecoveryCode(
  tx: Transaction,
  input: RecoveryCode,
  purpose: TillPinAction = "pin_recovery",
): Promise<boolean> {
  return (await findRecoveryCode(tx, input, purpose, true)) !== null;
}

export async function completePinRecoveryByCode(
  tx: Transaction,
  input: RecoveryCode & { pinHash: string },
  purpose: TillPinAction = "pin_recovery",
): Promise<string | null> {
  const proof = await findRecoveryCode(tx, input, purpose, true);
  if (proof === null) return null;
  await consumeRecoveryCode(tx, proof);
  const { personId } = proof.action;
  if (purpose === "invitation") {
    await activateWithFirstPin(tx, personId, input.pinHash);
    await tx.update(persons).set({ emailVerifiedAt: proof.nowIso }).where(eq(persons.id, personId));
  } else {
    await replacePersonPin(tx, personId, input.pinHash);
  }
  return personId;
}

export type AccountMailParams = {
  purpose: AccountActionPurpose;
  origin?: string;
  outsideReset?: true;
  issuedActionId?: string;
};
export async function queueAccountMail(
  tx: Transaction,
  input: AccountMailParams & {
    personId: string;
    requestedBy?: string;
    now?: Date;
  },
): Promise<void> {
  const now = input.now ?? new Date();
  await enqueueMail(tx, {
    kind: "account_action",
    dedupeKey: `account:${randomUUID()}`,
    personId: input.personId,
    requestedBy: input.requestedBy,
    params: {
      purpose: input.purpose,
      ...(input.outsideReset ? { outsideReset: true } : {}),
      ...(input.origin === undefined ? {} : { origin: input.origin }),
    },
    now,
    notAfter: new Date(now.getTime() + ACCOUNT_ACTION_TTL_MS[input.purpose]),
  });
}
export async function queueOutsideCode(
  tx: Transaction,
  input: Parameters<typeof outsideCodeRecipient>[1] & {
    origin: string;
    now: Date;
    codeRequest: "login" | "resend";
  },
) {
  const personId = await outsideCodeRecipient(tx, input);
  if (!personId) return;
  const [last] = await tx
    .select()
    .from(outgoingMail)
    .where(
      and(
        eq(outgoingMail.kind, "account_action"),
        eq(outgoingMail.personId, personId),
        sql`json_extract(${outgoingMail.params}, '$.purpose') = 'sign_in'`,
      ),
    )
    .orderBy(desc(outgoingMail.seq))
    .limit(1);
  if (last) {
    const elapsed = input.now.getTime() - Date.parse(last.queuedAt);
    const wait = input.codeRequest === "login" ? 300_000 : 60_000;
    if (elapsed >= 0 && elapsed < wait) {
      if (!last.params.issuedActionId) return;
      const [unused] = await tx
        .select({ id: accountActions.id })
        .from(accountActions)
        .where(
          and(
            eq(accountActions.id, String(last.params.issuedActionId)),
            isNull(accountActions.usedAt),
          ),
        );
      if (unused) return;
    }
    await cancelMail(tx, last.dedupeKey, input.now);
  }
  await queueAccountMail(tx, {
    personId,
    purpose: "sign_in",
    origin: input.origin,
    now: input.now,
  });
}

export async function queueAccountRecovery(
  tx: Transaction,
  input: {
    email: string;
    personId?: string;
    origin?: string;
    purpose?: RecoveryPurpose;
    now?: Date;
  },
): Promise<boolean> {
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) return false;
  const purpose = input.purpose ?? "password_reset";
  const [person] = await tx
    .select({ id: persons.id, status: persons.status })
    .from(persons)
    .where(
      and(
        eq(loginEmailKey(), foldForUniqueness(email)),
        input.personId === undefined ? undefined : eq(persons.id, input.personId),
        purpose === "pin_recovery"
          ? and(eq(persons.status, "active"), isNotNull(persons.pinHash))
          : purpose === "invitation"
            ? eq(persons.status, "pending")
            : inArray(persons.status, ["active", "pending"]),
      ),
    );
  if (person === undefined) {
    // The unknown address writes and removes one mail under deferred foreign keys. Its two
    // change-feed rows differ from the known address's single row.
    const personId = randomUUID();
    await tx.execute(sql`pragma defer_foreign_keys = on`);
    await queueAccountMail(tx, { ...input, personId, purpose });
    await tx.delete(outgoingMail).where(eq(outgoingMail.personId, personId));
    return false;
  }
  await queueAccountMail(tx, {
    ...input,
    personId: person.id,
    ...(dashboardAddress() !== null ? { outsideReset: true } : {}),
    purpose: person.status === "pending" ? "invitation" : purpose,
  });
  return true;
}

export async function queueInvitation(
  tx: Transaction,
  input: { managementSessionId: string; personId: string; origin: string; now?: Date },
): Promise<void> {
  const { authorizedBy } = await authorizePersonLoginChange(tx, input);
  await queueAccountMail(tx, { ...input, purpose: "invitation", requestedBy: authorizedBy });
}

export async function issueQueuedAccountAction(
  tx: Transaction,
  mail: { personId: string; params: AccountMailParams },
  input: { keyRing: KeyRing; now: Date },
): Promise<IssuedAccountAction | null> {
  try {
    const [person] = await tx
      .select({ pendingEmail: persons.pendingEmail, status: persons.status })
      .from(persons)
      .where(eq(persons.id, mail.personId));
    if (mail.params.purpose === "sign_in" && (!mail.params.origin || person?.status !== "active"))
      return null;
    if (mail.params.outsideReset) {
      if (mail.params.purpose !== "password_reset" || person?.status !== "active") return null;
      const now = input.now.toISOString();
      const [live] = await tx
        .select({ id: accountActions.id })
        .from(accountActions)
        .where(
          and(
            eq(accountActions.personId, mail.personId),
            eq(accountActions.purpose, "password_reset"),
            liveRecoveryCode(now),
          ),
        )
        .limit(1);
      if (live && live.id !== mail.params.issuedActionId) return null;
    }
    if (mail.params.purpose === "email_change" && !person?.pendingEmail) return null;
    return await issueAccountAction(tx, {
      personId: mail.personId,
      purpose: mail.params.purpose,
      ...input,
    });
  } catch (error) {
    if (
      isAppError(error) &&
      [
        "account_action.rate_limited",
        "person.not_found",
        "person.suspended",
        "person.transition_invalid",
        "person.email_invalid",
      ].includes(error.code)
    )
      return null;
    throw error;
  }
}
