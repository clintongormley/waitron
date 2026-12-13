// A bare side-effect import so TypeScript augments the real "@waitron/shared" module rather than
// declaring a fresh ambient one.
import "@waitron/shared";

/**
 * NO PARAM HERE EVER CARRIES A PIN OR A HASH: a credential must not reach a log line, a stack
 * trace, or a test name.
 */
declare module "@waitron/shared" {
  interface ErrorParams {
    "profile.invalid": { field: string };
    /** No open session for this id — unknown or already ended. */
    "session.not_open": { sessionId: string };
    /** No live management session for this token: it is unknown or ended, or its person is
     * `pending` or no longer exists. `@waitron/server-kit` also raises it for a missing or non-UUID
     * cookie. */
    "management_session.required": Record<string, never>;
    /** The management session idled past the timeout. */
    "management_session.expired": Record<string, never>;
    "management_session.proof_required": Record<string, never>;
    /** Every PIN login refusal, whatever the cause. This package's refusals carry the cause in the
     * log-only `reason`. */
    "pin.invalid": Record<string, never>;
    /** `min` is the policy, never the PIN. */
    "pin.too_short": { min: number };
    /** Too many wrong PINs for this slot and person (the device at sign-in, the session's device
     * for a till's override PIN, the dashboard's slot for its PIN attestation routes), or a new person
     * in a slot that already holds its limit of entries. `retryAfterSeconds` is the whole seconds
     * to wait before another attempt. */
    "pin.throttled": { retryAfterSeconds: number };
    /** `min` is the policy, never the password. */
    "password.too_short": { min: number };
    /** Every password login refusal, whatever the cause, and a wrong password at fresh
     * confirmation. This package's login refusals carry the cause in the log-only
     * `reason`. */
    "password.invalid": Record<string, never>;
    /** Also thrown for a malformed token. */
    "totp.invalid": Record<string, never>;
    /** The password verified, but this account requires its enrolled authenticator or a recovery code. */
    "totp.required": Record<string, never>;
    "google.invalid": Record<string, never>;
    "google.already_linked": Record<string, never>;
    "google.second_factor_required": Record<string, never>;
    "person.not_found": { personId: string };
    "person.roles_changed": Record<string, never>;
    "role.name_required": Record<string, never>;
    "role.name_taken": { name: string };
    "role.permission_unknown": { permission: string };
    "role.changed": Record<string, never>;
    "role.built_in": { roleId: string };
    "role.not_found": { roleId: string };
    "role.not_permitted": { roleId?: string };
    "person.holds_more": { personId: string };
    "device_profile.admission_invalid":
      | { field: "admittedStaffRoleIds"; reason: "not_found"; staffRoleId: string }
      | { field: "admittedStaffRoleIds"; reason: "shared_display" };
    /** A live management session's person has been suspended, or an account action was asked for a
     * suspended person. */
    "person.suspended": { personId: string };
    "person.self_deactivation": Record<string, never>;
    /** Failed `isValidEmail` at a write boundary. */
    "person.email_invalid": Record<string, never>;
    /** Telephone refused at a write boundary. */
    "person.telephone_invalid": Record<string, never>;
    "person.email_taken": { email: string };
    /** An invitation was asked for a person with no login email, such as one an old main box
     * returned. */
    "person.email_missing": { personId: string };
    /** Another active or pending person already uses this display name. */
    "person.display_name_taken": { displayName: string };
    "person.last_admin": Record<string, never>;
    /** The requested direct status change is not part of the account lifecycle. */
    "person.transition_invalid": Record<string, never>;
    /** The invitation or password-reset token is unknown, expired, used or for the other purpose,
     * or its person has since left the status that purpose needs, lost their login email, or no
     * longer exists. `apps/server` also raises it for a malformed account-action request or a
     * password-reset or email-change code it did not accept. */
    "account_action.invalid": Record<string, never>;
    /** The public request flood guard or the password reset attempt limit refused this request. */
    "account_action.rate_limited": { retryAfterSeconds?: number };
    /** Neither the session's operator nor any supplied override holds the required permission. */
    "authorization.not_permitted": { permission: string };
    /** A sign-in holding only `invoice.inspect` reached a route that does not admit it (see
     * `resolveManagementSession`). */
    "authorization.inspection_only": Record<string, never>;
    /** A passkey sign-in whose response has no string id or whose credential id has no row, a check
     * of the signed-in person's own passkey when they hold none, or removing one of their passkeys
     * by an id not found among them. */
    "passkey.not_registered": Record<string, never>;
    "passkey.verification_failed": Record<string, never>;
    /** The challenge was not returned within `CHALLENGE_TTL_MS`. */
    "passkey.challenge_expired": Record<string, never>;
    /** `beginPasskeyRegistration` sends `excludeCredentials`, so a compliant authenticator refuses a
     * duplicate; a non-compliant client can still send one, which the `credential_id` unique
     * constraint refuses. */
    "passkey.already_registered": Record<string, never>;
  }
}
