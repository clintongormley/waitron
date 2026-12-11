# A2004 Daily report download

On 11 December at 12:24 the owner wrote, “i suggest sending an email summary of the day's takings, and a download link for the full report always”. Source `~/waitron-campaign-shared/desk/done/20261211-1218-g-d715-large-report-format.md`, Answer.

The watcher’s 13:05 direction in Lane F’s queue entry A2004 is to open a fresh report for the named business day on the box. A signed-in person with `report.view` can save it. Each click reads the figures the box holds at that time.

## The link and email

- On a capable box, put its own management origin and `/sales/daily-report/YYYY-MM-DD` in the existing signed `facts.salesUrl`. Use the same `businessDay` for both fields. The link carries only a date and has no separate expiry. [Mail producer](../../../apps/server/src/daily-report-mail.ts)
- Lane G’s D715 owns Cloud email rendering and compact submission. The proposal in Lane F’s `questions.md` awaits Lane G’s agreement. Cloud builds the link from its verified grant origin and the signed `businessDay` only if the signed URL path is the exact dated path for that day. Legacy `/sales` gets a summary only.
- Keep the submission shape, including its detail body. The signed totals already give money received, deferred payments, tips, bills closed (count and total), and gross sales. [Cloud submission](../../../apps/server/src/cloud-email.ts)
- In `daily-report-mail.ts` and `i18n/daily-report-email.ts`, send those same totals and the dated link in English or Spanish for direct SMTP. Reuse the existing money format and labels. The watcher assigned direct SMTP to A2004 at 13:16 in Lane F’s `questions.md`.

## Read and render the day on the box

- In `report-api.ts`, give the existing daily-close handler an attachment option at `GET /management-api/reports/daily-close?businessDay=YYYY-MM-DD&download=true`.
  Reuse `requirePeriod`, `queryFlag` and the existing session and `report.view` checks. Preserve the existing JSON response for an absent or false flag. [Daily-close route](../../../apps/server/src/report-api.ts#L460)
- Use one authorised transaction for the venue name, venue clock and cutover, box history and day figures. Reuse `readDailySalesFigures` and share the dated drawer counts and boundary-time float reads between the route and mail. Apply the current reporting rules for which day a correction belongs to. [Day figures](../../../apps/server/src/daily-sales-figures.ts) [Trading-day rules](../../../packages/reporting/src/business-day.ts#L227)
- Extract the local full-report text into `daily-report-text.ts` and reuse its wording and formatting. Include the day’s totals, sale/correction/void counts, payment methods by source and department, outside payments and refunds, VAT, completed drawer counts and differences, floats still open at day end, and top sellers with variants. Use the existing venue download language choice.
- Drawer reminders depend on the clock and current till assignments. Keep them in the existing Cloud detail until D715 and in Dashboard Alerts. Leave them out of the historical file and its email summary. Check this decision in plan review against the owner’s “full report” wording. [Reminder read](../../../apps/server/src/drawer-close-reminders.ts)
- Return `daily-report-YYYY-MM-DD.txt` as a `text/plain; charset=utf-8` attachment with `Cache-Control: no-store`. The work uses the existing GET route and recorded facts, with no `report.export` requirement, fiscal writes, saved file on the box, report snapshot, Cloud copy or schema change.

## Open Sales and save once

- The dashboard HTML fallback already serves the public path. A direct download navigation from webmail would omit the `SameSite=Strict` session cookie on the first request. Load Sales first, then make the report request from the box’s own page. [Dashboard fallback](../../../apps/server/src/spa-api.ts) [Session cookie](../../../packages/server-kit/src/management-cookie.ts)
- In `navigation.ts` and `dashboard-app.ts`, check the exact dated Sales path before normalising the address. Carry it through the existing session probe and normal sign-in, including a signed-out or expired first visit.
  For this entry, `report.view` alone opens Sales. Keep the existing `venue.view` rule for ordinary Sales navigation. [Sales navigation](../../../apps/dashboard/src/dashboard-app.ts#L278) [Access rule](../../../apps/dashboard/src/access-rule.ts)
- Google returns to `/?login=google`. In `login-screen.ts`, reuse the existing one-time return-path helper for this dated entry. Password and passkey flows already resume the page address. Keep the existing sign-in screens and cookies. [Google callback](../../../apps/server/src/management-google-routes.ts) [Return-path helper](../../../apps/dashboard/src/permission-continuation.ts)
- Pass the validated date to `dashboard-sales-screen.ts` as a single-day selection and keep it when the initial overview arrives. Consume the request once per dated visit after sign-in, outside refresh and polling. A malformed day must never download today’s report.
- In `api/reporting-api.ts`, request the file with the same-origin `{ as: "file" }` transport and save it with `saveFile`. Before saving or showing a refusal, check that the visit and the session epoch, the dashboard’s sign-in counter, are still current.
  Use the normal sign-in and report refusal handling. [File transport](../../../packages/dashboard-kit/src/request.ts) [Existing Sales screen](../../../apps/dashboard/src/screens/dashboard-sales-screen.ts)
- **Current design.** Use the Sales and sign-in layouts on main, as DESIGN.md directs for screens without an approved frame. **Pieces used.** Reuse the existing Sales date and results display, dashboard sign-in and its return path, and the shared dashboard refusal treatment. [Design](../../../DESIGN.md#patterns) [Shared pieces](../../developers/shared-pieces.md#status-identity-and-order-details) [Sign-in patterns](../../developers/design-system.md#dashboard-authentication)
- When the new link ships, update the existing Sales guide lines that describe the email link and drawer details in English and Spanish. Describe what each delivery path actually sends. [English](../../../apps/server/src/guide/en/sales.md#drawer-close-reminders) [Spanish](../../../apps/server/src/guide/es/sales.md#drawer-close-reminders)

## Tests and finish line

Add the distinguishing cases first. Run each command before implementation to see the new behaviour fail, then run it again and check the passing test count.

- **Box route.** Extend `report-api.reports.test.ts`. With `report.view` and without export permission, save the named day as a no-store UTF-8 attachment.
  Seed another day and add a correction that the existing rules assign to the requested day between downloads. Check changed figures, historical drawer counts and floats, and absence of live reminders.
  Assert current 401/403 refusals, missing or impossible dates, an invalid flag, and the same JSON with no flag or `false`. Reuse the mail suite’s detailed fixtures where helpful.
  `pnpm --filter @waitron/server exec vitest run src/report-api.reports.test.ts`
- **Mail.** Extend `daily-report-mail.test.ts` to pin the exact management link for the reported date, the signed totals and the matching English and Spanish SMTP summary. Check that the summary ends at the download link and that itemised rows are in the file. Run the existing Cloud email test for the signed facts and detail body.
  `pnpm --filter @waitron/server exec vitest run src/daily-report-mail.test.ts src/cloud-email.test.ts`
- **Dashboard.** Add `dashboard-app.daily-report-download.test.ts` using the protected-destination and download cases as examples. Exercise a link click with an existing session and a signed-out click followed by normal sign-in.
  Use an account with only `report.view`. Assert the exact requested day even when the overview names another day, and one file even after a poll. Cover the Google return, an impossible date, a current refusal and a late response after the session changes. [Sign-in example](../../../apps/dashboard/src/dashboard-app.test.ts#L7205) [Download tests](../../../apps/dashboard/src/dashboard-app.tax-office-download.test.ts)
  `pnpm --filter @waitron/dashboard exec vitest run src/dashboard-app.daily-report-download.test.ts src/screens/dashboard-sales-screen.test.ts`

Estimate 130–190 new product lines plus about 110 lines moved out of the existing mail renderer and day reads, and 150–220 test lines. Reuse the existing email labels and sign-in methods.

Done when the dated link opens Sales and saves exactly one current full report for that date, and the link in a direct SMTP summary works from webmail with and without an active box session. Cloud email delivery of the link depends on D715.

Claude reviews the plan before the watcher clears the build. Bring material scope changes or growth beyond one and a half times the estimate back to the watcher. At branch finish, the sign-in and permission changes and the Cloud contract call for two Claude run-it reviewers.
