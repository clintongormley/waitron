# A2071 — Check the time dialog tests

## Reuse search

- `rg --files packages/ui/src/components | rg 'box-time-dialog|wt-dialog.*test'` found the clock dialog’s functional and access checks. Extend `wt-box-time-dialog.test.ts` with its existing `agreeing`, `differing`, `mount` and cleanup. Use `mountInShadowRoot` from `packages/ui/src/test-helpers.ts` for an event that must reach the host across a shadow boundary. Leave the generic dialog’s Escape and backdrop mechanics in `wt-dialog.test.ts`.
- `rg -n 'wt-box-time-dialog|BoxTimeDialog' docs/developers/{shared-pieces,design-system}.md apps packages` found hosts in the till, Restore and first Setup. Use their real combinations of choices and refusals. The component owns the display and action event. The hosts’ suites own authority, requests and clock outcomes.
- `rg -n 'wt-box-time-dialog' DESIGN.md` found the existing approved clock comparison for Setup and Restore. Check what it displays today. Reuse `boxTimeWord` for labels and check the clock readings against known time values.

## First pull request

Put about 150–220 test lines and zero product or test support lines into the existing Chromium suite. When a clock check is changed, the tests catch missing readings or recovery choices, duplicate interaction while a request is pending, and a lost action on its way to the host. Keep the mutation scope, thresholds, shard settings and A2061 backlog pointer in place.

The 75 artifacts from run [49350131860](https://github.com/clintongormley/waitron/actions/runs/49350131860) give 89.31% (20,855 of 23,350). After skipping Lane I’s table, invoice recipient and floor-map files, the first components are `wt-box-time-dialog.ts` (84 survived, 8 uncovered), `wt-dialog.ts` (78, 2) and three tied at 71 survivors. This PR covers the first file.

- **Reads two clocks as Setup displays them.** Give the box and device distinct timestamps and use `es-ES` and `Atlantic/Canary` in summer. Assert two separately labelled date/time values and distinguish minutes-only display from the `seconds` option. The readings must change visibly when seconds are enabled. Target lines 80–85 and 148–167.
- **Retains the answer on screen while sending.** In an optional differing view, start with actionable answers, then set `sending: "device"`. Only This device is busy, every answer is disabled and Escape leaves the dialog open. Clear sending with an error and check the error, recovered choices and Escape close. Include the Close-only correcting state used by the till and the Check again correcting state used by Restore. Click Check again and assert the emitted action. Target lines 103–110, 142–178 and 183–193.
- **Shows the right words and choices through loading, refusal and completion.** While waiting and after completion show the respective sentence. In refusal show the supplied text and only the permitted choices, including the no-retry case and an administrator sign-in or retry when offered. Check the Close action in an optional refusal and its absence in a required refusal. Target lines 115–133 and 183–193.
- **Delivers one action across the host boundary.** Mount inside an outer shadow root and use a real click on Yes. Check the outer listener gets one `wt-box-time-action` carrying `yes`, and no native button click. This exercises the component’s event contract at lines 91–95.

## Measure and finish

From `packages/ui`, run the existing baseline and repeat with the new tests using the same command.

```sh
pnpm exec stryker run --force --concurrency 2 --reporters clear-text,json,progress --mutate src/components/wt-box-time-dialog.ts --testFiles 'src/components/wt-box-time-dialog*.test.ts'
pnpm exec vitest run src/components/wt-box-time-dialog.test.ts src/components/wt-box-time-dialog.a11y.test.ts --reporter=default --maxWorkers=2
```

Keep both mutation reports. In a disposable checkout, replay a representative nightly replacement for each group and see the expected assertion fail before confirming the suite passes on the original code. Require fewer survivors and list errors and timeouts separately. Report before and after counts for the file with the focused test selection. Credit a new nightly detection only when the change matches by mutator, span and replacement, and the focused run reports it killed. The full UI mutation run on main verifies the combined score once Lane I’s and Lane H’s PRs land. Lane I owns the backlog closure.
