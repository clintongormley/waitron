# A1854 Part 7 — dashboard phone padding and the simulator banner's wrap

Spec: `docs/superpowers/specs/2026-12-04-a1854-card-readers-design.md`, "Part 7 — shared and small
(F33, F34)". Queue item A1854, lane A. Branch `feat/a1854-7-dashboard-phone-padding`. Light path: no
risk trigger (no data, permission, fiscal or cross-package contract change). Not fiscal.

**What a manager gets:** on a phone (48 rem wide or narrower), every dashboard page's content sits
12 px in from the screen's edges instead of 8 px, so paragraphs no longer look as if they touch the
edge; and the Card readers page's "Card payments are simulated. No real card is charged." banner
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
- Check the wide layout is unchanged: the same file's wide-screen gutter cases (search `paddingLeft`
  / `table-body-gutter`) still pass.
- Look at Devices, Printers and Card readers at 390 × 844 in light and dark, plus one table page
  (Products) and one form page (Venue settings → Venue), and compare with the same pages on main:
  nothing cut off or wrapping worse because 8 px less width is available. Pictures to
  `~/waitron-campaign/a1854-7-shots/`, never committed.

## Task 2 — simulator banner wraps evenly (F34)

- `apps/dashboard/src/screens/payments-screen.ts`, the `.banner` rule (the simulator banner,
  `data-test="simulator-banner"`): add `text-wrap: pretty`.
- No unit test: `text-wrap` changes only where the browser breaks lines, which a DOM test cannot
  read without measuring line boxes, and the result depends on the font. Check by picture at 390 px
  in English and Spanish ("charged." / "cobra." not alone on the last line); if the picture shows no
  difference from main at 390, say so in the PR.

## Docs and backlog

- `docs/backlog.md`: Part 7 is A1854's last part, so its entry under "Payments and card readers"
  (line ~695) is deleted. Its one remaining open point becomes a short entry in the same area: on the
  paired step, whether the shared ticks gain an option for frame r12's 20 px boxes and rows without
  dividing lines (left open by A1806).
- `docs/developers/design-system.md`: no sentence states the shell's 8 px phone gutter today (grep
  `space-2` / "8 px" near "phone"), so nothing to change; if the implementer finds one, it follows.

## Checks

- `pnpm --filter @waitron/dashboard exec vitest run src/dashboard-app.test.ts
  src/screens/payments-screen*.test.ts` (read the Tests count).
- Dashboard typecheck; prettier on changed files.

## Q1 (for the watcher)

Does the banner row (logo, ☰, account) and the toast stack move to 12 px at phone width too, so the
logo's left edge lines up with the content? (a) **recommended:** no — the spec names the content
only, and the banner's lockup is tuned to fit at 400 px; the 4 px difference is shown in the
pictures. (b) yes, all three to 12 px, checked at 360 and 390 px.
