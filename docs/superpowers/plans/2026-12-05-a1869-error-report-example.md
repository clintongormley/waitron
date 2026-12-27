# A1869: show a real example of an automatic error report beside its switch

> 2026-12-26 · [A2478](../../backlog/alerts.md#decisions-and-deliberate-limits) supersedes the default described here. Automatic error reports start on.

**Ask (queue, watcher 2026-12-04 22:26):** the owner decided on 2026-11-08 13:48 (D609, recorded in
`~/waitron-campaign-g/archive/questions-to-2026-11-08.md`, "OWNER DECIDED automatic reports") that
"When the venue switches automatic reports on, show exactly which kinds of information are sent,
with a real example of a report, not placeholder values." The reason, the owner's words: "i think
we should show a preview so that the user knows what they're sending. they don't know that we
sanitise the data". #4025 (A1048) added the default-off switch (Setup's review screen and the
dashboard's System → Cloud services) and the sender, but no example.

**Outcome:** a person deciding whether to switch automatic error reports on, in Setup or in Cloud
services, sees the body of one report exactly as the box would send it.

## What a report holds today

`apps/server/src/cloud-error-reports.ts` builds each report body inline in `prepare()`:
`JSON.stringify({ code, source, version, time, count, logs: [] })` — an error code, the job or
device kind it came from, the release that recorded it, the latest time in milliseconds since
1970, how many times in that run, and an always-empty log list. Nothing else is sent.

## Design

1. **One builder.** Move that `JSON.stringify` into `errorReportBody(occurrence)` in the same file;
   `prepare()` calls it. Add `errorReportExample(now)`: `errorReportBody` over one fixed occurrence
   — code `route.dish_not_sent` (a real error incident, `apps/server/src/dish-not-sent-alert.ts`),
   source `device`, count `2`, time `now`, and the version the box stamps on its incidents
   (export `incidentRelease` from `packages/core/src/incidents.ts` and call it, so a beta build is
   treated as the sender treats it). With no such version there is no example (`undefined`). The
   sender skips incidents recorded without a release, but can still send a report it saved earlier
   or an incident stamped with an earlier release. Test-first: one incident fed through
   the sender and the example parse to the same keys with the same value types; the example's time
   is the `now` given; no release gives no example.
2. **Dashboard.** `GET /management-api/cloud/status` returns `errorReportExample` beside
   `errorReportsEnabled` when it returns that and there is an example; the
   `CloudConnectionStatus` type gains the field, and the card's status merge at
   `cloud-services-screen.ts:492` keeps it as it keeps `errorReportsEnabled`. The card shows,
   below the help text, "Example report" and the body pretty-printed
   (`JSON.stringify(JSON.parse(body), null, 2)`) in a `wt-text-preview`, as `wt-report-dialog`
   shows its preview, wrapping at phone width. Shown whether reporting is on or off. With no
   example: one line, "There is no example report for this version of Waitron."
3. **Setup.** Both answerers of `GET /setup-api/status` (`setup-api.ts:154`,
   `first-setup-entry.ts:251`) add `errorReportExample` when there is one; `SetupStatus` gains it,
   `setup-app.ts` keeps it where it reads the status (both reads) and passes it to the review
   screen, which shows the same label, as a help line rather than a heading because the group has
   no heading of its own, and block (or the same one-line note) under the checkbox's detail, only
   where the checkbox shows (prepare and live). Whole-shape `toEqual` checks of the
   status (`setup-api.test.ts`, `boot.test.ts`, the first-setup tests) gain the key with
   `expect.any(String)` or none where the run has no release; no existing value changes.
4. **Words.** Two new strings per app ("Example report", the no-example note) in every language
   that app has (dashboard English and Spanish; setup English, Spanish and Catalan).
5. **Guides.** `apps/server/src/guide/{en,es}/servers.md` and `data-protection.md` describe what is
   sent; add one sentence that Cloud services and Setup show an example, and check the wording they
   already give still matches the body.
6. **One shared block (review fix):** `wt-text-preview` in `@waitron/ui` draws the labelled,
   focusable, wrapping block; `wt-report-dialog`'s two previews, the dashboard card and Setup's
   review use it, and `scripts/shared-ui-users.test.ts` refuses a new literal `<pre` with
   `role="region"` elsewhere.

## Not in scope

Cloud's list of sent reports (lane J, D694); the box's own list of sent reports.

## Checks

Focused: `apps/server` `cloud-error-reports.test.ts`, `cloud-api.test.ts`, `setup-api.test.ts`,
`boot.test.ts`, the first-setup tests; `packages/core` `incidents.test.ts`;
dashboard `cloud-services-screen.test.ts`; setup `review-screen.test.ts`; guide tests
(`guide-content.test.ts`); the box-word guards for both apps. Pictures: Cloud services card and
Setup review, light and dark, English and Spanish, phone width (320/390) and desk.

**Size (after the fresh plan read):** about 180–220 lines with tests, strings and guides, over the
queue's ~150: the extra is plumbing the setup status through two routes and the whole-shape status
tests. No migration, no fiscal path, no new idea.
