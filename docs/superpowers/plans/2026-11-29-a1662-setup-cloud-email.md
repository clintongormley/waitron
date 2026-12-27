# Explain Cloud staff email availability in setup (A1662, part 1)

**2026-12-27:** partly superseded by D779. The tick and the approval in Cloud are gone. Setup still checks
the Cloud sign-in and explains each outcome; see
[Sign in to Cloud from a Prepare box](../../developers/cloud-connection.md#sign-in-to-cloud-from-a-prepare-box).

In Prepare, offer Cloud staff email when the box has a current provisional Cloud registration for this setup. Explain each other outcome and show what the owner can do. The existing availability check already reads the saved pairing locally, and the exact reason the demo box did not show the option is unknown. Venue-name suggestions are part 2.

- Add a box-only `POST /setup-api/cloud/sign-in/staff-email` taking `{tab}` in `apps/server/src/setup-cloud-sign-in.ts`. Reuse its HTTPS, origin, owner, cookie and tab checks. Read the existing provisional attempt through `cloud-client-sign-in.ts` and `cloud-client.ts` to report available, unavailable or expired. Refuse a different setup binding. Provision alone requests a grant.
- In Setup's API client, app, email screen and translations, show checking, an available checkbox, or a reason and next step. If the box cannot offer Cloud sign-in, explain that and offer the mail-server fields. A missing tab or owner cookie, or an expired sign-in, offers the existing **Sign in to Waitron Cloud** screen. A signed-in setup with no provisional registration can use its mail server. A failed read offers **Try again** and keeps mail settings and the mail test. Ignore late replies and send the Cloud consent at Provision only after a successful check.
- On the done screen, explain when the box could not confirm Cloud staff email and direct the owner to **System → Email** to set up a mail server or check Cloud staff email again. Update the English and Spanish email guides and the setup backlog.

The server route tests reuse the provisional registration fixture to cover availability, no registration, expiry and binding, and verify the read sends no Cloud request. Chromium exercises checking, failed check and retry, definite no, expired sign-in, withheld consent after a failed check, and the two recovery options after Provision. Run those files and the existing setup email and provisioning checks. Look at the email step on a phone in both languages and themes.

Expected size is about 170 production lines and 145 test lines, plus guides and backlog.
