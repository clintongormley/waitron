# Share the Dashboard’s monthly invoice file refresh (A1794)

Inspectors still get the notice when their monthly invoice file is ready, including when the live
stream is unavailable. Use the existing `TickingClock` for the ten-second fallback in
`apps/dashboard/src/dashboard-app.ts`. This covers the Dashboard shell named in
[A1794 item 8](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide).
Other polls and arrow keys have their own slices.

- [ ] In `scripts/shared-display-clocks.test.ts`, remove the Dashboard shell’s allowance from the
  existing literal `setInterval` count. Run `pnpm exec vitest run scripts/shared-display-clocks.test.ts`
  and check that the Dashboard timer case fails with `dashboard-app.ts` in the received map. The
  check reads source text and can match comments or strings. Aliases and recurring timeouts escape it.
- [ ] Give the shell a ten-second `TickingClock` with `startOnConnect: false`. Its `onTick` keeps
  the existing check for a disconnected stream and invalidates `tax_office_download` through
  `LiveData`. Start on `building` in `#setTaxOfficeFile` and stop on every other snapshot, including
  the cleared session state. Remove the shell’s timer cleanup. The clock stops on detach. After
  reattachment, the next building snapshot starts the fast poll. Keep the existing passive query,
  minute fallback, permissions, notifications, file handling, layout and wording.
- [ ] Rerun the guard and `pnpm --filter @waitron/dashboard exec vitest run
  src/dashboard-app.tax-office-download.test.ts`. Keep its existing assertions for a passive first
  read, a request before the first answer, the 9,999/10,000 ms boundary, stopping when ready, a live
  stream and a session without `invoice.inspect`. Reuse `packages/ui/src/ticking-clock.test.ts` for
  detach and repeated starts. In a worktree under `mktemp -d`, reintroduce a direct interval and
  verify the guard rejects it. Restore the interval change, remove the stop at a terminal snapshot,
  and verify the existing ready case fails. Remove that worktree and scratch folder by exact path.
- [ ] Run Dashboard typecheck. Separately run the lane’s four unchanged gates,
  `write-path.e2e.test.ts`, `inmutabilidad.test.ts`, `till-api.sell-published.test.ts` and
  `till-app-menu-refresh.test.ts`. Keep A1794 open in `docs/backlog.md` for the other polls and arrow
  keys. Sign off and finish the PR within three working hours of starting the build.

Expect about 12 production lines added and 12 removed, one guard line removed and no new test cases.
