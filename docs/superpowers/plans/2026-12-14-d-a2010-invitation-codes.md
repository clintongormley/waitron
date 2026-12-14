# A2010 cut 5 · Invitation codes

> Superseded for Dashboard 5a-1 on 14 December 2026 by the [temporary password plan](2026-12-14-d-a2010-temporary-password.md).

**Reuse search.**
`rg -n 'issueAccountAction|queueAccountRecovery|completePasswordResetByCode|completePinRecoveryByCode' packages/identity/src apps/server/src`
found the issuer, request, lookup, completion and attempt store. Extend them for invitations.
`rg -n 'loginRecoveryForm|emailCodeDots|NewPinStep|listVisitStaff|listStaffAdmittedTo' apps packages/identity/src`
found the existing forms, till code flow and rosters. Reuse them, including the proven Find yourself route
`/api/session/visit/staff` (`till-account-routes.ts`). Use the existing mail worker and
Cloud D717 invitation code payload.

**Current design.** [A2010][spec] §6 and frames `d4` and `s4`, approved 11 December and listed in
DESIGN.md → Current drawings. Its later “A code from an email” rule wins over `d4`’s boxes. §6
specifies **Have a code?** with email, code, password and PIN. The owner’s 12 December answer “Yes
to all three (Recommended)” is quoted in §2 and recorded in
`desk/done/20261211-2236-d-a2010-first-pin.md`.

**Pieces used.** Dashboard’s `login-recovery-form.ts`, invitation password/PIN fields, `wt-input`,
`wt-form-actions` and link buttons. Till’s `till-pin-recovery-screen.ts`, `wt-top-bar`,
`wt-initials`, `numeric-pad.ts`, `till-email-code-dots.ts`, `till-new-pin-step.ts`, PIN dots and
countdown. Keep the shared code refusal wording.

## 5a-1. A colleague sets up Dashboard access from their invitation code

Cut 2 (#5902) touched 57 files and added 1,140 lines. Invitation-link cleanup has about 25
callers and test files of its own. Separate that cleanup so the first branch can reach a pull
request within three hours. The old link handlers stay through 5a-1. Newly issued codes have
no usable link. Claude reviewed the plan and the watcher cleared this split on 14 Dec at 12:23.

- **Identity and routes.** `account-action.ts` issues invitation codes with the invitation’s current
  24-hour deadline as `codeExpiresAt`. Shared lookup requires Pending status at redemption, checks
  the newest code against its address and consumes it on completion. Use the existing five-attempt,
  30-minute redemption block per address and invitation purpose across both surfaces. A resend,
  including Users resend, leaves the attempt count in force. Users resend sends a fresh
  code when its existing send cooldown permits, even during the 30-minute block on typing codes.
  During the one-minute send cooldown, Users says it held back the resend because one was already
  requested. The Server cooldown case checks that the first resend is delivered and the second is held back and `staff-screen.test.ts`
  checks the words the manager sees. `management-account-routes.ts`
  completes `{purpose: "invitation", email, code, password, pin}` with the existing activation and
  session. Both forms use the existing neutral request and 60-second cooldown. Pending gets an
  invitation. Active gets a reset. Keep email-change links and the schema.
- **Mail and Dashboard.** `account-mail.ts`, `account-email.ts` and EN/ES words send the code and
  deadline. SMTP keeps roles and privacy and names **Have a code?** with the venue’s Dashboard
  address as text. `account-api.ts`, `login-screen.ts` and `login-recovery-form.ts` open that form
  from sign-in or the neutral reset acknowledgement, retain set-up and passkey behavior, and offer
  **Send a new code**. An invitee with an expired code can request a fresh code here. A manager can resend it from Users. Update EN/ES staff, email and data-protection guides. Keep the remaining
  cuts in `docs/backlog.md`.
- **Test first.** `account-action.test.ts` proves latest-only, the expiry boundary, single use and
  purpose/attempt isolation. `management-api.accounts-and-receipt-config.test.ts` proves the neutral
  pending Forgot password request, completion session, refusal after a manager sets the first PIN
  and refusal of a link token for the new code. `account-mail.test.ts` and `boot.invoice-delivery.test.ts`
  cover delivery and redemption over SMTP. Before landing, prove delivery and redemption of a
  synthetic invitation using the local paired Cloud check from cut 4
  (`receipts/a2010/forgot-pin/cloud-paired-probe.mjs`) on Cloud main with D728. Confirm the
  email names the venue’s Dashboard address and **Have a code?**. `login-screen.test.ts`
  follows the reset acknowledgement into **Have a code?** and retains setup and passkey assertions.
  Estimate +280–380 product and +200–300 test and fixture lines before removals.

## 5a-2. Retire the unused invitation link

Delete invitation URL inspection and redemption, callers and inventory entries
(`zone-repair-serving.ts`, `path-patterns.ts`, `dashboard-client-split.json`). Move the remaining
link-token assertions to code fixtures, retaining setup, passkey, route and boot behavior.
Estimate +30–90 product and +90–150 test lines before removals.

## 5b. A colleague chooses a first PIN on a paired till with the same invitation

- **Till.** Opt the sign-in call into invitation rows on `/api/staff` using `requireDeviceProof`
  (`till-session-routes.ts`, `profile-admission.ts`). Refuse an unproven opt-in and retain the
  default roster for other callers. Update the public roster comment in `till-session-routes.ts`.
  Add Pending rows to the proven Find yourself picker (`/api/session/visit/staff`) in
  `till-account-routes.ts`. The paired responses add an invitation-step marker beside the name and
  id. `till-pin-recovery-routes.ts` resolves the selected id to email, requests an `invitation` for
  Pending people and shares the Dashboard invitation attempt limit. Resend keeps each surface’s
  existing cooldown. Reuse `device-session-api.ts` and add a mode to `TillPinRecoveryScreen` in
  `till-pin-recovery-screen.ts`. Put the invitation steps and request handling in that screen.
  The roster selection in `till-lock-screen.ts` opens that mode. The 5a-1 base has 810 lines
  there (`wc -l apps/till/src/screens/till-lock-screen.ts`), so the small dispatch fits within its
  1,000-line limit. Recheck at 5b. If the file needs space, move the existing PIN template from
  `#renderPin` into a sibling function and keep its handlers in the lock screen.
  Opening the invitation mode accepts the mailed code without sending another.
  Only **Send a new code** issues another. Check on the sixth digit. At Save, recheck,
  consume, verify email and reuse the Pending PIN activation from `staff.ts` in one transaction.
  Return to ordinary sign-in. The person can set a Dashboard password later and keep their PIN.
  Leave Users’ Reset PIN for Active accounts, kitchen and Pass outside this cut. Name the paired
  till in SMTP wording and ask the watcher to queue the Cloud wording change.
- **Test first.** `till-api.sign-in.test.ts` proves both paired rosters, device/profile limits and
  real till sign-in. `till-api.session-pin.test.ts` proves the shared attempt limit and refusal
  after a manager sets the first PIN, even after code check. `till-lock-screen.test.ts` follows both
  pickers and verifies opening keeps the issued code. Update EN/ES guides and backlog. Estimate
  +170–250 product, +110–180 test lines.

Run the named tests using scoped Vitest. Each PR gets two Claude run-it reviews and current-head CI.
Send Lane P phone and desktop pictures in English and Spanish and both themes. Include the design
rule line in the PR and update shared-piece docs for changed shared interfaces.

[spec]: ../specs/2026-12-11-a2010-account-section-design.md
