# A1735 Show when the main box ends a spare’s join

When a manager removes a spare awaiting its first copy, the spare’s setup page says that the main box ended the join. You can open the main box’s Servers page, clear the removed row if it is still listed, and prepare this spare to ask for a new code. A1731 (#4856) measured the missing notice. The watcher assigned its follow-up, A1735, at 08:52 on 1 December.

## Tell the spare from the signed membership list

- Extend `removes a joining spare before its row is recorded` in `apps/server/src/boot.joining-spare-answers.test.ts`. Read the spare’s `/api/box/status` after real Remove and expect `{ adoption: "ended", reason: "removed" }`. Run it first against the current waiting answer. Keep the pre-removal waiting control and both cash-sale assertions. Restart the spare while the main box is unreachable and assert the same ended answer.
- In `apps/server/src/spare-copy.ts` and `boot.ts`, ask the main box for the signed membership list from `/api/till` at most once every 30 seconds while waiting for the first copy. Use the existing box HTTP client, stored main-box address and venue certificate, with its request bounded and canceled on shutdown. Check between copy attempts so the notice and copy do not race. `/api/till` reads through the main box’s write queue, so reuse the one copy worker with this slower interval.
- Accept only a valid list signed by the pinned main-box key that explicitly marks this spare removed or cleared. Reuse membership verification and term-guarded storage so the notice survives a restart. `saveVerifiedMembership` takes trust anchors from `venue.db`’s node rows today. A spare awaiting its first copy needs its existing `node.db` pin for this one read. Keep other chart callers’ checks as they are. Derive the ended answer from the stored result and stop first-copy retries. Pin an invalid signature and an omitted spare in `spare-copy.test.ts`. Keep the existing successful-copy tests.

## Show the next step on the joining page

- In `apps/setup/src/api/client.ts`, `screens/done-screen.ts` and `i18n/strings/finish.ts`, recognize the ended reply explicitly and stop polling. Keep the existing status announcement and Servers link. Use A1730’s clear-row guidance where it applies. Test the client’s ended answer and the page’s wording, links and stopped polling. Run tests before implementation to see the missing notice fail.
- Recovery needs a watcher decision. The existing terminal reset refuses a production-stamped spare without an override. The browser’s incomplete-adoption reset refuses once `trading.env` exists. Prefer a local, explicitly confirmed recovery that checks the verified removal, the pending join and the absence of a local venue or staged first copy under the venue lock. Settle the mechanism and size before building it. Write the chosen steps into `apps/server/src/guide/{en,es}/servers.md` and remove the resolved `docs/backlog/replication-cloud.md` bullet when the full outcome works.

## Verify and land

Run the changed server and setup test files and guide checks. Capture the built screen at phone and desktop widths in English and Spanish, in both themes, for Lane P. Run two Claude reviews and land after Lane P and current-head CI clear the branch. Estimate 120 production lines and 105 test lines for detection and the notice, plus the chosen recovery. The existing refusal screen runs before adoption. Allow up to the lane’s three-hour limit to open the PR once recovery is settled.
