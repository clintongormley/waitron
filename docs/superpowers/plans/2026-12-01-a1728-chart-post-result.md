# Distinguish a refused chart from one the old box already holds

After takeover, the new main box can log a repeat of the same signed membership chart as complete and still warn when the old box refuses a chart. The watcher assigned [the spare's wait-loop backlog entry](../../backlog/replication-cloud.md#bundle-the-spares-wait-loop-back-off-reasons-stop-signals) on 1 December at 05:55 in Lane D's `queue.md` and `questions.md`, with “Plan first, with the answer's shape for me to rule on.”

## Proposed reply and action

`boot.ts` starts `postChartToSource` in the background after switch-on. It makes one bounded attempt per eligible start in `handover-activation.ts`. The spare's earlier copy and acceptance waits are in `handover-destination-duty.ts`. The recommendation keeps the post independent of both startup and those waits.

| HTTP 200 reply from `POST /api/node/membership` | Sender action |
| --- | --- |
| `{ "accepted": true }` | Log `chart_posted` at info and finish the attempt. |
| `{ "accepted": false, "reason": "already_held" }` | Log `chart_already_held` at info and finish the attempt. |
| `{ "accepted": false }` | Keep `chart_not_accepted` at warning and finish the attempt. An older box may also give this reply to a repeat. |

Non-200 replies, unreadable bodies and network failures keep their existing diagnostics. Every outcome lets the start carry on. A future eligible start can make its usual post. The till sends only the chart and uses the HTTP status (`server-router.ts`, `#handChart`), so the extra field needs no till change.

## Build and verify

1. In `apps/server/src/node-membership-api.test.ts`, extend the held fencing-chart retry case to expect `already_held` along with the existing second stepdown assertion. The older chart, different chart at the same term and unknown signer must still get the generic reply. Run the file and observe the repeat fail on the missing reason.
2. In `apps/server/src/node-membership-api.ts`, use the verdict and held chart returned together by `saveVerifiedMembership`. Add the reason only for `not_newer` and a deep match of the verified signed document to the held document, ignoring object key order. Preserve the existing stepdown path before returning the reply. The receiver gives no verifier reason, current term or chart. Keep `saveVerifiedMembership` and the separate startup peer-check contract as they are.
3. In `apps/server/src/handover-chart-post.test.ts`, update the real pinned-TLS test for a later start to expect the info event on the second post. Run it before changing the sender and observe the old warning. Update the case where the old box holds the same chart before the first post, too. Keep the unknown-signer and network cases. In `apps/server/src/handover-activation.ts`, read the new reason only on a 200 reply with `accepted: false`. Keep the existing request, deadline and cancellation.
4. Run `pnpm --filter @waitron/server exec vitest run src/node-membership-api.test.ts src/handover-chart-post.test.ts src/boot.handover-destination.test.ts`. Remove the finished bundle from `docs/backlog/replication-cloud.md` and both links in `docs/backlog.md`. Record the new reply beside A1018's historical boolean contract with a dated pointer. The existing different-chart-at-the-same-term backlog entry stays open.

Expect about 30 production lines and 20 test lines changed across the two route and sender files and their tests. No retry loop, new stored state, trust changes, or change to when a box can sell or file. Two Claude run-it reviews before CI and Lane D landing.
