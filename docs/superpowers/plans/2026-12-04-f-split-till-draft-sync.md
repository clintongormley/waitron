# Move the till’s draft store and request helpers

PR 15 of [SPLIT-TILL-APP-REST](2026-12-02-f-split-till-app-rest.md) gives you a file for the editable
table draft, a file for request deadlines and retries, and one place for draft-line conversion
and matching. `DraftSync` continues to run saves, reads and takeovers. Keep existing import paths
through re-exports to avoid editing callers in this slice. The owner’s 24 November request is
quoted in `docs/backlog.md`. Lane F’s queue records the owner’s 1 December “go”, relayed by the
watcher at 14:34 from waitron-4b.

At `43fbbe5b86`, `apps/till/src/state/draft-sync.ts` is 1,142 lines with a 1,250-line cap. The three
moves cover about 180 lines including separators and leave an estimated 975–985 lines after adding
imports and re-exports. Expect +195–220/−175–195 production lines and zero test or support edits.
Allow one hour to open the PR. PR #5044 adds 15 lines to `DraftRefused` and `asRefusal`; keep both
hunks in `draft-sync.ts` if it lands first. Either PR can land first. Check the combined formatted
count before opening the PR if #5044 is still open, and stop for the watcher if it exceeds 1,000.

- [ ] Move `DraftStore` and `SaveHold` to `apps/till/src/state/draft-store.ts`. Import and re-export
  both from `draft-sync.ts`, with `SaveHold` a type export. Keep the methods as written. Refer to
  the owning sync in the `holdSaves` comment without an import back.
- [ ] Move `TABLE_REQUEST_LIMIT_MS`, `DraftReadBounds`, `limited`, `pause`, `settledWithin`,
  `SUBMIT_RETRIES`, `SUBMIT_RETRY_PAUSE_MS` and `resendUnanswered` to
  `apps/till/src/state/draft-request.ts`. Keep their implementations, comments and constants. Bring
  `isNetworkFailure` from `api/client.ts`. Re-export each moved name from `draft-sync.ts`, with
  `DraftReadBounds` a type export. Leave `DraftRefused` and `asRefusal` with the sync.
- [ ] Move `lineKey` and `sameLines` to the existing `apps/till/src/state/draft-lines.ts` and export
  both for the sync’s existing calls. Describe `lineKey` as the key for matching saved rows.
  Keep the key fields, ordering and decimal comparison as written. Leave saved-row ID assignment,
  store updates and notifications in their existing sync methods.
- [ ] Before and after, run `pnpm exec vitest run` from `apps/till` with `src/state/draft-sync.test.ts`,
  `src/state/draft-commands.test.ts`, `src/state/draft-editing.test.ts`, `src/state/draft-lines.test.ts`,
  `src/state/draft-place.test.ts`, `src/state/working-order.test.ts`, `src/state/write-answer.test.ts`,
  `src/widgets/basket.draft-authority.test.ts` and `src/till-app-settlement-documents.test.ts`, with
  `--reporter=default`. These cover save deadlines and retries, saved-row reuse, placement, editing
  and availability, the shared request deadline, and the bounded sign-out wait.
- [ ] Remove the sync entry from `scripts/product-file-size-limits.json`. If #4983 conflicts in that
  file, take main’s copy and remove only the sync entry. Stage the changed files, then use
  `git diff --cached --color-moved=dimmed-zebra --color-moved-ws=allow-indentation-change` to compare
  all three moves. Run `pnpm exec vitest run scripts/product-file-size.test.ts --reporter=default`,
  `pnpm --filter @waitron/till typecheck`, changed-file Prettier and `git diff --check`. Confirm
  the formatted sync is at most 1,000 lines. Link this plan from `docs/backlog.md`. Use the normal
  `finish-branch` review for the mechanical move, then land on green current-head CI.

Claude reviewed the plan. The watcher cleared this revision on 4 December 2026 at 09:21,
recorded in Lane F’s `questions.md`, including the overlap checks and one run-it review.
