# A1844 · Open a saved season’s Edit window over Calendar

## Reuse search

At `6af7201179`, files below are in `packages/venue-service/src/dashboard/` unless qualified.

- `rg -n 'season-edit|weekHref' apps/dashboard/src packages/venue-service/src/dashboard`
  found the [week link](2026-12-19-g-a1844-season-week-links.md) in `season-chips.ts:170`.
  Reuse its menu handling. Reserve `view/season` for Set hours.
- `rg -n 'new ItemAddress|restoreRename|closeSavedPeriod' apps/dashboard/src packages/venue-service/src/dashboard`
  found Floor plans’ Rename (`floor-plans-screen.ts:359`) and close after draft disposal
  (`periods-list.ts:183`). Use both with Calendar’s URL controller. Leave the shell’s
  `keepUnlisted` in place (`apps/dashboard/src/navigation.ts:209`).

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), owner, 29 Nov 2026 ·
  [Seasons b1 menu and b2 dialog §§4.1–4.2](../specs/2026-11-29-seasons-and-periods-design.md).
  [Calendar s3 §4.6](../specs/2026-11-29-calendar-redesign-design.md) extends Year to Month and Week.
- [A1844 §§2, 4.2–4.4, 6](../specs/2026-12-04-items-open-as-links-design.md), owner, 4 Dec 2026,
  approved in words. Keep the look, wording, order, dates and colours unchanged.

## Pieces used

- `packages/ui/src/{item-edit-link,app-links,item-address,list-refusal-actions}.ts` handle
  clicks, history and notices. Keep `hours-view.ts`’s `formatMonthDay` and `season-tint.ts`.
- `seasons-window.ts` keeps its draft, preview and validation. Reuse
  `packages/ui/src/components/wt-{row-actions,banner,modal,input,colour-chooser,combobox,form-actions,button}.ts`.

## One pull request

Open **Edit name, colour and dates** in another tab to edit that season over the same Calendar view. Back after a plain click closes the editor.

**Red** · Write these tests and run the first two commands below. Expect a button,
no address change and no dialog or notice on direct entry.

1. `season-chips.test.ts` · Check the named Edit link, its address, one activation and trigger focus.
2. `opening-hours-screen.painter.test.ts:374` · “Edit pushes once and Save restores Year”.
   Check one push to Spring’s link with `pushedPaths()`. Keep PUT, refresh and focus checks.
   Add “A fresh Edit link closes to Month in Bar”. Remount Calendar at Spring’s `withBar()` link
   `/opening-hours/view/month/department/d3/date/2026-12-14/month/2026-12/edit-season/spring`.
   Check Spring over Month. Cancel replaces the address, removing only the Edit suffix.
   “Missing and read-only links stay on Month” checks each notice, clean URL and no editor.
   Check Set hours and its decoded return address stay free of the Edit suffix.
   Cover direct entry on plain Calendar, lost edit rights and a stray suffix on Set hours.
3. In `opening-hours-screen.week.test.ts` open the link fresh over Week and keep the week on close.
4. `apps/dashboard/src/dashboard-app.search-modules.test.ts:534` · Change “the real shell
   protects the Calendar season draft”. **Keep editing** retains text and Edit address.
   **Discard** on Back closes to Calendar. Check Forward reopens a clean editor.
   Two Backs then reach Periods or the original `/opening-hours`. Sidebar discard goes straight to Periods.

5. `season-chips.a11y.test.ts` checks the menu’s accessibility.
6. `seasons-window.unsaved.test.ts` checks draft protection.

List checks 2 and 4 separately in the PR’s **Changed test checks** and progress log.
Keep modified and middle clicks in `item-edit-link` and `app-links`, and Back or replace
in `item-address` and `dialog-entry-history`. Calendar checks the wiring.

**Green** · In `season-chips.ts` give only **Edit name, colour and dates** an `editHref(id)`
and `itemEditLink` with Lit content (no icon). Keep `season-edit`. Supply URLs in both
chip fixtures, including `season-chips.a11y.test.ts`.

In `opening-hours-paths.ts` add `edit-season` last in `openingHoursPathFields`. Use
`encodePathSegment` and retain the Calendar view, filters, date, query and fragment.
Put address helpers in `season-edit-address.ts` to stay within the screen cap.
In `opening-hours-screen.ts` use `ItemAddress.open` for saved edits, then follow the address.
In `followUrl`, separate the Edit pair from `contentKey` and `baseHref`. Reconcile the
dialog even when the underlying view is unchanged, and after the first successful read.
Open only on Year (including `/opening-hours`), Month and Week. Clear the pair on
built-in painters. Leave contributed views’ own parameters alone
(`packages/dashboard-kit/src/contract.ts:110–111`). On loss of edit rights close and clear.
Keep drafts across refreshes. On Save or Cancel remove the dialog before
`close` goes Back for a click or replaces a direct entry. Restore chip focus.
For missing or read-only targets `clear` first, then show
`season.not_found` or new `season.edit_not_allowed` via `#seasonRefusals`
(`strings.ts`, English, Spanish and Galician, reason only). Follow `period.edit_not_allowed` for the partial Catalan catalogues.

Run all three to green, including Week, drafts and the 1,750-line screen cap.

```sh
pnpm --filter @waitron/venue-service exec vitest run season-chips.test.ts season-chips.a11y.test.ts opening-hours-screen.painter.test.ts opening-hours-screen.week.test.ts seasons-window.unsaved.test.ts
pnpm --filter @waitron/dashboard exec vitest run dashboard-app.search-modules.test.ts -t 'the real shell protects the Calendar season draft'
pnpm exec vitest run scripts/product-file-size.test.ts scripts/staff-catalogues.test.ts
```

**Scope** · Leave Add, Delete, Set hours, viewer chips, day selection and other links alone.
Update `apps/server/src/guide/{en,es}/opening-hours.md#seasons` and only Calendar’s A1844
lines in `docs/{backlog,backlog/dashboard}.md`. Estimate 75–100 production lines added,
12–20 removed, and 100–135 test lines added, 8–15 removed.

**PR evidence** · Try Ctrl/Cmd-click, middle-click, right-click → Open in new tab and Copy link,
drag and phone hold. Check the original tab stays put. Show local menu and dialog screenshots
in English and Spanish, light and dark, at 390 and 1440 px. Keep them out of Git and Drive.
