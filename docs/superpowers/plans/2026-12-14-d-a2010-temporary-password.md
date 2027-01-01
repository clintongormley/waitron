# A2010 · Temporary passwords for invitation and recovery

> 2027-01-01 (A2776). The November split maps and mover are retired. To replay a split, use the map and mover from the commit that added that map. Find it with `git log -1 --diff-filter=A -- scripts/<map>-split.json`.

## Reuse search

Searching `issueAccountAction|queueAccountRecovery|complete.*ByCode` found the issuer, Save and worker in Identity and Server.
Extend `packages/identity/src/account-action.ts` and reuse `packages/db/src/schema/identity/account-actions.ts`.
Searching `signInChallenge|visitExpiresAt|confirmFreshSignIn|continuation` found passkey and Google challenges and limited
visits. Reuse Forgot PIN’s check and Save instead. `git diff 2be02ebbc3...1679b18e3a` shows #6040’s mail and setup fields.

## Current design and pieces used

[DESIGN.md’s Current drawings](../../../DESIGN.md#current-drawings) and [A2010 §6](../specs/2026-12-11-a2010-account-section-design.md#6-emailed-temporary-passwords), approved 11 December 2026. Keep `d4`’s card and new-password fields and `s4`/`s5`’s six boxes above the current square keypad.

- Dashboard `apps/dashboard/src/screens/{login-screen,login-recovery-form}.ts` reuse `packages/ui-core/src/components/{wt-input,wt-form-actions}.ts` for fields, the refusal above Save and actions. Reuse the invitation screen’s PIN fields and mark the new password fields `new-password` for browser autofill.
- Till `apps/till/src/screens/{till-lock-screen,till-pin-recovery-screen}.ts` use `packages/ui/src/components/{wt-top-bar,wt-initials}.ts`
  and `apps/till/src/widgets/{numeric-pad,till-email-code-dots,pin-dots,till-new-pin-step}.ts` for Back, name, digits and new PIN. Reuse the resend countdowns and ordinary refusal lines.

## 5a-1 · Dashboard invitation and Forgot password

Exactly six ASCII digits in Password select the temporary password check. A saved password has a minimum of eight characters.
After Forgot password, keep the email on the ordinary password step and show the neutral acknowledgement above the form.
Put “Send a new temporary password” and its countdown below the sign-in action.
Design rule change: the Dashboard’s temporary password goes in the sign-in Password field. The credential change form keeps d4’s card and fields. Pending sets password and PIN. Active changes only the password, keeping a manager-set PIN. Drop both code-entry links.
Use `apps/dashboard/src/api/account-api.ts` and `/management-api/session` in `apps/server/src/management-account-routes.ts`.
In `apps/dashboard/src/i18n/{strings.ts,strings/sign-in-shell.ts}`, replace the reset acknowledgement and hint in English, Spanish, Catalan and Valencian.
“If there’s a Waitron account for {email}, we’ll send a temporary password. Enter it in the Password field.” / “Si hay una cuenta de Waitron para {email}, recibirás una contraseña temporal. Introdúcela en el campo Contraseña.” Hint “Get a temporary password by email.” / “Recibe una contraseña temporal por correo.”
Issue at mail claim in the existing keyed hash slots. Expire invitations at 24 hours and resets at ten minutes. Only the newest
temporary password works for the account. Keep email-change proofs and the not-yet-converted PIN recovery path separate.

Sign-in checks the six digits and opens the change form. It issues no session or cookie and saves no Remember choice.
Keep them in screen memory until Save, Back or reload. Save reuses the code branch of `/management-api/account-actions/complete`,
rechecks the newest issuance, expiry and eligibility, and spends the digits in the credential write and session revocation.
The old credential works until that Save. Invitation Save signs in. After reset Save the person signs in with the new password,
including the existing authenticator step for anyone enrolled. An expired Save returns to sign-in with the existing resend choice.

Preserve `apps/server/src/{password-throttle,account-rate-limit,pin-check-ahead}.ts` and `packages/identity/src/pin-throttle.ts`.
Dashboard uses one recovery attempt count per folded email for invitation and reset, including unknown addresses. Keep the 60-second
resend delay and stored five-try, 30-minute block. Five wrong entries retire the outstanding invitation. A manager can send a fresh one during the block and its digits work once the block ends. The sign-in check leaves the existing Save limiter available (watcher, 14 December at 17:45).
Commit a refused attempt before returning the ordinary `password.invalid` or `pin.invalid` response. Six-digit tries do the same
real or dummy credential hash work as ordinary sign-in, using `checkManagerPassword` or the existing PIN check. Keep valid ordinary
sign-in available under a recovery block.

Test first in Identity for newest-only, expiry, one Save and equal refusal work.
`apps/server/src/management-api.accounts-and-receipt-config.test.ts` proves the refusal commits its count before `password.invalid`,
including six digits with no live temporary password. It checks for no cookie at check, old password login until Save, and the second factor after reset. `apps/dashboard/src/screens/login-screen.test.ts` follows both Saves.

## Mail and later cuts

- **5a-1 SMTP.** `apps/server/src/{account-mail,account-email,i18n/account-email}.ts` keeps roles and privacy text. Invitation subject
  “Set up your Waitron account” / “Configura tu cuenta de Waitron”. Reset subject “Reset your Waitron password” / “Restablece tu contraseña de Waitron”. Both bodies say “Temporary password: {digits}. Expires: {expiry}. Enter it in Password at {dashboard}.” / “Contraseña temporal: {digits}. Caduca: {expiry}. Introdúcela en el campo Contraseña en {dashboard}.”
- Ask the watcher to queue the Cloud copy change in `waitron-cloud`’s `packages/registration/{src/relay-smtp.ts,test/relay-staff-notices.test.ts}`.
  Update the D728 (#1665) invitation template to name Dashboard sign-in before 5a-1 lands. For reset, use “Use these six digits on the Dashboard to reset your password” / “Usa estos seis dígitos en el panel para restablecer tu contraseña” for either form. Keep the D728 code payload. Prove delivery and redemption against the matching Cloud commit. Update Lane D’s `receipts/a2010/invitation-codes/5a1-cloud-paired-probe.mjs` to redeem through sign-in then Save, and run SMTP in `apps/server/src/{account-mail,boot.invoice-delivery}.test.ts`. For a deployed pair the matching Cloud sender must be live before the box switches.
- **5b · Paired till.** Choose your name or Find yourself for a Pending invitation. Forgot PIN emails Active PIN holders.
  Reuse check on the sixth digit and spend at Save in `apps/server/src/till-pin-recovery-routes.ts` and `apps/till/src/api/device-session-api.ts`.
  Keep pairing, primary, shared-display and profile checks at both steps. Only proven till rosters add Pending in
  `apps/server/src/{till-session-routes,till-account-routes}.ts`. Reuse the pending activation and `replacePersonPin` writes in
  `packages/identity/src/staff.ts`, then return to sign-in. Opening the step keeps the mailed password valid. Test first in
  `apps/server/src/{till-api.sign-in,till-api.session-pin}.test.ts` and `apps/till/src/screens/till-lock-screen.test.ts`. PIN email uses “Use these six digits in Forgot PIN on your till” / “Usa estos seis dígitos en ¿Has olvidado el PIN? en tu caja”, valid with either form. Prove matching Cloud copy and delivery before the box switches.
- **5a-2 · Invitation links.** After new mail uses sign-in, remove `account-actions/inspect` and the link-token branch of `complete`.
  Keep `account-actions/complete` in `apps/server/src/zone-repair-serving.ts`, `packages/diagnostics/src/path-patterns.ts` and
  `scripts/dashboard-client-split.json`. Start with `apps/server/src/zone-repair-serving.test.ts` and the management account test above.

Added product/test lines by cut. Dashboard with SMTP +180–250/+250–360 (#6040 +251/+408 excluding docs), till +130–220/+140–220 (#5977/#5996),
links +30–90/+90–150, Cloud +10–25/+15–40 (D728). Flag 1.5× #6040 (~990 additions) or three hours to the watcher.

**Spec and guides.** In §6 lines 156–173, rename the heading and say “Invitations and both resets email a six-digit temporary password. Enter it at sign-in to open the required change before using Waitron. Only the newest works, once at Save. It expires after 24 hours for invitations or ten minutes for resets. Wrong or expired digits get the normal sign-in refusal. After a password reset, sign in with your new password and your authenticator code if you use one.” Add the three journeys above. Rename the d4/s4 captions, §7’s six-box note and §2’s later Dashboard password wording as their cuts land. Keep outgoing mail and Set someone’s PIN. Update EN/ES guides and backlog by cut. Lane P updates DESIGN.md’s email-code pattern and the d4/s4 notes after picture review.

In Lane D `questions.md`, 14 December 2026 at 15:58, the owner asked “In fact, are we overcomplicating things? Should we just
send a temporary password then force the user to change it when they log in?” They chose “Yes, temporary password (Recommended)”.
Before 5b, ask the owner through the watcher whether to keep the 12 December PIN-first decision (spec §2) for till invitations.
