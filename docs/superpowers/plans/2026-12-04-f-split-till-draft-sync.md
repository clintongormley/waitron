# Move the till’s draft store and request helpers

PR 15 of [SPLIT-TILL-APP-REST](2026-12-02-f-split-till-app-rest.md) gives developers a file for the
editable table draft, a file for request deadlines and retries, and one place for draft-line
conversion and matching. `DraftSync` continues to run saves, reads and takeovers. This is a
mechanical move that preserves the current staff experience and every caller’s import path.
The owner’s 24 November request is quoted in `docs/backlog.md`. Lane F’s queue records the owner’s
1 December “go”, relayed by the watcher at 14:34 from waitron-4b.

At `43fbbe5b86`, `apps/till/src/state/draft-sync.ts` is 1,142 lines with a 1,250-line cap. These moves
shift about 167 lines and should bring it to roughly 990. Expect +190–215/−165–185 production
lines and zero test or support edits. Allow one hour to open the PR. PR #5044 also touches the
sync file. Compare its change against the moved ranges and follow the normal overlap checks.

- [ ] Move `DraftStore` and `SaveHold` to `apps/till/src/state/draft-store.ts`. Import them into
  `draft-sync.ts` and re-export them from there, with `SaveHold` a type export. Keep the existing
  method bodies. Refer to the owning sync in the `holdSaves` comment without a new import back.
- [ ] Move `TABLE_REQUEST_LIMIT_MS`, `limited`, `pause`, `settledWithin`, `SUBMIT_RETRIES`,
  `SUBMIT_RETRY_PAUSE_MS` and `resendUnanswered` to `apps/till/src/state/draft-request.ts`.
  Keep their implementations, comments and constants. Bring `isNetworkFailure` from `api/client.ts`
  and re-export each moved name from `draft-sync.ts`. Leave `DraftReadBounds` and `asRefusal` with
  `DraftSync`. Compare the send, pause, abort and session checks in source order before and after.
- [ ] Move `lineKey` and `sameLines` to the existing `apps/till/src/state/draft-lines.ts` and export
  both for the sync’s existing calls. Keep the key fields, ordering and decimal comparison as written.
  Leave saved-row ID assignment, store updates and notifications in their existing sync methods.
- [ ] From `apps/till`, run `pnpm exec vitest run src/state/draft-sync.test.ts
  src/state/draft-lines.test.ts src/state/draft-editing.test.ts src/state/draft-commands.test.ts
  src/state/working-order.test.ts src/state/write-answer.test.ts
  src/widgets/basket.draft-authority.test.ts --reporter=default` before and after. The sync suite
  checks unanswered requests, retry pauses, drop and takeover races, line identity and availability.
  Draft editing and commands exercise ownership and save holds. The basket checks the UI reacts
  when the store is locked. The write-answer suite exercises the shared deadlines through a caller.
- [ ] Remove the sync entry from `scripts/product-file-size-limits.json`. In a disposable checkout,
  the existing size guard must fail for the unextracted sync after removing that entry. On the
  candidate run `pnpm exec vitest run scripts/product-file-size.test.ts --reporter=default`,
  `pnpm --filter @waitron/till typecheck`, changed-file Prettier and `git diff --check`. If the
  formatted sync exceeds 1,000 lines, stop and give the watcher the count. Link this plan from
  `docs/backlog.md`. Use `finish-branch` with two run-it reads because the move includes the helpers
  coordinating overlapping requests. Land on green current-head CI.
