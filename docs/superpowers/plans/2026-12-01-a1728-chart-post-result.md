# Distinguish a refused chart from one the old box already holds

The new main box currently logs the same warning for both replies. The finish line is a distinct answer for a verified repeat, so the log tells an operator whether the old box held the chart or refused it. The watcher assigned [the spare's wait-loop backlog entry](../../backlog/replication-cloud.md#bundle-the-spares-wait-loop-back-off-reasons-stop-signals) on 1 December at 05:55 in Lane D's `queue.md` and `questions.md`, with “Plan first, with the answer's shape for me to rule on.”

## Reply for the watcher to rule on

`boot.ts` starts `postChartToSource` after switch-on. The post makes one bounded attempt per eligible start in `handover-activation.ts`. No wait loop consumes its reply. The earlier mirror duty in `handover-destination-duty.ts` handles copying and acceptance. Every reply below finishes the attempt and lets startup carry on. A future eligible start can make its usual post.

Recommend keeping the existing meaning of `accepted` and adding a reason only for the repeat:

| HTTP 200 reply from `POST /api/node/membership` | Sender action |
| --- | --- |
| `{ "accepted": true }` | Log `chart_posted` at info when the old box saves a newer chart. |
| `{ "accepted": false, "reason": "already_held" }` | Log `chart_already_held`. Use info when the chart names this box as main and warn otherwise. The reply acknowledges the chart, and the receiver's trading state is outside the reply. |
| `{ "accepted": false }` | Keep `chart_not_accepted` at warning. Older boxes also send this reply to a repeat. Treat an unknown reason as this reply. |

Claude proposed returning `accepted: true` for a verified repeat. That keeps the boolean shape and turns the repeat into the existing info log, with no way to tell whether this request wrote the chart. A wording-only change could explain both possibilities in the warning, while leaving the sender unable to tell them apart. The till reads only the status (`server-router.ts`, `#handChart`).

## Build and verify the recommended reply after clearance

1. In `apps/server/src/node-membership-api.test.ts`, extend the held fencing-chart retry case to expect `already_held` and keep its second stepdown assertion. The older chart, different chart at the same term and unknown signer still get the generic reply. Run the file and observe the repeat fail on the missing reason.
2. In `apps/server/src/node-membership-api.ts`, use the verdict and held chart returned together by `saveVerifiedMembership`. Add the reason only for `not_newer` and matching canonical forms of the full signed documents, reusing `canonicalize` from `@waitron/membership`. Changed signatures or endorsements and charts that fail verification now, such as a self-retirement chart whose signer the held chart removes, get the generic reply. Use the same reply on both existing return paths after any required stepdown. Keep the startup peer-check contract as it is. The caller learns only whether the receiver holds the exact chart it sent. Update the route comment to state that.
3. In `apps/server/src/handover-chart-post.test.ts`, update the later-start case to expect the info event on its second pinned-TLS post to the restricted box. Run it before changing the sender and observe the old warning. Keep the warning when the old box already holds its own chart, and assert the distinct event in that case. Keep the unknown-signer and network cases. In `apps/server/src/handover-activation.ts`, read the new reason only on a 200 reply with `accepted: false`; use `servingPrimaryNodeId` for the log level. Keep the deadline, cancellation and diagnostics for non-200, unreadable and network responses.
4. Run `pnpm --filter @waitron/server exec vitest run src/node-membership-api.test.ts src/handover-chart-post.test.ts src/boot.handover-destination.test.ts`. Remove the finished bundle from `docs/backlog/replication-cloud.md` and both links in `docs/backlog.md`. Add a dated note at A1018's route inventory and Task 3.3 to identify the new reply and preserve the original decision. The separate backlog entry about different charts at the same term remains open.

Expect about 35 production lines and 25 test lines changed across the two route and sender files and their tests. The scope is the reply and its log. Two Claude run-it reviews before CI and Lane D landing.
