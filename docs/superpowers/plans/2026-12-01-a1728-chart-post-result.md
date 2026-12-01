# Distinguish a refused chart from one the old box already holds

The new main box currently logs the same warning for both replies. The finish line is a distinct answer for a verified repeat, so the log tells an operator whether the old box held the chart or refused it. The watcher assigned [the spare's wait-loop backlog entry](../../backlog/replication-cloud.md#bundle-the-spares-wait-loop-back-off-reasons-stop-signals) on 1 December at 05:55 in Lane D's `queue.md` and `questions.md`, with “Plan first, with the answer's shape for me to rule on.”

## Reply cleared by the watcher

`boot.ts` starts `postChartToSource` after switch-on. The post makes one bounded attempt per eligible start in `handover-activation.ts`. No wait loop consumes its reply. The earlier mirror duty in `handover-destination-duty.ts` handles copying and acceptance. Every reply below finishes the attempt and lets startup carry on. A future eligible start can make its usual post.

Claude recommended keeping the boolean. The watcher cleared this shape in Lane D's `questions.md` at 06:05 on 1 December. A verified repeat answers `accepted: true`, meaning the receiver holds this chart. The reply acknowledges the chart it was sent.

| HTTP 200 reply from `POST /api/node/membership` | Sender action |
| --- | --- |
| `{ "accepted": true }` | Log `chart_posted` at info for a new save or a verified repeat. If the chart names a different main box or has none, keep a warning that names the mismatch. |
| `{ "accepted": false }` | Keep `chart_not_accepted` at warning. An older receiver may also send this reply to a repeat. |

The till reads only the HTTP status (`server-router.ts`, `#handChart`).

## Build and verify the reply

1. In `apps/server/src/node-membership-api.test.ts`, expect `accepted: true` for the repeat with its object keys reordered and keep the second stepdown assertion. The older chart, different chart at the same term and unknown signer still get `accepted: false`. Run the file and observe the repeat fail on the boolean.
2. In `apps/server/src/node-membership-api.ts`, use the verdict and held chart returned together by `saveVerifiedMembership`. A `not_newer` verdict counts as accepted only when the full signed documents match using `canonicalize` from `@waitron/membership`. Changed signatures or endorsements and charts that fail verification now, such as a self-retirement chart whose signer the held chart removes, get `accepted: false`. Return the same boolean on both existing paths after any required stepdown. Keep the startup peer-check contract as it is.
3. In `apps/server/src/handover-chart-post.test.ts`, expect the info event on the second pinned-TLS post and a distinct warning when the old box confirms it holds its own chart. Keep the unknown-signer refusal. The cases await the end of the post and count requests, covering all three replies without another post in the same start. In `apps/server/src/handover-activation.ts`, branch on `servingPrimaryNodeId` for the mismatch warning. Keep existing deadline, cancellation and failure handling.
4. Run `pnpm --filter @waitron/server exec vitest run src/node-membership-api.test.ts src/handover-chart-post.test.ts src/boot.handover-destination.test.ts`. Remove the finished bundle from `docs/backlog/replication-cloud.md` and both links in `docs/backlog.md`. Add a dated note at A1018's route inventory and Task 3.3 to identify the new reply and preserve the original decision. The separate backlog entry about different charts at the same term remains open.

Expect about 35 production lines and 25 test lines changed across the two route and sender files and their tests. The scope is the reply and its log. Two Claude run-it reviews before CI and Lane D landing.
