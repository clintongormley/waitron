# A2079 · Finish both nightly browser checks within their existing limits

## Reuse search

Lane I, A2079 · 16 December 2026 · [Both nightly timeouts](../../backlog/ci.md#ci-incidents-to-watch) recorded first in `812fe6a26a`.

The canvas rotation loop already measures after `el.updateComplete`. Reuse the pattern in `apps/till/test/party-app-fixture.ts` for shared setup and [A1870’s method](../../developers/ci-and-gates.md#till-ci-group-count) for dividing file times.

## UI · diagnose the first missing frame before choosing a fix

- [ ] Compare the coverage runs on 15 and 16 December (jobs 152207682971 and 153096873275). Both used Ubuntu 26.04 image 20261129.15.1 and Chromium shell 1259. The lockfile and canvas view test were unchanged. After the first failed screenshot, 250 other files finished. Vitest takes that picture after a failure.
- [ ] In scratch copies of `packages/ui/src/components/wt-floor-plan-canvas.view.test.ts`, hiding the iframe’s contents stalled frame two of `settled()` for the first 180° selection case and separately for the next group at line 1156. Each hit 15 seconds then another five waiting for screenshot stability. Changing six waits would leave the next group exposed. The nightly trigger is unknown.
- [ ] Trace the unchanged full file with coverage, the job’s default and `scripts/vitest-file-progress.mjs` reporters and `WAITRON_TEST_TRACE_FILES=src/components/wt-floor-plan-canvas.view.test.ts`. Compare normal frame delivery, layout and observer callbacks with the first stalled wait under concurrent files. Retain the first failed operation. Take the cause and smallest fix back to the watcher before editing. Require the reproduction to pass and all 112 normal cases including later groups. Keep screenshots and every assertion.

## Till · distribute the drafts work

- [ ] In `apps/till`, save full case names and timings with `pnpm exec vitest run src/till-app-drafts --reporter=json`. All 402 passed in 277 s on 16 December against 187.2 s on the 15th and a 179.7 s estimate. Group 4 estimated 729 file-seconds for 105 files. Just 66 took 1,247.5 seconds summed across workers. The table lacked 18 files, including cancel-sheet and find-bill-pay (83.5 and 83.4 s). Of 65 files common to both nights, 59 slowed (929 to 1,240 summed seconds). Check setup and runner differences too. At 450 s custom-item-dialog accessibility, floor precedence and zone keep-open were running and 36 files had yet to start.
- [ ] Keep the opening groups in `src/till-app-drafts.test.ts`. Split the 9,888-line original at lines 2346, 4415, 6010 and 7653 into `src/till-app-drafts-{send,tables,menu,bills}.test.ts` respectively. Move whole groups and adjacent standalone cases through EOF. Move DEFAULT_FRAME, relocatedBillReads, holdNextSave and submitRecordingWho into the shared setup. Register both top-level hooks in every file. Share the existing helpers and live API/server bindings through `test/draft-app-fixture.ts`. Preserve English locale and fresh server per case, real timer restoration, widget cleanup and nested hooks. Keep translated literals in `test/i18n/till-app-text.ts`.
- [ ] Rerun the same command. Compare sorted full names including duplicates, excluding file paths. Require 402 passes and unchanged assertions.
- [ ] [Refresh the table](../../developers/ci-and-gates.md#package-duration-tables) using the six-run procedure with passing coverage-on Till jobs, starting with 15 December. Check GitHub incident history, checkout times and download errors before using measurements. From the root run `node scripts/test-durations.mjs <scratch>/measured.json <qualified Till logs>`. Overlay measurements on `apps/till/test-durations.json`, keeping only paths from `pnpm --filter @waitron/till exec vitest list --filesOnly --json`. Divide the median drafts time across all five files in proportion to local Chromium times. Report these as estimates until measured. Compare all nine totals and placements before and after with `balancedShards` in `scripts/vitest-duration-sequencer.mjs`. Check the pieces spread out and aim below 90 s each.

## Finish line

Require current-head PR checks. After landing, run `gh workflow run ci.yml --ref main`, verify the run includes the fix and confirm `test-ui`, all nine `test-till` jobs and `test-till-merge` pass. Compare all five measured times with estimates. Record the refresh and missing-file fallback in docs/developers/ci-and-gates.md and update docs/backlog.md and docs/backlog/ci.md. Retain unresolved incidents until the cause and fix are verified. No screen, workflow, limit, retry, worker or coverage changes. No test tooling tests or committed probes.

**Estimated lines** · Production 0 · Tests moved ~7,500 · New cases 0, UI fix pending diagnosis · Support ~450 moved plus 100–180 import/export lines · Generated `apps/till/test-durations.json` ~950 rows · Docs ~40 lines including plan and incident rows.
