## Reuse search

- `rg -n '^(describe|it\.each)|party-app-fixture|usePressClock|afterEach' apps/till/src/till-app-parties.test.ts` found 32 top-level suites and one standalone `it.each`. Reuse `party-app-fixture.ts` in every file for mounting, fresh drafts, locale reset and cleanup.
- `git grep -n 'till-app-parties.test.ts' -- ':!docs'` found the CI trace, timing row and English guard. Keep both full-invoice suites at the original path for its 15 allowed findings (`packages/db/src/english-only-server-nz-keeps.ts:218`). Leave the guard unchanged. Carry the existing trace to the five new paths in .github/workflows/ci.yml and update docs/developers/ci-and-gates.md:2262. The selector matches exact paths (scripts/vitest-file-progress.mjs:151).
- `rg -n 'durationSequencer|A2128' apps/till/vitest.config.ts docs/developers/ci-and-gates.md` found the weighting method at line 3998 of the guide.

## Split the till parties tests by subject

The watcher's sample puts this file at 58.2–64.2% of the Till 2 test step in 10/10 green jobs. One PR, moves only. No product edits or new checks.

1. In `apps/till`, run `pnpm exec vitest run --maxWorkers=2 --reporter=json src/till-app-parties.test.ts`. Save the results and elapsed minutes. Run one command at a time.
2. Move whole suites by their original starting lines. Keep nested hooks, `usePressClock`, case names, inputs and assertions intact. Keep single-file helpers local. Move shared helpers such as `floorThat`, `partyDraft`, `oneBill` and `onTablet` once into `test/party-app-fixture.ts`. Import them without copying setup.

| File under `src/` | Suites by first line, inclusive |
| --- | --- |
| `till-app-parties.test.ts` | Seating through reads and refusals (206–1886), standalone marking-cleared cases (12679), invoices and sale modes (12728–13469) |
| `till-app-parties-tables.test.ts` | Table actions and guests (2033–3164), opening, clearing and moves (5980–6069), other devices and leaving (6783–6921) |
| `till-app-parties-bills.test.ts` | Moving, missing and paying bills (3649–5656), bill request (6411) |
| `till-app-parties-kitchen.test.ts` | Groups, draft submission and unprinted tickets (6953–9240) |
| `till-app-parties-current-orders.test.ts` | Current orders (9473) and Fire now (11400) |
| `till-app-parties-edits.test.ts` | Pending requests during updates (11340) and editing observations (11443–12388) |

The baseline passed 615 distinct cases on fd81be4518. From Vitest start to file finish it took 1.90 minutes, including 1.79 minutes in the file. Move the box update reference at docs/developers/conventions-ui.md:1083 to the edits file.
Point docs/backlog/till.md:1069 to current orders. Check open PRs for the source path and share destinations with affected lanes. Refresh the baseline if a rebase changes the source. Compare every top-level suite and standalone case byte for byte with that base. Share every helper used in multiple files, including its types and dependencies.


3. Repeat with all six exact test paths together. Require all to pass and compare sorted JSON `assertionResults[].fullName` lists including duplicates. Report counts, elapsed minutes before and after and each file's minutes. Following A2128, divide the original 180.2 seconds among the six paths in proportion to their measured durations. Keep the total and all other weights unchanged. With new files tracked, run `pnpm exec vitest run --maxWorkers=2 scripts/english-only.test.ts` from the root.

Record the calculation in docs/developers/ci-and-gates.md, run scripts/vitest-duration-sequencer.test.mjs alongside the English guard and compare the affected CI jobs and slowest of all twelve till test steps in minutes.
Report whether each file stays at or below half its job’s test step, even if the slowest step gets no faster. Local parallel times alone give no CI result. Run scripts/ci-workflow.test.mjs and let pre-push check formatting, lint and till types.

Lane D watcher, 29 December 18:53, questions.md, on dividing the original timing by measured times, “No plan needed for parties and printers if they go the same way.” This draft began before that note.

```text
Land-check:
product: 0-0
tests: 10600-11400
files:
- .github/workflows/ci.yml
- docs/backlog/till.md
- apps/till/src/till-app-parties.test.ts
- apps/till/src/till-app-parties-tables.test.ts
- apps/till/src/till-app-parties-bills.test.ts
- apps/till/src/till-app-parties-kitchen.test.ts
- apps/till/src/till-app-parties-current-orders.test.ts
- apps/till/src/till-app-parties-edits.test.ts
- apps/till/test/party-app-fixture.ts
- apps/till/test-durations.json
- docs/developers/ci-and-gates.md
- docs/developers/conventions-ui.md
- docs/superpowers/plans/2026-12-29-parties-split.md
```
