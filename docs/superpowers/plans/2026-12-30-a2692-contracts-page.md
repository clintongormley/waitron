# A2692 — Contracts and rota rules, step 2: the Contracts page, rule profiles, and the Rota's two layouts · 30 December 2026

Second of seven plans for [the approved design](../specs/2026-12-30-contracts-and-rota-rules-design.md). Needs [A2691](2026-12-30-a2691-work-rules.md), whose names, approval and "Every plan of the seven follows these" apply here. Design sections: "The screens" (Contracts, Rule profiles, The Rota), "When something goes wrong", "How it is tested".

No pay and no cost (step 5), no limits (step 3), no new checks (step 4), no Before Waitron (step 6). The drawings show all of them at once: leave out what belongs to a later step, with no empty space and no disabled field in its place.

## Reuse search

- `rg -n "settingsCard|settingsRows" apps packages` — `apps/dashboard/src/widgets/settings-card.ts`, used by the Venue settings panels. Moved to `packages/ui/src/settings-card.ts`, because a module cannot import from the app; its users change their import.
- `rg -n -i "reload" apps/dashboard/src/widgets/person-edit.ts` — Edit user's refusal: the red line at the foot, what was typed kept, **Reload** beside Cancel. Same behaviour here.
- `rg -n "ItemAddress|DialogEntryHistory" packages/ui/src` — `item-address.ts` and `dialog-entry-history.ts` give a window its own address and make Back work. Used as they are, as in Staff roles.
- `rg -n "wt-delete-dialog" packages apps` — `packages/ui-core/src/components/wt-delete-dialog.ts` with `closeOnly` and the `blocked-detail` slot. Used as it is.
- `rg -n "holderNames|rowLinkColumn|phoneRow" packages/ui docs/developers/shared-pieces.md` — `wt-data-table` with `rowHref`, `phoneRow` and `rowLinkColumn` draws both lists.
- `rg -n "draftScopeFor|saveActionState|FormFeedback" packages/staffing/src/dashboard` — `staff-role-dialog.ts` is the nearest window in a module: same draft, save and feedback handling.
- `rg -n "parseDecimalInput" packages` — `packages/ui-core/src/decimal-input.ts`. The number field uses it for 37,5.
- `rg -n "candidateWarnings|publishIssues|weekBreaches|attentionTargets|chosenShow" packages/staffing/src/dashboard` — the Rota's warnings, counts and Show, extended in parts 5 to 7. Double booking and approved leave (`rota-conflicts.ts`, A2678) join the list; nothing of them is built again.
- `rg -n "localStorage" packages/ui/src packages/dashboard-kit/src` — `theme-choice.ts` shows how a browser keeps a choice.
- Not used: the server paging of the Users list (`apps/server/src/management-staff-routes.ts`). A venue's people fit in one answer, and the filter by profile needs them all.

**Current design** (owner, 30 December 2026). `~/waitron-campaign-shared/mockups/2026-12-30-contracts-and-rota-rules/`: `design.md` and `pictures/<scene>-<en|es>-<light|dark>-<1280|390>.png`; `source/page.ts` and `source/serve.mjs` show the structure. Scenes: 02, 03b, 05b, 07, 08, 08b, 09 (Contracts); 10, 11, 11b, 12, 12b, 12c, 12d, 12e, 13 (Rule profiles); 15 (Users); 16, 16b, 16d, 16e, 16f, 17, 17b, 20, 21, 22, 23 (Rota). 02, 03b and 23 are the ones without pay, so they are what this step looks like. `design.md`, "Not drawn", names what has no picture; those follow the pieces below and get a look from lane P.

**Pieces used.** `packages/ui/src/`: `settings-card.ts` (moved), `item-address.ts`, `dialog-entry-history.ts`, `item-edit-link.ts`, `row-activate.ts`, `list-refusal-actions.ts`, `first-read-notice.ts`, `empty-read-message.ts`, `period-stepper.ts`, and `components/wt-{tabs,data-table,data-table-phone-row,card,modal,dialog,form-actions,button,input,combobox,segmented-control,number-stepper,switch,disclosure,lozenge,delete-dialog,row-actions}.ts`. `packages/staffing/src/dashboard/rota-popup.ts` for the picker. **New:** the `menu-contract` icon (`wt-icon.ts`), and the rule line (a switch with its figure at the right), which stays in `packages/workforce/src/dashboard/rule-fields.ts` until a second screen needs it.

## Names the later plans rely on

```ts
// packages/workforce/src/shown-rules.ts — browser-safe
export const SHOWN_RULES: readonly RuleKey[];   // this step: maxDayMinutes, maxWeekMinutes, maxExtraWeekMinutes, minRestMinutes, split
export const NOT_SWITCHABLE: readonly RuleKey[]; // rules without "Check this rule", whose null has no meaning or another one; split here, steps 4, 5 and 6 add theirs

// packages/workforce/src/dated-changes.ts — browser-safe, for contract terms and profile versions alike
export interface Dated { id: string | null; startsOn: string }
export function inForce<T extends Dated>(rows: readonly T[], day: string): T | undefined;
export function applyFrom<T extends Dated>(rows: readonly T[], day: string, values: Omit<T, keyof Dated>): T[]; // same day replaces, another day adds
export function nextAfter<T extends Dated>(rows: readonly T[], day: string): T | undefined;

// packages/workforce/src/contracts.ts and contracts-routes.ts
export interface ContractDraft { id: string | null; startDate: string; endDate: string | null;
  terms: (Dated & { fullTime: boolean; minutesPerWeek: number; profileId: string | null; differences: RuleDifferences })[] }
export const WORKFORCE_ROUTES: ModuleRoutes; // on the module's description in packages/composition/src/modules.ts, as STAFFING_ROUTES is

// packages/workforce/src/dashboard/contracts-address.ts — export "./dashboard/contracts-address"
export const contractsHref = "/contracts";
export function contractHref(personId: string): string;     // /contracts/person/<id>
export function ruleProfileHref(profileId: string): string; // /contracts/view/profiles/profile/<id>
```

| Route (all `schedule.manage`) | Answers or takes |
| --- | --- |
| `GET /management-api/contracts` | `{ today, people: { personId, name, status, contracts }[], profiles: { id, name }[] }` |
| `GET /management-api/contracts/:personId` | `{ today, person, revision, contracts, profiles }`, profiles with their versions |
| `PUT /management-api/contracts/:personId` | `{ revision, contracts: ContractDraft[] }`, the person's whole set |
| `GET /management-api/rule-profiles` | `{ today, venue: { revision, break }, start, profiles: { id, name, revision, versions, uses: { personId, from, before }[] }[] }` |
| `POST /management-api/rule-profiles` | `{ name, figures }` |
| `PUT /management-api/rule-profiles/venue-rules` | `{ revision, break }`. Registered before the next one, which would take it |
| `PUT /management-api/rule-profiles/:id` | `{ revision, name, versions: { id, startsOn, figures }[] }` |
| `DELETE /management-api/rule-profiles/:id` | — |

Refusals: `contract.changed` 409, `contract.overlaps` 409 `{ startDate, endDate }` of the other one, `contract.started` 409, `contract.start_closed` 409 when a later start would leave out days in a closed month, `contract.invalid` 400 `{ field }`, `rule_profile.changed` 409, `rule_profile.name_taken` 409, `rule_profile.in_use` 409 `{ people }`, `rule_profile.not_found` 404, `person.not_found` 404.

Screen files, in `packages/workforce/src/dashboard/`: `contracts-screen.ts`, `contracts-list.ts`, `contract-window.ts`, `changes-card.ts` (the Changes card and the Save changes window, for both), `custom-rules-card.ts`, `rule-window.ts` (Add rule), `rule-fields.ts` (one entry for each `RuleKey`: its words, field, figure as text), `rule-profiles-tab.ts`, `rule-profile-window.ts`, `venue-rules-window.ts`, `contracts-client.ts`, `i18n/strings/contracts.ts`. Step 5 adds its Pay card to `contract-window.ts` between Contract and Custom rules, step 6 Before Waitron between Custom rules and Changes.

## Which rules the window shows, step by step

A profile always stores all its figures, copied from the country pack when it is made. The window, Custom rules and Add rule draw only `SHOWN_RULES`, and a save takes only those keys: the others keep what is stored. So no field does nothing, and a later step only adds its keys and fields.

| Step | Added to the profile's window |
| --- | --- |
| 2 | Most hours in a day, in a week, most extra hours in a week; rest between working days; split shifts (all five) |
| 4 | Days off each week, most days in a row, most hours in one stretch, night hours with their warning, notice of the rota |
| 5 | Full-time hours in a year, extra pay at night and on public holidays, extra hours (Paid, Time off, Either), holidays a year, time off for each extra hour |
| 6 | By when time off for extra hours must be taken, hours short are made up within, most over or under in a year, public holidays use up holiday days |

## Points this plan settles

1. **Which terms the top cards show:** today's; of a contract that has not started, its first; of one that has ended, its last. The person's contract shown is the one in force, else the next to start, else the last that ended.
2. **When Save asks Applies from:** only when the terms of a started contract changed. A new contract, or one that has not started, has no earlier days, so its terms are corrected without a question. The date is not before the contract's start nor after its end. For an ended contract it starts at the first day of its last terms.
3. **A date before terms that already apply** puts the new terms only on the days between. The sentence then says "From 1 Sep 2026, the change already entered applies instead: …"; for a later date it is the drawn "already planned".
4. **Moving the start date** moves the first terms with it; terms that end before the new start go. **An end date** drops the terms that would begin after it. Both show at once in the Changes card, before Save. A later start is refused (`contract.start_closed`) when it would leave out a day that a closed month holds. Each contract is judged by itself, also when another contract in the same save covers those days. An end date may move back into a closed month, because somebody who left in November is often typed in later.
5. **Somebody who comes back.** The design refuses overlapping contracts, but no screen makes a second one. When a contract has an end date, its Contract card gets a second button, **Add contract** («Añadir contrato»), which empties the card for the new one. Changes then lists the terms of both, newest first. Not drawn: lane P reads it.
6. **People who use a profile.** The list, the profile's window and the filter in Contracts count whoever has it today or in a planned change, so the numbers agree. A profile that only past terms name cannot be deleted either, because past weeks need it; the delete window then says "2 people had this profile before."
7. **A custom rule's source** reads "Custom rule: at least 10 h." in a warning, since the person's name stands above it.
8. **Planned hours without the break.** The hours under a name, in the picker and in every check come from `plannedMinutes(shifts, breakRule)` of A2691: 8 h 15 is 8 h.
9. **Publish with nothing but missing contracts** publishes at once, as today. A venue without contracts would otherwise get a list of all its staff each week. When the window opens for another reason, it lists them last.
10. **The address wins over the browser's memory,** and does not change it: only pressing Show or Person | Role is remembered. A remembered area that is gone reads as Everyone.
11. **"No contract" on the Rota** means no contract on any day of that week.

Parts 1 to 4 build the page. It joins the menu in part 4, so nobody sees it half made; lane P reads parts 2a to 3 from pictures of the test page. Parts 5 to 7 are the Rota and need part 4 only for the links.

## 1a. The server: profiles and the venue's break — full review (permissions, by-id reads)

`dated-changes.ts`, `shown-rules.ts`; `rule-profiles.ts`: `readRuleProfiles`, `createRuleProfile`, `saveRuleProfile`, `deleteRuleProfile`; `contracts-routes.ts` with the profile rows of the table above. `packages/workforce/package.json` gains `hono`, `@waitron/server-kit` and `@waitron/country`. Every save is one transaction that first compares the revision and then raises it. A profile's first version keeps covering every earlier day whatever its date says, and cannot be removed. The name is trimmed and may not be blank; an import refuses anything else. `uses` counts a profile's people from the contract tables of A2691. New subscription `rule-profiles` in `live-queries.ts`; new codes in the app's `codes.ts`.

**Tests** — `rule-profiles.test.ts`: only shown keys are taken, the rest stay as stored, by value; a new profile holds the country pack's figures, and a made-up pack's when the venue has that one; a failed second version leaves the first as it was; the same name in capitals refused; " Kitchen " is stored as "Kitchen"; delete with one user, with one past user, with none; `venue-rules` is not taken for a profile's id. `dated-changes.test.ts`: the day before, on and after; same day replaces; a date between two rows. `contracts-routes.test.ts`: each route without the right 403 and without a session 401. `cloud-remote-management.test.ts`: each route answers through Waitron Cloud.

```text
Land-check:
product: 230-460
tests: 230-480
files:
- docs/superpowers/plans/2026-12-30-a2692-contracts-page.md
- packages/workforce/src/*.ts
- packages/workforce/src/dashboard/live-queries*.ts
- packages/workforce/package.json
- packages/composition/src/*.ts
- pnpm-lock.yaml
- packages/db/src/english-only*.ts
- packages/diagnostics/src/path-patterns*.ts
- apps/server/src/*.ts
- apps/dashboard/src/i18n/codes*.ts
- apps/dashboard/src/api/live-queries*.ts
- scripts/*.ts
- scripts/*.json
```

## 1b. The server: contracts — full review (permissions, by-id reads)

`contracts.ts`: `readContracts`, `readPersonContracts`, `savePersonContracts`, and their three routes. A person without a row in `contract_revisions` has revision 0.

`savePersonContracts` compares the sent set with the stored one: a started contract or its started terms that are missing are refused (`contract.started`), one that has not started is removed, an unknown id is refused as `contract.invalid`. It checks dates, 0 to 10,080 whole minutes, that the first terms start with the contract, that no two terms share a day, and that no two contracts share one.

`today` is the venue's business date. People are those active or invited, by name (the Rota still lists only active ones, as today: somebody invited can have a contract before their first shift). Somebody suspended still opens by address and keeps their contract. New subscription `contracts`.

**Personal data,** left by A2691 part 2a because nobody could type a row yet. The own copy of whoever records something lists it, as it lists decided absences and published rotas: add terms typed for somebody else, and profile versions, to `workforce-decisions.json` (`apps/server/src/personal-data-workforce-decisions.ts`), with its words in `personal-data-readme*.ts` and its sentence in every `staff.md`; then correct the comment on `rule_profile_versions` in `personal-data.coverage.test.ts`. The contract line under "What data" in every `data-protection.md` gains full or part time, the rule profile, the rules that differ and who recorded them. Test: a manager's copy names the terms they typed for a colleague, and not those typed by somebody else.

**Tests** — `contracts.test.ts`: 2,250 minutes (37.5 h) saved and read; 2,265 (37.75 h) too; 2,250.5 and −30 refused, naming the field; 0 kept as 0; two contracts that share 31 January refused with the other's dates, 31 January and 1 February accepted; a started contract left out is refused, one that starts tomorrow is removed; two saves with revision 1: the second is refused and changes nothing; two saves at the same moment, one wins. `contracts-routes.test.ts`: 403 and 401 as above; another person's terms id in the body is refused. `cloud-remote-management.test.ts` as above.

```text
Land-check:
product: 200-420
tests: 220-460
files:
- docs/superpowers/plans/2026-12-30-a269*.md
- docs/developers/conventions-data.md
- packages/identity/src/*.ts
- packages/workforce/src/*.ts
- packages/workforce/src/schema/*.ts
- packages/workforce/src/dashboard/index.test.ts
- packages/workforce/src/dashboard/live-queries*.ts
- packages/db/src/english-only*.ts
- packages/diagnostics/src/path-patterns*.ts
- packages/diagnostics/src/instrument-fetch.test.ts
- apps/server/src/*.ts
- apps/server/src/i18n/personal-data-readme*.ts
- apps/server/src/guide/*/*.md
- apps/dashboard/src/i18n/codes*.ts
- apps/dashboard/src/api/live-queries*.ts
- scripts/*.ts
- scripts/*.json
```

## 2a. Shared pieces, the Rule profiles tab and the venue's break — light review, lane P

`packages/workforce/vitest.config.ts` runs only `src/hours-ui/**` in a browser. Put `src/dashboard/**` there too, as `packages/staffing/vitest.config.ts` does; `src/dashboard/index.test.ts` moves with it. Add `packages/workforce/src/dashboard` to the folder lists of `scripts/dashboard-browser-purity.test.ts`, `scripts/no-hardcoded-chrome-views.test.ts` and `scripts/dashboard-form-refusal-wording.test.ts`, which name only `hours-ui` or other packages.

`wt-number-stepper` learns `step` (1, or 0.5), `decimalLocale`, and to show four digits beside its unit. − and + go to the next half; a typed `37,5` or `37.5` is kept as typed until the field is left, and other parts of an hour, such as 37.75, are accepted. Without the new properties it behaves as before.

The shared settings card takes its phone layout from the structural tokens so it keeps the Dashboard breakpoint without hardcoding a size in the component.

The tab: the card **For the whole venue** with Break and Edit (13, without social security), the list (Name, Most hours in a week, Rest between working days, People), **Add profile** beside the tabs. The window it opens, and a row opens, is part 2b; the page is in no menu yet. A rule that is off reads "Not checked" in the list. Empty, the shared "nothing here" line.

**Tests** — `wt-number-stepper.test.ts`: from 37 to 37.5 to 38; 37.5 down to 37; "37,5" in Spanish and Catalan; a whole-number field still refuses halves; 1500 beside "h" not cut. `rule-profiles-tab.test.ts`: counts, "1 person" and "2 people" on a phone, filter-free search. `venue-rules-window.test.ts`: both numbers required; 0 minutes saves as no break and the card says "None"; the grey sentence. The window with its `.a11y`, `.unsaved` and `.save-state` case.

```text
Land-check:
product: 330-660
tests: 220-480
files:
- packages/workforce/vitest.config.ts
- packages/workforce/src/dashboard/**
- packages/workforce/src/*.ts
- packages/workforce/package.json
- packages/ui/src/settings-card*.ts
- packages/ui-core/src/tokens/structure.css
- packages/ui-core/src/tokens/structure.test.ts
- docs/superpowers/plans/2026-12-30-a2692-contracts-page.md
- packages/ui/src/index.ts
- packages/ui/src/components/wt-number-stepper*.ts
- packages/ui/demo/*.ts
- apps/dashboard/src/widgets/**
- apps/dashboard/src/screens/**
- pnpm-lock.yaml
- packages/db/src/english-only*.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- scripts/*.ts
- scripts/*.json
```

## 2b. The profile window and its dates — light review, lane P

A folding card's heading lines up with a plain card's.

The window (11, 12): cards Name with People, Hours, Rest and days off, then Split shifts folded with its line ("Allowed, no limits", "Allowed, 3 h to 5 h, gap 1 h to 4 h", "Not allowed"). Each rule is a switch with its figure at the right; off shows no figure, and turned on again it starts at the last figure typed, else the country pack's, else empty and required. Changing figures of a saved profile opens **Save changes** (12c) with the date and the number of people it changes, which follows the date; changing only the name asks nothing. Changes card, windows for other days ending in Done, Remove this change (red, only for one that has not started), Delete (12b, 12d). A refused save keeps what was typed, shows the red line and **Reload**, and leaves Save coloured (09).

Unsaved text asks before leaving, as every form does. The window for other days asks nothing on Done: the profile's own Save stores it.

**Tests** — `rule-profile-window.test.ts`: a new one shows 9, 40, 0 and 12 h from the server's figures and saves exactly the five shown keys; 0 and off sent apart (0 and `null`); a date that moves past a planned change shows and hides its sentence; the number of people follows the date (2 today, 1 from the day one of them changes profile); Cancel after Remove this change brings it back; the second save shows the refusal, keeps the typed 11 h, and Save pressed again sends the same revision and is refused again; Reload shows the stored figure. `changes-card.test.ts`. Each window with its `.a11y`, `.unsaved` and `.save-state` case.

```text
Land-check:
product: 340-680
tests: 280-580
files:
- packages/workforce/src/dashboard/**
- packages/workforce/src/*.ts
- packages/workforce/package.json
- packages/ui/src/components/wt-disclosure*.ts
- packages/ui-core/src/components/wt-disclosure*.ts
- packages/db/src/english-only*.ts
- docs/developers/shared-pieces.md
- scripts/*.ts
- scripts/*.json
```

## 3. The contract window — light review, lane P

`contract-window.ts` with the Contract card and Changes (03b, 05b, 08, 08b, 09), and the points settled above. Title "Contract for Lucía Fernández". A person without a contract gets the same window empty, with today as the start. Fields: start and end date, **Working time** Full time | Part time, **Hours a week** by halves, **Rule profile** with "None" first. An overlap shows beside the dates and names the other contract's. A start refused because of a closed month shows beside the start date. Under Changes each row says "From 1 Sep 2026" with "30 h · Floor, part time"; 0 h reads "No fixed hours". A window for other days shows the terms, with its days in grey under the title. Only the first row of another contract also shows its start and end dates (watcher, 31 December 2026, 01:00).

**Tests** — `contract-window.test.ts`: Ana from 40 to 20 hours, Applies from 15 January: the body has both terms and the first is untouched; the same with a change planned for 1 February, whose sentence names 36 h and its differing rest, and goes when the date is 1 February or later; changing only the end date, or only the start, asks nothing; correcting March's 24 h changes no other terms; Remove this change, then Cancel; Add contract after an end date of 31 January sends two contracts; the new terms carry the person's differences; a refusal keeps the typed hours until Reload; a refused overlap, or a start refused because of a closed month, keeps the window open with the message beside the start date. `.a11y`, `.unsaved`, `.save-state`.

```text
Land-check:
product: 380-800
tests: 350-760
files:
- packages/workforce/src/dashboard/**
- packages/workforce/test/**
- packages/workforce/src/*.ts
- packages/workforce/package.json
- packages/db/src/english-only*.ts
- scripts/*.json
```

## 4. Contracts list, custom rules, and the page in the menu — light review, lane P

The Custom rules card and **Add rule** (07): the first field, Rule, lists `SHOWN_RULES` that the person does not already have; a rule that can be switched off has **Check this rule**; under it the profile's own figure. Split shifts differ as a whole: they are in `NOT_SWITCHABLE`, so they have no Check this rule, and open their five fields. Remove goes back to the profile. Changing the contract's profile keeps the differences, and shows the new profile's figures under them. Without a profile there is no Add rule yet and the card is absent; step 3 brings it with the limits.

The list (02): Name, Hours a week with "From …" or "Ended …" in grey, Rule profile, Custom rules ("Rest between working days: 10 h", "+1"), filter by profile, search by name, the phone's one row. `contracts-screen.ts` holds both tabs, the addresses above and `DialogEntryHistory`; an address of somebody who is not there closes with the shared notice "This contract could not be opened."

Add the screen `contracts` to `WORKFORCE_DASHBOARD.moreScreens` (group `team`, straight after Users, `requiresPermission: "schedule.manage"`), a search destination for Rule profiles, and `menu-contract`. Users: **Open contract…** under Edit in `staff-list.ts`, a real link, only with that right and not for somebody suspended. It leads to Contracts with the window open; Back returns to Users. Guides: a section `{#contracts}` in `staff.md` in every guide language, and the page's help link.

**Tests** — `custom-rules-card.test.ts`: a difference shows "Rest between working days: 10 h" over "Floor, part time: 12 h"; off shows "Not checked"; Remove deletes the key, and does not send null; Add rule leaves out a rule already there; for Split shifts it shows five fields and no switch. `contracts-list.test.ts`: no contract, one that starts on 1 February, one that ended on 20 December, two custom rules as the first and "+1", filter by profile finds a planned user. `contracts-screen.test.ts`: `/contracts/person/<id>` opens the window, Close leaves the list, a new tab works, the other tab keeps its own address; a failed first read and a lost box show the shared notices. `staff-list.test.ts`: the link's address, and no entry without the right or for a suspended person. `navigation.test.ts`, `nav-search.test.ts`: Contracts after Users. `scripts/live-subscriptions.test.ts`, `guide-content.test.ts`.

```text
Land-check:
product: 480-980
tests: 380-820
files:
- packages/workforce/src/dashboard/**
- packages/workforce/src/*.ts
- packages/workforce/package.json
- packages/ui/src/components/wt-icon*.ts
- packages/ui/demo/*.ts
- apps/dashboard/src/**
- apps/dashboard/package.json
- pnpm-lock.yaml
- apps/server/src/guide/*/staff.md
- packages/db/src/english-only*.ts
- docs/developers/shared-pieces.md
- docs/backlog.md
- docs/backlog/workforce.md
- scripts/*.ts
- scripts/*.json
```

## 5. The Rota says why: sources, one list by person, the weeks either side — light review, lane P

`rota-view.ts` is at its size limit: first move the line above the grid (state, counts, warnings, Publish) to `rota-head.ts`, unchanged. No limit is raised.

`GET /management-api/roster/breaches` also answers `around`, the planned shifts of the week before and the week after, each from its draft or else its published version. `candidateWarnings` checks `around`, the week and the candidate together, so Sunday to Monday counts.

Warnings in whole sentences, from `source`, in six languages: "10 h rest before Sat 09:00. Floor, full time: at least 12 h."; "2 h 30 min over. Contract: 30 h, and up to 6 h extra."; "6 h over. Contract: 40 h." when no extra is allowed; when the profile's week is the lower limit, "46 h planned this week. Floor, part time: at most 40 h." / «46 h previstas esta semana. Sala, media jornada: como máximo 40 h.»; "10 h planned on Tue. Floor, full time: at most 9 h."; "Split shift. Floor, part time: not allowed."; "2 h in one part. …: at least 3 h."; "5 h between parts. …: at most 4 h.". Lengths go through `formatDayLength`.

`rota-warning-list.ts` draws the list by person (20): bold name, then the sentences, then double booking and leave from `rota-conflicts.ts` with their day. The number of warnings becomes a button that opens it, and counts those too, with the words A2672 left. **Publish** (22): the places nobody fills, then partly covered and over, then `rota-warning-list` for the whole week whatever Show says, then who has no contract; **Publish anyway**. "No warnings" only when somebody on that rota has a contract; else nothing. When the warnings cannot be read, the Rota stays and says so, with Try again, and no number.

The person picker and the menu of open slots add up `slotMinutes` (`rota-model.ts`), which counts the break too. Both (`slot-picker.ts:113`, `open-slots-menu.ts:115`) use planned minutes from here on: 8 h 15 is 8 h, or 8 h 15 when the break counts as work.

A shift longer than the break rule carries "15 min break" in grey, «15 min de descanso», beside its area. «Pausa» goes from the Rota's words.

**Tests** — `rota-warnings.test.ts`: each sentence by value in English and Spanish, with a profile's, a custom rule's and the contract's source; the profile's 40 h week against a 30 h contract with up to 20 h extra, 46 h planned; Sunday to 23:00 and a candidate on Monday at 09:00 gives 10 h, with the Sunday in a published week and the Monday in a draft; no warning that was there before the candidate. `rota-warning-list.test.ts`: one name for two warnings, order by name, a double booking counted once. With one area selected, list the whole week's warnings for the people shown there. Show a week warning under a name in Person and only in the list in Role. `publish-dialog.test.ts`: Show on one area lists the whole week; the order of its parts; only missing contracts publishes at once. `rota-view.test.ts`: a failed read keeps the grid, says so and shows no number; zero warnings with and without a contract on the week. `workforce-api.test.ts`: `around` holds both weeks and nothing for somebody without the right. `rota.test.ts`: 8 h 15 counts as 480 minutes, and as 495 when the break counts as work. `slot-picker.test.ts`, `open-slots-menu.test.ts`: the same two for the candidate.

```text
Land-check:
product: 380-820
tests: 360-800
files:
- packages/staffing/src/*.ts
- packages/staffing/src/dashboard/**
- packages/workforce/src/*.ts
- apps/server/src/workforce-api*.ts
- apps/server/src/guide/*/staff.md
- apps/dashboard/src/api/*.ts
- packages/db/src/english-only*.ts
- scripts/*.json
```

## 6a. One model for both layouts, and Role — light review, lane P

`Layout = "person" | "role"` beside `Show` in `rota-model.ts`. The choice of grid, the step from the unfilled count and the counts under each day read the layout where they read `show.kind` today. In this part Show still decides the layout, as today: everyone by person, an area by role.

**Role** (16d, 16e, 17): `rota-by-area.ts` becomes `rota-by-role.ts` and takes every Show. Places and shifts of a role stand together by start, then end, then name. For everyone, a role with a place or shift in more than one area that week names the area in grey on each card, and + Add shift in its cell opens the shift window with an empty, required area; a role in one area keeps that area filled in. The last row is **Not in a slot**. Without staffing needs in any area it says "No area has staffing needs this week." with the paint link of today, and still draws the shifts there are.

**Tests** — `rota-model.test.ts`: each layout with everyone and with one area; the unfilled count steps to places in Role and to days in Person; a role in two areas. `rota-by-role.test.ts`: order 09:00 unfilled, 12:00 Marta, 12:00 unfilled; the area named only for the role in two; Not in a slot last; + Add shift without an area marks the field. `rota-view.test.ts`: one area on both widths draws what it drew, in the new order.

```text
Land-check:
product: 200-420
tests: 200-440
files:
- packages/staffing/src/dashboard/**
- packages/db/src/english-only*.ts
- docs/developers/shared-pieces.md
- scripts/*.ts
- scripts/*.json
```

## 6b. Person | Role: the switch, Person for an area, and the memory — light review, lane P

`wt-segmented-control name="by"` («Persona | Rol») beside Show at both widths; the address gains `by`.

- **Person** (16, 16f, 17b): for one area, who has a shift there that week or holds a role with a place there, with all their shifts. The hours stay those of the whole week. On a phone those without a shift that day come last under **Not working**.
- **Under a name:** "46 / 40 h", then in red "6 h over", which is over the limit that is broken, the contract's or the profile's; with 0 contract hours "25 h"; another warning about the week in its full sentence; on a phone "this week". Staff roles no longer stand there. Week warnings are not in Role.
- The number, its list and "No warnings" follow Show: the people shown in that area, their whole week.
- Until somebody chooses: Everyone, by role. The browser keeps the last choice of both in `rota-choice.ts`.

**Tests** — `rota-model.test.ts`: Javier, with shifts in Bar and Kitchen, shown under Bar with both shifts and his whole week's hours; a holder of a needed role without a shift is shown, somebody without either is not. `rota-day.test.ts`: both layouts on the phone, and Not working last. `rota-view.test.ts`: opens Everyone and Role with an empty browser; the last choice after a reload; `/rota/…/area/department:x/by/person` wins and leaves the memory; a remembered area that was removed; the count follows Show while Publish keeps the whole week; 25 h planned on 0 contract hours reads "25 h". `rota-screen.test.ts`: Month and back keep `by`.

```text
Land-check:
product: 220-480
tests: 220-480
files:
- packages/staffing/src/dashboard/**
- apps/server/src/guide/*/staff.md
- apps/dashboard/src/**
- packages/db/src/english-only*.ts
- docs/developers/shared-pieces.md
- scripts/*.json
```

## 7. ⋮ beside each name, and missing contracts — routine, lane P

A `wt-row-actions` beside each name in Person, at both widths (16b), named "Actions: Diego Molina", for whoever may manage the rota, also for people without a contract and on a published week. Here it holds one entry, **Open contract…**, a link to `contractHref`. Entries come from `rota-person-menu.ts`, where step 3 adds Add rule for this week… and step 5 Hours and cost this week… above it. On a phone the name still adds a shift.

"25 h · No contract" under the name. On a wide screen in Role, one line above the grid: "Sofía Navarro has no contract."; two names; with more, "4 people have no contract.", where the number leads to Contracts. A name leads to that person's contract. The line follows Show. Somebody who may only look sees Month as today, with none of this.

**Tests** — `rota-person-menu.test.ts`: the address, the entry without a contract, no menu without the right. `rota-view.test.ts`: one, two and four people; the line gone in Person and on a phone; with one area only its people; somebody whose contract starts on Thursday is not named. `rota-day.test.ts`: pressing the name opens the shift choice, pressing ⋮ does not.

```text
Land-check:
product: 120-300
tests: 140-340
files:
- packages/staffing/src/dashboard/**
- packages/staffing/package.json
- apps/server/src/guide/*/staff.md
- packages/db/src/english-only*.ts
```

## Review Focus

- A venue with no profile and no contract: Contracts lists everybody as No contract, the Rota opens, publishes and claims nothing about warnings (parts 4, 5, 7).
- Pressing Save twice, two managers, and Reload: nothing typed is lost, nothing of the other's is overwritten (parts 1 to 3).
- The date asked after Save: the days before it never change (part 3's Ana, and a date between two changes).
- "0" and "off", and "off for this person" and "same as the profile", all the way from the field to the store (parts 2 and 4).
- One area chosen, somebody working in two: the hours and warnings of the whole week, the cards of the right day (part 6b).
- The browser's memory against a link from another page (part 6b).
