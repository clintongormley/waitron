# A2429 Keep the short-name tests on one layout

## Reuse search

`rg -n 'viewport|shortNameOf' apps/dashboard/src/screens/floor-plan-editor.unsaved.test.ts`
found two callers and the setup at lines 282 and 392. Use the same 1280 × 800
viewport before mounting and the existing cleanup in both callers.

## What changes

The watcher asked on 26 December at 03:23 to check for lost typing first.
On 1ac7305ef4 in Chromium, the new native input showed Win after turning from
390 × 800 to 844 × 390 and Foo after turning back to 390 × 844. Both original
inputs disconnected. Save stayed enabled. In one failing diagnostic run starting at 390 × 800, the second edit
went to a disconnected field and Save stayed primary.

Move the resize out of shortNameOf and between onTestFinished and mount in the Save and Undo cases.
Keep every assertion and the editor unchanged. This lets the tests check edits
on the same field throughout. No new helper or permanent rotation test.

Report the pass count from 20 separate, sequential invocations of
`pnpm --filter @waitron/dashboard exec vitest run src/screens/floor-plan-editor.unsaved.test.ts --browser.viewport.width=390 --browser.viewport.height=800 --maxWorkers=2 -t "short name"`. Then run the full
unsaved test file. Check that typing back disables Save and Undo restores the
stored name. Expect two test lines added and one removed.

Land-check:
product: 0-0
tests: 2-2
files:
- apps/dashboard/src/screens/floor-plan-editor.unsaved.test.ts
- docs/superpowers/plans/2026-12-26-a2429-floor-plan-short-name.md
