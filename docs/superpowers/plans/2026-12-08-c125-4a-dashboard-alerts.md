# C125-4a · Dashboard Alerts

Reviewers can use the bell and the Open and Handled lists in Catalan and Valencian previews. They can identify the alert severity and area, filter and search, and read the row actions. This is the next Dashboard cut in [rollout group 3](2026-12-01-c125-4a-regional-staff.md#pull-requests), from [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan). The owner chose “Catalan+Valencian first (Recommended)” on 30 November at 19:28. The public choices open in group 9 after parity and release checks, including distinguishing built-in and custom access roles. Stage individual incident messages and their words by owning topic in later cuts, including the three payment alerts named in the language backlog. Related guides are group 8.

## Current design

- The shell uses the sidebar and account menu frames `shots/nav-a1606-1-…` through `-10-…` and [decision 7 of the shell spec](../specs/2026-11-26-dashboard-sidebar-and-account-menu-design.md#7-the-banners-buttons), approved 26 November. The bell opens Alerts from the banner.
- The Alerts page and bell panel use their design on main. [Current drawings](../../../DESIGN.md#current-drawings) lists no dedicated frame. The owner approved this default on 7 December. The page uses the shared filter pattern from `option-filters-A.png`, one-of-each rounds 11–12, approved 2 December. Text follows the 5 December refusal rule and the existing alert time display follows the Formats rules.

## Pieces used

- `packages/ui/src/components/wt-row-actions.ts`, `wt-count-badge.ts` and `wt-button.ts` draw the bell panel, count and actions. The bell’s read states use `packages/ui/src/first-read-notice.ts` and `empty-read-message.ts`.
- `packages/ui/src/components/wt-tabs.ts` and `wt-data-table.ts` draw the views, rows, columns, search, filters, loading and empty states. Use the existing filter and column labels and `tableNoMatches` from `packages/dashboard-kit/src/`. The page keeps its heading, read failure and action refusal as drawn in `apps/dashboard/src/screens/alerts-screen.ts`. A1915 owns the shared failed-load panel rollout after #5386.
- `apps/dashboard/src/widgets/alert-format.ts` names area, severity, source and destination and calls `formatRecentMinute` from `packages/shared/src/date-time.ts`. Keep the formatter and message rendering. Reuse shell keys for the bell/count, Go to and toast, and the Sales source names.

## Build and verification

1. In `apps/dashboard/src/screens/alerts-screen.test.ts`, add a case per regional tag. Read actual Open and Handled tabs, search labels, and a translated area and severity in a row. In `apps/dashboard/src/widgets/alerts-bell.test.ts`, check the rendered See all action and mark-handled label in both previews. Run the two files and see the expected English fallback before changing the copy.
2. Add `apps/dashboard/src/i18n/strings/alerts.ts` and compose its Catalan base and sparse Valencian overrides in `apps/dashboard/src/i18n/strings.ts`. Cover the remaining `alerts.*` controls, empty/loading and failed-load copy, severity and area names, and the remaining six `source.*` labels read by Alerts. Carry `{time}` and `{person}` through the Handled attribution. Use Catalan `Cerca avisos oberts` and Valencian `Busca avisos oberts` for the open search label. Update the existing Alerts sentence in `docs/backlog/languages.md` to record the staged labels and point to remaining alert messages.
3. Add the Alerts topic to `scripts/staff-catalogues.test.ts` using the composed maps for `alerts.*` and `source.*`. Run the Dashboard files again, including their English and Spanish checks, and run `pnpm exec vitest run scripts/staff-catalogues.test.ts scripts/english-only.test.ts`. Remove one new Catalan value in a disposable copy to verify parity rejects incomplete copy. Capture the bell, Open and Handled lists, filter and failure in both preview languages on phone and desktop in light and dark. Send the pictures to Lane P before landing.

Estimate 60–80 product lines and 55–85 test lines. Use one PR for the controls and shared labels. Keep alert messages with their owning topics so each later cut can be checked in context.
