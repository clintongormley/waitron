import "./errors.js";
import { and, count, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import {
  recordActivity,
  refusalOn,
  UNIQUE_VIOLATION,
  isUniqueViolation,
  nowIso,
  liveDisplayNameKey,
  loginEmailKey,
  pendingEmailKey,
  personRoles,
  roles,
  persons,
  dashboardSessions,
  accountActions,
  outgoingMail,
  tillSessions,
  signInChallenges,
  webauthnCredentials,
  recoveryCodes,
  withFoldedPersonChanges,
  withFoldedPersonKeys,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  AppError,
  assertSupportedLocale,
  createLabelComparator,
  shownRoleName,
  pickStaffText,
  PERSON_STATUS_NAMES,
  NO_ACCESS_ROLE_NAMES,
} from "@waitron/shared";
import { checkedPersonTelephone } from "./person-telephone.js";
import { normalizeEmail, isValidEmail } from "./email.js";
import { foldForUniqueness } from "./fold.js";
import { authorizeManager } from "./manager-login.js";
import { requireFreshManagementSignIn } from "./fresh-sign-in.js";
import type { Permission } from "./permissions.js";
import { queueEmailChangedNotice } from "./email-change-mail.js";
import { actorCovers, assertActorCovers, assertUsableAdminRemains } from "./admin-anchor.js";
import { queueSecurityChangeMail } from "./security-change-mail.js";
import {
  holds,
  readPersonAuthority,
  authorityForRoles,
  type PersonAuthority,
} from "./authority.js";
import { BUILT_IN_ROLE_KEYS, readCustomRoleNames, setPersonAccessRoles } from "./roles.js";
import {
  PERSONS_EMAIL,
  PERSONS_LIVE_DISPLAY_NAME,
  PERSONS_PENDING_EMAIL,
} from "./person-constraints.js";

export { MIN_PIN_LENGTH } from "./verify-pin.js";

/**
 * A person id may arrive in either case, and `persons.id` is a `text` column compared byte for
 * byte, so an id a caller sent in upper case would find no row. A refusal still echoes the caller's
 * own bytes rather than the folded value, the rule `normaliseUuid` (`packages/shared/src/ids.ts`)
 * states.
 */
const settleId = (value: string) => value.toLowerCase();

/**
 * Translate a collision on the login-email index into `person.email_taken`, and re-throw anything
 * else untouched, a unique violation on another `persons` key included.
 */
export function asEmailTaken(err: unknown, email: string): never {
  if (refusalOn(err, UNIQUE_VIOLATION, PERSONS_EMAIL)) {
    throw new AppError("person.email_taken", { email });
  }
  throw err;
}

/**
 * Translate a collision on the live display name, login email or pending email index into its
 * domain code, and re-throw every other refusal untouched. The email code is thrown only when the
 * caller supplied an email, so `{ email }` never carries undefined.
 */
export function asPersonUniqueViolation(
  err: unknown,
  input: { email?: string; displayName: string },
): never {
  if (refusalOn(err, UNIQUE_VIOLATION, PERSONS_LIVE_DISPLAY_NAME)) {
    throw new AppError("person.display_name_taken", { displayName: input.displayName });
  }
  if (
    (refusalOn(err, UNIQUE_VIOLATION, PERSONS_EMAIL) ||
      refusalOn(err, UNIQUE_VIOLATION, PERSONS_PENDING_EMAIL)) &&
    input.email !== undefined
  ) {
    throw new AppError("person.email_taken", { email: input.email });
  }
  throw err;
}

export function normalizeAndValidateEmail(raw: string): string {
  if (typeof raw !== "string") throw new AppError("person.email_invalid", {});
  const email = normalizeEmail(raw);
  if (!isValidEmail(email)) throw new AppError("person.email_invalid", {});
  return email;
}

function requiredText(value: string, field: string): string {
  const normalized = value.trim();
  if (normalized === "") throw new AppError("profile.invalid", { field });
  return normalized;
}

/** The pre-check and unique index must compare the same folded key. */
export async function assertDisplayNameAvailable(
  tx: Transaction,
  displayName: string,
  excludedPersonId?: string,
): Promise<void> {
  const [existing] = await tx
    .select({ id: persons.id })
    .from(persons)
    .where(
      and(
        eq(liveDisplayNameKey(), foldForUniqueness(displayName)),
        ne(persons.status, "suspended"),
        excludedPersonId === undefined ? undefined : ne(persons.id, excludedPersonId),
      ),
    );
  if (existing !== undefined) throw new AppError("person.display_name_taken", { displayName });
}

export async function assertEmailAvailable(
  tx: Transaction,
  email: string,
  excludedPersonId?: string,
): Promise<void> {
  const [existing] = await tx
    .select({ id: persons.id })
    .from(persons)
    .where(
      and(
        or(
          eq(loginEmailKey(), foldForUniqueness(email)),
          eq(pendingEmailKey(), foldForUniqueness(email)),
        ),
        excludedPersonId === undefined ? undefined : ne(persons.id, excludedPersonId),
      ),
    );
  if (existing !== undefined) throw new AppError("person.email_taken", { email });
}

function requireAdminAuthority(authority: PersonAuthority): void {
  if (!holds(authority, "person.admin")) {
    throw new AppError("authorization.not_permitted", { permission: "person.admin" });
  }
}

async function assertLoginChangeAuthority(
  tx: Transaction,
  actor: PersonAuthority,
  personId: string,
) {
  if (actor.personId === personId) return;
  requireAdminAuthority(actor);
  assertActorCovers(actor, await readPersonAuthority(tx, personId));
}

export async function authorizePersonLoginChange(
  tx: Transaction,
  input: { managementSessionId: string; personId: string },
) {
  const actor = await authorizeManager(tx, {
    managementSessionId: input.managementSessionId,
    permission: "person.manage",
  });
  const [person] = await tx
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.id, settleId(input.personId)));
  if (person !== undefined) await assertLoginChangeAuthority(tx, actor.authority, person.id);
  return actor;
}

async function managerPinAuthority(tx: Transaction, actorId: string) {
  const actor = await readPersonAuthority(tx, actorId);
  if (!holds(actor, "person.manage"))
    throw new AppError("authorization.not_permitted", { permission: "person.manage" });
  return actor;
}

const managerPinEligibleStatus = () => inArray(persons.status, ["active", "pending"]);

export async function listManagerPinStaff(tx: Transaction, actorId: string, locale: string) {
  const actor = await managerPinAuthority(tx, actorId);
  if (!holds(actor, "person.admin")) return [];
  const rows = await tx
    .select({
      personId: persons.id,
      displayName: persons.displayName,
      firstNames: persons.firstNames,
      hasPin: isNotNull(persons.pinHash).mapWith(Boolean),
      role: roles,
    })
    .from(persons)
    .leftJoin(personRoles, eq(personRoles.personId, persons.id))
    .leftJoin(roles, eq(roles.id, personRoles.roleId))
    .where(and(managerPinEligibleStatus(), ne(persons.id, actorId)));
  const people = new Map<string, (typeof rows)[number][]>();
  for (const row of rows) {
    const members = people.get(row.personId);
    if (members) members.push(row);
    else people.set(row.personId, [row]);
  }
  const compare = createLabelComparator(locale);
  return [...people.values()]
    .filter((members) =>
      actorCovers(
        actor,
        authorityForRoles(
          members[0]!.personId,
          members.flatMap(({ role }) => (role === null ? [] : [role])),
        ),
      ),
    )
    .map(([person]) => {
      const { personId, displayName, firstNames, hasPin } = person!;
      return { personId, displayName, firstNames, hasPin };
    })
    .sort((a, b) => compare(a.displayName, b.displayName) || a.personId.localeCompare(b.personId));
}

export async function setManagerPin(
  tx: Transaction,
  input: { actorId: string; personId: string; pinHash: string },
): Promise<void> {
  const { actorId, personId, pinHash } = input;
  const actor = await managerPinAuthority(tx, actorId);
  if (actorId === personId)
    throw new AppError("authorization.not_permitted", { permission: "person.admin" });
  const [person] = await tx
    .select({ status: persons.status, hasPin: isNotNull(persons.pinHash).mapWith(Boolean) })
    .from(persons)
    .where(and(eq(persons.id, personId), managerPinEligibleStatus()));
  if (person === undefined) throw new AppError("person.not_found", { personId });
  await assertLoginChangeAuthority(tx, actor, personId);
  if (person.status === "pending") await activateWithFirstPin(tx, personId, pinHash);
  else await replacePersonPin(tx, personId, pinHash);
  if (person.hasPin) {
    const [editor] = await tx
      .select({ name: persons.displayName })
      .from(persons)
      .where(eq(persons.id, actorId));
    await queueSecurityChangeMail(tx, {
      personId,
      change: "pin_changed_by_manager",
      editorName: editor!.name,
    });
  }
}

export async function activateWithFirstPin(
  tx: Transaction,
  personId: string,
  pinHash: string,
): Promise<void> {
  await replacePersonPin(tx, personId, pinHash);
  await tx.update(persons).set({ status: "active" }).where(eq(persons.id, personId));
}

async function invalidatePersonAccountActions(tx: Transaction, personId: string): Promise<void> {
  await tx
    .update(accountActions)
    .set({ usedAt: nowIso() })
    .where(and(eq(accountActions.personId, personId), isNull(accountActions.usedAt)));
}

async function revokePersonAccess(
  tx: Transaction,
  personId: string,
  actorId: string,
): Promise<void> {
  await tx
    .update(tillSessions)
    .set({ endedAt: nowIso() })
    .where(and(eq(tillSessions.personId, personId), isNull(tillSessions.endedAt)));
  const ended = await tx
    .delete(dashboardSessions)
    .where(and(eq(dashboardSessions.personId, personId), isNull(dashboardSessions.endedAt)))
    .returning({ personId: dashboardSessions.personId });
  for (const row of ended)
    await recordActivity(tx, {
      kind: "dashboard.signed_out",
      subjectId: row.personId,
      personId: actorId,
      data: { reason: "access_removed" },
    });
  await invalidatePersonAccountActions(tx, personId);
}

/** Spread into the caller's own `persons` update; {@link deleteSignInRows} removes the rest. */
const NO_SIGN_IN_SECRETS = {
  pinHash: null,
  passwordHash: null,
  totpSecret: null,
  googleSubject: null,
} as const;

/** Callers own admission and last-administrator checks; this removes factor rows only. */
export async function deleteSignInRows(tx: Transaction, personId: string): Promise<void> {
  await tx.delete(webauthnCredentials).where(eq(webauthnCredentials.personId, personId));
  await tx.delete(recoveryCodes).where(eq(recoveryCodes.personId, personId));
  await tx
    .delete(signInChallenges)
    .where(
      and(
        eq(signInChallenges.personId, personId),
        inArray(signInChallenges.kind, [
          "passkey_registration",
          "passkey_login",
          "passkey_check",
          "totp_enrolment",
        ]),
      ),
    );
}

export async function updatePersonDetails(
  tx: Transaction,
  input: {
    managementSessionId: string;
    personId: string;
    displayName: string;
    firstNames: string;
    lastNames: string;
    telephone: string | null;
    email: string;
    status?: "pending" | "active" | "suspended";
    locale?: string | null;
  },
  saveRoles?: () => Promise<void>,
): Promise<void> {
  const { authorizedBy, authority } = await authorizeManager(tx, {
    managementSessionId: input.managementSessionId,
    permission: "person.manage",
  });
  const [person] = await tx
    .select()
    .from(persons)
    .where(eq(persons.id, settleId(input.personId)));
  if (person === undefined) throw new AppError("person.not_found", { personId: input.personId });
  const status = input.status ?? person.status;
  if (status === "suspended" && authorizedBy === settleId(input.personId)) {
    throw new AppError("person.self_deactivation", {});
  }
  if (status !== person.status && status !== "suspended") {
    throw new AppError("person.transition_invalid", {});
  }
  const displayName = requiredText(input.displayName, "displayName");
  const firstNames = requiredText(input.firstNames, "firstNames");
  const lastNames = requiredText(input.lastNames, "lastNames");
  const telephone = await checkedPersonTelephone(tx, input.telephone, person.telephone);
  const email = normalizeAndValidateEmail(input.email);
  const locale =
    input.locale === undefined
      ? person.locale
      : input.locale === null
        ? null
        : assertSupportedLocale(input.locale);
  if ((email !== person.email && authorizedBy !== person.id) || status !== person.status) {
    requireAdminAuthority(authority);
    if (authorizedBy !== person.id) {
      assertActorCovers(authority, await readPersonAuthority(tx, person.id));
      if (email !== person.email && !holds(authority, "person.email"))
        throw new AppError("authorization.not_permitted", { permission: "person.email" });
    }
  }
  if (email !== person.email || status !== person.status)
    await requireFreshManagementSignIn(tx, input.managementSessionId, {
      loginCounts: authorizedBy !== person.id,
    });
  await assertDisplayNameAvailable(tx, displayName, person.id);
  await assertEmailAvailable(tx, email, person.id);
  const becomesSuspended = status === "suspended" && person.status !== "suspended";
  try {
    await tx
      .update(persons)
      .set(
        withFoldedPersonChanges({
          displayName,
          displayNameFolded: foldForUniqueness(displayName),
          firstNames,
          lastNames,
          telephone,
          email,
          emailFolded: foldForUniqueness(email),
          emailVerifiedAt: email === person.email ? person.emailVerifiedAt : null,
          status,
          locale,
          ...(becomesSuspended ? NO_SIGN_IN_SECRETS : {}),
        }),
      )
      .where(eq(persons.id, person.id));
  } catch (error) {
    asPersonUniqueViolation(error, { displayName, email });
  }
  // Role notices need the new address, but the editor's session must still be valid.
  await saveRoles?.();
  if (becomesSuspended) await deleteSignInRows(tx, person.id);
  if (email !== person.email || status !== person.status)
    await revokePersonAccess(tx, person.id, authorizedBy);
  if (email !== person.email && authorizedBy !== person.id) {
    const activity = await recordActivity(tx, {
      kind: "person.email_changed",
      subjectId: person.id,
      personId: authorizedBy,
      data: {},
    });
    if (person.email !== null) {
      const [editor] = await tx
        .select({ displayName: persons.displayName })
        .from(persons)
        .where(eq(persons.id, authorizedBy));
      await queueEmailChangedNotice(tx, {
        activityId: activity.id,
        personId: person.id,
        actorId: authorizedBy,
        oldEmail: person.email,
        editorName: editor!.displayName,
        at: activity.at,
      });
    }
  }
  await assertUsableAdminRemains(tx);
}

export async function deactivatePerson(
  tx: Transaction,
  input: { managementSessionId: string; personId: string },
): Promise<void> {
  const { authorizedBy, authority } = await authorizeManager(tx, {
    managementSessionId: input.managementSessionId,
    permission: "person.manage",
  });
  const [person] = await tx
    .select({ id: persons.id, status: persons.status })
    .from(persons)
    .where(eq(persons.id, settleId(input.personId)));
  if (person === undefined) throw new AppError("person.not_found", { personId: input.personId });
  if (authorizedBy === settleId(input.personId)) {
    throw new AppError("person.self_deactivation", {});
  }
  requireAdminAuthority(authority);
  assertActorCovers(authority, await readPersonAuthority(tx, person.id));
  const alreadySuspended = person.status === "suspended";
  await tx
    .update(persons)
    .set(
      withFoldedPersonChanges(
        alreadySuspended ? NO_SIGN_IN_SECRETS : { status: "suspended", ...NO_SIGN_IN_SECRETS },
      ),
    )
    .where(eq(persons.id, person.id));
  await deleteSignInRows(tx, person.id);
  if (!alreadySuspended) await revokePersonAccess(tx, person.id, authorizedBy);
  await assertUsableAdminRemains(tx);
}

export async function clearPersonPin(
  tx: Transaction,
  input: { managementSessionId: string; personId: string },
): Promise<void> {
  await authorizePersonLoginChange(tx, input);
  const updated = await tx
    .update(persons)
    .set(withFoldedPersonChanges({ pinHash: null }))
    .where(eq(persons.id, settleId(input.personId)))
    .returning({ id: persons.id });
  if (updated.length !== 1) throw new AppError("person.not_found", { personId: input.personId });
  await tx
    .update(tillSessions)
    .set({ endedAt: nowIso() })
    .where(and(eq(tillSessions.personId, settleId(input.personId)), isNull(tillSessions.endedAt)));
}

/** Write an already authorized PIN change and revoke all prior till credentials. */
export async function replacePersonPin(
  tx: Transaction,
  personId: string,
  pinHash: string,
): Promise<void> {
  const at = nowIso();
  await tx
    .update(persons)
    .set(withFoldedPersonChanges({ pinHash }))
    .where(eq(persons.id, personId));
  await tx
    .update(tillSessions)
    .set({ endedAt: at })
    .where(and(eq(tillSessions.personId, personId), isNull(tillSessions.endedAt)));
  await tx
    .update(accountActions)
    .set({ usedAt: at })
    .where(
      and(
        eq(accountActions.personId, personId),
        eq(accountActions.purpose, "pin_recovery"),
        isNull(accountActions.usedAt),
      ),
    );
  await tx
    .update(outgoingMail)
    .set({
      status: sql`case when ${outgoingMail.status} = 'sending' then 'unknown' else 'cancelled' end`,
      failureCode: sql`case when ${outgoingMail.status} = 'sending' then 'mail.claim_abandoned' else ${outgoingMail.failureCode} end`,
      finishedAt: at,
    })
    .where(
      and(
        eq(outgoingMail.personId, personId),
        eq(outgoingMail.kind, "account_action"),
        sql`json_extract(${outgoingMail.params}, '$.purpose') = 'pin_recovery'`,
        isNull(outgoingMail.finishedAt),
        inArray(outgoingMail.status, ["pending", "rejected", "sending"]),
      ),
    );
}

/** Refuses before an invitation is promised that `issueAccountAction` could never send. A
 * disabled account's reset and a re-enable's taken name are refused first, so adding the email
 * is the last step left. A repeated re-enable of a person no longer disabled is left to the
 * route's cooldown. */
export async function requireLoginEmail(
  tx: Transaction,
  input: { personId: string; change: "reset-login" | "reactivate" },
): Promise<void> {
  const [person] = await tx
    .select({
      id: persons.id,
      email: persons.email,
      status: persons.status,
      displayName: persons.displayName,
    })
    .from(persons)
    .where(eq(persons.id, settleId(input.personId)));
  if (person === undefined) return;
  if (input.change === "reset-login" && person.status === "suspended")
    throw new AppError("person.transition_invalid", {});
  if (input.change === "reactivate")
    await assertDisplayNameAvailable(tx, person.displayName, person.id);
  if (person.email === null)
    throw new AppError("person.email_missing", { personId: input.personId });
}

export async function resetPersonLogin(
  tx: Transaction,
  input: { managementSessionId: string; personId: string },
): Promise<void> {
  const { authorizedBy } = await authorizePersonLoginChange(tx, input);
  const [person] = await tx
    .select({
      id: persons.id,
      displayName: persons.displayName,
      status: persons.status,
    })
    .from(persons)
    .where(eq(persons.id, settleId(input.personId)));
  if (person === undefined) throw new AppError("person.not_found", { personId: input.personId });
  if (person.status === "suspended") throw new AppError("person.transition_invalid", {});
  await tx
    .update(persons)
    .set(
      withFoldedPersonChanges({ emailVerifiedAt: null, status: "pending", ...NO_SIGN_IN_SECRETS }),
    )
    .where(eq(persons.id, person.id));
  await deleteSignInRows(tx, person.id);
  await revokePersonAccess(tx, person.id, authorizedBy);
  await assertUsableAdminRemains(tx);
}

export async function reactivatePersonForInvitation(
  tx: Transaction,
  input: { managementSessionId: string; personId: string },
): Promise<void> {
  const { authorizedBy, authority } = await authorizeManager(tx, {
    managementSessionId: input.managementSessionId,
    permission: "person.manage",
  });
  const [person] = await tx
    .select({
      id: persons.id,
      displayName: persons.displayName,
      status: persons.status,
    })
    .from(persons)
    .where(eq(persons.id, settleId(input.personId)));
  if (person === undefined) throw new AppError("person.not_found", { personId: input.personId });
  if (person.status !== "suspended") throw new AppError("person.transition_invalid", {});
  requireAdminAuthority(authority);
  if (authorizedBy !== person.id)
    assertActorCovers(authority, await readPersonAuthority(tx, person.id));
  await assertDisplayNameAvailable(tx, person.displayName, person.id);
  try {
    await tx
      .update(persons)
      .set(
        withFoldedPersonChanges({
          status: "pending",
          emailVerifiedAt: null,
          ...NO_SIGN_IN_SECRETS,
        }),
      )
      .where(eq(persons.id, person.id));
  } catch (error) {
    asPersonUniqueViolation(error, { displayName: person.displayName });
  }
  await deleteSignInRows(tx, person.id);
  await revokePersonAccess(tx, person.id, authorizedBy);
}

export async function invitePerson(
  tx: Transaction,
  input: {
    managementSessionId: string;
    displayName: string;
    firstNames: string;
    lastNames: string;
    telephone: string | null;
    roleIds: string[];
    email: string;
  },
): Promise<{ id: string }> {
  const { authority } = await authorizeManager(tx, {
    managementSessionId: input.managementSessionId,
    permission: "person.manage",
  });
  requireAdminAuthority(authority);
  const displayName = requiredText(input.displayName, "displayName");
  const firstNames = requiredText(input.firstNames, "firstNames");
  const lastNames = requiredText(input.lastNames, "lastNames");
  const telephone = await checkedPersonTelephone(tx, input.telephone);
  const email = normalizeAndValidateEmail(input.email);
  await assertDisplayNameAvailable(tx, displayName);
  await assertEmailAvailable(tx, email);
  try {
    const [row] = await tx
      .insert(persons)
      .values(
        withFoldedPersonKeys({
          displayName,
          displayNameFolded: foldForUniqueness(displayName),
          firstNames,
          lastNames,
          telephone,
          pinHash: null,
          passwordHash: null,
          status: "pending",
          email,
          emailFolded: foldForUniqueness(email),
        }),
      )
      .returning({ id: persons.id });

    await setPersonAccessRoles(tx, {
      managementSessionId: input.managementSessionId,
      personId: row!.id,
      roleIds: input.roleIds,
      expectedRoleIds: [],
    });
    return { id: row!.id };
  } catch (error) {
    // Any unique violation off the email index is read as the display name: the insert leaves
    // `pending_email` and `google_subject` null and lets `id` default, so the live display-name
    // index is the only other key it can collide on.
    if (isUniqueViolation(error) && !refusalOn(error, UNIQUE_VIOLATION, PERSONS_EMAIL)) {
      throw new AppError("person.display_name_taken", { displayName });
    }
    asEmailTaken(error, email);
  }
}

/**
 * Unlike every other mutator in this file there is NO `authorizeManager` gate: a person sets their
 * OWN locale, so the server routes pass the SESSION's `personId` (never a body value).
 */
export async function setPersonLocale(
  tx: Transaction,
  input: { personId: string; locale: string },
): Promise<void> {
  const locale = assertSupportedLocale(input.locale);
  await tx
    .update(persons)
    .set(withFoldedPersonChanges({ locale }))
    .where(eq(persons.id, settleId(input.personId)));
}

export interface StaffListEntry {
  personId: string;
  displayName: string;
}

/**
 * Pre-login roster for the till lock screen. It runs before any session exists, so it is NOT gated
 * and returns only `{ personId, displayName }`: nothing unsafe to show before anyone has logged in.
 */
export async function listActiveStaff(tx: Transaction): Promise<StaffListEntry[]> {
  const rows = await tx
    .select({ personId: persons.id, displayName: persons.displayName })
    .from(persons)
    .where(eq(persons.status, "active"))
    .orderBy(persons.displayName);
  return rows.map((r) => ({ personId: r.personId, displayName: r.displayName }));
}

/**
 * The authorizing-supervisor picker a till shows. The picker is shown before the supervisor has
 * entered a credential, so like `listActiveStaff` it returns ONLY `{ personId, displayName }`.
 */
export async function listActivePersonsWithPermission(
  tx: Transaction,
  permission: Permission | (string & {}),
): Promise<StaffListEntry[]> {
  const rows = await tx
    .select({ personId: persons.id, displayName: persons.displayName, role: roles })
    .from(persons)
    .leftJoin(personRoles, eq(personRoles.personId, persons.id))
    .leftJoin(roles, eq(roles.id, personRoles.roleId))
    .where(eq(persons.status, "active"))
    .orderBy(persons.displayName);
  const people = new Map<string, { displayName: string; roles: (typeof roles.$inferSelect)[] }>();
  for (const row of rows) {
    const person = people.get(row.personId) ?? { displayName: row.displayName, roles: [] };
    if (row.role !== null) person.roles.push(row.role);
    people.set(row.personId, person);
  }
  return [...people]
    .filter(([id, person]) => holds(authorityForRoles(id, person.roles), permission))
    .map(([personId, person]) => ({ personId, displayName: person.displayName }));
}

/** Carries credential BOOLEANS, never the hash or secret behind them. */
export interface PersonSummary {
  personId: string;
  displayName: string;
  firstNames: string | null;
  lastNames: string | null;
  telephone: string | null;
  locale: string | null;
  /** The person's login email. Null is reserved for internal principals and low-level fixtures. */
  email: string | null;
  roleIds: string[];
  staffRoleNames?: string[];
  status: "pending" | "active" | "suspended";
  hasPassword: boolean;
  hasTotp: boolean;
}

/** `password_hash`/`totp_secret` are selected only to derive `hasPassword`/`hasTotp`. */
export async function listPersons(
  tx: Transaction,
  args: { managementSessionId: string },
): Promise<PersonSummary[]> {
  await authorizeManager(tx, {
    managementSessionId: args.managementSessionId,
    permission: "person.manage",
  });
  return readPersonSummaries(tx);
}

async function readPersonSummaries(tx: Transaction, ids?: string[]): Promise<PersonSummary[]> {
  const rows = await tx
    .select({
      personId: persons.id,
      displayName: persons.displayName,
      firstNames: persons.firstNames,
      lastNames: persons.lastNames,
      telephone: persons.telephone,
      email: persons.email,
      status: persons.status,
      locale: persons.locale,
      passwordHash: persons.passwordHash,
      totpSecret: persons.totpSecret,
    })
    .from(persons)
    .where(ids === undefined ? undefined : inArray(persons.id, ids))
    .orderBy(persons.displayName);
  const memberships = await tx
    .select()
    .from(personRoles)
    .where(ids === undefined ? undefined : inArray(personRoles.personId, ids))
    .orderBy(personRoles.roleId);
  const roleIds = new Map<string, string[]>();
  for (const membership of memberships) {
    const held = roleIds.get(membership.personId) ?? [];
    held.push(membership.roleId);
    roleIds.set(membership.personId, held);
  }
  const result: PersonSummary[] = [];
  for (const r of rows)
    result.push({
      personId: r.personId,
      displayName: r.displayName,
      firstNames: r.firstNames,
      lastNames: r.lastNames,
      telephone: r.telephone,
      email: r.email,
      roleIds: roleIds.get(r.personId) ?? [],
      locale: r.locale,
      status: r.status as "pending" | "active" | "suspended",
      hasPassword: r.passwordHash !== null,
      hasTotp: r.totpSecret !== null,
    });
  return result;
}

export interface PersonPageQuery {
  page: number;
  search: string;
  roleIds: string[];
  status: "current" | "all" | PersonSummary["status"];
  sortKey:
    "" | "displayName" | "legalName" | "role" | "staffRoles" | "email" | "telephone" | "status";
  sortDirection: "ascending" | "descending";
  locale: string;
}
export interface PersonPage {
  rows: PersonSummary[];
  total: number;
  page: number;
  pageSize: 50;
  anyPeople: boolean;
}

export async function listPersonsPage(
  tx: Transaction,
  args: PersonPageQuery & { managementSessionId: string },
  staffRoleNames?: (tx: Transaction) => Promise<Map<string, string[]>>,
): Promise<PersonPage> {
  await authorizeManager(tx, {
    managementSessionId: args.managementSessionId,
    permission: "person.manage",
  });
  const namesByPerson = await staffRoleNames?.(tx);
  const customRoles = args.sortKey === "role" ? await readCustomRoleNames(tx) : [];
  const roleText = sql<string>`coalesce((select group_concat(role_label, ', ') from (
    select case r.built_in_key ${sql.join(
      BUILT_IN_ROLE_KEYS.map((builtInKey) => {
        const { label } = shownRoleName({ builtInKey, name: null }, customRoles, args.locale);
        return sql`when ${builtInKey} then ${label}`;
      }),
      sql` `,
    )} else r.name end as role_label
    from person_roles pr join roles r on r.id = pr.role_id
    where pr.person_id = persons.id order by pr.role_id
  )), ${pickStaffText(NO_ACCESS_ROLE_NAMES, args.locale)})`;
  const sortTexts = {
    displayName: persons.displayName,
    legalName: sql<string>`coalesce(${persons.lastNames}, '') || ', ' || coalesce(${persons.firstNames}, '')`,
    email: sql<string>`coalesce(${persons.email}, '')`,
    telephone: sql<string>`coalesce(${persons.telephone}, '')`,
    status: sql<string>`case ${persons.status} ${sql.join(
      Object.entries(PERSON_STATUS_NAMES).map(
        ([key, labels]) => sql`when ${key} then ${pickStaffText(labels, args.locale)}`,
      ),
      sql` `,
    )} end`,
    role: roleText,
  };
  const names = sql`${persons.displayName} || case when coalesce(${persons.firstNames}, '') <> '' then ' ' || ${persons.firstNames} else '' end || case when coalesce(${persons.lastNames}, '') <> '' then ' ' || ${persons.lastNames} else '' end`;
  const rank = sql<number>`waitron_search_rank(${args.search}, ${names}, coalesce(${persons.email}, ''), coalesce(${persons.telephone}, ''))`;
  const where = and(
    args.status === "all"
      ? undefined
      : args.status === "current"
        ? ne(persons.status, "suspended")
        : eq(persons.status, args.status),
    args.roleIds.length === 0
      ? undefined
      : sql`exists (select 1 from person_roles pr where pr.person_id = persons.id and ${inArray(sql`pr.role_id`, args.roleIds)})`,
    sql`${rank} is not null`,
  );
  const [counts] = await tx.select({ total: count() }).from(persons).where(where);
  const total = counts!.total;
  const anyPeople =
    total > 0 || (await tx.select({ id: persons.id }).from(persons).limit(1)).length > 0;
  const page = Math.min(args.page, Math.max(0, Math.ceil(total / 50) - 1));
  // Users keep the UI's locale/decimal comparator; large-table reads must sort in SQL or measure first.
  const keysQuery = tx
    .select({
      personId: persons.id,
      rank,
      text:
        args.sortKey === "staffRoles" ? sql<string>`''` : sortTexts[args.sortKey || "displayName"],
    })
    .from(persons)
    .where(where)
    .orderBy(persons.displayName, persons.id);
  const keys = await keysQuery;
  if (args.sortKey === "staffRoles")
    for (const key of keys) key.text = namesByPerson?.get(key.personId)?.join(", ") ?? "";
  const compare = createLabelComparator(args.locale);
  const direction = args.sortKey && args.sortDirection === "descending" ? -1 : 1;
  keys.sort((a, b) => a.rank - b.rank || compare(a.text, b.text) * direction);
  const ids = keys.slice(page * 50, (page + 1) * 50).map((row) => row.personId);
  const rows = ids.length === 0 ? [] : await readPersonSummaries(tx, ids);
  if (namesByPerson)
    for (const row of rows) row.staffRoleNames = namesByPerson.get(row.personId) ?? [];
  const byId = new Map(rows.map((row) => [row.personId, row]));
  return { rows: ids.map((id) => byId.get(id)!), total, page, pageSize: 50, anyPeople };
}
