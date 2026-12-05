# Counter basket scroll check after A1827

The existing Chromium case should keep proving that a Counter addition or merge reveals the exact dish and that a kitchen note or unchanged refresh leaves the basket alone. The Lane I watcher requested this repair at 12:24 on 5 December and put it ahead of the next wording slice at 12:55.

The failing run on `950508eb492d5cd25c1a18a46573e25b114b3e64` counted two scroll calls after merge where it expected one. The instrumented run put the extra call in `revealAddedRow`’s `settle` listener in `apps/till/src/widgets/row-text.ts`. The call left the basket at 23 px. The case had started its unchanged refresh while that listener still belonged to the merge. CI for #5217 ran the whole file in Till shard 2, job `145555738447`, and reported 15 passing cases.

## Repair the existing Chromium case

1. In `apps/till/src/screens/till-counter-cleanup.layout.test.ts`, run `pnpm --filter @waitron/till exec vitest run src/screens/till-counter-cleanup.layout.test.ts -t 'A738 adding and merging' --reporter=default`. Keep the failing run as the control. Keep the 30 dishes and the current geometry, quantity and scroll-call assertions.
2. Get the basket scroller from the mounted screen before the initial additions. Register a one-shot `scrollend` listener before each of the two movements the case already checks. Wait for the event and the next animation frame before opening each unrelated-update observation window. Reuse the native event pattern from `till-counter-screen.layout.test.ts` and keep the two waits local to this case. The existing geometry and initial positive-scroll checks still prove that the expected rows are revealed.
3. Run the named case in isolation several times and run all three files together with `pnpm --filter @waitron/till exec vitest run src/screens/till-counter-cleanup.layout.test.ts src/screens/till-counter-screen.layout.test.ts src/widgets/row-text.test.ts --reporter=default`. The shared helper suite owns the checks for following layout changes and ending that follow-up on input. In a disposable copy, deliberately make the Counter basket request a fresh reveal for an unchanged update and confirm that the original no-extra-call assertion catches it. Record the #5217 job and the control in the PR’s changed test checks section.

Expect 10–20 changed test lines, plus this plan. The repair belongs entirely to the existing Chromium case. The product uses the same reveal and layout rules.
