# Lane D · A2010 · Retire account-action tokens

## Reuse search

- `rg -l 'issue(Queued)?AccountAction|accountActionMail|queueAccount|queueInvitation' apps packages` traced invitations, both resets and email changes to one queue. Keep it. Both paths in `apps/server/src/boot.ts` supply the key ring. At send time `account-mail.ts` calls `issueQueuedAccountAction`, which calls `issueAccountAction`. Simplify both issuers. Reuse `hashCode` and the existing code checks.
- `rg -l 'account_actions|accountActions' apps packages scripts` found the schema, backup and test changes below. Leave staff, profile and emergency revocation alone. They mark actions used by person. Session and device tokens serve separate purposes.

## Smallest result

[Backlog A2010](../../backlog.md#users-sign-in-and-the-dashboard-shell) asks “Retire the token column and the issuer's no-code branch.” Every successful issue returns six digits and their expiry, stores a keyed hash and creates no URL token. Keep [§6](../specs/2026-12-11-a2010-account-section-design.md#6-emailed-temporary-passwords), screens, mail wording, routes and Cloud messages unchanged.

## Failing tests and fixes

Run all three layers against the old code first, then rerun after rebuilding. Paths below start at `packages/identity/src/` or `apps/server/src/`.

1. **Identity.** In `account-action.test.ts` catch `token` on direct and queued results. Check `012345`, its stored hash and unused row. In `account-action.ts` require `keyRing` on both issuers and `code` and `codeExpiresAt` on `IssuedAccountAction`. Delete token generation, `randomBytes`, `hashToken` and keyless branches. Keep queued refusals, reset and PIN attempt checks, 24-hour invitations, ten-minute codes otherwise and separate action deadlines. Supply `TOTP_KEY_RING` where missing here and in `{account-action.concurrency,profile}.test.ts`. Preserve pruning, clock corrections, five misses and the 30-minute pause, one live action after two claims, single use and session replacement.
2. **Server.** In `management-api.accounts-and-receipt-config.test.ts` catch the extra token on the invitation captured by `testing/account-mail.ts`. In `account-mail.ts` read the required fields without `!`. Keep the explicit token refusal and its rate limit in `management-account-routes.ts` so old requests cannot complete an invitation even with valid digits. Test a synthetic token alone and alongside a valid invitation code. Issue a coded invitation in both cases. Keep 400 `account_action.invalid`, no cookie or session, unchanged pending credentials and unused code. Seed reset-login revocation with a coded reset.
3. **Storage.** Expect `account_actions.token_hash` absent in `personal-data.coverage.test.ts` and `apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts` (`DROPPED_COLUMNS`). Both should report the extra column. Remove the URL-token comment, `tokenHash`, its unique index and length check in `packages/db/src/schema/identity/account-actions.ts` and those two constraint names in `scripts/schema-constraints.test.ts`. Use coded rows for history and missing-person inserts, preserving the foreign-key failure. Remove action token fixtures in `{personal-data,backup-verification}.test.ts`. Keep exact exports and secret exclusions. After rebuilding, see a valid backup fail, then remove only the action token check in `backup-verification.ts`. Preserve the tested allowance for absent codes and rejection of malformed hashes.

The cleanup ends at issuance. Requiring codes in stored rows would change which backups pass (`backup-verification.test.ts:442`). Leave the separate mail composer’s missing-code checks (`account-email.test.ts:121`) and the Cloud message type alone. Neither issues account actions.

## Rebuild and verify

Open the PR with **Every venue needs a reset. Earlier backups cannot be restored.** Run `pnpm --filter @waitron/server migration-baseline rebuild --set core` to generate `packages/db/drizzle/{0000_baseline.sql,meta/0000_snapshot.json,meta/_journal.json}` and `scripts/migration-baseline-epoch.json`. No hand edits or upgrade migration.

Run the named suites plus Identity `{roles.memberships,staff-authority,sealing-rotation}.test.ts` and server `{account-mail,boot.invoice-delivery,mail-restore,till-api.session-pin}.test.ts`. Check delayed delivery, no queued secrets and no token in the relay payload in `account-mail.test.ts:330–387`. Verify SMTP delivery and redeem the digits on the box. For Cloud use Lane D’s `receipts/a2010/temporary-password/paired-cloud.mjs` for Dashboard and `receipts/a2010/paired-till-passwords/paired-cloud-probe.mjs` for the till. Run `pnpm exec vitest run scripts/{schema-constraints,append-only-triggers,behavioural-triggers,starting-migrations}.test.ts` and `pnpm --filter @waitron/fiscal-verifactu test src/inmutabilidad.test.ts`. Remove A2010 from `docs/backlog.md` with the build. Require two finish-branch reviews, normal push checks and green CI on the final commit.

Estimated lines added/removed · product +15/−55 · tests +60/−55 · generated +4/−25.
