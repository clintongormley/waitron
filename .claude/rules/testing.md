---
paths:
  - "**/*.test.ts"
  - "**/*.test.mjs"
  - "**/testing/**"
  - "**/vitest*.config.ts"
  - "**/test/**"
  - "bench/**"
  - "scripts/vitest-*.mjs"
  - "scripts/run-with-deadline*.mjs"
  - "scripts/reap-testcontainers*.mjs"
  - "scripts/setup-litestream*.mjs"
  - "scripts/setup-s3-test-server*.mjs"
  - "docs/developers/testing-guide.md"
---

# Rules for tests

The root `CLAUDE.md`'s rules still apply. Paths below are written from the repository root; links
are relative to this file.

## From §2: The gate

- **Moving harness code out of a `.test.ts` and into `src/testing/` can put it under coverage and
  mutation**, depending on the package's coverage settings and Stryker `mutate` list.
- **Stryker runs a mutation-tested package's tests in a copy of that package, so a test that
  reaches a file outside its package by a relative path finds nothing there, and the mutation run
  fails before it mutates anything.** Cost: six shards of the 2026-11-29 nightly mutation-ui run
  failed, each with 25 "A network error occurred." failures in `wt-course-heading.test.ts`. Guard:
  `scripts/ui-test-assets-inside-package.test.ts`, weaker than its name: ui and ui-core only,
  string-literal paths in `.ts` files only.
  [Receipt and limits](../../docs/developers/testing-guide.md#a-mutation-tested-packages-tests-reach-only-files-inside-it).

## From §4: Testing

- **One target.** A suite that needs a database gets a REAL one: `useVenueDb`. Guard:
  `scripts/venue-db-helper.test.ts`, weaker than its name.
- **Don't own a database in a suite — let `useVenueDb` own it.** Raw `beforeAll`/`afterAll` only
  when the suite legitimately builds its own resource, and then guarded. Guard:
  `scripts/guarded-teardowns.test.ts`.
- **Server tests send the till's person header through `apps/server/src/testing/tab-person-setup.ts`;
  a test of a request naming nobody leaves its session alone.** Nothing guards it.
  [Detail](../../docs/developers/testing-guide.md#server-tests-send-the-tills-person-header-through-one-setup-file).
- **A server test that acts as a till on a live box (`WAITRON_ENV=production` with no saved mode
  counts) also sends the mode header, `x-waitron-venue-mode: live`**, or its signed-in request is
  refused `session.venue_changed`. Nothing guards it.
- **Synchronous `node:sqlite` tests need a real timer turn for the venue watchdog; `useVenueDb`
  yields after each test.** Guards: `packages/db/src/testing/venue-db.test.ts` and
  `packages/store/src/venue-liveness.test.ts`, weaker than the rule.
- **No test suite under `packages/` or `apps/` starts a container; the rigs under `bench/` do.**
  **`TESTCONTAINERS_RYUK_DISABLED=true` is required locally**, and with it off an INTERRUPTED run
  leaks containers; `pnpm reap` removes them by label and age — but not every rig stamps the label.
  Never a blanket `docker volume prune`, and `docker volume inspect` before any
  manual `rm`.
- **Install pinned Litestream and versitygw before stream loop/pause tests:**
  `node scripts/setup-litestream.mjs && node scripts/setup-s3-test-server.mjs`. Missing binaries
  skip locally and fail CI. Guard: `scripts/ci-workflow.test.mjs`, weaker than its name: text reads
  accept commented or disabled setup.
- **Full-disk tests use a small real filesystem:** macOS makes one with `hdiutil`; Linux
  needs `WAITRON_FULL_DISK_ROOT`, holding one small filesystem per test file, otherwise skips locally and fails CI. Guard:
  `scripts/ci-workflow.test.mjs`, weaker than its name: reads workflow text.
  [Separate filesystems and variables](../../docs/developers/testing-guide.md#root-receipts-moved-on-2026-10-31).
- **A browser Vitest config sets `locators: { exact: false }`**, because Vitest 5 matches a
  locator's whole text by default. Nothing guards it.
- **A container port-binding timeout needs Docker state as well as the container's own logs.** Save
  `docker inspect`'s `HostConfig.PortBindings` and `NetworkSettings.Ports` before removing the
  container.
- **A test that starts the server in its own process writes to the venue database only before
  `startServer` or after `close()`**. Guard: `apps/server/src/boot.backup-network.test.ts`'s
  `beforeServerStarts`, weaker than the rule — it covers the file's two write helpers only. Receipt:
  [testing-guide.md](../../docs/developers/testing-guide.md#a-test-that-runs-the-server-in-its-own-process-writes-to-the-database-only-while-the-server-is-down).
- **A test of an exact cutoff calculated by subtracting steady-clock readings pins them to whole
  milliseconds.** Rounding made a printer report disappear at the inclusive Pair limit. Nothing
  guards it. [Receipt](../../docs/developers/testing-guide.md#exact-elapsed-cutoffs-use-whole-milliseconds).
- **When recording coverage can push a heavy calculation past its test's time limit, skip only the
  time check while coverage is recorded, as `checkOrdinaryTiming`
  (`packages/shared/src/set-menu-fit.fixtures.ts`) does, or count the work.** Cost: the nightlies of
  25 November and 17 December 2026 failed on shared's set-menu limits. Nothing guards it.
  [Receipt](../../docs/developers/ci-and-gates.md#shareds-set-menu-time-limits-are-checked-only-without-coverage).
- **A test child process that freezes `Date` freezes `performance.now` with it**. Guard: the
  one-time 1.1-second holds in the hour test children, weaker than the rule: those children only.
  [Receipt and paths](../../docs/developers/testing-guide.md#root-receipts-moved-on-2026-10-31).
- **A process-started HTTP or landing fixture, and its matching in-process fixture, keeps a
  retained socket (`retainHttpListener`); `freePorts(n)` is only for a test that needs released
  configured ports, keeping its origin, refusal and listener-release checks; no `apps/server` suite
  draws such a port by binding port 0 and releasing it.** Guard: `apps/server/src/testing/retained-http-listener.test.ts`,
  weaker than the rule: the helper only, not which fixture uses which.
  [Detail](../../docs/developers/testing-guide.md#keep-a-process-fixtures-socket-bound-through-handoff).
- **With `useVenueDb({ resetPerTest: false })`, a row found by a drawn port must be checked as
  this test's own row.** Guard: `apps/server/src/print-agent-e2e.test.ts`'s `portsNoPrinterNames` and
  pre-discovery check, weaker than the rule: this file only.
- **A suite that sends a room's revision to a today's-floor write route pins the API's clock at its
  own fixed time and seeds at that time**. Nothing guards it. Receipt:
  [testing-guide.md](../../docs/developers/testing-guide.md#a-floor-test-pins-the-till-apis-clock-away-from-the-day-change).
- **A diagnostic pauses a browser test page only after its file has been silent for 60 seconds
  beyond its running cases' time limits and the project's hook time limit, and cancels a pause left
  waiting**: a `page.viewport` call hung (A1307). Guard: `scripts/vitest-file-progress.test.mjs`,
  weaker than its name: this reporter only, fake pages, not Chromium. Receipt:
  [ci-and-gates.md](../../docs/developers/ci-and-gates.md#a-browser-file-silent-past-its-time-limits-gets-a-stack-sample).
- **On Vitest 5.1.2 a project's own `maxWorkers` wins, and the outer config's is only the fallback**.
  **A cap that must apply to every project still belongs on the outer config.** Guard:
  `scripts/fiscal-test-budget.test.ts`, weaker than its name — it pins one arrangement, not how
  Vitest resolves the limit.
- **A package that pins one worker inside one of several projects numbers its `groupOrder`s from 1,
  never 0**. Guard: `scripts/bookings-test-budget.test.ts` — which pins bookings alone.
- **A test's timeout must exceed the SUM of its waits plus untimed work.** Guard:
  `scripts/spawn-timeout-budget.test.ts`, weaker than its name.
- **A `spawnSync` timeout must clear the child's own worst case, retries included.**
  Cut the wait (`WAITRON_TEST_HEALTH_DELAY`), not retries. Nothing guards this generally.
- **Stop a finished command's leftover workers on `exit`, not on its output pipes' `close`;
  bound pipe draining too.** Guard: `scripts/run-with-deadline.test.mjs`. Cost and receipt:
  [ci-and-gates.md](../../docs/developers/ci-and-gates.md#a-browser-shard-reports-before-its-job-limit).
- **A `spawnSync` timeout leaves the script's children running; keep each run's files apart.**
  Guard: the leftover-call case in `scripts/ci-workflow.test.mjs`, weaker than the rule: one script only;
  no general guard.
- **A suite's executable stubs are built ONCE per file, not once per test** — move what each case
  varies into environment variables the stub reads. It pays only on macOS and only where the stubs
  are a large share of the runtime — measure first.
- **A test shelling out to git clears `GIT_DIR` and its family.** Run it once under `GIT_DIR`
  before trusting it.
- **A test that changes the screen's global language restores it before the next case.** Receipt:
  [testing-guide.md](../../docs/developers/testing-guide.md#restore-the-screen-language-after-a-test).
- **Browser passkey tests stub `navigator.credentials`, keeping the WebAuthn library real.**
- **Browser recovery tests read the native control inside a shared component**, not only its host
  property.
- **A browser test using fake timers must advance an awaited animation frame or restore real timers
  first**, or it stalls on its own paused `requestAnimationFrame`.
  In `packages/ui` and `packages/ui-core`, restore the clock before the [mutation setup hook](../../docs/developers/testing-guide.md#a-browser-test-using-fake-timers-must-advance-an-awaited-animation-frame-or-restore-real-timers-first). `onTestFinished` runs later.
- **A test that pins `Date` while it waits on real I/O and asserts an exact time pins it with
  `vi.setSystemTime` alone, never under `vi.useFakeTimers`: there `expect.poll` moves the pinned
  instant on by its interval (50 ms by default) after each failed attempt, and `vi.waitFor` at every
  check, the first included.** Cost: a CI shard read a backup deadline 50 ms late. Nothing guards it.
  [Receipt](../../docs/developers/testing-guide.md#poll-real-io-without-advancing-a-frozen-date).
- **When a click starts a timer and you test its exact cutoff with fake time, use the button's
  own `.click()` if you only need the click.** On Vitest 5.1.2 a locator's `.click()` and
  `userEvent.click` can both move the fake clock while they wait. Cost: a guest menu test failed in
  CI on #7510, which had not touched it. Nothing guards it.
  [Receipt](../../docs/developers/testing-guide.md#clicks-and-fake-time).
- **For a dialog's `wt-close` effects, wait for that event or the screen's resulting close event.**
  Neither `vi.waitFor`'s second nor `open=false` proves it. Nothing guards it.
- **A test that reads a menu, sheet or window while it slides away first sets
  `--wt-duration-move` to `9s` on it; a test of what is left afterwards waits until it has gone.** At
  the normal 150 ms a slow machine reads it already gone. Cost: after #5935, four menu tests and
  one device sheet test raced the slide. Nothing guards it.
- **A test that presses something inside a menu, sheet or window that slides in first waits for it
  to stop: `slidIn(...)` from `packages/ui/src/test-helpers.ts`, behind `framesRun()` in a helper
  that tests with fake timers also use.** Otherwise the button can move between the press and the
  release, and the press is lost. Cost: #6727 and A2383. Nothing guards it.
- **Observe navigation with spies on `history.pushState`/`replaceState`, never `history.length`.**
  Guard: `scripts/no-history-length.test.ts`, weaker than its name: reads test files as text.
- **A till test that presses Back from a window or page just opened over an order first waits for its
  history entry, for example with `pageEntry` or `settledAt` (`apps/till/test/window-back.ts`): the window is drawn before the
  entry is added.** Cost: #7973 and #7943's CI. Nothing guards it.
  [Receipt](../../docs/developers/testing-guide.md#back-pressed-before-a-window-has-its-history-entry).
- **A test waits for a browser grant, such as a Web Lock, by tracking the request until it is
  answered — never by a fixed sleep.** Nothing guards it. Receipt:
  [testing-guide.md](../../docs/developers/testing-guide.md#a-test-waits-for-a-browser-grant-by-tracking-the-request-never-by-a-fixed-sleep).
- **A test of two writers on one lock starts the waiting side only after the holding side signals
  that it holds the lock.** Cost: #456's first version passed locally and timed out on CI.
  Nothing guards it.
  [Receipt](../../docs/developers/testing-guide.md#a-two-sided-concurrency-test-starts-the-waiting-side-after-the-holding-side-says-it-holds).
- **Dispatch events when testing a `composedPath()` guard.** [Detail](../../docs/developers/testing-guide.md).
- **A click whose outcome depends on whether an update one listener schedules has run before a later
  listener sees the click is tested with `userEvent.click`, not `element.click()`.** Nothing guards
  it. Receipt:
  [testing-guide.md](../../docs/developers/testing-guide.md#a-scripted-click-runs-microtasks-only-after-the-whole-dispatch).
- **`element.click()` still presses a button inside an `inert` part of the page, which a person cannot
  reach.** A till test whose sign-in draws both the Counter and a screen over it, and which then goes
  Back, uses `toCounter(el, false)`, which does not press New order underneath. Cost: that press added a
  history entry, so Back could reopen the Schedule, and CI failed on #5992, #6064 and #6116. Nothing guards it.
- **A placement check measures a box after the content that sizes it arrives, with room for CI's
  larger fonts on the side it expects the box.** Nothing guards it. Receipt:
  [testing-guide.md](../../docs/developers/testing-guide.md#a-placement-check-measures-a-box-at-its-final-size-with-room-for-cis-fonts).
- **Test public recovery links through the real boot modes that serve them.** [Detail](../../docs/developers/testing-guide.md).
- **Test provider HTTP refusals through the real client, as well as a throwing fake seat.** [Detail](../../docs/developers/testing-guide.md).
- **Source scanners select files, not just paths ending in `.ts`.** `sourceFilesIn` checks
  `isFile()`.
- **A guard that reads the whole tree belongs in the ROOT Vitest project.** The root project does
  not typecheck, and a module tested only from there must be in the root `coverage.include` to be
  measured at all, and excluded from its own package's.
- **Rejected writes assert the domain error code.** A database constraint error also satisfies
  `toBeInstanceOf(Error)`.
- **`errors.ts` reachability is guarded once, in `scripts/errors-reachable.test.ts`**, weaker than
  its name — it reads text.
- **Vitest's default `coverage.exclude` list is empty; it always leaves out only setup files, test
  files, config files, virtual modules and `node_modules`.** `include`/`exclude` replace rather than
  merge, and a config measuring nothing still exits 0 with the thresholds intact, so read the
  per-file table rather than the exit code.
- **A package config names its own source tree in `coverage.include`.** Guard:
  `scripts/coverage-thresholds.test.ts`, weaker than its name.
- **Code every database test runs — `useVenueDb`'s hooks — never checks something already
  guaranteed**. Nothing guards it.
  [Receipt](../../docs/developers/ci-and-gates.md#dbs-mutation-shards-are-packed-by-estimated-cost).
- **In `packages/db`, import inside a case only to assert what a source module builds on load;
  otherwise import at the top.** Its Stryker config uses `ignoreStatic`; nothing guards this.
- **In Vitest 5 `toHaveTextContent("x")` is the whole text, so `.not.toHaveTextContent("x")` passes
  when `x` is only part of it; use `toMatchTextContent` for part of the text.** Nothing guards it.
- **Give `vitest list` its output path as `--json=<path>`: with `--json <file>` Vitest overwrites
  that file.** Nothing guards it. More commands that run or overwrite something other than you asked:
  [testing-guide.md](../../docs/developers/testing-guide.md#commands-that-run-or-overwrite-something-other-than-you-asked).
- **`toMatchObject` checks only the keys you list**; a key you never list is never checked at all.
- **A default you did not state is not a value you tested.** State it at every call site that
  shares it; a library can derive its default from the running runtime. Guard: the pinned-algorithm cases in `packages/identity/src/passkey.test.ts`.
