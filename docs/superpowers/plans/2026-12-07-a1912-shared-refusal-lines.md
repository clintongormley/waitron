# A1912 · One refusal line above Dashboard dialog buttons

Staff see the existing refusal text above the buttons for printer calibration, a refused office test page, a late Print queue reprint refusal, and a Business day save refusal followed by an outdated draft. The watcher cleared this first cut on 7 December at 23:55, with an estimate requested at 00:01 and clearance confirmed at 01:01. The cut fits three hours to an open pull request. Estimate 70–125 changed product lines and 180–290 test lines, including the guard's file counts.

## Current design

- Printers and Print queue use the 1 December drawings `p1`–`p9` and `c1`–`c8` and `2026-12-01-printers-page-design.md`, the printer window, Print queue and Calibration sections. The owner reaffirmed the Printers columns on 5 December. The 7 December phone rows govern the lists.
- Business day uses the 29 November Venue settings Business tab (`1-business`, `4-phone-business`) and `2026-11-29-venue-settings-tabs-design.md` §6. The 5 and 6 December refusal and form decisions in DESIGN.md govern the message in both areas.

## Pieces used

- `packages/ui-core/src/components/wt-form-actions.ts` draws the existing shared footer and its `formMessage` alert. Keep the existing buttons, fields and modals in `packages/ui*/src/components/`, and the date and elapsed-time format in the preview's existing `relativeTime` helper.
- Keep the office test page's delivery note and the read failures beside their existing content. Use DESIGN.md's Couldn't load pattern for these reads in A1915. Use no new shared piece or format.

## Build and verification

1. In `apps/dashboard/src/screens/printers-screen.ts`, pass the calibration job failure after any existing footer messages and pass the office test page's refusal to its existing footer row. Keep the test page's separate read error and status below its buttons. In `apps/dashboard/src/widgets/print-job-preview.ts`, move the reprint refusal, with its elapsed time, into the footer. In `apps/dashboard/src/screens/business-day-start-editor.ts`, put the distinct outdated-draft message after the Save refusal in the same footer, with no duplicate if the refusal already names that cause. Keep the existing copy and all controls.
2. Update the existing screens' tests first and run them on the old renderers. The screen tests check the message text, appearance in the shared alert, and absence or clearing at the screen's natural boundaries. The shared piece's styling and alert behaviour are exercised in `packages/ui-core`. Run the changed Printers and Business day files, plus the Printer accessibility and print preview suites.
3. Add `scripts/shared-refusal-lines.test.ts` using the scan from `scripts/no-italic-styles.test.ts` and per-file allowances like `scripts/read-error-retry.test.ts`. Check literal `.error` in simple selectors, including `p.error` and comma-separated selectors on separate lines. Existing rules are counted by file. Shared field, table, count row, number stepper and slider implementations are excluded. Show that the guard fails in a disposable checkout when a new rule is added to a file with a counted one.

Keep the wording in A1879 and the page-wide Devices, Device profiles, Products, Courses and Printers lines for cut 2, after Lane P's placement ruling. Send a Devices picture pair with that question. Devices, Device profiles and Courses read failures go to `firstReadNotice` or the table's `readError`, or stay counted for A1915. The previous scan counted 92 files with local rules, 56 in Dashboard. Update the backlog with the remaining work, in cuts of about 1,000 changed lines. Capture before and after for calibration and the print preview, inspecting English and Spanish in both themes at phone and desktop sizes. The watcher cleared cut 1 to land after verification.
