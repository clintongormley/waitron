import type { BoxTransfer } from "@waitron/module";

/** What going live copies inside one box beyond `IDENTITY_CONFIGURATION_TRANSFER`. It holds sign-ins,
 * so nothing that writes a file may read it. */
export const IDENTITY_BOX_TRANSFER = {
  tables: [
    { name: "webauthn_credentials" },
    { name: "recovery_codes" },
    { name: "account_actions", onlyWhere: "purpose = 'invitation' and used_at is null" },
    { name: "dashboard_sessions", onlyWhere: ({ sessionId }) => `id = '${sessionId}'` },
  ],
  columns: {
    persons: {
      columns: [
        "pin_hash",
        "password_hash",
        "totp_secret",
        "email_verified_at",
        "google_subject",
        "passkey_offered_at",
        "outside_passkey_offers",
        "outside_failures",
        "last_login_step",
      ],
    },
  },
} as const satisfies BoxTransfer;
