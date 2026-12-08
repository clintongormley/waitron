# A1802 · Status badges (one of each, round 4)

The owner chose the badge look in `waitron-95` on 2026-12-02 (picker answer "A: soft tint
(Recommended)").
[Round 4 decisions](../specs/2026-12-02-one-of-each-ui-design.md#round-4--status-badges-a1802).
Approved picture, never committed: `~/waitron-campaign-shared/mockups/2026-12-02-badges/option-pills-A.png`.
Plan written by lane C on 2026-12-03; cleared by the watcher at 01:01 with six changes, applied below.

**What staff will be able to do when it lands:** read every status badge the same way on every
screen, by its colour and words: grey for plain facts, blue for what is current or in use, green
for going well, amber for needs a look, red for failed or money back. The till floor card's "3 to
serve", invisible today (white on a white card), can be read.

No migrations, no fiscal code, no new table. Sizes count added product and test lines separately.

## The shared badge

`wt-lozenge` (`packages/ui/src/components/wt-lozenge.ts`) becomes the badge; its name stays, so
its three users and the catalogue line keep working.

- One attribute, `tone`: `neutral` (default), `current`, `success`, `warning`, `danger`. Ground and
  text per the spec's "How it looks": neutral a new `--wt-color-badge-neutral-tint` with
  `--wt-color-text`; current `--wt-color-surface-lifted` with `--wt-color-primary-text`; success
  `--wt-color-tab-ready-tint` with `--wt-color-success`; warning `--wt-color-notice-warning-tint`
  with `--wt-color-warning`; danger `--wt-color-notice-danger-tint` with `--wt-color-danger`. The
  new token is declared in all four blocks of `packages/ui-core/src/tokens/colors.css` (light, dark
  by preference, forced light, forced dark), light about `#e8eaef` as in the mock-up. Measured by
  the plan's read: light `--wt-color-success` #1a7f5a on `--wt-color-tab-ready-tint` #d6e8e1 is
  3.9:1, below 4.5:1, so success text is a new `--wt-color-badge-success-text` (a darker green in
  light, `--wt-color-success`'s value in dark); light blue #007392 on #d2effb is 4.52:1, kept. All
  five pairs, both themes, go in as one group in `packages/ui-core/src/theme/contrast-rules.ts`
  (watcher, 01:01), held at 4.5:1 or more.
- Fully rounded, `--wt-font-size-sm` at `--wt-font-weight-bold` (600), `--wt-space-1` above and below, `--wt-space-2` at the sides, no border, no icon, never
  wrapping (ellipsis, as today).
  _2026-12-03: one exception. Find a bill's document kind sets `wt-lozenge`'s `wrap`, because at
  320 px with text at 130% the Spanish "Ticket rectificativo por sustitución" needs 281 px and has
  234. Every other badge stays on one line._
- The `color` property (a category hex) goes: no screen passes one (`rg 'wt-lozenge' apps packages`
  shows `reason-tables.ts:142` and `option-list-form.ts:660`, neither with `color`; the
  `product-editor.ts:32` import is unused and goes too). `design-system.md`'s colour paragraph
  (line 552) and its table row (line 1121) stop saying `wt-lozenge` takes a colour.
- Tests: `wt-lozenge.test.ts` checks each tone paints its two tokens (token-painting test) and an
  unknown tone falls back to neutral; `wt-lozenge.a11y.test.ts` runs axe on all five tones in both
  themes. Screen tests check a badge's `tone` only; only `wt-lozenge.test.ts` checks the colours it
  paints (watcher, 01:01).
- The comment at `packages/ui/src/category-color.test.ts:91-92` describes the code this deletes, so
  it goes too.
- `design-system.md` gains a "Status badges" section: the five meanings, when to use each (the
  meaning comes from what the badge says, never from the screen), what is not a badge (count
  badges, pill-shaped buttons, plain-text details, the floor chips below). `shared-pieces.md`'s line
  becomes "`wt-lozenge` is the status badge: five meanings, see design-system".

## The guard (A1795 measure 3)

`scripts/status-badge-styles.test.ts`, modelled on `scripts/action-menu-styles.test.ts`, which
already reads selectors inside `css` template blocks: it reads every product `.ts` under `apps/` and
`packages/` (not tests, not `src/testing/`) and refuses a selector inside a `css` block naming a
class `pill`, `badge` or `tag`, or a `::part(...)` with one of those whole names in it, outside
`wt-lozenge.ts`. Containers (`badges`, `tags`, `pills`) and code outside `css` blocks (such as
`.badge=${badge}` in `pay-device-sheet.ts:51`) are not matched. The list of allowed sites holds two
kinds, each with a one-line reason: **kept for good** (count badges' `::part(badge)` in
`alerts-bell.ts`, `counter-header-styles.ts` and `counted-name.ts`, `device-sheet.ts`'s dot,
`wt-table-token.ts`'s map badges, the floor card's warning marks) and **still to move**, by file and
count, which only shrinks and is empty after PR 2. Named limits: it reads text, not rendered pages;
a badge drawn under another class name (`.chip`, `.state`, `.mode-pill`, `li`) passes, so those
moved here are moved by hand and new ones are caught only by review. Proved once by adding a
`.badge {}` rule in a disposable copy; the result goes in the PR. The guard keeps one small
fixed-text case (watcher, 01:01): a `.badges` container and a `.badge=${x}` property pass, a
`.badge {}` rule is refused.

## What moves, and what stays

Moves. The tone in brackets is my call from the badge's words, which the watcher may change; the
owner chose only the look:

- Till **floor card** (`till-floor-screen.ts`): "N to serve" (neutral, the fix) only. "Reserved
  20:30" keeps its current look, which matches the map's reserved table
  (`--wt-color-table-reserved`, `till-floor-screen.ts:501`; watcher, 01:01). The file is at 2,732
  lines against its 2,750 cap (`scripts/product-file-size-limits.json`): the change keeps it level
  or shrinks it.
- Till **Find a bill** (`find-bill-row.ts` `.tag`): Refund (danger), the other document kinds
  (neutral).
- **My hours**: Working now (success), Clocked out automatically (warning), Not approved yet and each
  request's state (neutral). Today in `till-hours-screen.ts` `.pill`; lane E's A1817-2
  (`feat/e-a1817-2-shared-hours`, not yet landed) moves them to
  `packages/workforce/src/hours-ui/hours-view.ts`. PR 2 edits wherever they live on main when it
  starts. Each badge keeps its own line, as `display: table` gives today.
- Dashboard **Appearance**: in `themes-card.ts` `::part(tag …)`, Built in (neutral), In use
  (current), Hard to read (warning); in `theme-text.ts` and `theme-advanced.ts` `.tag`, Set by hand
  (current); in `look-card.ts` `.shows-on li`, each Shows on place (neutral).
- Dashboard **Purchases** (`purchase-list.ts` `.badge`): the regime (neutral).
- Dashboard **Products** (`product-list-row-parts.ts` `part="badge unavailable-label"`, styled in
  `product-list-row-parts.ts:43` and `product-list-layout.ts:88`): Unavailable (neutral, the same as
  an option's "Unavailable", since the words are the same; red today). In PR 1, because its
  pictures show it (watcher, 01:01).
- **Rota** (`packages/staffing/src/dashboard/rota-view.ts` `.state`): Draft (neutral), Published
  (success).
- **Setup** (`apps/setup/src/mode-pill.ts`): Demo, Prepare (neutral), Live (success).
- Already `wt-lozenge`, re-checked: Cancel reasons' "Note required" and an option's "Unavailable"
  (neutral).

Stays, said in the PR and the guard's list (my calls, the watcher may change them):

- The floor card's "Reserved" (matches the map), its warning marks (Forgotten and fire due with
  icons, N ready and not sent with coloured edges), `wt-table-token`'s map badges and `floor-chips.ts` (the table sheet's chips and
  the order's Eat in / Takeaway label): the floor's warning family, drawn to the till redesign's
  approved frames. Lane N owns that screen; moving them would change approved frames.
- `wt-count-badge`, `device-sheet.ts`'s dot, colour swatches (`look-card.ts`, `color-field.ts`),
  pickable chips (`product-nutrition-picker.ts`, `classification-fields.ts`, Find a bill's filter
  chips, `season-chips.ts`, `special-day-details.ts`, `periods-list.ts`, `painter-parts.ts`,
  `floor-plans-screen.ts`) and `order-counts.ts`'s counts: counts, colours or buttons, not status.
- The till's allergen marks on dishes (`wt-dish-facts` pills): facts about a dish, not a status;
  A1817-3 (lane E) settles their look.

## Pull requests

1. **The badge, its guard, the till and Products** (product 110–170, test 90–140). The component,
   the two tokens and their contrast group, the two docs, the guard, the floor card's "to serve",
   Find a bill and Products' Unavailable. Run `wt-lozenge.test.ts`, `wt-lozenge.a11y.test.ts`,
   `packages/ui-core/src/tokens/colors.test.ts`, `hand-warnings.test.ts`, `brand.sweep.test.ts`,
   `random.sweep.test.ts`, `reference-cases.test.ts`, `till-floor-screen*.test.ts`,
   `till-find-bill-screen*.test.ts`, the product list suites, the new guard,
   `scripts/shared-ui-users.test.ts`, `scripts/product-file-size.test.ts`,
   `packages/ui/src/no-hardcoded-chrome.test.ts`, `scripts/no-hardcoded-chrome-views.test.ts` and
   `scripts/style-token-names.test.ts`.
2. **My hours, dashboard, setup and modules** (product 100–160, test 50–90). My hours, Appearance
   (all five files), Purchases, Rota, Setup's mode pill and the two existing users; the
   guard's "still to move" list ends empty. Run the hours suites where the pills then live,
   `themes-card.test.ts`, `themes-card.actions.test.ts`, the look card, purchases,
   rota, setup mode and reasons suites, and the guard.

Each PR shows each changed badge, light and dark, beside `option-pills-A.png` (pictures in lane C's
folder, never committed); PR 1's for the owner include one floor card with "3 to serve" beside a
mark that keeps its old look ("2 ready" or fire due), and Products' Unavailable (red to grey), then lane P's read, then the owner's OK before landing. A test that pins a
moved badge's old class or colour changes to check the new tone at least as strictly, listed in the
PR's "Changed test checks". `docs/backlog.md` loses A1802 when PR 2 lands.
