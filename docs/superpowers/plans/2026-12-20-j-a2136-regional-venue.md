# A2136 · Calendar and floor plans in Catalan and Valencian

## Reuse search

- At `ec1b01bf06`, `comm -23` found 699 English keys missing from Catalan in `packages/venue-service/src/dashboard/strings.ts`. Extend its registered maps. Reuse `packages/dashboard-kit/src/i18n.ts` and `i18n/calendar-colour-names.ts`. Check maps directly so English fallback cannot hide gaps.
- Searching `floor_plan_editor` and `table.booked` in `apps/dashboard/src/i18n/` found the editor in `strings.ts`, separate from Venue Service’s list. Follow `strings/floor-plan-editor-gl.ts` for composition. Keep `codes.ts`’s existing refusals, including the reason deletion fails.
- Match `apps/till/src/i18n/strings/floor.ts` on *taula*, *plànol*, *Uneix/Unix taules* and `seat.booking_warning`, preserving saved names. Follow K’s C125 Dashboard menu, menu editor and VAT return fix reports. Use and check inherited wording for *este, ací, hui, seua, Afig, Obri, Busca, Introduïx, Guarda*. Distinguish *Trau* from *Elimina*. Use *servidor* for the box. Avoid *bucket* and *contenidor* in sentences. Refusals give only the cause.

## Current design

Keep [Formats, Patterns and current drawings](../../../DESIGN.md#current-drawings). Owner approvals in 2026 apply to the following frames and spec sections.

- 29 Nov · [Calendar §3](../specs/2026-11-29-calendar-redesign-design.md) q1b, q2–4, q4b, s2–4, h1, d1, m1 and [Seasons §4](../specs/2026-11-29-seasons-and-periods-design.md) b1–3, p3–5. Keep [period editor §2](../specs/2026-11-30-a1712-period-editor-cards.md) e-* (30 Nov), [Periods §§1–2](../specs/2026-12-01-periods-headings-and-now.md) desktop-2130/1430 (1 Dec), phone Now at row end (11 Dec) and one-of-each round 10 switches (2 Dec).
- 29 Nov · [Departments and zones §3](../specs/2026-11-29-departments-and-zones-design.md) and [Floor plans §3](../specs/2026-11-29-floor-plans-design.md) f1–6. Keep Tables `tables` (A1650 §§4–5, 28 Nov), Service B (joined buttons, 30 Nov), phone lists (7–12 Dec) and the editor’s booking warnings as built (#6486).

## Pieces used

Keep Venue Service’s `hours-view.ts`, `calendar-grid.ts` and `painter-frame.ts` for dates, days and hours. Reuse `packages/ui/src/{period-stepper,first-read-notice,empty-read-message}.ts` and `components/wt-{segmented-control,data-table,row-actions,dialog,input,form-actions,sheet,floor-plan-canvas}.ts` for navigation, notices, rows, forms and layout. Dashboard’s `screens/floor-plan-editor.ts` keeps the warning box.

## Two staged pull requests

[Stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan) · [Staff plan](2026-12-01-c125-4a-regional-staff.md) · [K’s split](2026-12-19-k-c125-4a-remaining.md) · [Wording decision](../../backlog/languages.md#the-translations-need-a-native-or-official-check). Reviewers preview each topic with `setLocale`. Staff choices stay English and Spanish. Leave `packages/shared/src/locales.ts`, Help, fiscal PR 12 and release untouched. In PR 10 reuse the Catalan and Galician selection from `painter-labels.ts` in `hours-view.ts`’s `formatLocale` and remove the duplicate `listLocale`. First show in `hours-view.test.ts` that both regional lists wrongly join names with “and”, then check “i”. Keep other languages unchanged.

- [ ] **10 · Calendar** (about 665 product lines, 40 test lines). In Venue Service’s `strings.ts` fill 453 gaps across Calendar, year/month/week/day, seasons, special days, holidays, opening hours, paint/painter, periods and menu timetable. Include `nav.calendar`, `nav.menu_timetable`, `venue.day.*`, `venue.business_day_hours_conflict`, `venue.delete_irreversible` and `inherit.value`. For A2127 (#6503) add `special.not_found` and `special.view_denied`, retaining the existing Catalan and Valencian `season.not_found`. For `painter.keyboard_keys`, check the exact ordered keycaps with Intro, Maj and Supr in both languages, including repeated arrows. Keep English and Galician checks intact. Run `pnpm --filter @waitron/venue-service exec vitest run hours-view periods-list opening-hours-screen.special-day`.
  In Staff rota, `packages/staffing/src/dashboard/painter-parts.ts` will also join Catalan and Valencian names with “i”. Its sibling `role-initials.ts` uses the same locale to split and capitalise letters. Run `pnpm --filter @waitron/staffing exec vitest run role-initials`.
- [ ] **11 · Floor** (about 440 product lines, 15 test lines). Complete the remaining 246 Venue Service entries for departments, zones, tables, inheritance and floor plans. Add the 56 editor labels in new `apps/dashboard/src/i18n/strings/floor-plan-editor.ts` and merge both maps in `apps/dashboard/src/i18n/strings.ts`. Run `pnpm --filter @waitron/dashboard exec vitest run floor-plan-editor` and `pnpm --filter @waitron/venue-service exec vitest run departments-list floor-plans-screen`.

**Each PR** · First register the English topic, Catalan base and only differing Valencian overrides in `scripts/staff-catalogues.test.ts`. In 10 select prefixes `calendar year month week day season special holidays opening hours paint painter period menu` plus the named extras above. In 11 replace that selection with all Venue Service keys (remaining `venue.*`, `floor_plans.*`, `nav.departments_zones`, `nav.floor_plans`, `inherit.choice`) and extend `dashboardFloor` to both locales. Run `pnpm exec vitest run scripts/staff-catalogues.test.ts` before and after translation. Expect missing keys, then complete nonblank entries including plural pairs, matching placeholders, tags and links. Add no screen tests.

Update C125 in `docs/backlog.md` and `docs/backlog/languages.md`. Show Lane P local Calendar then floor editor pictures in `ca-ES` and `ca-ES-valencia`, light and dark at 390 and 1280 px. Check notices, wrapping and button names. Lane J lands each after review and current-head CI. On landing 11, tell Lane I in READY that Table service Help PRs 32–33 can use the editor labels.

## PR 11 · Floor

Land-check:
product: 400-480
tests: 10-20
files:
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/floor-plan-editor.ts
- packages/venue-service/src/dashboard/strings.ts
- scripts/staff-catalogues.test.ts
- docs/backlog.md
- docs/backlog/languages.md
- docs/superpowers/plans/2026-12-20-j-a2136-regional-venue.md
