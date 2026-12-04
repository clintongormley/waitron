# A1787 · Show and lift a paid venue email pause

In **System → Email**, staff see when Waitron Cloud has paused the venue’s paid email. They can
review **Couldn’t deliver** and choose **Resume sending** when Cloud allows it. When only Waitron
can lift the pause, the notice says so. Cloud owns the pause, address blocks and operator alerts.
[Owner’s design, point 6](https://github.com/waitron-io/waitron-cloud/blob/d8190c9ddf6b6af61703a12559febf880b8ce403/docs/superpowers/specs/2026-11-23-venue-email-paid-design.md#L50-L54) and [the owner’s “a” for Resume on 23 November](https://github.com/waitron-io/waitron-cloud/blob/d8190c9ddf6b6af61703a12559febf880b8ce403/docs/superpowers/specs/2026-11-23-venue-email-paid-design.md#L144-L148).

1. **Handle the send outcome.** Today the fresh paid `403 paid_mail_paused` leaves the outcome
   unknown. A queued send’s `cancelled` receipt with reason `paid_mail_paused` can trigger backoff.
   In `apps/server/src/cloud-email.ts`, return `{status: "paused"}` for those two replies after
   validating the receipt where applicable. Cover ordinary sends and typed retry, including its
   status check. In `mail-sender.ts`, finish the existing local row with its claim and recipient and
   skip retry backoff. Pass the existing definite refusal to mail owners so the invoice can show
   failure and release its delivery slot. The existing typed-retry settlement in `paid-mail-retry.ts`
   releases its retry key. In `cloud-email.test.ts`, first prove the fresh refusal currently appears
   unknown and the cancelled receipt currently appears refused. In `mail-sender.test.ts`, prove a
   daily report which Cloud cancels for a pause gets one submit across two worker passes separated
   by its retry interval. In the same suite, check that the invoice owner receives a definite refusal.

2. **Read and lift the pause.** In `cloud-email.ts` and `cloud-client-services.ts`, read
   `{pauseId, operatorRequired}` from `emailRelay.paidPause` alongside the existing cached failure
   feed. Add `POST /management-api/email/failures/resume` in `email-inbox-api.ts` with `{pauseId}`,
   under the existing **Couldn’t deliver** permission (`person.admin`). The design puts Resume after
   reviewing that list, so reuse its access and sign-in rules. In `boot.ts`, reuse the paid-routing
   and primary-box checks from the typed retry. Send a fresh signed operation with exactly
   `{"servicesVersion":2,"resumePaidMail":"<pauseId>"}`. Cloud answers `400 conflict` for an old ID
   and `403 permission_denied` when only Waitron can lift a pause or the paid grant has gone.
   Return both as a changed state, bypass
   the configuration read’s conflict-to-lease-reset branch, and preserve explicit invalid-proof and
   revocation handling. Drop the registration’s cached failure read on either answer or success so
   the next GET reads Cloud. Keep paid-route authority under its existing grant refresh. Start with
   Cloud client cases for the signed body and stale reply, plus route cases in
   `email-inbox-api.test.ts` for the displayed ID and a refused caller that sends nothing to Cloud.

3. **Show the next action.** Add the typed request in `apps/dashboard/src/api/email-theme-api.ts`.
   In `email-screen.ts` show the pause beside **Couldn’t deliver** with the existing persistent
   notice and button. Render it even with zero entries. Show Resume only for a locally resumable
   pause, refresh the feed after success or a changed pause, and explain request failure and a
   paused typed retry. Word the notice from the refreshed read after a 403. Start in `email-screen.test.ts` with the displayed ID, refreshed notice,
   a 403 followed by a read without a pause, operator-only wording and paused retry feedback. Put the wording in `i18n/strings.ts` and add
   a line in both `email.md` guides. Capture both pause states and the failed action at 390 px and
   desktop in English and Spanish, light theme. Lane P reads the pictures before the owner’s
   landing decision.

Run the named Vitest files in `@waitron/server` and `@waitron/dashboard` from red to green, plus
the guide check. Expect 225–300 added product lines and 135–185 test lines in one PR. Reuse the
existing queue and database shape. Paused rows are retained in the box’s outbox. The Cloud feed
lists hard bounces, complaints and provider suppressions, so this slice adds no resend list.
Track resend after Resume in the existing A1679 entry in `docs/backlog/box.md`. If step 1
reaches the three-hour limit, take it through review on its own and follow with steps 2 and 3.
The watcher cleared this plan with these changes at 19:11 CET on 3 December 2026 in Lane D’s
`questions.md`.
[Signed Cloud contract](https://github.com/waitron-io/waitron-cloud/blob/d8190c9ddf6b6af61703a12559febf880b8ce403/docs/transactional-email-relay-contract.md#L456-L485) and [failure feed query](https://github.com/waitron-io/waitron-cloud/blob/d8190c9ddf6b6af61703a12559febf880b8ce403/packages/registration/src/relay-grants.ts#L78-L95).
