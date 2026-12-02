# Read Cloud’s paid email settings on the box

A Connected test venue can send an invoice through Cloud. The From in Mailpit matches the sender advertised by Cloud. If the owner turns off paid sending, the box stops sending paid messages through Cloud and System → Email explains their availability. A saved mail server takes priority.

## Gate the paid route

- Use the Cloud contract shipped in [#1549](https://github.com/waitron-io/waitron-cloud/pull/1549) at `a3fd617fc1c2c101160546738b0de761bef378fa`. In `cloud-email.test.ts`, name a fixture after that revision of Cloud’s `packages/registration/test/installations.test.ts` and copy its enabled and stopped `emailRelay` shapes.
- First make `cloud-email.test.ts` fail by asserting that a paid grant without consent or with a malformed sender loses paid authority while free staff email keeps its grant. Test explicit consent with an enabled paid grant and valid sender, withdrawal, and saved consent with a stopped relay. Use the existing refresh, restart and revoke cases and the fresh lookup a send uses.
- Derive the effective `grant.paid` in `readGrant` in `cloud-email.ts`. Paid needs an enabled paid grant, explicit consent and a valid `sender` (`address`, `name`, nullable `replyTo`). Missing consent is unknown and cannot authorize paid sending. Bad paid fields affect only paid authority. `rememberPaidEmailConfiguration`, `rememberEmailRelay`, the mail worker and `sendCloudEmail` already consume the effective `paid` marker. Keep the existing saved flag and routing gate in `paid-email-routing.ts`. Cloud chooses the actual headers at handoff. Keep the signed request fields, the 1 MiB decoded PDF limit and the 1.5 MiB request limit.
- Extend the existing cases in `boot.box-emails.test.ts` and `boot.invoice-delivery.test.ts` for withdrawn consent and update their enabled fixtures. Keep saved SMTP priority and the Demo and development rules. Keep the existing missing-time reminder class. A1679 slice 1b covers unusable clock and full disk. A1782 and A1785 cover failed delivery and retry.

## Show the result and prove delivery

- In `email-settings-api.ts` and `boot.ts`, expose the existing paid routing answer in the Email settings response for test pairings without a saved server or local capture. Check the response in `email-settings-api.test.ts`. Use `email-theme-api.ts`, `email-settings-panel.ts` and dashboard `strings.ts` to replace the mail-server-only summary there with paid Cloud availability. Test both outcomes in `email-settings-panel.test.ts`. Update the matched English and Spanish `guide/*/email.md` sections.
- Run those server and dashboard files first red, then green. For the joint run, reuse Cloud’s disposable Connected venue and Mailpit setup from `packages/account-http/test/relay-paid-capture.test.ts` with Waitron’s signed configuration and invoice sender. Match From and the PDF in Mailpit. Turn consent off and check the settings response and the Cloud submit count across one completed box mail pass. Keep the small run receipts in Lane D. Confirm that shared Test Cloud serves the #1549 settings before rolling out a box that requires explicit consent.

Allow about 35–60 product lines and 60–95 test lines, plus the two guide edits. Provider activation and shared Test Cloud capacity are separate work.
