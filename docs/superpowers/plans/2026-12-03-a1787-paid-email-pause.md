# A1787 · Show and lift a paid venue email pause

In **System → Email**, staff see when Waitron Cloud has paused the venue’s paid email. They can
review **Couldn’t deliver** and choose **Resume sending** when Cloud allows it. When only Waitron
can lift the pause, the notice says so. Cloud owns the pause, address blocks and operator alerts.
[Owner’s design, point 6 and “Lifting a pause”](https://github.com/waitron-io/waitron-cloud/blob/d8190c9ddf6b6af61703a12559febf880b8ce403/docs/superpowers/specs/2026-11-23-venue-email-paid-design.md)

1. **Handle the send outcome.** In `apps/server/src/cloud-email.ts`, return `paused` for a paid
   submit’s exact `403 paid_mail_paused` and for its validated `cancelled` receipt with the same
   reason. Cover ordinary sends and the existing typed retry. In `mail-sender.ts`, settle the row
   as a definite, finished refusal, retaining the local message and skipping retry backoff. Pass
   the existing definite refusal to mail owners so the invoice releases its delivery slot. The
   existing typed-retry settlement in `paid-mail-retry.ts` releases its retry key, and the dashboard
   explains the pause in `email-screen.ts`. Start with failures in `cloud-email.test.ts` for the two
   Cloud replies, then in `mail-sender.test.ts` prove that a paid message with backoff is retained
   after a second worker pass beyond its first retry time, with exactly one submit.

2. **Read and lift the pause.** `cloud-email.ts` reads `emailRelay.paidPause` as
   `{pauseId, operatorRequired}` from signed version 2 configuration. Reuse its signed exchange
   with the exact body `{"servicesVersion":2,"resumePaidMail":"<pauseId>"}` and a fresh operation
   ID. Treat `400 conflict` on Resume as a stale pause without clearing the installation lease.
   Reuse the pairing checks in `cloud-client-services.ts`. In `email-settings-api.ts` and `boot.ts`,
   expose the pause on the settings GET for the existing paid Cloud route. Add
   `POST /management-api/email/settings/cloud/resume` with `{pauseId}` under the existing Cloud
   settings permission (`system.manage`), paid-routing check and the primary-box check already used
   for paid retries. Let Cloud refuse an old ID or an operator-only pause. First write Cloud client
   cases for the signed body and stale reply, and route cases in `email-settings-api.test.ts` for
   the current ID and a refused caller that sends nothing to Cloud.

3. **Show the next action.** Add the typed request in `apps/dashboard/src/api/email-theme-api.ts`.
   In `email-settings-panel.ts` show the paid pause beside the delivery summary with the shared
   persistent notice and button. Show Resume only for a locally resumable pause. Use the existing
   busy and refresh patterns, fetch current settings after Resume or a stale reply, and leave the
   notice visible with useful feedback when the request fails. First use the existing browser
   suites to check the action posts the displayed ID, success clears the notice, and an operator
   pause offers no button. Put the wording in `i18n/strings.ts` and add a line in both `email.md`
   guides. Capture both pause states at 390 px and desktop in English and Spanish, light theme.
   Lane P reads the pictures before the owner’s landing decision.

Run the named Vitest files in `@waitron/server` and `@waitron/dashboard` from red to green, plus
the guide check. Expect 225–300 added product lines and 135–185 test lines in one PR. Reuse the
existing queue and database shape. Resending held messages in bulk and Cloud-side policy are
outside this slice. Keep the deployed-provider qualification item in `docs/backlog/box.md` open.
[Signed Cloud contract, including cancellations](https://github.com/waitron-io/waitron-cloud/blob/d8190c9ddf6b6af61703a12559febf880b8ce403/docs/transactional-email-relay-contract.md)
