# A1735 Show when the main box ends a spare’s join

When a manager removes a spare awaiting its first copy, the spare’s setup page says that the main box ended the join. You can open the main box’s Servers page, clear the removed row if it is still listed, and reset this spare locally to get a new join code. The watcher assigned this follow-up to A1731 (#4856) at 08:52 on 1 December.

## Tell the spare from the signed membership list

- Extend the existing two-box case `removes a joining spare before its row is recorded` in `apps/server/src/boot.joining-spare-answers.test.ts`. Read the spare’s `/api/box/status` after the main box’s real Remove. Expect `{ adoption: "ended", reason: "removed" }` within the first-copy loop’s retry window. First run it against the current waiting answer. Keep the pre-removal waiting control and both cash-sale assertions.
- In `apps/server/src/spare-copy.ts` and `boot.ts`, use the joining spare’s stored main-box address, venue certificate and pinned signing key. Ask for the main box’s signed membership list using the existing box HTTP client. `/api/till` already returns that list. Check the list on the spare’s first-copy retry timer with a bounded request, independently of browser tabs. Accept removal only when the pinned main box signed a valid list that explicitly marks this spare removed or cleared. Absence, a bad signature and an unreachable main box leave the copy waiting. Report the terminal state through `mountLatchBoxStatus`. Keep the result confined to the joining mode and hold the existing join files for local recovery. Pin the ignored unsigned or wrongly signed claim in `spare-copy.test.ts` and keep the existing successful-copy tests.

## Show the next step on the joining page

- In `apps/setup/src/api/client.ts`, `screens/done-screen.ts` and `i18n/strings/finish.ts`, recognize the ended reply and stop polling. Keep the existing status announcement and Servers link. Use A1730’s clear-row guidance where it applies. Point to instructions for resetting only this spare and asking for a fresh code in `apps/server/src/guide/{en,es}/servers.md`. The existing browser **Start again** is for a request before adoption and the setup wipe refuses after `trading.env` exists. Use the existing confirmed terminal reset documented in `deploy/README.md#resetting-a-box`. Adding a browser wipe would require separate authorization and data checks.
- Extend the existing setup tests for the client and joining done screen. First show that a terminal reply appears as waiting today. Then check the removal wording, Servers link, local recovery instructions and stopped polling. Remove the resolved bullet from `docs/backlog/replication-cloud.md`.

## Verify and land

Run the changed server and setup test files and guide checks. Capture the built screen at phone and desktop widths in English and Spanish, in both themes, for Lane P. Run two Claude reviews and land after Lane P and current-head CI clear the branch. Estimate 110 production lines and 90 test lines, plus the two guide paragraphs. The one-hour target assumes A1730’s state can be reused. This screen runs after adoption, so allow up to the lane’s three-hour limit to open the PR.
