# Clear Make now after a dish is voided in several steps (A1638 PR 3)

The Counter clears a Make now card once the whole quantity on it has been voided. The
watcher's 19:32 decision on 28 November names two remove-charge voids of one on a line of
two. Claude's final PR 2 review also identified the same symptom when staff keep the
charge for one part and remove the charge for the rest.

- [ ] In `apps/server/src/line-cancel-api.test.ts`, extend the real-route Make now tests with
  a zero-decimal measured line of two. Void one and check that the original card stays.
  Void the remaining one and expect the read to return its id. Cover both two remove-charge
  voids (the line disappears) and a keep-charge/remove-charge pair (the line remains, with
  its remaining quantity cancelled). Run the file and see the final read fail in each case.
- [ ] In `apps/server/src/working-order-removal.ts`, use the existing `cancelPortions` writer
  to record the removed thousandths on each partial remove-charge void of a fired dish.
  Record it in the existing write transaction, at the caller of `reduceLine` that is
  removing the charge. Splitting, moving and editing a held line do not write this quantity.
  The whole-void writer and the event's source bill supply the same evidence as in PR 2.
- [ ] In `apps/server/src/line-cancel-api.ts`, total visible `dish.cancelled` quantities by line
  using the existing indexed lookup. For a retained line, first require its existing service
  cancellation to cover its full remaining quantity, then add it to the visible removal total.
  For a removed line, count the visible removal total alone. Clear only when the total covers
  the card's quantity. Check the current bill of a retained line and the source bill of every
  removal event against the till's zones. Keep the existing split, move and missing-evidence
  cases. The request, schema, till and guide stay as in PR 2.
- [ ] Run `pnpm --filter @waitron/server exec vitest run src/line-cancel-api.test.ts src/order-portions.lifecycle.test.ts src/order-portions.adjustments.test.ts`.
  The new cumulative cases, the existing split guard and the removal and move assertions must pass.

Estimate 45–55 product lines and 50–65 test lines. The route test owns the combined behaviour.
