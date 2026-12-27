# A2544 · Leave the mail server blank in Live setup and Go live

## Reuse search

At `34d453484a`, `rg 'canSkipMailServer|email.intro_optional|setup.email_required' apps packages`
and `rg 'carriedSettings|createGoLive\(' apps packages` found practice’s form and three server checks.
Reuse its test message. Extend Continue to blank Live forms without adding a screen, step or Cloud sign-in.

## Current design

[DESIGN.md](../../../DESIGN.md#current-drawings) · Form fields, 29 Nov 2026. Live Review, 20 Dec.
The Live setup form follows practice on `main` (7 Dec fallback, lines 5723–25). Reuse
`email.intro_optional` then `email.intro` from `apps/setup/src/i18n/strings/venue.ts`.
Pending watcher clearance, omit `email.cloud_blank` in Live. Cloud is not connected during setup.

## Pieces used

`apps/setup/src/screens/email-screen.ts` keeps `packages/ui/src/form-feedback.ts` and
`wt-input.ts`, `wt-combobox.ts`, `wt-button.ts` and `wt-form-actions.ts` in `packages/ui/src/components/`.

1. **First setup** · Extend `#canSkipMailServer` to Live using the same four empty fields as practice
   (server, sender, user and password). Port and encryption alone do not count.
   Entered settings need an accepted test for the current administrator address.
   Continuing blank clears the draft server (`setup-app.ts:1231`). Both blank setup paths omit `email` from `POST /setup-api/provision`
   (`setup-app.ts:2124–49`, `first-setup-session.ts:578`). Limit `setup-operation-routes.ts:295` to Prepare,
   retaining its Cloud exception. With the owner header (`setup-first-fiscal-api.ts:264`), remove
   the missing-mail refusal in `first-fiscal-activation.ts:147`. Validate and save supplied settings only.
2. **Go live** · Remove the early refusal in `go-live-build.ts:262`. Keep `go-live-carried.ts:43`
   reading practice’s settings before the wait and again at activation. Omission keeps the latest
   saved server or allows none. Refuse unreadable saved settings when used. Validate typed settings
   instead of falling back on error. Keep administrator email, certificate checks, Cloud disconnection and command-line setup unchanged.
   Command-line Live setup still requires mail (`first-setup-settings.ts:42`).

## Checks and conflicts

Watch changed behavior fail first. Rerun its suite after the change.

- **Browser** · `email-screen.test.ts` “Blank Live continues” checks wording, disabled Test and partial edits.
  `setup-app-first-fiscal.test.ts` “Back and clear” keeps 465/TLS, clears the four fields, reaches Review and checks that fiscal test and Provision omit mail.
  Use Prepare in `setup-app.test.ts` for the final required-email refusal.
- **Server** · Replace contrary expectations in `setup-email-provision.test.ts` “Live saves no mail, signed-out Prepare refuses”,
  `setup-api.test.ts` “Live ignores a practice sign-in” and `first-fiscal-setup.e2e.test.ts` “Live finishes without mail”.
  Give blank activation its own run, removing the preliminary refusal probe and keeping the configured digest assertion.
  In `go-live-build.test.ts` check “Neither typed nor saved” through finish and “Partial input never falls back”.
  Prove the existing partial-input check by temporarily making saved settings win over invalid input in a disposable copy.
  Keep the saved-server change during the wait and the missing-certificate refusal.
- **Pictures** · Watcher, lane I questions, 27 Dec 19:37. Send Live setup to lane P in English, Spanish and Galician,
  phone and desktop, both themes. Only tests call `createGoLive` here (`conventions-data.md:7868`).
  Test its server build here. Lane O shows the Go live page when available.
- **Limits** · Verify print choices without email. Leave alerts unchanged. `emails-waiting-alert.ts:32–58`
  checks overdue messages. Blank settings alone do not trigger that alert.

Correct the listed guides in all five languages and retire the old Live requirement in the other documents.
**27 Dec, 20:26 update** · The watcher cleared lane P’s corrections in lane I’s questions.
Keep the optional introduction throughout Live, including after a failed test. Use the existing
`wt-segmented-control.ts` in both forms for STARTTLS and TLS (DESIGN.md, Choosing one).
Check both choices, the suggested port and the Live wording. Send lane P both forms and the failed test.
The watcher allowed 40 additional product and 40 additional test lines for this correction.

Estimates cover the files below. Stop and tell the watcher why before exceeding 120 product or 250 test lines.

```
Land-check:
product: 8-70
tests: 90-220
files:
- apps/dashboard/src/widgets/email-settings-form.ts
- apps/dashboard/src/widgets/email-settings-form.test.ts
- apps/setup/src/screens/email-screen.ts
- apps/setup/src/screens/email-screen.test.ts
- apps/setup/src/setup-app.test.ts
- apps/setup/src/setup-app-first-fiscal.test.ts
- apps/server/src/setup-operation-routes.ts
- apps/server/src/first-fiscal-activation.ts
- apps/server/src/go-live-build.ts
- apps/server/src/setup-email-provision.test.ts
- apps/server/src/setup-api.test.ts
- apps/server/src/first-fiscal-setup.e2e.test.ts
- apps/server/src/go-live-build.test.ts
- apps/server/src/guide/*/email.md
- apps/server/src/guide/*/going-live.md
- apps/server/README.md
- docs/developers/cloud-connection.md
- docs/developers/workflow-guide.md
- docs/operations/first-live-fiscal-setup.md
- docs/backlog.md
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-27-i-a2544-optional-mail.md
```
