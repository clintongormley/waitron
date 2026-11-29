# A1654 slice 2 — Translations page

A manager can open a missing count or Edit all, work in the chosen language, and start Translate
all from the page. Review and save suggestions in the editor. Use the [design](../specs/2026-11-28-languages-and-translations-design.md)
§§4.4–4.6 and frames 6, 7 and 9. The job, batch and language choices continue as today. The next
slice owns image, course, set-menu and reason coverage.

1. **Open the right work.** In `content-languages-screen.ts` reuse live gaps and rules. Put the
   main chip, area chips with the Languages card's help, and required-language warning where §4.4
   puts them. On phones put the muted line below the name and the count or Edit all at the end.
   A count opens Missing in that language. Edit all opens All names even when a language is
   complete. Proposed departure from frame 6 and §4.4: show a regional version's inheritance line
   with no Edit all, since today's batch excludes regional versions. In `menu-api-deps.ts` and
   `menu-languages-routes.ts`, carry the country-pack note within the existing rules answer under
   `menu.manage`. Replace the `contentLanguageRules` argument in `boot.ts` in place. Point the
   sidebar, alerts and Languages card at `/translations` in `dashboard-app.ts`, `alert-sources.ts`,
   `alert-format.ts` and `venue-languages-panel.ts`. Move the sidebar entry to `navigation.ts` if
   the added `venue.view` flag puts the app over its cap. Show the return link with `venue.view`
   and scroll to the Languages card after its tab renders. Use A1666's Languages tab if it lands first. Screen,
   dashboard and server cases cover the two entry queries, required and regional rows, permissions
   and destinations.
2. **Show what a translator can use.** In `content-translations-dialog.ts`,
   `content-translations-window.ts` and `content-translations-pages.ts`, reuse the paging, inputs
   and draft. Use the language title and count, Show options, Kind, main heading and placeholder
   in §4.5. Read and draw the same main and chosen columns. Edit all on main uses one editable
   column. Show every language restores the bounded column window and Jump to language. Revealing
   a hidden fault turns that switch on, anchors its language and focuses its field. Show edit and
   hidden counts and paging when useful. Show Review latest when a staged cell's `changed` check
   finds that its saved data changed. Show Close alone only in the language-specific missing mode with no rows,
   filters, edits or suggestions to act on. Extend the existing dialog/window cases for both
   widths, widening and narrowing with a draft, hidden-field focus, and complete languages. Keep
   the exact batch and unsaved checks.
3. **Move the run action.** Move the dialog's start guards and messages with `content-suggestions-bar.ts`.
   The page reads progress passively using a preview parameter on the existing GET in
   `translations-api.ts` and `content-suggestions-api.ts`. Parse it at the route so the menu store
   query stays unchanged. The editor's normal read still acknowledges ready suggestions. The bar's
   review action opens the editor with every language on and uses today's fixes filter for fixes.
   Keep the editor's review status and save. Move the start cases to the page with their stale-read,
   failure and duplicate-submit checks. The route test distinguishes preview from acknowledgment.

Start each changed behaviour with a failing test. Run the affected browser and server suites,
layout and axe, and guide guards. Update English and Spanish strings and guides, `design-system.md`, `products.md` and `docs/backlog.md`.
Update the dashboard duration entry if a test file moves. Compare frames 6 and 9 and the desktop
editor in both themes. Show the 390 px editor in both themes for Lane P's judgement because frame
7 is desktop. Lane P and the owner see the built screens before landing. Estimate 500–650 product
and 180–260 test lines, plus guides. The area note, preview read and separate phone layout account
for the increase over the umbrella estimate. Open the PR within three working hours.
