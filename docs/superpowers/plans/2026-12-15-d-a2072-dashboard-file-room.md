# Make room in five Dashboard files (A2072)

## Reuse search

`rg --files apps/dashboard/src` found `sidebar-heading-styles.ts`, `screens/printer-queue-view.ts`, `screens/profile-screen.styles.ts` and `screens/reader-discovery.styles.ts`. Keep those modules in use. `rg -n 'FIELD_BY_REASON|takeStatusSlot|billRefusalText' apps/dashboard/src` found the Device profiles field maps, Payments' reader-status slots and bill-refusal helpers. Move those existing bodies and verify them through their current screen tests.

## Pull requests in order

Leave at least 150 lines spare after applying the cap rule, as corrected by the watcher at 08:47 on 15 December. Menus already has 165 lines spare under its 3,500-line cap, so it needs no cut. Keep markup, requests and event order intact. All product paths below are under `apps/dashboard/src/`. The source lengths are estimates, and the final counts determine the caps. There are no new product tests or test support. File-based guards may need to follow the moved code.

| PR and source | Code to move | Product diff estimate | Estimated source / cap / spare | Existing browser checks |
| --- | --- | --- | --- | --- |
| 1. `dashboard-app.ts` | Move the local `css` from `:host` through `.nav-group-pages > .nav-item` to `dashboard-app.styles.ts`, with its `popupSurfaceStyles` import. Adopt it in the same position, before `.main` and the rest of the original sheet, including the 48rem and 40rem max-width queries. | +232/−227 | 3,771 / 4,000 / 229 | `dashboard-app.sidebar-fold.test.ts`, `dashboard-app.test.ts` (banner and fixed drawer width), `dashboard-app.powered-by-banner.test.ts` |
| 2. `screens/printers-screen.ts` | Move its local `css` block to `screens/printers-screen.styles.ts`. Keep the renderers and queue column cache in the screen. | +164/−158 | 5,075 / 5,250 / 175 | `screens/printers-screen.test.ts` (heading, layout and queue) and `screens/printers-screen.a11y.test.ts` |
| 3. `screens/device-profiles-screen.ts` | Move its local `css` to `screens/device-profiles-screen.styles.ts`, and `FIELDS`, `EditorField`, `FieldErrors` and `FIELD_TARGET` through `FIELD_BY_REASON` to `screens/device-profile-field-feedback.ts`. Keep settings search and tab selection in the screen. | +222/−207 | 2,533 / 2,750 / 217 | `screens/device-profiles-screen.test.ts` (field refusal and focus), `screens/device-profiles-screen.a11y.test.ts` |
| 4. `screens/payments-screen.ts` | Move its local `css` to `screens/payments-screen.styles.ts` and the reader-status slot code to `screens/reader-status-slots.ts`. Keep `nextStatusQueryKey`, `rowMenuTrigger` and the discovery template in the screen. Move the bill-refusal helpers if the measured count still needs room. | About +180/−180 | About 2,550 / 2,750 / 200 | `screens/payments-screen.test.ts` (reader-status concurrency, discovery and bill refusals), `screens/payments-screen.a11y.test.ts` |
| 5. `screens/devices-screen.ts` | Move its local `css` block to `screens/devices-screen.styles.ts`. | +125/−120 | 2,319 / 2,500 / 181 | `screens/devices-screen.test.ts` (list and pairing window), `screens/devices-screen.a11y.test.ts` |

## Checks for each PR

Use `git diff --color-moved=plain --color-moved-ws=no` or compare the extracted text with its original, accounting for the enclosing indentation, and record the result and style order in the PR. Pass options directly to templates. Run the named cases before and after with `pnpm --filter @waitron/dashboard exec vitest run <files>`, then run Dashboard `typecheck`. Report each touched file's line counts and product, test and support totals. Aim to keep net growth within half the source's loss. Stage new files before running `pnpm exec vitest run scripts/product-file-size.test.ts`. Apply [Product file size](../../developers/ci-and-gates.md#product-file-size) to measured counts. For cuts 2–5, move exact refusal allowances and keep the title guard reading the relocated CSS. In `scripts/page-title-styles.test.ts`, use its existing named relative import lookup for the font-size check too. Use named `export const` style blocks in the original style-list order. Rebase the second branch to land where it overlaps #6110.
