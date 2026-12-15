# Make room in the six largest Dashboard files (A2072)

## Reuse search

`rg --files apps/dashboard/src` found `sidebar-heading-styles.ts` and `screens/printer-queue-view.ts`. Keep the first as its own entry in the shell's style list and extend the second with the queue's column definitions. `rg -n 'profileSettingFields|deviceSettingIsOffered|renderDiscovery|trailOf' apps/dashboard/src` found the existing settings declarations, reader discovery view and menu tree helpers. Move those bodies and keep their callers, using the existing search and screen suites to verify them.

## Pull requests in order

Make at least 250 lines of room against each file's starting cap, then apply the cap reduction rule. Keep the rendered markup, requests, permissions and event order intact. All paths below are under `apps/dashboard/src/`. Estimates give approximate product lines added and removed and the new length of the source file. Each cut uses the named existing tests with zero test and support lines expected.

| PR and source | Code to move | Estimate | Existing browser checks |
| --- | --- | --- | --- |
| 1. `dashboard-app.ts` | Move the local `css` block to `dashboard-app-styles.ts` and import it in the same position in `static styles`. Keep shared style entries and shell methods in place. | +505/−501, about 3,500 left | `dashboard-app.sidebar-fold.test.ts`, `dashboard-app.touch.test.ts`, `dashboard-app.venue-logo.phone.test.ts`, `dashboard-app.theme.test.ts` |
| 2. `screens/printers-screen.ts` | Move local styles to `screens/printers-screen-styles.ts` and `#buildJobColumns` to `screens/printer-queue-view.ts`. Pass the current options and callbacks. Keep the column cache, reads and actions in the screen. | +275/−250, about 4,995 left | `screens/printers-screen.test.ts` (queue, filters, resend) and `screens/printers-screen.a11y.test.ts` |
| 3. `screens/device-profiles-screen.ts` | Move `FIELDS` through `FIELD_BY_REASON` and their printer, kitchen and till field definitions to `screens/device-profile-fields.ts`. Keep current exports available to `device-profile-setting-search.ts`. | +405/−395, about 2,350 left | `screens/device-profiles-screen.{test,search.test,save-state.test}.ts`, `dashboard-app.search-profile-settings.test.ts` |
| 4. `screens/payments-screen.ts` | Move local styles and the Add reader button, provider chooser and discovery templates to `screens/reader-discovery-view.ts`. Keep provider calls, request guards and pairing state in the screen. | +315/−270, about 2,490 left | `screens/payments-screen.test.ts` (Add reader and discovery), `screens/payments-screen.a11y.test.ts` |
| 5. `screens/devices-screen.ts` | Move local styles to `screens/devices-screen-styles.ts` and `PRINTER_ROLES` through `deviceSettingIsOffered` to `screens/device-setting-fields.ts`. Keep the settings search exports and pairing state. | +225/−210, about 2,240 left | `screens/devices-screen.{test,search.test,a11y.test}.ts`, `dashboard-app.search-device-settings.test.ts` |
| 6. `screens/menus-screen.ts` | Move local styles to `screens/menus-screen-styles.ts` and `reachable` through `ownedSectionAt` to `screens/menu-structure-paths.ts`. Keep selection and URL handling in the screen. | +180/−168, about 3,180 left | `screens/menus-screen.{test,heading.test,structure-move.unsaved.test}.ts` |

## Checks for each PR

Run the named cases before and after the move using `pnpm --filter @waitron/dashboard exec vitest run <files>`, then run Dashboard `typecheck`. Move style text in order and pass template options directly. Report before and after lines for every touched file and product, test and support totals. Keep net product growth within half the source's loss. Stage new files so `pnpm exec vitest run scripts/product-file-size.test.ts` sees them. Lower the cap in `scripts/product-file-size-limits.json` per [Product file size](../../developers/ci-and-gates.md#product-file-size). Run guards whose file paths follow a moved declaration, including `shared-refusal-lines` when an existing rule moves, with the same assertions. Rebase the second branch to land where it overlaps #6110.
