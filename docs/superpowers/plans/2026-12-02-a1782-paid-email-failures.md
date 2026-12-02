# Show paid email delivery failures on the box

In **System → Email**, a paired test venue's administrator can see the recipient, what was sent, when it failed and why. Cloud #1550 supplies the failure feed. The owner chose **No Remove for venues** on 1 December at 22:52 and asked for hand-typed retry at 22:55. A1785 adds that action. This slice is read-only on the dashboard.

## Read and match the failures

- Start red in `cloud-email.test.ts` with Cloud #1550's `installations.test.ts` reply at `fa5946ef97bd6b2f60f0807cf07b568849d78292`. Assert the exact signed body `{"servicesVersion":2,"paidMailFailures":true}`, two reasons and the extra count. In `cloud-email.ts`, reuse the signed configuration exchange with that body. Keep installation-view and refusal handling, and validate up to 100 message IDs, classes, timestamps and reasons plus `olderCount`. In `cloud-client-services.ts`, use the existing test-pairing, lease and pairing-change checks. Read history independently of current sending consent.
- In `email-inbox-api.ts` and `boot.ts`, add a separate `GET /management-api/email/failures`. Check `person.admin` before asking Cloud. Return 403 without that permission. Match returned message IDs in one local `outgoing_mail.claim_token` query, using claims from the last 31 days. Cloud’s separate 31-day window starts at the failure event. `mail-sender.ts` sends that token as the ID and keeps the recipient when the send is accepted or its outcome is unknown. Use the Cloud class for the label. Show **Address unavailable** when a row has no local match, for example after restoring an older copy. Keep the existing mail queue, storage and inbox route. In `email-inbox-api.test.ts`, cover a matched address, an old claim, an unmatched row, the extra count and a manager without access making zero Cloud calls. Run the Cloud client and route tests red then green.

## Show the list in Email

- In `email-theme-api.ts`, `live-queries.ts`, `email-screen.ts` and dashboard `strings.ts`, let admins watch a passive failure-list read on the existing one-minute cadence, independent of the captured inbox and of mail-server mode. A pairing without this capability has no section. Show a failed read separately from an empty list. Localize kinds, reasons, timestamps and extra count. In `email-screen.test.ts`, prove the paid list appears in unconfigured mail-server mode, the inbox survives a failed read and a manager without access sees no addresses. Run red then green. Update both Email guides and the A1679 backlog bundle.
- Run Cloud's offline feedback setup with a non-development, paired preproduction box and no saved mail server. Send one paid invoice, bind the offline provider's failure and see its address in the box dashboard. Shared Test Cloud uses capture. Take light screenshots at 390 px and wide widths in English and Spanish for Lane P and the owner.

Allow 125–175 product lines and 100–150 test lines, plus the two guide edits. Provider activation stays with Cloud.

The watcher needs to settle one point before build. Cloud’s feed includes provider feedback without filtering final send state. If Cloud can list a real attempt that the box retries, the earlier attempt’s address is cleared from the outbox. Check the Cloud contract with the watcher before deciding whether this needs a stored mapping per attempt.
