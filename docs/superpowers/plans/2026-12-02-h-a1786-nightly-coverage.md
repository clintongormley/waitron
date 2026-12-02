# A1786 Nightly coverage repair

Restore the Dashboard, Server and Till coverage floors with tests that catch errors staff or managers could see. The 2 December run 46794740946 failed after the tests had run. Comparing its file tables with the passing 29 November run 46215159722 showed decreases in language screens, refund planning and daily-report mail, and Till flows including Counter and bill discounts. The failing run's downloaded reports reproduce the three failures with the existing merge commands. At that commit the shortfalls are five Dashboard branches, 18 Server statements and 25 Till statements.

## Dashboard

Extend `apps/dashboard/src/screens/content-languages-screen.test.ts` and `apps/dashboard/src/screens/venue-languages-panel.test.ts`. Check that the Translations link follows the app on an ordinary click and keeps browser handling for an open-in-new-tab gesture. Check that the Venue languages card offers Retry after a failed read and shows saved languages after the retry. Reuse the mounted screens, request fakes and history spies.

## Server

Extend `apps/server/src/give-back-api.test.ts` and `apps/server/src/give-back.test.ts`. Check that the preview names an invalid portion count or allocation field and leaves the sale intact. Check refusal of a counted return for a dish that can no longer be returned or a value above the selected dishes' value. Reuse the real venue database and existing sale fixtures. In `apps/server/src/daily-report-mail.test.ts`, reuse the mail pass and check that a day's paid sales and outside payments appear with their own amounts and successful refunds in the email and Cloud report facts.

## Till

Extend `apps/till/src/till-app-device-zones.test.ts` to check that browser history reopens a permitted Counter zone on a phone and returns to Floor for a zone that is no longer offered. In `apps/till/src/state/bill-discounts-controller.test.ts`, check that Remove asks again on a newer bill without reusing the PIN, then shows the outcome for a successful retry and a fresh refusal. In `apps/till/src/till-app-deferred-close.test.ts`, check that a failed draft save keeps the bill open and sends no deferred close, and that recovery can close it once after the draft is saved. Reuse the current Till fixtures and deferred responses.

## Verification and size

Measure Dashboard first. Run the changed files and prove the added assertions fail when their production behavior is removed in a disposable copy. Run each affected package's coverage for this failure, one package at a time, and record the actual totals. Run the unedited fiscal and menu-publish/refresh checks named in Lane H's queue. Use the normal hook, a Claude run-it review and current-head PR CI. After landing, run `gh workflow run ci.yml --ref main` and check all three coverage merge jobs in that full run.

Expect about 250 added test lines and zero production lines. Keep coverage configuration and exclusions intact. Stop adding cases when the floor is verified. Bring any remaining gap that lacks a useful behavioral check to the watcher with its file and lines.
