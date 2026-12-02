# Show Cloud’s paid email availability on the box

A Connected test venue can send an invoice through Cloud. The From in Mailpit matches the sender Cloud advertises. System → Email says when Cloud is configured to send invoices. When the venue withdraws consent, paid sending is unavailable. A saved mail server takes priority.

Claude reviewed the plan and its first revision. The watcher cleared the smaller version at 02:56 on 2 December 2026. Cloud [#1549](https://github.com/waitron-io/waitron-cloud/pull/1549) derives `grant.paid` from saved consent and picks the From at handoff. Reuse that marker and the existing box routing.

- In `cloud-email.test.ts`, use the enabled and stopped `emailRelay` shapes from Cloud’s `packages/registration/test/installations.test.ts` at `a3fd617fc1c2c101160546738b0de761bef378fa` with a future expiry. Include the consent-off shape from the same implementation. Check the existing refresh, restart and downgrade behavior. Keep the existing boot coverage.
- In `email-settings-api.ts` and `boot.ts`, expose the existing paid routing answer in the Email settings response when a saved mail server or local capture is unavailable. Read it independently of the Prepare-only staff email actions. Pin that distinction in `email-settings-api.test.ts`.
- In `email-theme-api.ts`, `email-settings-panel.ts` and dashboard `strings.ts`, show paid invoice availability in English and Spanish. Test the enabled and unavailable outcomes in `email-settings-panel.test.ts`. Update the matched English and Spanish email guides. Capture the Email line at 390 and desktop width in English and Spanish, light theme, for Lane P.
- In a disposable manual run, reuse Cloud’s Connected venue and Mailpit setup with the box’s signed configuration and invoice sender. Match From and the PDF in Mailpit. Turn consent off and check the settings response and the Cloud submit count across one completed box mail pass. Keep receipts in Lane D.

Allow 25–40 product lines and 40–70 test lines, plus the two guide edits. Provider activation, delivery failures and retry are separate work. The watcher set a one-hour budget to open the PR.
