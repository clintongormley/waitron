# A1911 · Share loading, empty and dashboard title rows

Move the copies in Lane P’s scan onto the existing pieces where the approved layout supports them. The first PR covers the Products, Staff and Purchases title rows, the first load of the Menus and Set menus lists, and the Courses empty line if both callers can use it in their existing frame. A guard prevents new copies. The remaining scan rows stay in A1911 until each is moved or listed with its reason.

## Current design

- Menus and Set menus use the desktop and phone list frames `menus-list-tabs-desktop.png` and `menus-list-tabs-phone.png` ([spec](../specs/2026-11-24-menus-list-tabs-design.md)). Products uses `products-mock-b2-list.png`, `-b2-tree.png` and `-b2-add.png` ([spec](../specs/2026-11-24-products-list-redesign-design.md)). Approved 24 Nov. The current Products and Staff phone frames are the right halves of `mockups/2026-12-07-phone-rows/products-today-vs-rows.png` and `staff-today-vs-rows.png` (owner, 7 Dec). For Staff on desktop and Purchases, the layouts on main are the current design (owner, 7 Dec).
- Courses uses `2026-11-28-courses-fire-hold/list`, `open` and `phone` ([spec §4–5](../specs/2026-11-28-a1650-table-warnings-design.md)), approved 28 Nov. The product editor also renders the course list. Keep both callers’ layouts.
- Loading and empty use `2026-12-02-load-empty-error/option-L.png` A and `option-E.png` A ([one-of-each Round 2, decisions 1 and 3](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799)), approved 2 Dec. Later adoption uses each screen’s [Current drawings](../../../DESIGN.md#current-drawings) and its own approval date.

## Pieces used

- `apps/dashboard/src/widgets/title-row.ts` supplies `titleRowStyles`. Products, Staff and Purchases keep `pageTitleStyles`, their semantic `h1` and their existing Add `wt-button`. Products keeps the explanatory text.
- `packages/ui/src/first-read.ts` and `first-read-notice.ts` supply `watchFirstRead`, `listReadShapes` and `firstReadNotice` for lists that show feedback before the table mounts. `wt-data-table.loading` is available for a table already on screen. Use the shared localized waiting copy and keep shapes out of announcements.
- `packages/ui/src/empty-read-message.ts` supplies `emptyReadMessage` and its styles for a list with a frame. Tables use their existing `emptyMessage`. The shared empty line announces the result as a status.

## First pull request

1. Use `titleRowStyles` in `products-screen.ts` and remove its duplicate row declarations in `products-add-action.ts`. Preserve the existing heading color, wrapping, and focus returned to Add. Leave the Menus and Set menus title rows in place because their wrapped Add stays on the right and their editor already uses `.heading`. Use the same shared row in `staff-screen.ts` and `purchases-screen.ts`. Modules places Add alongside the title. Courses and Access roles have their own heading layout.
2. Apply the approved first-read shapes only at the list call sites of `#renderLoadState` in `menus-screen.ts` and `set-menus-screen.ts`. Use their existing pending reads. The list is quiet until 300 ms, shows the waiting notice after 5 s, and stops its timer on reply or disconnect. Keep the editor call sites, the status-filter wait and the failed-read and retry branches as they are. Lane K’s A1915 owns the failed-load adoption.
3. In `course-list.ts`, use the shared empty text if both its parents can keep their existing frame and controls. The Courses page already provides a `.card` around the widget. Check the product editor’s use before changing it. Keep Diagnostics, which drops its log frame when empty, and Floor plans, which already calls the helper in its own frame. List later scan candidates and their reasons in the PR. Keep dialog, calendar and grid loading lines where the approved list or field shapes do not fit.
4. Start with a failing guard for each former copy in scope. Extend `scripts/page-title-styles.test.ts` to flag flex or grid layout CSS on the wrapper of a dashboard page `h1` and its action, including a CSS helper used by a screen. Exclude the nested editor heading explicitly. Add `scripts/read-state-pieces.test.ts` using the existing source-file walker. Detect literal standalone loading lines and translated loading keys in line markup, and empty text paragraphs with their own `.empty` form. Cap existing candidates per file and record the forms the guards miss. Prove each pattern by restoring an old copy in a checkout under `mktemp -d` and showing the guard names it. Run `products-screen.test.ts`, both menu list suites and `course-list.test.ts` if changed. The menu suites check shapes while pending, the eventual list, cleanup on disconnect and existing retry. `packages/ui/src/first-read.test.ts` owns the timing assertions. The Products suite keeps its Add and focus assertions.

## Follow-on pull requests

- Dashboard empty lists: Printers, Email, the alerts bell and Device home preview. Check each existing frame before adopting the shared message.
- Till empty lists: held orders, Pass, the station queue and station screen, table-order movement, the floor zone menu, reader picker, portion picker and join dialog. Move only messages whose frames fit.
- Package title rows: Bookings, Staff roles and Prep stations. Move `titleRowStyles` into `@waitron/ui` if these rows fit, or record the layout reason for each row that stays. The first PR lists every other remaining scan row and the reason it is left.

Estimate 110–145 product lines and 90–125 test lines changed, including the guards. Compare Products and a menu list before and after at 390 px and desktop for Lane P. Check both themes and languages, and compare the changed feedback with its Round 2 frame. Set `Design rule change: none` in the PR. Update the linked A1799 backlog entry only for the progress made.
