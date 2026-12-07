# A1854 Part 7 — dashboard phone padding and the simulator banner's wrap

Spec: `docs/superpowers/specs/2026-12-04-a1854-card-readers-design.md`, "Part 7 — shared and small
(F33, F34)". Queue item A1854, lane A. Branch `feat/a1854-7-dashboard-phone-padding`. Light path: no
risk trigger (no data, permission, fiscal or cross-package contract change). Not fiscal.

**What a manager gets:** on a phone (48 rem wide or narrower), every dashboard page's content sits
12 px in from the screen's edges instead of 8 px, so paragraphs no longer look as if they touch the
edge (2026-12-07: a data table's rows still reach to 8 px, per the watcher's (a) in Task 1); and
the Card readers page's "Card payments are simulated. No real card is charged." banner
wraps without leaving one word alone on its last line.

## Task 1 — shell content padding 8 → 12 px at phone width (F33)

- `apps/dashboard/src/dashboard-app.ts`, inside `@media (max-width: 48rem)`: `.body { padding-inline:
  var(--wt-space-2); }` becomes `var(--wt-space-3)`. Only `.body` (the box holding every page) changes,
  as the spec says ("the dashboard shell's content padding").
- The brand banner's phone padding (`.brand-banner`, 8 px) and the toast stack's inset (8 px) stay as
  they are: the spec names the content only, and the banner's lockup width is tuned to fit beside the
  controls at 400 px (comment at the `.brand-logo` rule). Question Q1 below.
- Test first: `apps/dashboard/src/dashboard-app.test.ts` "keeps another screen's narrow gutters at
  390 px" pins 8 px on both sides today. Change its expected 8 to 12 (both sides) — a changed test
  check the spec deliberately changes; listed in the PR's "Changed test checks". Watch it fail
  against the old CSS, then make the CSS change.
- The edit sits inside the phone-width rule, so wider screens cannot change; no wide-screen test pins
  the gutter (`rg paddingLeft` finds only the phone case at :6888).
- **This gives back 8 px of table width a phone gained on purpose:** A653 slice 1 (#2667,
  4ffcd8484c) cut the phone gutter from 40 to 8 px "so tables have more room on a phone". The spec's
  F33 (owner's "All 34") gives back 4 px a side of those 32; the Products picture shows what a table
  loses, and the PR says so. (2026-12-07: superseded by the watcher's (a) below.)
- Watcher, 2026-12-07 00:42, (a): at phone width a dashboard data table's rows box reaches 4 px past
  its container, set once by the shell and read by the shared table style, so the rows box of a
  table straight in the content column keeps its 374 px at 390 px, while its toolbar stays at 12 px
  and has 8 px less room (the toolbar part
  after the run-it review, 2026-12-07); #4463's one-line checks stay unchanged. Tables in a dialog do not reach out (the
  implementer's call: a dialog did not narrow).
- `docs/developers/design-system.md:6066-6069` ("Spacing rhythm") states the 8 px gutter
  (`--wt-space-2`); rewrite it to `--wt-space-3` (12 px) in the same commit.

## Task 1b — the Image library keeps its 16 px

- `packages/media/src/dashboard/image-library-styles.ts:220-223` adds its own
  `padding-inline: var(--wt-space-2)` at phone width, on top of the shell's 8 px, to reach the
  16 px its approved frames show (A1655, f5d48451f9). With the shell at 12 px it would be 20 px.
  Change it to `var(--wt-space-1)` (12 + 4 = 16).
- Test first: `apps/dashboard/src/dashboard-app.test.ts:6324` "keeps a page gutter around the Image
  library in the phone dashboard" only checks at least 16 px, so it would stay green at 20. Tighten it
  to exactly 16 px on both sides for the header, filters and grid (`toBe(gutter)`); watch it fail at
  20 px after Task 1's change, then change the media padding. Listed in "Changed test checks"
  (stricter). Question Q2 below.
- Look at Devices, Printers and Card readers at 390 × 844 in light and dark, plus one table page
  (Products) and one form page (Venue settings → Venue), and compare with the same pages on main:
  nothing cut off or wrapping worse because 8 px less width is available (2026-12-07: table rows
  still reach to 8 px, per the watcher's (a); a table's toolbar has the 8 px less, so check
  Products' toolbar). Pictures to
  `~/waitron-campaign/a1854-7-shots/`, never committed.

## Task 2 — simulator banner wraps evenly (F34)

- `apps/dashboard/src/screens/payments-screen.ts`, the `.banner` rule (the simulator banner,
  `data-test="simulator-banner"`): add `text-wrap: pretty`.
- No unit test. A browser test could measure the last line's words (as `wordBoxes` in
  `apps/dashboard/src/widgets/theme-preview.test.ts:643` does), and the fresh read measured on this
  Mac that at 14–17 px plain wrapping leaves "charged." alone at 340–348 px wide while `pretty` keeps
  two words. But the break depends on the system font, and CI runs Linux with another font, so a
  test at a fixed width could pass there with the line removed. Check by an
  English picture at 390 px instead ("charged." not alone on the last line) and say in the PR why
  there is no test. Spanish ("…ninguna tarjeta real.") leaves several words on its last line either
  way, so its picture is shown but proves nothing.

## Docs and backlog

- `docs/backlog.md`: Part 7 is A1854's last part, so its entry under "Payments and card readers"
  (line ~695) is deleted. Its one remaining open point becomes a short entry in the same area: on the
  paired step, whether the shared ticks gain an option for frame r12's 20 px boxes and rows without
  dividing lines (left open by A1806).
- `docs/developers/design-system.md` "Spacing rhythm": as Task 1.
- The PR sets the Card readers phone picture beside frame r2 and lists the difference: r2 draws the
  content 16 px in and the header 24 px in (a simplified frame, no ☰ or account menu); the build has
  12 px content and an 8 px header row.

## Checks

- `pnpm --filter @waitron/dashboard exec vitest run src/dashboard-app.test.ts
  src/screens/payments-screen*.test.ts` (read the Tests count); the media package's image library
  tests (`rg -l image-library packages/media/src`).
- Dashboard and media typecheck; prettier on changed files.

## Q1 (for the watcher)

Does the banner row (logo, ☰, account) and the toast stack move to 12 px at phone width too, so the
logo's left edge lines up with the content? (a) **recommended:** no — the spec names the content
only, and the banner's lockup is tuned to fit at 400 px; the 4 px difference is shown in the
pictures. (b) yes, all three to 12 px, checked at 360 and 390 px.

## Q2 (for the watcher)

The Image library's own phone padding: (a) **recommended:** reduce it so the page stays at the 16 px
its approved frames show (A1655); (b) leave it, so it becomes 20 px.

Fresh read: CHANGE, no Critical (two Important — the design-system sentence and the Image library —
and four Minor, all folded in above).
