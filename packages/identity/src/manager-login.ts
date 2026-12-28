import { openText, type KeyRing } from "@waitron/credentials";
import "./errors.js";
import { createHmac, randomBytes } from "node:crypto";
import { AppError } from "@waitron/shared";
import type { Database, Transaction } from "@waitron/db";
import { and, eq, isNull } from "drizzle-orm";
import { liveRecoveryCode, matchesCode } from "./account-action-code.js";
import { accountActions, loginEmailKey, persons, withRecoverableWrite } from "@waitron/db";
import { normalizeEmail } from "./email.js";
import { foldForUniqueness } from "./fold.js";
import { hashPassword, verifyPassword } from "./verify-password.js";
import { totpStep, generateTotpSecret } from "./totp.js";
import { consumeRecoveryCode, matchesRecoveryCode } from "./mfa.js";
import type { Permission } from "./permissions.js";
import { holds, type PersonAuthority } from "./authority.js";
import {
  dashboardAddress,
  resolveManagementSession,
  startManagementSession,
  type ManagementSession,
  type SessionProof,
} from "./management-session.js";
import { DUMMY, issueCheck, trustedVerdict, type SecretCheck } from "./secret-check.js";

// Checked against on the paths that refuse without a real hash, so they cost the same KDF work as a
// wrong password: a faster refusal would be a user-enumeration oracle.
const DUMMY_PASSWORD_HASH = hashPassword("timing-equalization-dummy");

const PERSON_LOGIN_COLUMNS = {
  id: persons.id,
  email: persons.email,
  status: persons.status,
  passwordHash: persons.passwordHash,
  totpSecret: persons.totpSecret,
  lastLoginStep: persons.lastLoginStep,
  outsideFailures: persons.outsideFailures,
};
// Extracted so `PersonLoginRow` is INFERRED from the query, keeping `status` the column's literal
// union rather than a widened `string`.
function selectPersonLogin(tx: Transaction) {
  return tx.select(PERSON_LOGIN_COLUMNS).from(persons);
}
type PersonLoginRow = Awaited<ReturnType<typeof selectPersonLogin>>[number];

/** The row {@link loginManager} (by `email`) or {@link loginManagerById} (by `personId`) signs in. */
async function findPersonLogin(
  db: Database | Transaction,
  who: { email: string } | { personId: string },
): Promise<PersonLoginRow | undefined> {
  const [person] = await selectPersonLogin(db).where(
    "email" in who
      ? eq(loginEmailKey(), foldedLoginEmail(who.email))
      : eq(persons.id, who.personId),
  );
  return person;
}

/** An email folded as sign-in matches it, so two spellings of one address compare equal. */
export function foldedLoginEmail(email: string): string {
  return foldForUniqueness(normalizeEmail(email));
}

const UNKNOWN_LOGIN_KEY = randomBytes(32);

function idForUnknownLogin(email: string): string {
  const hex = createHmac("sha256", UNKNOWN_LOGIN_KEY).update(foldedLoginEmail(email)).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * For a route that signs in by email through a seam taking only an id. Hashes nothing, so the one
 * hash stays the seam's; an id no person holds is refused there as a wrong password is. The seam
 * queues attempts by id, so an address with no active account keeps one id for the life of the
 * process, or attempts sent at once would finish sooner for it than for a real account.
 */
export async function personIdForLoginEmail(db: Database, email: string): Promise<string> {
  const person = await findPersonLogin(db, { email });
  return person?.status === "active" ? person.id : idForUnknownLogin(email);
}

/**
 * Opens no transaction, so a caller holding none leaves the write lock free while the key is
 * derived. Pass the result to {@link loginManager} or {@link loginManagerById} inside the
 * transaction; the authenticator code is still checked there.
 */
export async function checkManagerPassword(
  db: Database,
  who: { email: string } | { personId: string },
  password: string,
): Promise<SecretCheck> {
  const person = await findPersonLogin(db, who);
  const personId = person?.id ?? null;
  if (person?.status !== "active" || person.passwordHash === null) {
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return issueCheck({ personId, secret: password, derivedAgainst: DUMMY, matches: false });
  }
  const matches = await verifyPassword(password, person.passwordHash);
  return issueCheck({ personId, secret: password, derivedAgainst: person.passwordHash, matches });
}

// Every refusal is `password.invalid` with no params, whatever the cause, except that the email
// path, and the id path when given `askForCode`, asks for the authenticator code with
// `totp.required` once the password is right. The cause travels only as the error's log-only
// `reason`.
async function completeManagerLogin(
  tx: Transaction,
  input: {
    password: string;
    totp?: string;
    recoveryCode?: string;
    totpKeyRing: KeyRing;
    checked?: SecretCheck;
  },
  person: PersonLoginRow | undefined,
  purpose: "dashboard" | "confirmation",
  missingFactorCode: "totp.required" | "password.invalid",
): Promise<ManagementSession> {
  const personId = person?.id ?? null;
  if (person?.status !== "active" || person.passwordHash === null) {
    if (trustedVerdict(input.checked, personId, input.password, DUMMY) === undefined) {
      await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
    }
    const reason =
      person === undefined
        ? "unknown_account"
        : person.status === "active"
          ? "no_password"
          : person.status;
    throw new AppError("password.invalid", {}, { reason });
  }
  const matches =
    trustedVerdict(input.checked, personId, input.password, person.passwordHash) ??
    (await verifyPassword(input.password, person.passwordHash));
  if (!matches) {
    throw new AppError("password.invalid", {}, { reason: "wrong_password" });
  }
  let proof: SessionProof = "password";
  if (person.totpSecret !== null) {
    if (input.totp === undefined && input.recoveryCode === undefined) {
      throw new AppError(missingFactorCode, {}, { reason: "missing_code" });
    }
    const secret = openText(input.totpKeyRing, "totp", person.totpSecret);
    const step =
      input.totp !== undefined && secret !== null ? totpStep(input.totp, secret.value) : null;
    const totpOk =
      step !== null && (purpose === "confirmation" || step > (person.lastLoginStep ?? -1));
    if (totpOk && purpose === "dashboard") await recordStep(tx, person.id, step);
    const recoveryOk =
      !totpOk &&
      input.recoveryCode !== undefined &&
      (await consumeRecoveryCode(tx, person.id, input.recoveryCode));
    if (!totpOk && !recoveryOk) {
      // Names the last check that failed: a recovery code is tried only once the code has failed.
      const reason =
        input.recoveryCode !== undefined
          ? "wrong_recovery_code"
          : secret === null
            ? "unreadable_secret"
            : "wrong_code";
      throw new AppError("password.invalid", {}, { reason });
    }
    if (recoveryOk) proof = "recovery-code";
  }
  return startManagementSession(tx, { method: "password", personId: person.id, proof });
}

export async function loginManager(
  tx: Transaction,
  input: {
    email: string;
    password: string;
    totp?: string;
    recoveryCode?: string;
    totpKeyRing: KeyRing;
    /** From {@link checkManagerPassword}, taken before the transaction opened. */
    checked?: SecretCheck;
  },
  purpose: "dashboard" | "confirmation" = "dashboard",
): Promise<ManagementSession> {
  const person = await findPersonLogin(tx, { email: input.email });
  return completeManagerLogin(tx, input, person, purpose, "totp.required");
}

export async function loginManagerById(
  tx: Transaction,
  input: {
    personId: string;
    password: string;
    totp?: string;
    recoveryCode?: string;
    totpKeyRing: KeyRing;
    /** From {@link checkManagerPassword}, taken before the transaction opened. */
    checked?: SecretCheck;
    askForCode?: true;
  },
): Promise<ManagementSession> {
  const person = await findPersonLogin(tx, { personId: input.personId });
  return completeManagerLogin(
    tx,
    input,
    person,
    "confirmation",
    input.askForCode ? "totp.required" : "password.invalid",
  );
}

export async function authorizeManager(
  tx: Transaction,
  // `permission` widens past the core `Permission` union so a module's OWN permission string
  // type-checks. `touch: false` leaves the session's last-seen time alone.
  args: { managementSessionId: string; permission: Permission | (string & {}); touch?: boolean },
): Promise<{ authorizedBy: string; authority: PersonAuthority }> {
  const { personId, authority } = await resolveManagementSession(tx, args.managementSessionId, {
    touch: args.touch,
    admitInspector: args.permission === "invoice.inspect",
  });
  if (!holds(authority, args.permission)) {
    throw new AppError("authorization.not_permitted", { permission: args.permission });
  }
  return { authorizedBy: personId, authority };
}

const DUMMY_SECRET = generateTotpSecret();
const WINDOW_MS = 15 * 60 * 1000;

function outsideLoginBlocked(failures: PersonLoginRow["outsideFailures"], now: number) {
  // A later deadline was set before the clock moved back.
  return (
    failures != null &&
    !Array.isArray(failures) &&
    failures.until > now &&
    failures.until <= now + WINDOW_MS
  );
}

export async function outsideCodeRecipient(
  tx: Transaction,
  input: { email: string; password: string; checked: SecretCheck },
) {
  const person = await findPersonLogin(tx, { email: input.email });
  if (
    !person ||
    person.status !== "active" ||
    person.totpSecret ||
    outsideLoginBlocked(person.outsideFailures, Date.now()) ||
    !trustedVerdict(input.checked, person.id, input.password, person.passwordHash ?? DUMMY)
  )
    return null;
  return person.id;
}

async function recordStep(tx: Transaction, id: string, step: number) {
  await tx.update(persons).set({ lastLoginStep: step }).where(eq(persons.id, id));
}

// Return null so the caller commits a failed second proof before sending password.invalid.
export async function loginOutsideManager(
  tx: Transaction,
  input: Parameters<typeof loginManager>[1] & {
    checked: SecretCheck;
    onRefusal?: (reason: string) => void;
  },
) {
  const person = await findPersonLogin(tx, { email: input.email });
  const matches = trustedVerdict(
    input.checked,
    person?.id ?? null,
    input.password,
    person?.passwordHash ?? DUMMY,
  );
  if (!(await outsideProof(tx, person, input, matches === true)) || !person) return null;
  return startManagementSession(tx, { method: "password", personId: person.id });
}

type OutsideProof = {
  onRefusal?: (reason: string) => void;
  totpKeyRing: KeyRing;
  totp?: string;
  recoveryCode?: string;
};

export async function outsideResetProof(
  tx: Transaction,
  input: OutsideProof & { email: string },
  matchedId: string | undefined,
  resetAccepted?: boolean,
) {
  const person = await findPersonLogin(tx, { email: input.email });
  return outsideProof(tx, person, input, matchedId !== undefined && person?.id === matchedId, {
    cookieAccepted: resetAccepted,
  });
}

async function outsideProof(
  tx: Transaction,
  person: PersonLoginRow | undefined,
  input: OutsideProof,
  matches: boolean,
  reset?: { cookieAccepted: boolean | undefined },
) {
  const secret = person?.totpSecret ? openText(input.totpKeyRing, "totp", person.totpSecret) : null;
  const token = input.totp ?? "";
  const shaped = /^[0-9]{6}$/.test(token);
  const step = totpStep(shaped ? token : "000000", secret?.value ?? DUMMY_SECRET);
  const recovery = await matchesRecoveryCode(tx, person?.id ?? "", input.recoveryCode ?? "");
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const [action] = await tx
    .select({ id: accountActions.id, hash: accountActions.codeHash })
    .from(accountActions)
    .where(
      and(
        eq(accountActions.personId, person?.id ?? ""),
        eq(accountActions.purpose, "sign_in"),
        liveRecoveryCode(nowIso),
      ),
    );
  const emailMatches = matchesCode(
    input.totpKeyRing,
    person?.email ?? "",
    "sign_in",
    token,
    action?.hash ?? "0".repeat(64),
  );
  function refuse(reason: string) {
    input.onRefusal?.(reason);
    return false;
  }
  // Match the second-proof write even without an account. Always undo this update
  // so a failed password cannot spend anyone's code allowance.
  if (
    (token || input.recoveryCode) &&
    (!matches || person?.status !== "active" || outsideLoginBlocked(person.outsideFailures, now))
  ) {
    const discard = Symbol();
    await withRecoverableWrite(
      tx,
      async () => {
        await tx
          .update(persons)
          .set({ outsideFailures: [now] })
          .where(eq(persons.id, tx.select({ id: persons.id }).from(persons).limit(1)));
        throw discard;
      },
      (error) => {
        if (error !== discard) throw error;
      },
    );
  }
  if (!person) return refuse("unknown_account");
  if (person.status !== "active") return refuse(person.status);
  if (!matches) return refuse("code" in input ? "temporary_password_invalid" : "wrong_password");
  if (!person.totpSecret && !reset && !token && !input.recoveryCode) return refuse("not_enrolled");
  if (dashboardAddress() === null) return refuse("missing_address");
  const failures = person.outsideFailures ?? [];
  if (outsideLoginBlocked(failures, now)) return refuse("outside_blocked");
  if (reset?.cookieAccepted !== undefined)
    return reset.cookieAccepted || refuse("reset_cookie_invalid");
  if (reset && !person.totpSecret) return true;
  if (!token && !input.recoveryCode) return refuse("missing_code");
  if (!person.totpSecret && !input.recoveryCode && shaped && action && emailMatches) {
    const [used] = await tx
      .update(accountActions)
      .set({ usedAt: nowIso })
      .where(and(eq(accountActions.id, action.id), isNull(accountActions.usedAt)))
      .returning({ id: accountActions.id });
    return !!used;
  }
  if (
    !input.recoveryCode &&
    secret &&
    shaped &&
    step !== null &&
    step > (person.lastLoginStep ?? -1)
  ) {
    await recordStep(tx, person.id, step);
  } else if (
    !person.totpSecret ||
    token !== "" ||
    !recovery ||
    !input.recoveryCode ||
    !(await consumeRecoveryCode(tx, person.id, input.recoveryCode))
  ) {
    const recent = Array.isArray(failures)
      ? failures.filter((time) => time > now - WINDOW_MS && time <= now)
      : [];
    await tx
      .update(persons)
      .set({ outsideFailures: recent.length >= 4 ? { until: now + WINDOW_MS } : [...recent, now] })
      .where(eq(persons.id, person.id));
    return refuse("wrong_code");
  }
  return true;
}
