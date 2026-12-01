# A1730 spare join refusal plan

When the main box's list is full, the spare explains why its join ended and offers a way to make room and try again. The watcher assigned [membership trust (vi) and (vii)](../../backlog/replication-cloud.md#setup-replay-incomplete-adoption-and-membership-trust) to Lane D at 06:43 on 1 December 2026. Claude reviewed the plan and the watcher cleared the full-list change at 06:55 on 1 December 2026.

## Show the full-list refusal on the spare

- Start with a failing route test in `apps/server/src/box-join-person-api.test.ts`. With a signed join listed against a full chart, Check and Add as spare each return `mirror.membership_full` to the manager on their own request. Each join's next checked poll returns `ended` with reason `membership_full`. Keep the unreadable-chart test as a control for a refusal that leaves the request waiting.
- Reuse the ended reply in `box-join-requests.ts` and `box-join-api.ts`. Check now ends a still-waiting request when there is no room. A failed approval can end the request it was building before listing the spare. The reason is available through the existing checked poll, which carries no membership list. Keep the existing expiry and post-listing paths. `box-join-attempt.test.ts` checks that the spare keeps the reason and the known main-box address, including on a later state read. The existing ended state stops polling.
- In `apps/setup/src/api/client.ts`, `screens/connect-screen.ts` and `i18n/strings/start.ts`, reuse the ended screen and Start again. Say the main box has no room. Link to its Servers page to sign in. Explain both ways to make room: remove a box you no longer use and clear it from the list, or clear a box already removed. Start again asks the same main box for a new code. Keeping the main box's address in the spare's local ended state also lets the button and link work after a reload. `connect-screen.test.ts` checks the message, link and retry after loading the ended state with the held join handle. Add the next steps to the English and Spanish `apps/server/src/guide/*/servers.md` join guide.
- Keep the original refusal visible on the main box when its live list removes the request. Reuse `JOIN_ENDED` in `apps/dashboard/src/screens/servers-screen.ts` and update `i18n/codes.ts` to say the spare needs to start again after a place is cleared. `servers-screen.joins.test.ts` covers the manager's refusal and the closed request.

## Scope decisions

- Keep the existing removed-identity refusal. A normal join attempt draws a fresh identity in `box-join-attempt.ts` through `generateStandbyIdentity`.
- A1731 measures removal followed by promotion before the main box records the spare. The backlog names that sequence.

## Verification and size

- Run the changed test files, the unedited fiscal write-path and immutability tests, and the guide checks. Capture the full-list screen at phone and desktop widths in English and Spanish for Lane P. Remove only the backlog entries the completed work resolves. Two Claude run-it reviews and the required checks precede landing. Lane P reads the pictures and Lane D lands the change.
- Estimate 75 production lines added and 12 removed, including wording and the main box's dialog. Estimate 85 test lines added and 5 removed, with existing fixtures and no new test support. If the watcher clears additional scope, split the two parts if needed to fit the three-hour budget to an open pull request.
