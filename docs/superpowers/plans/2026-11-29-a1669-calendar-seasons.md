# Manage seasons from the Calendar (A1669 slice 1)

Managers can open a season’s week, edit it, delete it or add a season from Calendar’s Opening
hours year view. Viewers can open the week. Follow the [Seasons and Periods design](../specs/2026-11-29-seasons-and-periods-design.md),
§4.1–4.4 and the Seasons parts of §6–8. Periods belongs to slices 2 and 3. Run each new behaviour
test against the old code before making it pass.

1. Reuse `wt-row-actions` in `season-chips.ts` for managers, with the tinted trigger named from
   the season, dates and “options”. Keep direct week access for viewers and the key-only chips.
   Make the last-season Delete action focusable with `aria-disabled` and `aria-describedby`, and
   block activation. `opening-hours-year.ts` and `opening-hours-screen.ts` route the actions while
   retaining the year. Add the Seasons help link in `help-guide.ts`. Extend `season-chips.test.ts`
   and `opening-hours-screen.painter.test.ts` for Week, Escape, permission and the last-season
   explanation. Check the open menu in both themes in `season-chips.a11y.test.ts`.
2. Put `seasons-window.ts` in `wt-modal` with Cancel and Save in its footer. Reuse its fields,
   `draftScopeFor`, save and refusal handling. Route Cancel and Escape through the modal close
   guard, using `booking-form.ts` for the existing draft prompt pattern. Retain browser Back and
   sidebar protection in `dashboard-app.search-modules.test.ts`. Add the visible date label and
   use the tint’s line colour for the chooser’s swatch. In `season-draft.ts`, compare saved and
   draft starts using `seasonLastDay` for the inclusive end and `seasonOn` for a new season’s
   source week. Name the hours that apply to moved days. A February end gives both dates. A lone
   season runs year-round. Hide the preview for an invalid start. In `season-draft.test.ts`, cover
   an earlier move, crossing a neighbour, wrapping past December, add and the two February dates.
   Assert the preview in `seasons-window.test.ts`, keep the draft and refusal cases, and extend
   `seasons-window.unsaved.test.ts` and `seasons-window.a11y.test.ts` for the modal. Close after
   successful save, re-read the existing watches and restore focus to the chip or Add season.
3. Move the existing impact and refusal flow to `season-delete-dialog.ts`. Keep
   `readSeasonDeleteImpact`, `saveSeasons` and the clock revision refresh. Use the year chip range
   and `seasonReceivers`. Repeat “for” for each department and explain that special-day hours stay.
   Gate the button and handler while impact loads, and preserve the explicit choice after a failed
   read. Close, refresh and focus Add season after a successful delete. Move the existing deletion
   assertions to `season-delete-dialog.test.ts`, covering pending, failed and loaded impact and a
   stale clock. Check the dialog in both themes in `season-delete-dialog.a11y.test.ts`.
4. Remove `seasons-screen.ts`, its two page suites, its registration in `index.ts` and `seasonsPath`
   in `opening-hours-paths.ts`. Use the module’s existing search destinations for Seasons → Calendar.
   `dashboard-app.ts` replaces old addresses with Calendar Year, keeping Calendar permission.
   Check plain and nested old addresses and Seasons/Temporadas search in
   `dashboard-app.search-modules.test.ts`. Update sidebar and registration assertions in
   `dashboard-app.test.ts` and `packages/venue-service/src/dashboard/index.test.ts`. Update
   `strings.ts` and both `apps/server/src/guide/{en,es}/opening-hours.md` guides. Keep `{#seasons}`
   and give the Staffing and Rota paragraphs a shared staffing heading. Trim A1669 in the backlog
   to the Periods slices.

Keep the existing routes and permissions. Run the named suites, `opening-hours-year.test.ts`,
`opening-hours-screen.test.ts` and the guide checks. Compare menu, edit and delete with b1–b3 at
390 px in both themes and check for horizontal scrolling. Send the captures through Lane P and the
watcher for the owner’s decision before landing.

Budget roughly 500 production lines added and 500 removed, and 380 test lines added and 650 removed.
The removed page and its suites account for most deletions. Count relocated assertions on both sides.
