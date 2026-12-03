# Wait for the Items bill refresh in the Back test

The existing Chromium case checks that a submitted Items preview stays intact and that Back shows the refreshed dishes. On #5093, it checked Back while the old two dishes were still visible. The same assertion failed on the unchanged branch base when the probe held the bill-line answer. Releasing the answer and observing revision 1 passed the original assertions.

- In `apps/till/src/till-app-current-bill-pay.test.ts`, in “keeps a submitted preview intact, then shows refreshed items when staff go Back,” keep the existing simulated live event and bill-line answer. Replace the eight timer turns with `expect.poll` waiting for `(el as unknown as { tabRevision: number }).tabRevision` to reach 1, using the test suite’s existing cast style for private component state. Keep the preview identity, dessert, refreshed line numbers and disabled Continue assertions.
- Keep the held answer in the disposable probe. Check that the fixed test times out when the answer is withheld and passes when it is released after a controlled delay. No new test case or product change. Expected test diff is one line replaced.
- Run `pnpm --filter @waitron/till exec vitest run src/till-app-current-bill-pay.test.ts --reporter=default`. Open the test-only fix PR, land on green, then rebase #5093 as directed by the watcher.
