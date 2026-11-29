# A1666 Venue settings in three tabs

Managers can find tax details under Business, day-to-day settings under Venue, and language choices under Languages. Follow the [approved design](../specs/2026-11-29-venue-settings-tabs-design.md) and its wording tables. A1654 slice 1b landed in #4674. Allow up to three hours per slice to open its PR.

## 1. Put the existing cards on three tabs

In `apps/dashboard/src`, use `screens/venue-settings-screen.ts` and `dashboard-app.ts` for the existing panel list and URL restoration. Old or unknown keys open Business, or the first tab the session can see if Business is hidden. Put Business before the AEAT contribution, Venue before Business day, Defaults and Privacy, and Languages alone. Drop the Languages slot and its forwarded hide event. Move Venue settings below Appearance. Update `packages/fiscal-verifactu/src/dashboard/index.ts` and replace the Kitchen, Receipts and Venue details tab strings.

Use `screens/venue-details-panel.ts` twice with a Business or Venue section. Keep each view's ordered reads and scope those reads by section in `api/query-controller.ts`. `LiveData` runs only the first read wrapper for a shared key, so equal keys would mix the two views' read and save counters. Reuse the existing `settings.venue` and `taxpayer` invalidations. Keep the three taxpayer dialogs with Business and the venue and business-day drafts with Venue.

Start with `venue-settings-screen.test.ts` and `dashboard-app.settings-panels.test.ts` for order, old URLs, restricted sessions and search. In `dashboard-app.venue-settings-unsaved.test.ts`, keep the current Back, Discard, late-answer and banner assertions, and check that Business can use a just-saved Venue address. Keep the corresponding assertions in `dashboard-app.{test,panel-only.test,receipt-tab.test,a11y.test,search-modules.test}.ts`, `venue-details-panel.test.ts`, `venue-details-business-day.test.ts`, the three dialog suites, the dashboard-modules registry and fiscal `dashboard/index.test.ts`.

Update the guide twins and the old paths in till `i18n/codes.ts`, dashboard `i18n/{alert-messages,codes,strings}.ts` and server `i18n/box-emails.ts`. Move existing till wording assertions with the paths. The links point to Business for tax details, Venue for the clock and Languages for language choices. Compare tab layout and placement with f1–f4. The row actions, spacing and words still follow today's cards. Estimate 150 added product lines and 380 added test lines.

## 2. Make the Business actions and shared cards match the frames

In `venue-details-panel.ts`, give Business its own row markup with dividers and the order Legal name, Tax ID, Country, Registered business address, Bank account. Put Change by its row with its accessible name. Add the intro and help link. In `venue-defaults-panel.ts` and `venue-privacy-panel.ts`, keep retry and show loading. Rename Defaults to New products and add the one-line rate note. In `widgets/settings-card.ts`, use 16px padding and a token for the desktop label width, keeping labels stacked on phones. Inspect the affected Appearance and Printers layouts.

In fiscal `dashboard/certificate-card.ts` and `strings.ts`, gate Diagnose on filing, including when it resumes after sign-in, and add its help and wording. Start with the existing taxpayer dialog, certificate-card, defaults and privacy tests for row actions, filing status, loading and retry. Compare f1–f4 again for the row actions, spacing and wording. The Venue edit and Business day still use today's forms. Estimate 240 added product lines and 140 added test lines.

## 3. Make the Venue warnings and business-day window actionable

In `venue-details-panel.ts` and `i18n/strings.ts`, move the name, postcode and city warnings beside their fields and hide warnings while a field has an error. Trace the holiday picker to name its page correctly. Keep acknowledgement for province and time zone, focus Save after it, and use the shorter clock copy and closed UTC disclosure. Drop the locked suffix, describe locked fields from their reason lines and combine equal reasons. Show the address notice only for an address edit. Verify focus paint in the real form and take a shared field fix back to the watcher for its own slice if needed.

In `business-day-start-editor.ts`, explain the Save blocker and cap the distinct list at five plus the remainder. Check that the existing dashboard link interception shows the leave question. Start with `venue-details-panel.test.ts`, `venue-details-panel.save-state.test.ts`, `business-day-start-editor.test.ts` and its `.unsaved.test.ts`. Check the f2 Venue layout and the specified form and window states. Estimate 240 added product lines and 170 added test lines.

Use red then green cases for each slice and run all affected files. Update the two guide languages, the design-system description and the backlog as their steps change. Compare screens at 1440 and 390 pixels in light and dark, then send the comparison to Lane P and the owner through the watcher. The release keeps the existing API, stored settings, access rules and certificate operations.
