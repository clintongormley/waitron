# A2693 — Contracts and rota rules, step 3: what each person cannot do or prefers, and Add rule for this week… · 30 December 2026

Third of seven plans for [the approved design](../specs/2026-12-30-contracts-and-rota-rules-design.md). Needs [A2692](2026-12-30-a2692-contracts-page.md). The approval and "Every plan of the seven follows these" are in [A2691](2026-12-30-a2691-work-rules.md). Design sections: "Limits", "For a short time", "From the Rota", "Each warning names its source", "Data, in outline".

It adds no `RuleKey`: after it the profile's window shows the same five rules as after step 2.

## Reuse search

- `rg -n -w "availability" packages/workforce apps/server/src scripts` — the unused `availability` table and everything that lists it. It goes, and `person_limits` takes its place in each list.
- `rg -n "blockSpan|minuteOfServiceDay" packages` — `packages/venue-service/src/service-range.ts` has `rangeSpan`, the same sum as staffing's `blockSpan`: times counted from the changeover, 00:00 as an end. Workforce already depends on venue-service, so that file gets an export and nothing is written a third time.
- `rg -n "BusinessDayClock" packages/shared/src` — `business-day-clock.ts` is plain data with the time zone and every changeover, and `businessDayBounds` gives a day's two ends. The checks take it as it is.
- `rg -n "localTimeOccurrences" packages/venue-service/src` — `hours-occurrences.ts`, for a time that comes twice or not at all when the clock changes.
- `rg -l "togglePill" packages apps` — `packages/ui/src/toggle-pill.ts`, as `calendar-selection.ts` uses it for days.
- `rg -n "timeOfDay" packages/db/src` — the column for a time without a date, as in `opening-hours.ts`.
- `rg -n "formatWeekday|conjunctionList" packages/shared/src` — the pills' short names, and "and" in each language. No helper says "on Tuesdays" or "Monday to Friday": new, in part 1b.
- `rg -n "step=" packages/staffing/src/dashboard` — `shift-edit-dialog.ts` has the time fields with 15-minute steps.

**Current design** (owner, 30 December 2026). `~/waitron-campaign-shared/mockups/2026-12-30-contracts-and-rota-rules/`: `pictures/` 02 (the list's Custom rules column), 03b (the Custom rules card), 06 (Add rule with days), 16, 16b, 16c (the menu and the window over the Rota), 20, 21 and 22 (the warnings). `design.md`: "Custom rules", "Warnings", "⋮ beside each name". Not drawn: the two dates in a row's grey line, whose words are in the design; errors in the fields; a whole-day "Prefers to work" in the picker (point 6).

**Pieces used.** From step 2, `packages/workforce/src/dashboard/`: `custom-rules-card.ts`, `rule-window.ts`, `contract-window.ts`, `contracts-list.ts`, `contracts-client.ts`; `packages/staffing/src/dashboard/`: `rota-person-menu.ts`, `rota-warning-list.ts`, `rota-warnings.ts`, `rota-cards.ts`, `slot-picker.ts`. `packages/ui/src/`: `toggle-pill.ts`, `components/wt-{modal,form-actions,combobox,switch,input,button,row-actions}.ts`. **New:** no component.

## Names the later plans rely on

```ts
// packages/workforce/src/person-limits.ts — types and checks browser-safe (export "./person-limits")
export type LimitKind = "cannot" | "works_only" | "prefers_not" | "prefers";
export interface LimitValues { kind: LimitKind; weekdays: number[];            // 0 = Sunday, at least one, sorted, no repeats
  startsAt: string | null; endsAt: string | null;                              // HH:MM, both null = all day
  fromDate: string | null; untilDate: string | null }                          // business days, both inclusive
export interface PersonLimit extends LimitValues { id: string; personId: string }
export function isExpired(limit: LimitValues, today: string): boolean;          // its last day has passed

// packages/workforce/src/work-rules.ts
WorkRulesData.limits: PersonLimit[];                                            // filled by readWorkRules, in work-rules-read.ts
RuleSource gains { kind: "limit" };

// packages/workforce/src/roster-validation.ts
validateRoster(shifts, { data, weeks, clock: BusinessDayClock })                // clock is new; step 4 uses it too
RosterBreach gains { kind: "limit"; personId; shiftId; businessDay; limits: PersonLimit[]; preference: boolean; source: { kind: "limit" } }

// packages/workforce/src/dashboard/limit-text.ts — export "./dashboard/limit-text", used by the card, the list and the Rota
export function limitKindText(kind: LimitKind): string;                         // "Cannot work"
export function limitWhenText(limit: LimitValues, options?: { dates: boolean }): string; // "Tuesdays and Wednesdays, 19:00–00:00, 4 – 10 Jan 2027"
export function limitSentence(limits: readonly LimitValues[]): string;          // "Cannot work on Tuesdays."
```

The answer of `GET /management-api/roster/breaches` gains `clock`. In `GET /management-api/contracts` and `/:personId`, each person gains `limits`. `PUT /management-api/contracts/:personId` takes `limits?: (LimitValues & { id: string | null })[]`, the person's whole set; without the key, the limits stay. `POST /management-api/contracts/:personId/limits` takes one `LimitValues` and answers `{ revision, limit }`. Refusal: `person_limit.invalid` 400 `{ field }`.

## Points this plan settles

1. **A time after midnight** belongs to the evening before: on Friday, 19:00–02:00 ends on Saturday morning. A pair that does not run forward inside one business day is refused, at the end time. Equal times are refused: the whole day has its switch. If the changeover is moved later on, a limit that would cross it ends there, as a staffing need does.
2. **A shift that touches two business days** is compared on each of them.
3. **Overlap.** For Cannot work and Prefers not to work, any part of the shift inside warns; only touching does not. For Works only, any part outside every entry in force that day warns, once, and the sentence names all entries. Entries whose dates do not cover the day do not count: with no other Works only, the day is free.
4. **Prefers to work with times** warns only on a ticked day, and only when part of the shift is outside every such time of that day.
5. **One warning for each limit and shift,** except Works only (point 3) and Prefers to work, which are read together. Each shift card keeps its own sentences. In the warning list and its count, show an identical personal limit sentence only once per person, even across shifts (watcher, 31 December 2026, 01:23).
6. **In the person's favour.** For a whole-day Prefers to work that covers the slot's day, the picker shows "Prefers to work on Saturdays." in grey, not amber. It is no warning, changes no count, and does not change the order of the people.
7. **An expired limit** is in the server's answer, because a save sends the whole set, but no list or count shows it. It cannot be removed from the window; nothing on screen refers to it.
8. **The two saves.** A limit added on the Rota raises the person's contract revision. So a contract window that was already open is refused on Save, and cannot wipe it.
9. **The words for days.** Three or more days next to each other read "Monday to Friday", Monday first; all seven "Every day"; others are listed. Two days are always listed.

## 1a. The table and its routes — full review (migration)

`person_limits`: `id`, `person_id` (restrict), `kind`, `weekdays` (json), `starts_at` and `ends_at` (`timeOfDay`, null), `from_date` and `until_date` (null), `created_by_person_id`, `created_at`; index on `person_id`. Checks: both times or neither, times not equal, `until_date` not before `from_date`. `parseLimit` is the only way in, for the routes and for an imported file; it needs 15-minute steps and names the field. The routes also give it the changeover in force, for point 1. An import does not: a venue can hold a limit that a later changeover crosses, and its own file must still load.

Remove `availability` from `schema/`, `index.ts`, `classification.ts`, `configuration-transfer.ts`, `personal-data.ts`, `backup-verification.ts`, the readme words, `scripts/transferred-fields.ts`, `scripts/schema-constraints.test.ts` and the fixtures, and put `person_limits` there. The person's data copy has every limit, also those over.

The data protection guide names availability in every guide language: it says instead the days and times a person cannot work or prefers.

`rangeSpan` is exported as `@waitron/venue-service/service-range`.

The routes above. Every save is one transaction with the revision. Somebody without a contract saves `contracts: []` with limits. The two subscriptions of step 2 and the Rota's warnings depend on the new table.

**Tests** — `person-limits.test.ts`: refused with their field are no day, day 7, a repeated day, one time only, 19:05, 19:00–19:00, 22:00–12:00, an end date before the start; 22:00–05:00 is accepted. `contracts.test.ts`: saving without `limits` keeps them; a limit's id of another person is refused; a contract save with the revision from before a POST is refused and both limits are still there. `contracts-routes.test.ts`: the new route without the right 403. `personal-data.test.ts`, `configuration-transfer.test.ts`, `migrations.test.ts`. `cloud-remote-management.test.ts`: the new route answers through Waitron Cloud.

```text
Land-check:
product: 230-460
tests: 220-460
files:
- docs/superpowers/plans/2026-12-30-a2693-personal-limits.md
- packages/workforce/src/*.ts
- packages/workforce/src/schema/*.ts
- packages/workforce/src/dashboard/live-queries*.ts
- packages/workforce/drizzle/**
- packages/workforce/test/*.ts
- packages/workforce/package.json
- packages/venue-service/package.json
- packages/composition/src/*.test.ts
- packages/provisioning/src/*.ts
- packages/provisioning/test/*.ts
- packages/diagnostics/src/path-patterns*.ts
- packages/country-es/test-fixtures/demo/**
- apps/server/src/*.ts
- apps/server/src/i18n/personal-data-readme*.ts
- apps/server/src/guide/*/data-protection.md
- apps/dashboard/src/i18n/codes*.ts
- apps/dashboard/src/api/live-queries*.ts
- packages/db/src/english-only*.ts
- docs/developers/conventions-data.md
- scripts/*.ts
- scripts/*.json
```

## 1b. The checks and their words — wider read

`limit-checks.ts` holds the check; `validateRoster` calls it for everybody, with or without a contract or profile. The browser and the server pass the same clock.

`limit-text.ts` comes here, and `breachText` on the Rota returns its `limitSentence`: from the moment a limit can break, the Rota has its words. So do the two colours: a broken rule is red, an unmet preference amber, on the card and in the list. The menu, the picker and the colour of the number are part 3.

**Tests** — `limit-checks.test.ts`, changeover 05:00, Europe/Madrid: Cannot work on Tuesdays: a shift on Tuesday warns, on Monday not, Monday 20:00 to Tuesday 02:00 not, Wednesday 00:30–02:00 of Tuesday's business day warns; Cannot work 19:00–00:00: 16:00–19:00 no, 16:00–19:15 yes, 00:00–02:00 no; Works only Monday to Thursday 09:00–14:00 plus Fridays 19:00–00:00: Monday 09:00–14:00 and Friday 19:00–00:00 are fine, Monday 09:00–14:15, Friday 12:00–16:00 and any Saturday warn once with both entries; two entries that touch, 09:00–14:00 and 14:00–18:00, allow 10:00–17:00; a Works only until 10 January leaves 11 January free; Prefers not to work on Sundays is `preference: true`; Prefers to work on Saturdays never warns; Prefers to work on Saturdays 09:00–14:00 warns for Saturday 19:00 and not for Friday 19:00; nobody's contract or profile needed; Tuesday and Wednesday 19:00–00:00 from 4 to 10 January 2027 warns on 5 and 6 January, not on 29 December or 12 January, and still warns when that week is read in March; Cannot work on Saturdays 00:00–04:00, in the nights before 28 March and 31 October 2027: a shift from 04:00 does not warn, one that ends at 00:30 does. `limit-text.test.ts`, in English and Spanish by value: "Cannot work on Tuesdays." / «No puede trabajar los martes.»; "Prefers not to work on Sundays."; "Works only Monday to Thursday, 09:00–14:00, and Fridays, 19:00–00:00."; Tuesdays and Wednesdays; Monday, Wednesday and Friday; Saturday, Sunday and Monday as a list; every day; dates in one month, across two months, across a year, only from, only until. `rota-warnings.test.ts`: a stored limit gives its sentence in the list of warnings, a wish in amber and a rule in red. `roster-browser.test.ts`: `limit-checks.ts` and `person-limits.ts` join its files, with `@waitron/shared`, `@waitron/country` and `@waitron/venue-service/service-range` as the only packages they may import.

```text
Land-check:
product: 200-420
tests: 280-600
files:
- packages/workforce/src/*.ts
- packages/workforce/src/dashboard/**
- packages/workforce/package.json
- packages/staffing/src/*.ts
- packages/staffing/src/dashboard/**
- packages/staffing/src/testing/*.ts
- apps/server/src/workforce-api*.ts
- packages/db/src/english-only*.ts
- scripts/*.ts
- scripts/*.json
```

## 2. Limits in the contract window and the list — light review, lane P

The Custom rules card is now always there, also without a contract or a profile; empty, it says "None". Limits stand first, by their first weekday from Monday and then by time: the kind in bold, the days, times and dates in grey under it, **Remove** at the right, named in full ("Remove: Cannot work on Tuesdays"). Then the profile's rules that differ, as step 2 drew them.

**Add rule** (06): **Rule** lists the four kinds and then the profile's rules; without a profile, only the four. For a kind: **Days** (pills, Monday first, required), **All day** (on at first), **Start time** and **End time** (required when All day is off, side by side where there is room), **From date** and **Until date**. Choosing another kind keeps what was entered. It ends in **Done**. The window for earlier or later dates lists and offers only the profile's rules.

Save asks **Applies from** only when the terms changed; a limit alone asks nothing. When both changed, the date window opens and the date applies to the terms.

The list's **Custom rules** column shows the first of the card's order and "+2" for the rest: "Cannot work on Tuesdays +2". Expired ones are not counted.

**Tests** — `rule-window.test.ts`: no day and no times each mark their field; All day switched on again sends null times; 00:00 as the end is accepted; without a profile only four choices. `custom-rules-card.test.ts`: order; "None"; a limit until yesterday is not there, one until today is; removing it and Save sends the set without it. `contract-window.test.ts`: somebody without a contract saves one limit and still has no contract; a limit alone opens no date window; one Save with a new limit and 10 hours of rest, from 1 February: the limit has no date and the terms start on 1 February. `contracts-list.test.ts`: "+2", and an expired one left out. `.a11y`, `.unsaved`, `.save-state`.

```text
Land-check:
product: 260-560
tests: 320-700
files:
- packages/workforce/src/dashboard/**
- packages/workforce/package.json
- packages/db/src/english-only*.ts
- scripts/*.json
```

## 3. The Rota: warnings in two colours, and Add rule for this week… — light review, lane P

The two colours of part 1b also hold in the picker (21) and in Publish (22). The number of warnings counts both. With only preferences the number is amber; with any broken rule, red. The picker adds point 6's grey line.

**Add rule for this week…** in `rota-person-menu.ts`, under Open contract… (16b). It opens `rule-window.ts` over the Rota (16c): the person's name in grey under the title, only the four kinds, both dates filled in with Monday and Sunday of the week on screen, and **Save**. It stores at once; the window closes and the warning shows without a reload. A refusal keeps the window and what was typed. It is there at both widths, on a draft, a published and an empty week, and for people without a contract.

"No warnings" may now also be said when somebody on that rota has a limit but nobody a contract, because something was checked.

Guides: the section `{#contracts}` of `staff.md` gains limits, and the Rota's section the menu's entry, in every guide language. Delete A587 from `docs/backlog/workforce.md` and its mentions in A585 and the planner's entry.

**Tests** — `rota-warnings.test.ts`: the limit's sentence; a candidate on Tuesday adds it and one on Monday does not. `rota-by-person.test.ts` and `rota-day.test.ts`: red and amber by token, both on one shift. `rota-view.test.ts`: the number amber with one preference, red with a rule as well; "No warnings" with one limit and no contract. `slot-picker.test.ts`: the grey line on Saturday only, and the number of warnings the same. `rota-person-menu.test.ts`: the entry with and without the right, on a published week. `rota-add-rule.test.ts`: dates 11 and 17 January 2027 on that week; Save posts once and the Tuesday card shows the sentence after the live update; a failed save keeps 19:00; for Sofía, without a contract, the rule is stored and Contracts still shows No contract. `guide-content.test.ts`.

```text
Land-check:
product: 180-420
tests: 260-580
files:
- packages/staffing/src/dashboard/**
- packages/workforce/src/dashboard/**
- packages/workforce/package.json
- apps/server/src/guide/*/staff.md
- packages/db/src/english-only*.ts
- docs/backlog.md
- docs/backlog/workforce.md
- scripts/*.json
```

## Review Focus

- Work after midnight, on both sides of the changeover, and a limit that ends at 00:00 (part 1b).
- Works only: several entries, dates, and the days nobody ticked (part 1b).
- A limit over yesterday: gone from the card and the count, still a warning in its own week, still in the person's data (parts 1a to 2).
- Two managers: one with the contract window open, one adding a rule on the Rota (parts 1a and 3).
- Somebody without a contract keeps none after saving a limit (parts 2 and 3).
- No screen asks or stores the reason for a limit.
