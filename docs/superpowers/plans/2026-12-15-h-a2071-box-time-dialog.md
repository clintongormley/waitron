# A2071 — Check the time dialog tests

## Reuse search

- `rg --files packages/ui/src/components | rg 'box-time-dialog|wt-dialog.*test'` found the clock dialog’s functional and access checks. Extend `wt-box-time-dialog.test.ts` using `agreeing`, `differing`, `mount`, cleanup and `boxTimeWord`. Reuse `mountInShadowRoot` from `packages/ui/src/test-helpers.ts`. Use the real backdrop click from `wt-dialog.test.ts` as an example.
- `rg -n 'wt-box-time-dialog|BoxTimeDialog' docs/developers/{shared-pieces,design-system}.md apps packages` found hosts in the till, Restore and first Setup. Their tests own authority, requests and clock outcomes. The till’s suite checks pending choices and dismissal. Those tests are outside UI’s mutation run, so check the same visible controls here without recreating the request.

## First pull request

Use about 150–220 lines in that Chromium test file and zero product or test support lines. The tests protect the clock readings, action choices and recovery staff rely on. Keep the A2061 backlog pointer and the mutation settings in place.

Run [49350131860](https://github.com/clintongormley/waitron/actions/runs/49350131860) had 20,855 of 23,350 detections (89.31%). After Lane I’s table, invoice recipient and floor-map files, the first two are `wt-box-time-dialog.ts` (84 survived, 8 uncovered) and `wt-dialog.ts` (78, 2). The local clock-dialog baseline had 56 kills, 87 survivors, 8 uncovered, and zero errors or timeouts. Its 151 changes match the nightly file by identity.

- **Choice placement (105–119, 139, 170–178).** Extend the existing choices table. When clocks agree, Close sits in the cancel slot, No is secondary and Yes primary. When clocks differ, Close stays secondary, both clock choices are primary and Both times are wrong is secondary. Also pin the three prompts, warning and separate reading labels. For the optional till, compare two fixed browser-local readings to written-out minutes with no seconds. For a required comparison, check focus lands on its words.
- **Till pending and correcting (108–110, 142–178, 183–193).** In the optional differing dialog, only This device is busy during its send. Each answer is disabled and Escape leaves the dialog open. When pending clears on its question, choices are enabled and Escape emits a close. Separately, a correcting till offers Close only and a backdrop click leaves the dialog open. Use the plain differing question as the positive backdrop control.
- **Restore and Setup (108–110, 145–146, 166–178).** Mount required with seconds. In Restore, a Yes send disables both answers and a refusal on the question restores them, displays the error and keeps Close out. In Setup’s correcting step, Check again emits its action and shows busy while checking. The two readings keep different seconds.
- **Loading, refusal and completion (115–133, 188).** Show each supplied sentence. In an optional refusal, check the form-width state and the actual Close and Administrator sign-in actions. In a required Restore refusal, Check again is available only when allowed. Check that the normal question returns to ordinary width.
- **Action event (91–95).** In a shadow-root mount, a real Yes click sends one `wt-box-time-action` carrying `yes` to `document.body`, with no native click there. This is the shared component’s event contract. The three current callers listen on the element itself.

## Measure and finish

From `packages/ui`, repeat the baseline command and run both dialog test files.

```sh
pnpm exec stryker run --force --concurrency 2 --reporters clear-text,json,progress --mutate src/components/wt-box-time-dialog.ts --testFiles 'src/components/wt-box-time-dialog*.test.ts'
pnpm exec vitest run src/components/wt-box-time-dialog.test.ts src/components/wt-box-time-dialog.a11y.test.ts --reporter=default --maxWorkers=2
```

Save the before and after reports separately. Replay one nightly replacement per group in an installed detached worktree under `mktemp -d`. See the intended assertion fail and pass on the original. Aim for 60–75 additional kills in the focused file. Leave equivalent defaults, private attribute names with no visible effect and a nested close no caller uses to the report. List errors and timeouts separately. Credit the package estimate only for nightly survivors or uncovered changes with identical mutator, span and replacement that now report killed. The full UI mutation run on main verifies the combined score. Lane I owns the backlog closure.
