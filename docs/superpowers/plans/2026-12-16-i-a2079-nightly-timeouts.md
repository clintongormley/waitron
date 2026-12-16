# Reuse search

Lane I, A2079 · 16 December 2026 · [Both nightly timeouts](../../backlog/ci.md#ci-incidents-to-watch) recorded first in `812fe6a26a`.

The canvas rotation loop already measures after `el.updateComplete`. Reuse the pattern in `apps/till/test/party-app-fixture.ts` for shared setup and [A1870’s method](../../developers/ci-and-gates.md#till-ci-group-count) for dividing file times.

## UI · remove the frame wait from twelve geometry cases

- [ ] Recheck run `49699776988` jobs `153096873275` and `153096873638` with `gh api --allow-escape-sequences repos/clintongormley/waitron/actions/jobs/<id>/logs`. UI first failed clearing selection at 180° and 0.5×, followed by five more selection cases and six grid cases. Vitest’s `onTaskFinished` takes screenshots only after failure. Repeat the lane’s scratch probe with `content-visibility: hidden` on the test iframe. Expect frame two of `settled()` to hang, then a 15 s test timeout and 5 s waiting for screenshot stability. The runner trigger remains unknown.
- [ ] In `packages/ui/src/components/wt-floor-plan-canvas.view.test.ts:1075–1154`, replace only those two groups’ six `settled(el)` calls with `await el.updateComplete`. At (200, 200) even half zoom puts the table beyond the 600 × 300 viewport on both axes. The plan sets the grid size and `updated()` applies scroll (`wt-floor-plan-canvas.ts:674–679,987–999`). Keep resize observer waits elsewhere, every assertion and all failure diagnostics.
- [ ] Repeat the same hidden-iframe probe on both groups. Require all 12 to pass, then all 112 normally with `pnpm --filter @waitron/ui exec vitest run wt-floor-plan-canvas.view.test.ts`.

## Till · distribute the drafts work

- [ ] In `apps/till`, save full case names and timings with `pnpm exec vitest run src/till-app-drafts --reporter=json`. All 402 passed in 277 s on 16 December against 187.2 s on the 15th and a 179.7 s estimate. Group 4 estimated 729 file-seconds for 105 files. Just 66 took 1,247.5 seconds summed across workers. The table lacked 18 files, including cancel-sheet and find-bill-pay (83.5 and 83.4 s). Three files were still running at 450 s.
- [ ] Keep the opening groups in `src/till-app-drafts.test.ts`. Split the 9,888-line original at lines 2346, 4415, 6010 and 7653 into `src/till-app-drafts-{send,tables,menu,bills}.test.ts` respectively. Move whole groups and adjacent standalone cases through EOF. Share the existing helpers and live API/server bindings through `test/draft-app-fixture.ts`. Preserve English locale and fresh server per case, real timer restoration, widget cleanup and nested hooks. Keep translated literals in `test/i18n/till-app-text.ts`.
- [ ] Rerun the same command. Compare sorted full names including duplicates, excluding file paths. Require 402 passes and unchanged assertions.
- [ ] [Refresh the table](../../developers/ci-and-gates.md#package-duration-tables) using the six-run procedure with passing coverage-on Till jobs, starting with 15 December. Check GitHub incident history, checkout times and download errors before using measurements. From the root run `node scripts/test-durations.mjs <scratch>/measured.json <qualified Till logs>`. Overlay measurements on `apps/till/test-durations.json`, keeping only paths from `pnpm --filter @waitron/till exec vitest list --filesOnly --json`. Divide the median drafts time across all five files in proportion to local Chromium times. Report these as estimates until measured. Compare all nine totals and placements before and after with `balancedShards` in `scripts/vitest-duration-sequencer.mjs`. Check the pieces spread out and aim below 90 s each.

## Finish line

Require current-head PR checks. After landing, run `gh workflow run ci.yml --ref main`, verify the run includes the fix and confirm `test-ui`, all nine `test-till` jobs and `test-till-merge` pass. Record actual times against estimates. No screen, workflow, limit, retry, worker or coverage changes. No test tooling tests or committed probes.

**Estimated lines** · Production 0 · Tests moved ~7,500 · New cases 0, six waits edited · Support ~450 moved plus 100–180 import/export lines · Generated `apps/till/test-durations.json` ~800 rows.
