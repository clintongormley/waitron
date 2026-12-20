# A2127 · Open special days, photos and captured emails in another tab

## Reuse search

- `rg -n 'rowHref|rowActivate|itemEditLink|ItemAddress' packages/ui/src -g '!*.test.ts'` found that `rowActivate` styles table cells. Email has a list, so use the shared `itemEditLink` with the existing row content.
- `rg -n 'followDayLink|withCalendarOrigin|specialUrl' packages/venue-service/src/dashboard/opening-hours-{day,screen}.ts` found Calendar’s click handler and return address. Keep both.
- `rg -n 'getImage|picker|#followUse' packages/media/src/dashboard/image-library.ts` found a lookup by ID and separate picker behaviour. Keep both.
- `rg -n 'canReadCaptured|getTestEmail' apps/dashboard/src/screens/email-screen.ts` found the guarded reader. Reuse it even for messages outside the first 50.

## Current design

[Current drawings](../../../DESIGN.md#current-drawings) give [Calendar s4 S4b §4.9](../specs/2026-11-29-calendar-redesign-design.md#49-the-day-pop-up-s4-s4b) (29 Nov 2026) and [Image library f1–f3, f8–f10 §§4.1–4.3](../specs/2026-11-28-image-library-design.md) (28 Nov 2026). Keep Preview, the picker and Email’s list as built. The owner approved [real links](../specs/2026-12-04-items-open-as-links-design.md) in words on 4 Dec 2026. Follow [List rows](../../../DESIGN.md#list-rows) and the [rollout](2026-12-04-d-a1844-dashboard-item-links.md) for §4.4 of the real links spec.

## Pieces used

In `packages/ui/src/` reuse `item-edit-link.ts` for menus and messages, `app-links.ts` for modified clicks, `url-state.ts` for encoded IDs and `list-refusal-actions.ts` for notices. Use the existing `href` and `data-own-click` support on `packages/ui-core/src/components/wt-button.ts`. None of these items needs its own drag or hold. Keep both browser gestures.

## Three pull requests

The combined estimate exceeds 400 lines. Run each named test first to see the missing link or failed direct entry, then rerun after wiring it.

**Calendar · 65 production lines, 90 test lines** in `packages/venue-service/src/dashboard/`

- In `opening-hours-day.ts` use `followDayLink` for saved Edit. Close the day box before opening. Pass `withCalendarOrigin(this.specialUrl({ specialDayId, date: null })).href` alongside `weekHref` to share the editor’s encoded return address. Move return handling from `opening-hours-screen.ts` (1,750/1,750) to `opening-hours-paths.ts`. Have `special-day-painter.ts` report missing or denied opening reads to Calendar.
- In `opening-hours-screen.special-day.test.ts` check “Edit returns to the filtered Month”, missing and denied reads, one history step, Back, Forward, Close in a new tab and read-only entry from Periods. Run `opening-hours-screen.unsaved.test.ts` for drafts.

**Photos · 180 production lines, 165 test lines** in `packages/media/src/dashboard/`

- Move list query handling from `image-library.ts` (1,499/1,500) into new `image-address.ts`. Use a module-local `UrlStateController` with `children: { images: { photo: "photo", view: "view" } }` (both keys known, omit `keepUnlisted`) and UI’s `dialog-entry-history.ts` for `/images/photo/<id>` and its `/view/edit` suffix. Keep `menu.manage`. Link thumbnails, menu Edit, Preview’s Edit and Edit photo in `image-upload-results.ts`. Replace Preview on Edit. Picker clicks leave parent history alone. New tabs open the library. **Use image** stays a button.
- Check “Off-page photo opens by ID”, Space, focus and picker isolation in `image-library.test.ts`, batch Edit in `image-library.batch.test.ts`. Let `#saveListView` accept photo paths too. Check that rewriting the list query preserves the photo ID. Replace Preview with the saved list when following a use. Drag a thumbnail and check for no upload overlay or copy. In `apps/dashboard/src/dashboard-app.unsaved-changes.test.ts` check draft protection and Back from Used in to the filtered, sorted page.

**Email · 95 production lines, 125 test lines** in `apps/dashboard/src/`

- Register `/email/message/<id>` in `navigation.ts`. In `screens/email-screen.ts` (625/1,000) replace each message button with one named link. Use UI’s `item-address.ts` for history. Keep the inline body and account link on both entry paths, with Back clearing the message (watcher, 20 Dec 2026 03:32, “Draw nothing new.”). Require `local_capture` and `canReadCaptured` (`person.admin`) before reading and displaying.
- In `screens/email-screen.test.ts` check “Older message opens by ID”, no read when denied, late replies after permission loss and retry. Check accessibility in `screens/email-screen.a11y.test.ts` and manager versus admin in `dashboard-app.test.ts`. Rebase if D’s A1799 lands first.

**Photos and Email** · In `image-library.test.ts` and `screens/email-screen.test.ts` respectively, check one push per open, a typed address and late replies. Leave Back, Forward and Close on a fresh entry to `packages/ui/src/dialog-entry-history.test.ts`. In the Photos PR update C122 in `docs/backlog/dashboard.md` and note that Translations could link directly to the photo.

**Each PR** · Missing or forbidden items leave the permitted list with one localized reason from each module’s `strings.ts` or Email’s `i18n/codes.ts`. Keep temporary failures retryable. Show local English and Spanish phone and desktop screenshots in both themes. Try Ctrl/Cmd-click, middle-click and the right-click menu. The new tab shows the item with its list and the original stays put.

Update the matching `apps/server/src/guide/{en,es}/{opening-hours,content-and-images,email}.md` and A1844 in `docs/{backlog,backlog/dashboard}.md`. Leave day selection, Add, delivery retries, Products and Translations alone.
