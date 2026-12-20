# A1844 · Open the item from Translations

## Reuse search

- `rg -n 'translationEditorHref|photoHref|reasonHref|unitAddress|courseAddress' apps/dashboard/src packages` found one link builder for rows and suggestion notes. Extend it. Keep the native links and `packages/ui/src/app-links.ts` for ordinary clicks, unsaved edits and browser gestures.
- **Keep the module href at list level.** Media’s `module.ts:40–49` and Adjustments’ `operations.ts:75–82` supply one address per kind. `packages/menu/src/content-translation-pages.ts:222` copies it onto rows. Suggestion notes carry `itemId` and no address (`content-suggestion-store.ts:361–369`). Build both links from the item ID in Dashboard. Keep the server contract. A new dashboard callback per module would add an interface for two helpers already available.

## Current design

- Owner, 4 Dec 2026, #5094 and `2026-12-04-items-open-as-links-design.md` §§2, 4.4. Follow `DESIGN.md` → List rows and Pop-ups, sheets and dialogs. Keep Language names formatting.
- Current drawings, owner, 28 Nov 2026 (specs dated 2026-11-28) — `languages-split/7` (languages-and-translations §4.5), `units-screen/units-edit` (units-screen §4.2), `courses-fire-hold/list,open,phone` (A1650 §§4–5.1), `image-library/f1,f8,f9` (image-library §4.1). Owner, 29 Nov, `cancellations-and-comps/c1–c3,c5` (cancellations-and-discounts §3, Choosing one supersedes c5’s round buttons). Keep main’s unframed windows and all styling.

## Pieces used

- `content-translations-window.ts` draws rows and Open. `content-translations-dialog.ts` keeps filters, paging and review with `content-suggestions-bar.ts`, `dashboard-read-notice.ts`, `empty-read-message.ts` and `wt-{modal,combobox,input,switch,button,form-actions}.ts` for the window, fields, actions and errors.
- Pass `row.id` unchanged to each helper (`content-translation-candidates.ts:125–139`). Courses translates `kitchen_courses.customer_names`. Rename edits the staff name.

| Kind | Existing address helper | Window |
|---|---|---|
| image | `image-address.ts` · `photoHref(id)` | Photo preview in `image-library.ts` |
| unit | `units-address.ts` · `unitAddress("unit", id)` | Edit unit in `unit-form.ts` |
| course | `courses-address.ts` · `courseAddress("names", id)` | Customer-facing names in `course-names-dialog.ts` |
| adjustment_reason | `reasons-address.ts` · `reasonHref(id)` | Cancel or discount editor in `reasons-screen.ts` |

## One pull request after watcher clearance

Recommend Preview because the queue names `photoHref(id)` and Open shows the saved photo. Edit there opens the name fields (`photoHref(id, true)` would skip Preview). Keep each destination’s existing missing-item and permission notices.

- [ ] In `content-translations-dialog.test.ts`, extend “retains every editor address” and “shows the kinds” to check each named link against `/images/photo/photo`, `/units/unit/unit-1`, `/courses/names/first`, `/adjustment-reasons/reason/breakage`. Extend “keeps a %s note’s exact editor link” in the fixes suite to all four kinds without a supplied href. Check a space becomes `%20` once.
- [ ] In `dashboard-app.test.ts`, “opens the translated %s in a fresh dashboard” sets each generated address before mounting with `stubApi` and the existing module requests. Check the selected item over its list and that closing leaves the list. Exercise both reason types.
- [ ] Run `pnpm --filter @waitron/dashboard exec vitest run content-translations-dialog dashboard-app.test.ts courses-screen.test.ts`. Expect list or empty links first. Keep “shows the list and a notice for %s” green for a missing course’s names and a refused rename (courses-screen.test.ts:235–250). Re-export `photoHref` and `reasonHref` through their respective public `./dashboard` entries and `@waitron/dashboard-modules` using public exports throughout. Use all four helpers in `translationEditorHref`. Preserve other destinations, permissions and history. Rerun to green.
- [ ] Update the four guides and replace A1844’s C122 sentence. Manually check with Playwright that Open keeps the translation draft on the lane demo. Ctrl/Cmd-click each link, verify the named window in the new tab and the draft in the first, then check an ordinary click. Attach English and Spanish phone and desktop screenshots in both themes to the PR. Request lane P review and file a landing request when finish-branch opens the PR.

```
Land-check:
product: 10-18
tests: 55-105
files:
- apps/dashboard/src/widgets/content-translations-window.ts
- apps/dashboard/src/widgets/content-translations-dialog.test.ts
- apps/dashboard/src/widgets/content-translations-dialog.fixes.test.ts
- apps/dashboard/src/dashboard-app.test.ts
- packages/media/src/dashboard/index.ts
- packages/adjustments/src/dashboard/index.ts
- packages/dashboard-modules/src/index.ts
- apps/server/src/guide/*/content-and-images.md
- docs/backlog/dashboard.md
- docs/superpowers/plans/2026-12-20-d-a1844-translations.md
```
