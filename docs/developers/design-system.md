# Design system

Every screen in this project is built from `wt-*` primitives styled by `--wt-*` tokens.
This document is the contract. If you are building a view, read this first.

`DESIGN.md` at the repository root is a short summary of this look for design tools, with
`.impeccable/design.json` beside it. Both hold hand-made copies of token values: whoever changes a
token updates the copies, and `scripts/design-md-tokens.test.ts` fails while a copy it checks
differs from its token. That check is weaker than its name; the test file's opening comment
lists what it checks and what it does not.

## Shared package boundary

`@waitron/ui-core` owns account-form controls: button, input, textarea, card, icon, spinner,
form actions and error summary, plus theme tokens, common styles (the filled field box,
`fieldStyles`, among them) and keyboard helpers.
Waitron's `@waitron/ui` keeps its existing root and deep component imports as re-exports.
Venue controls and brand asset delivery stay in `packages/ui`.

Develop against workspace source; use the built tarball for another repository.
`pnpm --filter @waitron/ui-core test:package` checks both the workspace tarball and the
separately staged registry artifact outside the workspace, including declarations and real
Chromium rendering. Run it from a committed, clean checkout; the staged variant checks source identity. See
[the package guide](../../packages/ui-core/README.md). Private registry publication
and Cloud screens remain separate release work.

## The rule

**No hardcoded chrome.** No hex colours, no `rgb()`/`hsl()`/`hwb()`/`lab()`/`lch()`/`oklab()`/
`oklch()`/`color()`/`color-mix()` colours, no named colours (`red`, `blue`, …), no font sizes, no radii, no
px spacing above `1`, and no `rem`/`em` sizing at all (not even inside `min()`/`max()`/`clamp()`)
in any component or view. Every such value reads a token instead. `transparent`, `currentColor`,
and `inherit` are legitimate escape hatches, not chrome, and so are the system colours inside
`@media (forced-colors: active)` (see "Forced colours", below); no guard checks where a system
colour is used.
`packages/ui/src/no-hardcoded-chrome.test.ts` discovers primitives and style modules via
`import.meta.glob(["./components/*.ts", "./*.ts", ...])` (excluding `*.test.ts` and `index.ts`),
scans each primitive's `static styles` and each exported stylesheet, and fails on violations. It
covers a new primitive automatically.
`scripts/no-hardcoded-chrome-views.test.ts` reads the declaration values in every Lit `css` tagged
template in a non-test `.ts` on disk under `apps/dashboard/src`, `apps/till/src` and every
`packages/<name>/src/dashboard` (skipping the folders `sourceFilesIn` in
`scripts/no-till-as-issuer.mjs` ignores, such as `node_modules` and `dist`), and refuses hex, the
colour functions, the same short list of named colours, and `rem`/`em` (a `var()` fallback
included). It does not see `px` sizes; styles outside a `css` tag (inline `style=` attributes,
`unsafeCSS` strings, string constants such as `DRAWER_BREAKPOINT` or `PHONE_WIDTH`, `index.html`);
selectors, quoted strings and the contents of `url(…)`; the condition of an at-rule that opens a
block (`@media`, `@container`, `@supports`, …; a `@media` or `@container` size condition cannot use
`var()`, so app breakpoints stay literal); a value interpolated with `${…}`, and part or all of the
rest of the template after a regular expression inside `${…}` whose text holds `//`, `/*`, a quote,
a backtick or a `{`; or `apps/setup`, `apps/server` and a package's other folders. The rule above still applies to
everything the guards do not see.
The shared package also runs `packages/ui-core/src/no-hardcoded-chrome.test.ts` and
`packages/ui-core/src/tap-target-and-focus.test.ts` directly over its own controls.

If a token you need does not exist, add it to the token layer — do not inline a value. A `--wt-*`
name a stylesheet reads must be declared in the token layer. `scripts/style-token-names.test.ts`
checks only that some file under `apps/` or `packages/` declares it, not where, by reading text;
its header lists what it cannot see.

## Browser support

A browser feature that is Baseline widely available (the status the modern-web guidance gives each
feature) may be used freely; a newer one only together with a fallback, so the screen still works on
an older iPad. The owner chose this on 2026-11-15, picking "Widely available + fallbacks" for the
modern-web guidance review.

Setup, dashboard and till call `startWithPopover` before mounting. It loads the bundled
`@oddbird/popover-polyfill` only when `HTMLElement.prototype` has no own `popover` property.
If that chunk fails, startup records `ui.popover_load_failed` and attempts to mount the app;
controls that query the missing API can fail during updates or interaction. Reload to retry loading
the fallback. Keep open-state CSS in the forgiving selector
`:is(:popover-open, .\:popover-open)`, escaping the backslash in a Lit CSS string.
Lit replaces the shadow-root styles the polyfill injects, so components keep `popoverVisibilityStyles`
in their own styles (`baseStyles` includes it). A host that uses neither must include that fragment.
The fragment also keeps open fallback surfaces above the following field. The fallback has no native
top layer. Pinned cells with an open fallback row menu need their own stacking rule. Check real
pointer hit-testing in containing tables and dialogs.

## Setting up a theme root

```ts
import { applyTokens } from "@waitron/ui";

applyTokens(document.querySelector("#app")!);
```

`applyTokens(root)` marks `root` with `data-wt-theme-root` and adopts the token stylesheet (a
single cached `CSSStyleSheet`, shared across every call) onto `root`'s document — or its shadow
root, if `root` lives inside one — via `adoptedStyleSheets`. The token CSS itself is written
entirely in `:where()`-wrapped attribute selectors (`:where([data-wt-theme-root])`,
`:where([data-wt-theme-root][data-theme="light"])`, etc. — see "Themes" below for why every one of
them is `:where()`-wrapped), so what a given theme root resolves depends only on its own
attributes. That means two elements on the same page can both be theme roots — one
`data-theme="light"`, one `data-theme="dark"` — and each resolves `--wt-*` independently and
simultaneously. That's what the workbench demonstrates, and what
`packages/ui-core/src/tokens/multi-root.test.ts` pins down with an assertion: two roots mounted at once,
each still reporting its own resolved `--wt-color-bg`.

## Themes

Light and dark ship by default. Selection order:

1. `prefers-color-scheme` — the default, read from the OS/browser.
2. `data-theme="light" | "dark"` on the theme root — always wins, in both directions.

**The dashboard, the till and setup set `data-theme` from the Theme choice saved in this
browser.** Each app's `main.ts` calls `startThemeChoice(document.documentElement)`
(`packages/ui/src/theme-choice.ts`) before it starts the app. Light and Dark set `data-theme`;
Follow device removes it and leaves the operating system's setting in charge. The choice is saved
under the `localStorage` key `waitron-theme` as `light` or `dark`; Follow device removes the key,
so nothing saved means Follow device, which is the default. Blocked storage or a value it does
not know also reads as Follow device. A pick the browser refuses to save still applies to the open
page. Other open tabs that share the saved value follow a pick, through the `storage` event.

A saved value is shared only by pages with the same scheme, host and port. Read from the code, not
tried on a box: one box reached by two names (its IP address and `waitron.local`) keeps two
choices; setup is always served over HTTPS, so a trading listener serving plain HTTP keeps a
choice separate from setup's; in the dev stack the three apps run on three ports and keep three.

Certificate-help pages read the same saved choice when you open them, including the Waitron logo.
They keep the device setting when no recognised choice can be read.

**The token layer sets more than `--wt-*` custom properties: each of its three blocks also sets the
CSS `color-scheme` property**, to `light` or `dark` to match. That is what makes controls the app
does not paint itself — native radios, checkboxes and scrollbars — drawn in the right theme, because
the browser draws those from `color-scheme` and never from `data-theme`. Without it the dark theme
got the light drawing, and an unchecked radio came out as a solid white dot heavier than the checked
one's ring. `color-scheme` is an inherited property, so the base block's `color-scheme: light` also
stops a theme root nested inside a dark one from being drawn dark while its colour tokens resolve
light. Both are pinned in `packages/ui-core/src/tokens/colors.test.ts`. The dashboard nests theme roots
inside its own (`applyTokens(document.documentElement)`, `apps/dashboard/src/main.ts:26`): the
Appearance page's preview makes each of its two panels one inside its shadow root, with
`data-theme="light"` and `"dark"` (`apps/dashboard/src/widgets/theme-preview.ts`), and the label
print frame the dashboard and setup share is one (`packages/ui/src/print-label.ts:23`). The label takes
its typeface, sizes and Bold weight from Waitron's own token file (`WAITRON_DEFAULTS.structure`),
never from the page. A venue's text size, typeface and weights therefore do not reach paper.

**Before any code runs, each staff app's `index.html` declares `<meta name="color-scheme" content="light
dark">`**, so a device set to dark paints the empty page dark rather than white. Once the tokens
apply, the theme root's own `color-scheme` wins, so a saved Light choice on a dark device gets a
brief dark page instead. Measured by loading each `index.html` in Playwright's Chromium set to dark
and reading the centre pixel: `rgb(255,255,255)` without the line, `rgb(18,18,18)` with it, and
`rgb(247,247,248)` with it plus `data-theme="light"` and `colors.css` on the page. Guard:
`scripts/color-scheme-meta.test.ts`, weaker than its name: reads text. The customer menu declares
`light` before its snapshot loads, then applies the scheme and tokens prepared for that snapshot.
The dashboard preview and **Style** dialog prepare them from the saved colours and typefaces or
the current draft. Saving the venue default updates the preview while retaining the tab's Online
settings draft.

**Every rule in the token layer — the `prefers-color-scheme` block and both `data-theme` blocks —
is wrapped in `:where(...)`, which contributes zero specificity.** `data-theme` still wins over
`prefers-color-scheme` in both directions, but purely by **source order** (the `data-theme` rules
are written after the `@media` block in `colors.css`), not by specificity.

This matters beyond theme selection: because every built-in rule sits at specificity 0, **any**
plain selector in a deployment's own stylesheet — a class, an ID, an attribute selector — outranks
the token layer and wins, regardless of whether `data-theme` is set. An earlier version of this
file wrapped only the `prefers-color-scheme` block in `:where()` and left the two `data-theme`
blocks as plain attribute selectors (specificity 0,2,0). That made a deployment override like
`.brand { --wt-color-primary: purple }` (specificity 0,1,0) lose to the `data-theme` block whenever
`data-theme` was set — silently breaking retheming on exactly the configuration the shipped
workbench itself uses (each panel sets `data-theme` directly). See
`packages/ui-core/src/tokens/structure.test.ts`'s `deployment rules override the token layer's defaults
even when data-theme is set` for the regression test.

## Retheming a deployment

A venue changes its look on Venue setup → Appearance, which stores a theme and writes the 22 colours,
three radii, four text sizes, the typeface and three weights of `THEME_TOKENS` (`packages/ui-core/src/theme/tokens.ts`) from the
venue's choices, warning about hard-to-read colours and text sizes drawn under 12 px rather than refusing them. The override
described below is for a deployment's own stylesheet. A venue theme's sheet, built from worked-out
values only, outranks the token layer the same way.

Override tokens on the theme root, with an ID selector of your own — not an inline style, and not
a bare `[data-theme]` selector, which stops matching under Follow device because that choice removes
the attribute (`packages/ui/src/theme-choice.ts`). A class or a bare `[data-wt-theme-root]` selector
beats the token layer but gives way to a theme the venue saved on Venue setup → Appearance, whose sheet
uses that selector (`packages/ui-core/src/theme/sheet.ts`); an ID beats both. Never patch component
styles.

```css
#app {
  --wt-color-primary: #7c3aed;
  --wt-radius-md: 0px;
}
```

This works whether or not `#app` also carries `data-theme` — see "Themes" above.

Overriding `--wt-color-primary` leaves every token that holds Waitron's brand colour, or a shade of it, at
Waitron's values — `--wt-color-primary-text`, `--wt-color-primary-hover`, `--wt-color-focus`,
`--wt-color-field-label-focus`, `--wt-color-primary-disabled`, `--wt-color-surface-lifted` and
`--wt-color-stepper-button` — and
overriding `--wt-color-danger` leaves `--wt-color-danger-hover`, `--wt-color-danger-disabled`,
`--wt-color-danger-pulse-dim` and `--wt-color-tab-danger-tint` at Waitron's red (and overriding
`--wt-color-warning` leaves `--wt-color-warning-pulse-dim` and `--wt-color-tab-warning-tint` at
Waitron's amber, and overriding `--wt-color-success` leaves `--wt-color-tab-ready-tint` and
`--wt-color-badge-success-text` at Waitron's green). Set each one too, with a light and a dark value (see Tokens → Colour).

## Tokens

### Colour

Most of the contrast rules the palette is held to are listed once, in
`packages/ui-core/src/theme/contrast-rules.ts`: `packages/ui-core/src/tokens/colors.test.ts` runs all of them against the browser's
resolved tokens, and the theme derivation runs the ones that read a colour a theme writes against a
venue's colours. A rule written in `colors.test.ts` alone, such as the CIEDE2000 and CIELAB lightness
checks of the calm card edge and the pulse dim colours, is not run by the derivation.

`--wt-color-bg`, `--wt-color-surface`, `--wt-color-surface-raised`, `--wt-color-surface-lifted`,
`--wt-color-surface-sunken`, `--wt-color-track`, `--wt-color-text`, `--wt-color-text-muted`, `--wt-color-primary`,
`--wt-color-on-primary`, `--wt-color-primary-text`, `--wt-color-primary-hover`, `--wt-color-danger`,
`--wt-color-on-danger`, `--wt-color-danger-hover`, `--wt-color-primary-disabled`,
`--wt-color-on-primary-disabled`, `--wt-color-danger-disabled`, `--wt-color-on-danger-disabled`,
`--wt-color-success`, `--wt-color-on-success`, `--wt-color-warning`, `--wt-color-on-warning`,
`--wt-color-border`, `--wt-color-focus`, `--wt-color-scrim`, `--wt-color-logo-plate`, `--wt-color-paper`,
`--wt-color-ink`, `--wt-color-camera`, `--wt-color-on-camera`, `--wt-color-field-fill`,
`--wt-color-field-underline`, `--wt-color-field-line`, `--wt-color-field-label-focus`, `--wt-color-field-fill-disabled`,
`--wt-color-field-value`, `--wt-color-google-button-fill`, `--wt-color-google-button-line`,
`--wt-color-google-button-text`, `--wt-color-stepper-button`, and the calendar's
`--wt-color-palette-{red,orange,amber,yellow,lime,green,teal,cyan,sky,blue,indigo,purple,magenta,pink,brown,grey}`, `--wt-color-day-standard` and
`--wt-color-day-closed`, the table map's `--wt-color-table-{free,seated,bill,reserved,calm}`,
and the search result's `--wt-color-highlight`, each with an `--wt-color-on-…` text colour, and the prep stations'
`--wt-color-station-<colour>`, each with a `-dot` and no text colour of its own, and, with no text
colour, the list card's calm left edge `--wt-color-table-calm-edge` and the colours a pulsing floor
ring dims to, `--wt-color-danger-pulse-dim` and `--wt-color-warning-pulse-dim`, and the zone tabs'
`--wt-color-tab-{danger,warning,bill,ready,seated}-tint`

`--wt-color-stepper-button` is the hover tint of `wt-number-stepper`'s − and + buttons: `#ddf5ff`
in the light theme and `#102a32` in the dark.

The three `--wt-color-google-button-*` tokens are the colours Google's sign-in branding guidelines
give its button, for the dashboard's Google sign-in button only: fill `#ffffff`, line `#747775` and
text `#1f1f1f` in the light theme, and `#131314`, `#8e918f` and `#e3e3e3` in the dark.

`--wt-color-logo-plate` is the white plate a venue logo is drawn on on dark screens when the logo
has no version for dark screens, and behind the Look card editor's logo picture (A841): `#ffffff`
in both themes, and no venue theme writes it.

`--wt-color-paper` and `--wt-color-ink` are a print preview's paper and ink: `#ffffff` and
`#000000` in both themes, and no venue theme writes them.

`--wt-color-camera` and `--wt-color-on-camera` are `wt-qr-scanner`'s framed camera box and the
corner brackets and caption drawn over it: `#15171b` and `#e9ecf1` in both themes, and no venue
theme writes them. The caption sits on its own strip of `--wt-color-camera`, so it reads at that
pair's contrast (the `camera` rule) whatever the camera shows; the brackets are drawn straight
over the picture and carry no words.

Colours are semantic, not literal. There is no `--wt-color-blue`. The one named set is the
calendar palette below, because there the colour's name is what the operator picks. `--wt-color-scrim` was added
after the rest of the palette to back `wt-dialog`'s `::backdrop`. Two overlays, chosen by what is
open: the dark scrim, `--wt-color-scrim`, goes behind dialogs, sheets (the till's menu sheet and
row-action sheets included) and the dashboard's drawer; the light veil goes only over what a
dropdown left open in place covers, which today is the till's menu box. The
veil is `--wt-color-veil` (the theme's page colour, `--wt-color-bg`, at 70%, so it is never white
in dark) with `backdrop-filter: blur(var(--wt-blur-veil))` (4 px); under
`prefers-reduced-transparency: reduce` it is `--wt-color-veil-solid` (the page colour at 85%) and
no blur. All three are in `structure.css`, derived from the page colour, so a venue theme's page
colour carries into them. Reuse one of the two rather than inventing a third.

`--wt-color-surface-sunken` is the fill of a sold-out till tile: `#d6d9e0`, the value of
`--wt-color-border`, in the light theme, and `#101216`, the value of `--wt-color-bg`, in the dark,
so in the dark theme a sold-out tile sits at the page's own level, below an available tile's
`--wt-color-surface`.

`--wt-color-track` is the empty track behind the Opening hours Week's bars, on the page on a wide
screen and on a card on a phone, behind the Opening hours Month's bars on each date, and the part of a `wt-slider`'s range after its thumb: `#cdd0d8` light and `#333945`, the value of `--wt-color-border`,
dark, 1.4:1 or more from both `--wt-color-bg` and `--wt-color-surface` with `--wt-color-text` at
4.5:1 or more on it (the "bar track" cases in `packages/ui-core/src/tokens/colors.test.ts`).

`--wt-color-surface-lifted` tints a `wt-data-table` row that opens something while hovered or
while it contains visible keyboard focus, and a `wt-choice-row` under the pointer. It differs
from `--wt-color-bg`, `--wt-color-surface` and `--wt-color-surface-raised` in both themes and keeps
`--wt-color-text`, `--wt-color-text-muted` and `--wt-color-danger` at 4.5:1 or more. The "lifted
surface" test in `packages/ui-core/src/tokens/colors.test.ts` checks that contrast.

When you drag a row in a `ReorderController` list or in a table’s **Customise** dialog, a tilted
copy of its grip and name follows the pointer vertically within the list. The copy uses the
regular surface, a primary outline and `--wt-shadow-2`. A dashed box shows the landing slot.
Passed rows slide aside over `--wt-duration-move`, or move at once with reduced motion. Release
to show the row in its new slot, or press Escape to return it to where you grabbed it. The shared
paint comes from `packages/ui/src/components/wt-drag-copy.ts`.

In **Menus → Structure**, **Products → Tree** and **Departments and zones**, the dashed box marks
where you picked up the row. The copy hangs below the pointer, lined up with the start of the row,
and shows its name and leading details. A dashed blue line marks a drop between rows. In a tree,
pale blue with a dashed outline marks the row you will drop into. When you move a zone with the
keyboard, the grip stays visible and the dashed line shows where you can drop it.

On **Menus → Device home page**, the whole shortcut keeps its own colours in the tilted copy.
The copy hangs just below the pointer and stays within the sides of the preview. The other tiles
slide aside as you drag, opening a full-size dashed slot where the shortcut would land. When the
pointer is between rows, the tiles slide home. Your new order takes effect in the editor when you
release over a shortcut, and you choose **Save** to keep it.

`--wt-color-primary-text` is the primary colour as small text: `#007392` light, `#71cfeb` dark,
the same values as Waitron's own `--wt-color-primary`. It is 4.5:1 or more on `--wt-color-bg`,
`--wt-color-surface`, `--wt-color-surface-raised` and `--wt-color-surface-lifted` in both themes,
which the "primary text" cases in `packages/ui-core/src/tokens/colors.test.ts` hold. It
holds its own value rather than reading `--wt-color-primary`, so a deployment that overrides the
primary colour has to override this one as well, with a light and a dark value: no single colour
reaches 4.5:1 on both themes' `--wt-color-bg`. A venue's theme writes it: worked out
from the theme's own button colour, unless it is set by hand, and Waitron's own value when the theme
chooses neither (`THEME_COLOURS`, `packages/ui-core/src/theme/tokens.ts`). The dashboard and the
till apply the theme in use (`packages/ui/src/venue-theme.ts`). A manager edits it on System →
Appearance (A841), and the management API (`/management-api/themes`,
`/management-api/theme-in-use`) and a configuration transfer can write it too.

Text in the brand colour — a link, a status word, a badge, a hovered card action's label — reads
`--wt-color-primary-text`. `--wt-color-primary` paints fills, lines, outlines, icons and spinners,
which need 3:1 against what they sit on rather than 4.5:1. Guard:
`scripts/primary-coloured-text.test.ts`, weaker than its name: it reads text, and refuses only a
`color:` declaration whose value is `var(--wt-color-primary)` (with or without a fallback) outside
the icons and spinners its `GRAPHIC_USES` list names by file and selector
(`scripts/primary-coloured-text.test.ts:54-95`). Its header lists what it misses
(`scripts/primary-coloured-text.test.ts:9-19`):

- a rule that sets another token to the brand colour, such as
  `--wt-color-text: var(--wt-color-primary)`;
- `fill:`, `stroke:` (an SVG `<text>`) and `-webkit-text-fill-color`;
- a `var()` inside another function, such as `color-mix(…)` or `rgb(from …)`;
- `currentColor` or `inherit` taken from a parent painted in the brand colour;
- a colour set from script: `.style.color`, `style.setProperty`, `styleMap`, an SVG `fill="…"`
  attribute;
- an inline `style="…"` in an `.html` file, since it reads only an `.html` file's `<style>` blocks;
- a declaration inside a literal that holds `/*` before it and `*/` after it, which it reads as a
  comment;
- an allowlisted selector whose element later shows text, since the list names a selector, not what
  it draws;
- files `git ls-files` does not list (a new file before `git add`, a coverage report), files outside
  `apps/` and `packages/`, files ending `.test.ts`, and `.js` and `.mjs` files.

One use of the button colour it cannot see was checked by hand on 2026-10-21 and stays, being a
graphic: the floor map's drag line, `stroke: var(--wt-color-primary)` in
`packages/ui/src/components/wt-floor-map.ts`. The one text site of that kind found then, the
printer name's redeclared `--wt-color-text` (`apps/dashboard/src/screens/printers-screen.ts`),
moved to `--wt-color-primary-text`, and a case in `printers-screen.test.ts` sets the two tokens to
different values and checks the name takes the text one.

`--wt-color-primary-hover` and `--wt-color-danger-hover` are the fills a primary and a danger
`wt-button` take under the pointer: `#09607a` and `#9a1f18` light, `#8ae2fd` and `#ffa197` dark,
each further from its button's text colour than the resting fill, so the label reads at 4.5:1 or
more on it, and at least 1.2:1 from the resting fill, so the hover shows (the "hover fills" cases
in `colors.test.ts`). Like `--wt-color-primary-text` they hold
their own values, so a deployment rule that overrides `--wt-color-primary` or `--wt-color-danger`
must set the matching hover token too, in both
themes; and a venue's custom theme writes `--wt-color-primary-hover` but never
`--wt-color-danger-hover`: danger is a colour with a meaning, outside `THEME_COLOURS`.

`--wt-color-primary-disabled` / `--wt-color-on-primary-disabled` and `--wt-color-danger-disabled` /
`--wt-color-on-danger-disabled` are the fill and text of a disabled, not loading, primary and danger
`wt-button`: `#7acae9`/`#ffffff` and `#d9928e`/`#ffffff` light, `#16353e`/`#91a9b2` and
`#3d2828`/`#c09894` dark. In dark each fill is within 1.5:1 of `--wt-color-surface` and
`--wt-color-surface-raised`, and each text reads at 4.5:1 or more on its fill (the "disabled button
colours" cases in `colors.test.ts`). Like the hover tokens they hold their own values, and
a venue's custom theme writes the two primary ones but neither danger one.

Opening hours → Year (`packages/venue-service/src/dashboard/opening-hours-year.ts`) fills a day
with its season's stored colour, painted with that colour's station tint (`season-tint.ts`, below),
`--wt-color-day-standard` where no season holds it, and `--wt-color-day-closed` when it is closed.
A public holiday has a red number and flag. The number uses `--wt-color-holiday-text` on the season
tint. On a closed holiday, the number and flag use `--wt-color-holiday-on-closed`. A special day has
a solid purple border, including when it is also a holiday. The date's accessible name gives its
holiday, special day, Today and Closed where they apply.

**2026-10-09, A366 slice 2:** the date colour picker and transitional stored `colour` are retired
(venue-service's `schema/hours.ts`, deleted in A506-5, and migration `0038_clammy_klaw.sql`). The palette
below remains available as shared tokens; Calendar's named mode uses only the red, purple, blue,
standard and Closed fills. (2026-10-13, A506-5: the blue Working day fill went with named days.
A506-6 replaced the Calendar with the Year, above.) The earlier six-colour date choice is recorded in the historical
[Hours plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-05-hours.md). **2026-10-17, A753:** the palette grew to
thirteen, in the owner's rainbow order, and periods and staff roles pick from all of it.
**2026-10-18, A783:** yellow joined it after amber, sky after cyan and magenta after purple
(`CALENDAR_COLOURS`, `packages/shared/src/calendar-colours.ts`).

| Fill                         | Light     | Text on it | Dark      | Text on it |
| ---------------------------- | --------- | ---------- | --------- | ---------- |
| `--wt-color-palette-red`     | `#c62828` | `#ffffff`  | `#ff7a70` | `#2a0705`  |
| `--wt-color-palette-orange`  | `#ef7a1e` | `#2a1000`  | `#ff8a3d` | `#2a1000`  |
| `--wt-color-palette-amber`   | `#f5a623` | `#241500`  | `#f5b34a` | `#241500`  |
| `--wt-color-palette-yellow`  | `#fbdf1d` | `#231c00`  | `#f6e04a` | `#221c00`  |
| `--wt-color-palette-lime`    | `#84cc16` | `#121d00`  | `#a6dc4a` | `#142000`  |
| `--wt-color-palette-green`   | `#1e7a4f` | `#ffffff`  | `#4ac08d` | `#06190f`  |
| `--wt-color-palette-teal`    | `#0c7480` | `#ffffff`  | `#1fa596` | `#03201c`  |
| `--wt-color-palette-cyan`    | `#22b8d8` | `#04161c`  | `#8be0f2` | `#04181e`  |
| `--wt-color-palette-sky`     | `#0a8fd6` | `#04121f`  | `#3cb4f2` | `#041422`  |
| `--wt-color-palette-blue`    | `#2f55d4` | `#ffffff`  | `#7aa2ff` | `#06101f`  |
| `--wt-color-palette-indigo`  | `#3730a3` | `#ffffff`  | `#8b7bff` | `#120c3a`  |
| `--wt-color-palette-purple`  | `#7e3fb8` | `#ffffff`  | `#c39bf0` | `#1d0b33`  |
| `--wt-color-palette-magenta` | `#c0139f` | `#ffffff`  | `#ec6ae6` | `#2a0628`  |
| `--wt-color-palette-pink`    | `#c2185b` | `#ffffff`  | `#ff8cc6` | `#2e0619`  |
| `--wt-color-palette-brown`   | `#7a4b2a` | `#ffffff`  | `#c9976e` | `#1f1006`  |
| `--wt-color-palette-grey`    | `#6b6e78` | `#ffffff`  | `#8b8d98` | `#101216`  |
| `--wt-color-day-standard`    | `#dff3e8` | `#16181d`  | `#183626` | `#eceef2`  |
| `--wt-color-day-closed`      | `#3a3b42` | `#ffffff`  | `#d5d7de` | `#101216`  |

The "calendar day colours" cases in `packages/ui-core/src/tokens/colors.test.ts` hold, in both
themes, that each text colour is 4.5:1 or more on its fill, that the palette fills differ from
each other and from both reserved fills, that the standard and Closed fills are 3:1 or more apart,
and that the `prefers-color-scheme` blocks give the same values as the explicit themes. They do not
hold that two palette colours are told apart by eye: the light standard fill, for one, is only
about 1.2:1 against `--wt-color-surface`, which is why the words carry the meaning.

A season is painted with the colour stored on it (`seasons.colour`, one of the
`CALENDAR_COLOURS`), using that colour's station paint rather than tokens of its own: the station
fill as its tint, the station dot as its line, and `--wt-color-text` as its text
(`SEASON_TINT_TOKENS` and `seasonTintStyles` in `season-tint.ts`, under
`packages/venue-service/src/dashboard/`, over `STATION_COLOUR_TOKENS`, `station-colour-styles.ts`).
`seasonTintStyles` sets `--season-tint`, `--season-on-tint` and `--season-tint-line` on each
`[data-tint]` element, whose value is the colour's name; `seasonTints` reads a stored value that
names no calendar colour as grey. The season chips (`season-chips.ts`), the Year's days, the chips of both season painters
(`season-painter.ts`, `staffing-season-painter.ts`), the period dialog's and the Periods page's
season chips (the Periods page's through `::part(tint-<colour>)` rules over `SEASON_TINT_TOKENS`,
`periods-list.ts`) take the tint. The season dialog's colour chooser uses the line for its swatches.
The Month's and the Staffing month's days
take the line as their top border. The band along the top of both season painters' bars takes the
line too (`band` on `painter-frame.ts`). A special day stores no colour: the band of both
special-day painters and the runs both months draw over special dates use solid
`SPECIAL_DAY_LINE` (`season-tint.ts`), `--wt-color-palette-purple`. Season lines remain solid.
Two seasons may share a colour. A new venue's four seasons are Spring green, Summer amber, Autumn
orange and Winter blue (`DEFAULT_SEASONS`, `packages/venue-service/src/season-rules.ts`): the
colours are the same in every language, and the names are written in the venue's staff language
(`STARTER_SEASON_NAMES`, `packages/venue-service/src/starter-content.ts`). The season's name and
dates are always written on its chip.

The "season paints" cases in `season-tint.test.ts` hold, in both themes and for every calendar
colour, grey included, that the text is 4.5:1 or more on the tint and that the line is 3:1 or more
from the tint, from `--wt-color-surface` and from `--wt-color-surface-raised` (a painter's
background); and that `SPECIAL_DAY_LINE` is 3:1 or more from `--wt-color-surface`,
`--wt-color-surface-raised` and `--wt-color-bg`. On Opening hours Month, the special day’s name also appears in purple.

A prep station's colour (`STATION_COLOURS`, `packages/shared/src/station-colours.ts`) paints its
Routes cells with `--wt-color-station-<colour>` for choices set in that cell and
`--wt-color-station-<colour>-pale` for cells that follow another setting. The key and period-line dots use `--wt-color-station-<colour>-dot`. There is no text colour per station: a cell's text keeps
`--wt-color-text`, `--wt-color-text-muted`, `--wt-color-warning` or `--wt-color-danger`.

| Fill                         | Light     | Dot       | Dark      | Dot       |
| ---------------------------- | --------- | --------- | --------- | --------- |
| `--wt-color-station-red`     | `#fde2e1` | `#d64545` | `#592222` | `#e15656` |
| `--wt-color-station-orange`  | `#fde6cf` | `#c26a1f` | `#55301a` | `#e09452` |
| `--wt-color-station-amber`   | `#fcefc0` | `#a67a00` | `#44391a` | `#e0ba52` |
| `--wt-color-station-yellow`  | `#f7f2a8` | `#827800` | `#3e3c0c` | `#dcd43c` |
| `--wt-color-station-lime`    | `#e9f4c9` | `#688c19` | `#323f18` | `#b1e052` |
| `--wt-color-station-green`   | `#d6f0dc` | `#2d934b` | `#194325` | `#52e07a` |
| `--wt-color-station-teal`    | `#d0eeea` | `#1e9085` | `#19413d` | `#52e0d2` |
| `--wt-color-station-cyan`    | `#d3ecf7` | `#1a8abb` | `#1d3f4e` | `#52b6e0` |
| `--wt-color-station-sky`     | `#cce6fe` | `#1f77cf` | `#0a2c43` | `#3a9fe8` |
| `--wt-color-station-blue`    | `#dce6fb` | `#2f66d6` | `#223459` | `#5483e1` |
| `--wt-color-station-indigo`  | `#e1e0f8` | `#5b55d0` | `#242259` | `#7e79e7` |
| `--wt-color-station-purple`  | `#ecdff8` | `#8d4fcf` | `#3d2259` | `#a667e4` |
| `--wt-color-station-magenta` | `#fcd7fa` | `#b8259f` | `#4d1d4b` | `#dc5ad6` |
| `--wt-color-station-pink`    | `#fbdfec` | `#d2468c` | `#59223d` | `#e05299` |
| `--wt-color-station-brown`   | `#eee2d6` | `#8a5a3c` | `#42362c` | `#c29170` |

The "station colours" cases in `packages/ui-core/src/tokens/colors.test.ts` hold, in both themes,
that each of those four text colours is 4.5:1 or more on every fill, that each dot is 3:1 or more
from every fill and from `--wt-color-surface`, that `--wt-color-focus` is 3:1 or more on every fill
and on `--wt-color-surface-lifted`, that the fills differ and so do the dots, and that
the `prefers-color-scheme` blocks give the same values as the explicit themes. A further case holds
that every pair of dark fills is at least as far apart, by CIEDE2000 colour difference, as the
closest pair of light fills. The pale-fill check measures muted text at 4.5:1 and the focus ring at
3:1 against the pale fill.

The till's table map paints a table's fill, and its text, from the pair of tokens each fill names,
through `floorMapFillStyles` (`packages/ui/src/floor-map-fills.ts`), a Lit stylesheet that styles an
element carrying `data-fill="<fill>"` inside a shadow root whose styles include it, as
`wt-floor-map`'s do. The fills `free`, `seated`, `bill`, `reserved` and `calm` read
`--wt-color-table-<fill>` and `--wt-color-on-table-<fill>`; `ready` reads `--wt-color-success` and
`--wt-color-on-success`; `danger` reads `--wt-color-danger` and `--wt-color-on-danger`; `warning`
reads `--wt-color-warning` and `--wt-color-on-warning`; and `plain` reads `--wt-color-surface` and
`--wt-color-text`. The table tokens:

| Fill                        | Light     | Text on it | Dark      | Text on it |
| --------------------------- | --------- | ---------- | --------- | ---------- |
| `--wt-color-table-free`     | `#dff3e8` | `#16181d`  | `#183626` | `#eceef2`  |
| `--wt-color-table-seated`   | `#1f6feb` | `#ffffff`  | `#4c8dff` | `#06101f`  |
| `--wt-color-table-bill`     | `#7e3fb8` | `#ffffff`  | `#c39bf0` | `#1d0b33`  |
| `--wt-color-table-reserved` | `#fde7c8` | `#16181d`  | `#4a3a1c` | `#eceef2`  |
| `--wt-color-table-calm`     | `#e4ecfb` | `#16181d`  | `#22304a` | `#eceef2`  |

The "table fill colours" cases in `packages/ui-core/src/tokens/colors.test.ts` hold, in both
themes, that each text colour is 4.5:1 or more on its fill, that the five fills differ, that
`--wt-color-danger` and `--wt-color-warning`, the colours of a map table's outline and its pulse
ring, are 3:1 or more on `--wt-color-surface`, and that the `prefers-color-scheme` blocks give the
same values as the explicit themes.

`--wt-color-on-success` is the text on a ready (green) map table: `#ffffff` light, `#06190f` dark.
Each zone tab tint is the colour of its tab's bar at 18% over `--wt-color-surface`:

| Tint                          | Its bar                   | Light     | Dark      |
| ----------------------------- | ------------------------- | --------- | --------- |
| `--wt-color-tab-danger-tint`  | `--wt-color-danger`       | `#f1d8d7` | `#422e31` |
| `--wt-color-tab-warning-tint` | `--wt-color-warning`      | `#eae0d1` | `#40372a` |
| `--wt-color-tab-bill-tint`    | `--wt-color-table-bill`   | `#e8dcf2` | `#383347` |
| `--wt-color-tab-ready-tint`   | `--wt-color-success`      | `#d6e8e1` | `#223a35` |
| `--wt-color-tab-seated-tint`  | `--wt-color-table-seated` | `#d7e5fb` | `#22304a` |

The "map and zone tab colours" cases in `colors.test.ts` hold, in both themes, that
`--wt-color-on-table-calm` is 4.5:1 or more and `--wt-color-field-line` 3:1 or more on the calm
fill; that calm and free are 10 or more apart by CIEDE2000; that `--wt-color-on-success` is 4.5:1 or
more on `--wt-color-success`; that `--wt-color-text` is 4.5:1 or more and the bar 3:1 or more on
each tint; that each tint is its bar at 18% over the surface; and that the `prefers-color-scheme`
blocks give the same values.

A status badge (`wt-lozenge`) paints each of its five tones as a ground and its text. Two colours are
its own:

| Token                           | Use                                         | Light     | Dark      |
| ------------------------------- | ------------------------------------------- | --------- | --------- |
| `--wt-color-badge-neutral-tint` | the neutral badge's ground                  | `#e8eaef` | `#4a5160` |
| `--wt-color-badge-success-text` | the success badge's words on the ready tint | `#146b4b` | `#4ac08d` |

The other tones reuse existing colours: current is `--wt-color-primary-text` on
`--wt-color-surface-lifted`, warning `--wt-color-warning` on `--wt-color-notice-warning-tint`, and
danger `--wt-color-danger` on `--wt-color-notice-danger-tint`. The "status badge colours" cases in
`colors.test.ts` hold, in both themes, that each badge's text is 4.5:1 or more on its ground (the
current badge's pair through the primary-text group), and that the `prefers-color-scheme` blocks give
both badge colours the same values as the explicit themes. In dark, the `neutral-badge-ground` group
in `contrast-rules.ts` holds the neutral ground at 1.8:1 or more from the page, the surface and a card
(`--wt-color-bg`, `--wt-color-surface` and `--wt-color-surface-raised`). The theme derivation runs
it, so a dark page, surface or card colour set by hand that comes closer warns, offering a fix when
one exists.

`--wt-color-table-calm-edge` is the soft left edge of a calm list card: `#8fb7f5` light, `#4d6aa6`
dark. `--wt-color-danger-pulse-dim` and `--wt-color-warning-pulse-dim` are the colours a pulsing
floor ring and a forgotten station card's band and outline reach
half-way: `#e8bebc` and `#dccbb3` light,
`#bd9ba0` and `#b9aa94` dark. The "floor ring and calm edge colours" cases in `colors.test.ts` hold,
in both themes, that the edge is 2:1 or more on `--wt-color-surface` and 1.4:1 or more on
`--wt-color-border`, and 15 or more by CIEDE2000 from `--wt-color-primary`; that each dim colour is
15 or more by CIEDE2000 from its full colour and no more than 10 CIELAB lightness below it; and
that the `prefers-color-scheme` blocks give the same values. A further case holds that each light
dim colour is its full colour at 30% over `--wt-color-surface`.

`--wt-color-warning` is the amber for a warning that is not yet an error, such as the alerts count
badge when some open alert is a warning and none is an error. Text on it uses `--wt-color-on-warning`.

`--wt-color-highlight` is the background of matched text in a search result, and
`--wt-color-on-highlight` its text colour:

| Fill                   | Light     | Text on it | Dark      | Text on it |
| ---------------------- | --------- | ---------- | --------- | ---------- |
| `--wt-color-highlight` | `#fff3b0` | `#241500`  | `#614a0f` | `#fff3b0`  |

The "search highlight" cases in `packages/ui-core/src/tokens/colors.test.ts` hold, in both themes,
that `--wt-color-on-highlight` and `--wt-color-text` are each 4.5:1 or more on the fill, and that
the `prefers-color-scheme` blocks give the same values as the explicit themes.

The `--wt-color-field-*` tokens paint the filled form field and shared edges. See "The field box" under Forms.

| Token                            | Light     | Dark      | Paints                                                    |
| -------------------------------- | --------- | --------- | --------------------------------------------------------- |
| `--wt-color-field-fill`          | `#edf5f8` | `#24313a` | the field's background                                    |
| `--wt-color-field-underline`     | `#7c9097` | `#647c84` | the bottom line at rest and the dashed line when disabled |
| `--wt-color-field-line`          | `#7d8390` | `#7a8291` | the off switch track and shared edges such as the held kitchen card's border |
| `--wt-color-field-label-focus`   | `#007392` | `#71cfeb` | the label of the focused field                            |
| `--wt-color-field-fill-disabled` | `#f7f7f8` | `#1f2229` | a disabled field's background                             |
| `--wt-color-field-value`         | `#231f20` | `#eceef2` | the value typed or chosen                                 |

The underline marks the boundary at 3.02:1 on the fill in both themes. Its contrast on the
surface, raised surface and page is 3.34, 3.34 and 3.12 in light mode, and 3.87, 3.44 and 4.25 in
dark mode. `colors.test.ts` checks both line tokens at 3:1 on all four backgrounds and the primary
focus line at 3:1 on the fill. It also checks the text colours at 4.5:1 on the fill and the muted
text at 4.5:1 on the disabled fill. The typed value measures 14.76:1 in light mode and 11.48:1 in
dark mode. The test checks that the OS preference and the explicit `data-theme` give the same
tokens.

Categories, products and menu sections use named palette colours. Their swatches read the theme's
fill token. On the till and in the Dashboard Device Home Page preview, a painted product tile
pairs that fill with the theme's matching text token (`packages/ui/src/menu-tile-styles.ts`). For
sold-out tiles, the fill recedes to an edge stripe and the label uses the standard text colour.
A dish within ten minutes of its station's last orders, or past them, carries the `clock` icon,
`--wt-font-size-md` square, `--wt-space-1` from the tile's top start corner, in
`--wt-color-text-muted` (a painted tile's own ink). A stopped dish (`data-last-orders="stopped"`) is
drawn on `--wt-color-surface` with its name and price in `--wt-color-text-muted` and stays tappable;
the sold-out look wins when both apply. Under the menu box, search and filters, one line led by the
clock names the stations closed, then the soonest counting down (`lastOrdersLine`,
`apps/till/src/widgets/last-orders-line.ts`).
[Tile colours and contrast checks](products.md#colour).

The Look card, Advanced and Menu Style use `colourValueField` from
`apps/dashboard/src/widgets/color-field.ts`. The square shows the colour and opens the browser's
colour window. It matches the height of the labelled `wt-input` code box or the compact box in
Advanced. The code uses capitals in the ordinary field font. Clear the code with ✕ or erase it to restore
the default named in the empty box.
[Option D](../superpowers/specs/2026-12-02-one-of-each-ui-design.md#round-9--colour-pickers-a1809).

**A menu's Device Home Page, on the till and in the dashboard's preview.** The till's menu browser
and the dashboard's Device home page tab draw the tiles and home blocks through
`packages/ui/src/menu-tiles.ts`. Under search come two blocks, the shortcuts
and the menu's own structure, in the order the menu sets for every device. The first block
has no visible heading, only an accessible name. Between the two sits a divider: the second
block's name ("Full menu" or "Shortcuts") in `--wt-font-size-sm` and `--wt-color-text-muted`,
between two 1px `--wt-color-border` lines, as that block's heading. A block with nothing to show is
not drawn, and then there is no divider. The grid fits its available width (`HOME_GRID_COLUMNS`).
On the till's Counter, the structure block also holds a **Custom item** tile (A1564): a dashed
border on a transparent fill, with a `plus` icon `--wt-font-size-xl` square in
`--wt-color-text-muted` (`customItemTile`, `apps/till/src/widgets/menu-tiles.ts`). The dashboard's
preview does not draw it.
Each tile takes at least 15% of the grid within a 100–160px range, and the grid has up to seven
columns. Where the Counter draws dish names whole rather than cut with "…" (a window matching
`PHONE_WIDTH` or `LANDSCAPE_PHONE`, or a portrait one up to 900 px wide: `compactDishNameStyles`),
no column is narrower than 100 px times the name size over 14 px (`--menu-tile-min-width`), so
larger text gives fewer, wider tiles. Empty tracks preserve the width of each tile when the last row is short. The till and
preview use painted or neutral tiles with centred names. The owner removed tile photos and the nutrition mark
on 24 November (“i think we drop the photos, and the icon”). You can still use the till's filter or
long-press a product for its information. A folder identifies a section and the accessible name
includes "Section": the outlined `menu-section` icon, `--wt-font-size-xl` (22 px) square in
`--wt-color-text-muted`, `--wt-space-1` above the name. A section or set menu the menu filter rules out keeps its
notice, and draws its folder at `--wt-font-size-md` with no gap so the notice fits the tile. A
product tile's name is bold, 15 px below a 720 px viewport and `--wt-font-size-md` from it, where
the till's tiles are narrower than the drawings; its price is 13 px at `--wt-font-weight-medium`,
in `--wt-color-text-muted`, or in a painted tile's own ink at full strength (the drawings' 85% falls
under 4.5:1 on some colours). No font-size token holds 15 or 13 px, so both are drawn from the
`--wt-font-size-*` tokens. A product tile shows its
menu price or the range of its variant prices, including sold-out variants, with one amount when
the prices are equal. It appends the unit once for units other than Each.

**The Device home page tab** shows one editable preview up to 792px wide. **Shown first** sits above
it with two equal choices, **Shortcuts** and **Full menu**. On a phone the control fills the available
width with the label above it. On a wide screen the label sits beside the buttons.

The grip sits in the top start corner of each shortcut and its named Remove button in the top end corner. The arrow keys and dragging move the tile one
place or to a chosen position. Escape cancels a drag. Dashed tiles mark missing or unpublished
targets and say why a device would leave the slot empty. **Add shortcuts** stays after the last
shortcut, including on an empty page. It opens one searchable list of active products and sections
the menu reaches. Section choices identify their kind. Add stages the selections in the order you
chose them.

The fixed **Cancel** and **Save** bar uses the same position as Structure. One Save writes the
shortcut arrangement and Shown first choice together. Cancel and leaving ask before discarding
edits. Publish the menu to send the saved arrangement to devices.

**Menu wording.** Spanish restaurant menus are "cartas"; an account menu remains "menú".
The Structure tree and shortcut picker label an included menu "Menu: <name>" / "Carta: <name>",
so you can distinguish it from a section with the same name.

**The till's Spanish words.** The till's Spanish uses one word for each thing
([till redesign §7.18](../superpowers/specs/2026-11-26-till-handheld-redesign-design.md#718-pass-3-the-spanish-words)):

| English          | Spanish                                                      | Not                                                                                   |
| ---------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| receipt          | ticket ("factura simplificada" where the legal name matters) | recibo                                                                                |
| order, on screen | pedido                                                       | comanda                                                                               |
| the till         | caja                                                         | terminal, TPV                                                                         |
| try again        | Reintentar on a button; Inténtalo de nuevo in a sentence     | Intentar de nuevo, Volver a consultar, Reinténtalo                                    |
| could not load   | No se pudo cargar … (No se pudieron cargar … for a plural)   | No se ha(n) podido cargar, leer or consultar; No se pudo (pudieron) leer or consultar |
| course           | orden del plato                                              | orden de plato                                                                        |

"Comanda" stays for what a kitchen station receives, including a station's printout ("comanda de
estación"). A handheld stays "terminal de camarero" or "terminal de mano". Where the till names the
dashboard's "Recibos" tab, it uses the tab's own name. A physical read, such as an NFC sticker,
keeps "No se ha podido leer". The POS device kind is called "Dispositivo TPV". "Datáfono",
"lector de tarjetas", "servidor", "Devolución"/"Devolver" and "carta" already are the one word and
stay. `apps/till/src/i18n/strings.test.ts` reads, as text,
the till's catalogue, its help text and the tables in `codes.ts` (the refund messages included), and
refuses the dropped words there; it does not read the guide pages, nor Spanish written inline in `codes.ts`'s message
functions or in components.

**The till's menu head.** Above the tiles the browser draws one block (`[data-menu-head]`): the
menu box (`till-menu-switcher`) on its own line whenever a menu can be ordered from, then the search
with the diet and allergen filter's 44 px outlined icon button beside it, drawing the `menu-filter`
icon (three lines, each shorter than the one above), then the path when you open a section.
The dashboard Home preview uses the same outlined search field and the same path from
`packages/ui/src/menu-path.ts`. Both search fields show "Search the menu" / "Buscar en la carta".
The path starts with a ghost button showing only the `home` icon and named "Home" /
"Inicio", then a button for each section on the way, then the section shown, which is not a button
and carries `aria-current="location"`; `›` separators in `--wt-color-text-muted` are hidden from
screen readers. Its buttons are in `--wt-color-primary-text` and the section shown in
`--wt-color-text`, all bold, 15 px below a 720 px viewport and 16 px from it (no font-size token
holds either, so both are drawn from `--wt-font-size-md` and `--wt-font-size-lg`), and each step is
at least `--wt-tap-min` tall. Under the path the head pulls the tiles up by
`--wt-space-3` plus half `--wt-space-1`, so the first row's top sits 32 px below the middle of the
path's words, the grid's own room for a count included. On the till, opening a section scrolls the
path into view. The head scrolls with the tiles unless the browser carries `pinned-head`, which
makes it `position: sticky; top: 0` on
`--wt-color-bg`. Guards: `menu-path.test.ts`, `menu-browser.toolbar.test.ts` and the "head" cases in
`menu-browser.test.ts`.

**The till's menu search.** The till and dashboard Home preview label the field "Search" / "Buscar".
The search field sits above both blocks, on home and inside a
section; typing replaces the view with results, and clearing returns to where it was. Its results
list the shown menu first, headed "<menu> (this menu)", then each other menu the device's service
zone serves that has a match, headed with that menu's name, in the zone's order; the group
headings are `h3`s, a thin line (1px, `--wt-color-border`) separates one group from the next, and
each tile is that menu's own offer at its own price. The results' "Search results" `h2` is visually
hidden on the till and in the dashboard preview: it still names the results region and is still a
heading for screen readers, but takes no space on screen. When the shown menu has no match but
another menu has, its group says "No products match in this menu"; when no menu has one, there are
no groups, only "No products match in any menu". A device served one menu sees one list with no
group headings and no line. The group sections carry no accessible name, because two menus may
share one. The dashboard's preview searches the products in the menu you are editing.

On the till, matching sections share the results grid with products, ordered together by closeness
and then their displayed traversal order; products that match only by their customer-facing name
follow, ranked the same way. Section matching reads the displayed content-language name; product
matching reads the staff name, then the customer-facing name resolved as the till resolves content
(its language, else the content default). A product result shows its staff name, and a product
matching both names is listed once. Variant names are not searched. A section populated before the menu filter
but empty after it, and a set menu the menu filter rules out, stay disabled. Tapping an enabled section clears search and opens that copy;
for another served menu, the app first selects that menu, then opens the requested path. Neither
section action adds anything to your basket. The dashboard Home preview keeps its product-only search.

### Structure

`--wt-space-1` … `--wt-space-6` (4–32px), `--wt-radius-sm|md|lg`, `--wt-font-family`,
`--wt-font-family-mono` (text read or copied character by character, such as a key or a log line),
`--wt-font-family-google` (the Google sign-in button only), `--wt-font-size-sm|md|lg|xl`,
`--wt-font-size-payment-amount` (42px at the default browser size, used by `wt-amount-block`),
`--wt-font-weight-normal|medium|bold`, `--wt-google-mark-size` (20px), `--wt-google-mark-gap`
(10px) and `--wt-google-button-line-height` (20px) (the Google sign-in button's "G", the gap after
it and its label's line height), `--wt-google-button-font-size` and
`--wt-google-button-font-weight` (Google's sign-in button's label size and weight, 14px and 500,
which no theme writes), `--wt-shadow-1|2`, `--wt-focus-ring`, `--wt-focus-offset`,
`--wt-menu-count-ring-width` (2px, the ring the till's menu tiles draw round a count),
`--wt-dialog-max-width`, `--wt-modal-compact-width`,
`--wt-modal-standard-width`, `--wt-modal-max-width`, `--wt-modal-medium-height`, `--wt-modal-inline-margin`, `--wt-modal-inline-padding`, `--wt-keyboard-inset` and
`--wt-keyboard-top` (0px; only the till sets them), `--wt-form-max-width`,
`--wt-field-max-width`, `--wt-cell-name-max-width`,
`--wt-stepper-field-width` (5.5rem, 88px at the normal browser size), `--wt-stepper-button-width` (24px),
`--wt-slider-thumb-size` (16px, the size `wt-slider` draws its round thumb, and its marks are
inset by half of it, see its row),
`--wt-help-badge-target` (24px) and `--wt-help-badge-size` (20px) (a help-mode badge's target and
the circle drawn inside it; see "Help mode"), `--wt-camera-height` (230px),
`--wt-camera-bracket-size` (34px), `--wt-camera-bracket-line` (4px),
`--wt-camera-bracket-inset-block` (40px) and `--wt-camera-bracket-inset-inline` (70px) (`wt-qr-scanner`'s
framed camera box and its corner brackets, see its row), `--wt-price-field-width`,
`--wt-opacity-disabled`, `--wt-opacity-hover`, `--wt-duration-fade`,
`--wt-duration-move`, `--wt-duration-disclosure`, `--wt-duration-pulse-slow`,
`--wt-duration-pulse-fast`,
`--wt-field-height`, `--wt-field-line-width`, `--wt-field-line-width-active`,
`--wt-dropdown-row-height`, `--wt-letter-spacing-caps|wide` (0.04em and 0.1em),
`--wt-row-field-min-width` (12rem), `--wt-date-field-max-width` (16rem, a date picker's widest),
and the sizes particular to one view: the dashboard's
`--wt-approvals-…`, `--wt-overview-…`, `--wt-menu-list-…`, `--wt-authenticator-…` and
`--wt-image-preview-…` tokens and the till's `--wt-till-…` tokens

**Shadows may lift more than they do today** (owner, 2026-11-22, choosing "Allow more depth" for
`DESIGN.md`): new work may use shadows to lift cards and buttons, starting from `--wt-shadow-1|2`
and adding a token for any new step, never an inline value.

The field tokens size the filled form field (see "The field box" under Forms):
`--wt-field-height` (56px) is a labelled field's height, above `--wt-tap-min`, which
`packages/ui-core/src/tokens/structure.test.ts` holds; `--wt-field-line-width` (1px) is the filled
field's bottom line at rest and the outlined field's border at rest, and `--wt-field-line-width-active`
(2px) the filled field's focused or invalid line and the outlined field's focused border;
`--wt-dropdown-row-height` (48px) is the least height of a row in `wt-combobox`'s and `wt-address-lookup`'s open lists.

The type scale is 0.75rem, 0.875rem, 1.125rem and 1.375rem (`--wt-font-size-sm|md|lg|xl`),
which draw at 12px, 14px, 18px and 22px with the normal 16px browser root. The owner's
15 November 2026 “Both now” choice supersedes A179's fixed-pixel scale and sub-16px typed fields.
Shared fields and their dropdown searches use `--wt-text-control-font-size`. With a fine primary
pointer the field stylesheet uses `--wt-field-text-font-size-fine`, which starts at 14px at the
normal root. The default starts at 16px. Both honour larger inherited or venue text. Standalone
search fields, including the table search, start at 16px with either pointer and follow larger
browser or venue text. Price boxes
use 6.25rem and number
steppers 5.5rem, so enlarged typing text has room. Standalone server pages and connection-bootstrap
keep their independent styling. The copied tokens that hold rem lengths match the shared rem defaults; every server page that
declares them converts each rem back to pixels when rendering (`fixedFontValue`) to keep those
pages outside this change. A venue's theme
can scale all four together, from 100% to 130% in 5% steps, rounded to whole reference pixels before conversion to rem (`fontSizes`,
`packages/ui-core/src/theme/tokens.ts`); spacing, the tap minimum and every other token stay as
they are. A theme can also set the typeface — the device's own or a serif, named in `TYPEFACES`
and turned into CSS only by `typefaceStack` (`packages/ui-core/src/theme/text.ts`) — any of the
four sizes as the size at 100%, which Text size then scales, and the three weights from 400 to
800. The code typeface (`--wt-font-family-mono`) and Google's button type never change. The dashboard
uses its bundled Google Sans Medium on the Google sign-in button alone (A228, see the login
section). The customer menu and its dashboard preview bundle Noto Sans for the menu style.
Body text is `--wt-font-size-md`:
`baseStyles` sets it on the host of each component that includes it, the dashboard, setup and till
shells among them, and each of those apps'
`index.html` sets it on `<body>` for anything drawn outside the app's own element. That `<body>`
also sets the Normal weight (`--wt-font-weight-normal`), which a component's text inherits unless
it sets a weight of its own, and so does each panel of the Look card's preview for its draft. The
weight is set there and not on each component's host, so a component drawn inside bold text stays
bold. `baseStyles` also gives `strong`, `b`,
`h1`–`h6` and `th` the Bold weight (`--wt-font-weight-bold`, 600) wherever a component sets none of
its own, so a theme's Bold reaches them; components that include `baseStyles` no longer use the browser's own bold,
700 (pages built without `baseStyles` still do: the custodian's offline page and the server's own pages, such as the help guide). A size in `rem` follows the browser's root text size. The three apps leave that root to the
browser and opt into native OS scaling with `<meta name="text-scale" content="scale">` where
supported. Safari and Firefox ignore this opt-in, so this change does not follow an iPhone or
iPad's system Text Size setting; browser zoom remains available. No real iPhone focus-zoom or
OS-text-size run has been made. QR labels and recovery packs convert the default sizes
back to pixels at their paper boundary, preserving their 14px body and 22px heading sizes.

| Source, checked 2026-11-15 | Source words | Applied here |
| --- | --- | --- |
| [Chrome's text-scale guidance](https://github.com/GoogleChrome/modern-web-guidance/blob/main/skills/modern-web-guidance/guides/accessibility/respect-os-text-scale.md) | “Unsupported in: Firefox and Safari.” | The opt-in is a progressive enhancement; Safari/iPad system Text Size is outside this change. |

The normal text roles are pinned in real Chromium by `packages/ui-core/src/tokens/structure.test.ts`,
`packages/ui-core/src/components/wt-card.test.ts` and
`packages/ui-core/src/components/wt-input.test.ts`, and by two cases each in the dashboard, setup
and till app suites: one for the app's own text, one for text on the page outside it. The Normal
weight is pinned on `<body>` by a case in each of those three app suites, on the preview's panels
by `apps/dashboard/src/widgets/theme-preview.test.ts`, and a component inside bold text staying
bold by `packages/ui-core/src/base-styles.test.ts`.

`--wt-duration-fade` is how long `wt-notice` takes to fade out once its time is up.
`--wt-duration-move` is how long something takes to slide into its place: a row while a list is
reordered by dragging in `ReorderController` (`packages/ui/src/reorder-table.ts`), or a bottom
sheet rising into view.
`--wt-duration-disclosure` is how long a disclosure body takes to open or close (900 ms).
`--wt-duration-pulse-slow` (2 s) and `--wt-duration-pulse-fast` (1 s) are one cycle of a floor
ring's pulse, which dims it to `--wt-color-danger-pulse-dim` or `--wt-color-warning-pulse-dim`
half-way, at full opacity — in dark, toward grey, not to the card;
`packages/ui/src/floor-ring.ts` holds the floor rings' keyframes. A forgotten card on the station
screen keeps its own keyframe, reads the fast duration and dims its band and outline to
`--wt-color-danger-pulse-dim` half-way (`station-queue-styles.ts`); the pass's forgotten flash keeps its own
keyframe and reads the fast duration.

Secondary and ghost `wt-button` variants keep their fill and text at full opacity on hover;
their default border reads `--wt-color-primary-text`. If your screen paints the border through
`::part(button)`, give it its own hover cue too: an outside part rule overrides the shared border
rule. Google sign-in uses its text token for the hovered border, painted tiles use their readable
ink, and an invalid image choice adds an inset line in the error colour. Primary and danger variants use their hover fill
tokens at full opacity. A hover must preserve the label's contrast, including coloured text and
muted prices in a till tile.

`wt-combobox`'s option rows hover onto `--wt-color-bg`, not the raised surface: the raised
surface equals the popover panel's own background in the light theme, so a raised-surface hover
would not show.

`wt-button` also exposes its inner `<button>` as a CSS part (`part="button"`), so a consuming
screen can layer its own hover accent onto specific buttons — `wt-button.foo::part(button):hover`
— without changing what a variant looks like everywhere else `wt-button` is used. See "Card action
buttons" under "Page composition" below for the pattern this exists for. The dashboard's Google
sign-in button uses the same part to repaint its fill, line, text colour, font, line height and
the gap before its label (`wt-button.google::part(button)` in `apps/dashboard/src/screens/login-screen.ts`; see
the login section).

`--wt-dialog-max-width` (`min(90vw, 48rem)`) exists so `wt-dialog` never spells out a literal
`rem` value inline — the no-hardcoded-chrome guard (see below) checks `rem`/`em` sizing, not just
`px`, so any component-level size, including one wrapped in `min()`/`max()`/`clamp()`, must resolve
through a token. `wt-modal` has three sized widths, each a token: compact, `--wt-modal-compact-width`
(`28rem`, 448px); standard, `--wt-modal-standard-width` (`42rem`, 672px); and wide,
`--wt-modal-max-width` (`64rem`, 1024px), which is also the width of a modal given no size (see
the `wt-modal` entry below). A fourth size, `full`, fills the window less `--wt-modal-inline-margin`
on every side; only the floor plan editor uses it. `wt-dialog`, `wt-help-tooltip` and `wt-relative-time`'s box read their own token and are at most
`48rem` (768px). Some add and edit forms are built in `wt-dialog` rather than `wt-modal`, so they are held to 768px too. Outside `wt-modal` a few pieces read the
compact size token, `--wt-modal-compact-width`: the product editor's Pricing unit chooser and Menu
publications set their `--wt-dialog-max-width` from it; grep the token for the others. To resize
any other dialog, set `--wt-dialog-max-width` (the till's device chooser does).

`--wt-form-max-width` (`36rem`, 576px at the default text size) is the form width: the one width
of a form inside a `wt-modal` (owner, 2026-09-30, C105). A field there grows no wider than it,
however wide the modal is, and in a modal whose body is narrower (a compact one, or any size on a
phone) it takes the body's whole width instead. The form width is not the standard modal size: a
standard modal is wider, so its body holds a form at the form width beside a classic scrollbar
(17px allowed for it). `wt-modal` sets `--wt-field-max-width` to it on its body and its footer, and every shared field reads
`--wt-field-max-width` as its `max-width` — `wt-input`, `wt-textarea`, `wt-combobox`, `wt-address-lookup`, `wt-colour-chooser`, `wt-price-input`,
`wt-number-stepper`, `wt-switch`, `wt-slider`, and the line that shows a form's message
(`formMessageStyles`, so both the message a dialog shows in its footer and the one a
`wt-form-actions` placed in the body shows above its buttons). `--wt-field-max-width` is `none` at
the theme root. It narrows nothing else: a table, a preview, a `wt-disclosure`, a screen's own
paragraphs (unless the screen applies the width to them, below). By default the footer's buttons keep the modal's full width. A screen does not set its own
form width; it chooses the modal's size.

The seven field elements' label, hint and error are inside the element, so the cap holds them too.

Outside a `wt-modal`, `--wt-field-max-width` is the theme root's `none`, so a field on a page, or in a `wt-dialog`
that is not inside a `wt-modal`, is as wide as its container, as before; a `wt-dialog` placed
inside a modal's body inherits the cap. Page forms are bounded by their screen's own column instead
(the setup wizard's raised column, and the `max-width` of screens such as backup and sign-in),
so they were left alone. At 390px wide a modal's body is narrower than the token, so a field there
still takes the body's whole width.

The dashboard's `invoice-email-dialog.ts` sets `--wt-field-max-width` to the form width on its
`wt-dialog`, so its fields and a refusal in the footer are held to the form width. No footer message widens a `wt-dialog` (see its entry in the
primitives table).

A screen that styles its own native control reads the same variable on the element wrapping it.
A screen whose own layout
makes a row of fields grow to fill the modal reads it on that row, so a button beside a field stays
beside it: the Printers screen's `.field-row` does, for the known-address row's address, port and
Connect. The calibration wizard's answers row, "Print width test" row and results row read it too,
so the button ends where the answers end. The zone editor's `.form` and the zone and department
editors' shared `formFooterStyles` read it to match the footer to the modal form width. The station
editor (`station-editor.ts`) applies it to its minutes row, its notes and its
printers read-out, so they end where its fields end. Guards: the form-width
cases in `packages/ui/src/components/wt-modal.test.ts` (`wt-input`, `wt-textarea`, `wt-combobox`,
`wt-price-input`, `wt-number-stepper` and `wt-switch`, and the message at 1280px; each field and the
message bounded by the narrower of the form width and the body in every modal size at 1280px; wide
content and the footer row at full width; each field at the body's width at 390px; each field at its container's width outside a modal); `wt-slider`'s own case "the field max-width token bounds the slider's width" (`packages/ui/src/components/wt-slider.test.ts`); the calibration case in
`apps/dashboard/src/screens/printers-screen.test.ts`; one 1280px case each in
`packages/adjustments/src/dashboard/reasons-screen.test.ts` and
`packages/venue-service/src/dashboard/department-dialogs.test.ts` (these two measure the
reasons screen's two role `wt-combobox`es and the department Rename dialog's `wt-input` and
field error); the station editor's case "at %ipx (printers managed: %s) the minutes, notes and
read-out end where the fields end" in `packages/venue-service/src/dashboard/station-editor.test.ts`;
and the Save alignment cases at 1280 and 390px in the zone editor's `zone-edit-dialog.test.ts` and
the dashboard's `dashboard-app.receipt-tab.test.ts`. A new field primitive that does not read
`--wt-field-max-width` is seen by none of them, and neither is a new screen-styled native control.

`--wt-cell-name-max-width` is the shared sizing value for name content. Its 140px default is wider
than the default `--wt-tap-min`; `packages/ui-core/src/tokens/structure.test.ts` checks that
relationship in the shipped tokens. A form chooses how it uses the value to fit its layout.
The [earlier variants-table measurements and phone-width checks](https://github.com/clintongormley/waitron/blob/4e24db3f7afeb68e0efe6cc494ea1d5ed2e85620/docs/developers/design-system.md#L716-L772)
remain the historical receipt for the variants table.

### `--wt-tap-min`

Minimum interactive target, 44px, **on both axes**. POS screens are touched under time pressure by
staff who are not looking carefully — a numpad key ("1", "+", "−") fails just as badly if it's
44px tall but only 32px wide as if it were too short. `wt-button`, `wt-input`, `wt-textarea`,
`wt-price-input`, `wt-number-stepper`, `wt-switch`, `wt-slider`, `wt-combobox`, `wt-address-lookup`, `wt-colour-chooser`, `wt-help-switch` and `wt-stepper` size the element that actually
forms the hit target (the inner `button` for `wt-button`; the inner `input` for `wt-input`; the
inner `textarea` for `wt-textarea`; the inner `input` and the unit button for `wt-price-input`; the
inner `input` for `wt-number-stepper`; both `:host` and `.control` for `wt-switch`; the inner
range `input` for `wt-slider`;
the `.trigger` button for `wt-combobox`; the inner `input` for `wt-address-lookup`; the `.trigger` button and each row for `wt-colour-chooser`; the inner `button` for `wt-help-switch`; the −, + and bin buttons for `wt-stepper`) — never an element that can overflow its own container
(see "Hit targets must not overflow their container" below). A field's control (`.field-control`
in `fieldStyles`) takes `min-width: var(--wt-tap-min)` and `min-height: var(--wt-field-height)`
(`wt-textarea` moves the floated label's share of that height into its field box's top padding,
but never lets the textarea itself fall below `--wt-tap-min`, growing the box instead), or
`--wt-tap-min` in a compact field. Among the field primitives, `wt-number-stepper`'s two buttons are
the one exception, by the owner's decision (A263, 2026-10-03): each is `--wt-stepper-button-width` (24px) wide, because the
number between them keeps them apart and 24 by 24 CSS px is WCAG 2.2's level AA minimum (criterion
2.5.8; the 44px figure is the level AAA criterion 2.5.5).

Owner reaffirmed this exception on 2026-11-12 (A1358): “Keep 24 px”.

A `wt-help-tooltip` in help mode is also below `--wt-tap-min`, by the approved A582 spec (§3.2):
while help is on its target is `--wt-help-badge-target` (24px), again WCAG 2.2's
level AA minimum. Its always-mode button stays `--wt-tap-min` square, and so does a help-mode
badge inside a `wt-menu-row`, which sits in the flow between options rather than alone over a
corner (the "while help is on the badge takes its own --wt-tap-min square at the trailing end, beside the option" case in
`packages/ui/src/components/wt-menu-row.test.ts`). Pinned by "it is a 24px
target around a 20px circle" in `packages/ui/src/components/wt-help-tooltip.help-mode.test.ts` and
the badge case in `packages/ui-core/src/tokens/structure.test.ts`. axe's `target-size` rule cannot
pin it: it passes a small target with nothing else within 24px of it (criterion 2.5.8's spacing
exception), which is what a lone badge is.

The dashboard sidebar's page rows and group headers use `--wt-space-6` (32px) minimum
height with a fine pointer (A325, owner 2026-10-07). With a coarse pointer they retain
`--wt-tap-min` (44px). This exception applies to sidebar navigation only.

On the till's opened held or served group, More's tap area is `--wt-tap-min` (44px) wide but 24px
tall, below `--wt-tap-min`, by the watcher's decision (2026-11-29 19:41); see
[The order's sent rows (till)](#the-orders-sent-rows-till). Pinned by the cases in
`apps/till/src/widgets/sent-row-unfold.test.ts` that call `expectStateRowTaps`.

Outside the field primitives, `wt-relative-time`'s words are an inline button below `--wt-tap-min`, under criterion 2.5.8's
exception for a target in a sentence (quoted in its row of the component table); that is the
implementer's choice and awaits the owner's view (`docs/backlog/till.md`, W106's open point (2)). `wt-switch`'s `:host` and `.control` and
`wt-price-input`'s unit button take `min-width` and
`min-height` of `--wt-tap-min`. `wt-button` takes them at its default size and is exactly
`--wt-tap-min` square with `shape="round"`, but its height depends on `size`: `size="lg"` is at
least 1.4 × `--wt-tap-min` tall, and `size="sm"` only `--wt-space-6`, BELOW the tap target (its
`min-width` stays `--wt-tap-min`).

`min-width` is a floor, not a request: `wt-input`'s inner `<input>` sets both `width: 100%` (to
fill its container) and `min-width: var(--wt-tap-min)`, so in a grid or flex cell narrower than
44px it will **overflow that cell rather than shrink to fit it**. This is intentional — a POS input
that shrinks below the tap-min floor to fit its container defeats the point of the token — but it's
a real, visible layout consequence: if you see a `wt-input` overflowing a narrow cell, that's this
rule working as designed, not a bug. Widen the cell (or the grid track/flex basis it sits in)
rather than the component. `packages/ui/src/tap-target-and-focus.test.ts` mounts `wt-help-switch`,
`wt-help-tooltip` and every primitive that reflects `disabled`, including `wt-input` and `wt-row-actions`, in a deliberately narrower-than-44px host specifically to guard
this floor — removing the `min-width` regresses that guard.

## Primitives

### Navigation with `wt-button`

Set `href` to draw a button-styled native link. Both modes expose the `button` CSS part.
The link opens with Enter and supports the browser's new-tab gestures. Enabled links use system
button colours in forced-colours mode. Use `loading`, `aria-description`, `aria-haspopup`, `aria-expanded`
and `aria-invalid` on action buttons.

A disabled link keeps its accessible name and withholds its address so the browser menu offers no
destination. Links passed to `wt-row-actions` keep their address because the caller owns the anchor.
The dashboard routes a plain click on its own links through the navigation guard. It stops the
click before it reaches the `wt-button` host.

### Loading placeholders

Use `wt-placeholder` for shapes that stand in for content on a first read. Set the shape's
size and position where you place it. The element uses the border colour for its rounded shape and
stays out of the tab order and screen reader announcements.

Use `watchFirstRead` from `@waitron/ui/src/first-read.js` for a first read that already owns its
request. Keep headings and available controls in place, wait 300 ms to draw the shapes, then
add the waiting status at five seconds if the read is still pending. Stop the timer on an answer
or when the view goes away. Use `startFirstRead` when the screen also needs a cancellable
request. The existing connection-recovery screens opt in to the fifteen-second notice.

Use `listReadShapes` for a list. A till with its own shapes can keep them. Draw the last table
positions known to Floor, or show one plain grey area. The decorative waiting spinner uses the
border and primary tokens for its track and arc.

Use `firstReadNotice` for a failed read. It uses a pale danger tint and outline, with the warning
icon and the message at the start. Only the message is inside `role="alert"`. Keep **Try again**
inside the box at the end and outside the announcement. Use `readStateCopy` from
`@waitron/ui/src/i18n/read-state-strings.js` for the shared English and Spanish copy. Keep the
last content available through a failed refresh. The retry button calls the screen's own read.
Where the notice stays on screen while that read is out, pass `retrying` so the button stays where
it is, keeps focus and ignores presses.
`scripts/read-error-retry.test.ts` checks for new copies in TypeScript markup. Its opening comment
lists the forms it misses.

For a shared table, set `loading` while the read is pending and supply a localized
`loadingMessage` for screen readers. Set `readError` with the failure message and a retry
callback. The notice sits above any rows you supply or takes the place of the empty message.
On Servers, omit the rows after a failed list read because the box actions depend on current
status. Use `errorMessage` for a plain error that takes priority over `readError`.

Use `emptyReadMessage` for the empty list sentence. Keep it centred inside the existing frame.
A separate heading or toolbar can keep its Add button.

### Date range filters

Use `wt-date-range-filter` for preset date ranges. Give each filter a heading that names
what its dates apply to. The chip opens an anchored menu on the dashboard and a sheet when
you set `bottom-sheet` on the till. **From / To** shows the two date fields beside each other
and puts the chosen range on the chip. The screen owns the dates behind each preset, decides
which bounds are required and applies the filter when it gets `wt-date-preset` or `wt-date-edit`.

### Full-screen panels and payment controls

Use `wt-full-screen-panel` when your actions need to stay visible while the details scroll. Give
the panel a container with a set height. Put the top bar in `header` and the actions in `footer`.
The default slot scrolls between them. Always set `body-label` so the area has a name when it
becomes a keyboard tab stop. For a modal, put the panel inside `wt-dialog full-screen`. The
dialog's outer body clips its content, so the panel supplies the scrolling. Set the dialog's
`aria-label` and put any heading or description in the panel itself. Send Back through
`requestClose` to keep the dialog's leave check. Keep validation messages and recovery links
immediately above your foot actions. In a wide till order, set `panelInset` on the dialog to the
measured edge of the order column, in pixels. A full-screen dialog fills that column. A compact
dialog centres within it and keeps at least 20 px of space on each side. The backdrop dims the display. When `panelInset` is
unset, a full-screen dialog uses `--wt-dialog-inset-inline-start`. Leave Pay's inset at zero on
a phone and when no order column is visible. Pay passes the same inset to invoice details and
the Equipment sheet, which rises inside the order column on a wide till.

The till's full invoice is such a panel (`till-invoice-details-screen`,
`apps/till/src/widgets/invoice-details-screen.ts`): Back names the screen it came from, the
heading sits over the bill's name, Use full invoice is the foot's one button and Receipt instead
its `link` slot. Its body is `--wt-form-max-width` wide, never wider than the panel less its
margins, as the party name panel's fields are. Its fields come from the block `till-invoice-details-fields`
(`apps/till/src/widgets/invoice-details-fields.ts`), which saves nothing itself: it checks the
fields and hands them to the screen, which sends them on. It is a block of its own so another screen can reuse it. Under Send the invoice, Print it and
Email it are a `wt-segmented-control`, shown only when email is offered.
Its Printer dropdown lists the A4 printers under "A4 printers", the device's own invoice printer
first with "This device's invoice printer" as its second line, then the others
by name in the till's language; then, under "Receipt printers", the device's own invoice printer when
it is a receipt printer, with the same second line, its own receipt printer with "This device's
receipt printer" as its second line, the others by name, and last a plain
"Receipt printer" row when no receipt printer of its own is listed; each A4 row reads closed as
"{name} (A4)" and each receipt row as "{name} (receipt)", and the dropdown keeps that order
(`preserve-order`). Every other till list of printers to choose from lists the printers it offers
the same way: the default first, then the rest by name in the till's language, numbers in names
compared as numbers (`byDefaultThenName` with `createLabelComparator`,
`apps/till/src/state/printer-order.ts`). An Inherit row or a kept earlier choice keeps its place,
and a search still lists its best matches first.

Set `rising` to make the panel a sheet risen from the bottom of the screen: rounded top corners
edged with a border-coloured line, a border-coloured handle above the header, so both show in
either theme, and an upward shadow. It slides up into place each time it appears,
whether newly added to the page or shown again after `hidden` or `display: none`, unless the
device asks for reduced motion. The handle is exposed as `part="handle"`, so a sheet can take its
touch gestures.

A pop-up sheet that rises from the bottom is capped by `--wt-form-max-width` and centred in the
area it opens in. A [till menu sheet](#menu-sheets) becomes a panel above 480 px.

`wt-top-bar` centres its heading and optional `subtitle` between the Back and action areas. Supply
`heading` or put a title button in the `title` slot. Set `back-label` to the previous screen's name
and handle `wt-back` to navigate. Set `close-label` instead on a full-screen panel that closes
rather than goes back: the Back area then draws a 44 px icon-only ghost button with the `close`
icon in the text colour, named by the label, and it sends the same `wt-back`. Set `back-disabled` while the editor is saving. The `action`
slot holds a named icon button. Put the formatted amount in the default slot of `wt-amount-block`.
Give it a `label` and, when needed, a `breakdown` with the amount and any tip or adjustment.

Pay's invoice choice is `till-pay-invoice-line` (`apps/till/src/widgets/pay-invoice-line.ts`),
placed under Pay's ways to pay. With no full invoice saved it is one centred ghost `wt-button`,
"Full invoice instead", in `--wt-color-primary-text`, bold, at `--wt-font-size-md`. Once one is
saved it is a box with a 1 px `--wt-color-border` edge, `--wt-radius-md` corners and the
`--wt-color-surface` fill. It reads "Full invoice · {name}", with Full invoice bold in
`--wt-color-text` and the rest in `--wt-color-text-muted`, the delivery ("Printed on {printer}",
"Printed on A4" or "Emailed to {address}") on the line under it, and a ghost Change at its end
with a 44 px tap area. A ghost "Receipt instead" sits centred under the box while the bill can
still become a receipt: at or under the simplified-invoice limit, and before any payment other
than an advance. The link and Change raise `pay-choose-invoice`, and the till opens the full
invoice screen with Back reading Pay; for a table's bill, that screen's own Receipt instead
follows the same two conditions. Receipt instead raises `pay-receipt-instead`, and the till saves
the receipt choice without leaving Pay. The names are Pay's own because the till's outer handlers
for `choose-invoice` and `receipt-instead` act on the Counter screen and an issued document. The
element is hidden, not removed, while Pay is busy and while it reads the choice again after an
invoice change, so focus can come back to it.

While the venue offers more than one receipt language and the bill's receipt is not yet printed,
the element also names the language the bill prints in: "Receipt in {language} ·" under Full
invoice instead (or alone where a full invoice is not offered), or "Invoice in {language} ·" as the
saved invoice's box's last line, in `--wt-color-text-muted` at `--wt-font-size-sm`, followed by a
ghost Change in `--wt-color-primary-text` at least `--wt-tap-min` high, whose accessible name adds
the line's words. That Change raises `pay-choose-receipt-language`, and the till opens its
receipt-language choice over Pay, holding Pay's controls while the choice is saved.

On Pay's full-screen view (a table's, or the Counter's Pay panel), on a phone or a till, put
`till-device-sheet` (`apps/till/src/widgets/device-sheet.ts`) in the top
bar's `action` slot to choose the reader and printers. Its button opens a bottom sheet with the
camera on, which keeps scanning device stickers, and one boxed dropdown per device the payment uses:
the card reader only with `integrated-card-payment`, the drawer only with `open-cash-drawer`, the
receipt and slip printers only with `print-receipt`. A row with nothing listed still shows while it
holds a refusal, and the card reader's while a practice payment fixes it. A refusal under a row
starts under the row's label. While a full invoice is printed, an Invoice printer row shows in
Receipt printer's place whatever the flags, listing the full invoice screen's Printer rows in that
screen's order (`preserve-order`); its list stays inside the sheet's scrolling part
(`stay-in-box`), opening above the field where the room below is short, so it never covers Done,
which stays below that part. On a phone held sideways, where neither side has room for three rows,
the part scrolls within its own content to give the list the larger side.
The Equipment sheet centres at form width or fills a narrower area.
It only shows and asks; the app sends every pick. Set `disabled` while money is moving, which also
closes an open sheet, and `badge` when the receipt cannot print now. Other Pay views that choose a
device still use the folded row, `till-pay-equipment`.

Place your `wt-button` actions in `wt-foot-button-bar`. It stacks them by default. Use `layout="row"`
for buttons that sit side by side, such as the order buttons and Pay's and Paid's feet on a phone
held sideways; a row wraps a button that does not fit onto another line unless
`--wt-foot-actions-wrap` is `nowrap`. A ghost button in the `link` slot goes below the main actions. Set
`--wt-foot-padding-bottom` when the surrounding screen supplies its own bottom inset.
Use the `footer` part to remove the top border when the buttons share the sheet's surface. Pay and
Paid on a phone held sideways also use it to put the link in a column beside the actions; that rule
assumes the foot holds only the actions and the link.
Use `wt-choice-tile` for an individual option that can be picked. Supply `label`, optional `hint` and
`selected`. Use the `leading` slot for a decorative swatch or icon before the label and mark a swatch
`aria-hidden="true"`. Put a second line, such as an extra's allergen marks, in the `detail` slot: it sits
under the label in small muted text, inside the button and its name. `variant="pill"` draws a fully rounded tile with no check, filled in the text colour while selected; on a selected pill the detail line and the hint take the pill's own text colour. `check-position="start"` keeps a leading check column for ways to pay. The default check
is at the end. `check-position="hidden"` draws no tick but keeps the pressed state, for a tile
whose border and fill already show the choice; `check-position="none"` is for an immediate action and,
on a tile that is not a pill, drops the pressed state too. Tiles expose their own pressed state and native click, so a group can allow one
choice or several without changing the tile. `label-weight="medium"` draws the label in the medium
weight until the tile is picked, then bold, and gives the label the room its bold name needs either
way, so picking never moves it onto another line; the default is bold at every state. A picked
tile's thicker border never makes it taller or shifts what it holds. A group where several
choices can be on at once uses `togglePill`, not this tile. `size="row"` with `check-position="none"` is an action row, such as Find a bill's
"Full invoice instead": at least `--wt-menu-row-height` tall, the label at
`--wt-menu-row-label-size`, a 13px medium muted hint and a `leading` icon at `--wt-menu-row-icon-size` (20px) in
`--wt-color-primary-text` that never shrinks. The hint sits at the end of the label's line when it fits there, at most
half the width beside the icon, wrapping there and breaking a word with no spaces where it must. When it does not fit,
it goes under the label, each of its lines starting at the label's left edge, and the icon is centred on the label and hint. A label that
wraps keeps the icon level with its first line.

Use `togglePill` and `togglePillStyles` (`packages/ui/src/toggle-pill.ts`) for a group where
several choices can be on at once, such as allergens, diets and the till's menu filter. Put the
pills in a `role="group"` element with an accessible name and the `toggle-pills` class, so they
wrap `--wt-space-2` apart. Each pill is a native `aria-pressed` button in the caller's own root,
so the caller keeps its field name, error id, disabled state and focus. A pill is `--wt-tap-min`
tall and fully rounded, with a 1px `--wt-color-border` line on `--wt-color-surface`. An on pill
takes the pick-one bar's chosen colours: filled with `--wt-color-text`, words in
`--wt-color-surface`, bold, with a tick before the optional icon and the name. The tick is
`togglePillTick`, a 16px line 2.25px wide in the words' colour, about as heavy as the bold words;
the shared `check` icon is a thinner filled glyph. The calendar's Select days draws the same tick
while it is on. A pill that
another choice or a parent switched on (`derived`) is filled with `--wt-color-pill-derived` (8%
`--wt-color-text` blended into `--wt-color-surface`) with no visible edge, the check and the name in
`--wt-color-text`, and an optional `hint` such as "· from Vegan" in `--wt-color-text-muted`; it
stays readable when disabled, while any other disabled pill is dimmed. A pill's icons take the
colour of its words. `dashed` draws a dashed line for a "none of these" choice. Use
`wt-segmented-control` instead when exactly one choice can be on.

The till's keypad, `till-numeric-pad`, takes `compact` for the look the till redesign's frames
draw: keys 46px tall (`calc(var(--wt-tap-min) + var(--wt-space-1) / 2)`), 6px apart
(`calc(var(--wt-space-2) - var(--wt-space-1) / 2)`), with figures `--wt-font-size-lg`. Its figures are bold (`--wt-font-weight-bold`) at either size,
as the Round 8 pictures draw them, on every screen that uses it. It is never wider than three of the frames' 118px keys and their gaps (366px), and
sits centred in a wider column, except in the discount and part refund windows, where it and the
amount take the column's width so they line up with the fields above. A screen that wants that look sets `compact`. Pay's keypad at a table or the Counter (outside **An amount**) and the Cash screens (`widgets/bill-pay-dialog.ts`,
`widgets/presented-pay-dialog.ts`, `widgets/find-bill-dialog.ts`) set it by `widgets/compact-keys.ts`: on any screen under 760px
tall, which covers a phone held sideways, and full-size keys otherwise. The discount and part refund
windows set it by `DialogKeysFit` in the same file, described with the amount screens. Cash measures itself
whenever its screen, its body or what the body holds changes size (`CashFit` in
`widgets/compact-keys.ts`), not on each key press: while anything in its body ends under the foot,
full-size keys turn compact, and then compact keys take the tighter figures described under Pay
below, one step a frame. Neither step goes back while the screen keeps its size, so a notice
clearing never resizes the keys, and a notice or refusal turns the keys compact only where
full-size ones would not fit; a new screen size, such as a phone turning, takes the steps again
from the start. Cash sets `--wt-till-keypad-gap` itself so its full-size
keys keep the compact gap. Table Pay's **An amount** keypad (`widgets/amount-pay.ts`), the waiter
float, Cash in or out and drawer close keypads, Give back's amount and a weighed row's amount in
the dish options set `compact` on every screen, and a changed dish's keypad does while two dishes'
amounts are being changed. A field from `amountEntry` over a compact keypad is no wider than the
keypad and is centred with it, so on a wide screen the field, its error and the keypad form one
column; Close drawer's "Same as the last close" line keeps to that column too. A screen passes
`wideField` to keep the field as wide as its form instead: the waiter float and Cash in or out
over their narrower keypad, and discount and part refund, which also widen the keypad to their
column.

Use `wt-tabs` to switch between different parts of a screen, such as Open and Handled alerts.
Use `wt-segmented-control` to show the same information another way, such as Week and Month,
or to choose one of a few values. Do not write your own group of `aria-pressed` buttons:
use this bar for one choice and round pills (`togglePill`) for several at once.
`scripts/choice-controls.test.ts` holds each product file that still draws such a group to its
number of them and refuses a new file. It is weaker than its name: it reads literal template and
string text, so markup built at run time passes, and so does a group swapped for another in a file
it already lists. Give it `name`,
`label`, `options` (`{ value, label }`), and `value`. Use `hide-label` in a labelled table column;
the group keeps its accessible name. Set `equal-width` to fill the available row with equal
segments. Use the `label` and `button` parts to adjust their spacing. To let the group follow
a value, give it a first option with `value: ""` and `inherited: true`, the current
`inheritedValue`, and a localised `inherited-suffix`. While Inherit is selected, the
followed choice has an inset ring and the group description names that choice.
Every option is bold. The chosen button uses
`--wt-color-text` for its fill and `--wt-color-surface` for its words. Override the pair with
`--wt-segmented-selected-fill` and `--wt-segmented-selected-ink` where needed.
`disabled`, `hint` and `error` carry the group state. An enabled
group's Tab stop takes focus when `focusFirstInvalid` reaches its error.
A different choice emits `wt-change` with
`{ value }`. The chosen button exposes `part="selected"` for styling. Tab reaches the selected choice.
By default, the arrows and Home/End move focus and emit `wt-change` when the choice changes.
Enter and Space activate without reaching an enclosing form's save handler.
Set `reselect` to send `wt-change` when a click, Enter or Space activates the current choice.
Set `manual-activation` when opening a choice takes a read or changes the address, or when a
committed choice closes the menu that holds the bar (language and Theme). The arrows
and Home/End move focus. A click, Enter or Space commits the choice. The bar stops the click that
commits, so a menu around it does not close by itself: its owner closes it on the committed
choice and returns focus to the menu's trigger. Add `reselect` where committing the checked choice
should close the menu as any other pick does. Use `focusedOption` and
`focusOption(value)` to return focus to a choice after replacing its layout. Use `accessibleLabel`
when a choice needs a spoken label with more detail, and `attention` to expose a part for a visual
cue.
By default, a choice too wide for its share of the row wraps between words, never inside one, while the
choices' longest words fit side by side. When they do not, the choices shrink to the control's
space and break inside words; each stays at least the tap target wide, so only choices too many for
their tap targets run past the control's edge.
Use `scroll-overflow` in place of squeezing or `equal-width` when a crowded row should scroll
sideways. In a scrolling row each label stays on one line, and the trailing edge fades while more
choices are out of view. A changed choice scrolls into view without taking focus.

A `wt-row-actions` containing exactly one directly slotted button marked `data-action="delete"`
uses its trigger as a trash button. Give that action a localized `aria-label` naming the row,
such as “Delete: Starters”, and register the `bin` icon in the application. The trigger invokes
the action's native button, so its disabled and loading states still refuse the action. `show()`
does nothing in this mode. A sole Remove or a mixed set of actions keeps the popup. When a row is renamed, update the
disclosure’s `label` as well as the action’s `aria-label`.

An opening `wt-disclosure` retargets when the elements assigned at its start grow until it settles. Its
`whenSettled()` promise waits through retargeting and interrupted toggles; it also resolves when
motion is reduced, an error exposes the body immediately, or the component is disconnected.

A `wt-disclosure` uses a full-width heading button with a thin chevron at the far end. The chevron
points down when closed and up when open. Hovering an actionable heading or focusing it with the keyboard
tints the row. Use `heading` for plain text or the named `heading` slot for text with a quantity or
price. Keep links and actions in the body. In a row menu, clicking the heading leaves the menu open
and clicking an action in the body follows the menu's usual closing behaviour.

The named `summary` slot replaces the generated closed summary when assigned. The header and body
both use `--wt-space-4` of side padding. Use the `section`, `header`, `body` and `summary` parts to
set spacing without replacing its error and folding behaviour.
`scripts/shared-disclosures.test.ts` checks literal opening tags in app and package TypeScript source.
The two box pages that work before the browser trusts the box keep native details. The customer
menu's language dropdown uses its own control to choose a language.

| Element                 | Properties                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Events                                                                                                                                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wt-button`             | `variant` (`primary`\|`secondary`\|`danger`\|`ghost`\|`link`), `size` (`sm`\|`md`\|`lg`), `shape` (`default`\|`round`), `disabled`, `loading`, `aria-label`, `aria-description`, `aria-haspopup`, `aria-expanded`, `aria-invalid` (forwarded to the inner `<button>`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | native `click`                                                                                                                                                                                                                                          |
| `wt-icon-button` | `label`, `icon`, `.pressed` (property only: omitted for an action, `false`/`true` for a toggle), `disabled`. Delegates focus to a native button with `part="button"`; its tooltip repeats the label. | Native click; the consumer sets the pressed state. |
| `wt-icon`               | `name`, `size` (`sm`\|`md`\|`lg`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                                                                                                                       |
| `wt-spinner`            | `size` (`sm`\|`md`\|`lg`), `label` (the progress bar's accessible name), `decorative`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | —                                                                                                                                                                                                                                                       |
| `wt-card`               | `raised`; default slot (body), `header` slot. `cardFrameStyles` and `cardRaisedStyles` export its frame and raised declarations for a component drawn as a card, as `wt-disclosure card` is | —                                                                                                                                                                                                                                                       |
| `wt-disclosure` | `heading` (plain text) or named `heading` slot (non-interactive content), `summary` (shown under the heading while the section is closed), `summaryFields` (`{ label, value, placeholder?, warning? }[]`; when it holds any, the closed line is these instead of `summary`: each value after its label, in normal weight, and a colon, joined with a middot; a value marked `warning` uses the warning colour), `summaryRows` (`{ fields, lines }[]`, each `fields` a `summaryFields` list; when it holds any, it is used instead of both: one row per entry, its fields drawn as `summaryFields` are, each row cut with an ellipsis after its own `lines` lines and its wrapped lines indented under its first, so a long value never widens the header), `card` (reflected; drawn as `wt-card raised` is, with `wt-card`'s own styles), `open` (reflected), `has-error` (reflected); default slot (body). The closed summary is drawn small and muted, a screen's own `summary` slot content included; after a close it appears only once the body has finished closing (or the close was cut short because the section stopped being drawn), then fades in over `--wt-duration-disclosure` (at once under reduced motion). The chevron is `--wt-font-size-sm` square and muted and carries `part="chevron"`. The header is a `<button aria-expanded>` and exposes its text as `part="heading"`. The shadow root delegates focus to the header; clicking it toggles `open`. `has-error` forces the section open and makes the header inert, so a section holding a validation error cannot be collapsed out of view. `help` slot, beside the header button rather than in it (a button cannot hold a button), in a positioned row that holds both; a help-mode badge hangs over that row's top trailing corner, and tapping it neither folds nor unfolds the section. The section's padding is `--wt-space-3` above and below, and at the top never less than half `--wt-help-badge-target`, so the badge stays inside it: 12px on the dashboard and 16px on a till | `wt-toggle` — `detail: { open: boolean }` |
| `wt-lozenge`            | `tone` (reflected: `neutral`, the default, `current`, `success`, `warning` or `danger`; any other value paints as neutral); default slot (the words); `--wt-lozenge-plain: true` draws it as plain text in the tone's text colour; never wider than its container, ending its words in an ellipsis when they do not fit, or with `wrap` (reflected) running them onto more lines; see [Status badges](#status-badges-wt-lozenge)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | —                                                                                                                                                                                                                                                       |
| `wt-count-badge`        | `count` (renders nothing at zero; shows `99+` above 99), `tone` (`neutral`\|`warning`\|`error`\|`notice`, reflected; `notice` paints `--wt-color-primary` with `--wt-color-on-primary`, for news that is not a fault). It has no accessible name: the control it decorates must say the count                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | —                                                                                                                                                                                                                                                       |
| `wt-initials` | `name`, `locale`, `size` (`md` 44 px, `lg` 72 px). A decorative circle for the first two initials. Put the person’s name beside it. | — |
| `wt-demo-bar`           | `modeLabel`, `navigationLabel` (the navigation landmark's name), `links` (`{ label, href, current? }[]`; the current page is text with `aria-current="page"`, the others are links). Used above the dashboard banner in Demo and Preparation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | —                                                                                                                                                                                                                                                       |
| `wt-banner`             | `message`, `action-label` (property `actionLabel`; empty draws no button), `tone` (`info` default, `error`): the error tone paints the inline-start edge and the bottom border `--wt-color-danger`. A full-width strip with one message and at most one action. Use the `icon` and `message` slots for a decorative icon and formatted text. The action defaults to primary. Set `action-variant` to `secondary` or `link` for a quieter action. Style the layout through the `bar`, `content` and `action` parts. The host takes `role="status"` unless given a role. The message goes into it two animation frames after the bar joins the page, and again after it is moved, so the live region is drawn empty before its text arrives; whether a screen reader then reads it out has not been tested. It paints the raised surface, a bottom border and an inline-start edge (primary in the `info` tone, danger in `error`); placement belongs to the consumer. Used for the update bar on the dashboard (under the brand banner) and the till (at the very top, above its mode strip and screens), in the `error` tone for dashboard save refusals, and in the `info` tone for the past-day note in the Change takeaway VAT window and for the Printers attention line | `wt-banner-action` — `detail: {}` (the action was pressed; the click itself is stopped) |
| `wt-stop-screen` | `open`, `heading` and `description`: a full-viewport `WtDialog`. Danger colours are the default. Use `tone="neutral"` for the page background and text colours. The default slot holds a short instruction or a `wt-button`. The screen closes when its caller clears the stop. | Uses the slotted button's action |
| `wt-master-key-box` | `masterKey`, `keyName` (property only; the line above the key is `copy.name(keyName)`, and none is drawn without a name), `pdfUrl` (the pack's PDF; without one only Copy is offered), `fileName` (Download's file name, default `waitron-recovery-pack.pdf`), `copy` (a `MasterKeyBoxCopy`: `name`, `download`, `print`, `copy`, `copied`, `copyFailed`, `printFailed`; nothing is drawn until it and `masterKey` are set). A master key shown once: its name and the key as printed in a bordered box, then Download (saves the PDF), Print (opens it in a new tab) and Copy (puts the key on the clipboard). A refused Copy, or a Print the browser blocked (`window.open` answered `null`), shows an alert under the box; only the latest failure is shown, and any press that works takes it away. A successful Copy shows `copied` as a status beside the buttons. A new `masterKey` clears both. The screen owns the button that carries on and decides which presses count. Used by setup's Recovery pack step, the fiscal first-hour step and the dashboard's Make a new master key dialog | `wt-master-key-used` — `detail: { action: "download" \| "print" \| "copy" }`, for Download, for a Print whose window opened and for a Copy the browser accepted; the click itself is stopped |
| `wt-master-key-input` | `name` (the inner field's name, default `master-key`), `keyName` (property only; the key the field expects: a pack for another key is refused, and the wrong-key line names it), `readPack` (property only; loads the pack reader, called only once a PDF is chosen; the hosts pass `@waitron/recovery-pack`'s `loadRecoveryPackReader`; the reader answers `masterKey`, `masterKeyName` and `masterKeyHeldBy` as `@waitron/recovery-pack`'s `readRecoveryPackPdf` does), `maxPdfBytes` (property only; the hosts set `@waitron/recovery-pack`'s `MAX_PACK_PDF`: a larger PDF is refused as `notPack` before it is read or the reader is loaded, and until it is set every PDF is refused that way), `copy` (a `MasterKeyInputCopy`: `label`, `button`, `visibility` (the inner `wt-input`'s `passwordVisibility`), `loaded`, `notPack`, `damaged`, `damagedNoScan`, `notWhole`, `wrongKey(keyName)`, `elsewhere(heldBy)`, `scan`, `scanning`, `notKeyCode`, `cameraFailed`, `camera` (the camera picture's name), `stopScan`; nothing is drawn until it is set; the words are `@waitron/recovery-pack`'s `MASTER_KEY_FIELD_WORDS`), `required` and `disabled` (both reflected), `attempted` (the host sets it once the person tried to carry on), `error` (the host's own line, shown when the field has none; a server's refusal of the key is the host's line: the host words it from the refusal and clears it on `wt-change`, and the field never writes it), `draftParent` (property only; the host's draft scope, read when the field connects, so a partly typed key counts as the host's unsaved change); `help` slot, passed to the inner `wt-input`'s own, so a help-mode badge hangs over the key field's top trailing corner. Method `clear()`. Read-only `pdfRead`: the latest chosen PDF's read, a promise that settles once the field shows its result (the key filled in, or its refusal line) and never rejects; `null` before any PDF is chosen, and each new choice replaces it, so a test awaits it rather than polling for the read. A password field with the show and hide button (no placeholder, `autocomplete="off"`, `autocorrect="off"`, `spellcheck="false"`) and under it `scan` (shown only where the browser has `getUserMedia`) and a button that opens a hidden PDF chooser. `scan` opens a `wt-qr-scanner` under the buttons and becomes `stopScan`, which closes it; the first QR code that decodes as a whole master key, check symbols included, fills the field with the key as printed, sends `wt-change` with it, says `loaded` and stops the camera, while any other code shows `notKeyCode` and scanning goes on. `scan` and `stopScan` are one button whose words change, so focus stays on it when it is pressed and when a key is read. The field stops the scanner's `wt-qr-read` and `wt-qr-unavailable` at the scanner, so a listener outside the field waiting for them to bubble never hears them; both are composed, so a capture-phase listener on the page still does. The key reaches the host as the field's own `wt-change`. When the scanner fires `wt-qr-unavailable`, the field shows `cameraFailed` in a line in place of the scanner, also said in the field's hidden status, until `scan` is pressed again, a key is typed or a PDF is chosen. Typing, choosing a PDF, a PDF filling the field, `clear()`, a new `keyName`, disabling the field and taking it off the page each stop the camera. Typing drops spaces, tabs, line breaks, the Unicode line and paragraph separators and dashes, upper-cases ASCII letters only and regroups in fours, keeping the caret; a scanned code is read by the same rule. One line under the field: `notWhole` for 28 or more symbols that do not decode, or any undecodable text once `attempted`; for a PDF, `notPack` when it is larger than `maxPdfBytes` or the reader refuses it as `not_a_pack` or `size`, `damaged` for any other failure (`damagedNoScan` where `scan` is not shown), `elsewhere(heldBy)` for a pack without the master key, `wrongKey(keyName)` for another key's pack; typing, a new PDF or a scanned key clears them. PDF lines are also said in a hidden status, as is `loaded` (never the key) once a chosen PDF or a scan filled the field, until the field next changes. Takes a draft scope from `draftScopeFor`; Discard and a new `keyName` empty it; emptying it, choosing a PDF and a scanned key hide a shown key; a new `keyName` sends `wt-change` only if the field held a key or a PDF | `wt-change` — `detail: { masterKey?: string }`, on every change; `masterKey` is the key as printed, only while the field holds a whole one. The inner field's own `wt-change`, both buttons' clicks and the hidden chooser's click and `input` are stopped, so a host hears only the field's own `wt-change` |
| `wt-qr-scanner` | `label` (the video's accessible name), `hint` (unframed, the line under the video while no `message` is set; framed, the caption when `caption` is empty), `message` (the caller's refusal of the latest code), `unavailable` (shown instead, and the video removed, once the scanner fires `wt-qr-unavailable`), `framed` (reflected boolean, below), `caption` (the framed look's fixed words along the foot of the box); every word comes from the caller. Method `stop()`: stops every camera track and reads no more frames. Films with the rear camera (`facingMode: "environment"`) from the moment it is on the page, reads a frame every 250 ms, scaled to at most 640 pixels wide, with jsQR, which it loads only once a camera answers (if jsQR does not load, it stops the camera and fires `wt-qr-unavailable` with `unsupported`), and stops the camera when it leaves the page, including a camera that answers only after it left. A picture that will not play, or a camera that stops by itself, stops the camera, shows `unavailable` and fires `wt-qr-unavailable` with `failed`. The exported `QR_FRAME_MS` is the 250 ms between frames. The exported `canFilm()` says whether the browser has `getUserMedia`; the till and `wt-master-key-input` use it to decide whether to offer a scan. It keeps reading after every code until the caller calls `stop()`, so a caller that refuses a code sets `message` and lets it go on. The line under the video carries the `data-scanner-message` attribute: unframed, the hint and `unavailable` in body text with `role="status"`; in either look, a `message` as a refusal, in `--wt-color-danger` at `--wt-font-size-lg` and `--wt-font-weight-bold`, with `role="alert"`, so the till's equipment refusals and `notKeyCode` read as refusals beside the picture. `framed` draws the video inside a box `--wt-camera-height` tall and as wide as the scanner (a sheet sets any inset around it), with `calc(var(--wt-radius-md) + var(--wt-space-1))` corners on `--wt-color-camera`; over it four corner brackets, each `--wt-camera-bracket-size` square in `--wt-camera-bracket-line` lines of `--wt-color-on-camera` with a `--wt-radius-md` outer corner, set `--wt-camera-bracket-inset-block` from the top and bottom and `--wt-camera-bracket-inset-inline` from the sides and hidden from assistive technology (`aria-hidden`, no name), and the caption centred in a strip of `--wt-color-camera` across its foot, `--wt-space-2` padded, in `--wt-color-on-camera` at `--wt-font-size-sm`; the brackets are drawn above that strip, so a caption that wraps up over the bottom brackets leaves them in view. The caption is a fixed instruction, so it has no `role="status"`. Framed, nothing is drawn under the box until a `message` is set, as the same refusal. Once the scanner fires `wt-qr-unavailable` the framed look draws no box, brackets or caption, only the `unavailable` line, as unframed. Turning `framed` on or off while filming keeps the camera in whichever video is drawn. Under forced colours the box draws a `CanvasText` border. `wt-master-key-input` does not set it. Tests: `wt-qr-scanner.framed.test.ts`, `wt-qr-scanner.forced-colors.test.ts` and the framed case in `wt-qr-scanner.a11y.test.ts`. The till's `till-equipment-scanner` extends it and overrides its protected `onFrame(text)`, which is handed every frame read, with `null` for a frame holding no code; its `keep-going` keeps the camera on after a label it accepts and sends that label again only once frames without it (another code or none) have been read for 2 s, counted from the first such frame; a gap of more than twice `QR_FRAME_MS` between two frames starts that count again from the later frame, and an accepted label clears an earlier refusal | `wt-qr-read` — `detail: { text }`, for every code read, again for the same code on later frames; `wt-qr-unavailable` — `detail: { reason: "unsupported" \| "refused" \| "failed" }` (no `getUserMedia` or jsQR did not load; the browser refused or had no camera; the picture would not play or the camera stopped by itself) |
| `wt-choice-row`         | `heading`; `href` (when not empty, the row is one native link to that address instead of a button, drawn the same way and not underlined; for a row that goes to another page, such as the setup wizard's last screen's Till, Dashboard and Email inbox); default slot (a short description under it; a row with no child nodes hides the description line, leaving the heading alone in the row). The whole row — heading, description and a trailing arrow — is one native button (or link), at least `--wt-tap-min` tall and the full width it is given; it takes `--wt-color-surface-lifted` under the pointer. For a list of choices that each lead somewhere, such as the setup wizard's Demo, Prepare your restaurant and Start a new restaurant. Each row draws a `--wt-color-border` line on its top and sides, and only the last `wt-choice-row` in its parent element (`:last-of-type`) draws a bottom line; the first takes `--wt-radius-lg` top corners and the last bottom ones; each row keeps its own height. So rows placed next to each other, with nothing between them, read as one box, and a row alone in its parent is a box of its own. A hidden row still counts as its parent's first or last, so hiding one can leave the box open or square-cornered. The corners are drawn on the rows' own buttons and links, with no clipping parent, so nothing clips a hovered row's background or the focus ring                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | native `click`                                                                                                                                                                                                                                          |
| `wt-toast`              | `open`, `held` (waits unseen and unannounced, then starts its full countdown once released), `tone` (`info`\|`error`, reflected; info is announced politely through `role="status"`, error assertively through `role="alert"`), `message`, `close-label` (required: the close button's accessible name, and an empty one leaves that button nameless), `duration` (milliseconds, default `8000`; `0` keeps it open); `show()` opens it and restarts the full countdown (unless the pointer or keyboard focus is on it, when the countdown waits), which is how to re-announce an identical message. While the pointer or keyboard focus is on it the countdown never runs, even when the message changes; once both have left, the full duration restarts. An `action` slot takes a control (such as an Undo button) drawn between the message and the close button, only while the toast is open, on one line however long the message (the message wraps instead); pressing it neither closes the toast nor fires `wt-activate`, so the consumer closes or replaces the toast itself, and the pointer or focus on it pauses the countdown like anywhere else in the toast. Taken off the page it stops counting down and starts no countdown, even from `show()`; an open toast put back counts its full duration again, with the pointer no longer counted as on it. While the latest open `wt-dialog` (or `wt-modal`) is one the toast is not drawn inside, an open toast is not drawn and starts no countdown, because that window makes everything outside it impossible to press; it appears, with its full countdown, once no such window is open, with the pointer no longer counted as on it. Positioning belongs to the consumer. `variant="bar"` (reflected; default `notice`) draws the Undo bar: a strip in the text colour with surface-coloured text, its message plain text in its tone's live region, no close button, and the slotted action drawn bold at least the tap target tall; its owner opens it with `duration=0` and closes it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `wt-activate` — `detail: {}` (the message was pressed; the toast then closes); `wt-close` — `detail: {}` (closed by the timer, the close button, or after activation)                                                                                   |
| `wt-notice`             | `duration` (milliseconds on screen, default `4000`; `0` keeps it until the consumer removes it; a new value is counted from when it is set), `reducedMotion` (property only; overrides the `prefers-reduced-motion` query, which is read when the time is up); default slot (the words). An inline status message: the host takes `role="status"` unless given a role, so a change to its words is announced politely. When its time is up it fades out over `--wt-duration-fade`, then hides itself (`hidden`); under reduced motion it hides at once, with no fade. Taken off the page it stops counting, and counts its full duration again when put back. After hiding itself it shows again when put back or given a new duration; a `hidden` its page set while it was showing is kept, and a duration set while it is off the page starts no count until it is put back. It paints no colour of its own, so the consumer colours it (the Printers screen's Bluetooth rows do, through `::part`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `wt-notice-gone` — `detail: {}` (its time is up and it is hidden). Not `wt-close`, which `wt-modal` and `wt-dialog` send and consumers listen for on them, so a notice inside one would read as the dialog closing                                      |
| `wt-file-input` | `name`, `label`, `hint`, `accept`, `error`, `locale`; `required`, `invalid`, `disabled`, `multiple`, `compact`, `trigger`; `.files: File[]`; `.copy: { drop, choose, replace, previewAlt }`. Choose or drop files; one file unless `multiple`. Owns local previews and releases their URLs on replacement, clear or disconnect. `compact` draws the page's chooser without previews. With `trigger`, put a `wt-button` in the `trigger` slot and pass the same disabled state to both controls. The button opens the hidden file control and the field keeps no previews. The caller supplies localized copy and uploads the selected files. `help` slot, as `wt-input`'s. | `wt-change` — `detail: { files: File[] }` |
| `wt-input`              | `value`, `label`, `name`, `type` (a date or time type always floats the label, because the browser draws its own format text in the empty field), `autocomplete` (a `password` field that names none gets `new-password`, and a `search` field `off`), `spellcheck` (the attribute `spellcheck="false"` turns it off, as it does in HTML), `autocorrect` (`autocorrect="off"` turns it off), `autocapitalize` (set all three off on a field holding a code, key, tax number or printer address rather than words, so a phone or tablet neither capitalises nor corrects it), `inherited` (see the Inherited values section), `placeholder`, `hint` (shown inside the empty field as its placeholder unless `placeholder` is set, and supplies the accessible description when there is no help text), `help-text` (visible below the field and takes precedence as the description; see Forms), `maxlength` (a number passed to the native input; none by default), `step` (a number passed to the native input; omitted by default; time controls count seconds), `required`, `disabled`, `readonly` (see Forms → "The field box"), `invalid`, `error`, `active` (draws the focused look, the floated label, teal label and 2 px teal line, without focus: the field an on-screen keypad types into), `hide-label` (names the input with `label` for assistive technology but draws no label, and makes the field compact), `variant` (`filled`, the default, or `outlined`); `help` and `end` slots, and a `start` slot in the outlined look; `select()` selects the whole value, so typing replaces it; `maskPassword()` hides a shown password. The native input exposes the `native` CSS part, and the error text the `error` part. A specialised input can name the `native` part for its own control, as `wt-price-input` does with `amount`. Drawn as the filled field box (Forms → "The field box"); an action in the `end` slot sits inside the box at its trailing end, and a long label stops short of it. `variant="outlined"` is the search field look, for a search such as the one in the order screen's menu: a 44px box with a line border on the page ground and a 2px primary border while focused (the text does not move), a `start` slot for a `search` icon, muted at rest and the text colour while focused, and no drawn label, the label still naming the input; see Forms for search with a clear action. Its placeholder is drawn at `--wt-search-hint-font-size`, the typed text's size unless the screen sets it on the field (Find a bill sets the 15px mix of `--wt-font-size-md` and `--wt-font-size-lg`, frame `be`'s size, so its whole hint fits a phone). Invalid draws the border in the danger colour, disabled a dashed border on the disabled fill. `dashed` (reflected, outlined only) draws the border dashed while the field is empty and unfocused, and solid once it is focused or holds a value, for an optional field that invites an entry, such as a note.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `wt-change` — `detail: { value: string }`                                                                                                                                                                                                               |
| `wt-textarea`           | `value`, `label`, `name`, `rows` (default `3`), `autogrow` (grows with typed or placeholder text when CSS field sizing is available and keeps `rows` as the minimum), `maxlength`, `inherited` (see the Inherited values section), `placeholder`, `hint` (as `wt-input`'s), `required`, `disabled`, `invalid` (reflected), `error`, `hide-label` (as `wt-input`'s), `spellcheck` (the attribute `spellcheck="false"` turns it off, as it does in HTML), `autocorrect` (`autocorrect="off"` turns it off), `autocapitalize`, `autocomplete`; `help` slot. A multi-line field in the filled field box. The `<textarea>` is the `control` part, so a screen can set, say, a monospace font on it through `::part(control)`, and it can be resized vertically only. The floated label's room is the field box's top padding, so text the textarea scrolls never runs under the label, and a resting label sits on the first line's band rather than in the middle of a tall box. Enter inserts a newline: `submitOnEnter` acts only on single-line inputs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `wt-change` — `detail: { value: string }` (on every input)                                                                                                                                                                                              |
| `wt-price-input` | `value`, `label`, `name`, `unit`, `inherited` (see the Inherited values section), `placeholder`, `hint` (shown inside the empty amount as its placeholder unless `placeholder` is set, and supplies the accessible description when there is no help text), `help-text` (as `wt-input`'s), `required` (reflected), `disabled` (reflected), `invalid` (reflected; marks the field invalid without a message, as `wt-input`'s does), `error`. `overriding` (reflected) marks a field that holds its own value rather than the fallback its placeholder shows: the value is drawn `--wt-font-weight-bold` and upright, with a `--wt-field-line-width-active` bar of `--wt-color-primary` along the box's start edge (not on a disabled field); the menu's Structure tab and the extras list editor set it. `placeholder` shows on the amount only while it is empty, painted `--wt-color-text-muted`. A money field in the filled field box (Forms → "The field box") with a `<button>` inside the box at its trailing end, `--wt-space-1` from its edge, drawn as a link (no border or fill, its text bold in `--wt-color-primary-text` and on the amount's line, followed by a `chevron-down` icon in `--wt-color-primary`, which the consuming app registers), whose visible text is `unit` (which is also that button's accessible name, so supply one). A unit too long for the box gives up width before the amount does: the button narrows, never below `--wt-tap-min`, and its text is cut with an ellipsis on one line before the chevron, while its accessible name stays the whole unit. Beside that button the label sits in the amount's part of the box, so a long label stops short of the button; with a fixed unit it spans the whole box. `disabled` locks the amount AND the unit button, so a form that suspends itself while saving cannot be edited through the price. Use `readonly` to hold just the amount while leaving the unit picker available. `error` marks the field `aria-invalid` and links the message. `hide-label` names the field with `label` for assistive technology but draws no label, and makes the field compact. `fixed-unit` shows `unit` as plain text rather than a button, for a field whose unit is not chosen here; the field's description then reads the unit after any error, and an empty `unit` draws no unit at all. A fixed unit is text with no box of its own, painted `--wt-color-text-muted`. With a visible label and an amount or placeholder showing, browsers that support `field-sizing` fit the input to its text up to the usual amount width, so the fixed unit sits close to the amount and its sign. Compact price fields keep their amount width across rows. `align-amount-end` puts a fixed unit and the amount together at the trailing edge of the field. The amount input always carries `autocomplete="off"`, so a browser offers no remembered amounts. The amount input is the `amount` part and a fixed unit the `unit` part; a field box holding a fixed unit wraps, so a host can move the unit under the amount with `flex-basis: 100%` on the unit part. Outside that content-fit case, the amount box is `--wt-price-field-width` wide where nothing stretches it and no sign is drawn, and fills a wider field unless it carries a fixed unit without `align-amount-end`. A sign drawn by `locale` sits inside the box, and an unstretched box grows by the sign's measured width plus `--wt-space-1`, so the amount keeps the room it had without a sign. A host that lays the field out narrower than that box (a wrapping flex row with a small `min-width`) lets it run under its neighbour; the purchase form's VAT line gives its money fields `min-width: min-content` so the line wraps them instead. `locale` (default empty, which draws no sign) draws the euro sign inside the amount box on the side that locale writes it — before the amount for English, after it for Spanish (the amount then aligned to the sign), `--wt-space-1` from the amount — painted `--wt-color-text-muted`, as the `currency` part, and read in the field's description after any error and before a fixed unit. The label rests like any field's; while it rests on a labelled field that is empty and unfocused, the sign and a fixed unit are hidden under it (`visibility: hidden`) and stay named in the amount's `aria-describedby`, and focus or a value shows them again. With no label drawn they always show. EUR is the only currency; the sign and its side come from `currencySymbol` in `@waitron/shared`, and a dashboard or till form sets it to `currentLocale()`. It also serves a value in a fixed unit that is not money, such as a percentage: `fixed-unit` with `unit="%"` and no `locale` draws `%` as text beside the narrow amount box and no euro sign, as a reason's item limit in `packages/adjustments/src/dashboard/reasons-screen.ts` does. `unit-haspopup` (default empty, which sets nothing) becomes the unit button's `aria-haspopup`, for a host whose unit press opens a dialog or menu; with `fixed-unit` there is no button and it does nothing. The method `focusUnit()` puts focus on the unit button, where a host `.focus()` lands on the amount; with a fixed unit there is no button and it does nothing. Content you assign to the `end` slot replaces the unit. `help` slot, as `wt-input`'s: beside the field box, after the unit button | `wt-change` — `detail: { value: string }` (on input); `wt-unit-click` — `detail: {}` (the unit button was pressed) |
| `wt-number-stepper` | `value` (text), `label`, `name`, `min` (default `0`), `max` (default none), `clearable` (boolean attribute: − on any finite number at or below `min`, a fraction included, clears the box to blank and emits `""` instead of being disabled there; − stays disabled while the box is blank, holds a fraction above `min`, or holds no finite number), `placeholder`, `hint` (shown inside the empty box as its placeholder unless `placeholder` is set, and always the box's description; see Forms), `required` (reflected), `disabled` (reflected, and locks the box and both buttons), `invalid` (reflected), `error`, `hide-label` (names the box with `label` for assistive technology but draws no label, and makes the box compact), `decreaseLabel` and `increaseLabel` (functions given `label` that return the buttons' accessible names, property only, default "Decrease …" and "Increase …"; set translated ones). A whole-number field in the filled field box (Forms → "The field box"). Its label always floats on the top line, even while the box is empty, and runs across the whole box, inset `--wt-space-2` from each edge. Under it, in one row, − sits at the box's start and + at its end, and the number is centred between them; the number box itself spans the whole box under the buttons, padded by a button's width on each side. Each button is `--wt-stepper-button-width` wide (below `--wt-tap-min`; see "`--wt-tap-min`") and takes the height left under the label, or the whole compact box with `hide-label`. The buttons have no fill and no separator: each draws its icon in `--wt-color-primary`, and a hover tints that button's area with `--wt-color-stepper-button`, stopping short of the box's bottom line. A disabled button fades only its icon through `--wt-opacity-disabled`, while the box takes the disabled field look. + is disabled at `max`. Without `clearable`, − is disabled at `min` and on a box holding no whole number. + on a blank value or one that is not a whole number gives the larger of `min` and 1, never above `max`; without `clearable`, − never goes below `min`, so only clearing the box reaches blank. Typing emits exactly what was typed, never a clamped number, so the form's own validation sees a typed 0, a blank or a non-number. Its baseline is the number's, so a row aligned by baseline lines the text up. The box is at least `--wt-stepper-field-width` wide (88px: both buttons and room for a three-digit number). A label longer than that widens the box to show it whole on one line, and the number box widens with it; in a row too narrow for that, the box narrows again, never below `--wt-stepper-field-width`, and the label is cut with an ellipsis on one line, keeping a required field's `*`; in a row narrower than the box, the stepper overflows the row. Focusing the element focuses the box. The consuming app registers the `minus` and `plus` icons. `help` slot: beside the field box, inside the stepper's own grid rather than in a `.row`, so a page that stretches the box with `--wt-stepper-field-width: 100%` keeps that width; a help-mode badge is placed in the field box's own grid cell, so it hangs over the field box's corner even where the stepper is wider than its box (in a grid or a flex column, or beside a long error) | `wt-change` — `detail: { value: string }` (on typing, and on each step that changes the value, a clear included) |
| `wt-stepper` | `value` (whole number, or `null` for no count), `min` (default `0`), `max` (default none), `label`, `disabled` (reflected, locks both buttons and the bin), `decreaseLabel` and `increaseLabel` (as on `wt-number-stepper`), `removeLabel` (a function given `label` that returns the bin's accessible name, property only, default none), `variant` (`box`, the default, `round`, or `portion`; reflected), `clearable` (boolean, default off). A count with − and + buttons and nothing to type, for the till, where a count is changed by tapping; inside a form, use `wt-number-stepper`, a field that can also be typed in. One box `--wt-tap-min` tall outside its 1px `--wt-color-border` line, `--wt-radius-md`, on `--wt-color-surface`; − and + are `--wt-tap-min` square (44 wide), each draws its own bold mark, not a `wt-icon`: a bar 2.5 × `--wt-space-1` long and 0.625 × `--wt-space-1` thick (10 by 2.5 at the usual size), crossed by a second for +, centred, − in `--wt-color-text` and + in `--wt-color-primary`; the number between them is at least `--wt-space-6` wide, `--wt-font-size-lg`, `--wt-font-weight-bold`, tabular figures. − is disabled at `min` and + at `max`. A `null` count is drawn as "–" (in every variant), with − disabled and no bin, even with `removeLabel` set; + from it gives the larger of `min` and 1, capped at `max`. With `clearable`, − at `min` is enabled and empties the count to `null`; with `removeLabel` also set, the bin keeps its place at `min` and nothing clears. A disabled button fades its mark through `--wt-opacity-disabled`. With `removeLabel` set, at `min` − is instead a bin, in the same place and size: the `menu-delete` `wt-icon` at `lg`, in `--wt-color-text`, named by `removeLabel(label)` and enabled unless the stepper is disabled, when it fades as a mark does. When − or the bin is drawn away while it holds focus, focus moves to +, or, while + is disabled, to the group, which takes focus only until it loses it; never to the bin. A group named by `label`, its count in a polite live region. With `variant="round"` there is no box: − and + are separate circles `calc(--wt-tap-min + --wt-space-3)` across (56px), each with a 1px `--wt-color-border` line on `--wt-color-surface`, `calc(--wt-space-4 + --wt-space-1 / 2)` from the number, which is `--wt-font-size-payment-amount`, bold and tabular, at least `calc(--wt-tap-min + --wt-space-5)` wide; the marks keep their colours and thickness but are 3.75 × `--wt-space-1` long (15 at the usual size), and a bin set by `removeLabel` takes −'s circle. It registers its own icon | `wt-change` — `detail: { value: number \| null }` (on each step; `null` when `clearable` empties it); `wt-remove` — `detail: { value: number }` (on a bin press; the count is unchanged) |
| `wt-share-list` | `label` (names the list), `shares` (property only: `{ name, detail, amount, state }[]`, `amount` shown as given, `state` one of `due`, `current`, `pending` or `paid`). The shares of a bill as an ordered list, in the order given; draws nothing while `shares` is empty. One card on `--wt-color-surface`, a 1px `--wt-color-border` line, `--wt-radius-md`, `--wt-space-3` in from each side; each row `calc(--wt-space-2 + --wt-space-1 * 0.75)` by `calc(--wt-space-3 + --wt-space-1 / 2)`, with a 1px line between rows. In each row a 22px round marker (`calc(--wt-space-5 - --wt-space-1 / 2)`), then `name` in `--wt-font-size-md` over `detail` in `--wt-font-size-sm`, `--wt-color-text-muted`, then `amount` at the row's end, bold, tabular. `due`: a 2px (`--wt-field-line-width-active`) `--wt-color-border` ring. `current`: ring and fill `--wt-color-primary`, the row on `--wt-color-surface-lifted` and its text bold, and `aria-current="step"` (on no other row); under forced colours its marker is filled with `Highlight`. `paid`: a 2px `--wt-color-primary` ring holding the `check` `wt-icon` at `lg` in `--wt-color-primary`, the text muted and the amount `--wt-font-weight-medium`. `pending`, a card still at the reader: a 2px `--wt-color-warning` ring and the detail in `--wt-color-warning`. The marker is hidden from screen readers, so `detail` carries anything it alone would show: a card in progress is a `pending` row whose detail says so. The text wraps beside the marker, which is centred against it, never below it; when the amount does not fit beside them it moves to a line of its own at the row's end, and a word too long for the row breaks | — |
| `wt-switch`             | `checked`, `disabled`, `label`, `name`, `hide-label` (hides the drawn text while keeping `label` as the native switch's default accessible name), `accessible-name` (overrides the native switch's accessible name, for a row-specific name in a table whose column heading supplies the action), `description` (read to assistive technology as the switch's description and not drawn; the screen draws any visible text itself, and marks a visible hint that repeats the description `aria-hidden="true"` so it is not read twice, as the device profile editor's "Every zone" switch does). The drawn label is the `label` part. When drawn, its text supplies the switch's baseline for rows aligned by baseline                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `wt-change` — `detail: { checked: boolean }`                                                                                                                                                                                                            |
| `wt-slider`             | `label` (drawn as the `label` part in `--wt-color-text-muted` at `--wt-font-size-sm`, as `wt-segmented-control`'s label is, and a field box's label once it moves up out of the empty box), `name`, `min` (default `0`), `max` (default `10`), `step` (default `1`), `value` (a number), `disabled` (reflected), `hint` (a sentence shown under the range in the `hint` part, in `--wt-color-text-muted` at `--wt-font-size-sm`, and the first id in the input's `aria-describedby`), `marks` (boolean, default `false`: draws a mark under each value the thumb can stop at — `min`, then every `step` up to `max`, so none at `max` when the step does not divide the range, and none at all when `step` is not above 0, `max` is not above `min`, or there would be more than 101 — each a `mark` part inside the `marks` part, which is hidden from assistive technology — a `--wt-field-line-width` wide, `--wt-space-2` tall line in `--wt-color-text-muted` centred on its value, and moves the `value` part from the label's row to the end of the range's row; the marks row spans the range's width, and each mark sits at its value's share of the range along the thumb's travel (from the range’s inline start), which starts and ends half of `--wt-slider-thumb-size` (16px) in from each end (the cases "at min the thumb's centre sits half the thumb-size token in from the left end" and its `max` twin in `packages/ui/src/components/wt-slider.test.ts` find the drawn thumb's centre from its painted pixels at `min` and at `max`, on a 300px range in Chromium only, and hold it within half a pixel of that inset), `error` (shown under the control, after any hint, in a `role="alert"` paragraph that is the input's `aria-describedby`, after the hint's id, and marks the input `aria-invalid`), `markFormat` (an optional property that formats each step under its mark when `marks` is on. The `mark-labels` part hides the row from assistive technology. The first and last labels stay inside the range), `format` (a property, default `String`: turns the number into the text drawn as the `value` part — beside the label, or at the range's end with `marks` — while dragging too) and `valueText` (a property, default `null`: when set, turns the number into the input's `aria-valuetext`, so assistive technology hears words such as "110 percent" instead of the bare number). A labelled native range input with the value the range holds (`value` kept between `min` and `max` and snapped to `step` by the range itself; `value` and `wt-change` are not changed by this) drawn beside the label, or at the end of the range's row with `marks` (the `value` part, hidden from assistive technology, which hears the range's own value, or `valueText`'s words when set). By default, dragging updates only the drawn number; the value and event change on release or a keyboard step. Set `continuous` to update the value and send `wt-change` on each native input, without sending it again on the matching release. The range draws its own track, `--wt-space-1` tall, in `--wt-color-primary` up to the thumb's centre and `--wt-color-track` after it, and a round `--wt-slider-thumb-size` thumb in `--wt-color-primary`, never the browser's own: given an accent colour, Chromium picks its unfilled track from that colour's lightness alone, near-white under a dark one even in the dark theme (measured on Chromium 156, A1180). It is at least `--wt-tap-min` tall and wide. It is not drawn in the filled field box (Forms → "The field box"), because a range has no text for the box to hold, so Adding a primitive's item 6 applies only as far as `--wt-field-max-width`, which bounds its width. Focusing the element focuses the range                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `wt-change` — `detail: { value: number }` (on release or a keyboard step; during input when `continuous` is true)                                                                                                                                                                              |
| `wt-dialog` | `part="body"` exposes the scrolling content box; `open`, `heading`, `aria-label` (fallback name when there is no `heading`), `opener` (property only; the element focus should go to on close when it would otherwise be left on the page body or inside the closed dialog — usually the button that opened the dialog, or one standing in for it; below), `--wt-dialog-surface` (the window's background, footer included, and the surface its sticky tabs and form actions paint; default `--wt-color-surface-raised`; a long form sets it to `--wt-color-bg` and holds raised cards, as "Lay out a long form in a dialog as cards" describes), `dismissible` (default true; set the property `.dismissible=${false}` so Escape cannot close it, which holds through repeated Escape presses; while it is off and `open` is still true, a close the caller did not ask for shows the dialog again and sends no `wt-close`); `dismiss-on-backdrop` opts in to an outside click whose press also starts outside, through `requestClose("backdrop")`; default slot (body), `footer` slot. The message of a `wt-form-actions` placed directly in the `footer` slot shows once in the footer instead, on its own line above the footer's content, every such row's message joined. That message never widens the dialog: it wraps within the width the body and the footer's content set (`contain: inline-size`). When the dialog is too short for its body and that message, the body gives up its height first and the message then scrolls inside itself, a tab stop while it overflows, so the buttons stay in view; a `wt-form-actions` in the body keeps its own message and stays at the bottom of the body's view while what is above it scrolls; when the body is scrolled past the row, the dialog scrolls a changed message into view, but not when it changes from an `input` event inside the dialog until a zero-delay timer the dialog then sets has run. The `<h2>` heading wraps, breaking inside a word where it must (`overflow-wrap: anywhere`). A body taller than the dialog's height limit (the window less a `--wt-space-5` margin above and below; on the till, while the device's own keyboard covers the page, the part left visible less a `--wt-space-2` margin above and below) scrolls, heading included, and the footer stays in view; the dialog element itself does not scroll, and a short dialog is as tall as its content. While the body has more than it shows it is a Tab stop, so it can be scrolled from the keyboard, and opening focus moves on from it to the first thing in the body that takes focus. Opening focus left on the dialog box or its body draws no focus ring, even after a key press such as the Escape that closed an earlier dialog; the body's ring comes back once a key is pressed on it, or the next time it takes focus after losing it. `help` slot, drawn only with a `heading`: beside the `<h2>`, in a positioned row that runs half a badge's target past the heading's text while the slot holds an element, so the badge starts where the heading ends, outside the `<h2>` so the dialog's name stays the heading alone. `heading-icon` slot, drawn only with a `heading`: before the `<h2>` in the same row, centred against it with `--wt-space-2` after it, and outside the `<h2>`, so the dialog's name stays the heading alone; an icon there is decoration, so the screen that slots it marks it `aria-hidden="true"`, as the card reader "{name} is paired" step's tick is. The help slot is `inert` for the length of the `showModal()` call, so a help-mode badge never changes where opening focus lands. A wheel or swipe over the open dialog, or over its dimmed surround, does not scroll the page behind it (`overscroll-behavior: contain` on the dialog and its `::backdrop`). An open dialog taken off the page and put back is modal again and sends no `wt-close`. It returns to its place in opening order, so a dialog opened after it is shown again over it and keeps the field it had focused. Focus returns to what last had it inside the dialog, caret and selection kept, unless a dialog above it holds focus; if that element can no longer take focus, focus is placed as at opening. | `wt-close` |
| `wt-modal` | `part="body"` exposes the scrolling content box; `open`, `heading`, `aria-label`, `dismissible`, `dismiss-on-backdrop` (as in `wt-dialog`), `opener`, `size` (`compact`, `standard`, `wide` or `full`; unset is wide; `full` fills the window less the margin on every side; reflected), `height` (`medium`; unset keeps the height its size gives; reflected); default slot (scrolling body), `footer` slot (fixed actions); `help` and `heading-icon` slots, inherited from `wt-dialog`; opening focus on its body draws no ring, as in `wt-dialog` | `wt-close` |
| `wt-report-dialog` | Localized report description and read-only preview inside a standard modal. The app supplies `copy`, `description`, `preview`, field and download errors, `opener` and a stable `beforeClose` guard. Invalid or empty previews disable Download; a download error keeps retry available. The app captures activity and creates the file. With `cloud` set, opening, or changing `cloud` while open, asks Cloud for its attachment preview; once one is available and `copy.cloud` is given, the dialog shows `copy.cloud`'s wording, the attachment and a Send button, which sends the report with the description only when it is not blank. Closing, changing `cloud` or removing the dialog from the page cancels its preview or send request. | `wt-description-change` — `{ value }`; `wt-description-saved` — `{ value }` when Cloud accepts a sent description and says what happened to it; `wt-report-download` — `{ description, preview }` with the currently displayed bytes; `wt-close` — `{}` after an allowed close. All bubble and compose. |
| `wt-text-preview` | `label` (the block's accessible name), `text` (shown exactly as given). A read-only `<pre>` region that takes keyboard focus, on `--wt-color-surface-sunken` with `--wt-space-3` padding and `--wt-radius-md` corners, in `--wt-font-family-mono` at `--wt-font-size-sm`; long lines wrap at any character, so it fits a 320 px screen. The host is a block with `--wt-space-3` above and below; a screen may set its own margin. `wt-report-dialog` draws its previews with it. | — |
| `wt-delete-dialog`      | `open`, `impact` (a `DeleteImpact` from `@waitron/shared`, or `null` before it is read), `loading`, `submitting`, `submittingSecondary`, `readError`, `actionError`, `copy` (`DeleteDialogCopy` or `DeleteDialogSummaryCopy`), `closeOnly`, `confirmDisabled`, `dismissible`, `beforeClose` and `opener`. Default body slot, plus `media` and `blocked-detail`. See "Switching off versus deleting" | `wt-delete-confirm` — `detail: { id: string }` (the impact's target); `wt-delete-retry` — `detail: {}`; `wt-delete-secondary` — `detail: {}`; `wt-close` — `detail: {}` (sent for Cancel, Close and Escape, not when the screen closes it) |
| `wt-form-error-summary` | `heading`, `errors`. Retiring: a form no longer shows a summary (see Forms); Waitron Cloud’s portal still uses the published component (`waitron-cloud/apps/portal/src/screens.ts`); keep the export until that consumer and the demo/consumer pages listed in `docs/backlog/dashboard.md` are gone                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | —                                                                                                                                                                                                                                                       |
| `wt-form-actions`       | `error` (the form's one message about a failed submission: shown on its own line above the buttons, full width (in a `wt-modal`, no wider than `--wt-form-max-width`) and aligned to the start, announced as an alert, painted `--wt-color-danger`); `showError` (property only, default `true`; `wt-dialog` turns it off for each row directly in its footer and shows the message itself); `stacked` (one action a row, each the row's full width, in the order they sit side by side: start, cancel, secondary, then the default slot; Find a bill sets it on a phone); `start` (leading action, before Cancel), `cancel`, `secondary`, and default slots. The same module exports `formMessage(message)` and `formMessageStyles`, which draw that message for a screen that has to place it itself; a shadow root using `formMessage` includes `formMessageStyles`; unless it is directly in a dialog's `footer` slot, or an ancestor sets `--wt-form-actions-in-place: true` (`wt-dialog` does on its footer, which reaches a row wrapped in another element there in browsers that support style container queries; so does an element that puts a row on a line beside other content rather than below a form, such as the floor plan editor's header and the printers' Check address line) the row stays at the bottom of whatever scrolls, message included, on `--wt-form-actions-surface` (falling back to `--wt-color-surface`); while it is held there, in browsers that support scroll-state container queries, it draws a `--wt-color-border` line above it and paints its scroller's bottom padding below it the same colour; it scrolls a field that focus reaches under it (not beside it, nor in a modal dialog or open popover the row is not in) until the field is clear of it; with no slotted element and no message shown, it takes no room; it sets `data-actions-empty` on itself while it takes no room, and `data-actions-placing` for the length of its own `scrollIntoView` (both read-only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `wt-form-error` — `detail: { message: string }` (whenever `error` changes)                                                                                                                                                                              |
| `wt-help-tooltip` | `aria-label`, `mode` (reflected; `always`, the default and what any other value draws: the outlined `--wt-tap-min` "?", always shown and in the layout; `help-mode`: follows the help switch, below), `guide-href` and `guide-label` (a link to a guide page, drawn only when both are set: after the text, a native link that opens the page in a new tab, at least `--wt-tap-min` tall and painted `--wt-color-primary-text`; with a link the box is no longer itself `role="tooltip"` but holds an inner `role="tooltip"` element with the text, which alone is the badge's description, and the link beside it; a click on the link closes the box; the link is the `guide` part. Without a link the box is drawn as before); default slot. In help mode it is not drawn at all while help is off (`display: none`: no room, no Tab stop, nothing read); while help is on it is a `--wt-help-badge-target` square around a `--wt-help-badge-size` circle filled `--wt-color-primary` with a `--wt-color-on-primary` "?", hanging over the top trailing corner of the nearest positioned box (half its target outside it) and taking no room (inside a `wt-menu-row` it is instead a `--wt-tap-min` square in the flow, and `wt-tabs` places it over its tab's label itself; see those entries). Turning help off closes its box if it is open; `hide()` closes it from code. See "Help mode". The box follows the badge as you scroll and closes when the badge leaves view. | `wt-guide-open` — `detail: { href: string }` (the guide link was clicked; cancelable, and cancelling it keeps the link from opening, so an app can show the guide its own way; the box closes either way, and the click itself is stopped) |
| `wt-help-switch` | `label` (the button's accessible name; default `"Help"`, so an app passes its own word). A `--wt-tap-min` button with the Material Help icon. While help is on, the button uses `aria-pressed="true"`, `--wt-color-text` for the fill and border, and `--wt-color-surface` for the icon. Every switch on the page follows the same state. See "Help mode" | — |
| `wt-menu-row` | `help` (the help box's text; empty draws no badge), `help-label` (the badge's whole accessible name, such as "Help: Edit"), `guide-href` and `guide-label` (forwarded to the badge); default slot of one menu option. Wraps an option in a `wt-row-actions` menu: the option takes the row's height and the rest of its width, and while help is on a help-mode badge follows it in its own `--wt-tap-min` square. Add `action` and `label` for a native button, with optional trailing `value`, `chevron`, `divider` and `disabled`. `busy` draws a decorative `wt-spinner` (part `spinner`) in place of the chevron and check, and sets `aria-busy="true"` on an action row's button; it does not disable the button, so a row that must take no tap while busy also sets `disabled`. With `label` alone, the default slot places a supplied control at the trailing edge. See the menu-sheet example above and "Help mode" | Native `click` from the action button |
| `wt-relative-time`      | `datetime` (an ISO-8601 instant; one that does not parse draws nothing), `locale` (empty is the browser's), `time-zone` (an IANA zone for the date and exact time, defaulting to the browser’s), `future` (a deadline counts down in days, hours, minutes or seconds and reads "now" once it passes), `calendar` (an age of at least a day shows the date and time, such as "Yesterday 13:09" or "3 Nov 13:09"), `day-only` (for a last-seen time: "Now", minutes or hours on the same date, then "Yesterday" or "3 Nov"; draws nothing for a moment over a minute ahead, which `isDayOnlyTime` reports), `mid-sentence` (with `day-only`, "now" and "yesterday" in lower case, for words that follow others, as in "Seen yesterday"), `now` (property only, `() => Date`, for a screen whose clock is replaced). Past moments use the shared wording "0 min ago", "1 h 15 min ago" or "3 days ago". The component updates the words as time passes using one timer, cleared when it leaves the page. The words are a native button in the surrounding text's colour and type, underlined with dots; the exact date and time ("5 Oct 2026 11:49", "5 oct 2026 11:49") is the button's description for a screen reader, and shows in a box under it, or above it where the window has no room below, while a mouse is over it and from a tap or click until a second one, a click elsewhere, focus moving away, or Escape (which, as in `wt-help-tooltip`, goes no further). An open box follows the words when you scroll and closes when they leave view. It follows them when the window resizes. Put the words in a sentence of the screen's own ("Updated {time}"). In a clickable `wt-data-table` row it sits above the row's activator, so a tap shows the time rather than opening the row. It is inline text, not a `--wt-tap-min` target: WCAG 2.2's 24-pixel criterion, 2.5.8, excepts a target where _"The target is in a sentence or its size is otherwise constrained by the line-height of non-target text"_ (<https://www.w3.org/TR/WCAG22/>, read 2026-10-06)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                                                                                                                                                                                                                                                       |
| `wt-tabs`               | `items` (`{ key, label, marked?, help? }[]`; `help` is `{ text, label }`, a help-mode badge over the tab's label, drawn outside the tab strip, `label` being the badge's whole accessible name; see "Help mode"), `value`, `label`; named slots matching item keys and `actions`; parts: `tab-row`, `tablist`, `tab`, `tab-actions`. The strip is one Tab stop, on the selected tab; the arrow keys and Home/End move focus between tabs without selecting, and Enter, Space or a click selects the focused tab, because selecting can add a history entry or ask to leave unsaved changes. The selected panel is a Tab stop of its own only when nothing in it can take focus                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `wt-tab-change` — `detail: { value: string }`                                                                                                                                                                                                           |
| `wt-row-actions`        | `label`, `icon` (default `kebab`), `iconSize` (property; `wt-icon`'s `sm`\|`md`\|`lg`, default `md`), `align` (`start`\|`end`, default `start` — which trigger edge the popup lines up with; action labels start at the start edge), `opens-below` (boolean, default off: the popup opens under the trigger with its height capped to the room down to 8px above the window's bottom, cut through the middle of an action so the half that shows says the list scrolls; with less room than one action and half the next it opens as it does without the setting). `stays-below` (boolean, default off) opens the popup under the trigger as `opens-below` does, and keeps it there, capped to the room and scrolling, even with less room than one action and half the next. `starts-at-top` (boolean, default off) opens the popup scrolled to its top and focuses a menu's checked choice without scrolling to it, for a popup whose top says what its choices are for; opened by a click with no pointer behind it, as a key sends, it scrolls only as far as brings that choice into view, and an arrow key still brings the choice it moves to into view. `fit-trigger` (reflected boolean, default off) makes the anchored popup its trigger's width (never wider than the window less 16px), with no minimum. The popup leaves `--wt-space-1` between it and the trigger. `bottomSheet` (Boolean, reflected as `bottom-sheet`, default false) uses the [till menu sheet](#menu-sheets), with optional `sheet-heading` and `--wt-menu-sheet-bottom-offset`. Without `bottomSheet` or `opens-below`, the popup opens under the trigger when it fits there, otherwise directly above it when the room above is larger; when neither side holds it whole it opens on the side with more room, capped to that room (8px from the window's edge), and scrolls. An anchored menu keeps its trigger clear and closes if the whole trigger scrolls out of sight in the window or its scrolling panel. The default slot takes action buttons and links; optional `trigger` slot inside the native trigger button (the configured icon is its fallback); `opener` slot for an existing button, as in the language and theme choosers; `badge` slot (drawn inside the trigger, in its top trailing corner); `part="trigger"` (the button that opens it, so a consumer can draw its border) and `part="popup"` (the anchored menu or the full-window dimmed area in bottom-sheet mode); `disabled` (reflected boolean: the trigger is a disabled button at `--wt-opacity-disabled`, neither it nor `show()` opens the popup, and setting it while the popup is open closes it, sending `wt-row-actions-toggle`); methods `show()` and `hide()` open and close it from code, and `reposition()` places an open anchored popup again against its trigger's current position, by the rule it opened with, for a host that moves the trigger without changing the popup's size or the window's. `roomShortfall(count)`, asked while the popup is open, says how far the room under the trigger falls short of showing its first `count` actions whole under `stays-below` (with no action after them, the whole popup); 0 or less when it is enough. A click on an element marked `data-keep-open` anywhere inside the menu, a slotted element's shadow root included, leaves it open. While open it follows its trigger when a containing box scrolls, including through slots and shadow roots, and is placed again when its size or the window changes, and an anchored popup is as wide as its content (`max-content`), at least `--wt-row-menu-min-width` where the viewport has room; with `fit-trigger`, it is its trigger's width instead. Give a rich panel such as Alerts the `panel` attribute to retain panel padding and ordinary buttons                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `wt-row-actions-toggle` with `detail: { open: boolean }` when the menu opens, closes, or leaves the page while open. Listen on the menu itself to receive the event when it leaves the page. Native events from actions                                                                                                                                                                                                                    |
| `wt-data-table`         | `rows`, `columns` (each has `cell` — `(row, { ancestorOnly, searchRoot, filterMatches }) => content` — and may carry `sortValue`, `searchValue` and a `filter` — `{ label, allLabel, value, options, initial, multiple, preserveOrder? }`, which adds a choice to the Filters panel whether or not the table is `searchable`, and whose optional `initial` is the option value it starts on while no choice has been made or restored and the column's options include it; `multiple: true` lets you pick several values and read their names in the closed dropdown (below, "Remembered, searchable, filterable tables"); and `choosable` — `"shown"`\|`"hidden"` — which offers the column in the column chooser, starting shown or hidden; and `pinned` — `"end"` — which, set on the last column, keeps it at the trailing edge of the table's box while the others scroll sideways; and `help` — `{ text, label }` — which, while help is on, hangs a help-mode badge over the heading's label, `label` being the badge's whole accessible name; see "Help mode"), `rowKey`, `rowParent` (opts into tree mode), `collapseLabel`, `expandLabel`, `rowToggleLabel` (`(row, expanded) => string` — names each row's toggle in place of the two fixed labels), `rowToggleParts` (`(row) => string` — extra part names for that row's toggle button, after `tree-toggle`), `rowCellParts` (`(row) => string` — part names for every cell of that row, as the Periods page marks its department heading rows), `initiallyCollapsed`, `rowInitiallyExpanded` (once-per-new-branch open exception under `initiallyCollapsed`; remembered closures take precedence), `collapseDescendants` (default false; closing a branch also closes its descendants, including hidden branches), `filterOpensBranch` (with `collapseDescendants`, column filters temporarily open these matching branches), `rowGroup` (`(row) => number` — siblings sort by it first, smallest first in either direction, and by the chosen column only within a group, as the Products tree keeps categories above products; not applied to the children of a row `rowKeepsChildOrder` keeps in order), `rowCollapsible` (`(row) => boolean` — a branch it refuses is always open, draws no toggle and is never seeded closed), `rowJoinsParent` (`(row) => boolean`, default false — in tree mode a row it returns true for is drawn at its parent's indent on the `--wt-color-bg` band, while its `aria-level` still puts it a level down), `rowKeepsChildOrder` (`(row) => boolean`, default false — in tree mode the children of a row it returns true for are drawn in the order `rows` lists them, ignoring `rowGroup` and any sort, as the Products tree keeps a product's variants in the order the product holds them; their own children still sort), `loading`, `loadingMessage`, `emptyMessage`, `errorMessage`, `aria-label`, `selectable`, `rowSelectable` (`(row) => boolean` — leaves a row without a checkbox, for example a variant that moves with its product), `rowSelectionKey` (`(row) => string`, optional identity shared by repeated row paths), `rowSelectionAllowed` (optional `(row) => boolean` intrinsic eligibility; retains eligible selected keys even when search or filters hide them), `selected`, `selectionLabel` (`(row) => string`), `selectAllLabel`, `sortKey`, `sortDirection`, `searchable`, `searchLabel`, `searchPlaceholder` (defaults to `searchLabel`), `noMatchesMessage` (default `"Nothing matches your search or filters."`; a dashboard table passes `tableNoMatches()`, below), `filterSearchPlaceholder` and `filterNoResultsLabel` (every column filter's search box text and its no-match text, which a filter shows only above seven rows, its all row included; default `"Search"` and `"No results"`), `filtersLabel`, `filteredColumnLabel`, `filtersClearAllLabel`, `filtersCloseLabel` (the Filters panel and filtered heading label); `customiseColumnsLabel`, `customiseLabel`, `restoreColumnsLabel`, `doneLabel`, `moveColumnLabel`, `showColumnLabel`, `hideColumnLabel`, `columnPositionLabel`, `alwaysShownColumnLabel` (default `"Always shown"`), `lastShownColumnLabel` (default `"Keep at least one shown"`) (the Customise dialog and its controls), `viewKey`, `searchTerm` (narrows rows as a typed search would while `searchable` is off — for a screen that draws its own search box), `expandAllLabel` and `collapseAllLabel` (in a tree, a toolbar button that opens every branch, reading the second label while all are open), `expandAllIncludes` (`(row) => boolean` — the branches that button opens, closes and counts as open; unset, every branch), `rememberExpanded` (with `initiallyCollapsed` and `viewKey`, keeps the open branches in local storage under `${viewKey}:expanded`), `searchOpensPath` (legacy tree search: holds every row above a match open and keeps what is under a match reachable), `flatTreeSearch` (opt-in tree search: matching rows become ranked roots, initially collapsed, with transient expansion; supersedes `searchOpensPath` during a search), `rowClick` (`(row, opener) => void` — `opener` is the row's activator button, whether the activator or a pinned cell's empty space was clicked, so a dialog the call opens can return focus to it; in a tree row that spans its unpinned columns and draws no activator, the clicked pinned cell; a one-argument function still fits — makes each row clickable, unless `rowActivation` says otherwise, via a stretched activator button: in the first shown column that does not set `activatesRow: false` (drawn in the pinned column, it covers that cell only), and in none when every column sets it; a focused activator that a render moves to another cell keeps the focus; while such a row is hovered, or while anything in it has focus, every cell, the pinned one included, paints `--wt-color-surface-lifted`), `rowClickLabel` (`(row) => string` — the activator's accessible name; defaults to `"Open row"`), `rowActivation` (`(row) => "toggle" \| "click" \| "none"` — a "none" row draws no activator, is not marked clickable and does not open from its pinned cell, as a list leaves an unavailable row; in a tree, a "toggle" branch opens and closes through the row activator and draws its arrow as a picture; on any other row, every row of a flat table included, "toggle" acts as "none"; unset, every row clicks), `topAligned` (`top-aligned`: every body cell's content starts at the cell's top rather than on the first line's baseline; below), `wrapToFit` (`wrap-to-fit`: headings and cell text wrap at spaces so the columns fit the box before it scrolls sideways; below), `narrow` (an attribute the table sets on itself while a tree's box is 440px wide or less; below); `stacked-search` (an attribute a table with its own or forwarded search sets while it is 640px wide or less; below);`empty-action` slot (shown only while `rows` is empty); `no-matches-action` slot (an action when a search or filter hides every row);  `filters-start` slot (a control at the top of the Filters panel, above the column filters); `toolbar-start` and `toolbar-end` slots (a screen's own buttons before and after Expand all, both before search and Customise); `toolbar-search` slot (a screen-owned search field and any controls immediately after it);`part="tree-toggle"` (the toggle button of a branch row whose `rowActivation` is not `"toggle"`, plus any part names `rowToggleParts` returns for that row); `part="tree-heading"` (in tree mode, wraps the heading of the column the tree is drawn in) | `wt-selection-change` — `detail: { selected: string[] }`; `wt-filter-change` — `detail: { filters: Record<string, string \| string[]> }` (a single-choice filter's value is a string, a multi-select one's a list; reports a filter a person or `chooseFilter` changes; not one restored from storage, nor a choice of what is already chosen); `wt-sort-change` — `detail: { sortKey, sortDirection }`; `wt-expand-change` — `detail: { key, expanded, filtering?: true }` (a person opening or closing one branch; not `setExpanded`); `wt-columns-change` — `detail: { shown: string[] }` (every shown column's key, in column order); native events from consumer-provided cells. In a tree with static headings, `rowRepeatsHeadings(row)` repeats the shown headings after matching rows in the same table and removes the sticky top heading. Match only rows that `rowCollapsible` keeps open. Use it without sorting, column filters, grouped columns, row selection or heading help. |
| `wt-combobox`           | `preserve-order` (keeps the supplied sequence), `options` (`{ value, label, fixed?, icon?, iconLabel?, group?, action?, actionLabelForSearch?, primary?, muted?, description?, disabled?, depth?, valueLabel?, iconPosition?, inherited? }[]`: `icon` is a registered `wt-icon` name drawn before the label (or after it with optional `iconPosition: "end"`, in both the list and closed trigger) and hidden from screen readers unless `iconLabel` supplies its spoken identity; a non-empty `description` is a second line under the label in the open list, `--wt-color-text-muted` at `--wt-font-size-sm`, that wraps inside the list rather than widening it and is never shown on the closed trigger, and the row is then named by both its lines, label then description, so its name contains everything it draws (WCAG 2.5.3, Label in Name); consecutive options with the same `group` render under that heading, inside a `role="group"` the heading names, and the arrow keys step over the heading; an `action` row sends `wt-combobox-action` and never becomes the value or shows as chosen; an action with `actionLabelForSearch(text)` stays above the search matches, supplies its label from the trimmed text and includes that text in its event. Typing makes the first matching choice active, or the action if it is the only match; a `primary` row draws its label and icon in `--wt-color-primary-text`, hovered or not, unless it is disabled, for a row that makes or opens something rather than choosing a value, such as the product editor's "Add extras list…" at the start of its group; a `muted` row draws its label and icon in `--wt-color-text-muted` in the open list, and the closed trigger draws its text in that colour while that row is the chosen one; in the open list `primary` wins on a row that sets both; a `disabled` row is marked `aria-disabled="true"`, draws its label and icon in `--wt-color-text-muted` (its description is already that colour), even when it is also `primary`, with a `not-allowed` cursor and no hover background, is still matched by the search and reached by the keyboard, and is never chosen, toggled or run — a click, Enter or Space on it chooses nothing and sends no event, and the list stays open; it says why on its `description` line, as the extras list form's product picker does for a product with an Active variant; `depth` indents the row in the open list by that many steps of `--wt-space-4` beyond its usual start padding, for a tree such as the product editor's category list; `valueLabel` is what the closed trigger shows once that option is chosen, where the row shows `label` (the category's whole path, where its row shows only its own name); while something is typed in the search box, rows are matched on `valueLabel` where they have one, shown by it, and not indented, so a match deep in a tree still says where it is), `multiple`, `value`, `values`, `showEmptyOption` (`show-empty-option`: display an offered empty-string row as a selected value without changing its value; in a `multiple` choice that row is the chosen one, with its label shown as a value, while `values` is empty, and choosing it empties `values` and sends `wt-change` with `values: []` — or nothing, when they were already empty), `stableWidth` (`stable-width`: the closed trigger reserves the width of every option's closed text apart from action rows, so its width stays steady as you pick), `allowAdd` (`allow-add`), `label`, `name`, `inheritedSuffix`, `in-table` (see Inherited values), `placeholder`, `hint` (shown as the trigger's text while nothing is chosen unless `placeholder` is set, and always the trigger's description, before the error), `required` (an asterisk on the label, and `aria-required` on the trigger), `disabled`, `invalid`, `error`, `hide-label` (puts `label` first in the trigger's name but draws no label, and makes the field compact), `open-below` (always opens the list below the field: when the list does not fit between the field and the bottom of the nearest scrolling box, such as a full-screen panel's body, that box scrolls the field up, never past its own top, with a margin added below the field while the list is open where the content is too short to scroll that far; a list still too tall is cut to the room left, 8px above the box's bottom or the window's, whichever is higher; the till's full-invoice Printer field uses it so its list ends above the foot bar), `stay-in-box` (opens the list below the field, or above it when the room below is short and there is more above, measuring that room inside the nearest scrolling box and the window, and cutting a list too tall for either side to the larger room, its bottom edge part-way through a row so the list reads as going on; it adds no room to the box, and scrolls it only when neither side has room for three rows, within its own content, to whichever end leaves the larger side; Pay's device sheet's Invoice printer row uses it so its list never covers Done), `variant` (reflected, `WtComboboxVariant`; `filled`, the default, or `boxed`: see Forms → "The boxed field"), `highlight` (reflected boolean; marks a boxed field, and does nothing to the filled one), `search` (`"always"`, the default; `"auto"`, which shows the search box only above `SEARCH_THRESHOLD`, 7, options; `"never"`; `allow-add` shows it whatever this says, because the new option is typed into it), `noResultsLabel`, `searchPlaceholder`, `addLabel`; `help` slot and `value-prefix` for decoration before the chosen text. The `value` part holds the `value-prefix` slot and the chosen text or placeholder, and the `error` part is the error text under the field. The one dropdown: the trigger is the control of the filled field box (Forms → "The field box"), named by its label and then its own text (see "Accessible names"), showing the chosen option's `valueLabel`, or its `label` where it has none (cut with an ellipsis on one line) and a `chevron-down` icon at its trailing end; while nothing is chosen it shows the placeholder or hint, muted, and with neither the label rests, with the chevron at the box's middle beside it. In a single choice, an empty value shows the placeholder or hint, muted, by default; with `showEmptyOption`, an offered empty-string row instead shows its label as a selected value. The emitted value remains `""` either way. The Units screen's reassign choice and the product unit dropdown's Each use non-empty stand-in values in their own contracts. While the list is open the field box drops its focus marking if the list has a search box, whose own line then marks focus, and keeps it if not. The open list is at least as wide as the trigger and otherwise as wide as its longest row, so a row stays on one line; it is never wider than the viewport less 16px unless its trigger is, and is pulled left far enough to leave 8px at the right edge (its left edge stops at the screen's edge); a row too long for that width wraps. The list's rows are at least `--wt-dropdown-row-height` tall and a hovered row paints `--wt-color-bg`; a chosen row's label is bold, and in a single choice the row also carries a `check` icon at its trailing end (a multiple choice shows its checkbox picture instead). An open list follows the field as you scroll. When the whole field leaves view, the list closes. If focus was in the list, it returns to the field without scrolling the page. Reopening with the keyboard brings the field into view. A click opens the list scrolled so the chosen row (in a multiple choice, the first chosen row) is in view, without making it the active row. The search box sits on `--wt-color-surface` with one `--wt-field-line-width` line of `--wt-color-primary` all round, `--wt-radius-md` corners and no focus ring, in an area that carries `--wt-shadow-1`. The consuming app registers the `chevron-down` and `check` icons, which `DROPDOWN_ICONS` holds. Its keyboard is described under the table | `wt-change` — `detail: { value: string }` or `detail: { values: string[] }`; `wt-combobox-add` — `detail: { text: string }`; `wt-combobox-action` — `detail: { value: string; text?: string }` (an action row was picked: the list closes and the value is left alone) |
| `wt-address-lookup` | A `wt-input` for the street address. Pass `country-code` and a `provider` (the `@waitron/country` provider shape). With a provider, the native input offers a list and uses `autocomplete="off"`. Without one it uses the form's autocomplete setting. After a word break or a pause (`delay`, one second by default), it asks for suggestions for a new query that contains a name. A bare number or a word in `ignoredSearchWords`, supplied by the country pack, does not make a query eligible. Word matching ignores capitals and diacritics. Each mounted street field can ask five times. Up and Down highlight a row. Enter on a highlighted row or a click resolves it. Enter reaches the form when there is no highlighted row and no choice is being fetched. Escape closes an open list. Typing sends `wt-change` before asking. A choice keeps the typed street until the form applies it. Empty and failed searches stay quiet. A failed choice can show `unavailable-label`. The form can pass a choice message and `appliedAttribution`, drawn below the street in `part="attribution"`. `cancelSearch()` drops the list and any late answer. Leaving the field drops a pending search and keeps a choice already being resolved. | `wt-address-chosen` with `detail: { address: { lines, locality, administrativeAreaCode?, postalCode, countryCode, attribution? } }` |
| `wt-colour-chooser`     | `name`, `label`, `value` (controlled: the field shows the choice whose value this is, or none, and the host sets it from the event), `choices` (property; `{ value, label, fill?, usedBy?, inherited?, selectedLabel? }[]`. `fill` reads a theme colour for the square, with an empty square when omitted. `usedBy` names the other things that use the colour. An inherited choice draws the muted arrow and can show its followed value through `selectedLabel`), `required` (an asterisk on the label, and `aria-required` on the trigger and on the panel's radio group), `hide-label` (keeps `label` in the page, visually hidden, so it still names the field, but draws no label and no asterisk, and makes the field compact), `disabled` (reflected; it also closes an open panel), `error` (shown under the field, which is then marked invalid and described by it), `usedByLabel` (property; `(colour, names) => string`, the accessible name of a row with `usedBy` names, `names` being them joined with ", "; the default is "{colour}, {names}"). For a palette of named colours. The filled field shows the chosen colour’s square and name. The panel lists the palette down two columns. The Dashboard sets `--wt-colour-chooser-single-column: 1` at its phone breakpoint. The panel scrolls inside the dialog body above the actions. A list in one column can reserve space as it opens below the field and fades at the bottom while more rows are below. Set `--wt-colour-chooser-reserve-room: 1` on a one-field dialog’s chooser to make room for its two-column list as well. A chooser inside an appearance pop-up uses the enclosing editor’s dialog body as its vertical bound. The borderless rows show a square, the colour name, and usage names aligned at the end and shortened with an ellipsis. The accessible name keeps the full usage list. The chosen row has a tint, a bold colour name and a tick. The panel is a dialog holding a radio group with one tab stop, the chosen row (the first when none is chosen). The arrow keys choose in palette order down the first column and then the second. Right and Down advance. Left and Up go back. Both directions wrap around the ends; Home and End go to the first and last. Enter, Space or a click on a row chooses it and closes the panel; Escape closes the panel and never an enclosing dialog; Tab closes it and moves on; each returns focus to the field. Arrow Down, Arrow Up, Enter and Space on the closed field open it. A different choice sends `wt-change` with `{ value }`. The list follows its field on scroll and closes when the whole field leaves view. If focus was in the list, it returns to the field without scrolling the page. Reopening with the keyboard brings the field into view. `show()` and `hide()` open and close the panel. Parts: `field`, `swatch` (every square), `error`, `panel`. Menu roots, sections, folder placements, categories, the venue default and product tiles use the named list. The consuming app supplies `chevron-down` from `DROPDOWN_ICONS`. |
| `wt-language-chooser`   | `active` (the code of the page's language; the parent sets it and the component never changes it), `loadLocales` (property; `() => Promise<{ code, label }[]>`, called on the first open and again after a failed load; defaults to `SUPPORTED_LOCALES`; one load at a time; while it is pending, a second press, Escape, or a press or focus outside cancels the opening, and a further press asks for it again). The language chooser for an app's top bar: an inline element with no footer and no padding of its own, so the bar places it. Its `wt-button` trigger, whose button is the `trigger` part, shows a down arrow and two text parts. `name`, the active language's full name (from the loaded list, then `SUPPORTED_LOCALES`, then the bare code), shown by default; and `code`, hidden by default, the language's short code (the code's language subtag uppercased — `en-GB` shows `EN` — or a code with no subtag uppercased whole) followed by a visually hidden copy of the full name. The trigger has no `aria-label`: it is named by what it draws, the full name while `name` shows and the code then the full name (`ES Español`) while `code` shows, so the drawn text is always in the name (WCAG 2.5.3) and the full name is always heard. The dashboard swaps the parts at phone width in the signed-out banner with `@media (max-width: 40rem) { .banner-actions > wt-language-chooser::part(name) { display: none } .banner-actions > wt-language-chooser::part(code) { display: inline } }` because a `packages/ui` primitive may hold no literal breakpoint (`packages/ui/src/no-hardcoded-chrome.test.ts`) and a media query cannot read a token; the page's rule beats the component's own hiding, whether it sits in the document or in the shadow root of the app that holds the chooser (both cases in `packages/ui/src/components/wt-language-chooser.test.ts`). Its menu of `menuitemradio` options, each naming its language in full, opens below the trigger when it fits and can move above when there is more room. Set `below-only` to keep it below, as in the account menu. A short account panel can scroll the button up before opening. The list is a `wt-row-actions` popup and scrolls when it runs out of height. It is lined up with the trigger's trailing edge, as wide as its longest option but at least the trigger's width and at most the viewport's width less any scrollbar and 16px, and pulled in far enough to stay 8px clear of both sides of the viewport — so a trigger within 8px of the screen's edge loses the alignment. It uses the native top layer where available (see Browser support for the fallback), and it moves with its trigger when the window resizes or a container scrolls in the document or in an enclosing shadow root, including when the chooser is slotted into that panel (cases in `packages/ui/src/components/wt-language-chooser.test.ts`). Opening focuses the checked option (or the first); ArrowDown and ArrowUp move between options and wrap, Home and End reach the ends; Escape closes it and returns focus to the trigger, and goes no further only when it closed the menu; a press or focus outside closes it without moving focus; `data-test` hooks `lang-trigger` and `lang-<code>`. `layout` (`menu`, the default, is all of the above; `group` and `segmented` are for inside another menu, as the till's menus hold them) and `label` (the bar's visible name): in `group` and `segmented` layout there is no trigger and no pop-up, but `label`, shown muted and small at the start of the row (larger in `segmented`), then a `wt-segmented-control` with `manual-activation`, a radio group named by `label` with one radio per language, its full name, the active one checked. It calls `loadLocales` as soon as it joins the page; until the languages arrive, and after a failed load, it shows only the active language, and a failed load is tried again the next time it joins the page (cases in `packages/ui/src/components/wt-language-chooser.test.ts`). The `name` and `code` parts are not drawn in `group` or `segmented` layout | `wt-locale-selected` — `detail: { code: string }`; a pick closes the menu and returns focus to the trigger; in `group` and `segmented` layout a committed pick (a click, Enter or Space; the arrows only move focus), the active language included, sends the same event once and closes nothing itself, and the active language stays checked until the parent changes `active` |
| `wt-venue-logo` | `light` (the logo's address; absent or empty draws an empty box), `dark` (the address for dark screens, or absent), `alt` (default empty), `size` (`banner`, the default, `bar` or `sign-in`; reflected). A venue's logo in a box of fixed height: 40px tall and at most 160 wide for `banner`, 32 and 128 for `bar`, 96 and 320 for `sign-in`, all from `--wt-space-*` tokens. It decides light or dark by its host's computed `color-scheme`, so it follows the nearest theme root rather than the page, re-reading on every render, on a change of the Theme setting and on a change of the device's light or dark preference, without asking `/api/theme`. An address starting `/media/` is drawn from the media server `setMediaServer` set (the page's own server until something sets one; only the till does), and a change of that server redraws it, as does reconnecting after one. On a dark screen it draws `dark` when set; with no `dark` it draws `light`, and once that image has loaded puts it on a plate of `--wt-color-logo-plate` (white), 4px (`--wt-space-1`) inside the box with `--wt-radius-sm` corners. While the image loads there is no plate and the box is empty. When the image fails it sets its reflected, read-only `failed` attribute and draws no box, only its `fallback` slot; every `VENUE_LOGO_RETRY_MS` (60 s) while the drawn address is unchanged it asks for that address again through a new hidden `<img>`, and the first that loads clears `failed`, draws the logo and sends `wt-logo-load` once. A change of the drawn address, including the Theme setting switching between the light and the dark image, clears the failure and its timer; disconnecting stops the timer and reconnecting while failed starts a fresh one. It keeps the logo's shape: the image is drawn as large as the box's height and the size's width allow, a small image drawn up and nothing stretched or cropped, and it shrinks with its shape kept inside a narrower row. The box keeps its height with no image and while one loads. Parts `box` (the box, carrying `data-plate` while the plate shows; a size set on the host does not reach it) and `image` (the `<img>`). Slot `fallback`, shown only while failed. Cases in `packages/ui/src/components/wt-venue-logo.test.ts` and `wt-venue-logo.retry.test.ts` | `wt-logo-load` and `wt-logo-error` — `detail: { src: string }`, the address it drew; a failed retry sends nothing; the image's own `load` or `error` is stopped at the box first |
| `wt-powered-by` | `label` (the words before the lockup, default empty). A line of `label` then Waitron's lockup (a `wt-waitron-lockup` named "Waitron"), so it reads "Powered by Waitron"; not a link. A flex row centred across its width with a `--wt-space-2` gap, the words on the lockup word's baseline, the words at `--wt-font-size-sm` in `--wt-color-text-muted`; the lockup is 11px tall (`--wt-space-6` × 11 / 32), its width following its shape, and painted from the theme it sits in, as `wt-waitron-lockup` is. Parts `label` (the words) and `lockup` (the `wt-waitron-lockup`). Cases in `packages/ui/src/components/wt-powered-by.test.ts` | — |
| `wt-waitron-lockup` | `label` (its accessible name, default "Waitron"; empty makes it decoration, `aria-hidden`). Waitron's lockup drawn inline from `packages/ui/brand/waitron-lockup.svg`, so it reads the theme it sits in: its near-black pieces (the word and the W's left stroke, class `ink`) are painted from `--wt-color-text`, while the W's sky blue (`sky`) and teal (`teal`) keep the drawing's own fills in every theme. Sized by its width or its height, the other following the drawing's shape (`aspect-ratio` on the host). Its baseline is the word's, so text beside it in a row aligned by `baseline` sits on the word, not on the plate's lower edge; the host is a grid to give it that baseline, so a screen must not set its `display`. Part `lockup` (the `<svg>`). Cases in `packages/ui/src/components/wt-waitron-lockup.test.ts` and `wt-waitron-lockup.a11y.test.ts` | — |
| `wt-theme-chooser`      | `active` (`light`, `dark` or `device`; any other value draws as `device`; the parent sets it and the component never changes it, nor any `data-theme`), `labels` (property; `{ theme, light, dark, device }`, English by default). The Theme chooser for an app's top bar, placed just before `wt-language-chooser`. Its `wt-button variant="secondary"` trigger draws one large `wt-icon` for the active choice — `theme-light` (a sun), `theme-dark` (a crescent) or `theme-device` (a half-filled circle), registered by the component when it loads — and is named by `aria-label` as the label, a colon and the active choice ("Theme: Follow device", "Tema: Oscuro"). Its menu of `menuitemradio` options, each an icon and its name, runs Light, Dark, Follow device. It uses `wt-row-actions` like `wt-language-chooser`. The menu lines up with the trigger’s trailing edge and opens below when it fits, or above when there is more room; Escape closes it and returns focus to the trigger; a press or focus outside closes it; ArrowDown, ArrowUp, Home and End move between the options; opening focuses the checked option. Focus as `wt-language-chooser`: no `delegatesFocus` of its own; the `wt-button` delegates to its inner button. `data-test` hooks `theme-trigger`, `theme-light`, `theme-dark` and `theme-device` | `wt-theme-selected` — `detail: { choice }`; a pick closes the menu and returns focus to the trigger |
| `wt-floor-plan-canvas`  | `tables` (property; `{ key, label, fixed, placement, refused? }[]`, the placed tables only, `placement` in grid squares), `selected` (the selected table's key, or null; set by the parent), `copy` (property; `{ label, fixed, rotate, keys?, size? }`, English by default); parts: `viewport`, `grid`, `table`, `fixed-marker`, `rotate-handle`, `resize-dot`, `resize-handle`, `resize-corner`, `resize-corner-handle`, `size-badge`, `refused-reason`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `wt-table-select` (`{ key }`, `null` for a click on empty grid), `wt-table-move` (`{ key, x, y }`), `wt-table-resize` (`{ key, x, y, width, height }`), `wt-table-rotate` (`{ key, rotation, x, y }`)                                                                                                                               |
| `wt-sheet`              | `heading` (the toggle's text), `expanded` (reflected; the page may set it); default slot (body); parts: `toggle`, `body` | `wt-sheet-toggle` (`{ expanded }`) |
| `wt-step-sheet` | A bottom sheet its page opens and closes: `open` (reflected boolean; the sheet never changes it itself), `heading` (names the dialog and draws the menu sheet's caps heading; see the modal heading slot below), `back-label` (attribute; when set, a Back button above the heading drawing the `chevron-left` icon (`wt-icon` at size `sm`, hidden from assistive technology) and the label, both in `--wt-color-primary-text`, the label bold at the 15px mix of `--wt-font-size-md` and `--wt-font-size-lg`, `--wt-tap-min` tall; its accessible name is the label alone), `busy` (reflected boolean; the sheet carries `aria-busy="true"` and no slotted row receives a click, from a tap or a key), `message` (drawn above the rows as a `role="alert"` line, only while set), `message-tone` (reflected; `danger` draws the message in `--wt-color-danger`, as every refusal in a sheet is). A line the page puts among the rows, such as a refusal under a dish's facts, takes the same look from `data-sheet-message`, in the danger colour with `data-tone="danger"`; give it `role="alert"` itself. A step's question among the rows takes `data-sheet-question`: the message's spacing at `--wt-menu-row-label-size`, regular, with a row's line under it, above its first answer. Uses the till menu sheet surface, grab handle and scrolling rows. The heading and message line up with the row labels. A `CanvasText` line marks the top edge in forced colours. For questions that hold the rest of the till, set `modal` and put the title in the `heading` slot. The message and full-width answers have `--wt-space-4` of side padding on the sheet surface. It stops `--wt-menu-sheet-bottom-offset` above the window's bottom and is inset by `--wt-row-actions-sheet-inline-inset`, as that sheet is. With `anchor` (a property: the control whose menu sheet the step continues) and `align` (`start` or `end`, as that menu's), above `--wt-menu-sheet-panel-breakpoint` it is drawn as that menu's wide panel and placed beside the anchor by the same rule, or centred if the anchor is not drawn, when it opens and whenever the window resizes; without `anchor` it rises from the bottom at every width. On opening, focus goes to the first enabled control among the rows (`disabled` and `aria-disabled="true"` ones are passed over), else Back, else the sheet, once the slotted elements have finished drawing; on closing it returns to what had it, if focus was inside. In menu mode, Tab with no Tab stop after the focused element in the sheet goes back to the first control, and Shift+Tab with none before it goes to the last; this holds when the focused element is not itself a Tab stop, such as the sheet or a stepper's group box, and controls inside slotted elements count. When its page changes the slotted rows while it stays open and focus is no longer inside the sheet (a removed row took it), focus moves by the same choice as opening; focus still inside stays where it is, and a change to `heading` or `back-label` alone moves nothing. Default slot (rows). Parts `layer` (menu mode), `sheet`, `handle`, `back`, `message`, `rows` | `wt-step-sheet-dismiss` — `detail: { reason: "escape" \| "backdrop" \| "swipe" }`, for Escape, a tap on the dimmed page or a downward swipe from the handle, Back or the heading of a bottom sheet; `wt-step-sheet-back` — `detail: {}` when Back is pressed (the click is stopped). Both bubble and compose |
| `wt-dish-facts` | A dish's facts at the top of a step sheet or menu sheet, read-only: `caption` (drawn with the menu sheet's caps heading look, muted `--wt-font-size-sm` bold uppercase), `heading` (the dish, bold `--wt-font-size-lg` at the start of the title line; not `title`, the global attribute that draws a browser tooltip), `price` (at the end of that line, medium weight, tabular figures, at the 16px mix of `--wt-font-size-md` and `--wt-font-size-lg`). Each draws nothing while empty. Default slot: the fact lines, as text, `<strong>` (or `<b>`, `<em>`) and `<br>` placed directly in it, in `--wt-color-text-muted` at `--wt-font-size-md` with line height 1.5; a slotted `<strong>` such as "Note:" is drawn in `--wt-color-text` at medium weight (only elements slotted directly are reached). `pills` slot: each slotted element is drawn as a fully rounded `--wt-color-sheet-pill` pill (`--wt-color-surface-sunken` in light, `--wt-color-surface-raised` in dark, so it stands out from the sheet surface in both), bold, at the 13px mix of `--wt-font-size-sm` and `--wt-font-size-md`, in `--wt-color-text`, padded 3px by 10px (`--wt-space-1` × 0.75 and × 2.5), wrapping with a 6px gap; the row is hidden while the slot is empty. No pill primitive exists, so the pills are plain slotted elements. Lines and pills are inset by `--wt-menu-row-padding-start`. The dish and the lines break a long unbroken word anywhere, so the price stays whole at the end of the line. Parts `caption`, `title`, `price`, `facts`, `pills` | — |
| `wt-answer-row` | One answer in a step sheet or menu sheet, the whole row one button: `label` (bold, `--wt-menu-row-label-size`), `description` (a second line, muted, at the 13px mix of `--wt-font-size-sm` and `--wt-font-size-md`), `amount` (at the end across both lines, tabular figures at the 15px mix), `mark` (a small pill at the end, fully rounded `--wt-color-sheet-pill`, bold `--wt-font-size-sm`, padded 2px by 8px: one size smaller than `wt-dish-facts`' pills), `current` (reflected; the `check` icon (`wt-icon` at size `lg`) in `--wt-color-primary` at the end, hidden from assistive technology, and `aria-current="true"` on the button: the current answer moves when another is picked, so it is not a toggle and not `aria-pressed`), `busy` (reflected; a decorative `wt-spinner` at the end in place of the check icon, `aria-busy="true"`, and no click gets through: tap, key or the host's own `click()`), `disabled` (reflected; a disabled button, nothing gets through), `tone="danger"` (the label in `--wt-color-danger`). A grid of `1fr auto`, at least 60px (`--wt-tap-min` plus `--wt-space-4`) tall, padded `--wt-space-2` and `--wt-menu-row-padding-start`, with a `--wt-field-line-width` `--wt-color-border` line under every answer. The label and description break a long unbroken word anywhere, so the end stays inside the row. Its accessible name is its words in order: label, description, mark, amount. Focus is delegated to the button. Parts `label`, `description`, `end`, `mark`, `amount`, `check`, `spinner` | the native `click` (no custom event) |
| `wt-count-row` | A "how many" line, in a step sheet or a dialog. The till's counts in dialogs are count rows: the Guests window's, the two Guests counts when a table is split, Today's seats, the seats staying when joined tables are split, and Change dish's Quantity for a whole count of a dish sold by the unit (a count that is not whole keeps a typed field). `label` (the caller's words, drawn at the start at the 15px mix in `--wt-color-text`, and naming the stepper's group), `value` (a number, or `null`, drawn as "–"), `min`, `max`, `clearable` and `disabled` (booleans, passed to the stepper), `required` (boolean: a `*` in `--wt-color-danger` after the label, hidden from assistive technology; the stepper's group, which cannot carry `aria-required`, is described by `requiredLabel` instead, until an `error` takes that place), `requiredLabel` (the word announced for `required`, default "Required"; the till passes its translated word), `error` (text drawn under the row in `--wt-color-danger` at `--wt-font-size-sm`, wrapping within the row's width rather than widening it, inset as the row is; while set, the host carries `aria-invalid="true"`, so `focusFirstInvalid` finds the row and focuses its first enabled button, and the stepper's group carries it as `aria-description`), `decreaseLabel` and `increaseLabel` (properties, passed to the stepper; English by default). Draws `wt-stepper`'s `box` variant at the end, as it is, padded 6px `--wt-count-row-inset` `--wt-space-3`. `--wt-count-row-inset` is `--wt-menu-row-padding-start` unless an ancestor sets it; the till's windows set it to 0, so the label and box line up with the fields and text around them. Shows only the `value` its page sets: a step its page does not take is drawn back to that value. Parts `row`, `label` | `wt-count-change` — `detail: { value: number \| null }` on each step (`null` when `clearable` empties it); the stepper's own `wt-change` is stopped. Bubbles and composes |
| `wt-course-heading` | `mark` (`""` draws none; `sent` draws a fully rounded pill, a `--wt-color-success` `check` before the word, bold `--wt-font-size-sm` on `--wt-color-tab-ready-tint` in `--wt-color-text`; `now` and `held` draw the same pill with its word, `now` in `--wt-color-on-primary` on `--wt-color-primary` and `held` in `--wt-color-text` on `--wt-color-surface-sunken`, with an inset edge in `--wt-color-field-line`: the order screen's "sends now" and "held · fire later"), `dropping` (reflected; draws a `--wt-field-line-width-active` dashed `--wt-color-primary` outline inset by `--wt-space-1`, `--wt-radius-sm` × 1.5, on `--wt-color-surface-lifted`, while something dragged would join its group), `markLabel` (attribute `mark-label`; the mark's word, which the page passes in its own language), `level` (the heading level for assistive technology: a whole number from 1 to 6, any other value drawing as 3, the default); default slot (the title, bold, uppercase, muted, `--wt-font-size-sm`, letter-spaced `--wt-letter-spacing-caps`, on `--wt-color-bg`), `end` slot (the actions at the right, outside the heading); the mark, then the actions, sit at the right of the title's first line, `--wt-space-2` apart, the mark's word (or, with no mark, the first action's) level with that line, while that leaves the title at least ten times `--wt-font-size-sm`; the title wraps beside them, its lines balanced, and a word too long for that column is broken; with less room the mark and the actions move together onto a line of their own under the title, at the right, `--wt-space-3` below it, and the title takes its whole line; a static mark is hidden from assistive technology and its word is read as part of the heading; `mark-action` makes a `now` or `held` mark a button named by its visible words and course heading, with opposing arrows at `--wt-font-size-md` after the word and a tap area 44 px tall from `--wt-tap-min`. `mark-hint` supplies the translated description and `mark-disabled` disables the button; `focusMark()` focuses that button; part: `mark` | `wt-mark-action` with `detail: { mark }` |
| `wt-selecting-header` | `open` (reflected boolean), `label` (the title, such as "3 selected"), `cancelLabel` (attribute `cancel-label`, the Cancel button's word); the page passes both words in its own language. `layout` is `till` (the default) or `dashboard`; the dashboard layout adds `actions`, `more-label` and a two-row layout when narrow, described under Selection mode; the rest of this row describes the till layout. Always holds a `role="status"` region: closed, the region is empty and visually hidden (still in the accessibility tree) and the header takes no height and draws nothing else; open, the region holds `label`, so a screen reader that was already watching it reads the first count. Open, a bar `calc(var(--wt-tap-min) + var(--wt-space-3))` tall, filled with `--wt-color-text`, in `--wt-color-surface`, padded `--wt-space-4` at the start and `--wt-space-3` at the end, `--wt-space-2` between its two parts: the title, bold (`--wt-font-weight-bold`) at `--wt-font-size-lg`, taking the free width, then Cancel, a ghost `wt-button` (`--wt-tap-min` tall) with a `--wt-field-line-width` border in its `--wt-color-surface` text colour, `--wt-radius-md` corners, padded `--wt-space-3` at the sides, its focus ring redrawn in `--wt-color-surface` by setting `--wt-focus-ring` on it. Under forced colours the open bar draws a `CanvasText` bottom line at `--wt-field-line-width` | `wt-selecting-cancel` — `detail: {}`, once when Cancel is pressed, and once when Escape is pressed inside the open header, unless the key was already claimed (`defaultPrevented`) or belongs to an input method's composition; the click is stopped first, and the key is claimed and stopped first |
| `wt-floor-map`          | `tables` (property; `{ id, label, placement, fill, outline, pulse, cue, job, shortName, allergy, joinId, name, groupName, fixed, linkId, description }[]`, the placed tables only, `placement` in grid squares, `fill` a `FloorMapFill`, `outline` a `FloorMapOutline` or null, `pulse` a `FloorMapPulse` or null, `cue` a `FloorMapCue` (`{ icon, text }`, `icon` a `floor-*` icon name or null; optional `compact` gives the cue a shorter label if the full text will not fit, with the icon alone if neither fits) or null, `job` optional (`{ text, time?, compact, compactTime? }`) for a job caption, a job falls back to its whole short wording and wait, then to the table’s colour if those do not fit; `shortName` optional for a shorter saved name, `fixed` optional, unset is movable, `linkId` optional, a party's id or null, `name` optional, the table's name for today, `groupName` optional, the merge's name for today, the same on every member), `canDrag` (property; true by default), `fitKey` (a change fits the view again), `copy` (property; `{ label, allergy }`, default "Tables" and "Allergy"), `reducedMotion` (property; unset reads `prefers-reduced-motion`); `swipeZones` (property; optional neighbours `{ previous, next }`, each with a name and its preview tables, default null); set `--wt-floor-map-filled-line` to change the field line around a coloured fill; parts: `table`, `shape`, `caption`, `name`, `name-probe`, `job`, `time`, `cue`, `allergy`, `ghost`, `drag-link`, `links` | `wt-table-tap` (`{ tableId }`), `wt-table-details` (`{ tableId }`), `wt-table-drag-end` (`{ tableId, x, y, targetId }`), `wt-floor-map-page` (`{ direction }`, −1 for previous or 1 for next. Prevent default when the caller pages) |

For a till question that blocks work on the page, set `modal` on `wt-step-sheet`. Its `wt-dialog`
handles the dimmed page and returns focus to the opener. Set `heading`, or supply visible text in
`slot="heading"` and name the dialog with `aria-label`. Set `focus-sheet` to start focus on the
sheet itself, as the till's discount questions do. The modal sheet uses `--wt-color-surface`
and `--wt-space-4` side padding for its content. Set `--wt-row-actions-sheet-inline-inset` to align
it over an order column. Swiping down from the handle, Back or the heading of a bottom sheet,
tapping the dimmed page and pressing Escape send `wt-step-sheet-dismiss`. The screen decides whether to close. The rows scroll independently.
The [till sheet guard](../../scripts/till-sheet-implementations.test.ts) counts literal legacy names
in application and package source. Code that builds the names or draws a copy using other names
escapes that check.

A `wt-row-actions` selection returns focus to its trigger before the action runs, so an action
that opens a dialog can take focus and return it there on close. An outside click keeps focus at
its destination. With slotted `role="menu"` content, the trigger has `aria-haspopup="menu"`;
opening focuses the checked enabled item, or the first enabled item. Up and Down wrap through
visible enabled items, Home and End reach the ends, and Tab closes the menu and moves on from its
trigger. Plain action disclosures keep their ordinary Tab order.

The language and theme pop-ups mark the checked option with a leading tick and separate each
choice with a `--wt-color-border` line. Action menus use dividers between groups of actions.

#### Menu sheets

`wt-row-actions` draws its bottom sheets through `wt-step-sheet`. To close a phone sheet, swipe down
from the handle or the `sheet-heading` heading, tap the dimmed area, or press Escape. The wide panel
keeps its anchor and has no grab handle.

Use `bottom-sheet` on `wt-row-actions` for the till's menu sheet.
At up to 480 px it rises from the bottom. Above that width it draws a rounded 420 px panel and
keeps the scrim. The panel opens above a visible trigger if it fits there, else below it if it
fits there. Set `opens-below` to try below first, as the unpaid bills strip does. A panel that fits neither side but fits the window moves over its trigger to the
window's margin on the side with more room, so it shows whole. Only a panel taller than the
window opens on the side with more room, capped to it, and scrolls its rows. The panel is not
seen until the frame after it opens, when the rows its page adds on opening have drawn and it has
been placed with them, so it never shows in one place and then jumps to another. Rows added after
that keep it above or below its trigger while they fit there; over the trigger, it keeps its top
edge while it fits the window from there. Once they do not fit, and the panel fits the window, it
is placed again by the same rule (`wt-step-sheet`'s anchored steps too), also when the panel had
already grown to fill its side. Rows never shrink to make room: a row keeps its height, and rows
that do not fit scroll. A `wt-step-sheet` opened
from a menu's panel, and the menu reopened from an open step (Back), keep the other panel's top
edge (its bottom edge when that panel was above the trigger), or else its other edge, while the
new one fits the window from there. A hidden trigger opens
the panel centred in its available pane. The breakpoint and width read the shared
`--wt-menu-sheet-panel-breakpoint` and `--wt-menu-sheet-panel-width` tokens.

The phone sheet and the wide panel both use `--wt-color-surface`. On a phone the sheet has
rounded top corners, square bottom corners and an upward `--wt-menu-sheet-shadow` over the
scrim. Its 40 × 5 px handle is `--wt-color-border`, centred `--wt-space-3` from the top.
When the sheet takes focus on opening it draws no outline. A row reached by keys draws its own.
Use `menuSheetBackStyles` for a Back button you put in the rows so it lines up with a step's Back.

Run the rows to both edges of the sheet. In the Floor's table details sheet, inset the
header, primary button and action rows by `--wt-space-4` (16 px) on both sides, as shown
in the Floor's table details drawing. Each menu choice and answer has a 1 px
`--wt-color-border` line underneath, including the last one. A `data-sheet-heading` labels a
section in small muted capitals. The wide panel leaves `--wt-space-4` above its first row. In a
panel without `sheet-heading`, the gap scrolls with the rows so they reach the rounded top edge.
A sheet opened from the Floor or Counter bottom bar joins its top edge with square bottom corners.
The bar supplies the space below the rows, so the sheet ends at its last divider. On a wide display,
the panel lines up with its trigger and scrolls inside the space above the bar.
At window heights up to 680 px it tightens vertical spacing so shorter windows can show
more of the panel when it opens. The edges of its rows fade where more content is out of view.
A sheet that reaches the bottom of the screen leaves `--wt-space-5` under its last row,
plus the phone's bottom safe area.
A sheet taller than the room scrolls only its rows: the grab handle and heading stay at its top
(`wt-row-actions.test.ts`, "a long menu sheet scrolls only its rows"). That space under the last
row belongs to the scrolling rows, so a long list runs to the sheet's edge until it reaches its
end; change it on the `rows` part, not the `sheet` part.
Set `sheet-heading` to show a title and name the dialog. A sheet without a heading takes
its name from `sheet-label`, or from the trigger's `label` when you omit it. Use `data-sheet-heading` on a direct child to label a
section. If the sheet needs to stop above a bottom bar, set `--wt-menu-sheet-bottom-offset`
to the distance from the bar's top to the bottom of the viewport, and add `dock-to-bar` to keep
the wide panel there too. The dimming stops at the bar. Pressing a visible bar button closes the sheet
and runs that button's action. Pressing the sheet's trigger again closes it. Opening a sheet of
plain actions focuses the first enabled control. Set `focus-sheet` to focus the dialog itself,
so the next Tab reaches its first action. Escape and Tab past either end close it and
return focus to its trigger.
A sheet with a slotted `role="menu"` follows the menu's selection and keyboard rules above.
A `wt-combobox` in a sheet goes inside an element marked `data-keep-open`: its list opens over
the sheet, and picking from it leaves the sheet open (`wt-row-actions.combobox.test.ts`). Without
the mark, a tap on the dropdown's trigger closes the sheet as any action does. A `wt-dialog` a pick
opens, such as a "Take it?" question, goes inside that same `data-keep-open` element: opened beside
the sheet it closes the sheet, and inside the sheet but outside the mark its own buttons do.

Use `<wt-menu-row action label="Guests" value="3" chevron></wt-menu-row>` for a
menu choice with a trailing count. Listen for its native `click`. Give a choice that opens a
screen `chevron`. In an anchored pop-up, add `divider` to draw a line. Use `disabled` to disable the action.
A label that wraps keeps `--wt-space-2` above and below its text; a one-line row stays at its
minimum height.
For a setting that provides its own control, give the row a `label` and put the control in
the default slot. The control keeps its own accessible name and sits at the trailing edge.
The existing unlabelled slot still wraps a menu option and its help badge.

When you supply a native button with its own role or checked state, include `actionChoiceStyles`
and give the button `data-row-choice`. Put a labelled `wt-menu-row` inside it, with `value`,
`chevron` or `check` as needed. The inner row supplies the spacing and trailing marks. The outer
button retains the action, its checked state and keyboard focus. A choice that takes no tap (`disabled` or
`aria-disabled="true"`) fades its content, not the line under it. One that is busy is
`aria-disabled="true"` and `aria-busy="true"`, with `busy` on its `wt-menu-row`: it keeps its label
and icon at full strength beside the spinner and keeps focus; its page ignores presses on it.
Set `--wt-menu-row-gap` to change the space between the label and trailing content. Style the
`trailing` part to keep a value together and the `check` part to paint its status mark.

Use `wt-dish-pick-row` for a dish that staff can tick. Give it a checkbox `name`, the dish
`label`, and the formatted `quantity` and `amount`. Leave `quantity` empty when there is no count
to show. The name and optional `description` use that space. Use the `details` slot for extra lines
under the name. Set `checked` for a whole-row pick or `indeterminate` for a partial pick.
Set `disabled` when the dish cannot be picked
and `display-only` when it needs no checkbox. The row covers the checkbox's tap area.
Pay's read-only list uses the `row` and `mark` parts to start each row with its quantity.
Listen for `wt-change` carrying `{ checked: boolean }`. For a part of one row, supply
`portion-label`, `portion-amount` and a stepper in the `stepper` slot. The `portion-amount` part
lets the parent mute the amount while it is being checked.

Use `wt-stepper variant="portion"` below a row where staff can choose a count out of `max`.
The outline is 36 px and the control reserves 44 px in the layout for its tap targets. Pass a translated
`formatCount(value, max)` for the label between the buttons.

A `wt-combobox` panel opens below its field when it fits. Otherwise it uses the side with more
room and scrolls its list within that room, leaving its field and search box visible. Filtering
keeps the search box's top while keeping an above panel's bottom above the field. Resizing places
an open panel again and keeps its active row visible.

The pure `popupPlacement` and `popupIndex` helpers in `packages/ui/src/popup-helpers.ts` share positioning
and keyboard indexing. A popup supplies its trigger and measured dimensions. The placement gives
it the side, room and, when supplied with inline bounds, its clamped horizontal position. Hosts
own focus and dismissal. Address
lookup keeps its suggestions in page flow and shares only Up/Down indexing; Home and End stay
with its text input.


`wt-floor-plan-canvas` draws a zone's floor plan on a scrolling grid, initially 12 px per square, that fills its
box and reaches at least 8 squares past the furthest table, and 8 squares right of and below the
furthest point any table's turn arrow would reach once that table is selected, so selecting a table or
clearing the selection never resizes the grid. Above and left of the plan it always
keeps a margin, drawn blank so the grid's lines start at the plan's own top and left edge, of
`√((--wt-space-5 / 2 + --wt-space-1 + --wt-tap-min)² + (--wt-tap-min / 2)²)` (the turn arrow's
furthest reach from the middle of a table's top side), rounded up to whole squares and enlarged
when zoomed out, so a selected table's handles stay inside the canvas's scrolling area
at x 0 and y 0, and selecting a table moves nothing. A turned table that arrives already poking past the top or left
edge gets extra squares on top of that margin, so it can be scrolled wholly into view. Each table is a button at its true
size and angle, so a small one is below `--wt-tap-min`; its name is drawn only when its shorter side
at the original scale is at least 28 px, and is always its accessible name, with ", Fixed" (`copy.fixed`) added for a fixed table. A
click on a table or on empty grid sends `wt-table-select`, and the parent decides by setting
`selected`. Dragging a table, or an arrow key on a focused one, sends `wt-table-move`
(`{ key, x, y }`) once, in whole squares; the grid grows while a table is dragged right or down.

**The top and left edge.** x and y never go below 0, and a turned table stops where its drawn
outline meets the plan's top or left edge: at the least whole x and y at which it does not poke
past it (`stepInside`, `packages/ui/src/floor-plan-geometry.ts`), so less than a square from the
edge, except at x 0 or y 0, where a table that is narrower turned than unturned keeps the gap its
turn leaves (an 8 × 4 turned 90° stops 2 squares from the left edge). A table that arrives already
poking past the edge is never taken further past it than it began.

On a touch screen or with a pen, tap a table to select it before dragging it. Dragging an
unselected table or empty grid pans the view. Two fingers zoom about their moving midpoint;
adding a second finger cancels a table edit before zooming. A mouse drags a table immediately.
The wheel pans, and Ctrl+wheel zooms about the pointer, from half to four times the original
12-pixel squares. Moving, resizing and turning still use the plan's grid coordinates at every
zoom. Zooming out preserves the turn handle's `--wt-tap-min` target, its symbol, the resize handles'
token sizes and a one-pixel grid stroke on screen; zooming in enlarges them with the plan. A mouse can also drag empty grid to pan;
its release click clears the selection. These gestures share `Gestures` with `wt-floor-map`.

The selected table's handles sit in a frame with its box and turn, so they turn with it. The turn
arrow (`rotate-handle`, named by `copy.rotate`) is a bare `--wt-color-text` icon in a
`--wt-tap-min` square, centred above the table's own top side with its near edge
`--wt-space-5 / 2 + --wt-space-1` from that side, clear of the round hit areas on it, with a focus
ring on `:focus-visible`. Dragging it round the table's centre turns
the table by as much as the pointer went round, and ArrowRight or ArrowLeft on it turns it; each
sends `wt-table-rotate` (`{ key, rotation, x, y }`) in 15° steps, x and y being where the table is
after the turn. A turn that would make the table poke past the plan's top or left edge steps it
right and down by what poked out, by the same rule as a move, live while the arrow is dragged, and
nothing else moves. Each drag works from where the table was when it was pressed, so turning back
within one drag puts the table back; each key press works from where the last one left it, so
turning a table at the edge round by key walks it away from the edge.

Every selected table shows a corner (`resize-corner`, a filled `--wt-color-primary` square
`--wt-space-3` across) on each of its own four corners, and a side dot (`resize-dot`,
`--wt-space-3` across, a `--wt-color-primary` border on `--wt-color-surface`, filled
`--wt-color-primary` while dragged) at the midpoint of each of its own sides at least 4 squares
long, judged from the placement the parent set, never the drag's draft: the canvas does not change
that placement during a drag, so a drag alone never makes a dot vanish under the pointer. A 2 × 2
shows its four corners and no dots.
Each is pressed through a `--wt-space-5` round area centred on it (`resize-handle` for a dot,
`resize-corner-handle` for a corner) drawn under the table's button: where they overlap the table
takes the press, so a selected table of any size can still be dragged, and a dot or corner is
grabbed outside the table; where a corner's area overlaps a dot's, the corner takes the press. The
dots and corners are pointer only, hidden from assistive technology and not tab stops. Dragging a
dot moves that side and keeps the opposite side's midpoint's x and y each within half a square of
where it is drawn (`resizeFrom`, `packages/ui/src/floor-plan-geometry.ts`); dragging a corner moves
the two sides that meet there, each by how far the pointer went along that side's own outward
direction, and keeps the opposite corner's x and y each within half a square (`resizeFromCorner`).
Width and height stay 1–99. Where keeping that point would put the table past the plan's top or
left edge, or x or y below 0, the table steps right or down by the fewest whole squares that keep
it inside, or no further past the edge than it began; a growth whose exact placement would cross
the edge, or go further past it than the table began, stops at the largest that would not, and a
shrink is always taken. So at the edge a growth
and its reverse need not put the table back. The release sends one `wt-table-resize`
(`{ key, x, y, width, height }`) if the box changed. Shift
with an arrow key on the focused selected table does the same from the keyboard, a square a press:
Shift+ArrowRight and Shift+ArrowLeft move its own right side out and in, Shift+ArrowDown and
Shift+ArrowUp its own bottom side; on a table that is not selected they do nothing. No key moves
the top or left side or a corner. The selected
table's button is described by `copy.keys`, and after each keyboard resize a polite status region
says `copy.size`. A size badge (`size-badge`, `{width} × {height}` in squares, the `.icon-tooltip`
look) shows centred under the table's drawn box, past its bottom handles and, where a turn points the turn
arrow lower than those, past the arrow, while a dot or corner is dragged, and after a keyboard resize until the table loses focus.

A table with `refused` set has a 2 px `--wt-color-danger` outline and that text below it in the
same colour, centred but kept inside the grid, past a selected table's bottom handles and turn arrow
as the size badge is, and below the size badge while that shows. The text is a sibling of the button, so a round table does not clip
it, and is the button's accessible description, before `copy.keys` on the selected table.
`bottomInset` (px) is how much of the canvas's bottom its parent draws over; the grid is drawn that
much taller, so every table can be scrolled above it. `reveal(key)` scrolls the canvas, never the
page, so that table, with its turn arrow and reason, sits above `bottomInset` and inside the window's
height. The floor-plan editor sets `bottomInset` to how far its phone sheet reaches over the canvas,
and calls `reveal` when the selection changes or the sheet opens, and again whenever the sheet's
height changes, until the person's next press or wheel (the page under the modal cannot scroll).
`showTables()` scrolls a canvas where no table shows whole to the plan's tables, as far as they
fit, keeping the plan's top left corner, yet far enough to show whole the table fewest squares
across plus down from that corner if it fits with its margin; the editor calls it each time it
loads a layout.

`wt-sheet` is a bar with a top border on the surface colour, whose toggle (at least `--wt-tap-min`
tall, with `aria-expanded` and `aria-controls` naming the body) shows `heading`. Pressing it flips
`expanded` and sends `wt-sheet-toggle`. Collapsed, the body is hidden; expanded, it scrolls within
`60dvh`. Where it docks is its parent's choice; the floor-plan editor docks it at the bottom of its
canvas box below 600 px of the modal's own width, and caps its open height so a selected table can
still be lifted above it. The heading is the toggle's accessible name, so `heading` must be
set. The consuming app registers the `chevron-down` icon.

On the till's floor screen, the map box follows the cropped zone's aspect ratio, capped in height
so the surrounding controls and Unplaced tray have room. In phone-sized windows, its minimum
height is one tap target with padding for the focus ring. The cap stays at least six tap heights
on short windows, where the page can scroll (owner, 2026-10-10, A472). Bill requested
chips share the map's purple tokens. On the list card and the unplaced table's token, a table holding dishes shows a quiet chip with a pause icon, “Held 2”, which counts down, “Held 2 · fire in 4 min”, once its reminder has a time; when that time comes the filled amber “Time to fire” chip, with a play icon, takes its place. On the map, when that is its most urgent state, the same table is drawn in the calm fill with the pause icon and its minutes left (“4′”), or “Held 2” before the reminder has a time. Take the order and Check the table use amber chips with minutes from the time each warning became due. Staff who can take orders get Snooze 5 min on the list card, in the table details and under the order heading. A card with a Snooze button uses a separate cover button for opening the table. The floor ranks table states in `PRECEDENCE` (`tableStates`, `apps/till/src/state/table-precedence.ts`); the map, marks for other zones in the chooser and above the bar and the order screen's status band follow that order too (`apps/till/src/state/floor-look.ts`), and the table details sheet's chips are sorted into it by `byPrecedence` (`apps/till/src/state/table-precedence.ts`, called from `apps/till/src/widgets/table-details-sheet.ts`). On the list card the most urgent state that draws an outline decides it — Forgotten red, pulsing fast; Overdue red and Time to fire amber, pulsing slowly, all thick; Waiting a thin steady amber, kept under a state that draws none — and every mark is listed in that order, “N to serve” last. Under reduced motion nothing moves and Forgotten's left edge turns wide and red. A seated table that needs nothing, or only waits on a held course, has a soft left edge, `--wt-color-table-calm-edge`; the first also says “✓ Nothing needed”. Reserved is pale amber on the card and the token. The unplaced token rings by its own timing band and due reminder only. `@waitron/ui`'s `floor-chips.ts` registers the `floor-*` icons the chips, the badges, the map's cues and the zone chooser draw. The table status band shows the map’s warning, danger, bill or ready colour in a tint, with the
leading job’s icon and words. Take the order and Check the table each carry their own Snooze button
when the profile can take orders. When another job leads, the table warning gets a separate amber
strip beneath it. A single-table details
heading says "Table 9" / "Mesa 9", or the table's name for today with "Saved as {saved name}" /
"Guardada como …" beneath it; a named group's heading is its name, with the tapped table's saved name beneath it; a list-view card shows today's name with the saved name small after
it. On Floor, hold a table on Map or List and release to open its bottom sheet. The sheet shows
the table summary with the swatch aligned to the name and a separate status band below the
summary. Both table menus put their inset action rows on a raised card. When Snooze is available, the sheet itself takes
focus as it opens. The Floor action group lines up with the main button, which opens the order, seats a party, marks the table
cleared or marks it moved. Below **Open the order**, profiles that take orders can edit allergies,
guest count and party name, move the party, or finish the table. These choices open the Order
panels. **Bill requested** uses a switch in the sheet and saves on Floor. When the sheet offers no
switch, the chip still shows a saved request. The sheet shares Order’s
menu rows and puts the outlined **Finish table** button after the layout choices.
Escape or a tap outside closes the sheet and returns focus to the
table while its button is still on the page. The Name row for a free table opens the Rename
window (`apps/till/src/widgets/today-name-dialog.ts`), which names a table, or its group when it is
in one, for today. Clear the field to inherit the normal name ("Bar+Window"). The inherited name is
shortened where it does not fit to as many whole table names as fit, then "+…"; when not even the first
name and "+…" fit, to as much of the first name as fits, then "…" (`apps/till/src/widgets/fit-placeholder.ts`), and
a name in use or too long is refused under the field, and any other refusal at the window's foot, with the
window kept open and what was typed kept — or on the floor when, by the time the answer arrives, the table
no longer offers Rename or is in a different group.

The floor screen uses today's plan for every zone's map. Its Unplaced tray uses a
`wt-table-token` with the table's shown name and seat count (`#trayItem`, `apps/till/src/screens/till-floor-screen.ts`).
The floor screen hands the map each table's `fixed` and, for a party
at two or more groups, its `linkId`, so a fixed stool being dragged leaves a copy, with a line to
the table marked as its drop target, and a party's tables are joined by a line. `canDrag` and the details sheet's
actions follow `canChangeToday` (the profile's take-orders): without it nothing on the map moves,
a free table cannot be seated, the sheet offers no changes for today and the zone menu holds no change.
For staff who can change today's layout, the zone chooser offers **{zone} layout** when the room
has today's plan or its department has a floor plan set (`hasPlan`). The layer offers Add a spare
table, Taken off today, and Back to the … plan if today's plan has a name. Each choice opens a `wt-dialog`. The two lists use the names
shown on today's map and sort their tables in number order. The reset asks before changing the layout.

List and Map use the device's per-zone view memory (`apps/till/src/state/floor-view-memory.ts`).
A zone uses Map if it has a placed table, or List if it has none, until someone picks a view.
**All zones** shows the ready jobs for the rooms this device shows. A till also has its station
summary while a single room is open. The floor's countdown refreshes the job cues, and the shell
measures its bottom controls so the sheets and the Sent toast clear the bar.

On the Order screen, while rows are ticked, the selection foot (the bin, Move and Send these;
`[data-selection-foot]`, `apps/till/src/widgets/selection-foot.ts`) takes the foot's place in the
order's dock (below); narrow, the dock, not the foot, is sticky; side by side it is the order column's foot. While a round is being sent the order's wrapper,
`[data-round-controls]`, stays `inert` and the fade is drawn on each of its parts, since a
`display: contents` element paints nothing; the selection foot's buttons are disabled and faded.
The screen's `:host` is `isolation: isolate`, as the Floor's is, so the dock's `z-index: 1` never
draws it over an overlay the shell lays over the screen. Guards: in
`apps/till/src/screens/till-table-order-screen.action-bar.test.ts`, the "keeps the foot's Send on
screen" cases, "shuts and fades the menu and the order, the selection foot included, while a round is being
sent", "on a phone, the selection foot is shut and faded while a round is being sent", "is drawn
under an overlay" and "a newly added line is not hidden behind the selection foot";
weaker than the paragraph: they put the screen in stand-ins for the shell's scroll area, not the
real `till-shell`, the "keeps the foot's Send on screen" cases measure that Send only, and the fade
cases read computed opacity, not what is painted, on the menu, the order's lines and the
selection foot's buttons only, and the "newly added line" cases cover a line added after the selection foot is drawn,
not a line revealed as the screen first draws.

**The order foot (till redesign 9a).** At every width, on tills and handhelds alike, the order ends in
one box, `[data-order-dock]`. In ordinary table service, holding a new row, or ticking its box from the keyboard,
starts selecting, and the selection foot takes the foot's place. The set-menu Bill view does not select.
After a new dish is removed, the Undo bar (`wt-toast variant="bar"`, `apps/till/src/screens/draft-undo.ts`)
opens first in the dock, `--wt-space-3` in from each side and `--wt-space-2` + half `--wt-space-1`
above what follows, and counts in the dock's measured height; while a new dish is dragged,
`till-drag-bin` takes the place of the quiet sentence and the foot.
It takes one row of 44 px buttons at every width, leaving room for the order. The dock ends with
the sentence a quiet Pay shows and the foot
(`renderOrderFoot`, `apps/till/src/widgets/order-foot.ts`, drawn in the screen's own shadow root as a
`wt-foot-button-bar layout="row"`):
**Menu** (outlined, an up chevron before the word; narrow only), **Pay** with the bill's amount
(the amount tabular at medium weight, 8 px (`--wt-space-2`) after the word as the frames draw it;
always outlined; absent where the bill is not paid on
the sheet; while set menus or discounts could reprice the unsent dishes and the box has not
priced them (as the menu's Order button leaves out its rise), Pay shows its word alone, keeping the amount's room
(the room matches while the till's figure and the box's have as many digits: in one browser
measurement on a Mac, the box's €99.90 after the till's €100.20 narrowed Pay by about 10 px,
moving Send with it), the bill switcher its bill's name alone, and the ⋮ heading, To pay and
Still to pay at this table show no amount; a refused price read is asked once more 3 seconds later, or once a read still out
then is refused, and again when Pay is pressed while no amount is in and none is being asked; Pay
still opens as it would), and **Send** with the count of dishes it sends, filling the rest, outlined, disabled
and reading "Send" with nothing to send. Narrow, as the frames draw it, the foot pads 10 12 22 and its
buttons' text is `(--wt-font-size-md + --wt-font-size-lg) / 2` (16 px), Menu padded 14 each side; the
three stay on one row (`--wt-foot-actions-wrap: nowrap`), and a font or translation too wide for it
breaks Pay's or Send's label between its words inside the button. Narrow, the box is `position: sticky` with `bottom: 0` and
`margin-block-start: auto`, so it sits at the window's foot under a short order too
(`apps/till/src/screens/table-order-layout.ts`). It runs to the window's bottom and, narrow, to both
sides: the shell's box holding the screen (`main.body`, or the drill box on a till) reaches over the
page's padding while it holds the table order (`data-order-edge`, `apps/till/src/widgets/shell-edge.ts`) and
sets `--wt-screen-edge`, which the screen pads itself back by; the dock reaches out again by that
and the screen's own inline padding (`--order-end-reach`), and its quiet sentence stays inside
them. Narrow, it is a child of the screen, not of the
order pane, since a sticky box cannot rise above its parent's top, and it is hidden on Menu. Side by
side it is the order column's foot, under the order pane (next paragraph). The rest of the pay section (bill choices, the
part-payment amounts, Still to pay at this table while a second bill owes) stays in the flow above
it. For a person without `payment.take` the screen draws no Pay and no pay section, except that a
payment still waiting for its answer shows with its warning but without Confirm payment; otherwise
it shows Pay's amount read-only as a "To pay" row of its own (`[data-order-amount]`) just above
Still to pay at this table. The screen measures the box into `--order-dock-size`, which the basket's lines and the action
panel keep clear (`scroll-margin-block-end`; 0 side by side, where the dock is not over the order),
measuring it again just before the basket scrolls a dish just added into view, because that add may
have just changed the dock (`reveal-added`), and also reports it to the app as
`order-dock-resized` (0 when the box goes or the screen leaves). The app writes that into its own
`--wt-order-dock-height`, kept apart from the floor's `--wt-floor-controls-height`, and the bottom
messages (`.submitted-toast`: Served, Undo and the rest) sit `--wt-space-2` above the larger of the
two (`apps/till/src/widgets/floor-bar.ts`); since the dock ends at the window's bottom, that is
`--wt-space-2` above the dock. Guards: `till-table-order-screen.order-foot.test.ts`,
`till-table-order-screen.bill-discounts.test.ts` and `apps/till/src/state/table-draft-preview.test.ts`
(Pay's missing amount; the bill switcher, its chevron and ⋮ staying put meanwhile and when a
figure of more digits arrives; and the price read asked again), and
`apps/till/src/till-app-order-dock-messages.test.ts`, weaker than the paragraph: the screen
cases use a stand-in for the shell's scroll area; the app cases lay the page out as `index.html`
does, and check the messages at 390 × 844, 844 × 390, 800 × 1280, 1024 × 768 and 1280 × 800, and, at
390 × 844 with the Undo bar up, that Undo takes its taps and the Served message sits above the bar,
that back on the floor the floor's message sits where it did before the order opened, and the
dock's edges at four of those sizes while selecting, beside the menu with Send these ending where the
column's content does, Cancel in reach at the end of the order and Back after Cancel; the "on a
phone held upright" cases check the foot's one row at
390 × 844 with Pay at 59.00 and three dishes to send, that Pay's word and amount stand 8 px apart,
and that the bin, Move and Send these share one row at frame bi's 52 px, in English and Spanish
in `PHONE_FONT`, and in Spanish with the buttons' letters spaced 0.15 em wider; the "on a handheld turned sideways" cases
check the selection foot's one row at 844 × 390 and, with the order at its top, that the column's
head is the order pane's first part (not drawn while selecting, when the pane starts under the
selecting header), that a closed sent row's height fits between the head's bottom and the dock,
and that the pane is at least 150 px tall, room for an opened sent dish once the head has scrolled
away, with and without a new dish, in English and Spanish in
`PHONE_FONT`, the room above the dock on a narrow 700 × 390 screen, and the one row again in
Spanish with the buttons' letters spaced 0.4 em wider; the
"last dish scrolls clear" cases check that an order of one dish can be scrolled until its row
stands whole above the dock, below the top bar or, side by side, the pane's top, at 844 × 390 with
one unsent dish and with one sent dish in English and Spanish, and with one unsent dish at
390 × 844, 800 × 1280 and 1280 × 800; the "dish just added" cases check that,
with no scrolling, the row of a dish just added ends at or above the dock's top, on an empty table
at 844 × 390 and 390 × 844 in English and Spanish, in Spanish with sixteen sent dishes above and
the order scrolled to its top (where the dish's entry must also end within a pixel of the dock's
top at 390 × 844, and `--wt-space-2` above it at 844 × 390, where the order scrolls in its own
column, so the list moved no further than it needed to), and in English after a first new dish
has been ticked and selecting is on, and a set-menu dish added at 844 × 390 in
`apps/till/src/till-app-set-menus.test.ts`; each adds from a task of its own, as a tap does (at
390 × 844 an empty table's row fits without the scroll).

**Pay and send (till redesign 9e).** When the till offers payment for a new round in a pay-first
zone, the foot shows **Pay and send**. It fills the order column side by side and the space beside
**Menu** on a narrow screen.
Ticking a new dish replaces those buttons with a bin for the ticked dishes. The order has no draft
bar. The pay-first case in `till-table-order-screen.order-foot.test.ts` checks the narrow foot and
the whole round passed to Pay.

**The table order side by side (till redesign 12a).** At a window width of 800 CSS px or more
(`POS_WIDE`), the table screen has two columns
(`.screen.columns`, `apps/till/src/screens/order-columns.ts`): the menu, taking the rest, and the
order column, 420 px wide, or 400 px when the window is upright (`--order-column-width`). The order
column starts with the 56 px order bar, flush with the top edge. Back returns to Floor or, if the
order opened from Counter, to Counter. The table name opens its menu, with guests and party name
on the line below. The status band sits across the order column below the bar when the table
needs attention. The same band appears on phones. The bill box fills its row up to ⋮.
On phones, the bill row and the order body line up with the warning strip's content, inset by
`--wt-space-2` from the strip's sides. The draft rows can use that space when they need it to
keep their drag grip.
A kitchen printing problem (`[data-print-problem]`) and a recorded allergy sit under the bill line,
above a 1 px `--wt-color-border` divider. The allergy's words scroll in their own box past twice
`--wt-tap-min`. Change stays beside them, so longer notes leave room for the rows and dock.
`AllergyTabStop` makes the box a tab stop while it scrolls. A printing problem stays in view on a tall
window because the kitchen may be missing the ticket. The dining choice and bill notice
(`[data-bill-gone]`) scroll with the dishes. The order shows the allergy line only when someone
has recorded an allergy. Open **Allergies** from the table name to record an answer or edit it.
Change can take focus back after the window crosses 800 px.
The menu and order pane scroll independently. The bar and dock stay in place from the first row to
the last. The wide status notice sits above the dock, at the trailing edge so the dish checkboxes
stay in reach. On a narrow phone the status notice opens below allergy Change. The order column
reaches through the page’s padding to the window’s right and bottom edges.
The foot's buttons are 56 px tall (`--wt-field-height`) with `--wt-space-3` under them, where narrow they are
52. An opened or newly added row stops `--wt-space-2` above the pane's bottom. In ordinary table
service the selection foot offers the bin, Move and Send these while a new row is ticked; it takes
the foot's place, so the pane still reaches down to it. A ticked row any part of which showed in the
pane, and which the arriving selection foot would cover, is brought back `--wt-space-2` above it
(`TickedRowKept`). With help on and a new dish on the order, Send's help badge hangs on the top
trailing corner of the foot's Send, inside the window's or column's end; the selection foot has
none. When the selection foot goes while one of its buttons has focus, focus goes to `#draft-title`
(`SelectionFootFocus`). An ordinary table draws no heading or rule above its first course:
`#draft-title` stays, visually hidden at the first course's top, to name the pane and take focus;
a pay-first table draws it as **New · Not sent** with its rule. With nothing sent,
`[data-sent-orders]` draws nothing and leaves no gap. A table opened side by
side starts with `#draft-title` at the top of the pane when every new row fits under it.
If the pane reaches the end first, it stops there with every new row visible, unless that leaves a
sent course's top no more than a row's height above the pane: then it stops at that course's top, so
its rows show under their heading and at most a row's height of new rows goes under the dock. When the rows do not
all fit under the heading, it shows the row of the dish added last `--wt-space-2` above the dock
(`OrderOpeningPlace`; once, within two seconds of the order first being drawn side by side, and
not after the order was scrolled or touched): the line the store
last added or grew, or, when the store holds no such line, the order's last line. The New order draws its
rows by course and then by name, so that row need not be its last. With no new row it opens at the
order's top, or, under 500 px tall, on the last sent row a small space above the dock (watcher,
2026-11-30 20:04). While the table's first read is out, the loading screen draws the order column at
the same `--order-column-width`, with the same 1 px divider, so the column's edge stays put when
the order arrives. In a window under 500 px tall, or while the keyboard leaves the rows too little
room (`KeyboardBand`, below), the table's warning band, bill controls, printing problem and any
recorded allergy are the first part of the order pane and scroll with the rows. The allergy's words
are shown in full there. `ShortWindow` reopens a bill menu or restores focus when its controls move
between the top of the column and the scroll area. `.layout` and
`.ordering` draw no box of their own, so the menu and the order stay the same elements when the
width crosses. The Counter (till redesign 12c) uses the same 800 px window width
and shares the order column (`orderColumnShared`): its width, its reach to the window's right edge,
the 56 px Pay and Send with 16 px words and `KeyboardBand`; it keeps its own cells. Its column ends
at the top of the bottom bar the shell draws under the Counter, and the venue's logo, when one is
set, is drawn above the Counter. While the keyboard leaves less than 480 px showing
(`COVER_HEIGHT` in `order-columns.ts`), its held grid starts at the shell's top, over the logo,
unless something else in the shell, such as a staff notice, is drawn above the Counter: the grid is
then held under it, as the table order's is. What the app draws above the shell, such as the mode
line, is never covered. Its head under `KeyboardBand` is the ticket's bar and the total's own line,
which scroll with the rows while the keyboard leaves them too little room (guard:
`till-counter-screen.wide.test.ts`, weaker than the sentence: it mounts the real `till-shell` on a
till with a counter zone, as the app does, and checks focus through a resize, the menu's room at
800 px, the column's width and right edge and its foot ending at the bar's top with Pay taking a
tap at 1280 × 800, 844 × 390 and 800 × 1280; of `KeyboardBand` it checks, at 1280 × 640 with no
logo and under the logo, Pay and Send above the keyboard and the dish added shown whole; under the
logo, the grid at the shell's top with a tap on the logo's header missing it at 479 px showing, and
under that header with the tap hitting it at 480; and, with 256 px showing, a tap hitting a staff
notice in the shell and a line put above the shell as the app puts its mode line, each above the
grid, and a notice arriving while the keyboard is up moving the grid under it, tappable, then,
once removed, the grid back at the shell's top, with the logo's header not hit). Guards:
`till-table-order-screen.wide.test.ts`, weaker than the paragraph: it mounts the real
`till-shell`, and checks the column's width and edges
at 1280 × 800 and 800 × 1280, menu scroll through a resize, the bar staying in place with the
order scrolled, the bar and bill line at 1280 × 800 in English and Spanish (with the line under them, at most 126 px,
against frame m's about 122), the printing problem pinned under the bill line across the column and
the line under the head, what stays and what scrolls with the rows, the gap under an opened last row at 1280 × 800 and 844 × 390 and under an added
dish at 1280 × 800 and 800 × 1280 (and at 844 × 390, with a row ticked and without), the selection foot
absent with no row ticked and brought in and taken away by a tick at 1280 × 800 and 844 × 390,
the newest row ticked at opening, and a row the pane's foot clips by 4 px ticked with a real click,
kept above the arriving selection foot, focus kept when the selection foot goes, `#draft-title` at the pane's
top with every new row whole when they fit, at 1280 × 800 and 844 × 390 in English and Spanish,
and, under fourteen sent rows at the same two sizes, the line the
store grew last shown at opening though it is neither the order's last line nor its last row, and
the order's last line shown at opening, though the New order draws it first, when the store holds
no line it added, an order of sent rows alone opening at its top at 1280 × 800 and on its last
sent row at 844 × 390, a long allergy note at 844 × 500 and 1280 × 800 keeping Change, a row's
room and Pay and Send in view with its last words a scroll away and its box a tab stop only while
it scrolls, a long note at 844 × 390 drawn whole with a real wheel over it scrolling the order, an
opening whose wait is let go after a table switch, a bill switch, the screen's removal or the time
limit writing nothing, a screen with no width when its order arrives placing it once shown, a newly
added dish staying whole above the dock at 1280 × 800 when the bill gains set menus, the loading
screen's order column's width, divider and far edge at 1280 × 800 and 800 × 1280 and its left
edge matching the loaded column's, the foot's button
heights at 1280 × 800 and 390 × 844, a tap on Pay and Send at 1280 × 800, 800 × 1280 and
844 × 390, a real mouse wheel over the bill controls at 844 × 390 moving those controls with the rows, and
focus on the table's name kept as the window's height crosses 500 px; the table menu kept open as a
390 × 844 window turns to 844 × 390 is checked in `till-table-order-screen.table-menu.test.ts`, and
the badge on Send with nothing ticked, gone while a tick has started selecting and back on Send after
Cancel, at 1280 px with the screen mounted alone, in `till-table-order-screen.help.test.ts`.

**The table order above the keyboard (till redesign 12b).** While a
device's own keyboard is up, `watchKeyboardInsets` sends a `wt-keyboard` event on `window` with the
insets, and the side-by-side grid (`KeyboardBand` in `order-columns.ts`) is held with
`position: fixed` to the part of the window the keyboard leaves, below a staff notice the shell
draws above the order, measured again when the notice comes or goes. A field inside the held grid goes to the top of its own
column as the keyboard opens and is kept in view within it as the keyboard changes height; the page
does not scroll. While the grid is held, the order shows the row of the dish added last (the
opening's choice; with no new dish, the lowest sent row) whole `--wt-space-2` above the dock, as the
keyboard comes and after each dish added. Where the room under the order's top bar and its head
(the table's warning band, the bill controls, a printing problem and a recorded allergy) cannot hold the row whole, the head is
drawn inside the order's pane and scrolls with the rows while the bar stays, as under 500 px tall,
so the row shows whole; elsewhere the head stays fixed under the bar. This is decided again as the keyboard comes or changes height, after each
dish added, when the screen's own box changes size (the window, or a staff notice coming or going)
and when the row leaves the order, measuring the head as
a fixed head would draw it, even while it is in the pane. Where the pane
can hold the row but not the space under it, or not even the row, the row shows from its top. When the
keyboard goes the grid returns to where it was, the head is fixed again (under 500 px tall it stays
in the pane), and the menu's scroll goes back to where it was before the keyboard came, even when
the person scrolled it meanwhile, if the same menu, section and set menu are still open: words
typed in the search do not change that (watcher, 2026-12-01). Guards: the keyboard cases in
`till-table-order-screen.wide.test.ts` and the `wt-keyboard` cases in `keyboard-inset.test.ts`,
weaker than the paragraph: a fake visible area stands in for the keyboard, in headless Chromium,
and the field cases check which scroll is asked for, not where the field lands in its column. The
head's place is checked at 240 and 220 px showing, where it moves into the pane, and at 280, where
it stays fixed under the bar, with room for the row but not its space, with a row taller than the room, with a long allergy note as
the keyboard lowers to leave room under the fixed head, with that note shortened while the head is
in the pane and the keyboard then lowering to leave room under the shorter fixed head, with the
keyboard lowering to leave room under the head as drawn in the pane but not under the taller fixed
head, as the window shrinks from 640 to 600 px,
when the new rows are cleared and a sent row that fits takes over, and at 844 × 390 as the keyboard
goes; focus on the bill's menu, and that menu kept open, are checked as the keyboard goes at
1280 × 640 and the head leaves the pane. A staff notice is checked in view above the columns at
256 px showing, with the dish added last whole and the head in the pane, and with a 330 px keyboard
upright, before the keyboard comes and coming and going while it is up. Not checked: the window growing back while the keyboard is
up, one row removed rather than all cleared, and the head growing while it is in the pane. The last
row growing in place, as with a note or a quantity, is neither checked nor decided again: those
edits change the same row of the order, which is neither a dish added nor the row leaving. The menu
is checked going back to its top after a search, a mouse wheel and a swipe, and to 120 px down
after a search, and staying where it was moved when another menu or a section was opened; not when
a set menu was opened.

**Table screen below the width: the rising menu, its Order foot and tile numbers (A797 slice 10).**
Below a window width of 800 CSS px, the table screen's `view` state chooses Menu or Order. On Menu, browsing rises as a
sheet over the order (`[data-menu-sheet]`, a rising `wt-full-screen-panel` from
`apps/till/src/screens/table-menu-sheet.ts`), below the till's top bar; on Order the sheet is
hidden, never removed. Side by side the same element is laid out as a plain column, so the menu
inside keeps its state when the width crosses. Both use the sheet surface. The sheet reaches the screen's left, right and
bottom edges: the shell's drill box extends over the page's padding (`--wt-page-padding`) and pads
its content back, and an embedded screen's sheet reaches past the region by that padding. The
menu uses the shared sheet radius, upward shadow and handle, with `--wt-color-surface` as its ground.
Its header and menu keep `--wt-space-3` each side, the tiles reaching that line and a tile's count
hanging into the margin; Last added's strip and the foot's bar run edge to edge. Between
the top bar and the sheet, a strip of the order behind shows under `--wt-color-scrim`
(`[data-menu-sheet-scrim]`). While the sheet is up it draws the printing problem and the bill
notice (`[data-print-problem]`, `[data-bill-gone]`) in its header, in place of the covered screen
head. The printing problem is one row at every width, on `--wt-color-notice-warning-tint` in
`--wt-color-notice-text` (`--wt-color-notice-info-tint` once every ticket has been sent to print
again), rounded in the menu sheet's header and elsewhere a band with a bottom border. Its words
wrap within their own column and **Reprint** stays at the row's end. The side-by-side header shows
the service and zone, and shows receipt-printer status when it is unknown, unconfigured or
unavailable. Of those status lines, the narrow menu header shows only a closed zone
(`[data-zone-closed]`), muted at `--wt-font-size-sm`, because it stops ordering and the sheet shows
it nowhere else. A closed department shows as the menu box's "No menu on" and its panel's Now
"Closed". The menu box (`till-menu-switcher`) is a `wt-row-actions` with
`opens-below`, `stays-below`, `starts-at-top` and `fit-trigger`, styled as the bill box (`apps/till/src/widgets/dropdown-box-styles.ts`):
44 px, outlined, on the surface, the menu's name bold and `dropdownBoxChevron` (`wt-icon`'s
`dropdown-chevron`, 12 wide in a 20 square, which the bill box ends in too), at every width, drawn
for one menu too and reading "No menu on" when none can be ordered from. Open, it takes a
`--wt-color-primary` ring and its chevron turns up; its panel hangs `--wt-space-1` under it at its
width, with Now and Next (a `<dl>`) above the menus on now as `menuitemradio` rows, each with "For
guests" or "For staff" when there are two or more; the chosen row's tick is `choice-check` at
`lg`. The panel opens only downwards: with too little room under the box for Now, Next and two
menus, opening first scrolls the nearest box that can scroll so the box nears its top. Scrolling
anything that holds the box closes the panel.
On a phone, while the panel is open, `[data-menu-cover]` (`apps/till/src/widgets/menu-cover.ts`), a
sibling of the sheet rather than its child so the rising sheet's translate cannot move it, veils the
sheet (the light veil above, not the scrim) from 6 px under the box to its foot; the box and its panel
stay unveiled, and a tap on the cover only closes the
panel. A wheel turned over the cover closes the panel and scrolls the nearest scrolling box
between the menu box and the menu area (the sheet's body, or a table's menu column beside the
order), or the Counter's menu cell (`[data-menu-scroll]`), which scrolls the menu around it. Where
there is such a box, a finger or pen swiped on the cover by more than 10 px closes the panel and
scrolls that box as far as the finger moves, and a touch that moves less is a tap. Beside the order on a table, and on the Counter at till width, the same cover veils only the menu column
(`[data-menu-area]`, which the phone's sheet also carries), from 6 px under the box down to the foot
of what the window shows of the nearest box around the column that clips it
(`data-menu-cover-to-foot`), whatever the column's own height: the Counter's column is only as tall
as its tiles, inside a menu cell that scrolls, while a table's runs the screen's full height. Beside the order on a table, and on the Counter at till width, two clear
layers sit under the cover, `[data-menu-clear]` over the
screen and `[data-menu-clear-outside]` fixed over the window, so the first tap on Pay, on a table's top bar, on the shell's notices or on the Counter's shell header only closes the panel. A wheel or a swipe over `[data-menu-clear]`, such as over a
table's order or the Counter's basket, closes the panel and scrolls the nearest scrolling box under
it, as the cover does the menu. Guards: `widgets/menu-switcher.test.ts`,
`widgets/menu-switcher.a11y.test.ts`, `state/menu-period.test.ts`, and the "menu box's panel and
cover in the sheet" cases in `screens/till-table-order-screen.menu-sheet.test.ts`, and
`screens/till-table-order-screen.menu-cover.a11y.test.ts`, the "menu box's cover on a till" cases in
`screens/till-table-order-screen.action-panel-layout.test.ts`, the "Counter's menu cover" cases in
`screens/till-counter-screen.test.ts` and `screens/till-counter-screen.a11y.test.ts`. The till's menu search field fills with `--wt-color-surface`
rather than the outlined `wt-input`'s page colour. Last added's label and name sit together in a
44 px tap area, the name at `--wt-font-size-lg` bold, and the foot's bar pads 10 12 22 so Order
spans it. Side by side, neither a table nor the Counter draws Last added or a bar under the menu. Showing Order scrolls the New order's last row clear of the dock stuck at the foot, as far as the
order's top can rise to just under the top bar with Back. Side by side, the period
line pads `--wt-space-3` above and below, its paragraph takes no block margins (so a wrapped line's
rows stay `--wt-space-2` apart), and `--wt-space-2` more separates it from the menu box. A weighed dish's
row sits just above its keypad, so the keypad's top falls between rows. On a phone too short for
that row and the whole keypad, the keypad is shortened to keep the row whole, and scrolls within
itself. No Menu / Order switch is drawn: Order's foot holds **Menu**, which raises the sheet, and
the sheet's foot leads back to Order. The sheet's foot holds Last added above an Order
button (`[data-menu-foot]`) that reads "Order" alone while the New order is empty and otherwise adds
`table.menu_foot_new`, such as **Order 4 new · +€16.50**: the item count, and how much the bill's
total rises with the New order (`newOrderRise`). It shows the count alone
(`table.menu_foot_count`) when the total does not rise, and, at a table whose menus include set
menus or on a bill holding a discount, until the box has priced the New order (`#risePriced`). The foot only shows Order; nothing is sent from the sheet. While the weighing keypad is up, the sheet
hides its foot. A table opens
on Order when the bill on screen has sent lines and on Menu otherwise; a bill switch shows Menu;
narrowing back from side by side shows Order if Order was showing before the widening, and Menu otherwise. Apart from the scroll that showing Order makes (above), the basket scrolls to a dish only when it is added while Order shows
(`revealAdded`), and one added on Menu counts as seen. When showing Order hides the control that
showed it, such as the sheet's Order foot, focus moves to the order's heading; showing Menu
focuses the sheet. The menu's tiles take `inOrder`, a map
from product id to items, every variant and choice of a product counted together, and draw the
number with the words for screen readers. The screen passes the map at every width, side by side
too, and the Counter screen passes its basket's counts the same way; there the words say items,
not unsent, as a placed order's basket holds dishes already sent. The number is a
`wt-count-badge tone="notice"` set 6 px outside the tile's top and end corner, ringed
`--wt-menu-count-ring-width` in `--wt-color-bg`; no space is kept above the name for it, and the
grid keeps room at its top and end for the number and its ring, except at its end in the narrow
table screen's menu sheet, whose side margin holds it. A tile's name shows at most two
lines, cut with "…", except where the Counter draws it whole (the tile grid, above). On a counted tile the name's first line keeps the number's reach into the
tile clear on both sides, measured from the number as drawn, so a wider number ("99+") or larger
text keeps more room. Where that leaves the first line empty or puts a line under the number,
`apps/till/src/widgets/counted-name.ts` sets the tile's `data-name-room` to `none`, `end` or
`both`, whichever first keeps the name on its first line and clear of the number. Where none does,
it takes the first that draws the whole name inside its box and clear of the number, the first word
starting the second line, and otherwise `both`; a name drawn whole, as on the Counter, is measured
where its words reach, not where "…" would cut them. The name can
wrap differently once the first one is added, and the tile keeps its height: 76 px below a 720 px
viewport and 84 px from it, at the default text size.
Every count comes from `apps/till/src/state/new-order-count.ts`: `newOrderItems` (the sheet's
Order foot and the order foot's Send) and `newOrderByProduct` (the tiles). A counted line
contributes its quantity, and a measured line contributes one item. Guards: `till-table-order-screen.view-switch.test.ts`,
`till-table-order-screen.menu-sheet.test.ts`, the "a tile's number in the New order" cases in
`widgets/menu-browser.test.ts`, `apps/till/src/widgets/menu-tiles.test.ts` and
`state/new-order-count.test.ts`; weaker than the paragraph:
the screen cases mount the screen without `till-app`; `till-app-open-table.test.ts`'s handheld
case opens a real table.

**Dish options (till).** Adding a dish with choices opens `till-modifier-picker` as a full-screen
panel drawn by `renderDishOptionsPanel` (`apps/till/src/widgets/dish-options-panel.ts`), its groups
by `apps/till/src/widgets/dish-choice-groups.ts`. Opening a row from the basket (Options, Note,
holding it, Last added) draws the same panel with the row's answers picked: the note field is always
shown, and under it the row's amount field (for a dish not sold in whole units, by weight, by
measure or in a unit counted in fractions, labelled “Amount”, its unit inside the field; for a dish
sold in whole units whose row count is not whole, “Quantity”), course (labelled “Course”), and flag, routing and station
tools, one `--wt-space-3` gap apart; boxed fields and buttons line up with the note, 12 px in, and a
line of text there starts 16 px in, where the headings' text does. Last come the declarations
(`widgets/dish-options-recorded.ts`): “Contains” as a group heading over one line of the tiles'
allergen pills (the dish's own, with those of the extras picked), then, when the till has no
reviewed allergens for a picked extra, a line naming each one, “Not yet reviewed: Bread and Butter”; then
“Dietary” the same way, for the dish alone. A dish nobody has reviewed shows “Allergens not yet
reviewed” in place of Contains, with no heading. A flagged row's Remove and Keep sit under one
line: ⚠, the badge the order row shows, then, for a sold-out dish, “Bravas sold out after it was
added.”, and “Remove takes it off this order; Keep leaves it on until it can be sent.”; Remove's text
is `--wt-color-danger`. The foot's stepper never tops out below the row's
own count, and its button reads “Save · €21.50” (plain “Save” at zero, while the amount cannot be
read, or on a row the box prices wholly or partly inside a set menu), disabled until something
changes. On that set-menu row the subtitle is what the row adds to the bill, as the order row shows
it (“+€5.00”, or “€23.00” for a row with one portion in a set menu and one charged on its own), or
nothing when it adds nothing. A row that can no longer change (sent, or read-only) shows
what it holds under × alone, with no note field, no tiles and no foot: “Quantity” as a group heading
(12 px under the top bar) over its count (a weighed amount with its unit), then each answered group
in the menu's order, its heading (the list's name as recorded with the answer, when it was) over
the chosen answers as plain text where a tile's name starts (a
single pick without “×1”), then the note under “Note”, line by line as it was typed, then the
declarations. A sent dish's change
window holds the picker `inline`: the same groups, flush with its count field, two tiles across with
an 8 px gap, with no top bar or foot. On a phone that window is the screen width less 12 px each side
(366 at 390), in every language, and at most `--wt-modal-compact-width` elsewhere
(`widgets/dish-details-window-styles.ts`, through `--wt-dialog-max-width` and the window's `body` part).
The panel is a `wt-dialog full-screen` holding a `wt-full-screen-panel`. When you open a dish
from a wide Counter or table order, its panel rises centred over the order column. Its `wt-top-bar` sets
`close-label` (“Close”), so the × sits at the start, with the dish's name as the heading and its
menu price as the subtitle; an opened row is headed by the size now picked, named as the order row
writes it (“Staff soup (Cup)”, then “Staff soup (Bowl)” once Bowl is tapped), over the price of one
portion of that size, or, for a dish not sold by the unit, over the row's amount as saved and then
the price per unit (“0.350 kg · €16.50/kg”); on a row the box prices inside a set menu only the name
follows: the line under it stays what the row added when the panel opened, until Save; a set menu's dish shows the folder's price instead (“Included” or
“+€5.00”). The groups follow one under another. Each is a `role="group"` named “Doneness, Choose
one”, headed by its name (`lg`, bold) at the start and its rule (`sm`, muted) at the end, from
`choiceRule` (`apps/till/src/state/choice-rule.ts`): Choose one for an options list, the sizes or an
extras list needing exactly one; Optional, Choose up to one, Choose up to n, Choose n, Choose at
least n or Choose min to max for any other extras list. Its choices are `wt-choice-tile`s, 56 tall, two across with an 8
px gap inside 12 px side padding. A size's hint is its full price, a paid extra's “+€1.50”, a free
extra's nothing, in the `sm` size. Every tile's label is `label-weight="medium"`: medium at rest,
bold once chosen. An extra's label is its name alone; the amount one pick adds and then its allergen
marks go in the tile's `detail` slot, the amount drawn only when it is not a single whole piece
(“2 ea”, “200 g”; “1 ea” is hidden but still read out). Every tile takes its row's height. A tile's name wraps only at its spaces: the panel
gives the `label` part `overflow-wrap: break-word` and `contain: inline-size`, so a word is cut only
when it is wider than the whole line, at the line's end, and never pushes the price out. Picking a
tile moves nothing in it: a tile without a price keeps its `check` part's room at its end whether
chosen or not (hidden on a tile without its `chosen` class), and a priced tile (class `priced`)
draws its check in its top end corner, out of the flow, so its hint, kept on one line, ends at the
tile's end padding either way. An extra allowed more
than once is a full-width row with a `wt-stepper` instead of a tile, its name and small line drawn
the same way. Under the groups, the note is a `wt-input` `variant="outlined" dashed` with a `pencil`
icon, 52 tall, 16 below the last tiles, its placeholder “Note for the kitchen”. A weighed dish's
subtitle names its weight first (“0.350 kg · €16.50/kg”). An allergen filter that took out a dish's
preselected extras asks in a warning-bordered box, with “Remove extras and continue” and “Don't add
Hake”, which closes without adding, both 52 tall. The foot is a `wt-foot-button-bar
layout="row"`, 78 tall: 4 above its buttons, 22 below, 12 at the sides, its `footer` part's top
line replaced by a soft shadow above (4 up, 12 blur, `--wt-color-menu-sheet-edge-shadow`): a
`wt-stepper` 44 tall, centred, from 1 to `PORTIONS_AT_ONCE` (not on a weighed dish or a set menu's
dish), then Add, 52 tall, filling the rest, reading “Add · €23.50”
(plain “Add” at zero) and secondary and disabled until every group's rule is met. There is no line
under an unmet group. The × and Escape ask before dropping changes. Where it differs from frame `f`
1, on purpose: the hint is `sm` (12) where `f` 1 draws 13; the foot's shadow is lighter (the menu
sheet's edge colour, black at about 3%, where `f` 1 draws 6%); the counted rows, an amount other than
one piece and the allergen marks are not drawn in `f` 1, nor a chosen priced tile's corner check; on a wide table order or Counter the panel
rises centred over the order column, from a menu tile, a row's Options or, on the table order, a
weighed dish (A1763; cases in `till-table-order-screen.wide.test.ts` and
`till-counter-screen.layout.test.ts`); on a screen wider than a form, the choices,
the note, the message and the foot's controls keep to one centred column of `--wt-form-max-width`,
the foot's 12 at the sides measured from that column, while the top bar and the foot's shaded edge
run the full width. A list at its maximum disables its unpicked
tiles, which the shared tile dims, except a list allowing one extra, whose tiles never disable
because a tap moves the pick. Guards, under `apps/till/src/`: `widgets/dish-options.look.test.ts`
(sizes, wrapping only at spaces and the price at the tile's end, at 390 × 844 in English and
Spanish), `widgets/dish-options.a11y.test.ts` (axe, both themes, four states),
`widgets/dish-choice-groups.test.ts`, `widgets/modifier-picker.panel.test.ts`,
`state/choice-rule.test.ts`, and for an opened row `widgets/basket.line-details.test.ts`,
`widgets/modifier-picker.quantity.test.ts` and `screens/till-table-order-screen.unavailable.test.ts`.

**Table screen: table actions, bill switcher and bill actions.** Tap the table name or the status
pin to open the same bottom sheet at every width. A seated table uses the Floor's summary at the
top. Warnings are read-only here, and Bill requested appears as a switch among the actions.
The bill picker and its actions sit together before the Eat here / Take away control.

- **The switcher** is a `wt-row-actions` drawn whenever the screen has a party. The outlined trigger
  fills its row up to ⋮, 8 px (`--wt-space-2`) before it, as frame `af` draws it, at every width;
  the row takes at least a menu's width plus ⋮ before the Eat here / Take away control may share
  its line. The trigger has a 44 px minimum height, a bold bill name, a muted amount (on the bill on screen, Pay's amount,
  its unsent dishes counted, and none while Pay shows none; on another bill, what the box says it owes) or payment status, and, at the trailing end, a smaller
  muted position (with two or more bills) before the down chevron. The position counts the visible bills in number order.
  A settled bill shows “Paid” with an `aria-hidden` ✓, or “Deferred payment” if it was deferred.
  An unnumbered bill reads “Bill”. With no bill on screen, the label reads “Bills”.
  The list opens in the shared menu sheet with its table or party heading at every width.
  On a wide order the panel stays inside the order pane. The menu uses native `menuitemradio` buttons
  with shared `wt-menu-row` content, leading teal check on the current bill, and amounts aligned
  at the trailing edge. The wide list caps its width and gives the name and amount at least 16 px
  between them. The list follows the till's Text size setting with a 16 px minimum, puts a muted
  check beside Paid and keeps the amount on one line. The sheet gives each bill at least 52 px,
  divides the rows with a line and leaves at least 20 px below **+ New bill**. At the default
  text size the leading check sits in a 20 px column, the words 10 px after it.
  A bill with unsent dishes shows one line per editor. The picker adds an unsent hint on its own
  line when another bill holds the signed-in person's unsent dishes, and marks that bill “Unsent”.
  Scroll to reach **+ New bill**, which is always last. While a bill is being made the action is
  `aria-disabled` and sends nothing. Choose another bill to send `switch-bill` with its id.
  Choosing the current bill sends nothing.
- **A vanished bill.** When a bills read no longer holds the bill on screen, the screen shows the
  lowest-numbered bill still owing, else the lowest-numbered listed bill, and a `role="status"` line
  says "Bill 2 is no longer at this table. Now showing Bill 1." Choosing another bill or opening another table
  clears it. A bill paid elsewhere is not vanished: it stays on screen, with no line. When the
  bill that vanished is a printed bill whose receipt Pay > Items credited, the screen shows the bill
  it was reopened as, or the chosen dishes' own bill when a card that charged nothing left them
  there (`billAfterItems`), once the read lists it, and the line says the receipt is
  cancelled and which bill the dishes are on.
- **Table actions** open in the shared menu sheet. The table name labels the trigger and the sheet.
  The guest count and party name appear below the trigger when known. The rows show Allergies,
  Guests and Name the party with their saved values, the Bill requested switch, then Move to
  another table, Join tables and Split the table (for a party spanning several tables). Finish
  table has its own outlined button at the end. An unseated table offers Move and Join.
  The sheet fills a narrow display. On a wide display its panel stays within the order column.
  The whole display dims while the sheet is open.
- **Bill actions** open in the shared menu sheet from the ⋮ beside the switcher. The 44 px square
  button uses the large icon size. The heading and the narrow sheet's grab handle stay visible
  while the rows scroll.
  The heading names the current bill and its balance (Pay's amount, left out while Pay shows none) or status. The rows are Print the bill, Full invoice,
  Move dishes, Merge bills, Move this bill, Name this bill, Discount the bill and Record unpaid
  departure, as the bill's state allows. Receipt copy appears near the top when offered. Nothing
  was served and Reopen bill appear at the end when offered. Close this bill comes last, on an open
  bill with no dishes, nothing waiting to send and no payment, when the party shows another bill.
  Merge bills appears only when its picker has a bill to list: another open bill of the party
  holding no payment, pending or received. An empty bill offers no Move dishes. Print the bill and
  Receipt copy require this device to be able to print the document.
- **The action panel.** A menu choice that needs a picker opens it beside the order. The
  heading takes focus and scrolls into view. Back and Escape close the panel and return focus
  to the menu that opened it. Escape closes an open list first. Naming and guests windows
  return focus to their menu when closed. That panel's refusals sit at its foot, per
  [Forms](#forms). The till's banner says one only when no panel can come back: the party no longer
  holds the table or holds only that table, other work holds unsaved input or a leave question, the
  refusal names a bill the till's list has lost, a saved language has drawn the screen afresh, or a
  take-over was refused after the panel closed under its dialog. A refusal arriving after the waiter has left the party or the table says nothing.
- **The foot**, in order: the Finish table refusal, only after Finish table was refused
  (`role="alert"`, with Take payment, Print the bill where that bill can be printed, and a line
  pointing to Record unpaid departure, brought into view at 1024×768 and at 390×844; when what stops
  it is a bill paid over its total, it says so with that bill's name and excess, with Go to Bill N,
  or no button when that bill is on screen, and no unpaid-departure line); Print the
  bill's answer, either a `role="status"` "Bill issued" line, followed, when the full invoice went
  to another receipt printer, by its own `role="status"` line "{chosen} was not available, so the
  invoice went to {printer}.", or the not-served list (`role="alert"`, with Mark served where it applies, Cancel and Print anyway, brought into view
  the same way); **Being paid on Bill 3** while the bill's chosen items wait for their card on a
  bill of their own; **Still to pay at this table** when a second bill owes money, counting every
  bill's unsent dishes. For a person without `payment.take`, **To pay** shows Pay's amount when
  there is no **Still to pay** amount in the bill totals. After a payment, the bill shows **Total**
  and **Paid**, followed by **Still to pay** or **Overpaid**. The totals include the New order.
  **Refund** and **Keep as tip**, where offered, appear once there are no unsent dishes.
  Pay sits in the order foot and opens the
  [shared bill payment window](#shared-bill-payment-window) for payment amounts, Full invoice (with
  a saved customer's name and delivery below it), and receipt language when several are offered.
  The bill’s ⋮ also offers Full invoice. Retained whole-payment confirmations and zero-total
  completion keep their inline controls; for a person without `payment.take` the confirmation has
  no Confirm payment. Discount the bill is never in the foot.

Guards: `apps/till/src/screens/till-table-order-screen.bill-switcher.test.ts`,
`till-table-order-screen.table-menu.test.ts`, `till-table-order-screen.panel-footer.test.ts` ("A803
no tab panel", "A803 pay scope") and `till-table-order-screen.bill-controls.a11y.test.ts` (axe in
both themes, the ⋮ at a phone's height), and in `apps/till/src/` `till-app-parties.test.ts` ("A803
bill gone"), `till-app-table-service.test.ts` ("A803 new bill"), `till-app-handheld-pay.test.ts`
(the refusal on a handheld) and `till-app-table-unsent.test.ts` (Still to pay with another bill's
unsent dishes), with `apps/server/src/till-api.bill-unsent.test.ts` for the box's figure; weaker than the paragraph: the foot's contents are checked for those
three bills only, and the switcher's checked-row colour is checked as differing, not as a named
token.

When the zones read offers another layout (`layoutDue`), a device that can change today shows a
`role="status"` line above the map or the list, "{period} layout is ready." or, with no new period
to name, "A newer layout is ready.", beside an Update layout button (`#layoutBanner`,
`apps/till/src/screens/till-floor-screen.ts`). The first floor refresh after a later service starts
uses its saved layout, even when it uses the same set. If staff already applied that service with
Update layout, their live setup carries into the service. A table that needs moving is drawn on the map with
Needs clearing's dashed amber outline over the fill it would otherwise have, unless it draws
Overdue's or Waiting's outline, which outrank the dashes, and with the cue “Move” when that is its
most urgent state (`apps/till/src/state/floor-look.ts`); its list card says "Needs moving" and carries
Leave it here then Mark moved, both small and secondary. While one of the two is being sent for a
table, the card draws the pressed button busy and the other disabled, and any other press of either
for that table (card or question) is ignored. Tapping the table on the map asks Cancel
(ghost), Leave it here (secondary) and Mark moved (primary), in that order; the till's Needs
clearing question keeps its secondary Cancel. On a device that cannot change today's plan neither
Leave it here nor Mark moved is shown.

The tab of a zone not on screen takes the most urgent state, above Held, among that zone's tables
(`topTabKind`, `apps/till/src/state/floor-look.ts`), and the zone on screen takes none. Its button
takes the state's tint as its background (`--wt-color-tab-*-tint`, Tokens → Colour) with a
`--wt-space-1` bar of the state's colour along its bottom, and the state's icon after the zone's
name; its accessible name adds the state's words ("Terrace, Forgotten"). A Forgotten tab pulses
fast and an Overdue or Time to fire one slowly, with the map's outside ring; under reduced motion
nothing moves and a Forgotten tab is filled `--wt-color-danger`. The strip is padded by the ring's
reach, so the ring is not cut off. While the tabs do not all fit, each end of the strip gets a
further `--wt-tap-min` of room, so the first and last tab can be scrolled clear of a button over
that end; the strip first shows its first tab a ring's reach from its start, with the start's room
scrolled out of sight until the person scrolls back to it (`#restStrip`,
`apps/till/src/screens/till-floor-screen.ts`). Once the strip finds that its tabs overflow, it
scrolls the selected zone's tab into sight, clear of a button over either end, and does so once more
when the app selects another zone while the Floor shows; a strip the person has scrolled stays where
they left it, and a tap on a tab or an end's button cancels a reveal still waiting. When a tab carrying a state is cut off beyond either
end of the strip, that end shows a button at least `--wt-tap-min` square with the icon of the most
urgent such tab and "‹" or "›", tinted and pulsing as that tab is and named "Show Terrace"; tapping
it scrolls the tab into view (`#tabsEdge`, `apps/till/src/screens/till-floor-screen.ts`).

`wt-floor-map` centres the whole room in the space its parent gives it. The till lets the map fill
its available height down to a three-tap minimum. The wide view fits the tables with a two-square
margin. The compact view fits them with a fixed token inset. An eight-square table fits at up to
120 px to keep sparse rooms usable. `fitKey` changes, a double tap on empty space, or zooming back
out to the fit centre the room. A resize or crop change refits while the room is at its fitted
size. A resize also refits when the new fitted size catches up to the zoom. While a movable table
is dragged at fit, the crop grows to include where it has been drawn.
A new table read restarts the crop. A release lets the parent apply the drop before refitting.
Travel made before a scale change counts at the scale it was made at.

Two fingers zoom about their midpoint. Ctrl+wheel zooms about the pointer, doubling per 100 px
of upward travel. Zoom runs from the fitted size to four times that scale. Plain wheel input
pans when zoomed. At fit, mostly vertical wheel input scrolls the till. The map consumes horizontally dominant
wheel input to keep the current page. The compact map shows its pan hint when the zoomed room
overflows. A horizontal drag that starts on empty space at fit follows the pointer if the screen
offers a neighbour in that direction. The neighbour enters beside it, with its room name for a List
or empty destination. Releasing beyond one tap target pages to that neighbour and continues from
where the finger stopped. Reduced motion changes the room immediately. The till follows the chooser's order for table
zones, including rooms shown as List. It shows the current room in the dots below the content and
announces its name. Unclaimed Left and Right keys change rooms. Table, text and menu controls
keep their own keys.

Tables sharing a `joinId` are one button covering their turned boxes, named by its name for today, else by `mergeLabel` of its tables' shown names (each table's name for today, else its label; "Terrace 4+5", "4+10", "Bar+Window"), whose `data-table-id` is its first member's by label in number order; each table is
drawn at its plan size and angle. In phone-sized windows, a row of separate fixed round stools
can draw at `--wt-tap-min` with names when the targets fit side by side. Groups (a table, or a
merge) sharing a `linkId` are one party at several groups: each stays its own button and is dragged
alone, and one `<svg part="links">` per party, drawn under the buttons and taking no pointer, joins
the centres of its groups in the number order of their first members' labels with 1 px
`--wt-color-field-line` lines, a dragged movable group's end following it and going back with
it on release (a fixed group's copy moves no end). They are named once: every one's accessible name starts with
`mergeLabel` of all their tables' labels ("Bar 1+2"), or, when any of their tables or merges has a name for
today, each group's name in the order the line joins them ("García birthday+Bar 5"), and only the first draws it, when its own box
is big enough for a name. A `linkId` on one group alone draws nothing more. Each shape is painted from
its fill's colour token (Tokens → Colour), edged with a 1 px `--wt-color-field-line` line with
`--wt-radius-sm` corners (a round one is a circle), and the name in the fill's text token. A name
is drawn only when the table's own shorter side, before turning (a merge's whole box), is at least
28 px (`NAME_MIN_PX`). The caption tries the full name first and uses `shortName` when the full name
exceeds its available width and the saved short name is narrower. The button's accessible name
starts with the full name and includes the visible short name when used. It also reads the job and
its time, or the cue's text when drawn, followed by `description`. The till uses the 17 px bold
name in both Floor layouts, following frames `ag` and `ai`. An `outline` is drawn inside
the shape: `overdue` a `--wt-space-1` `--wt-color-danger` line and `waiting` a half-width
`--wt-color-warning` one, each with a 1 px `--wt-color-surface` line inside it so it shows on a
solid fill, and `clearing` a `--wt-space-1` dashed `--wt-color-warning` border in place of the
shape's edge. A `pulse` is a ring outside the shape (`renderFloorPulse`,
`packages/ui/src/floor-ring.ts`): a `--wt-color-surface` gap half a `--wt-space-1` wide, then the
pulse's colour out to one and a half `--wt-space-1` — `--wt-color-danger` for `forgotten` and
`overdue`, `--wt-color-warning` for `fire` — dimming to its `-pulse-dim` colour half-way through
each beat, fast (`--wt-duration-pulse-fast`) for `forgotten` and slow for the others. It is not
drawn at all while motion is reduced, and a table listed after it is drawn over it. A `cue` without
a job is drawn under the name in one `part="caption"` column, as `part="cue"` at `--wt-font-size-sm`, its icon at `wt-icon`'s
`sm` size and then its text, cut with an ellipsis, and only when the name is drawn and the shorter
side is at least 36 px (`CUE_MIN_PX`, `showsCue`). When the till supplies a job, the caption shows
its words and time on separate lines when they fit and the caption clears the allergy mark. A tall
tile can show a third line of job text. If only the age is too wide and the job has no shorter
wording, the time line uses a short age when one fits. A compact job keeps its time beside its short
wording. A short elapsed age reads `9′`, with the full age in the button's name. A delivery cue shows
its full label when it fits and keeps its count beside the icon on smaller tables with room for it. The button speaks the full delivery label.
The host isolates its stacking
(`isolation: isolate`), so nothing it draws is drawn above what follows the map. An optional
`allergy` flag draws a steady **!** at the top-left of the table or merge, using
`--wt-color-danger` and `--wt-color-on-danger`.
The button's accessible name appends `copy.allergy`; the mark itself is hidden from screen readers.
The till sets it when the seated party has at least one recorded allergic guest and refreshes it
with the floor read. The flag describes the party; it makes no claim about a dish's ingredients. A table's id in an event is its button's `data-table-id`, so a merge sends its first
member's. A click, touch or pen tap on a table sends `wt-table-tap` immediately, as do Enter
and Space on a focused table. A second tap within the double-tap window on the same table sends
no action, and a tap on a different table opens that table. Two taps on empty map space fit the
view. A press held 500 ms marks its table `data-held`. Each of its shapes' edges is drawn in
`--wt-color-primary`, except that a `clearing` outline keeps its `--wt-color-warning` dashes with a
1 px `--wt-color-primary` line inside them. `--wt-selected-ring` is drawn `--wt-focus-offset` outside
a single table's edge, or once around a merge's whole box, and the held table is drawn above every
table that is neither held nor showing keyboard focus. When the held table, single or merged, also
shows keyboard focus, its focus ring moves out to twice `--wt-focus-offset`, outside the selected
ring; the two stay apart only while the selected ring is no wider than `--wt-focus-offset`. The
press's release sends `wt-table-details`; a second finger or a cancelled pointer clears the mark and
sends nothing. A held table that is dragged is drawn moved by whole squares, the step held so every member's
corner stays within 0–999 (`groupStep`, as the server holds a move), and its release clears the
mark and sends `wt-table-drag-end` instead: the held table's new `x`
and `y` and `targetId`, the `data-table-id` of the table marked `data-drop-target` at release, else
null; the table is then drawn back where `tables` puts it. While a held table is dragged, each move
marks the first other table under the pointer `data-drop-target` (`--wt-selected-ring` outside its
edge, as `data-held`'s), until a move off it, a new `tables` that draws it inside a merge it does
not head or not at all, or the end of the drag. The pointer is not looked under again between
moves, so after the view refits under a still finger the release sends the marked table,
wherever the finger now is. A held group with a `fixed` member is not drawn moved: a copy of its
shapes at half opacity (`part="ghost"`) is drawn where the drag would put it, and while a table
is marked `data-drop-target` a 1 px `--wt-color-primary` line (`<svg part="drag-link">`) joins the
group's centre and that table's; both go on release, with no animation, and the drop is sent as for any table. Neither takes a pointer, so the target is found through them. A movable group being dragged is drawn at half opacity (`data-moving`), above every table that is neither held nor showing keyboard focus, so the table it is dragged onto, that table's fill and its `data-drop-target` ring show through it. `canDrag` is read on each move: while it is false, or while the view's scale is 0 (a hidden host the map has refitted), a move changes nothing, so a drag that has not moved draws no copy and marks no target, and one that had already moved stays drawn where it last moved (a fixed group keeps its copy), keeps its target, and is still sent as `wt-table-drag-end` on release. A new `tables` that no
longer has the held table ends the drag, and its release sends nothing; one that keeps it keeps the
drag. A right-click, a macOS Ctrl+click and the ContextMenu key send `wt-table-details` through
`contextmenu`, which the map always prevents and ignores while a press is under way; Shift+F10 is
handled on its `keydown`, which the map prevents, and the next `contextmenu` is ignored unless a
`keydown` or `pointerdown` comes first. On a table, a repeated `keydown` of Shift+F10 or of the
ContextMenu key (the key held down) is prevented and sends nothing. The map stops the `click` or `contextmenu` it turns into one
of its events and never stops a `pointerdown` or `keydown`. One table is in the Tab order
(`tabindex="0"`, every other `-1`): the one last focused, by key or by press, while the map still
draws it (a merge it has joined is the tab stop then), else the first in reading order (by the top of its box, then its left). On a focused
table, ArrowRight and ArrowDown move to the next table in reading order, ArrowLeft and ArrowUp to
the previous, Home and End to the first and last, stopping at the ends, unless Alt, Ctrl or Meta is held, which the map leaves to the browser; each
is prevented, pans the target into view by the least distance (a table wider than the map is
moved only to close a gap at one edge; within the pan limit, and counting as a pan, so a resize then
keeps the view) and focuses it with `focus({ preventScroll: true })`, because the map
cannot scroll and a focus left to scroll moves the page around it instead (the "arrowing to a
table below the edge…" case in `wt-floor-map.keys.test.ts`). A focused or held table is drawn above every
table beside it that is neither held nor focused, and above such a table's allergy mark, so the mark
does not cover its ring where they overlap; the drag's ghost and line are drawn above it. The host has no
`delegatesFocus`, unlike "Adding a primitive" item 4, and clips its overflow (`overflow: clip`)
rather than hiding it. Probed in headless Chromium 153: a click on empty space in a `delegatesFocus`
host focused its first button, and with `overflow: hidden` the browser scrolled the host when an
off-screen table took focus.

`wt-combobox` works from the keyboard like a select. On the closed trigger, ArrowDown, ArrowUp,
Alt+ArrowDown, Enter and Space open the list with the chosen row active (the first row when nothing
is chosen), and Space leaves the search box it opens empty (the "… on the closed trigger opens the
list" cases and "Space on the closed trigger leaves the search box it opens empty" in
`wt-combobox.test.ts`). In a form bound with `submitOnEnter`, Enter on the closed trigger opens the
list and submits nothing ("Enter on a closed trigger in a form wired with submitOnEnter…"). A
printable key on the closed trigger opens a list that has a search box
with that character already searched for; on one without a search box it chooses the next option
whose label starts with the typed text, without opening (the typed text starts again 500 ms after
the last key, pressing one letter again steps on through the options starting with it, an action
row and a disabled row are never chosen, and a closed multiple choice ignores it). In the open list, ArrowDown and
ArrowUp move the active row and wrap at both ends, ArrowUp with no row active going to the last row;
Home and End reach the first and last row; Enter picks the active row (an action row sends its
event), and its default is prevented whether or not a row is active. A disabled row is a row like any
other to the arrows, Home, End and the open list's type-ahead, so `aria-activedescendant` can point
at it, named by its label and its second line. That follows the WAI-ARIA Authoring Practices
(<https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/>, "Focusability of disabled
controls", read 2026-10-03): _"When a disabled element does need to remain discoverable,
aria-disabled="true" is applied so that it will remain focusable"_, with "Options in a Listbox"
among its examples. Enter or Space on it picks nothing (cases from "a disabled option is marked aria-disabled…" on, in
`wt-combobox.test.ts`). Without a search box the list itself
takes focus and names the active row with `aria-activedescendant`; there Space picks too (in a
multiple choice it toggles the row and keeps the list open), and a printable key moves to the next
row starting with it. Escape closes the list and returns focus to the trigger, and its default is
prevented and its propagation stopped, so inside a `wt-dialog` it closes the list and not the
dialog. Tab and Shift+Tab pick nothing, close
the list and let focus move on, and focus leaving both the list and the trigger closes it. A press
on the label of a closed dropdown opens the list; a press on the label while the list is open
closes it and leaves focus on the trigger. Opened by a click, the list makes no row active (the
first arrow press goes to the first row, or with ArrowUp the last) but scrolls the chosen row into
view. While the list is open, the arrows, Home and End on the trigger move the active row and put
focus back on the search box or list; when the options change, the active row follows its option by
value (the add row stays active while it is still offered), else the chosen row, else the first,
while a list opened by a click with no row active keeps none; and a `search="auto"` list whose new
options cross the threshold stays open, and focus that was in the search box or list moves to
whichever of them now takes the keys. The "No results" text sits outside the list box; the reason
is in the code (`wt-combobox.ts`, the comment above it).

A `wt-data-table` column’s `activatesRow: false` is for the Products list's Available cell only:
a click that just misses its switch must not open the product (owner-approved Products spec,
2026-11-24 §3, kept by the owner 2026-12-03, when the owner asked that every other row open from
a click anywhere on it, reversing A813, commit `4be612b238`). The guard
`scripts/row-opt-out.test.ts` reads source text for `activatesRow` and allows it only in
`apps/dashboard/src/widgets/product-list.ts`, not which column there sets it; nothing checks that a
table with an Edit item opens on a row click. Clicking blank space in such a column does not open
the row; its controls keep their own actions. This also applies to pinned columns. Both tree and
flat tables draw the activator in the first shown column that allows row activation and pass it
to `rowClick` as its second argument, the opener. The controls listed by `rowActivateButtonStyles`
in `packages/ui/src/row-activate.ts` sit above the row's activator and keep their own clicks.
A flat or tree table can give each clickable row a `rowHref`. An address makes the activator one
named link. Enter and a plain click call `rowClick` with that link as the opener. The browser
handles modified clicks, middle-click and the link menu. Blank space in a pinned cell uses the
same address and gives focus to the named link on a plain click. A row without an address keeps
its button. A tree branch with row activation set to toggle keeps its toggle. Menus, Set menus,
Extras and Options use the editor address and show their names as text.
These tables turn off native link dragging with `rowLinkDraggable` so a slight pointer movement
still opens the row. Extras and Options add one history entry when you open a saved list from its
row, its row menu, or the Used by window. Back closes the editor and Forward reopens it.

Orders also turns off native link dragging. Its row address carries the list filters. Back closes
the details and any printer picker opened from them. Card readers and Devices also turn off link
dragging. The row and its menu’s Edit action both open Edit over the list and add the item address
to the browser’s history. Back closes Edit and returns focus to the opening control. Closing Edit opened from a copied address returns
to the list in that tab. Device profiles and Printers also use one named row link and turn off link
dragging. A plain click adds one step for the profile editor or printer details. Back or Close
returns to the list, where a missing item’s address leaves a notice.

Departments and zones use the same row links. A zone’s handle still reorders it. Back follows
the department and zone editor steps. Close returns to the list, including from a zone opened
inside its department editor.

Periods uses one named desktop link per editable period, with native link dragging off. The phone
card keeps its name link. Back, Cancel and Save return to the list after you open an edit from it.
Cancel or Save from a copied address returns to the list in that tab.

Products, its variant rows, and the Products window in Units use the existing product editor
address. In Products, the link carries the open category. In Units, Back returns to the original
unit’s Products window. The Available switch and the folder toggles keep their own actions.
Products still moves rows by dragging in Select mode. Both lists turn off native link dragging.

The product editor's **Extras and options** table and its variant table are plain tables, not
`wt-data-table`s, and their rows open too, through the shared row button below: a click on an
attached list's name or blank space, or Enter or Space on its button, sends the same
`wt-edit-related` as the row menu's Edit, and a variant row's sends the same `wt-edit` as its
menu's Edit. Both sit in the editor's dialog, whose panel is the raised surface, so both set
`--wt-row-activate-surface` to `--wt-color-bg`. Guards: the "attached row" cases in
`apps/dashboard/src/widgets/product-editor.test.ts` and the row cases in
`apps/dashboard/src/widgets/variant-table.test.ts`.

Every plain table whose rows open something uses `rowActivate` and `rowActivateStyles`
(`packages/ui/src/row-activate.ts`), the shared form of that button. Put `rowActivate({ label,
onClick })` in any cell of the row: it draws a transparent button over the whole row, named by
`label`, and `onClick` receives the opener to give focus back to. Pass `href` for a named link and
the same plain-click handler. The controls
`rowActivateButtonStyles` lists, among them buttons, links, fields, switches and drag handles,
sit above it and keep their own action. A cell layered above the button, such
as a sticky actions cell with its own background, takes `@click=${clickRowFromCell}`, so a click
on its blank space clicks the row's button while a click on its content does only that content's
action. The focus ring is drawn on the button,
and a hovered row, or one holding keyboard focus, paints `--wt-row-activate-surface`, which is
`--wt-color-surface-lifted` unless the screen sets it. The Courses list opens a course's rename
from its row, the option list form an option's editor, and the Cancel and Discount reasons lists a
reason's editor, also from their sticky menu cell's blank space.
Guards: `packages/ui/src/row-activate.test.ts` and
the row cases in `apps/dashboard/src/widgets/course-list.test.ts`,
`apps/dashboard/src/widgets/option-list-form.test.ts` and
`packages/adjustments/src/dashboard/reasons-screen.test.ts`.

`wt-button variant="link"` draws an action as underlined text in
`--wt-color-primary-text`, at `--wt-font-weight-normal`, with a transparent fill and border.
Use it for an action that changes a list or opens a choice, such as the Rota's **Show everyone**
and **Another shift…**. It remains a native button; navigation still uses a link.
It has zero inline padding at every size, keeping the button's minimum width and each size's
minimum height and block padding. Hover keeps the same paint. Disabled and loading follow the
ordinary button behaviour below. In Windows contrast themes it uses `ButtonText`, disabled or
loading text uses `GrayText`, its border blends with `Canvas`, and keyboard focus uses `Highlight`.

`wt-button shape="round"` renders a circular button of exactly `--wt-tap-min` diameter, meant for
one icon with its own `aria-label` rather than a text label — the floor plan editor's Undo and
Redo, for one. It replaces the button's own padding and border radius; it does not change what
`variant` paints.

A disabled `primary` or `danger` `wt-button` paints its own disabled colour pair
(`--wt-color-primary-disabled` and `--wt-color-on-primary-disabled`, and the danger twins; see
Tokens → Colour): in dark a dim fill close to the surface, so it stays the brand-coloured or red button
without looking pressable; in light, within one step per colour channel of what the old half fade
gave over a white surface. A `loading` button of any variant keeps its own fill, text and border,
unfaded, and leads its unchanged words with an 18 px ring (`--wt-font-size-lg`) 10 px before them:
a 2 px line in the button's text colour over a track of that colour at 40%
(`--wt-color-spinner-track`). Under reduced motion the same ring stands still (till spec §7.17,
picture `cf` 5). The ring never shrinks to make room for long words. In a contrast theme
(`forced-colors`) every spinner drops its track and paints only its arc, in `CanvasText` on its
own and in the button's `ButtonText` (`GrayText` on a disabled or link button), because the theme
would otherwise paint arc and track one colour. A primary or danger button
switched off with `?disabled=${busy}` while its own request is sent is not `loading`, so it takes
the disabled pair. The till's pressed Cash or Card uses `loading` while sending;
the alternative is secondary and disabled (`apps/till/src/widgets/tender-pay.ts`).

`wt-button` has no `type` property — see "Forms" below. `wt-button loading` is how a button shows an
action in progress: it ignores presses (a click, or the click Enter or Space makes) and marks itself `aria-disabled`, but stays
focusable, so a person who pressed Save keeps their focus on it; it sets `aria-busy`, and leads the
label with a decorative
`wt-spinner` while keeping the label readable — swap the label to what is happening ("Scanning…" /
"Buscando…"), which is then the one thing announced. **Publish now** keeps its label so a long
menu name cannot push the action to a new line while it sends. It shows the spinner and supplies a
localized description of what is happening. Existing `?disabled=${busy}` buttons predate
this and are not yet migrated. `wt-spinner` on its own is for a region that is loading; there it is a
`role="progressbar"` of unknown amount, not a live region (it has no text to announce), so give
`label` the localized text.
A third form is a `wt-spinner decorative` beside a status text that itself announces the state
(`role="status"`), as the Bluetooth pairing row in Add a printer does.
Pay uses this form while a card is at the reader. Use `--wt-spinner-edge-width` when the ring
needs a different thickness. In Pay, `--wt-space-1` gives a 4 px edge and
`--wt-card-waiting-ring-size` gives the 96 px diameter. The amount and elapsed time read
`--wt-card-waiting-amount-size` and `--wt-card-waiting-time-size`.

Use `wt-data-table` for sortable administrative collections such as people, devices and printers.
Define columns and cell content in the consuming screen so domain actions stay outside the
primitive. Always supply `aria-label`; use its loading, empty and error properties instead of
replacing the table with unrelated markup. The Printers screen is the exception: while its "Refresh
lists" alert shows, it leaves out an empty table whose read failed, with the jobs table's hint, so the
failure is said once (`#unreadTable`, `apps/dashboard/src/screens/printers-screen.ts`). A column can
supply `sortValue` for a stable sortable header and `align: "center" | "end"` for non-text values; cell rendering stays with the consumer.
Click anywhere in a sortable heading to sort by that column. Its help badge keeps its own action.
In a selection column, click anywhere in a cell with a checkbox to tick it, including the
select-all heading. A drag handle beside the checkbox keeps its own action. You can still use
Enter on the sort button and Space on a checkbox.
Text sort values use `compareLabels` from `@waitron/shared` in the page's language, matching the dashboard pickers:
number runs compare as exact decimals with either comma or point, so "0,25 kg" precedes
"0,5 kg" and "1.10 Postres" precedes "1.2 Sopas". Number sort values compare numerically;
a tie preserves the incoming row order, and missing values sort last in either direction.
The decimal rule also applies to dotted version and address names: "v2.10.0" precedes "v2.9.0",
and "Printer 192.168.1.100" precedes "Printer 192.168.1.9".

`wt-combobox` sorts a copy of its options by the open-list label in the page's language
(`document.documentElement.lang`). Dashboard, till and setup publish the app language there;
changing it reorders connected comboboxes and text-sorted tables. Consecutive groups keep their
positions. Empty-value rows, action rows and options with `fixed: true` stay in place while the
options on either side sort. Use `fixed` for a nonempty anchor such as Each or All roles.
For a configured sequence, a tree, dates or lifecycle states, set `preserve-order` and state the
reason beside the field. A table filter uses `preserveOrder: true` for the same purpose, and its
options accept `fixed` too. Search still ranks matching labels ahead of their ordinary order.

In the options and extras list forms, the reorder grip and other control columns take only the
width their contents need. The option name takes the spare width; the extras product, quantity and
price columns share it. Control headings can break inside a word, even in English, to stay as
narrow as the controls below them.

A table with no rows draws `emptyMessage` in a padded box with the table's own border, corners and
background, centred, and under it whatever the screen puts in its `empty-action` slot: the screen's
own Add button, rendered there only while its list is empty, so a screen whose Add button also
sits above the table shows it twice while empty (owner, A176). Devices keeps only its heading's
Add a device button, including while empty (owner, A413, 2026-10-08). Menus hides its heading's Add menu while it has no menus, so only the empty table's shows (owner, 2026-11-23). Card readers keeps its heading's Add a card reader and puts a muted sentence in the slot. With no card provider connected, a "Connect your card provider first" box (`apps/dashboard/src/screens/card-provider-needed.ts`) takes the table's place and the heading has no Add (owner, A1854, 2026-12-04); while readers are still listed, the table stays and the heading shows a secondary Connect a card provider in Add's place (watcher, 2026-12-06). A table with no Add action
leaves the slot empty. A widget that draws a table with an Add button for a screen passes the button through:
`apps/dashboard/src/widgets/staff-list.ts` forwards the slot
(`<slot name="empty-action" slot="empty-action">`). Products forwards it through the browser and list.
With no products, both views show **Add product** beside the heading. List shows a second button
inside the empty box, and Tree shows it below the table. If a unit or content language is missing,
each button is disabled with the reason beside it. Both open the product editor without a category.
Cancel in the editor or finishing product placement returns focus to the heading's button. Tree
keeps its category and All products menus, and their **Add product** actions open the editor in place.
A menu's Structure tab has a root row like it, whose ⋮ holds the menu's top-level adds, and an empty
menu's box repeats them as buttons (below, after tree mode). When the first item made from the slotted button empties the slot,
the screen moves focus to its other Add button rather than leaving it on the page; the Printers
screen does this by naming that button as the dialog's `opener` (see the `wt-modal` entry). When
rows exist but the table's own search or filters hide them all, the same box holds
`noMatchesMessage` and any content in `no-matches-action`. Products puts **Clear search and filters**
there for searches and filters. The `empty-action` slot appears only when the table has no rows.

The no-matches sentence is one sentence, the same on every screen: `tableNoMatches()` from
`@waitron/dashboard-kit` ("Nothing matches your search or filters." / "Nada coincide con tu búsqueda
ni con tus filtros."), which every dashboard table passes as `noMatchesMessage`, including a table
with no search or filter today, so a filter added later is covered (owner, A177). The empty sentence
stays the screen's own and reads "No <things> yet." ("No extras lists yet.", "Todavía no hay listas
de extras."), except where the table lists the answer to a question rather than things made, such as
the Alerts screen's "Nothing needs attention." The Departments list says
"No departments yet." when empty. A screen that filters its rows before handing them to
the table chooses the empty sentence itself, because the table cannot tell nothing made from nothing
matching: the Orders screen's rows are always the result of its search and filters, so it passes
`tableNoMatches()` as `emptyMessage`; and the Users and Payments screens do while they hold people or
readers that their own filters hide. The Units screen's delete dialog hands its table every product
using the unit with its search as `searchTerm`, so the table's own `noMatchesMessage` covers a
search that finds nothing.

Table cells line up by their first line of text (`vertical-align: baseline`). A flex-row cell takes
its line from its first item, so that item must carry text, or the row uses `align-items: baseline`.
A picture beside the text goes inline with `vertical-align: middle`.

A table given `topAligned` (the `top-aligned` attribute) starts every body cell's content at the
cell's top instead, the pinned cell included; its headings keep the baseline. Menus and Set menus
set it. In Menus the name and the row menu are a `--wt-tap-min` tall
with their text centred, so the state's first line is pushed down by half of `--wt-tap-min` less one
line: on a list wider than a phone the name, the state and the row menu start on one line, whatever
lines follow the state's first. Guards: the `topAligned` case in
`packages/ui/src/components/wt-data-table.test.ts` and the "at the row's top, on one line" cases in
`apps/dashboard/src/screens/menus-screen.test.ts`, which measure three rows at 1280 px only.

Otherwise a table is never narrower than its headings and cell text laid out on one line, except
where a cell caps its own width, and its box scrolls sideways when that is wider than the box. A table given `wrapToFit` (the `wrap-to-fit` attribute) lets its
headings and cell text wrap at spaces first, so it scrolls only when even its longest words and its
`white-space: nowrap` items do not fit. Structure uses this below 800 px of table width, with
anywhere wrapping on its name stacks. `--wt-table-cell-padding-inline` defaults to
`--wt-space-3` at each cell, so a part-local spacing token applies there; Structure sets it to `--wt-space-1` at 440 px or less, for cells and the
tree toggle’s reach, leaving vertical and toolbar spacing unchanged and the heading over the root name. The Menus
and Products lists wrap at every width. Products uses `--wt-space-1` inline cell padding
below 800 px and lets prices and units stack there. The Print queue uses `--wt-space-1` inline cell
padding below 440 px to keep the Status text visible beside its pinned menu. Set `hideHeadingLabel` on a column to keep its
heading and sort control named while hiding the label. Products uses it for Available on phones. The primitive is checked by the `wrapToFit` case in
`packages/ui/src/components/wt-data-table.head-and-cells.test.ts`.

Set `denseRows` (the `dense-rows` attribute) to reduce the block padding of body cells. Each side
uses half of `--wt-space-1` above 440 px of scrolling-box width and half of `--wt-space-2` at or
below it. Headings and inline padding keep their spacing. A row takes its height from its
contents. Give the row a control with a `--wt-tap-min` target where you need a 44 px minimum.

A reorderable table (`ReorderController.tableStyles`, `packages/ui/src/reorder-table.ts`) lines its
body cells up by the baseline (`vertical-align: baseline`), so on a tall row the drag handle sits on
the first line of the plain text beside it, not in the row's middle (W75b, owner 2026-10-04). The
Courses list, the Product editor's **Extras and options** table, the variant table and the option list form start
their cells at the top instead and push the text's first line down by half of `--wt-tap-min` less
one line, as the Menus list does. Under the baseline rule, a one-line row's
text and controls sat up to 1.5 px apart in the Product editor's **Extras and options** table (measured in
Chromium); the Product editor already had a one-line test that allows only half a pixel, so it
moved to the top. The option list form moved for the same kind of reason: on CI's Linux Chromium its
existing one-line test measured the radio 1.5 px from the name under the baseline rule, and that
test allows 1 px. Like the Courses list, it pads the name rather than the cell. The variant
table does not use the shared styles; its own
rules also start its cells at the top and push the text down. Guards, weaker than their name: the
first-line cases in `packages/ui/src/reorder-table.test.ts` (in a 300 px wide table, one theme only)
and in the tests of the Product editor, variant table, Courses list, option list, section member
list, Extras list and Prep stations screen check only that a control's middle falls within the
first line's box, so a control up to about half a line off still passes. For a one-line row, the
shared table's case checks only that the handle's icon has its middle inside the line; only the
Product editor's and the option list form's check that the text shares one centre line with
controls beside it (the option list form's checks the radio and the row menu, not the grip), to
within half a pixel and one pixel respectively. With the option list form's name padding removed, both
its one-line cases and its wrapping-name cases fail.

**The Menus list says beside a menu's state when it was published, and links its unpublished
changes and its price clashes under that.** Status says what is live: "Unpublished" for a menu
never published, and "Published" for one that has been, whether or not it has changes since,
followed on the same line by a dot and how long ago it was published, the dot and time in
`--wt-color-text-muted` at the body size and kept together when the line wraps ("Published · 1 h 15 min ago"). From a day ago the label shows the date and time,
such as "Yesterday 13:09" or "3 Nov 13:09". Hover or tap for the full date and time. The list does not show the version number; the open menu's heading does. A
menu with changes since its live version has a line under it: a small round dot in
`--wt-color-warning`, hidden from screen readers, then an "Unpublished changes" link, named
"Unpublished changes: <menu>", that opens the menu's Preview tab (`/menus/menu/<id>/view/preview`)
straight away. A menu with clashing prices has a line after that: a "2 price clashes" link in
`--wt-color-danger` (clashes stop it being published), named "2 price clashes: <menu>", that opens
its Structure tab filtered to the clashes (`/menus/menu/<id>/view/structure/filter/clashes`).
Both links are a tap target tall, and a click on either with a modifier key is left to the browser.
The Status filter starts on **All**. **Published** and **Requiring attention** narrow the list.
Both kinds of menu offer **Copy…** and **Delete…** in their row actions. A menu with a live
version also offers **Patch live menu…**, with a help badge beside it and a guide link in the help
bubble. The Delete window names the menu,
counts its own products, asks for any menu replacements and names the menus that will drop it on their
next publication. A deleted menu disappears from the list.

While the states are read, or after their read fails, every menu says so in muted text. A failed
read puts one message above the list, with the server's reason when available, and a secondary
**Try again** button. With no menus at all, the heading's
Add menu is hidden and only the empty table's shows. Sorting by Status still puts the menus waiting
for a publish first. The list has two layouts, chosen by the list's own width through a container query on a
probe element:

- Above `30rem`, three columns: Name, Status and Actions. A click on the Status cell's blank space
  opens the menu; a click on a link opens only its own tab: Preview for Unpublished changes, Structure for the clashes. The name wraps within the list's
  width less three `--wt-tap-min` and `--wt-menu-list-status-room`, room for the row menu and for
  Status. Wrapping lets the name column shrink further so the state and its time stay before
  Actions. Status, which holds the links, cannot be hidden, so the list has no Customise columns
  button when the period columns are unavailable.
- At `30rem` or less, the state, its time and the links stack under the name, as the variants
  table's prices do (above). A click on the Name cell's blank space beside the links opens the
  menu, as a click on the name, the row menu's Open and the Actions cell's blank space do.

**Set menus** has its own sidebar entry, search and remembered table choices. Above `30rem`,
the table shows Name, Price, Offered on and Actions, with numeric price sorting. At `30rem`
or less, price and the labelled links sit under the name. Each **Offered on** link opens a full
menu whose working copy contains the set menu. With no holder, the cell says **Not on any menu** in
muted text. **Add set menu** opens the terms form. With an empty list, the table draws that button.

The name width comes from a container query of its own rather than from the layout the probe
chooses, so it already applies in the frame before the probe is read. The name's ghost button is
drawn back by its own inline padding and border, so a name's text, and on a phone the state under
it, starts under the Name heading's text; the button keeps its tap size.

Names, status and time are checked at 390/600/700/1280 px in English and Spanish by the "fits
menu names, status and live time before Actions" cases in
`apps/dashboard/src/screens/menus-screen.test.ts`, and the name's line-up by the "under the Name
heading's text" cases there. The list keeps its column choices under `waitron.menus.list.table`. When the period columns appear, you can hide them or move them alongside Status. A
choice saved while the list had a Changes column names a column it no longer has, and the table
ignores it.

**A menu's queued versions sit below the changes and proposed menu on its Preview tab.** The "Scheduled
versions" heading and table appear only while a version is queued. The table lists waiting
schedules soonest first, with their time on the venue's clock. Publish later and Publish now sit in
the editor heading in that order, each when its own conditions allow it.
Cancelled and activated editions stay in the API response but have no row or Status column here.
The time adds its UTC offset only when the venue's clock shows that
minute twice. The menus list does not show the queue: a menu whose only version is scheduled still
reads "Unpublished" there until it goes live. "Publish later" opens a compact form with a date
and a time when the preview has loaded and the draft differs from the version it would follow.
If Preview has blockers, the button is visible and disabled. Each scheduled row has a row menu, pinned at the end,
with two separate actions: "Change time", which opens the same form starting at that version's date
and time, and "Cancel this version", which asks first. A request that would put a newer version live
before an older one is refused with a sentence naming each version in the way and its time, under
the time field (for a new schedule or a changed time) or in the publish result (for Publish): those
that must go live first, then those that must go live after this one. The refusal never offers to
cancel anything; the manager cancels or moves the version in the way through its own row, then tries
again; a refused Publish clears only once each version in the way is cancelled or has gone live, so
its sentence says to cancel the version or publish once it is live, never to move it (A376). The
form's dismiss button reads "Close", not "Cancel", because a refusal shown above it can tell the
manager to cancel a version. _2026-12-05, A1878: the refusal rule no longer lets a refusal say what
to do instead, so a sentence telling the manager to cancel a version or publish once it is live is
not a pattern to copy; A1879 is queued to remove it._

**Style your own cell markup with `part=` and `::part()`, never with a CSS class.** A cell callback
returns a template, but the nodes it produces are rendered by `wt-data-table` and so end up inside
`wt-data-table`'s shadow root — not your screen's. A stylesheet only reaches nodes inside the shadow
root that adopted it, so a `.swatch` rule in your screen's `static styles` silently matches nothing:
the element is in the page, correct in every attribute, and completely unstyled. Put `part="swatch"`
on the markup and write `wt-data-table::part(swatch)` in your screen instead — that crosses exactly
the one boundary involved. A nested primitive (`wt-button`, `wt-lozenge`) is unaffected, because it
carries its own styles wherever it is mounted. Reaching _inside_ such a primitive is one boundary
further than `::part()` can select on its own: set the token it reads on the host instead — the
categories screen's muted ancestor row points `--wt-color-text` at `--wt-color-text-muted` through
`wt-data-table::part(name-muted)`, and the button's own ghost-variant rule picks it up by
inheritance. For a property whose token is a shared scale value it would be wrong to redefine
(its padding or weight), or one it reads no token for (an underline), put
`exportparts="button: <name>"` on the `wt-button` and style `wt-data-table::part(<name>)`, as
`apps/dashboard/src/screens/modifiers-screen.ts` does for its Used by count. The tree swatches
follow this: a category's or section's swatch is `part="swatch-button"` (or `part="swatch-box"`
where it opens nothing) around `part="color-swatch"`, styled by `swatchPartStyles`
(`apps/dashboard/src/widgets/swatch-styles.ts`); a product's is `part="product-media media-link"`,
plus `media-link-busy` while the tree is busy (or `product-media swatch-box` where it opens
nothing), styled by `productMediaStyles` (`apps/dashboard/src/widgets/product-media.ts`).
Cost: the categories
screen's colour swatches, thumbnail boxes and ancestor-row muting
never rendered at all in the browser, through a full review and a green suite — DOM-presence tests
cannot see it, so assert a computed width or colour when you add a styled cell.

**What the guard does not see.** `scripts/data-table-cell-classes.test.ts` reports a class that one
file both puts on cell markup and styles in its own `css`, and is weaker than its name. It reads
each file alone, and only a file whose text contains `<wt-data-table`. Cell markup is the value of a
`cell` property, each argument of a call to a function named `cell` and a `.rowControls=${…}` binding, plus the bodies of the functions
those call: `this.foo()` is the method of the class the call sits in, and `foo()` the function the
nearest enclosing scope declares. It misses a method inherited from a superclass, a function passed
as a value (`.map(this.#row)`) rather than called, a getter read as `this.name`, a static method
called through the class name, and a helper imported from another file, and it skips the
placeholder of an `@event=${…}` binding, though it follows calls in any other callback the cell
builds. It reads only the static text of `class="…"`
and the keys of `classMap({…})`, so a class written as `class=${…}`, or joined to a placeholder, is
invisible. It reads only the class selectors of the file's own `css` templates, never a stylesheet
imported from another module or a selector built by an interpolation, and leaves out declaration
values and the arguments of `:host()`, `:host-context()`, `::slotted()` and `:not()`. It can wrongly
refuse a class that another element in the same file styles, markup a function the cell calls but
stores elsewhere, markup reached through a callback the cell builds but does not run (a listener held
in a variable, a menu item's callback), the arguments of an unrelated function named `cell`, and an outer function whose name a
destructured or loop variable reuses at the call.

**A last column with `pinned: "end"` stays at the trailing edge of the table's box while the other
columns scroll sideways under it**, so a row menu can be kept on a phone's screen without the table
fitting it. It is set per column, and every row-menu column keyed `actions` sets it (A155; guard:
`scripts/pinned-actions-column.test.ts`, weaker than its name: it knows a row-menu column only by
a literal `key: "actions"` and reads only non-test `.ts` files under `apps/` and `packages/`, and never checks that the column is
the table's last; its header lists the rest). A pinned `actions` column shows the same three-dot
icon as the row menus. Screen readers get the supplied column label. A column of direct buttons
uses a different key, so its heading keeps its text. The row-menu column takes only the width its
icon or widest cell needs, including when another column follows it. Any pinned last column gets
the same width rule regardless of its key; other columns take spare width. The pinned header and cells paint the row's own
background (`--wt-color-surface`, `--wt-color-surface-raised` while a row that opens nothing is
hovered, and `--wt-color-surface-lifted` while a clickable row is hovered or anything in it has
focus; a row that joins its parent paints `--wt-color-bg` while it is not hovered and, if it opens
something, nothing in it has focus), sit above a clickable row's lifted controls, and draw a
`--wt-color-border` line on their leading side from the cell's own `::before`: the table collapses
its borders, and in the 2026-09-30 screenshots a border set on the pinned cell itself showed only
once the table was scrolled to its end, never while the cell was held at the edge. That line starts
2px above the cell, so it stays unbroken where a row's edge falls between screen pixels (at
fractional screen scaling); guard: `packages/ui/src/components/wt-data-table.scaled.test.ts`, at 150%
only. A table with no
pinned column puts no `data-pinned` attribute on any cell. Guards: the pinned cases in
`packages/ui/src/components/wt-data-table.test.ts` and `wt-data-table.a11y.test.ts`, a phone-width
case per dashboard table in its own suite, most built on `expectRowMenusOnScreen`
(`packages/ui/src/test-helpers.ts`) — the alerts and in-use products tables, whose column holds a
button, check it by hand — and `scripts/pinned-actions-column.test.ts`. In a table with
`rowClick`, a click on a pinned cell's empty space opens the row while its `rowActivation` is unset
or answers `"click"` (in a tree, a `"toggle"` branch opens or closes instead), passing the row's
activator as the opener, or the pinned cell itself in a tree row spanning its unpinned columns
that draws no activator, and a click on anything inside the cell does not (the pinned-click and
opener cases in `wt-data-table.test.ts`).

Cost: most tables put the menu past a phone's right edge.

**What the guard does not see.** `scripts/pinned-actions-column.test.ts` misses a key not written as the
literal `key: "actions"` (a variable, a shorthand, a computed name, an `as const`). It does not know
which objects are table columns, so every object with that literal key is held to the rule and a
data column must take another key.

**Long dashboard tables keep their controls and column headings while their rows scroll.**
The dashboard's main column supplies `--wt-table-max`, its block size less the body's two block
gutters. A table takes its natural height up to that cap. Short and empty tables leave the next
action directly below them; there is no row-height minimum. This applies to Products, Structure
and other dashboard tables without a screen-specific flag or a chain of flex containers.

In landscape at a viewport height of at most `25rem` (normally 400px), the shell removes the cap.
Rows, toolbar and headings then scroll together in the content column, giving short screens room
to show rows. After selecting lower rows, scroll back to use the selection actions. The cutoff is
a chosen boundary; taller landscape screens have no whole-row minimum.

With the cap in place, the page heading and tabs can scroll away. On a phone, drag the page heading
or table toolbar to move the content column, or drag a row to scroll the rows inside the table. The toolbar stays above
the rows' box. Column headings stay at its top and line up with their columns while scrolling
sideways; the pinned heading stays over the other headings and the pinned cells. Headings paint
`--wt-color-surface` and draw their lower line in `--wt-color-border`; filtered headings keep their
coloured line. Row menus, Customise and the phone Filters panel use the native top layer where available; see Browser support for the Popover fallback.

`revealRow` and keyboard focus bring a row clear of the held headings, using scroll padding that
follows their measured height. Keyboard focus also scrolls a heading or cell control sideways when
the pinned end column covers it. The table search uses the muted text token for its placeholder and
the shared focus ring. A row taller than the view is handled as described below.
Outside the dashboard, a table grows naturally unless its caller supplies a cap or bounds its
height. `wt-dialog` resets the inherited cap to `none`, including for `wt-modal` and slotted tables,
so the dialog body owns its vertical scrolling.

Guards: the capped-table cases in `packages/ui/src/components/wt-data-table.test.ts`, heading
resize/reconnect cases in `wt-data-table.lifecycle.test.ts`, both-theme cases in
`wt-data-table.a11y.test.ts`, Products focus/reveal cases in its widget suite, and the shell's
Products and native touch cases in `apps/dashboard/src/dashboard-app*.test.ts`. Geometry also
uses screenshots; these suites do not inventory every dashboard table.

Supply `rowParent` — a `(row) => string | null` returning the parent row's own key, or `null` for a
top-level row — to switch the same table into tree mode, as the Products screen does for its
categories, products and variants. A row whose declared parent key isn't present among the current rows floats to the top
level rather than disappearing. A row that has children gets its own expand/collapse toggle
(`collapseLabel`/`expandLabel` give it a localized accessible name, or `rowToggleLabel` one naming its own row),
unless `rowCollapsible` refuses it, or the table holds it open with `collapseDescendants` off (below), when it draws none; where
`rowActivation` returns `"toggle"`, the arrow is only a picture and a button over the whole row carries
that name instead. Collapsed state lives inside the component, not the caller. A tree table is a tree grid: it renders `role="treegrid"` with `aria-level`/`aria-expanded` on
each row and `aria-expanded` on its toggle. The four arrow keys work row by row (Home, End and moving
between cells do not). Down and Up
move to the next and previous row shown, passing over the rows of a closed branch; Right opens a
closed branch and, on an open one, moves to its first row; Left closes an open branch and, elsewhere,
moves to its parent row. Focus lands on the row's toggle button or row button, or
on the row itself when it has neither. The keys are left alone with a modifier held, or when they
come from a field, list, menu or other control inside a cell that uses them itself (including one
that cancels the key or names an arrow in `aria-keyshortcuts`, as Menu structure's grips do), or from
anywhere inside a table nested in a cell, not only its rows. Guard:
`packages/ui/src/components/wt-data-table.tree-keys.test.ts`, weaker than its name: of the controls
that keep their keys it tries a text field, a control that cancels the key, one naming an arrow in
`aria-keyshortcuts`, and a nested table's row button and empty-table button, never a list, a menu or
Menu structure's real grips. A sortable column sorts each level of siblings independently rather than flattening the
whole tree into one sort, except the children of a row `rowKeepsChildOrder` returns true for, which
keep the order `rows` gives them. Leave `rowParent` unset for the ordinary flat table — the two modes share
every other property. Set `initiallyCollapsed` when parent rows are summaries and children are
on-demand detail; a branch is seeded closed once, so a later row refresh does not close it again
after the person expands it. `rowInitiallyExpanded` gives selected branches an open first-visit
state, applied only when a new branch is seeded. Remembered open and closed choices take precedence.
When search keeps an ancestor solely to reveal a matching descendant,
the table opens that branch without showing an ineffective collapse control; clearing search restores
the branch's own collapsed state. With `searchOpensPath`, every row above a match is held open
while a search is typed, even one that matches itself, and what passes the filters under a match
stays reachable, closed as the person left it. With filters alone, a row kept solely to hold a
match's place is held open. The `filterOpensBranch` option below also opens selected branches. A tree whose box is 440px wide or less indents each level
`--wt-space-2` instead of `--wt-space-4`, and no deeper than four levels, and its arrow slot is
one cell padding (`--wt-table-cell-padding-inline`, normally `--wt-space-3`) narrower than `--wt-tap-min`. A branch's toggle button stays
`--wt-tap-min` wide by reaching back over that padding, which on every row is inside its own cell, so it takes no more of the row than the other slots and its tap target stays
whole; its focus ring is then drawn inside the button, because a top-level
one can sit against the scrolling box's edge. The table publishes
the arrow slot's width as `--tree-arrow-width`, which a screen reads to line up its Name heading
or its own slots (W85e, owner 2026-10-05). A CSS condition cannot
read a token, so the table watches the box of a tree or a table with `denseRows`. A frame after
its width changes, the table sets `narrow` at 440 px or less and removes it above that width,
reading the width in the whole pixels the browser rounds it to (`clientWidth`); a hidden box,
which reads 0 wide, changes nothing. When it starts watching a box (its first draw, or a return to
the page) it reads the same width at once, so a table whose box is first drawn 440 px wide or less is narrow
from its first frame and stays so (guards: the "phone layout or not from the first frame" and
"keeps the phone layout or not it drew on its first frame" cases in
`packages/ui/src/components/wt-data-table.lifecycle.test.ts`, weaker than the rule: they cover a
first draw, not a return to the page). A screen that shows a table it drew hidden calls the
table's `measureWidth()` before the next frame, which sets or removes `narrow` from the box's width
at once; the Products browser does when its products load. Without that call the layout follows a
frame after the table is first shown (guards: the "measured when shown" cases in the same file and
the "held hidden until the products load" cases in
`apps/dashboard/src/widgets/product-browser.test.ts`, weaker than the rule: they cover the call,
not a table shown without it).
A screen may style its cells on
`wt-data-table[narrow]`, as the Products tree does for its category name box. An always-open
tree can set `hide-tree-spacer` to omit the arrow gap while keeping the nesting indent.
To shade a clickable row at rest, set `--wt-table-row-background` on its cell parts. The table
still paints the hover and keyboard focus background across all cells, including pinned ones.

A tree using `flatTreeSearch` can set `filterCandidates(rows, hasFilters)` to narrow the rows offered to
search and to expanded results. When a column filter is active, its cells receive
`context.filterMatches`, the rows that passed all column filters before the tree narrows or ranks
them. The Products tree uses that set to keep and count the categories with matching products.

Set `collapseDescendants` when reopening a branch should show its children closed. Closing then
clears descendant openings from the complete parent graph, including branches hidden by filters or
search. It also clears ordinary openings when you close a flat search result. A matching descendant
keeps its separate flat result. Opening a branch opens only that branch; opening a flat search result
also opens its ordinary ancestors for when you clear the search.

With this option, filter-held ancestors have effective toggles. A deliberate closure takes precedence
over the filter's automatic opening. `isExpanded`, the row's `aria-expanded` and traversal use that
same effective state. With `rememberExpanded` and a `viewKey`, deliberate closures are saved at
`${viewKey}:collapsed` alongside `${viewKey}:expanded`; a closure wins if both lists contain a key.
Explicit opening or `revealRow` clears closures along the requested path. Missing, malformed or
blocked storage leaves the first-visit defaults. Trees without the option preserve descendant
openings and their existing search/filter behavior.

Products and Menus Structure opt into `flatTreeSearch`. Search lists only each row's own matches,
closest first, with the table's sort breaking ties. A matching branch starts collapsed; opening it
reveals filter-passing contents beneath it; matching descendants keep their flat result too.
New search text starts with collapsed results. Clearing it keeps branches opened during search
and opens their parents in the remembered tree. Closing a search branch affects that query only. The cell context's
`searchRoot` is true only for a result drawn at the top level. Those cells show the ancestor path
after the name, in muted small text, wrapping before Actions when space runs out. Expanded contents
keep their ordinary tree cells. Menu Structure shows every member path; repeated views of one
list/member share a tick through `rowSelectionKey`, while distinct memberships stay separate.
Products has one category placement per product. Its categories sort A–Z in either direction of a
product sort, with a new category's name box after its sibling categories. Products uses
`filterOpensBranch` for All products and categories: filters alone open paths to matching rows.
Their toggles change only the current filtered view. Changing a filter reopens matching paths.
Clearing the filters restores the remembered tree, including openings made to reveal a linked
category or newly saved product.
When search and filters are both active, the table keeps flat search results and their disclosures.
The person's own toggles affect only that view.

Repeated search copies share a row key. Pointer geometry and insertion marks use the rendered copy
under the pointer; keyboard reordering returns focus to the grip copy that received the key.
A menu member's tick follows its list/member identity when a live update removes one owned path
but leaves another. The open Move or Remove snapshot follows the surviving path too.

A tree also answers `isExpanded(key)`, opens or closes a branch with `setExpanded(key, expanded)`
(no event), reports the order it would draw a set of siblings in with `sortedSiblings(rows)`, and
`revealRow(key)` opens every closed branch above a row and scrolls the row into view. With held headings, Chromium rounds the scroll position to a whole pixel (measured at a device pixel
ratio of 1), which can leave a row brought in at the top edge part of a pixel under the headings;
`revealRow` then scrolls back to the whole pixel below. It corrects an overlap of less than one
pixel only, so a row taller than the view that already spans it keeps its scroll position. The
tests ran rows 30.3 px tall at a device pixel ratio of 1, each revealed from the box's end, and one
900 px row revealed while it spanned the view. A row brought in at the bottom edge gets no
correction.

Any table, flat or a tree, answers `filterValues(key)` and takes a filter choice with
`chooseFilter(key, values)` (below, "Remembered, searchable, filterable tables"). `shownKeys()`
lists the keys of the rows the search and filters show now, in a tree with the rows it keeps around
a match, and including rows a closed branch hides. For flat search, it defaults to the rendered rows.
`shownKeys({ includeCollapsedSearchMatches: true })` also includes filter-passing rows reachable
under a closed search match.

**A menu’s Structure tab** (`dashboard-menu-structure-table`) has Name, Price and pinned row
menus. The root row shows the menu’s picture and counts, and its row menu holds the top-level adds.
A member row’s key follows its member IDs from the root. A variant row adds its variant ID to its
product’s key. Sections show counts, products and variants show Unavailable when needed, and set
menus show their own price as text. Pictures stay visible at phone width.

Search matches staff names, including variants, in a flat view with paths. Filters cover availability,
price, main category, extras and options, and variants. Owned members have drag handles. Select keeps the drag
handle and checkbox together on desktop and replaces the handle with the checkbox on a phone. Move,
Remove and Done sit together. Removing a saved section, including an empty one or one selected
with other rows, asks through `wt-delete-dialog` and takes effect on **Save**. Other draft
removals show a `wt-toast` Undo bar above the Save controls. Undo restores those rows in place.
You can undo the last removal until you edit the draft again or save it.

Structure’s fixed Save and Cancel bar covers arrangement, section and folder details and this menu’s
prices. Cancel and leaving a dirty tab ask before discarding. Review and publish offers Save and
review while dirty. Included rows keep their own arrangement and take any price entered on this
menu. A refusal carrying a row or price field marks it in the table. The product editor opens over
the table and saves that product independently.

Hold a dragged row or tile near the visible top or bottom edge to reach rows outside the current
view. `DragEdgeScroll` (`packages/ui/src/drag-edge-scroll.ts`) follows the nearest scrolling box
across shadow roots, using `--wt-tap-min` for the edge band; the closer you hold to the edge, the faster it
scrolls. Each scroll refreshes the drop target. Leaving the band, releasing, cancelling or pressing
Escape ends the scrolling loop. Products, Menu Structure, shared reorder tables, the Customise
column list, the Home page tab's shortcut preview and the till's new dishes on a table's order use
this helper. Shared reorder tables keep
the moves already made when the system cancels the pointer, and put the row back when Escape
cancels a drag. Menu Structure and the shortcut preview apply their move on release. A valid
Products drop opens the Move dialog.

### Remembered, searchable, filterable tables

Dashboard main lists offer remembered column choices. `scripts/dashboard-table-customisation.test.ts`
checks literal table tags for a preference key and chooser label. It is weaker than a rendered check:
it cannot see dynamically built tags or determine whether the runtime columns offer a choice. Its
file-and-label exceptions cover dialogs, pickers, the owner's Servers and Departments/zones choices,
and tables with fewer than two movable columns. Browser tests check each added chooser.

Set `report` for one-line report rows at `--wt-tap-min` height. Mark numeric columns with
`numeric: true` to align the headings and values to the right and give digits equal width.
Sort on the raw number, even when the displayed value contains a currency sign or thousands
separator. Use `rowHeader: true` for the column that names each row in a report without a row click
action. For an always-open report tree, give the table a name, set `rowCollapsible` to return false,
and use `hide-tree-spacer`. Give the same report a separate `viewKey` on each screen that shows it.

Give a report without row selection or row controls `totalsRows` to show the report’s supplied
totals below the detail. Use a single heading row in a tree report with totals. Each total row has a
`label` for the first column and `cells` keyed by column. A total cell accepts text, numbers or Lit
markup, as when Sales by category includes its incomplete gross warning with the gross amount.
The totals stay under their headings as staff sort the details or customise the columns. Headings
and totals also show when the report has no detail rows. Make columns with totals required when
staff always need to see those figures.

A row opened with the pointer keeps its focus destination after an editor closes, without a focus ring or lifted focus background. An editor opened and closed from the keyboard returns visible focus; later keyboard navigation shows focus. Dialogs record whether the opening control had visible focus before moving into their content.

`wt-data-table` shows its empty message and `empty-action` slot alone when `rows` is empty. Products uses
`keep-toolbar-when-empty` to keep the toolbar and its configured controls above the empty message.
When the table has source rows, it draws a toolbar if `searchable` is set, a column carries a
`filter`, a column is `choosable` and the columns hold at least two movable ones (every column
but the first and a `pinned: "end"` one), a tree has an `expandAllLabel`, or the screen supplies a
`toolbar-start`, `toolbar-end` or `toolbar-search` control. A filter or search that hides every source row leaves
the toolbar available so you can change the choice.

The search box appears only when `searchable` is set. It uses the outlined `wt-input` search
field. Set `searchLabel` to name what you can find and `searchPlaceholder` when a different hint
helps. The clear action follows the page language. Server paging emits the table’s query change
when you type or clear the search. **Filters sits at the toolbar's start and
opens its panel beside the rows.** It is an icon button (a funnel) drawn before the `toolbar-start`
slot and the search box, named by `filtersLabel`, with the shared tooltip ("Icon buttons with a
tooltip", below). Its count badge counts each filter whose current choice is not "all", including
an `initial` choice; while it shows, the count follows the label in the button's name ("Filters
1"), so the name holds the drawn text axe reads (see "Accessible names"). The button reads as pressed
while the panel is open. The panel lists every filtered column, including one that is hidden. Each
section keeps its heading and choice control visible. Choose the column's "Any …" option to clear
it; Clear all resets every filter. Opening focuses the first choice. A filtered column's heading
has a coloured inset bottom line and includes the filtered state in its accessible name. The
panel's labels are supplied through `filtersLabel`, `filteredColumnLabel`, `filtersClearAllLabel`
and `filtersCloseLabel`.

While the table is at least 768px wide (`SIDE_FILTERS_WIDTH`), the panel opens in the flow at the
rows' leading side, seven `--wt-tap-min` steps wide. The rows' box narrows beside it and takes its
full width back when the panel closes; column widths held for a choice made there are let go on
closing. A press outside does not close it: its Close button, Escape inside it, or the Filters
button do, and the first two return focus to the button. In a capped table it fills the rows'
height with `overflow-y: auto`, so it and its button stay put while the rows scroll. Narrower than
768px, it opens as a full-screen popover, with Tab kept inside.
The breakpoint is fixed. The default panel width and gap leave enough room for the tree's wide
layout at 768px. [Filters sizing decision and test](../backlog/menu.md#filters-keeps-a-fixed-breakpoint).
A width change across 768px while it is open moves it to the other form, still open and with its
choices. It stays open when a choice in it hides every row (beside the no-matches message from
768px wide), so the choice can be changed back, and focus stays on the filter used, as it does when a choice brings rows back.
Toolbar controls follow their markup order at every width: Filters, `toolbar-start`,
Expand all, `toolbar-end`, search, then Customise. Put a screen-owned search field in
`toolbar-search`. Products forwards that slot through its product list and puts **List | Tree**
after the outlined Search field. At 440 px or less of the Products browser's width, List and Tree
fill a row of their own above the tools and Search shows its short label. The other controls share
a line when they fit. Search and Customise stay together and move to a second line at tighter widths.
The shared table groups Search and Customise on the final line at 640 px or less
(`STACKED_SEARCH_WIDTH`). Wider tables keep the group beside the preceding controls where it fits.
The table measures its own width, including a search forwarded through slots, so a narrow list
inside a wide page follows the same rule. Customise stays last in the drawn order and in Tab order.

Guards: the "Tab follows" and A462 Customise cases in
`packages/ui/src/components/wt-data-table.test.ts` and
`apps/dashboard/src/widgets/product-browser.test.ts`.
A frame after a width change, the table sets `stacked-search`; a hidden table measured 0 wide
has no such attribute. When first drawn, a searchable table reads its width at once rather than a
frame later, so at 640 px or less it is stacked from its first frame (guard: the "first put in" cases in
`packages/ui/src/components/wt-data-table.lifecycle.test.ts`). Assigning or removing a forwarded search in an existing toolbar updates
width tracking too. Guards: the hidden-table, forwarded-slot and "only while it is searchable"
cases in `packages/ui/src/components/wt-data-table.test.ts`, and the phone-width search-and-Customise
case in `wt-data-table.a11y.test.ts`.

Style a column's header cell by its `column-<key>` part, its sort button by `column-sort-<key>`,
and its text label by `column-heading-<key>`. Products uses these parts to align Price with
the amounts without moving the sort indicator into their space.

The table builds a `wt-combobox` from each column's `filter` descriptor. A single choice can wrap
at word boundaries through the combobox's `value` part. Several picks share one line. The
"all" row is shown as a chosen value while its empty string means no filter. A filter with
`multiple` holds any number of choices at once: its dropdown is a `multiple` `wt-combobox`, the
"all" row still first and shown chosen while nothing is ticked, and picking that row unticks
everything. A row passes it when it matches any chosen value, and it counts once in the Filters
badge however many it holds. The search box is
named `search` and each dropdown `<column key>-filter`. A row must pass every active filter and
the search to show. A column exposes text to the search with `searchValue`; a column without one is
not searched. A filter's `value` may return a list for a row that belongs under several options
at once, such as a product placed in two sections; the row shows when the list holds a chosen
option. Pass `sortKey`/`sortDirection` to choose the starting sort; the table then owns it and
emits `wt-sort-change`.

**One search rule.** The table, `wt-combobox`, the screens with their own search and the server's
searches all use the matcher in `@waitron/shared` (`textSearch`, `packages/shared/src/text-search.ts`;
the venue store registers it with SQLite as `waitron_search_rank`). A row matches when its
`searchValue` columns — its names, and on the Users screen also email and telephone — hold every word typed, in any order, ignoring accents, capitals and
punctuation. A word followed by a space or punctuation must be a whole word; the word still being
typed may be any part of one. A search of only spaces is no search, and a search of only
punctuation matches nothing. Matches are listed closest first (`compareSearchRanks`: a whole word,
then the start of a word, then the inside of one), ahead of the table's own sort, which then orders
rows that tie; `rowGroup` still comes before both. In a tree the closest come first among the rows
under each parent, and in a grouped `wt-combobox` within each group.

Give the table a `viewKey` and it remembers its sort and filter choices in the tab's session storage
— never the search text. It restores them once it has columns: a stored sort only if a current
column can still sort by it — its direction is restored with that column or not at all, so the
starting sort stands whole — and every stored filter value that is a string or a list of strings. Once its column is declared
with a `filter` (a column the chooser hides included), a stored value of the wrong shape for it (a
string for a `multiple` filter, a list for a single-choice one, as a view saved before a filter
became multi-select holds) is dropped and the view rewritten without it. Once the column offers a
non-empty options list, a stored list loses the values that list does not include, and a list left
with none is removed, so the column starts again as if nothing were stored; while the column offers
an empty list, a stored list waits unchanged, as a single choice does. A stored empty list, an
explicit "all", is kept only where the column names an `initial`. A `filter` may name
an `initial` option, which it starts on until a choice is made or restored, while the column's
options include it; choosing the "all"
option over it is then stored as a choice of its own (an empty string, or an empty list for a
`multiple` filter), so it survives a reload. A
filter choice, restored or picked, narrows rows only while its column offers it, and its dropdown
in the panel then shows it. Each time the columns change, every choice is checked against its column. A chosen
option the column's current option values no longer include is cleared, and the stored view is
rewritten without it, rather than hiding every row behind a panel choice that reads "all". A
single-choice dropdown then returns to the column's `initial` option when it names one still
offered, and to its "all" option otherwise; a multi-select list loses only that value, and returns
the same way only once it holds none. A chosen option whose column is not rendered, has no `filter`, or has
an empty option list (a screen still loading the data it builds them from) waits instead: it hides
no rows, stays in storage when the view is saved for another change, and is checked when the column
next has a non-empty list. Clear all removes those waiting choices too; choosing a column's
"Any …" option removes its own waiting choice. So one `viewKey` can serve two layouts that show different columns. A
stored "all" does not wait: it is kept only while its column is rendered with a `filter` that names
an `initial`, and otherwise cleared and the stored view rewritten without it, so a layout that
leaves the column out forgets that "all" was chosen.

`filterValues(key)` answers the values a column's filter narrows rows by now — a choice, a
restored choice or its `initial` option — and none while it narrows by "all" or its choice waits.
`chooseFilter(key, values)` chooses as a person would: only the values the filter offers now, the
first of them on a single-choice filter, and "all" when given none. The choice is reported with
`wt-filter-change` and remembered under the `viewKey`. Given one or more values, none of which the
filter offers now (which is every value while its option list is empty), it changes nothing, so unlike a restored
choice it does not wait for options to load; a column without a `filter` is left alone too.
Pass `{ remember: false }` to show a temporary choice while preserving the earlier one in the
saved view. `restoreFilter(key)` brings back the earlier choice without a `wt-filter-change` event
or new column-width measurements. A choice made by hand becomes the saved choice.
Guards: the `filterValues` and `chooseFilter` cases in
`packages/ui/src/components/wt-data-table.test.ts` and the temporary choice cases in
`packages/ui/src/components/wt-data-table.view-memory.test.ts`.

A table with `choosable` columns draws a Customise columns icon button at the toolbar's trailing
end, but only while its current columns hold at least two movable ones — every column but the first
and a `pinned: "end"` one. With one, the dialog could change nothing: that column can neither move
nor be hidden, because the last shown movable column stays shown. So a list whose only movable
column sits between its name and its buttons draws no Customise button. A
stored choice is kept meanwhile and applies again when the columns offer a choice; one that hides
that single column leaves it shown. An open dialog closes when the columns stop offering a choice.
`isColumnShown(key)` reads whether the column is displayed after applying the saved choices.
The dialog lists every column in table order. A column the person can hide has an eye control. A
column that can never be hidden — the first column, any
`pinned: "end"` column, and a column with no `choosable` — has no eye: its row says
`alwaysShownColumnLabel` ("Always shown") in muted text where the eye would be. The first and the
pinned columns are fixed in place, with no drag handle; an empty space of the handle's width stands
in its place, so every column name starts at the same point. Other columns move by pointer drag or
by the handle's arrow keys. While you drag a column, a copy of the grip and name follows the pointer
within the movable rows, and a dashed gap shows where it will land. Release over a movable row to
move the column. Release elsewhere, cancel or close the dialog to return every row to its original
position. The dialog's Restore defaults button resets order and visibility. Escape closes it and
returns focus to the trigger. The first column remains shown, and the last visible movable column
cannot be hidden: its eye stays, checked and disabled, with `lastShownColumnLabel` ("Keep at least
one shown") under its name, which the eye names as its description (`aria-describedby`). Being a
disabled native checkbox, it is out of the tab order. Guards: the chooser cases in
`packages/ui/src/components/wt-data-table.test.ts` and the Customise cases in
`wt-data-table.a11y.test.ts`. A hidden column keeps its filter in the Filters
panel, which keeps narrowing rows, and search still reads it; it stops sorting the rows while
hidden, but `sortKey` still names it, so showing it again restores the sort. With a `viewKey`,
visibility is remembered per browser in local storage under `<viewKey>:columns` as
`{ [column key]: boolean }`, and order under `<viewKey>:column-order` as a list of keys. Unknown
stored keys are ignored and newly added columns take their declared place. Sort and filter memory
remains in session storage. Blocked storage and malformed JSON leave the defaults in place.
Clearing `viewKey` returns the table to its default columns, order and filters; the stored choices
stay and come back with the key, and the sort stays. Turning `searchable` off clears the search text.

For a list searched and paged by the server, pass `serverPaging` with a zero-based `page`,
positive `pageSize` and `total`. For example, `{ page: 1, pageSize: 50, total: 2314 }` draws
“51–100 of 2,314”. Pass only that page's flat rows. The table keeps their order and leaves their
searching, filtering and sorting to the server. Existing tables leave `serverPaging` unset.

The server mode emits `wt-query-change` after its columns and remembered choices are ready,
then when its effective query changes. Its detail carries `search` (including trailing spaces),
`sortKey`, `sortDirection` and `filters`. A hidden or unavailable sort column gives an empty
`sortKey`; the caller chooses its fallback. Filters carry their effective single value or list,
including an initial choice. Receiving rows, a total or a loading state does not request another
query. The existing sort and filter events continue too. Listen to one query path to fetch pages,
and reset the page when that query changes.

Previous and Next emit `wt-page-change` with `{ page }`. Update `serverPaging` when you receive
the requested page; the table neither changes it optimistically nor remembers it in storage.
`pageRangeLabel(from, to, total)`, `previousPageLabel` and `nextPageLabel` supply localized words.
Both buttons wait while `loading`; the first and last page disable their unavailable direction.

`TableRequestController` from `@waitron/ui` owns a list's request state. Give it an injected
page-read callback; call `setQuery` for changed search/filter/sort/locale values and `move` for a
page event. It waits 200 ms after typing, resets changed queries to page zero and ignores equal
queries. `reload` retains the query/page for an action refresh. Set its page to the returned page
through `move` when the server clamps it, so live reads also watch the corrected page. After a
refused page move, restore `page` to the page still shown so Next can retry. A new filter stays on page zero after a refusal; paging against the old rows retries that
new query first. It cancels its timer on disconnect.
Keep observation and error recovery in the query layer: the next watch replaces the old one.
Do not release the old observation during the typing delay, or a read's recovery can lose its
failure history. Keep existing rows while a request is pending.

The callback owns how the whole dataset is searched and sorted. Users filters and ranks in SQL,
sorts matching scalar keys with the shared locale/decimal comparator on the server, then projects
at most 50 people. Its text keys use translated role/status labels, including empty/no-role values;
role labels and returned role ids share role-id order. Search uses names, email and telephone in
that fixed order, independent of the column layout. Equal sort keys keep the incoming SQL
name/id order; hiding the sorted column returns to display-name ascending order. The returned page includes the matching count and whether any person exists, so an
empty venue and an empty filtered result retain their different actions.
A large table, such as bills or orders, must sort in SQL or be measured before adopting this
in-memory key sort. The shared request controller makes no assumption about the callback's sort.

Orders uses the same controller with SQL sorting by Opened, Invoice or Total, after word-search
rank. Returned invoices uses it with 50-row SQL pages, matching totals, word-search rank and
First received sorting; its saved view is `waitron.returned-invoices.table`. Bills from before a
switch or restore loads every row at once, with no paging or sorting; its saved view is
`waitron.copied-bills.table`.

Put a date range or another screen-owned filter in `filters-start`, and its visible chips in
`toolbar-bottom`. Add its active count through `externalFilterCount`. A slotted control offers Filters even when
no column has a filter or no rows are visible. Clear all emits `wt-filters-clear` with an empty detail
object, so you can clear those controls along with the column choices. In server mode, the toolbar and filter
panel also remain available during loading and errors. At phone width, opening Filters
focuses its first slotted field when present, and Tab stays within the panel, including native date
fields' own segments.

Every list a dashboard screen or dashboard module shows as its main content with `wt-data-table`
offers customisation for every column except the one that names the row and the one holding the row's
buttons, which are always shown. A column starts shown unless the screen has a reason to hide it
(the adjustments report hides its people table's Approvals given and its entries table's Credited
to, `packages/adjustments/src/dashboard/adjustment-report-screen.ts`); the table passes translated dialog labels, the two
"always shown" and "keep at least one" words included, and a `viewKey` of its own. A table inside a
dialog or picker does not offer customisation, a list whose only other column is its buttons
(servers) has nothing to offer, and a list with one column between its name and its buttons shows
no Customise button, as above; the Departments and zones list offers none, by the owner's choice (A718).

In tree mode the table keeps a match's ancestor rows and tells each cell, via its second argument's
`ancestorOnly`, whether the row is present only to hold a descendant's place — mute those with a
`part` on the cell.

A tree row for which `rowJoinsParent` returns true is drawn as part of its parent's row: at its
parent's indent rather than a level deeper, on a band of `--wt-color-bg`, while its `aria-level`
still puts it a level down. The Products list draws a product's variants this way, and keeps them
in the order the product holds them whatever sorts the table, through `rowKeepsChildOrder`;
`sortedSiblings` answers that order too. The toggle
button a branch row draws when its `rowActivation` is not `"toggle"` carries `part="tree-toggle"`,
so a screen can restyle its arrow (colour, size, where it sits in the button); its width, and at
phone width its start margin and start padding, belong to the table (above). `rowToggleParts` adds part names after it, so a screen can style one
kind of row's toggle apart from another's: the Products list names a product's toggle
`variant-toggle` and makes only that one small and muted. In tree mode the
heading over the tree's column is wrapped in `part="tree-heading"`, so a screen can line it up with
what its rows draw there. Supply `rowControls` to render controls in the leading column shared with
selection checkboxes, outside tree indentation. Name that column with `rowControlsLabel`.
Products lines the photo or colour square, visible columns and row controls up with the first
line of the name. Structure uses `rowControlsAlign="center"` for its name-and-count stacks.
The top-level section arrow sits beside its grip. The menu's own arrow sits over its empty grip slot.
Each level steps in 18 px on desktop and 12 px at phone width. The picture follows the arrow.
Included products and their variants use regular ink. Counts and the included-menu note sit beside
the name on desktop and below it on phones.
In Select mode, the header's native
checkbox and each row's checkbox line up. Grip and checkbox sit side by side in the wide Products
Tree and stack at phone width. Controls without selection keep their horizontal centering when `rowControlsAlign="center"`.
Put a full-width lower toolbar in the
`toolbar-bottom` slot; Products forwards that slot for its selection bar. A control that is not
a column's filter but belongs with the filters goes in the `filters-start` slot, at the top of the
Filters panel. Menus puts its Status dropdown there.
For a filter that supports a badge and Clear all, supply the count and handle the reset in the screen,
as Menus does. The table remembers column choices under `viewKey`.

In Select mode, put selection checkboxes and drag grips together in the leading column, before
the tree arrow and indentation. Leave a blank grip on All products and a category being added;
outside that mode, draw no grip or its space and allow no drag. In the name column, first comes
the table's arrow or its blank space, narrower at phone width as above.
Last comes a slot a product photo wide: on a category
row it holds the category's colour square, centred, and on All products the venue's default colour
square, an empty outline when there is none; on a product row, the product's photo with a
colour ring, or a filled colour square when it has no photo. Both use the product's own colour,
falling back to its category's inherited colour, then to the venue's default; without any of them
the frame is empty. A category with no colour of its own shows the colour it inherits the same way:
from the nearest coloured category above it, else the venue's default, else an empty outline.
Both inherited and own colours use a solid ring or a square filled to its edge. The accessible name
gives the source of an inherited colour (`folders.edit_color_inherited`,
`product.edit_named_inherited`), naming the category or All products. The picker shows **Inherit**
with the colour it would use. Clicking
the product slot opens the product's Edit dialog with its photo field focused. Category squares and
All products' square open their colour picker directly. On a category being added or renamed the slot holds the name box's colour square (below). No row draws a folder icon, though the picture that follows the pointer while you drag
a category keeps one. Then come `--wt-space-3` and the name. So on those rows names step in by the
table's indent per level whether the row is a category or a product, and the Name heading, which
moves with the mode, sits over the All products name. Each row's colour square sits at its own row's
indent, one step in per level, rather than every square sharing one column (owner, 2026-10-08, A415).
In Products a colour square, photo or placeholder draws at 36 px, or 30 px when the table is narrow.
Its button or link is at least `--wt-tap-min` wide and runs from the top of the row to the bottom,
including on All products and a category being named. In the phone List, labels go below
the name. The category path joins them when its column is hidden in Customise. In the phone Tree
the counts stay visible under category names. Price ranges and units can wrap. Phone Select gives the
name the space of the Price and Available columns while keeping the current filters.
The Structure tree keeps its photo and icon frames on phones. They measure 36 px at desktop width
and 30 px when the table is narrow. The phone checkbox takes the place of the drag grip in Select.
A variant's row draws no grip. Its photo and name sit one step further in than the product's.
The square shows the variant's photo or the product's photo and opens the variant's editor at its
photo. Names wrap within their cells. On a phone, the category name field sits beside the swatch,
with the counts above the field. It can use the category row's empty Price and Available cells
as far as the pinned Actions column. In the narrow Tree, Select stacks each grip below its checkbox
in the leading column.
The square shows the category's own colour, else the nearest coloured category above it or the
venue's default. The named chooser starts on **Inherit** when the category has no colour of its
own. Choose **Save** to apply a colour. Tab moves on from the name field.

Use `wt-modal` for an add or edit form. Its fields stop at `--wt-form-max-width` (see "Structure"
above). Give it a `size` chosen by its content:

- `size="compact"` (`--wt-modal-compact-width`, 448px): a confirmation, or one or two short fields.
- `size="standard"` (`--wt-modal-standard-width`, 672px): an ordinary editor. Its body holds a form
  at the form width beside a classic scrollbar (17px allowed for it).
- `size="wide"` (`--wt-modal-max-width`, 1024px): a table wider than a form, a side-by-side layout,
  an image grid, or a toolbar that needs one line.
- `size="full"`: the viewport less the side margin (`--wt-modal-inline-margin`) on all four sides,
  in width and in height; for an editor that takes the place of a page (the floor plan editor), or
  a window framing a whole page (About Waitron).

A modal given no size, or a value not listed, is wide. Choose one anyway, so a reader can see the
choice; do not widen a modal past what its content needs. Each size is bounded by the viewport less
the modal's side margins, so on a phone every size is the same width (measured at 390px and 320px
wide). Each size but full reads only its own
token: an ancestor's `--wt-modal-max-width` resizes an unsized or wide modal and leaves a compact or
standard one alone, and to resize one compact or standard modal you set its own size token on it;
full has no size token. A size is not
passed down: a wide or unsized modal opened inside a compact, standard or full one is still wide. Changing
`size` on an open modal resizes it, and the property is reflected to the `size` attribute.
Guards: the size cases in `packages/ui/src/components/wt-modal.test.ts`, and the order of the sizes
and the standard modal's room for a form in `packages/ui-core/src/tokens/structure.test.ts`. Unless
given `height="medium"` (below), the compact modal fits its content, up to the viewport height less
24px top and bottom margins, and standard and wide modals keep that full height even with short
content. On the till, while a device's own keyboard covers the page, every size fits the part
still visible (`--wt-keyboard-top`, `--wt-keyboard-inset`, set by
`apps/till/src/state/keyboard-inset.ts`), and its top and bottom margins shrink to `--wt-space-2` (a `full` modal keeps its side margin when
that is smaller).
Guard: `packages/ui/src/components/wt-dialog.keyboard-inset.test.ts`.

Choose the height separately from the size. `height="medium"` (`--wt-modal-medium-height`, 32rem,
512px at the default text size) gives a modal of any size one fixed height, for a short notice or a
short form whose content can grow a little (the Routes tab's cell editor). It is not shrink-to-fit,
by the owner's decision of 2026-10-15: a dialog that followed its content would change size as rows
are added or removed. When the content outgrows it the body scrolls and the footer stays put; with
short content the dialog keeps its height and the footer stays at its bottom. Like every size it is
bounded by the window less the modal's top and bottom margins (402px tall in a 1280 × 450 window,
at every size). `height` takes only `medium`: unset, or any other value, keeps the height the size
gives, so a compact width at full height cannot be asked for. The property is reflected to the
`height` attribute, and changing it on an open modal resizes it. Guards: the medium-height cases in
`packages/ui/src/components/wt-modal.test.ts`, and the token's value in
`packages/ui-core/src/tokens/structure.test.ts`.
Its side margins (`--wt-modal-inline-margin`) and the inline padding of its body and footer
(`--wt-modal-inline-padding`) are 24px from 800px wide and shrink on a phone to 4px and 12px, so the
width goes to the content. That padding is never less than half the help badge's target
(`--wt-help-badge-target`), so a badge hanging off a full-width field stays inside the modal: on a
phone it is 12px on the dashboard, whose target is 24px, and 16px on a till, whose target is 32px
(`packages/ui/src/components/wt-help-tooltip.till-size.test.ts`). They are fluid `clamp()` values rather than a breakpoint because a media
query cannot read a custom property, and the no-hardcoded-chrome guard
(`packages/ui/src/no-hardcoded-chrome.test.ts`) refuses a literal `px` or `rem` breakpoint in a
`packages/ui` primitive. Unlike `wt-dialog`, its width is not held to 90% of the viewport. As in `wt-dialog`, the body scrolls
independently, so your footer actions stay visible; unlike it, the body is a Tab stop even when it
does not scroll, and the modal opens with focus on its body. It uses the raised surface and shadow tokens:
white in the light theme, with the matching dark surface in the dark theme. Put `wt-form-actions` in
its `footer` slot to keep Cancel on the left and Save on the right. The dialog then shows that row's
message in its footer, on its own line directly above the buttons and aligned to the start, so it
stays in view however long the body is and the body is not scrolled to it (owner, 2026-10-17,
A849). This needs the `wt-form-actions` itself in the footer slot: one wrapped in another element
shows its own message inside its row. One placed in the body shows its own message above its
buttons and stays at the bottom of the body's view while what is above it scrolls. When the body
is scrolled past the row, the dialog scrolls a changed message into view — except when it changes
from an `input` event inside the dialog until a zero-delay timer the dialog then sets has run, which it
takes to be the form re-checking that edit. Only an edit that fires `input` counts — typing, a
native list, a tick box; a `wt-combobox` choice, a `wt-number-stepper` −/+ button and
`wt-price-input`'s unit button fire none, so a re-check they cause is still scrolled to:

```html
<wt-modal heading="Add printer" size="compact">
  <wt-input name="printer-name" label="Printer name"></wt-input>
  <wt-form-actions slot="footer">
    <wt-button slot="cancel" variant="secondary">Cancel</wt-button>
    <wt-button variant="secondary" disabled>Save</wt-button>
  </wt-form-actions>
</wt-modal>
```

Save opens quiet and disabled; bind it with `saveActionState` as shown under Forms.

Opt into `fixed-heading` on `wt-dialog` or `wt-modal` to keep the heading, description and help
above the scrolling body. Opt into `sticky` on `wt-tabs` to keep its strip at the top of that
scroller; the strip uses the dialog surface and leaves scroll margin for focused controls.
Both options default off. An editor rendered through another shadow root can supply its own
action template to the modal footer, keeping handlers and draft state with that editor.

Use the shared `tickList` and `tickListStyles` from `@waitron/ui` for the Add products pattern.
Include `baseStyles` in the component for the shared keyboard focus ring and row sizing.
On a narrow phone, the outlined search wraps below the other filters. **Select all listed**
changes only visible choices that can be ticked. The count includes choices hidden by filtering or
shown disabled. Supply the picker's wording and keep the selection in the caller's draft. Add
products puts the count beside Cancel and Add in a block stuck to the bottom of the scrolling body.
Set `--tick-list-footer-height` on the host to leave room for the sticky footer when a row receives
focus.

Use `tickListRows` with `tickListStyles` in shorter groups such as equipment assignment,
**Profiles staff can switch to** and the scheduled versions in the live-declarations dialog.
Give the group a fieldset and legend. Put the reason under the unavailable choice's name
and associate help and validation messages with the field they describe.

The setup wizard is not a modal: its screens sit in a raised column centred on the page, with the
Waitron logo at the top of every screen (owner decision 2026-09-28, C39).

**A page with a persistent view and one reused `wt-modal` for every edit action** (a settings-style
screen editing itself, as opposed to a list opening a modal per row) has one more thing to get
right: the underlying native `<dialog>`'s `close` event lands asynchronously relative to the
`open` property change that triggers it. If your own code (Cancel, or a successful Save) already
switched to a different mode/state _before_ that pending `close` event arrives — because the
caller opened a new edit right after closing the old one — a plain `@wt-close=${() =>
closeHandler()}` will stomp the newer state back to closed. Reproduced only under real timing load
(passed reliably in isolation, failed intermittently in the full suite) — arm a flag when _you_
close the modal programmatically, and have the `wt-close` handler consume-and-ignore it once,
rather than unconditionally acting on every `wt-close`:

```ts
#closingModal = false;
#closeModal(): void {
  this.#closingModal = true;
  this.#edit("view");
}
// in the template:
// @wt-close=${() => {
//   if (this.#closingModal) { this.#closingModal = false; return; }
//   this.#edit("view");
// }}
```

See `apps/dashboard/src/screens/profile-screen.ts` (`#closeModal`) for the full pattern and
`profile-screen.test.ts`'s "a stale close from the previous modal never reopens or reverts a newer
one" for how to reproduce the race deterministically (dispatch the delayed `wt-close` by hand
rather than depending on timing luck).

Since 2026-09-24 `wt-dialog` itself drops a close report that arrives while its native dialog is
open again, so a modal reopened before the report lands no longer emits `wt-close` at all
(`packages/ui/src/components/wt-dialog.test.ts`, "stays open, and reports no close, when shut and
reopened within one task"). A report for a dialog that is still shut does arrive, so a handler that
turns `wt-close` into a Cancel checks that it is still meant to be open, as
`apps/dashboard/src/widgets/product-editor.ts` does. The exception is a dialog with `dismissible`
off whose `open` is still true: `wt-dialog` shows it again and sends no `wt-close`.

You can set `open` while the component is detached; it opens after attachment. Cancelling that
opening before attachment leaves it closed. A late native close report from an earlier opening
does not cancel that new opening.

Set `open` to show or close the modal. Handle button clicks in your form and listen for `wt-close`
to handle dismissal, including Escape. The native dialog keeps focus inside while open. In Chromium,
on close the browser hands focus back to whatever had it when the dialog opened, including an
element inside another shadow root. That is the button that opened the dialog only if the button
still had focus then; a screen that opens a dialog after focus has moved on hands focus back itself
if it wants it elsewhere.

A dialog taken off the page and put back hands focus on close to what had it as it was put back, not
to what had it at opening; while that can take focus, it goes ahead of any `opener`.

In Chromium, when the element focus is handed back to (what had it at opening, or as the dialog was
put back) was removed, disabled or hidden while the dialog was open, or was the page body,
the browser leaves focus on the page body or inside the closed dialog. In that case `wt-dialog` (and `wt-modal`) moves it: to `opener`, an optional property
a screen may set to the element focus should go to instead (usually the button that opened the
dialog, or one standing in for it), when that is still on the page and takes focus (a host that
passes focus into its own shadow root counts). Otherwise it walks outward from the element that had
focus at opening, or from the dialog when that element is gone or the page body had focus at opening. At each
enclosing element it tries every element inside it the Tab key can stop on (`packages/ui/src/tabbable.ts`), in
document order with a host's open shadow root before its own children, skipping the dialog; then the
enclosing element itself, when the Tab key can stop on it. The first that
takes focus keeps it. So after a put-back with no `opener`, focus can land on an earlier tab stop
beside the button that opened the dialog rather than on that button. When none of those takes focus,
focus stays where the browser left it. This
happens before `wt-close` is sent, and for a close by setting `open` false it has happened by the
time that update completes, so a screen that hands focus back itself, from `wt-close` or after the
update, still has the last word. A screen whose own hand-back runs only when focus has been lost
usually no longer sees it lost, because the dialog has already moved it; it still does when nothing
takes focus. Cases: `packages/ui/src/components/wt-dialog.test.ts`, and for a hand-back after the
update the describe block "focus after the unit form opened from the unit chooser closes" in
`apps/dashboard/src/screens/products-screen.test.ts`. Use `wt-dialog` for a compact confirmation.

Variant- and state-like properties (`variant`, `size`, `align`, `name`, `raised`, `disabled`,
`loading`, `decorative`, `checked`, `invalid`, `open`) all reflect to attributes, which is what makes
`:host([variant="..."])`-style styling possible — see "Adding a primitive" below.

The `inherit` arrow is built in. Importing `@waitron/ui` also registers the shared icons in
`packages/ui/src/components/wt-icon.ts`: `MENU_ICONS`, `check`, `home`, `chevron-left`,
`chevron-up`, `chevron-right`, `search`, `card`, `cash`, `undo`, `printer`, `page` (a page with lines, for a full invoice), `card-clock` (a card whose corner holds a clock, for paying later), `close`, `pencil`, `choice-check`, `dropdown-chevron`, `padlock`, `column-grip`, `menu-section`, `menu-filter`, `clock` and `backspace`
(a tag pointing left with an ×, which every till keypad draws on its backspace key). Register other
icons in the consuming app using `registerIcons`; a name an app registers again replaces the shared drawing there, as the
dashboard's `search`, `undo`, `close` and `pencil` do.

```ts
import { registerIcons } from "@waitron/ui";
registerIcons({ "my-icon": "M2 8 L6 12 L14 4" });
```

Register the other names used by primitives, such as the `wt-row-actions` kebab icon, in each
consuming app so they draw there. `grep -rn "registerIcons(" apps` lists the registrations.
On 2026-10-01 the production ones were `apps/dashboard/src/main.ts`
(registering `DASHBOARD_ICONS` from `apps/dashboard/src/icons.ts`, whose header carries the Material
Symbols attribution), `apps/till/src/till-app.ts`, `apps/till/src/widgets/station-queue.ts`,
`apps/till/src/widgets/menu-browser.ts` and `apps/setup/src/setup-app.ts`. `chevron-down` and
`check`, which `wt-combobox` and `wt-colour-chooser` draw, are `DROPDOWN_ICONS`
(`packages/ui/src/components/wt-combobox.ts`, exported from `@waitron/ui`), which
`DASHBOARD_ICONS` spreads in and the till's `till-app.ts` and setup's `setup-app.ts` register;
`@waitron/ui` also registers `check` itself, so the tick draws without the app's registration.
Each app's
`src/dropdown-icons.test.ts` mounts a `wt-combobox` and checks that its chevron and its chosen row's
tick draw: the till's and setup's import the app module, so they check the app's own registration;
the dashboard's registers `DASHBOARD_ICONS` itself, so it checks the icon set, not that `main.ts`
registers it. `hamburger` and `kebab` look similar in the abstract ("reveal more") but mean
different things at different scales: hamburger opens the whole app's navigation (used once);
kebab opens a small menu of actions for one specific item (used once per row/card). Giving the
wrong one to either reads as a UI mismatch — a per-row menu answering the "open navigation" icon,
or the nav toggle looking like just another row's overflow menu. The till's top-bar More menu is a
hamburger (`apps/till/src/widgets/till-shell.ts`, registered in `apps/till/src/till-app.ts`): it
holds the screen's own navigation and tools, not one item's actions. Kebab stays for one row's or
one card's actions.

### Selection mode

When you need to act on several rows together, give the list a **Select** button. Show
checkboxes only while selecting, with an action bar for the selected count, actions and
**Cancel**. At rest the table gives ticked rows a teal wash across every cell, including the pinned
actions cell. Clear the selection when you navigate. Most lists also clear it on search or filter
changes. Products and Menus Structure retain eligible ticks across those changes so you can gather
rows from several searches; their count includes hidden ticks, and Select all acts only on rendered
eligible rows. Cancel clears the selection and exits
selection mode, restoring the ordinary toolbar. It does not cancel a Delete you have
already requested.

On Products, name the mode button Select (Seleccionar in Spanish). The mode shows selection
checkboxes and drag grips; a drag files rows into a category and keeps the table's name sort.
Put the checklist icon button after Filters and before Search. Show its pressed state while
selecting. Pressing it again clears the selection and leaves the mode.

In Products, Menus Structure and the Products sold in… pop-up in Units, use the dashboard layout of
`wt-selecting-header` directly below Search. Keep the header mounted and open it when you enter Select mode. It sticks to
the top of the scrolling area and announces the count. Escape clears a filled Search first.
Pass the count, Cancel and More actions labels in the current language. Use `cancel-accessible-label`
when another Cancel on the page has a different purpose. Pass action IDs, labels and any destructive,
disabled or loading states. Set `empty-selection` at zero so an unavailable destructive action keeps
its danger colour. Handle `wt-selecting-action` using its `detail.action` ID.
Units calls `focusAction(id)` before opening its destination picker so the dialog can return focus
to Move to… on browsers that leave focus where it was after a click.
On a narrow table, the count and Cancel go on the first line. The first ordinary action and any
destructive actions stay visible below, with the remaining actions under More actions. A busy
action in that menu shows a spinner both on its row and on the menu trigger while it runs. The menu
trigger is disabled when every action inside it is unavailable and none is running.
A table counts as narrow when the bar above it has 640 px or less inside its side padding, measured
in whole pixels. The bar measures it when it opens, or when it takes the dashboard layout while
open, so it is drawn in the right layout from its first frame; a later width change takes effect a
frame after it. Guard: the opening, hidden-pane, reopening and layout-switch cases in
`packages/ui/src/components/wt-selecting-header.test.ts`, weaker than the rule: the phone-width case
checks that a later width change arrives, not that it arrives within a frame.

Guard: `scripts/dashboard-selection-bar.test.ts`, weaker than its name. It looks for a literal
table selection binding, a live count and a button with a known action word in the same source
file. It can miss counts with unfamiliar wording, buttons whose labels are set through a property,
and controls assembled across files. It can flag an unrelated action in a file that also draws a
live selection count.

In Products, the Move to…, Mark available, Mark unavailable, Change takeaway VAT and Delete
actions work on the ticked rows. Enable availability and takeaway VAT changes when the selection
includes products. Offer Change takeaway VAT where the venue's area charges it. Those actions
include products inside ticked categories and subcategories, even when search or filters hide
them. The count states how many ticks are hidden.
Keep Customise after Search in the toolbar. A successful category batch briefly shows its product
count at the bottom. A refusal there stays until Close, Done or another availability change. A
correction recorded by **Change takeaway VAT** stays there, with **Download the report**, until
Close or the next notice.
In Tree, Select all ticks rendered rows that match search and filters. A category drawn to show
a matching product keeps its individual checkbox so you can choose the category itself.
The All products row has a named chevron: closing it closes every category and product branch;
opening it shows only its own level. Products has no Expand all button. A saved closed root stays
closed on reload; an explicit category or product reveal opens only its ancestor path.
Until Products first loads, it shows a loading message or a failure with **Try again**.
After the first load, a failed table read shows its message and **Try again** above the rows you already have.

Leave the mode with **Cancel** or Escape. A valid drop opens the Move dialog with its destination
selected, including **No category** when you drop on **All products**. Review any changes to
preparation stations and choose **Move** to save.
Cancel clears the selection and returns focus to Select.

For example, selecting Drinks and Bread shows **2 selected** and lets you move both in one
step. Confirm destructive actions in a `wt-modal` with a `danger` button. Keep a refused
action open and show its message at the bottom of the form, so you can correct the choice.
A refused move, drop or rename also leaves a message above the table. A refused category name
comes into view with its field message.
For folder deletion, read what every selected folder contains before enabling Delete.
When the selection is only folders with no products, subfolders or routing rules (cells on their
rows in the routing grid), they are deleted without asking; when they hold only routing rules, the
confirmation gives the rule count and asks
nothing about contents; otherwise offer moving their contents up as the default, reversible choice.

### Status badges (`wt-lozenge`)

A status badge is a short word or two in a fully rounded soft tint, with no icon and no border
except under forced colours (see "Forced colours", below). A badge never grows past the box that
holds it. It stays on one line and words too long for the box end in an ellipsis, so a screen gives
it room for its longest translation, or sets `wrap`, which lets the words run onto more lines with
corners as round as a one-line badge's (Find a bill sets it on a document's kind). It has five tones:

- `neutral` (grey): a plain fact, such as "Note required" or "Unavailable".
- `current` (blue): what is current or in use.
- `success` (green): something going well, such as "Working now".
- `warning` (amber): something that needs a look.
- `danger` (red): something that failed, or money going back, such as "Refund".

Pick the tone from what the badge says, never from the screen it sits on, so the same words take the
same colour everywhere. The words carry the meaning; the colour only repeats it.

A badge after a name (Products on a wider screen, Options, Cancel and discount reasons, and the
Themes card's Name cell) sits
`--wt-space-2` after it on the same line when it fits, starts its own line flush with the name when
it wraps, and does not make the name's line taller.

A badge may draw as plain text where a tight phone row needs it (Products on a phone): an ancestor,
or a `::part` rule on the badge, sets `--wt-lozenge-plain: true`, which drops the ground, padding and
rounding and keeps the tone's text colour, in browsers that support style container queries.

These are not status badges: count badges (`wt-count-badge`), pill-shaped buttons such as filter
chips, plain-text details such as "Credited in part", the floor card's Reserved mark and the floor's
warning chips and marks, Products' allergen mark, a fact about the dish, and the status dot before
a status word (`dashboard-status-dot`).

`scripts/status-badge-styles.test.ts` refuses a `.pill`, `.badge` or `.tag` class, or a `pill`,
`badge` or `tag` part, in a `css` rule outside `wt-lozenge`, bar the files it lists with a reason.
It is weaker than its name: it reads, as text, every template tagged `css` in `.ts` files under
`apps/` and `packages/`, other than tests and `src/testing/`; a badge drawn under another class
name, through a `${…}` expression or `unsafeCSS`, in a `style` attribute, a `<style>` element, a
`.css` file or a template with another tag passes.

### Icon buttons with a tooltip (`wt-icon-button`)

Use `wt-icon-button` for a plain action or toggle, as Products and Structure do for Select.
Give it a localized `label` and an `icon`; bind `.pressed=${state}` for a toggle, including its
initial `false`, and omit it for an action. Set `disabled` while the action is unavailable.
The consumer changes the pressed state; the component emits the native click once.

Native controls with their own count or trigger paths retain `iconButtonStyles` and
`trackIconTooltip`: the table's Filters and Customise buttons, the till's menu Filter, and the folded sidebar strip.
The primitive reuses the same helpers
(`packages/ui/src/icon-button.ts`, exported by `@waitron/ui`): at
least `--wt-tap-min` each way, with the toolbar's border and surface, and pressed —
`--wt-color-primary` border, `--wt-color-surface-lifted` fill, `--wt-color-primary-text` icon —
while the button's `aria-pressed` or `aria-expanded` is `true`; disabled, it is drawn at
`--wt-opacity-disabled` with the default cursor, as the Structure tab's Select is while a change is
being saved. Its name is its `aria-label`. An
`aria-hidden` `.icon-tooltip` inside it repeats that name (the Filters button's tooltip leaves out its count) on one line under the button, from its leading edge, on keyboard focus,
and on hover where the primary pointer can hover (a touch screen leaves a tapped button in
`:hover`), drawn above a sticky table's headings. It stays shown while the pointer is on the tooltip
itself, and an invisible strip covers the gap between it and the button (WCAG 1.4.13's hoverable
condition); a hidden tooltip is `display: none`. Bind `trackIconTooltip` to the button's
`pointerenter`, `pointerleave`, `focus` and `blur`: while the pointer is on it or it has focus,
Escape hides the tooltip, which can show again once both have left (WCAG 1.4.13). Binding it also
means a click on a showing tooltip does not press its button. Customise and the till's menu Filter anchor their tooltips at
the trailing edge to keep it inside the screen. The folded sidebar's strip buttons have their own resting, open
and current look and the tooltip beside them (Dashboard sidebar navigation). Guards:
`packages/ui/src/components/wt-icon-button.test.ts`, its sibling axe suite,
`packages/ui/src/icon-button.test.ts`, `packages/ui/src/icon-button.touch.test.ts`, and the tooltip cases in
`packages/ui/src/components/wt-data-table.test.ts`,
`apps/dashboard/src/widgets/product-browser.test.ts`,
`apps/dashboard/src/screens/menus-screen.a11y.test.ts` and
`apps/dashboard/src/dashboard-app.sidebar-fold.test.ts`.

### Password visibility

For a password, PIN, passphrase or provider secret, set `type="password"` on `wt-input`.
Bind `.passwordVisibility` with localized `show` and `hide` button names and `shown`
and `hidden` announcements. Use a distinct button name for a confirmation field. If a form
resets and keeps the same field and value, call `maskPassword()` to hide revealed text.

### Accessible, clickable labels (`wt-input`, `wt-textarea`, `wt-price-input`, `wt-number-stepper`, `wt-switch`, `wt-slider`, `wt-combobox`)

All of them associate their visible `<label>` with the control through a real `for`/`id` pair —
not by wrapping the control inside the `<label>` — so the existing layout and font sizing stay
untouched. A named `wt-input` or `wt-combobox` uses that semantic name for its `name` and `id`. An
unnamed legacy input, an unnamed combobox, every `wt-switch` and every `wt-slider` use a
module-level counter (`wt-input-N` / `wt-combobox-trigger-N` / `wt-switch-N` / `wt-slider-N`).
A named `wt-address-lookup` likewise uses its name for its input's `name` and `id`; an unnamed one uses a counter (`wt-address-lookup-N`).

- `wt-input name="email"`: `<label for="email">` + `<input id="email" name="email">`. The label
  supplies the input's accessible name through that native association, while automation and
  password managers receive a stable field purpose instead of a generated component id.
- `wt-switch`: `name` forwards your semantic field name to the native input; unnamed switches
  omit it. The same `for`/`id` pairing is what makes clicking the visible label text toggle the
  switch. Because the control also carries `role="switch"` (re-purposing a native checkbox), its
  `<input>` _additionally_ sets `aria-label` directly from the `label` property, so the accessible
  name doesn't depend on how a given screen reader resolves a `for`/`id` pair against a
  non-default role.
  A click on the knob (drawn over the input), the gap beside the label, or the space above and
  below the label is handed to the input, so the switch flips once, sends one `wt-change`, and a
  listener above the switch in the bubbling phase sees one click. A click in the empty space a
  container stretches the host into past the label does not flip it (W76).
- `wt-combobox`: the visible `<label>`'s `for` points at the inner `.trigger` button's `id`, which
  is the `name` when one is set and a generated `wt-combobox-trigger-N` otherwise. The trigger also
  carries `aria-labelledby` pointing at that same `<label>` and then at the trigger's own icon (when
  it has a named one) and text, so the accessible name does not depend on the `for`/`id` pair alone
  and ends with the trigger's own text (see "Accessible names").
- `wt-colour-chooser` gives its `.trigger` the same id (`wt-colour-chooser-trigger-N` when unnamed);
  its label names the trigger through `aria-labelledby`, not `for`.
- `wt-textarea`, `wt-price-input` and `wt-number-stepper` follow `wt-input`: the label's `for` is the
  control's `id`, which is the `name` when one is set and a generated one otherwise.

This is a fix, not the original shape: both primitives used to render `<label>` and the control as
unconnected siblings — no `for`/`id`, no `aria-label` — which left every `wt-input` silent to a
screen reader and made `wt-switch`'s visibly pointer-cursored label inert on click. If you add a
labelled primitive, follow this pattern, not the unconnected-siblings one.

A closed pick-several field lists the picked names in the option order. If the names run out of room,
it shows the longest run of whole names that fits beside a muted `+N` for the names still hidden.
For example, you might see **Manager, Staff +1**. Open the list to see and change the picks.
The field’s accessible name includes every picked name.

A combobox option’s `icon` appears in the open list and its picked field or link trigger.
Use `iconLabel` when the icon carries meaning, such as Prep station beside a name also used by a zone;
otherwise the icon is decorative.

### Accessible names (`wt-button`, `wt-dialog`, `wt-input`, `wt-combobox`)

An `aria-label` or `aria-labelledby` on a control that draws text must contain that text word for
word, as one unbroken run of the name's words (WCAG 2.5.3, Label in Name: _"the name contains the
text that is presented visually"_, <https://www.w3.org/TR/WCAG22/#label-in-name>, read 2026-10-17).
axe-core 4.14 checks it by default
(`label-content-name-mismatch`), but only on a control a mounted test draws, and only where the
control has an `aria-label` or `aria-labelledby`: a control named by its own content is not checked
at all, so a fix that removes the `aria-label` is checked by reading the name back
(`toHaveAccessibleName`), not by a green axe run. A green run does not cover every labelled control
either. Measured with axe-core 4.14.0 in headless Chromium on 2026-10-17, each control given an
`aria-label` that leaves out the text it draws: a `button`, a link, an `option`, a `tab`, a
`menuitem`, and a button drawing a single digit failed; a `group`, an `img`, a heading and a table
cell were not checked; a `checkbox`, `radio`, `switch`, `menuitemcheckbox` and `menuitemradio`, and
a button drawing a single letter, "×" or "…", came back undecided. `expectNoA11yViolations` fails on
no undecided result other than colour contrast, so those pass. Context the eye gets from the layout — a cell's
row and zone, a day's month — either goes in visually hidden text inside the control, which joins a
name taken from content, or stands before or after the drawn words in an `aria-label`, never between
them.

A shadow-DOM host's own `aria-label` attribute does not reach the focusable element inside its
shadow root on its own — the native `ariaLabel` accessor every `HTMLElement` carries just
reads/writes the host's own attribute, and the host itself has no interactive semantics. Every
primitive that can otherwise end up with no accessible name explicitly forwards one:

- `wt-button`: declares `@property({ attribute: "aria-label" }) override ariaLabel` and binds it
  onto the inner button or link. This matters most for icon-only buttons — `<wt-button
aria-label="Cerrar"><wt-icon name="close"></wt-icon></wt-button>` — where `wt-icon`'s own SVG is
  `aria-hidden` and there is no text content to fall back on.
- `wt-dialog`: gives its `<h2>` a unique id (`wt-dialog-heading-N`, same per-instance-counter
  pattern as `wt-input`/`wt-switch`) and points the inner `<dialog>`'s `aria-labelledby` at it
  whenever `heading` is set. When there is no `heading` (so no `<h2>` exists to point at), it falls
  back to the same forwarded-`aria-label` pattern as `wt-button` — set `aria-label` directly on
  `<wt-dialog>` for a heading-less dialog that still needs an accessible name. The inner `<dialog>`
  also carries an explicit `role="dialog"`, which looks redundant (a native `<dialog>` already gets
  an implicit `dialog` role once shown modally) but isn't: axe-core's `aria-dialog-name` check —
  the rule that actually verifies the `aria-labelledby`/`aria-label` wiring above — only runs
  against elements with an _explicit_ `role="dialog"`/`role="alertdialog"` attribute; it does not
  infer the implicit role of a bare `<dialog>`. Confirmed empirically while wiring up
  `wt-dialog.a11y.test.ts`: with the explicit `role` removed, stripping
  `aria-labelledby`/`aria-label` from an open dialog produced **zero** axe violations even though
  the dialog was left with no accessible name at all. Do not remove that `role` attribute — doing
  so silently blinds both `wt-dialog.test.ts`'s `declares an explicit dialog role...` test and the
  a11y suite to a real regression.
- `wt-input`: `invalid` sets `aria-invalid="true"|"false"` on the inner `<input>` as well as
  drawing the red bottom line, so a screen reader user gets the same signal a sighted user gets
  from the line.
- `wt-combobox`: the closed trigger is named by its label and then its own text — the chosen
  value, all picked names for a multiple choice, or the placeholder: `label="Environment"` with Production
  chosen is named "Environment Production". The trigger is a select-only combobox, as in the WAI-ARIA
  Authoring Practices' "Select-Only Combobox Example", whose trigger carries `role="combobox"`,
  `aria-expanded` and _"aria-controls="#IDREF" … Identifies the element that serves as the popup."_
  (<https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/>, read
  2026-11-15); ours also keeps `aria-haspopup="listbox"`. A combobox takes no name from its content,
  so its `aria-labelledby` lists the label's id and then the ids of the trigger's named icon and its
  text, never the trigger's own id: with its own id in that list, axe-core 4.14 reported the
  link-style trigger as having no name (`button-name`). While a list with a search box is open, the trigger stays a combobox marked expanded
  over the same listbox the search box drives. Where no label is
  drawn — `hide-label` with a `label`, or no `label` and a forwarded host `aria-label` — a `hidden`
  span inside the trigger holds that text and stands first in the list instead. The component
  declares the same `@property({ attribute: "aria-label" }) override ariaLabel` as `wt-button`
  and uses it only when `label` is empty; the same fallback names the panel's search `<input>`,
  so a combobox named only by a forwarded `aria-label` does not leave its search box called just
  "Search". With `hide-label` and a `label`, the `label` stands first in the trigger's name and the
  host's `aria-label` is not used.
- A required dropdown or colour field says it is required through `aria-required="true"` on its
  combobox trigger (absent when not required); the drawn asterisk stays hidden from screen readers.
  `wt-colour-chooser`'s trigger is a combobox with `aria-haspopup="dialog"`, because its panel is a
  `role="dialog"` named by the label and holding a radio group, not a listbox.
- `hide-label` with a `label` names the control from `label` (its `aria-label`) in `wt-input`,
  `wt-textarea`, `wt-price-input` and `wt-number-stepper`, and in `wt-combobox` as described
  above.

### Hit targets must not overflow their container

A primitive's tap target must come from the element that actually forms its visible/layout box, not
from an inner control stretched past that box's edges with `position: absolute`. `wt-switch` used to
give the native `<input>` itself `min-height: var(--wt-tap-min)` while it was `position: absolute;
inset: 0`, inside an 18px-tall host — the input stretched to 44px tall and overflowed 24px+ past the
switch, silently stealing clicks from whatever was stacked next to or below it. The fix gives
`:host` and `.control` (the `input`'s actual containing block) the minimum size instead, and lets
the input fill exactly that box via `inset: 0` with no size of its own. If you build a primitive
where the hit target is a covering, invisible native control, size the _container_, not the
control.

### Forced colours (Windows contrast themes)

With a Windows contrast theme on, the browser repaints the page in a few system colours: it deletes
box-shadows, paints backgrounds as the page colour and paints transparent borders in the text
colour. So a primitive that draws an edge, a focus mark or a state with a box-shadow, a background
or a transparent border also draws it inside `@media (forced-colors: active)`, with an ordinary
border or outline in system colours (`CanvasText`, `Canvas`, `Highlight`, `HighlightText`,
`GrayText`). It uses `forced-color-adjust: none` only where the browser would otherwise repaint a
colour it needs, and then also sets any focus ring on that element, which the theme would otherwise
leave in the brand colour. The shared controls use these marks:

- the shared field box (`fieldStyles`) draws its bottom line in `CanvasText` on a `::after` laid
  over the box, so the box is the same height with the theme on or off; an invalid field's line is
  drawn at the focus line's width (`--wt-field-line-width-active`), and a disabled field's is a
  single dashed `GrayText` line; an outline in `Highlight` marks focus, and a focused invalid
  field's line sits just above the outline's bottom band, so it still reads thicker than a focused
  valid field's;
- `wt-input`'s outlined look keeps its border on every side and has no bottom line; an invalid
  field's border is drawn at `--wt-field-line-width-active`, and a focused invalid field's at twice
  that, so it still reads thicker than a focused valid field's; a `dashed` field's border is
  dashed while it is empty and at rest, and solid once it holds a value;
- `wt-switch` outlines its track and fills its thumb; ON fills the track in `Highlight` with a
  `HighlightText` thumb at the far end; a disabled switch, label included, is drawn in `GrayText` at
  full strength rather than faded, except that an ON switch's thumb stays `HighlightText`; and a keyboard-focused switch is ringed in
  `Highlight`;
- `wt-tabs` underlines only the selected tab, in `Highlight`;
- `wt-course-heading` draws its Sent, sends-now and held marks with a `CanvasText` border at `--wt-field-line-width`, taking that width off its padding so the mark keeps its size;
- `wt-selecting-header` draws a `CanvasText` bottom line at `--wt-field-line-width` under its open bar, inside its height;
- `wt-step-sheet` draws a `CanvasText` top edge at `--wt-field-line-width` on its sheet, whose shadow is not drawn, and an edge all round as a wide panel beside its anchor;
- `wt-dish-facts` draws each pill in its `pills` slot with a `CanvasText` border at `--wt-field-line-width`, taking that width off its padding so the pill keeps its size;
- `wt-lozenge` draws each badge with a `CanvasText` border at `--wt-field-line-width`, taking that width off its padding so the badge keeps its size; a plain badge draws none;
- `wt-answer-row` draws its mark the same way; its line under is a border, which forced colours keep;
- `wt-help-switch` fills its pressed button in `Highlight` and draws its icon in `HighlightText`;
- `wt-help-switch`, `togglePill` and the calendar's Select days ring a keyboard-focused button in `Highlight` (no test covers Select days' ring);
- `wt-combobox` keeps the field's `Highlight` outline while a non-search list is open,
  and outlines the search box when focused; its boxed look keeps its border on every side and
  has no bottom line, and a highlighted, focused or invalid boxed field's border is drawn at
  `--wt-field-line-width-active`;
- `wt-qr-scanner`'s framed box draws a `CanvasText` border at `--wt-field-line-width`; its
  brackets and caption take the contrast theme's colours, the caption on its own strip;
- `wt-colour-chooser` draws a tick and an inset ring on the selected row, leaving its outer focus outline
  separate, and preserves the actual colour of its swatches;
- `wt-data-table` thickens a filtered heading's bottom line, outlines its focused search and puts
  a side mark at a joined row's leading edge. The mark does not position a cell, so the row's
  activator still reaches across its other cells.

Combobox and table hover fills gain no outline because it would imitate keyboard focus. The
table's filter-count badge keeps its number without a new border because the thicker
filtered-heading line already marks that state (watcher clearance, 2026-11-16).

The shared floor rings also serve till cards and table tokens. A thick solid ring marks overdue
and a thinner one marks waiting. Forgotten uses dots and time to fire uses dashes. The map
keeps the table edge and its outer forgotten ring stays visible with reduced motion, even on a
table too small for a caption. Gaps separate the outer state mark, dashed selection and solid
keyboard focus. Till zone tabs and overflow buttons use the same outer patterns for their
pulsing states. With reduced motion, a dotted border marks a forgotten zone.

The sibling `*.forced-colors.test.ts` files turn the theme on with `emulateForcedColours` from the package's `src/test-helpers.ts`,
which calls the `emulateForcedColors` browser command in the package's `vitest.config.ts`, checks
the theme took, and reads pixels from a real screenshot with `elementPixels`. Examples include:
`packages/ui-core/src/components/wt-input.forced-colors.test.ts`,
`packages/ui/src/components/wt-switch.forced-colors.test.ts` and
`packages/ui/src/components/wt-tabs.forced-colors.test.ts`.

### Focus delegation

A primitive that wraps exactly one native focusable control (a single `<button>` or `<input>`) sets:

```ts
static override shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };
```

Without this, calling `.focus()` on the host element leaves the shadow root's inner control
unfocused — `document.activeElement` becomes the host, but nothing inside its shadow root ever
receives focus, so keyboard interaction and `:focus-visible` styling never engage. A POS needs
"focus the quantity field" constantly (e.g. after adding a line item); `delegatesFocus: true` makes
`wtInput.focus()` actually focus the inner `<input>`.

A primitive isn't a candidate for this when it wraps no native focusable control of its own (a pure
container slotting other primitives, which already carry their own delegation). One that wraps
several can still set it — `wt-price-input` and `wt-combobox` do — and a host `.focus()` then lands
on the first focusable control inside. `wt-number-stepper` places the number box before its two
buttons, so focus lands on the number box.
`grep -n delegatesFocusShadowRootOptions
packages/ui/src/components/*.ts` shows which primitives set it today.

### Help mode

Help mode is one app-wide switch that shows or hides the help badges. It lives in
`packages/ui/src/help-mode.ts`: `currentHelpMode()` reads it, `setHelpMode(on)` sets it and tells its
listeners only when the value changes, `subscribeHelpMode(listener)` returns an unsubscribe, and
`HelpModeController` redraws a Lit element when it changes — and once when the element is put back
in the page, so a badge that was out of the page shows the current state. It is held in memory
only: nothing is written to storage, so a reload starts with help off (the "nothing is saved" case
in `packages/ui/src/help-mode.test.ts`). `wt-help-switch` is the button that turns it on and off;
the dashboard shows one in its banner and turns help off whenever it returns to the sign-in screen
(see "Dashboard banner").

On the till, `till-shell` alone draws a `wt-help-switch`, on its bar: on a till, first in the bar's
session row, before the person's menu and More; on a handheld, after the person's name while the
name is on the bar, and before More, so Help and More stay together at the end whether or not the
name is in More. When More is in the Floor bottom bar, its first layer holds the Help switch.
The lock screen (drawn in the shell's place) has none.
On a station screen and in kiosk mode, where the shell draws no bar, the switch goes first in the
corner, before the theme and language choosers (station screens below). On a till at phone width nothing else
leaves the bar for it, so the tab strip, which already scrolls sideways there, gets narrower: 8 px
wide at 320 px with a long name, pinned as a known limit in `till-shell.help-phone.test.ts` and left
to the owner in the backlog. Help goes off whenever the till shows its lock screen (`#setScreen` in
`till-app.ts`): logging out, the idle sign-out, a move to another server and boot all pass through
it, and a new person signs in only from there, so the next person starts with help off; a profile
switch and a change of tab keep it as it was. With help on, these menu options carry a badge through
`wt-menu-row`: Profile and Transfers (either More), Settings (a till's More), Pass, Zones on this
device and Equipment (a handheld's More) and Fix my hours (the person menu, or a handheld's More
while the name is in it). A button on the bar carries none, because a till's tab strip scrolls and
would cut off a badge hung over its corner. `till-shell`'s `:host` sets the till's badge to a 32 px
target with a 24 px circle; a menu row's badge keeps its `--wt-tap-min` square. Tests:
`till-shell.help.test.ts` (where the switch sits), `till-shell.help-phone.test.ts` (the bar at phone
width), `till-app.help-mode.test.ts` (off on lock) and `till-shell.menu-help.test.ts` (the menu
badges).

The till's screens carry badges too, each built by `helpBadge` (`apps/till/src/widgets/help-badge.ts`)
with its text from `apps/till/src/i18n/help-strings.ts`. Counter: Park. Counter and Order: the dishes' search field, whose box links to the Products
guide. Floor: a tables badge above the map or list (its text follows the view and whether today's
floor may be changed), whose box links to the Table service guide's Take the order section; the layout
banner and the Needs moving window when it offers Leave it here. Order: the foot's Send
while the New order has a dish (not at a pay-first table or in the set-menu Bill view), whose box
links to the Table service guide's section on taking an order on a phone; the selection
foot carries none. Counter's payment buttons carry none yet. At phone width, Floor reserves space at the
trailing edge so both badges stay inside the window and turning help on moves nothing. The layout
banner is only as wide as its words and
Update layout, so while they fit on one line its badge hangs on that button's corner. On a till wider than a phone, Counter's
dishes and order lists scroll in a box that keeps half the badge's target clear at its top, so the
search field's badge is whole
(`till-counter-screen.help-clip.test.ts`, `till-floor-screen.help-place.test.ts`). Tests: the `*.help.test.ts` file beside each of
`till-counter-screen.ts`, `till-floor-screen.ts` and `till-table-order-screen.ts` (Counter and Floor
keep their axe cases in a `*.help.a11y.test.ts` beside it), and `menu-browser.help.test.ts`.

**Station screens.** A station screen never waits at the lock screen, so help there goes off by itself after two
minutes without a touch, and a guide page or About Waitron left open in the shell closes with it;
About Waitron opened with help off closes after the same two idle minutes, and help stays off.
`HelpIdleController` (`apps/till/src/state/help-idle.ts`) runs the clock in `till-shell` while help
is on or the shell's sheet is open (its `held` option), and the shell is in kiosk mode or has the `kds` form factor and draws its corner (it is given
`loadLocales`, so the Help switch is there): turning help on starts it, a
`pointerdown` anywhere inside the shell, or a `keydown` anywhere on the page, restarts it (heard in the capture phase, so a
part that stops the event still counts; `till-guide-sheet` relays a same-origin page's own), turning help off with no sheet open, closing the
sheet with help off, or the shell leaving the page stops it, and a redraw never restarts it. On a till or a handheld help still goes
off only at the lock screen. The station board (`till-station-queue`) marks its first card drawn,
Columns, and the Changes to orders heading while there are changes; the station screen marks
Merged / Stacked, drawn only on a station screen with more than one station; the pass board
(`till-pass-board`, on the pass, its monitor and a till's Pass) marks its first card drawn and
Columns, and the first Ready, whose wrapper is drawn only while help is on.
One card and one lever per board carry a badge, so a busy
board does not fill with identical "?" marks and Tab stops. These badges show on a till's Stations and
Pass too. On these boards the cards, Columns and the first lever carry `help-inset`
(`kitchenHelpStyles` in `help-badge.ts`), which keeps the badge inside the part's trailing edge:
at phone width the boards have no side padding, and a badge hung past a full-width card or the
right-aligned Columns would make the screen scroll sideways. Merged / Stacked sits at the leading
edge, so its badge hangs outward; the notices heading keeps half a badge's target of room after
its words, help on or off, so its badge starts where the words end. `till-pass-board` draws its
badges only while help is on (a `HelpModeController`), because a pass monitor is pinned to have no
help badge, so no badge button, while help is off, and a help-mode badge's inner button is in the
page even while the badge is hidden. Tests: `help-idle.test.ts`, `till-shell.kitchen-help.test.ts`, `till-shell.about.test.ts`,
`station-queue.help.test.ts`, `till-station-screen.help.test.ts` and `till-pass-screen.help.test.ts`
(the board and station-screen suites keep their axe cases in a `*.help.a11y.test.ts` beside each;
the pass's are in `till-pass-screen.a11y.test.ts`).

- A help badge is `<wt-help-tooltip mode="help-mode">` placed in a primitive's `help` slot, or
  drawn by a primitive from its own `help` (a `wt-menu-row`, a `wt-data-table` column, a `wt-tabs`
  item) — a screen draws one loose only inside a box it positions itself. With help on it hangs over the top trailing corner of the
  nearest positioned box, so a badge with no positioned wrapper hangs over some far ancestor's
  corner — except in a `wt-menu-row`, where it takes its own square in the flow, and in `wt-tabs`,
  which places each badge itself (below).
- A primitive that offers a `help` slot makes the slot's wrapper `position: relative`: `.row` in
  `fieldStyles` for `wt-input`, `wt-textarea`, `wt-combobox`, `wt-price-input` and `wt-file-input`
  (and `wt-master-key-input`, whose slot is its inner `wt-input`'s);
  the stepper's own grid, which places a help-mode badge in the field box's cell, so that cell
  is the box it hangs from; `wt-disclosure`'s header row; `wt-dialog`'s heading row.
- The setup wizard keeps always mode. Every other badge takes `mode="help-mode"`. Guard:
  `scripts/help-tooltip-mode.test.ts`, weaker than its name — it reads literals as text; what it
  does not see is in [conventions-ui.md](conventions-ui.md).
- What a badge says orients and no more: the main points in a few short sentences, anything
  people would not find by trying, and a link to the guide for the rest (owner, 2026-11-03;
  [conventions-ui.md](conventions-ui.md#a-help-bubble-orients)).
- In a right-to-left page the badge hangs over the top left corner (it is placed with
  `inset-inline-end`).

**The switch.** `wt-help-switch` is a toggle button: one click turns help on, the next turns it off,
and it reads as pressed while help is on, however help was turned on. Its accessible name is its
`label`, which the app supplies in its own language.

**A menu option.** An option in a `wt-row-actions` menu takes its help through `wt-menu-row`:
`<wt-menu-row help="…" help-label="Help: Edit"><wt-button icon="menu-edit">Edit…</wt-button></wt-menu-row>`.
While help is on, the badge sits after the option in its own `--wt-tap-min` square, in the flow
rather than over a corner, and the option narrows to make room; with help off the option is as wide
as the row. The badge carries `data-keep-open`, so a tap on it opens its box and leaves the menu
open without running the option, while a tap on the option runs it and closes the menu and any open
box. Tab goes from an option to its badge, then to the next option; the first Escape closes only the
box and puts focus back on the badge, and the next closes the menu. `help-label` is the badge's
whole name, because the row cannot read its option's label. Only a `wt-button` option is supported:
`wt-row-actions` styles a link as an action row when the link is its direct child
(`::slotted(a[href])`, `packages/ui/src/components/wt-row-actions.ts`), which a link inside a
`wt-menu-row` is not.

**A table column.** A `wt-data-table` column's `help` (`{ text, label }`) puts the badge over the
heading's label — the label (or the sort button) and the badge are wrapped in a positioned box — not
over the heading cell. A cell's top corner is at the table's scrolling box's edge, where the badge
is cut off and the table gains a sideways scroll (measured 2026-10-18, M5 in
[2026-10-18-a582-2-dashboard-help.md](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-18-a582-2-dashboard-help.md)). On a sortable column the badge sits
beside the sort button, not inside it, so a tap on it does not sort. Unless a filter on it is
active, which names it as it always has, the heading is named by the column's `label` alone, so the
help text does not join its name.

**Read more in the guide.** A badge whose part the user guide explains further than the badge's own
text can link to that guide's section: the screen sets `guide-href` to the address
`guidePageHref` builds from a page, optional section and locale. Use the screen's
`guideHref(key)` wrapper where it has a keyed list. Set `guide-label` to the screen's words for
the link ("Read more in the guide", "Más información en la guía", `help.guide_link`), because a
primitive shows no fixed words. The link sits after the text in the open box. Tab goes from the
badge to the link and the box stays open; Tab past the link closes the box, Escape on it closes the
box and puts focus back on the badge, and a click on it opens the guide in a new tab and closes the
box (`packages/ui/src/components/wt-help-tooltip.guide.test.ts`). The click first sends
`wt-guide-open` from the badge; a listener that cancels it keeps the link from opening, so the app
can show the guide its own way (`packages/ui/src/components/wt-help-tooltip.guide-event.test.ts`).
The till does: `till-shell` cancels it and shows the page in a full-screen sheet with a Close button,
because a till has no tab bar to come back by (conventions-ui.md, "How the till links a guide").
A link is only worth adding where the guide says more than the badge: in Products, the price field,
VAT, the course and Variants link to their sections, and Availability does not;
on the till, the dishes' search field links to the Products guide's "Read a dish's nutrition at the till".
For a row action, set `guide-href` and `guide-label` on `wt-menu-row`. Following its link closes
the help box and leaves the row menu open. See where the guides live and how the box serves them in [conventions-ui.md](conventions-ui.md), "The user guides".

**A tab.** A `wt-tabs` item's `help` (`{ text, label }`) draws the badge outside the tab strip,
because an element with `role="tablist"` may own only tabs (inside it, axe reports
`aria-required-children`; measured 2026-10-18, M4 in the same plan). `wt-tabs` places each badge over
its tab label's top trailing corner whenever it draws, whenever the strip changes size, and once per
animation frame while the strip scrolls; a badge whose tab is scrolled out of the strip's view is
hidden and cannot be focused, and as it leaves view its box closes and, if it had focus, focus moves
to the selected tab without scrolling the strip. Scrolling it back does not reopen the box. A tap on the badge opens its box and does not select the tab. With
help on, Tab goes from the selected tab to the badges.

Guards: `packages/ui/src/components/wt-help-tooltip.help-mode.test.ts` (off takes no room and
cannot be reached, on hangs over the corner and takes no room, the sizes, the colours, always mode
ignoring the switch, turning help off closing an open box) and
`packages/ui/src/components/wt-help-tooltip.slots.test.ts` (for the six field primitives and
`wt-disclosure`: the badge takes no room off or on and hangs over the right corner; for `wt-dialog`:
the heading keeps its box off or on, and with help on the badge starts where the heading ends;
a stretched stepper keeps its width; a stepper in a grid, a flex column,
right to left, stretched or beside a long error hangs the badge over the field box's corner; a dialog opens with focus where it lands with help off; a
`wt-modal` at 390px wide gets no sideways scroll from a full-width field's badge);
`packages/ui/src/components/wt-dialog.test.ts`'s "with help on, the heading … ends before its help
badge" cases; `packages/ui/src/components/wt-help-switch.test.ts`, `wt-menu-row.test.ts`,
`wt-data-table.help.test.ts` and `wt-tabs.help.test.ts`, beside them, for the switch, menu rows,
columns and tabs; and the "a help badge inside a menu row, and a menu that changes size" cases in
`wt-row-actions.test.ts`. A badge a screen places outside a primitive's `help` slot is checked
only by that screen's own tests: the till's screen badges by
the `*.help.test.ts` files beside the counter, floor and table-order screens, `menu-browser.ts` and
`till-shell.ts`. The Menus row’s Patch guide link is checked by the cases under "patching the live
menu" in `apps/dashboard/src/screens/menus-screen.test.ts`.

### Forms

A locked field always shows why it cannot be changed on a visible line under the field (owner, 2026-11-16).

When you change a form for another reason, move it onto `FormFeedback` in the same change.

`FormFeedback` from `@waitron/ui` shares attempt state, keyed refusal dismissal and
render-before-focus work for forms that repeat it. Reset it when the form resets; call
`newRefusal()` from the form's existing refusal-property change check, or `newRefusal(key)` to
bring back only that key's dismissal when the form has more than one refusal property, and ask
`shows(key)` whether a key is still shown. Preserve field mapping,
validation, message precedence and direct `updated()` focus behavior when adopting it.
Use `message(errors, fieldKeys)` in a short form. Pass the errors your form has selected and
mark the keys the form already shows. The footer keeps unplaced refusals in entry order. Leave a
table's own message out of `errors` when the table already shows it. In a long Dashboard form,
pass `invalidFieldsMessage` as the third argument and use the same set of controls that receive
inline errors. The formatter uses the Dashboard language and counts each marked control once.
`bottomMessage` joins message strings and `formMessage` renders them.

Field errors wrap within the control's existing width without widening it. An intrinsic-width
number stepper may widen to fit its error; a stepper given an explicit width keeps that width.
Long words may break across lines so narrow controls keep the whole message inside their width.

`wt-button` has no `type` property. A `<button type="submit">` rendered inside a shadow root is
**not form-associated** — clicking it produces zero native `submit` events, and the enclosing
`<form>`'s `.elements` never lists any `wt-input`/`wt-button` inside a shadow root either. A `type`
property that looked like it selected native submit behaviour but silently did nothing would be
worse than no property at all. Full form association via `ElementInternals`
(`attachInternals().form`, `formAssociated = true`, etc.) is out of scope for this design system —
if a screen needs form-like behaviour, wire it up in JS: listen for `wt-change` on each field and
call your own submit handler on the triggering `wt-button`'s `click` event.

For a price, amount, percentage or measured quantity, accept either `2.80` or `2,80` in every
screen language. Show the decimal mark of the screen language, including when you fill or restore
an input: English `2.80`, Spanish `2,80`. Keep digits and trailing zeros; do not add thousands
separators to editable values. A single comma or point is a decimal mark. Multiple marks or spaces
inside the number are refused beside the field, with a localized message, rather than interpreted
as grouping. Keep the field's existing limits on sign, precision and range.

Use `wt-price-input` with `locale` for money. A valid price shows two decimals after you leave
it and while it is inherited. Add `align-amount-end` in table columns. The display leaves the draft string alone and keeps invalid
precision visible for correction. For a percentage, use `wt-price-input` with `fixed-unit`,
`unit="%"` and `decimal-locale=${currentLocale()}`. Keep the percent sign out of the label.
For another decimal without a currency sign, give
`wt-input` or `wt-price-input` `decimal-locale=${currentLocale()}`. The controls forward a valid
entry as an exact dot-decimal string in `wt-change.detail.value`; invalid text stays available to
your form's checks. Decimal mode uses a text control with a decimal keyboard. Preserve the native
selection when converting a mark during typing. `parseDecimalInput` and `formatDecimalInput` from `@waitron/ui-core` (also
exported by `@waitron/ui`) share this conversion. The server still receives its exact dot-decimal
format. Keep the conversion in the browser so a Spanish keyboard does not change the amount stored.

On the till, use [`amountEntry`](shared-pieces.md#fields-and-forms) to put the keypad with an
amount field. Its first row is **1 2 3**. The field uses `inputmode="none"` to keep the device
keyboard shut and accepts physical keys in the editable text box. Tapping the keypad keeps the
amount as entered. A valid money amount shows two decimal places once you leave both controls.
The discount and comp amount or percentage, a bill refund's part amount, Give back's amount, a
changed dish's new amount off, the Counter's card tip, a weighed
row's amount in the dish options and Close drawer's amount left use it, with the keypad under the
field. A weighed row's keypad is the compact one, in the sheet's scrolling body, so the foot with
Save stays drawn. The typed figures, and the field's currency or unit, are drawn at
`calc(var(--wt-font-size-xl) + var(--wt-space-1) / 2)` with even-width digits, and the field keeps
its usual height; a screen's own rule for the field's size wins (Pay's amount). The discount and
part refund put Reason and Note above the amount, so the keypad is the last thing in the body, with
the buttons in the window's foot under it; both windows are `--wt-till-form-column-width` wide
inside, or the dialog's width on a phone, and take compact keys on a phone's width, a screen under
760px tall, or wherever the window's body has to scroll with full-size keys (`DialogKeysFit` in
`widgets/compact-keys.ts`, measured whenever the body or what it holds changes size; compact keys
do not go back until the window is resized). Typing shows an error before an amount is whole (a
half-typed "12."), so the room that error takes, as the field draws it in its own width and error
style, is kept under the amount, and an error showing takes it: an error no taller showing or
clearing moves no key, and a taller one grows the window by the difference. When the body still
scrolls with compact keys, it is scrolled so the keypad's last row ends above the buttons, with the
body's padding left over shared between it and the heading, the keys keeping at least a quarter of
it. Give back's amount is a field with its label inside, like the others; its
Why, the reason's box, the amount, its keypad and the "Refund up to" line form one column as wide as
the compact keypad, centred, under any list of dishes; while its amount is refused, Next names no amount and the "Refund up to" line is hidden. A
changed dish's Confirm sits in a foot pinned to the sheet's bottom edge over the questions, under a
line in the border colour, covering the sheet's end padding so nothing scrolled shows below it; when the keypad moves to another dish,
that dish's question is scrolled to the top of the sheet's scrolling part, its field and keypad
under it. Close
drawer keeps its "For the bank" row while the amount left is refused or empty, showing a dash. The
Counter's card tip runs to the screen's edges, so its error starts at the label's inset. Where the field opens holding an amount (a weighed row's
amount, the last close's amount left, Give back's picked-dishes total or extra left, and a part
refund's overpaid excess), the first key replaces it. On these screens an amount the screen cannot
use shows its error as soon as it is typed, and the screen's main action stays disabled until it is
fixed. On all of them but a changed dish and the Counter's payment choices, the keypad's Enter
presses that action: the till sends a hardware Enter pressed while nothing has focus to the keypad
on screen, and on the payment choices that would start a card charge. On a part refund
and Close drawer's amount left, it presses the action only once the amount has been typed on since
it was filled in, and on the Counter's card entry for another card machine (or a till with no card
reader) only once the tip has been typed on since the entry opened, so a stray Enter does not move
money or record a payment nobody confirmed.

Server code that prints a quantity imports `formatDecimalInput` from `@waitron/ui-core/decimal-input`,
which loads no component.

Use the editable count box for dashboard counts. Its − and + buttons step within the field’s
bounds, and its text input preserves what you type for the form to check. Set the trailing unit
for durations, such as **15 min**. Use a text field with a digits keyboard for a network port.
Keep time-of-day entry in the browser’s time control inside the shared filled field.

A form says nothing about errors until the operator first presses its primary action (owner rule,
2026-09-28). A dashboard number field also shows its own error when someone edits it and leaves
it with an invalid value (A1807). Give `FormFeedback` the field's edit and focus-out events. Use its
filtered validation messages both beside fields and to hold Save until the edited number is valid.
The screen supplies its existing validator and resets the visited fields when the editor resets.
A device profile whose department has no active allowed zone left shows its
zones error on open, with the bottom correction message (owner, 2026-10-08, A396). It also shows
its starting-zone error, unless the department has no active zone at all: then the zones error says
so and points to Departments and zones, and no starting zone is asked for (owner, 2026-10-16, A752). Its unchanged Save stays quiet and disabled; an edit stays blocked until its scope is fixed. There is no error summary at the top of a form: it makes the page jump when it clears.
Besides an unchanged draft, a save already in progress or a nested window open (below), only the
form's own checks disable the action; an error that comes back from a request never does (owner rule, 2026-09-29).

Split a table's panel (A803 4c) departs from these in three ways. `till-table-order-screen.split-table.test.ts`
pins the first two and `till-app-split-table.test.ts` the third, and that a failed read after a refused
split leaves Split enabled; `till-app-split-table.snapshot.test.ts` and `till-app-split-table.reads.test.ts` pin that no read holds Split. All read this
panel alone, with stubbed reads, and nothing checks another panel for the same behaviour.

**(a) A first read that fails says so at once.** The panel's rows come from a read, so a failed
first read shows `table.split_read_failed` in `wt-form-actions`'s bottom message, before any press,
with Split quiet and disabled and no hint above the missing rows, until a read answers. A later read that fails keeps the last rows,
says nothing and leaves Split as it was. Once rows are drawn no read holds Split: a press sends the party revision
the rows' read answered with, and if they are stale the server refuses it and the panel comes back with the sentence
and reads. A bill ticked before its edit state has arrived does not hold Split either: while the state has not
arrived the press names what it knows and the server judges whether it is current, and a state arriving after the
tick counts as a change. The panel's sources read and the floor, bills, lines, groups, orders and draft reads in its first-bill
reload or split follow-up count as failed after 25 seconds. The same limit applies to reads a refusal's sentence waits on. Leaving the table, or pressing Split again,
ends those reads and the sentence with them. Taking the till off the page ends them too, and they start again
once it is back on the same order. Its precedents: the Products browser's Move and Delete
dialog, whose confirm is quiet after the summary failed; `wt-delete-dialog`, whose Delete is quiet
while `readError` is set; and the period delete dialog, whose bottom says when its impact read
failed.

**(b) A selection someone else's change rules out says so at once.** While a ticked bill holds
someone else's unsent order, the foot shows `table.split_taken`, naming each holder and what to do
(`table.split_taken_unnamed` if any holder has no name), before any press, and Split is drawn
`secondary` and disabled. That is A427's rule for a button its row's own state rules out, and
`wt-delete-dialog` likewise lists what refuses a delete as it opens. The bill's row offers Take over
draft and its tick can be cleared; Split comes back once no ticked bill is held, by either of those
or by a read showing the order gone. The hold is the row's state and not a refusal: if the read
after a refused split fails, no bill shows held and Split stays enabled. When that refusal named
someone else's unsent order, the next press sends nothing and the foot says `table.split_taken` with
the name the refusal carried, until a read shows the bill's state has moved on.

The Split panel keeps Back at the top and its message and Split at the foot while the rows scroll.
After `party.out_of_date`, if the read that
brings the panel's rows fails or passes that limit, the foot says `table.split_updated_elsewhere` rather than that the table was
reloaded; once a later read brings the rows, it goes back to the refusal's own sentence.

**(c) A refused take-over has a line of its own** (`data-split-take-over-refusal`), below whatever the foot already says, where the list below says one
message. While a ticked bill is held that is the held sentence, and each says something the other
does not: what stands in the way, and that the take-over failed. With no ticked bill held, it sits
beside a no-field refusal or a stopped press's sentence if one is showing; a case pins the no-field
refusal's pair, and none the stopped press's. The line goes when the next take-over is pressed, when a press of Split gets past
the hold, and when the panel closes. A take-over
refused because it names someone not signed in has no line: the till locks instead.

The short-form rule continues the Cash decision (owner, 2026-12-04): “i would remove the
"correct the highlighted fields" block - it's redundant on a short form”. The till’s amount
screens apply it too ([#5286](https://github.com/clintongormley/waitron/pull/5286)).

- mark every required field with `required`; `wt-input` renders the visible asterisk and forwards
  the native constraint. A field with `hide-label` draws no asterisk, so where one sits in a table
  column with a visible heading, that heading carries the `*` while any row's field is required (the
  Extras list's Portion column);
- the primary action works until the first submission (for a form that saves, once its draft has
  changed — below). If that
  submission is invalid, pass a plain-language sentence to each invalid field's `error` property.
  The field’s own message may say what to enter there (owner, 2026-12-06).
  Move focus to the first invalid field with `focusFirstInvalid(form)`, passing the
  shadow root when it holds only the form, and the form or dialog element when the shadow root
  holds more (a table, other panels), so focus cannot land on a marked control elsewhere on the
  page, and keep the entered values;
- from then on the form re-checks itself on every change: a fixed field loses its message, a field
  broken again gets it back, and the primary action stays disabled while any field still fails the
  form's own checks. When the last one is fixed, the action works again and the bottom message goes;
- an error that comes back from a request — the server refused, a conflict, the server could not be
  reached — never disables the action by itself. When handling it empties or reveals a required
  field, that field's own check holds the action until the field is filled. A refusal whose code or
  params name a field the form shows puts its sentence under that field, and stays there until the
  operator changes that field or submits again. In a short form, use `focusFirstInvalid` when a
  box refusal marks a field so its explanation is read. A sign-in's refusal marks no field
  ("A login's refusal never says whether the account exists" in
  [conventions-ui.md](conventions-ui.md)). In the setup wizard the sentence under the field
  speaks about that field alone: a "Check the …" sentence, or one that says what is wrong with that
  field (owner, 2026-09-29, C62). A refusal that names no field the form shows (a
  network failure, a conflict, a field in a language the form does not show) goes in the bottom
  message instead, until the operator submits again;
- short forms show invalid-field errors beside the fields. Long forms also show a localized line
  above the buttons saying what failed, such as “1 field is not valid.” The owner chose “Short:
  none; long: say what” on 2026-12-06. For an in-page form, check at 390 px whether a field can be out of view of its submit button (watcher,
  2026-12-06, A1888). Staff details is long, as the owner named it. Add user and Product editor
  use short-form feedback. Bring a refusal that names no displayed field to `wt-form-actions` so
  its own sentence is visible and announced. In a long form it can sit alongside the field count.
  The Patch live menu window adds the sentences about changes a newer version or a removed
  content language dropped. The `scripts/dashboard-form-refusal-wording.test.ts` guard is weaker
  than its name. It looks for known instructions in source strings. Check the rendered form for
  instructions assembled at runtime;
- a folded section (`wt-disclosure`) holding an invalid field opens on a failed submission — every
  fold around it, when folds nest — so the focus lands on the field;
- reopening or resetting a form starts it again: no messages; a form that saves (below) has its
  action quiet and disabled until something changes (enabled at once if it opens already savable),
  and any other form has it enabled unless it waits for a choice, a selection or a load (below).

A form's submit button says Save whether the form creates or edits. The Add passkey dialog, which
only an account with an authenticator app sees, says Add (owner, A403). "Add …" belongs to the dialog's
title and to the button that opens a create dialog. The owner kept Add on a discovered printer's
Add, the home shortcut picker and the till's Add bill (owner, 2026-10-12, A546). A546 also kept it,
without an owner decision, on a discovered card reader's Add, the Add products and Add to menus
pickers, the till's modifier picker when adding a dish, and a weighed item's Add; the Counter's
Custom item window keeps Add too (A1564, no owner decision). The period dialog (`period-dialog`) opened from a painter's Add period says "Add
and paint with it" (the opening-hours seasons spec, mockup 9); opened from the Periods page's
"Add period" it says Save. Nothing guards it across screens.

The season painter (`season-painter.ts`, under `packages/venue-service/src/dashboard/`) edits one
season's week for every active department and zone, in a full-screen frame (`painter-frame.ts`, a
`wt-modal size="full"`). A band in the season's colour (its line; grey for a stored colour that
names no calendar colour) runs along the top of the bar, `aria-hidden`; the words say what it means.
The bar holds ✕, the heading "<season>: standard week", ‹ the season chip
›, the department-or-zone picker, and Cancel and Save; the bar stays in view while the
paint grid (`paint-grid.ts`) scrolls in the space under it. A heading too long for its room wraps
onto more lines rather than being cut. On phones the dialog footer holds Cancel and Save, with the
coverage line and any refusal above the buttons. A summary below the heading names the season's
range and says special days take precedence. On desktop the coverage line runs beneath the
actions. It names the range and the departments or zones with draft changes. A paint row offers the
department's periods (a pencil edits one, named and titled "Edit <period>"),
Closed and Add period, which saves the period on its own and chooses it. Dragging down a day
paints the chosen period on clock quarter hours or exactly at the business-day changeover; a drag over a block replaces what it
covers, touching blocks of one period join, and clicking a block offers another period or Delete.
Each day's ⋮ offers Copy to…, with a tick per day, and Clear. The block's menu and the Copy to…
chooser open below what they belong to, else above it, else beside it, and cover it only when
none of those fit. In a department, Closed erases; a zone
paints Closed only, over its department's week drawn faded, and Delete there gives the time back to
the department. A zone's Closed stroke, block change and Copy keep the full painted times,
including stretches beyond its department's hours. A zone's day on which its department is
closed shows "<department> closed all day" behind the zone's paint. Changing a department's day
leaves its zones' stored closures untouched. One draft holds every department and zone of the season,
so the picker keeps edits; Save stays quiet until the draft changes, writes the edited weeks in one
request, and closes the painter, back to the view it was opened over. Paint made while the save is
in flight keeps the painter open, unsaved, and so does an edit the save did not send that a refresh
drops while the save is out because its department or zone was removed or made inactive, with the
notice that says so; a save answered after a newer painter has opened
neither closes nor marks the newer one. ‹ › ask first
when there are edits. A refusal keeps the painter open: one that names a department or zone
switches the picker to it, marks the day's heading and is told beside Save; the draft stays for a retry. A live refresh takes the stored
paint on every day the draft has not changed, and a day the draft changed keeps the draft
(`refresh`, `season-painter.ts`; the cases in `season-painter.races.test.ts` and
`season-painter.test.ts`); while a save is in flight, and until the first read that started after
the latest successful save answered, edited weeks stay as they are. After a save, the weeks it sent
follow the first read that started after it answered, while no other save is in flight, except days
repainted since it was sent. A refresh that removes the season, removes a department or zone with
edits, or makes a department with edits inactive, drops those edits and says so beside Save. The grid fits seven days in 1280 px; at phone width the grid scrolls
sideways with its time column pinned. A venue viewer gets ✕ alone, no paint row, and a grid that
does not change.

The hours painters show drag and keyboard hints above the grid. On a phone the special-day hint
scrolls with the open date picker. The paint row's help badge links to the Opening hours guide
in English and Spanish. Its pencils keep a minimum `--wt-tap-min` width.

The special-day painter (`special-day-painter.ts`) edits one special day in the same frame. A band
in solid special-day purple runs along the top of its bar from the moment it opens, a viewer's too.
The bar holds ✕; the heading "<name>: special day, <dates>", or "<name>: special day" while the day
has no dates, "Add special day" before a new day has a name and "Edit special day" for a stored day
whose draft has no name, following the draft's name and dates as they are edited; the
department-or-zone picker; then Cancel, Delete with the danger look on a stored day, and Save,
which stands apart: while the bar holds Delete, Save takes a `--wt-space-4` margin beside the
group's `--wt-space-2` gap (`.bar[data-actions]`, `painter-frame.ts`), and without it Cancel and
Save keep the plain gap. The heading writes the dates as runs in date order, joined by ", ": "24
Dec", "12–15 Feb", "30 Jan – 2 Feb", each with its year only when the dates span more than one year
(`formatDateRuns`, `date-runs.ts`). A U+2060 word joiner follows the dash of a run inside one month,
so the heading never breaks there (an English case in `special-day-painter.test.ts` checks it at 390
px). A side panel holds the required name, the required dates as chips each with a remove button,
+ Add dates…, and Every year as No or Yes. On phones a disclosure folds those fields into a
summary and opens for field errors. The dialog footer contains the date count and list above the
actions. + Add dates… opens a month to pick from (`add-dates-calendar.ts`) with season tints, red
holiday numbers and corner flags, and a Today outline. Chosen dates have a teal fill.
A click adds a date or removes a chosen one,
and a double-click counts as one click; a drag (a touch drag too, with no long press), a
shift-click or Shift+arrow adds every date of the run and leaves the dates already chosen as they
are, at most 366 at a time (a longer run adds nothing and says "Choose at most 366 dates."). A run
is drawn marked only while a drag is under way. One hint line under the month says so. A date another special day holds is marked with that day's name but still offered. Every year notes that, with
Yes, a date on a holiday repeats on that holiday whatever its date that year; that note shows, Yes or
No, when a stored date was saved on a public holiday or a new date is one. With Yes, a second note warns that 29 February repeats only in leap years. The grid has a column
per date, headed by its short weekday, day and month, with a department Closed tick under each heading. It writes all-day Closed paint only for the chosen
department at the column’s changeover. Before Save, unticking restores that department’s prior draft
hours. A separate Close the whole venue tick writes the date’s global flag, retaining paint; while
it is ticked, department Closed is checked and disabled. A zone shows only the whole-venue tick
and keeps its Open/Closed strokes. Department all-day paint uses the grid’s Closed all day display
and prevents strokes until unticked, including when changeovers differ. Painting a whole day Closed
by hand also checks the department tick and locks its column; unticking that saved or hand-painted
closure clears its paint, so the season hours show through. Changing the venue’s
changeover can refuse until affected all-day department paint is unticked and saved.
Each date's season hours are drawn faded under the paint; what is painted replaces them for that
stretch. A department paints its periods and Closed; a zone paints Open and Closed over its
department's day, with the zone's season closures drawn as Closed. A zone's Closed paint keeps its full range,
as in the season painter, with "<department> closed all day" behind a date its department is
closed; changing the department's paint leaves its zones' closures untouched. A date's ⋮ offers Copy to… and
Clear. A one-off date uses its own changeover. If the dates have different starts, each column
has its own ruler. Yearly repeats use a shared ruler at the venue’s start in force. When changing
Every year either way, a range that crosses the destination ruler’s start or a full-day closure
at a different start keeps the current setting and names the department or zone and date to clear or repaint. Copy to…
keeps the clock times and names the first destination whose changeover a range crosses. It keeps
the chooser open and copies nothing until the selected dates fit.
Opened on a public holiday with no special day, a new day starts with the holiday's
name and its date (on a picked run whose first date is the holiday, every date of the run) and can
be saved as it opened; when a special day of that name exists, the painter
first offers Add to <name>, which opens the one with the latest date with this date, or every date of the picked run, added as an
unsaved change, or Add special day; once the new day is edited or a save of it is sent, no offer is made. Save stays quiet until the draft changes and has a name and at least one date. Field errors follow a Save attempt or refusal. On a phone, a dated draft starts with the details folded so the grid is visible. The summary starts with Add a name while the name is blank. A refusal that marks a detail opens the disclosure, which stays open while you correct it. Save sends the name,
Every year, the dates and their whole-venue Closed ticks, and paint only for each department or zone and date
whose paint differs from what is saved. Save closes the painter, back to the view it was opened
over; a refused save keeps it open with its message beside Save; paint made while a save is in
flight keeps it open, unsaved, with the answer as the saved state, and so does paint dropped while
the save was out because its department or zone was removed or made inactive, with the notice that
says so. A save
answered after a newer painter has opened neither closes nor marks the newer one. A live refresh reads a stored day again: its name and Every year each follow what is now
stored unless the draft has changed them, when the draft and what it is compared against both stay.
The dates follow what is stored one by one: the draft keeps the dates it added and the whole-venue Closed ticks
it changed, leaves out the dates it removed, and keeps a date no longer stored when it changed that
date's tick or paint, so Save puts the date back. Paint follows per department or zone and date: the saved paint takes what is stored, and
the draft keeps its own only on the dates it changed (`merge`, `special-day-painter.ts`; the cases in
`special-day-painter.races.test.ts` and under "a live update while the day is open" in
`special-day-painter.save.test.ts`). A refresh that removes a department or zone with
edits, or makes a department with edits inactive, drops those edits and says so beside Save; while
a save is out, that waits for its answer or refusal; edits the save stored are not dropped, and
after a refusal only the refusal is shown. Otherwise a refusal keeps the draft. A name refusal
appears under Name. A date refusal without an overlap marks that date’s heading. Other refusals
appear beside Save. One that names a
department's or zone's paint also switches the picker to it and marks that date's heading, and a
date another special day holds says "<name> already holds <date>." and marks that date's column
when it is one. Delete asks first, saying
so when the day repeats every year, and closes the painter. A venue viewer gets the painter
read-only: no paint row, no Delete, and nothing in the panel or grid changes.

The staffing painters (`staffing-season-painter.ts` and `staffing-special-day-painter.ts`, under
`packages/staffing/src/dashboard/`) paint how many people of each staff role a department or prep
station needs, in the same frame, on a staffing grid (`staffing-grid.ts`) built from the parts
venue-service exports from `@waitron/venue-service/painter`. Each carries its Opening hours twin's
band: the season painter's in its season's colour once its read names the season, the special-day
painter's solid in the special-day purple from the moment it opens. The season painter's bar holds ✕, the
heading "<season>: standard week", ‹ the season chip ›, a department-or-prep-station picker, and
Cancel and Save, with the line "Every week from <first day> to <last day> needs this staffing,
except on special days." under it, over a column per weekday. The special-day painter's bar holds
✕, the heading "<name>: special day, <dates>" (the special day's dates, written as runs as in
the Opening hours editor; "<name>: special day" when the day has none; "Staffing" while it loads),
the picker, and Cancel and Save, over a column per date of the day. A paint row offers the staff roles,
**Add staff role**, which opens the staff-role dialog with “Add and paint with it” and chooses the
role it saves, and How many, from 1 to 50. Both hours and staffing paint chips reserve the width of
bold text so selecting one leaves the row in place. The paint row reuses the “Drag down a day to paint”
clause from Opening hours' hint; staffing adds overlapping blocks rather than replacing them.
Both How many controls clamp whole numbers to 1–50, restore the last count for other text,
and let you clear the input while typing, restoring the count when you move to another control.
A block's hover tooltip gives the full day, role name, count and times while its editor is closed.
Each role keeps adjacent lanes in name order throughout the day. A lane is at least
`--wt-tap-min` wide. The grid scrolls sideways when its columns need more room. Short blocks may
have no inline text at the whole-day scale. The month's today marker is a badge (the day number on a
phone); the surrounding focus ring marks keyboard focus. Dragging down a column adds a block of
the chosen role and number, even over an existing block. Clicking a block picks it, draws its
outline and opens its editor: Staff role (a searchable list) and How many on one row, and
`[Cancel] [Delete] … [Save]` below, with a fixed gap keeping Save apart from Delete. Only the picked
block's top and bottom edges resize it, by a drag that starts on one. The block stays
picked until the focus leaves both it and its editor; a click on the editor's blank space stays
inside it. In both painters a block's editor opens beside it so you can reach its resize edges.
It tries the end and then the start, using the space below or above when neither side fits. It keeps
a change only on Save, which Enter in How many also presses; Cancel, Escape, a click outside, the
focus leaving, or a drag that paints or resizes throw the change away. Save stays quiet until the
role or number differs from the block's, and while a block's staff role no longer exists it waits
for a known one. Delete or Backspace anywhere in the editor deletes the block, except inside Staff
role or How many.
Each column's ⋮ offers Copy to… and Clear; in the special-day painter it also offers Follow the
season, and a date that follows the season reads "Follows the season". Special dates with
different business-day starts show a clock scale per column. If a copied block crosses the start
of a selected date, the chooser stays open, names that date and leaves every selected date alone.
Behind the staffing blocks, a department's opening periods are faint bands in their own colours.
A guide label is hidden while a staffing block covers any part of it. A prep station shows the sending ranges of the periods whose
menus route it dishes, ending at the period's end, in one stable lane per sending department. A long
department name is truncated to one line so it leaves room for the period; the day's accessible
description keeps every full department name, period and time. Empty department and station
guides read Closed. The paint row explains the shading for the selected area;
a viewer gets the same explanation without paint controls. One draft holds every area,
so the picker keeps edits; Save stays quiet until the draft changes and sends only the days that
differ from what is saved. The staffing is read when the painter opens, when ‹ › step, and after
each save, never on a live change; the staff roles follow live changes. After a save, each day not
edited since takes what was read; an area or date that is gone drops its edits and says so beside
Save. A refusal that names one edit switches the picker to its area, marks that day's heading and
is told beside Save. A person who may only look gets no Cancel or Save, no paint row, and a grid
that does not change.

A form that saves opens with its primary action (Save, Add…) disabled and drawn
`secondary`. As soon as its draft differs from what was opened, the action is enabled and drawn
`primary`; undoing the change back to the opened values makes it quiet and disabled again (owner
decision, 2026-10-07, A331). "Changed" is the draft scope's `isDirty()`, never a second comparison
written per screen (two stated exceptions, the till's profile dialog in the batch 4c entry below
and the staffing grid's block editor in the A761 entry):

- take the scope with `draftScopeFor(this, owner)` from `@waitron/ui`. It hands back the
  application's `coordinator` — `undefined` where no `LeaveController` is above the form, as in a
  widget test — and a `scope` that follows the draft either way. Keep gating the leave paths
  (`beforeClose`, Cancel's `requestClose`) on the coordinator, not on the scope. The scope's
  `commit` and `dispose` redraw the host, so a form left open after a save draws its action quiet
  again;
- leave an unchanged passive snapshot's baseline alone. Calling `scope.commit` also retires an
  unanswered leave choice, even when the repeated baseline belongs to another clean form in
  that choice's scope (`packages/ui-core/src/unsaved-changes.ts`, `invalidate`). The two
  unchanged-read cases in `apps/dashboard/src/screens/receipt-editor-boundaries.test.ts` keep
  the receipt and language forms' questions current;
- a form that takes its scope in `willUpdate` and disposes it on disconnect takes a new scope only
  while `this.isConnected`, and asks for an update when it is put back (Lit runs none on
  reconnect). Disposing the scope redraws the form, so without that check a form taken out of the
  page takes a new scope while detached, and once put back it does not ask before discarding an
  edit made after that. The till's party name, bill name, invoice recipient, extras picker and station
  dialogs and the floor's Rename window, the dashboard's unit, extras list, option
  list and option label forms, Add to menus picker, a section's Add products picker
  and the Home page tab's shortcut picker, the menus screen's section and menu details form and an
  include's Edit dialog, the staff
  edit and new person forms, the variant and purchase forms, the bookings form, the
  product editor and the department dialogs, Settings and zone settings and the Patch live menu
  window do this; with the check deleted, a reconnect case in the `*.unsaved.test.ts` that
  covers it fails (the unit form's is in `product-forms.unsaved.test.ts`);
- an edit made BEFORE the form is taken out still counts once it is put back: keep the value the
  scope last committed — the opened value, then each saved value and, in the till's party name, bill name and Guests
  windows, the floor's Rename window and the guest counts of Split a table's panel, each value stored on another till while they are open — in a field the disconnect does
  not clear, commit it into the new scope, and clear it wherever the form really reopens, or a
  reopened form starts changed. A form that follows a stored value also notes a change to it that
  arrives while the form is out, because the update that sees it runs while the form is detached,
  and follows it once put back (`#storedChanged`). A form that forgets on disconnect which record it opened re-seeds
  its fields when put back and replaces the edit; it keeps that identity instead, and renews on
  disconnect only the token that stops a write started before it left from saving or closing it.
  The staff edit and new person, variant, purchase and bookings forms, the product
  editor, the unit, extras list, option list and option label forms, the menus screen's section and menu details form, an include's Edit
  dialog, the Add to menus and Add products pickers, the Home page tab's shortcut picker and the department dialogs, Settings and zone settings do this, each with an edit-first reconnect case; so does the Patch
  live menu window, whose committed value is always no changes. A menu's Schedule and Change time window does too, though it takes its scope at opening and again as it is put back rather than in `willUpdate`, so it is not in the list above: put back onto the same menu it keeps its edit, onto a different one it closes unchanged, and taken out during its write it closes as it is put back and reads the list again rather than keep its edit, so it leaves nothing to send a second time; a write that fails after that, while the panel still shows that menu, shows on the panel, outside the window, as one sentence saying it may not have gone through, and the panel reads the list again; the sentence stays until Schedule or Change time is opened again or the panel follows a different menu (`menu-publications.unsaved.test.ts`). The till's party name, bill name, Guests, invoice recipient,
  extras picker and station dialogs, Split a table's panel and the floor's Rename window keep it and count it, each with a reconnect case in its
  `*.unsaved.test.ts`. That accounts for every form in the list above;
- bind the action through `saveActionState(scope)`: `variant=${s.variant}` and
  `?disabled=${s.unchanged || <the form's own conditions>}`;
- return early from the save handler while `saveActionState(scope).unchanged`. `disabled` stops a
  person, not a test: a `.click()` on the `wt-button` host still reaches the host's click listener
  while its inner button is disabled;
- a create form with nothing typed is unchanged. A form whose opened state is already savable (a
  duplicate, a pre-filled value the operator must confirm) passes `{ savableAtOpen: true }`, so it
  is never stuck disabled. **Turn on backups** uses this option for switched-off stored settings
  and for an unchanged retry when the box could not reload usable settings after saving them
  (watcher, 2026-11-24);
- a changed form that is blocked — failing its own checks after the first press, busy, a nested
  window open — stays drawn `primary` and disabled. A refused save leaves the draft changed, so the
  action stays enabled;
- the setup wizard's step navigation is not a save, and neither is a sign-in;
- the Products browser's Move and Delete dialog draws its confirm `secondary` while it waits for a
  destination or for the folder summary, or after the summary failed, and its own variant once it
  can act; while it is working (`loading`) it keeps its own variant (owner, 2026-10-08, A409).
  Change unit and the image picker are `secondary` throughout, and so are the Products browser's
  toolbar Move and the Structure tab's Move to section… (owner, 2026-10-09, A442). The owner made this the rule for the
  dashboard and the till (2026-10-08, A416): a button that is not a
  save is drawn `secondary` while it waits for a choice, a selection or a load, and its own variant
  once it can act, keeping its own variant while its own action is being sent. A416 brought these
  under it: the Products browser's toolbar Delete; on the
  **Extras** and **Options** pages, the Delete confirmation, Add extras list, Add options list and the Used by
  window's Edit; Print on a QR label; Print a copy on Reprint the receipt; the profile
  window's Edit; and Change the backup key in the backup key dialog. The owner extended it (2026-10-08, A427) to a
  button disabled because its row's own state rules the action out: it is drawn `secondary` while
  ruled out and its own variant otherwise; which conditions disable it is unchanged. A427 brought
  these under it: Publish on a menu's Preview while the menu has blockers, which
  keeps its own variant while its own publish is being sent; and a modifier's Remove in the product
  editor while the variant window, the image picker or any window the Products screen opens for the
  editor is open, which keeps its own variant while the Products screen is sending a request for the
  product (its `busy`). A417 brought the till's under it: the Confirm that asks which station makes
  a dish after a refused edit; the dead-ends dialog's Continue; the extras picker's Add when adding a
  dish (when editing one it is a save); and Cash and Card on the pay card, while the basket or bill has no
  lines, or while the basket's pay controls are held for a line not yet saved that cannot be sold
  as it stands or is stale, or for a part-paid order, keeping the brand colour through a payment being sent,
  through an order being placed from the counter tab, and when only an invalid tip disables Card
  (in dark, while switched off in those cases, the dim disabled fill, A535).
  On the table screen, the foot's Send waits for at least one sendable dish. Ticking a dish starts
  selecting, and Send these waits for a ticked sendable dish. Disabled actions are quiet and
  available actions use their primary colour. The allergy question and dish assignments run before
  the send when needed.
  **Exception: quiet Pay with unsent dishes** (A803 slice 3, owner amendment 5). While the bill on
  a table screen has unsent dishes on the screen (a line in the screen's own New order, or another
  person's draft of that bill drawn with dishes in its Take over panel; another bill's do not
  count), the pay section's **Pay with bill payments** and the tender's Cash, Card and confirm buttons are
  drawn `secondary` (the foot's Pay is always `secondary`), and none is `disabled` for it, because
  the tap
  explains: it starts nothing and shows the bill's label and `bill_pay.unsent` ("Bill 1. Send or
  remove the unsent dishes before paying.") in a `role="alert"` line just above the foot (at the end of the pay section where the screen
  draws no foot), brought into view. Showing another bill, or the bill having no unsent dish left, clears the line.
  The bill payment dialog, reopened from a held payment or opened before the dishes were read,
  starts no new payment while the bill has unsent dishes; its Check again of a payment still without an answer always goes ahead. Guards: in
  `apps/till/src/`, `screens/till-table-order-screen.panel-footer.test.ts` ("quiet Pay while this
  bill has unsent dishes"), `widgets/tender-pay.test.ts` ("A803 table pay"),
  `till-app-bill-payments.test.ts` ("A803 quiet Pay …") and
  `screens/till-table-order-screen.bill-controls.a11y.test.ts` ("A803 quiet Pay", both themes).
  A649 brought Add a device's Pair (Add for a returning device) in the waiting-devices table
  under it (owner, 2026-10-14): it is drawn `secondary` while the screen holds no pairing hold.
  A689 brought the translations dialog's Translate all under it: it is drawn `secondary` while the
  latest suggestion read does not say the service is on, or while a run is being sent or
  translated, and keeps its own variant while its own press is being sent.
  A841 slice 5 brought the Look card's Use Waitron's look under it: drawn `secondary` throughout,
  and disabled while the draft already is Waitron's look or a save is under way.
  A841 slice 6 brought Advanced's Reset all to worked-out under it: drawn `secondary` throughout,
  and disabled while nothing is set by hand (no value and no typed code) or a save is under way.
  A798-B slice 7 brought the Box status page's Free ("Liberar") under it. It is not drawn until
  the box's read has answered (the page draws no rows until then, nor until the bell's read has
  answered or failed); once drawn, it is `secondary` and disabled while the box has under 500,000
  bytes to free (it then reads "Nothing to free"), on a mirror or a fenced node, and after a press
  until the box is read again; `primary` once it can act, keeping `primary` while its own deletion
  is being sent.
  A798-B slice 7b brought the same page's Retry now under it. It is drawn on the Tax agency row
  only while the box's read carries what waits to be sent (`outbox`); once drawn, it is
  `secondary` and disabled while no record waits to be tried again, while the row has no
  `fiscal.records_unsent` notice, while the box waits for its tax-agency certificate, and after a
  press the box answered until the box is read again; `primary` once it can act, keeping `primary`
  while its own press is being sent.
  A758-6 brought the till's Refund button on Give back a payment under it: drawn `secondary` while
  no reason is chosen or the reasons are loading, `primary` once a reason is chosen, keeping
  `primary` while its own refund is being sent. It stays enabled and explains a missing reason on
  press.
  The **Refund** button in a receipt's Refund window is disabled until a payment is
  chosen (and, for **A dish**, a dish is ticked) and while field errors shown by a press remain; it
  is drawn `secondary` until the box's check of the refund has answered, a reason is chosen and
  no field error is shown, then `primary`, keeping `primary` while its refund is sent. Before a
  press it stays enabled with no reason chosen, and the press marks the reason.
  Not covered: a button disabled only while a request is being sent, an action blocked by its own
  field checks on other screens, and the sign-in screens. Nothing guards it across screens.

These forms follow the rule
([backlog](../backlog/dashboard.md#a-forms-save-stays-quiet-and-disabled-until-something-changes-a331-owner-2026-10-07) A331,
[plan](../superpowers/plans/2026-10-07-a331-save-follows-changes.md)),
and nothing guards it across screens:

- batch 1: the product editor and the variant form;
- batch 2a: the "VAT class for new products" default (retired by VAT rates piece A, PR 3b, 2026-11-23); the unit form, new and existing; the options list and its
  option window; the extras list; Add to menus after a product is created; a section's Add products;
  a menu's Schedule and Change time on its Preview tab. Units' Change unit, the Products browser's
  Move and Delete dialog and the image picker act on what is selected rather than save a draft, so
  they keep their own rules; the reason for each is in
  [the Batch 2a notes](../superpowers/plans/2026-10-07-a331-save-follows-changes.md#batch-2a--menu-and-menus-forms-outside-lane-ds-preview-bundle-15-files);
- batch 3a (the service-status rows and the new status's Save were retired by A757 slice 2,
  2026-10-19): the
  kitchen's late flags (retired by A756 PR 5, 2026-10-23); the venue details editor (now the Venue card, A755 below); My schedule's cover and time-off requests; the
  receipts page; the backup screen's turn-on form and settings editor; the bucket copy form; your
  profile's details and its credential dialogs; the edit-person and new-person dialogs; the purchase
  form;
- batch 3b: the print agent's Edit dialog; the printer details' Edit form; the
  calibration wizard; the Bluetooth printer Pair dialog; the Edit device dialog; the device profile
  editor, new and existing; the card reader's Rename dialog; the bill attestation's Record; the held
  payment's Record;
- batch 4a: adjustment reason create/edit and the bill's comp limit; booking create/edit; image
  upload and names edit;
- Opening hours: the season painter, the special-day painter, the period dialog and the season dialog.
  A366 slice 4 retires the separate Station hours page and its draft editors;
- Departments: Add and Rename department, Add and Rename zone, Move and Add to department,
  the Settings form (including transfers) and the selected zone's settings. Their sibling
  `*.unsaved.test.ts` suites cover reconnect. Disable confirmations have no draft and stay `danger`.
  Slice 6 replaces the inline editors described in
  [the earlier Batch 4b table](../superpowers/plans/2026-10-07-a331-save-follows-changes.md#batch-4b--the-venue-service-screens-slice-1-rewrote-lane-b-a331-4b);
- A429 slice 2: the floor plan editor, a full-window modal whose Save sits in its header. Its leave
  cases are in `apps/dashboard/src/screens/floor-plan-editor.unsaved.test.ts`;
- A504: the Floor plans page's set dialog (Add, Rename and Copy set,
  `packages/venue-service/src/dashboard/floor-plan-set-dialog.ts`), through `draftScopeFor` and
  `saveActionState`. Its leave cases are in `floor-plan-set-dialog.unsaved.test.ts` beside it. The
  Delete set dialog takes no draft scope;
- A503 part 2: the floor plan editor's Add joined table window. Its leave cases are in
  `apps/dashboard/src/screens/floor-plan-add-joined-table.unsaved.test.ts`;
- A494: Venue settings → Business's Change legal name dialog. Its leave cases are in
  `apps/dashboard/src/screens/legal-name-dialog.unsaved.test.ts`;
- Venue settings → Business's Change registered address dialog. Its leave cases are in
  `apps/dashboard/src/screens/registered-address-dialog.unsaved.test.ts`;
- A1566: Venue settings → Business's Change bank account dialog. Its leave cases are in
  `apps/dashboard/src/screens/bank-account-dialog.unsaved.test.ts`;
- A755: Venue settings' Venue and New products cards, each editing in place. Their leave cases are
  in `apps/dashboard/src/screens/venue-details-panel.unsaved.test.ts` and
  `apps/dashboard/src/screens/venue-defaults-panel.unsaved.test.ts`;
- A980 S1a: Venue settings' Privacy card, editing in place. Its leave cases are in
  `apps/dashboard/src/screens/venue-privacy-panel.unsaved.test.ts`;
- A841 slice 5: the Look card on Venue setup → Appearance, editing in place
  (`apps/dashboard/src/screens/look-card.ts`). Its leave cases are in `look-card.unsaved.test.ts`
  beside it, Advanced's (A841 slice 6) and its sections' (A841 slice 12) among them;
- A841 slice 13: the theme name dialog (`apps/dashboard/src/widgets/theme-name-dialog.ts`); Make a
  copy and Save as new theme… open already savable. Its leave cases are in
  `theme-name-dialog.unsaved.test.ts` beside it;
- A231q: the mail server settings form (`apps/dashboard/src/widgets/email-settings-form.ts`); the
  invoice email dialog shared by the till and dashboard (`wt-invoice-email-dialog`, with
  `invoice-email-dialog.unsaved.test.ts` in each app); and an office printer's Add
  (`apps/dashboard/src/widgets/page-printer-add.ts`), which opens already savable when discovery
  found a name or address. Each has a `*.unsaved.test.ts`. An A4
  printer's name is edited in the printer details' Edit form (`apps/dashboard/src/screens/printers-screen.ts`,
  A405), whose leave cases are in `printer-details-a4.unsaved.test.ts`;
- A1321: Servers' Remove dialog (`apps/dashboard/src/screens/servers-screen.ts`) takes no draft
  scope and has no `*.unsaved.test.ts`: its two statements are a confirmation, not staged input,
  and each opening of the dialog starts with both off. The same holds for Remove's reset statement
  on a former main server and the Will not return dialog's confirmation (A1561): one switch each,
  off at every opening;
- A585-1: the Staff roles page's staff-role dialog (`packages/staffing/src/dashboard/staff-role-dialog.ts`).
  Its leave cases are in `packages/staffing/src/dashboard/staff-role-dialog.unsaved.test.ts`;
- A585-4: the season and special-day staffing painters
  (`packages/staffing/src/dashboard/staffing-season-painter.ts` and
  `staffing-special-day-painter.ts`). Each has a sibling `*.unsaved.test.ts`;
- A795: Venue settings → Business's AEAT certificate dialog
  (`packages/fiscal-verifactu/src/dashboard/certificate-dialog.ts`). Its leave cases are in
  `certificate-dialog.unsaved.test.ts` beside it;
- A761: the staffing grid's block editor (`packages/staffing/src/dashboard/staffing-grid.ts`).
  Its Save writes its own comparison (`sameBlock` of the draft against the block as it was opened),
  and it takes no draft scope and has no `*.unsaved.test.ts`. The owner asked for "a Save rather than saving
  on a click outside" (owner, 2026-10-16), so a click outside throws the change away; taking no scope, so that leaving the painter does not
  ask about the editor, is Decision 8 of the
  [A761 plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-17-a761-staffing-grid-paint-and-editor.md). Closing the
  tab, reloading or going Back with a changed editor open therefore also throws its change away
  without asking;
- batch 4c: the venue-service local holiday Add and Edit (its Remove and Forget stay `danger`
  confirmations, and the holiday area saves on choice); and the
  till's profile dialog, whose Switch waits until another profile is chosen. The profile dialog writes
  its own comparison (`chosen !== activeProfileId`) instead of a draft
  scope: a scope registered with the till's coordinator would be unsaved whenever another profile is
  chosen, so the app's unsaved-changes check before a switch (`#onProfileSwitch` in
  `apps/till/src/till-app.ts`) would ask about the switch itself every time. See
  [the Batch 4c table](../superpowers/plans/2026-10-07-a331-save-follows-changes.md#batch-4c--the-venue-service-forms-nobody-else-is-changing-and-the-tills-profile-dialog-lane-c-a331-4c);
- batch 2b, the menus screen: the menu details form, new and rename; the section form, new and
  edit (one form, `dashboard-section-details-form`, mounted twice); and an include's Edit dialog.
  The screen's other windows, the menu price fields and Publish act at once, confirm an operation or
  only show, so they have no Save to gate, except the Add products window and the publication
  schedule, which are batch 2a's, and the Home page tab's shortcut window, whose Add follows the rule
  since A336, and the Structure tab's Move to section… dialog, whose Move follows the rule since A337; the list is in
  [the Batch 2b table](../superpowers/plans/2026-10-07-a331-save-follows-changes.md#batch-2b--the-menus-screen-and-the-preview-bundles-files-lane-c-a331-2b);
- batch 5, the till: the party name dialog; the order screen's Name this bill window
  (`apps/till/src/widgets/bill-name-dialog.ts`); the order screen's Guests window
  (`apps/till/src/widgets/party-guests-dialog.ts`); the schedule's cover and time-off requests; the full
  invoice screen; the extras picker when it edits a line (adding a dish never waits for a
  change, through `savableAtOpen`); the station dialog's Make at (its Move keeps today's look); the
  floor's seats dialog, opened by Change seats, or with a suggested total by a merge (A747; Join can accept that total unchanged) (`apps/till/src/widgets/today-seats-dialog.ts`);
  the floor's Split tables window (`apps/till/src/widgets/split-joined-dialog.ts`); the floor's Rename window
  (`apps/till/src/widgets/today-name-dialog.ts`); the Counter's Custom item window
  (`apps/till/src/widgets/custom-item-dialog.ts`).
  The party name dialog, the Name this bill window, the Guests window and the floor's Rename window compare against the stored value, not the opened one, and follow a value stored on another till while they are open
  (`#followStored`).
  Every other till dialog that tracks unsaved changes takes an action — pay, refund, override, enrol,
  seat, send — and keeps its own rules; the list, with the reason for each, is in
  [the Batch 5 table](../superpowers/plans/2026-10-07-a331-save-follows-changes.md#batch-5--the-till-app-lane-c-a331-5).
  The till's forms that track no unsaved changes wait for Batch 7's follow-up audit.

These open already savable:

- the backup settings editor, when the stored schedule is not a wall-clock one, or no retention is
  stored: the form cannot show what is running, so it opens with its own defaults and Save ready
  (`#policyReplaced` in `apps/dashboard/src/screens/backup-screen.ts`);
- the Backups screen's Turn on backups when the stored settings are switched off: the form opens
  filled in from them, and turning them back on is itself the change (`#applyAction` in
  `apps/dashboard/src/screens/backup-screen.ts`);
- a new receipt printer's name dialog: pressing Add is the add;
- an office printer's Add, when discovery found a name or address: the dialog opens
  holding it, and pressing Add is the add (`suggestedName` in
  `apps/dashboard/src/widgets/page-printer-add.ts`); with nothing found it opens quiet;
- the theme name dialog's Make a copy and Save as new theme…: pressing Save is the copy
  (`savableAtOpen`, `apps/dashboard/src/widgets/theme-name-dialog.ts`);
- the calibration wizard when an add opened it: after a fresh add it confirms a new printer's
  default settings, and after a re-add pressing Save is what keeps the printer on, because closing
  the wizard switches it off again (`#calibrationOpenedByAdd` in
  `apps/dashboard/src/screens/printers-screen.ts`). This is the campaign runner's ruling of
  2026-10-08, still awaiting the owner's word. Opened from a printer's details, it opens quiet;
- the device pairing dialog's Pair: its settings step opens holding the name the device asked
  with, and pressing Pair approves the device;
- the first Add in "Add a card reader" on a reader not already in Waitron, holding the provider's
  name or a recognised reader's saved name; the other rows' Adds open enabled and outlined (`secondary`), so the
  dialog shows one teal Add (owner, 2026-12-04, A1854 r10);
- the Done of a card reader's "{name} is paired" step: finishing the step is valid ticked or not,
  so Done is enabled and teal once the profiles have loaded; with nothing ticked it sends nothing
  and closes (`apps/dashboard/src/widgets/equipment-profile-picker.ts`; owner, 2026-12-04, A1854
  r12);
- the floor plan editor's Add tables dialog, holding one table, four seats and the zone's name as
  the prefix: pressing Save is the add (`apps/dashboard/src/screens/floor-plan-add-tables.ts`);
- the routing cell editor on an inherited cell: Save pins the inherited choice as the cell's own
  (`savableAtOpen`, `packages/venue-service/src/dashboard/routing-cell-editor.ts`);
- the option window when it opens showing a refusal the options list handed it: pressing Save
  untouched gives the option back to the list, which clears that option's refusal (`#refusedAtOpen`
  in `apps/dashboard/src/widgets/option-label-form.ts`; owner, 2026-10-08, A410). Opened by Add
  option, or by Edit on an option with no refusal, it opens quiet;
- the translations dialog while Translate all suggestions are filled in: they are drafts nobody
  typed, so Save opens ready, and closing over suggestions nobody has edited asks nothing, because
  the draft scope compares only a person's own edits (`personalSubmission`, `apps/dashboard/src/widgets/content-translations-dialog.ts`).

Stripe's Connect and its add-reader Save, and SumUp's Connect, Pair and Try again, are provider operations. Their actions keep
their existing validation and retry behavior. See the
[Batch 4a classifications](../superpowers/plans/2026-10-07-a331-save-follows-changes.md#batch-4a--module-forms-lane-e-a331-4a)
for each provider call path.

Preparation stations' Save editors follow the rule too (A331 batch 4d; A366 slice 4 for the
station and routing cell editors): the shared Add and Edit station form and the routing cell editor.
Rest-of-order, MOVED slips, identical dishes, held printing, waiting for the pass, a station's three late-flag minutes and its ready warning time, its bump mode, its changes after sending and where Close for today starts are edited in the station editor. Routing
Confirm and station service operations remain actions.

The setup audit (A331 batch 6, 2026-10-08) found no stored-setting editor to adopt this gate.
Admin, venue and certificate Next buttons continue the wizard; Connect adopts a primary with
credentials; Import stages configuration for provisioning; reset and restore controls run recovery
operations. Review confirms provisioning. These actions stay outside the Save rule, including when
the wizard reopens with filled input. The per-screen call paths and the remaining setup controls are
listed in [the Batch 6 audit](../superpowers/plans/2026-10-07-a331-save-follows-changes.md#batch-6--setup-stored-setting-editors-lane-e-a331-6).
If you add a setup editor that saves already stored settings, use `draftScopeFor` and
`saveActionState` with the early return, as described above.

The remaining-form audit (A331 batch 7, 2026-10-08) found no unreserved no-scope Save editor.
A selection that writes immediately, an inline Enter/blur commit, and a control that opens another
editor have no staged primary Save to gate. The print agent's setup button labelled Save restarts
connection and enrolment, including with its saved address after denial, so it remains available
without an edit. Recovery Retry also performs an operation. The recovery page's Start again
Continue is never disabled: the page loads no script, so the browser's `required` stops an empty
send (A1098). The replaced main box's page draws its Download the same way: no script on it enables the
button (A1558 PR 10b). The
[Batch 7 audit](../superpowers/plans/2026-10-07-a331-save-follows-changes.md#batch-7--remaining-forms-and-string-pages-lane-e-a331-7)
lists the call paths and the forms it left to their owning batches.
The 2026-10-08 [Batch 7b follow-up](../superpowers/plans/2026-10-07-a331-save-follows-changes.md#batch-7b--revisit-the-landed-reservations-lane-e-a331-7b)
revisited the hardware, till, menus and invoice foundation after landing and found no additional
staged Save editor. Batch 4b audited the service-period forms after A366 slice 1, and a
re-check after A366 slice 7 found no form missed (A487d, 2026-10-11).

The switch in the include dialog on a menu's Structure tab
(`apps/dashboard/src/widgets/include-folder-form.ts`) keeps the values of the fields it hides.
Switching it off hides the fields without clearing them, and switching it back on shows what they
held. A save with the switch off sends the switch alone, and the values stored for the hidden fields
stay as they were. Its cases "switching off hides the names, colour and photo, and switching on
shows the values again" and "submits only the switch when it is off" in
`apps/dashboard/src/widgets/include-folder-form.test.ts`, and "leaves the stored overrides alone
when none are sent" in `packages/menu/src/include-folder.db.test.ts`, hold it.

Give every field an explicit semantic `name`. Use the standard autocomplete purposes where they
exist: `username` for a login email, `current-password` for a login password, and `new-password`
for password creation and confirmation. A secret that is not the person's own sign-in, such as a
provider's API key or a Wi-Fi password, takes `new-password` or `off`; `wt-input` gives any
`password` field that names no purpose `new-password` (and a `search` field that names none `off`).
Measured on the SumUp API key field in the Modules dialog, in Playwright's Chromium 158 with one
saved dashboard login: with no `autocomplete`, a click filled the key field and put the saved email
into the Modules search box, although that search box already said `off`; `new-password` or `off`
on the key field stopped both. A customer's details typed on a shared till or office
machine take `autocomplete="off"` instead, so one customer's details are not offered to the next. A
generated name such as `wt-input-2` describes the widget, not the value, and gives automation
nothing useful to work with.

To let someone check what they typed, set `.passwordVisibility` on a `wt-input` with
`type="password"`. Supply localized action labels such as “Show password” and “Hide password”
and status messages for both states. The button sits at the end of the field and keeps the
entered value and selection when it switches the native input type. Name each action distinctly
when a form has more than one password field. Some existing forms supply their own button in the
`end` slot. An action in that slot takes precedence over the shared password button.

Put the final action row at the bottom of the form with `wt-form-actions`. Its default slot stays on
the bottom right. Put the expected primary action there. Put Cancel or Back in the `cancel` slot so
it stays on the bottom left. The `start` slot holds a leading action before it. Use the `above`
slot for a full-width bar inside the sticky footer, above the message and buttons. An empty
`above` slot takes no space. The floor plan editor's header is the owner's exception: Undo, Redo,
then Cancel beside Save (A502). **A destructive action in the row — Delete, Clear setting — goes in
the `cancel` slot after Cancel, keeping its danger look. Give both controls directly to the slot;
`wt-form-actions` owns their wrapping group and `--wt-space-2` gap, so Save
stands alone on the right: `[Cancel] [Delete] … [Save]`** (owner, 2026-10-16, making general what
A726 chose for the Routes cell editor on 2026-10-15). The special-day editor's top bar follows it
too, Cancel, Delete, then Save set apart (special-day painter, above; A762 plan, Decision 10, a plan
default extending the rule from a form's bottom row to a painter's bar). Nothing guards it across screens. A secondary action that belongs beside the primary action goes in the
`secondary` slot. The row's message runs from the form's left edge only when the row is the form's
full width. Where the row shares a line with something else, show the message with `formMessage`
directly before that line, or let the row take the full width (in a `wt-modal`, no wider than the form width)
while it has a message, as the Add printer dialog's address check does. The sign-in email,
password, passkey and Google screens put their own way in outside `wt-form-actions`, as a
full-width button with the form's message on its own line directly above it (shown with
`formMessage`); see the login section.

Outside a dialog's footer, the row stays at the bottom of whatever scrolls (the dashboard's main
column, a dialog's body, the page) while the form above it scrolls, its message included (owner,
2026-11-14, A1530). It sits on an opaque background read from `--wt-form-actions-surface`, which a
container sets to the colour it paints: `wt-card`, `wt-dialog` and `wt-modal`, the dashboard's main
column and the setup wizard's column do, and the till app sets it to the page colour its page paints.
A container that paints another colour sets it too, as the dashboard's settings cards and the till
order screen's action panel do. The row moves only within its parent element, so that parent holds
the row's own form and nothing above it, or the row sits at the bottom of the screen beside
whatever comes first. A scroller with bottom padding holds the row above that padding, so content
scrolling past would show through under the row. While the row is held, in browsers that support
scroll-state container queries, it draws a line along its top and paints its scroller's bottom
padding below itself in its own colour; it measures that padding from the nearest scroller that
holds it (the page counts as none). The dashboard's page column and the setup wizard's page have no
such padding: a held row's bottom meets their visible bottom. When focus moves to a field the held
row covers, or that the padding it paints covers, by Tab or by a script, the row scrolls whatever
scrolls under it until the field sits above it. A field beside the row, rather than under it, or in
a modal dialog or open popover the row is not in, is left where it is; the row watches focus only
inside its own parent element. A held row is always on screen, so the browser's `scrollIntoView`
on it would not scroll the scroller that holds it; the row's own `scrollIntoView` scrolls to where
it rests at its form's end instead. With `block: "nearest"` or `"end"`, what is said just above it
then comes into view above it, as the till's Split refusals need. A row with no slotted element and no message to show takes no room,
so a row kept only for a message covers nothing while the message is empty; a slotted element
hidden after it arrives still counts. A row in a dialog's footer is left as it was, since the footer
already stays in view: directly in its `footer` slot, including in browsers without style container queries, and inside an element placed
there in browsers that support style container queries. So is a row under an element that sets
`--wt-form-actions-in-place: true` (again only where style container queries are supported):
the floor plan editor's header and the printers' Check address line set it, so their buttons stay
level with what shares their line. Where a held row shares a
line with another button, as on the Look card, the line aligns them by their last baseline, so the
row's own padding does not set the button beside it lower.

The sign-in example below is not a save. A form that saves binds its action to its draft:

```ts
const s = saveActionState(this.#draftScope);
html`
  <wt-form-actions .error=${bottomMessage}>
    <wt-button slot="cancel" variant="secondary">${t("action.cancel")}</wt-button>
    <wt-button
      variant=${s.variant}
      ?disabled=${s.unchanged || busy || (attempted && failsOwnChecks)}
      @click=${this.save}
    >
      ${t("action.save")}
    </wt-button>
  </wt-form-actions>
`;
// save(): if (saveActionState(this.#draftScope).unchanged) return;
```

```ts
html`
  <wt-input
    name="email"
    autocomplete="username"
    required
    label=${t("login.email")}
    error=${emailError}
  ></wt-input>
  <wt-form-actions .error=${bottomMessage}>
    <wt-button slot="cancel" variant="secondary">${t("action.cancel")}</wt-button>
    <wt-button variant="primary" ?disabled=${attempted && failsOwnChecks}>
      ${t("action.continue")}
    </wt-button>
  </wt-form-actions>
`;
```

**A screen does not draw its own form field.** A `<select>`, a `<textarea>`, or an `<input>` that
takes text or a file is drawn by a field primitive; where none fits, add to one or add one. Guard:
`scripts/native-form-fields.test.ts`, weaker than its name — it reads text, and only the literals
of non-test `.ts` files under `apps/` and `packages/`, so a field made with
`document.createElement`, from markup no single literal holds, or with its tag name split across a
`${…}` is invisible to it, and the field primitives' own files, and `wt-data-table`'s (its search
box), are not read at all. It allows some files by name: the hidden username input the browser's
password manager reads, in `packages/ui/src/autofill-username.ts`, the print agent's setup page, the recovery page's
password box, and the carry-on form on the page a box serves while it waits for its peers, each held to the number of
lines it draws a field on, so a field swapped for another, a hidden input made visible, or a field
added on a line that already has one passes.

#### Frame or replace a library photo

To bring an off-centre dish into its thumbnails, open **Edit photo**, then **Adjust framing**.
The second window owns a separate draft. Drag inside the square, or focus it and use the arrow
keys to move the focal point by 1% of the source; Shift changes the step to 10%. Zoom runs from
100% to 400% and redraws during the drag. **In the menu list** shows the square crop, and **On the
dish's page** shows the 4:3 crop. On phones, the framing window fills the screen and the crops sit
below the slider. Reset returns to the centre at 100%. Done accepts that frame into Edit photo, even
when you changed nothing. Cancel and Escape discard only the framing window's unaccepted changes.
On a computer, clicking the backdrop also discards them.

Edit photo shows the framed picture and the upload's basename, falling back to the stored
filename for a photo with no recorded basename. **Replace photo** stages a file and resets its
framing, preserving every translated name. Only the outer Save sends the file, names and accepted
framing together. While Adjust framing is open, the outer Save is disabled and nested Enter does
not submit it. Cancel uses the existing leave coordinator. The framing window registers beneath
its photo editor so navigation also sees its private changes.

A background list refresh leaves an open draft alone. A refused save retains it and allows retry.
If another save changed the photo's revision, **Discard changes and reload photo** reads its new
values explicitly; with a leave coordinator, Keep editing retains your draft. Successful Save
closes before the library refresh, so a failed refresh offers no second submission. Local preview
URLs are released when their file or editor is replaced or disconnected. An old image load cannot
paint over a newer source.
The framing window keeps its original baseline across a temporary disconnect, so reconnecting
does not accept a private draft or remove its navigation protection.

In Small and Large, the public menu and its dashboard preview use the saved square crop in
the list and the saved 4:3 crop on the dish page. On a computer, Small list photos sit beside the
text and Large list photos sit above it. Dish names, descriptions, allergen choice notes and prices
use the full text width in that order. On the dish page, **Menu** sits
above a Small photo and over a Large photo. Choosing None hides dish photos. The menu logo uses
the display image in every size.

#### Protect an edited dialog before closing it

When a dialog holds staged edits, give its owner a draft scope with `draftScopeFor(this, owner)`
from `@waitron/ui`, which registers it with the shared coordinator when one is above the form; that
package also exports the `DraftOwner`, `DraftScope`, `LeaveCoordinator` and `LeaveReason` types for
form owners. Compare the values your
form would submit with its detached
starting snapshot. Call `changed()` after edits and reverts, and `commit(submitted)` as soon as
that write succeeds, before refreshing. Saving a child form commits its child scope; the
parent's server write still has its own baseline.

Bind the dialog's `beforeClose` property to a scoped coordinator request and return whether its
outcome is `"proceeded"`. Keep the callback reference stable while that editor is open:
`WtDialog.requestClose` rejects a pending close if its `beforeClose` callback changes. A background
render must not replace it while you are answering the question. Route Cancel through
`requestClose("cancel")`: it restores the selected drafts and leaves without asking. Close, Back,
Skip and switching actions use `"navigation"` and still ask about unsaved work. Route an existing
backdrop action through `requestClose("backdrop")`. Native Escape uses the same gate,
including after a focused control was disabled (a field disabled while its save is sent) and
Chromium dropped focus to the page body: the most recently opened dialog still open is asked when it
has a `beforeClose`, unless the page already handled the key, the key ends a text composition, or one
of these is open and does not hold the dialog: a popover that is not manual, such as a row menu, or
a modal `<dialog>` that is not a wt-dialog's, counted as above it whenever it opened (`packages/ui/src/components/wt-dialog.test.ts`, "still asks its guard on Escape once
its focused field is disabled" and the "page-body Escape" cases). The
dialog stays open while asking, and a later answer cannot close a different opening. `closeAfter("saved")` and
`closeAfter("security")` bypass a pending question for a successful write or forced teardown.
An owner's `open` binding still controls rendering; it is not a user-dismissal path. The floor
plan editor's full-window modal leaves with its route: its Cancel link first discards its scoped
drafts, then requests guarded navigation. Its `beforeClose` requests guarded navigation directly
and returns false, so the modal goes only when the route changes.

Use one `LeaveController` from `@waitron/ui` in each application shell. Render its confirmation
with `render(copy)` and resolve that same coordinator from a connected descendant with
`leaveCoordinatorFor(element)`; the request crosses shadow roots and stops at the nearest shell.
Dispose each form scope when its owner leaves. The controller disposes its registry on shell
disconnect and creates a new one on reconnect. Call its `forceReset()` for a forced security exit;
that call also tolerates a shell whose teardown has already run. The coordinator's `isAsking()` says
whether a leave question is on screen, for code about to change something that question covers.

For an action that leaves every registered editor, call
`coordinator.request({ scopes: "all", reason, proceed })`. Keep editing preserves every selected
input; Discard restores only dirty inputs before your continuation runs. An explicit ID list
selects those owners and their descendants, while `[]` selects none. Supply `except: [retainedOwner]`
when the action keeps an editor mounted; its descendants are retained too. A new or changed
affected owner invalidates an unanswered question. Application shells use these selections for
voluntary logout, locale changes and navigation; retained order drafts are explicitly excluded
from transitions that keep them.

The controller renders one `wt-unsaved-changes` per application, supplying `heading`, `message`,
`keepLabel` and `discardLabel` from that application's translations. The compact confirmation focuses Keep
editing, offers a danger-styled Discard changes action and emits `wt-unsaved-choice` with
`detail: { decision: "keep" | "discard" }`. Escape chooses Keep. Closing its `open` property
for an aborted request emits no choice. Its message is the inner dialog's accessible description.
Keep the original editor mounted until the coordinator approves leaving, so Keep restores focus
and preserves the draft. Read-only and automatically saved forms need no draft scope.

The dashboard, till and setup shells share this controller and the accepted-history adapter.
Its leave callback receives the destination URL so Account settings can retain underlying
page drafts. Sidebar and product-link requests defer screen changes until acceptance. Plain
same-app anchors use the dispatched click's composed path; modified clicks, new-tab targets
and downloads keep browser handling. Fragment-only form links keep their target's handler,
which owns any leave request. The dashboard catches a link click before the link's own handler
sees it, so a link that handles a plain click itself (the product swatch that opens Edit in
place) carries `data-own-click` to keep it, and a link with `aria-disabled="true"` is cancelled
there and goes nowhere. The department dialog's Receipts tab protects its authored draft: the
receipt editor (`dashboard-department-receipt-editor`) takes a draft scope of its own, and closing
the dialog asks one question covering it and the department form's draft. A tab or
management-link departure asks about all outstanding drafts; Venue settings keeps receipt
language separate from its other settings.

Each form owns its comparison and successful-write boundary. Compare membership for selected
ID sets and preserve order for submitted positions. Nested image forms retain File identity;
a child save commits that child without committing its parent. Independent receipt, credential
and inline-row writes commit separately. A failed refresh after a successful write cannot make
that submitted value dirty again. Read-only views, immediately saved controls, safety
acknowledgements and the staffing grid's block editor (A761) remain exempt.

The dirty-only unload listener requests the browser's own warning. Activated desktop Chromium
checks cover reload, external navigation and closing with a Schedule draft. The
[design](../superpowers/specs/2026-10-05-unsaved-changes-warning-design.md) records activation and
platform limits; mobile process termination and every-platform reliability are unverified.
Sign-in screens — the dashboard's sign-in screen, including the account set-up and password-reset
form an emailed link opens, and the till's PIN sign-in — take no part in the leave check: they
register no draft scope, never ask, and never request the unload warning (owner, 2026-10-11, A499).

#### A value saved from its own table row

The course list (`apps/dashboard/src/widgets/course-list.ts`) edits one field in its own row.
Enter or leaving the field saves it. Escape restores the saved value. A malformed name or a refusal
naming that field appears under it. The field stays read-only while the request is out. A refused
Delete appears in the confirmation dialog, and a refusal without a field appears under the list.

On a menu's **Structure** tab, the shared Save and Cancel bar stays in view while you edit the
arrangement and prices. A price field names the dish or variant. A dish with variants shows
their price or range and names any clashing variants. A clashing price field shows **Set a price**
as its placeholder and describes the disagreement.

A set menu's **Dishes** section stages its dish surcharges across courses and places a sticky
Save and Cancel bar below the course tables. If a column choice hides a surcharge error, the
bar names the dish. The **Variants** dialog saves its edits separately.

#### Choose a setting's control by the question it asks

A setting that turns one thing on or off is a `wt-switch` whose label names that thing, never a
dropdown or joined buttons offering yes and no. A setting that picks one of two or three named
ways is a `wt-segmented-control`, so every choice shows without opening anything. A `wt-combobox`
is for a longer list, or one that grows with the venue's data, such as printers or stations
(owner, 2026-11-30). The station editor follows all three, pinned by the "draws yes/no settings as
switches…" case in `station-editor.test.ts`; nothing checks other screens, and
older forms still offer some short choices as dropdowns.

#### The field box

Every field primitive — `wt-input`, `wt-textarea`, `wt-price-input`, `wt-number-stepper`,
`wt-combobox`, `wt-address-lookup` and `wt-colour-chooser` — draws the same filled field box, from one shared stylesheet, `fieldStyles`
(`packages/ui-core/src/field-styles.ts`; `packages/ui` imports it as
`@waitron/ui-core/field-styles`). `wt-input`'s `variant="outlined"` (which `wt-price-input` inherits) is the exception: it
replaces the fill and bottom line with a border on every side (see its row), and `wt-combobox`'s `variant="boxed"` is the other; both draw that border with `boxedFieldStyles` from the same file (see "The boxed field" below). The box is `.field`, exposed as the `field` part: a
`--wt-color-field-fill` background with `--wt-radius-md` top corners and square bottom ones, a
`--wt-field-line-width` line of `--wt-color-field-underline` along its bottom and no border elsewhere,
at least `--wt-field-height` tall. Inside it sit the label, a real `<label for>` (see "Accessible,
clickable labels"; `wt-colour-chooser`'s label instead names its button through `aria-labelledby`,
and the button under it takes the click), and the control, `.field-control`, which has no border or background of its
own. The value paints `--wt-color-field-value`; a placeholder or hint paints `--wt-color-text-muted`.

The box carries data attributes its primitive sets, and `fieldStyles` draws each, except
`data-search`, which only `wt-combobox`'s own styles read:

- **The label rests or floats** (`data-label`, from `fieldLabelState`; `wt-number-stepper`'s
  always floats, see its row). It rests — centred in the
  box (in `wt-textarea`, on its first line) at `--wt-font-size-md`, which the primitive's own
  host sets whatever the text around it (14px at the normal root) — while the field is empty and unfocused, has no hint and no placeholder, and is
  not a date or time type (`date`, `time`, `datetime-local`, `month`, `week`), whose empty field
  the browser fills with its own format text. Otherwise it floats, at `--wt-font-size-sm` at the
  top left, with the value or hint under it. A value set from code rather than typed floats it
  too. An input, a textarea and the button of `wt-combobox` and `wt-colour-chooser` draw the value
  at `--wt-text-control-font-size`, at the resting label size with a mouse and two pixels larger
  with touch at Waitron's default text size. An input and `wt-combobox` draw a placeholder at that
  size too. In those two buttons the chevron
  sits at the box's middle beside a resting label, and the box is as tall with the label resting
  as with it floated. The resting rule also leaves out a box whose control the browser marks `:autofill`;
  `packages/ui-core/src/field-styles.test.ts` checks that the rule is there and parses.
  `packages/ui-core/src/components/wt-input.test.ts` forces Chromium's autofill pseudo-class and
  compares the field's painted fill and bottom line with a plain field in both themes; it does not
  exercise the browser's saved-password flow. Resting or floated, the label is
  `--wt-color-text-muted`. A label longer than the box is cut with an ellipsis on one line; the
  ellipsis is on the label's text, `.field-label-text`, so a required field's `*` after it is
  never the part cut.
- **Focus** (`:focus-within`): the bottom line becomes `--wt-field-line-width-active` of
  `--wt-color-primary` and the label `--wt-color-field-label-focus`. The line marks focus
  on a valid field. A dropdown whose list is open (`data-open`)
  with a search box (`data-search`) drops this marking, because the search box's own line marks
  focus. `wt-combobox` owns both open-list rules: it drops the marking when a search box is present,
  and keeps it when there is none, wherever focus is; an
  invalid field shows its red line instead, and disabling the field closes the list without drawing
  the marking first.
- **Invalid** (`data-invalid`, from `invalid` or a non-empty `error`): the line becomes
  `--wt-field-line-width-active` of `--wt-color-danger` and the label `--wt-color-danger`, and both
  stay red when the field receives focus. When the control matches `:focus-visible`, the box
  draws `--wt-focus-ring` at `--wt-focus-offset` so you can see where focus is while you correct
  the error. The message is a paragraph under the box, read after the hint in the control's
  `aria-describedby`.
- **Disabled** (`data-disabled`): the fill is `--wt-color-field-fill-disabled`, the bottom line is
  a dashed `--wt-field-line-width` line of `--wt-color-field-underline` drawn by the box's `::after`, so
  a disabled field is as tall as an enabled one, the label and value are `--wt-color-text-muted`
  (the label stays muted even when the field is invalid), and the cursor is `not-allowed`. A
  disabled field box is not dimmed by `--wt-opacity-disabled`.
- **Read-only** (`wt-input`'s `readonly`, which sets the native input's `readonly`): the value
  cannot be typed over, and no data attribute changes, so the box keeps the editable field's fill,
  line and value colour, and its label floats like any field holding a value. The course list
  uses it while a name is saving to keep focus in the field.
- **Compact** (`data-compact`, whenever no label is drawn: `hide-label`, `variant="outlined"`, or no `label` at all): the
  box's least height is `--wt-tap-min` instead of `--wt-field-height`, which makes a single-line
  field exactly the tap-target height.

What each primitive adds in or around the box — `wt-input`'s `end` slot, the price field's sign and
unit, the stepper's buttons, the dropdown's chevron and list — is in its row of the primitives table
above.

A short explanation of a field is its hint (below), not a question-mark button (owner, 2026-10-03).
Use `wt-help-tooltip` for an explanation too long for a hint, and for a field that starts filled in,
where a hint would never show, and for a control with no text box to hold a hint — a file picker,
a tick box, a dropdown that starts empty (owner, 2026-11-03). Outside the setup wizard it takes `mode="help-mode"`, so it shows
only while help is on (see Help mode). The setup wizard's shop step decides which field gets which in its
`FIELD_HINT` and `FIELD_HELP` maps for its text fields. The venue name is in both: `#field` gives
it the "?" and no hint in Demo, where it starts filled in, and the hint otherwise. The
receipt-language choice keeps its own
"?" (`apps/setup/src/screens/venue-screen.ts`). In Venue
settings, the Venue card puts a Help badge beside the locked Province label (owner, 2026-11-30,
A1666). A time zone change still shows a review box.
Give its question-mark button a localized `aria-label`. It opens on click, stays open while you
interact with it, and closes when you press Escape or click anywhere outside it. Place it in the
`help` slot of a `wt-input`, `wt-textarea`, `wt-combobox`, `wt-price-input`, `wt-number-stepper` or
`wt-file-input`, which puts it beside the field box, at the box's trailing end and centred on it,
outside the box, so it never sits in the control's own click area. That is always mode; a badge
in help mode hangs over the box's corner instead (see "Help mode").

#### The boxed field

`wt-combobox variant="boxed"` is a dropdown drawn as a box rather than a filled field, for a list of
choices on a sheet, such as the till's device sheet. It is `--wt-field-height` (56px) tall, with a
`--wt-field-line-width` border of `--wt-color-border` on every side, `--wt-radius-md` corners and
`--wt-color-surface` behind it. The label floats over the value in muted `--wt-font-size-sm`, the
value is `--wt-font-size-lg` at `--wt-font-weight-medium`, and the `chevron-down` sits at the
trailing end, centred in the box's height; an empty boxed field rests its label in the middle, as
the filled one does. For the refund details and approval sheet, add `label-above` to show the
muted label and its required mark above a 48px dropdown. The visible label still names and opens
the same control.
`highlight` draws a `--wt-field-line-width-active` border of `--wt-color-primary` on
`--wt-color-surface-lifted`, to mark a choice that has just changed. Focus, and an open list
without a search box, draw that same thicker border in `--wt-color-primary`; an invalid field draws
it in `--wt-color-danger`, with its label in that colour; a disabled field has a dashed border on
`--wt-color-field-fill-disabled`. A thicker border moves neither the label nor the value.

The border, its focus, invalid and disabled forms, and the missing bottom line come from
`boxedFieldStyles` in `packages/ui-core/src/field-styles.ts`, which `wt-input`'s
`variant="outlined"` uses too. A primitive adds it after `fieldStyles`, puts `data-boxed` on its
`.field`, and declares there `--wt-field-box-fill`, its background, and
`--wt-field-box-line-invalid`, an invalid field's border width. The combobox adds the height, the
lifted `data-highlight`, the open list's border and the room that keeps a thicker border from
moving the text. The outlined `wt-input` is 44px high by default and uses `--wt-color-bg`, a
`start` slot for its icon and an invalid border at `--wt-field-line-width` that thickens when
focused, outside forced colours. The label names the input. For a standalone search, pass
`type="search"`, a `placeholder` that names what you can find, and a localized `clear-label`.
The field uses `--wt-color-surface` and a `--wt-color-field-line` resting border, and supplies a
magnifier. While it has text, ✕ clears it and returns focus to the
input. Escape clears editable search text outside text composition. The hint names the input
unless you pass `label`. Keep the open combobox’s internal search line.
`scripts/native-form-fields.test.ts` checks fields written with `type="search"` and `wt-input`
fields with `search` as a hyphen-separated part of their `name`. It checks that they use the
outlined variant with a clear label. The scan reads literal markup and skips computed types and names.
See `wt-input.test.ts`, `wt-combobox.boxed.test.ts`, and the boxed cases in
`wt-combobox.a11y.test.ts` and `wt-combobox.forced-colors.test.ts`.

#### Inherited values

Pass an `inherited` value to `wt-input`, `wt-textarea` or `wt-price-input` when leaving
the field empty uses a value from elsewhere. A nonempty `value` takes precedence over the
placeholder and hint. The empty control shows that value in muted ink with a small arrow and adds the value
and its optional localised `suffix` to the control's description. Set `inTable: true` to hide the
arrow in a repeated column. A price uses its normal number format.

In a single-choice `wt-combobox`, supply one empty-string option with `inherited: true` and a
localised `label` such as “Inherit: Mains”. Its `valueLabel` gives the closed text on its own.
The row stays first during search. Enter picks the active match or Add action. If neither is
available, move to the Inherit row with the arrow keys and press Enter, or click it. The closed
trigger shows the arrow unless `inTable` is set and adds `inheritedSuffix` to the accessible
description if supplied.

In a `wt-segmented-control`, give the empty-string Inherit button a localised label without the
followed choice's name. It shows the arrow. While Inherit is selected, the followed button
stays unchecked and gets a ring. The group description says the followed value and the
localised suffix. Choosing any of the other buttons fixes the value and removes the ring.

In Devices, equipment cells show choices fixed on each device. Where equipment applies, a blank
cell follows that device's profile. Equipment columns sort by the resolved name. Where equipment
applies, screen readers hear the inherited label with “from the profile”. Edit puts the profile
choice in the Inherit row.
When another device holds the profile choice, the row says “Inherit: None”.

#### Hints

A field's hint is its placeholder, not a line under it (owner, 2026-09-30). The `hint` of
`wt-input`, `wt-textarea`, `wt-price-input` and `wt-number-stepper` shows inside the empty field as
its placeholder, and `wt-combobox`'s as the trigger's text while nothing is chosen, painted
`--wt-color-text-muted`; in a single-line field a hint too long for the field is cut with
an ellipsis. Chromium draws
that ellipsis only while the field is not focused; a focused field clips the hint at its edge
(seen 2026-10-01 in Chromium screenshots of three 250px fields, one
focused; adding `text-overflow` and `overflow` to `::placeholder` did not change it). The
hint is also kept, hidden from sight, as the control's accessible description, because a
placeholder disappears once the field holds a value. A `placeholder` set as well wins: the field
shows it, and the hint is then only the description. Either way a hint is seen only while the field
is empty, so a field that starts with a value (a stepper at 0) shows its hint only once it is
cleared. A control with no text box has no placeholder, so its hint is a muted `--wt-font-size-sm` line,
first in its `aria-describedby`: under the control for `wt-segmented-control` and `wt-slider`, and
inside the drop box for `wt-file-input`. A paragraph placed beside the `wt-input` cannot be its description: in Chromium an `aria-describedby` naming an id outside the input's shadow root gave the input
no description (measured 2026-09-26 with Playwright 1.63.0's Chromium, reading its accessibility
tree; the same reference inside the shadow root did describe it).

For a number field whose explanation would be cut short, use `help-text` on `wt-input` or
`wt-price-input` (A1856). The text wraps below the field and its label stays floated. The input's
accessible description starts with the help text, followed by any inherited value, error, currency
sign and fixed unit. Use `placeholder` for a separate short example. If you also set `hint`, it can
still supply the placeholder, and `help-text` supplies the accessible description.

#### Addresses

Use `wt-address-lookup` for the street field. The same field accepts manual entry and offers
suggestions as you type when it has a provider. The dashboard checks Cloud on opening an eligible
Spanish venue or registered address form. The till checks while the recipient fields are open.
Choose a suggestion to fill the editable fields, then check them and press Save or Next. Google Maps
appears in the suggestions and below the filled street. The credit stays if the provider becomes
unavailable and clears when you edit, reset or save the address.

Setup and the dashboard keep your line 2 unless the suggestion brings a second line. Setup and
the registered address dialog use the selected area code or postcode for the province. The Venue
card keeps the stored province and explains a suggestion in a different one. It offers suggestions
while you can change the street, line 2, postcode and city. A suggestion in another country leaves
the typed address in place and shows the refusal below Street.

Turn off **Same as the venue's address** to enter the registered address in parts. The street
field stays mounted while hidden so the five-search limit survives toggling the switch. Street,
postcode and city are required. The registered address saves as a single line with blank parts
left out and opens split into its parts again. The till joins all selected street lines into its
one street field, replacing any floor or unit you typed there. It uses the area code or postcode
for the province. If it knows neither, you
can fill the province yourself.

#### A field that falls back to another value

The older screen examples below describe their current fields. When you update them, follow
[Inherited values](#inherited-values).

Customer translation fields remain optional, including the default language. Units keep required
staff name and abbreviation fields separately. In Edit translations, compare languages in bounded
columns; Missing in filters rows independently of Jump to language. Keep personal edits and the
focused native input when the page or visible languages change. Save one deliberate batch of at
most 100 fields; show original, current and draft text when a saved field changes. A full batch
leaves additional suggestions waiting. Use fix stages a freshly checked correction; Save commits it.
The language-row warning wraps, and the Actions column stays pinned at the end.


In the product editor, an empty text or price field that follows another value shows it through
the shared `inherited` property. Type a value to fix it here, even when it matches the inherited
one. For an extra's price set `inTable: true` to leave out the arrow. A variant description follows
the parent's description only while it is blank in every language. If the variant has a description,
a blank language can show the variant's default-language text, as in a product's editor.

A220's reader check and the owner's decisions behind these hints (#1069, #1073), moved here from
`docs/backlog.md`:

**What a description reader shows — checked by running, 2026-10-02.** A throwaway menu test
built a product described only in Spanish (the default), a variant with its own Spanish description
and a variant with none, then read them through `listProducts`'s effective read, the product
editor's read, the published menu (`buildMenuDocument`) and the live offers the till receives
(`applyLiveFields`). Nothing fills a missing language anywhere: (a) the product carries `{ es: … }`
only; (b) the described variant's effective description is its own `{ es: … }`, not the parent's;
(c) the bare variant's effective description is the parent's map. The published menu and the till's
offers carry only the dish's own description and NO variant description at all, and nothing outside
the product editor shows a product description today — no till screen, receipt, ticket or menu.
This command printed nothing:
`grep -rn "\.description\b\|description:" apps/till/src apps/server/src --include='*.ts' | grep -v '\.test\.ts'`
(a control over `apps/dashboard/src` printed 30 lines). The wider `grep -rln description` hits in
those folders, read one by one, include no product description (they are names of lines, options,
sections, products and units, the venue's operation description, and comments); under
`packages/*/src` the first command's only product-description hits are in `packages/menu` and
the column's declaration in `packages/db`. So the hint and the reader disagree in one way: the hint
shows the default-language description in another language, while every reader carries nothing
there — there is no printed menu text to match yet.
Precedence on a variant with both: its own description wins, as (b) showed, and wins as one value
across every language (the coalesce of the whole column in `effectiveProductColumns.description`,
`packages/menu/src/variant-fallback.ts`, read, not run with a parent in a second language).
**Decided (owner, 2026-10-02):** a customer-name field in another language shows the
default-language name as its hint, _"which is what we'd show on the menu anyway if it is missing"_
(the owner's account of the menu; check it against the reader before relying on it). The prep station
name shows its hint too: the staff name, which is what `kitchenPresentationName` prints. A
description field in a secondary language shows the default-language description as its hint.
**Decided (owner, 2026-10-03, A220b):** on a variant's page whose own description has text, a
blank language other than the default shows the variant's own default-language description as its
hint, where there is one, as a product's does; the parent's description is a hint only while the
variant describes itself in no language.

- **Course and takeaway VAT** on a variant start with an **Inherit** row. The closed field shows the
  inherited value with an arrow. An ordinary row for the same value fixes it. Inherit shows
  **None** for an unset parent course and **Unavailable selection** for a course missing from the
  list. The variant's unit always follows the product and appears beside the price.
- **Allergens and diet**, in the product editor's Details, shows allergen and diet chips directly. “Contains none
  of the 14” records a reviewed empty allergen set; leaving every allergen unticked without that
  choice remains unreviewed. Gluten and Nuts open indented kind chips. A variant's **Inherit**
  choice keeps its allergens inherited, with the parent's choices pale, ticked and read-only;
  an own choice replaces that set. Diet edits and allergen edits retain the other field's own value.
  The parent's diet labels are shown pale and ticked: selecting one starts the variant's own diet.
  A diet label implied by another own choice is pale and ticked, with “· from {label}” muted; it cannot
  be removed on its own, even if it is also stored explicitly. Displaying implications does not
  add declarations to the saved set, and removing an implying label retains any explicit ones.
- **An image** shows the fallback picture itself (`dashboard-image-upload`'s `inheritedImage`).
  In the variant form it has no visible caption, and its alt text names the main product's photo
  (`editor.inherited_image_alt`); Remove sits beside Choose image where it would for a photo of
  the variant's own, disabled, with the accessible description “Uses the main product's photo”
  (`image.remove_inherited_hint`). The widget sets `wt-button.ariaDescription`; the inner button
  receives `aria-description`. With no photo at all, own or inherited, there is no Remove. In the
  product editor, the inherited photo uses the ordinary thumbnail border beside Name. The button's
  accessible description is “The main product's photo” (`editor.inherited_image_alt`).

A name is not hinted from a parent this way: a variant's names are its own. In the editors of
products, variants, options lists, options and extras lists, a blank prep station name, and a blank
customer-facing name in the venue's default content language, show the record's own Name as their
placeholder (on a variant, the variant's Name); a blank customer-facing name in any other language
shows the default language's customer-facing name, or Name while that is blank too. Each follows the
field it copies as it is typed (`optionalTextFields`, `apps/dashboard/src/widgets/form-fields.ts`).
The menu section form, which is also a menu's Add and Rename form
(`apps/dashboard/src/widgets/section-details-form.ts`), hints its blank customer-facing names the
same way, with its first field (Internal name on a section, Name on a menu) in place of Name; it has
no prep station name.
The Edit dialog of a menu included in another (`apps/dashboard/src/widgets/include-folder-form.ts`)
hints each blank customer-facing name with what the customer menu would then show: the default
language's name, or the included menu's staff name when every name is blank — and nothing when the
save would be refused, because the default language's name is blank while another language has one.

### Fold a long form into collapsible sections with summaries

A form that shows everything an entity can carry becomes one long stack of fields, and the fields
somebody actually changes most days get lost in it. Fold the optional detail away instead: keep the
frequently-edited fields always visible and put the rest inside a `wt-disclosure`.

In Menu Structure, **Edit product** opens the same editor used in Products. The photo opens it at
the image control. Save updates the product immediately. Closing the editor returns focus to the
Structure row’s actions or photo.

The product editor (`apps/dashboard/src/widgets/product-editor.ts`) is three cards (see "Lay out a
long form in a dialog as cards" below):

1. Category, Name with one pencil-marked thumbnail beside it opening the image and colour controls,
   and the Available switch. The pop-up follows the thumbnail while it is visible and opens with
   focus on its first control. Escape closes it and returns focus to the thumbnail.
2. **Details**, a `wt-disclosure card` and the only part that folds. It holds five groups, each a
   `fieldset` under a `.group-label` `legend`: Prep station (prep station name and Course), On the
   menu (customer-facing names and descriptions), Allergens and diet, VAT (the "Eaten here" line,
   VAT when taken away and, under it on a saved product or variant with a rate of its own, a
   correction just recorded with **Download the report**, the scheduled changes, each with
   **Remove**, then **Change from…**; absent when the venue has
   neither) and Ordering (Standalone ordering by; absent on a variant's page). The groups are
   `--wt-space-6` plus `--wt-space-2` apart.
3. The price, with no group label above it because the field names itself, then Variants and
   **Extras and options**, each under a `.group-label`, all always open. A variant's page holds only the price
   here.

Three rules make the fold safe rather than merely tidy.

**Every collapsed section carries a summary of what is set inside it**, passed as `summary`, as
named values in `summaryFields`, or as rows of named values in `summaryRows`. In the product
editor it shows only what is set: an empty field is left off, and a section with nothing set shows no closed line at all. Each value follows its field's name, in normal weight, and
values are joined with a middot. A value that needs someone's attention is marked `warning` and
drawn in the warning colour; a value the section takes from elsewhere is marked `placeholder` and
drawn in the summary's muted ink.

Details' closed line has one row per group that has something set, each row cut after two lines
with its later lines indented under its first. A cut can hide a later value in that row
completely, so opening the section is what shows every value. Prep station's row reads "Prep
station name: Café c/leche · Course: Drinks". On the menu's row puts each language's text after
its upper-case code: "Customer-facing name: EN: Beef tenderloin · ES: Solomillo de ternera ·
Description: EN: … · ES: …". Allergens and diet always has a row: the allergens with their kinds,
separated by commas, "None" once someone has said the dish contains none of them, or "Not yet
reviewed" marked `warning`; then the chosen diet labels followed by the labels they imply. VAT's row
names VAT when taken away while the product has a rate the form offers, followed by its next
scheduled change, if any ("VAT when taken away: 10% · 21% from 1 Jan 2027"), and Ordering's names
Standalone ordering by unless it is Anyone. On a variant's page, inherited allergens, diet labels
and takeaway VAT stay visible in muted ink. Course and description appear on the closed line when
set on the variant.

The Extras editor's closed **Customer-facing names** line shows each entered name after its
upper-case language code. Open the section to see which name a blank field follows.
The Extras editor keeps the prep station name out of the section, as a field of its own directly
under Name. The options list and single option editors show Name, Prep station name, then a plain
Customer-facing names heading with every language's field visible. They have no names fold.

**A section holding a validation error opens itself and cannot be closed again while the error
stands.** That is `has-error`: setting it forces `open` true and makes the header inert, so the
header click does nothing and the chevron stops presenting itself as a live control. Without this,
an invalid submission can point at a field nobody can see. Clearing `has-error` does not re-collapse
the section — the person is left looking at the field they just corrected.

A folded section may hold folded sections, each with its own closed line: Advanced on the Look card
holds five (`apps/dashboard/src/widgets/theme-advanced.ts`). An invalid field opens every fold
around it, and a warning opens none.

**Open/closed state is not remembered across openings.** In the product editor Details is open
when creating a product and closed when editing one. Closing a section does not discard its draft.

A disclosure draws no line. A `card` disclosure uses the raised card frame. The heading is bold and
the muted chevron at the far end is `--wt-font-size-sm` square. Both stay in place as the section
opens. The summary appears while the section is closed.

The body takes `--wt-duration-disclosure` (900ms) to open or close, moving the following content
with it. Its closed summary gives way to the body when opening starts. Closing makes the body inert
while it shrinks, then hides it, and only then does the summary appear, fading in over the same
duration, so it never pushes the shrinking body down. Reduced motion opens and closes at once and
shows the summary without fading. A close cut short because the section stopped being drawn
shows the summary when it is drawn again. A validation error exposes the body at once, including
when a close was in progress. Repeated toggles reverse from the current height.

The body is a plain default slot, so the section's content is ordinary form markup and every rule
under "Forms" above still applies inside it — including opening a folded section that holds an
invalid field when a submission fails.

### Lay out a long form in a dialog as cards

A long form in a dialog sets `--wt-dialog-surface: var(--wt-color-bg)` on its `wt-dialog` (or the
`wt-modal` around one), so the whole window, footer included, is the page's grey, and puts each part
of the form in a `wt-card raised`. A part that folds is a `wt-disclosure card`, which draws with
`wt-card`'s own frame and raised styles (`cardFrameStyles` and `cardRaisedStyles`, exported from
`packages/ui-core/src/components/wt-card.ts`), so the folding card and the fixed ones match. Within
a card, a group of fields sits under a `.group-label` heading. The product editor is the first
screen built this way, and the owner wants the pattern reused across the dashboard
(`docs/superpowers/specs/2026-11-23-product-editor-quieter-design.md`, decisions 11-13).


Two notes on the primitives this pattern uses, both in the table above:

- `wt-disclosure` emits `wt-toggle` with `{ open }`, and reflects `open` and `has-error` as
  attributes, so a host can style or query the state from outside.
- `wt-price-input` is the money field a priced form wants: an amount joined to a trailing unit
  button. The button's visible text is its accessible name, so a unit button's `unit` must never be
  empty. A plain money field with no unit is `fixed-unit` with no `unit`, as `priceField`
  (`apps/dashboard/src/widgets/form-fields.ts`) draws it. Its `locale` draws the euro sign in the amount where that language writes it. A fixed-unit value that is not money, such as a percentage, is `fixed-unit` with `unit="%"` and no `locale`, as a reason's item limit draws it. It emits
  `wt-change` on input and `wt-unit-click` when the button is pressed. On a product's own page the
  product editor draws its price field with that button, whether or not the product has variants,
  and on `wt-unit-click` opens the unit chooser: a `wt-dialog` titled Pricing unit, placed beside
  the editor's `wt-modal` rather than inside it. It is the
  compact modal width (448px at 1280px wide): its `--wt-dialog-max-width` is
  `min(90vw, var(--wt-modal-compact-width))`, and its contents take the body's full width. It holds the
  unit dropdown, with the product's unit chosen, and Add unit; its footer's Close button and Escape
  shut it without changing the unit, and choosing a unit changes it and shuts the dialog. Either
  way focus goes back to the button that opened it (`focusUnit()` on the price field). A refused
  unit opens the chooser once, with the refusal under the dropdown, and the price field shows the
  refusal while the chooser is shut, after the price's own message when the price is wrong too.
  The dropdown, like Add unit, is disabled while the editor is saving or has another of its windows
  open. Add unit leaves the chooser open under the unit form, so a
  cancelled form returns focus to Add unit; a saved one chooses the new unit and shuts the
  chooser. On a variant's page the editor sets `fixed-unit` and shows the product's unit as text,
  because a variant's unit is always its product's (A222), and draws no chooser. A product with
  variants also has a unit button (`pricing-unit`, a ghost `wt-button` drawn as text) in the variants table's Price heading,
  reading “Price · Each ▾” or the selected unit and opening the same chooser. Each stays first in
  the chooser; other units use the dashboard language, falling back to the content default, and
  sort alphabetically by that displayed name. A
  table 30rem wide or less hides its price column and that button with it, so on a phone the price
  field's button is the way to the unit. The extras list form's price cells set `fixed-unit`: a
  row shows its product's unit, which is chosen on the product, so a unit button there would be a
  control that does nothing. Where that form is 30rem wide or less, the unit moves under the amount
  as text that breaks inside a word where it must, so a long unit does not widen the table:
  `extra-list-form.test.ts` checks that with "kilogramos", "Unidadesdeembalaje" and a multi-word
  unit name against the one-letter "g". Its price cells pass `locale`, and the field's own growth
  keeps "9999.99" whole beside the sign. Measured 2026-09-29 in headless Chromium with the default
  font at `--wt-font-size-md`, then 15px: "9999.99" is 58.9px wide; with the sign inside a 96px box it had
  56.8px to 57.8px, and with the box grown by the sign it has the 70px to 71px it had without one
  (English and Spanish, with a unit button and a fixed unit). Re-measured 2026-10-01 for A179 in
  headless Chromium (Vitest browser mode, Playwright 1.63.0, macOS) in `--wt-font-family`: "9999.99"
  is 55.5px at 14px, against 59.0px at 15px in the same run; the box figures were not re-measured.
  **2026-11-15:** typed fields now use the scalable 16px minimum described under Structure; these
  earlier measurements describe the former typography. The price field now has a 6.25rem (100px at
  the normal root) base width: at 16px, Verdana needs about 74px for "9999.99", while the former 96px
  field left 72px after padding.

Inside Allergens and diet, `dashboard-product-nutrition-picker` draws the choices directly, with no
second summary. Its **Allergens** and **Dietary** headings use the Field label role, quieter than the
group's own label. Native button chips expose their pressed state and support Enter and Space.
An attempted Save with Gluten or Nuts selected without a kind marks each missing kind group,
opens the section and focuses the first group. Save waits until those local errors are fixed;
a request refusal alone leaves retry available.

### Dashboard banner

Keep the dashboard's branded banner across the full page width, on the login screen and every
authenticated screen. In Demo and Preparation, put `wt-demo-bar` above it; in Live, the banner is
at the top. The menu and page content belong underneath the banner. The
banner shows the venue's logo when one is set (`wt-venue-logo`, `size="banner"`, alt empty,
Waitron's lockup in its fallback slot), else the canonical Waitron lockup, and then the deployment
taxpayer's legal name. The name sits on the lockup word's baseline whenever the lockup is what shows
(no venue logo, or a venue logo that failed to load), and is centred on a venue's own logo. While a browser with no saved copy of the venue's theme
waits for its first theme read, the logo's place is an empty `wt-venue-logo` `size="banner"` box; a
read that fails or passes its 5-second limit (`VENUE_THEME_TIME_LIMIT_MS`) ends the wait with the
lockup.
The trailing banner controls use Material Outlined icons at 18 px in 44 px buttons. Keep the
alert count at the bell's upper corner, clear of the glyph. **Report a problem** uses the feedback
icon at every width and keeps its accessible name and tooltip. Once a session is active, the account
button shows the person's initials in a 28 px circle and names the person for assistive technology.
Use the person icon while the name is unavailable. The menu starts with the person's name and, when
present, their email, then Account settings, Theme, Language, About Waitron and Log out. About Waitron opens the About
window (`dashboard-about-dialog`), which also opens from the sign-in screen's foot line: a small
ghost button under the sign-in form (and under Powered by, when shown) reading
"Waitron <version> · Declaración responsable" when `/legal/about` names a release, and "About
Waitron" until the read answers, or when it names none or fails. Opening the window with no answer
held reads `/legal/about` again. Below the drawer breakpoint (`48rem`) the
banner takes two rows: the menu toggle, the logo (the venue's, or Waitron's lockup) and the menus
share the first, with the logo shrinking when space runs short, and the legal name and Live mode
pill take the second. Signed in, while a venue logo is in use and has not failed, `wt-powered-by`
(`login.powered_by`) sits at the identity row's trailing side, just before the alerts bell or help
switch, with a `--wt-color-border` divider at its trailing edge; below the breakpoint it takes the
second row's trailing end, after the legal name or, when the two do not fit, under it, with no
divider (A1096, `apps/dashboard/src/dashboard-app.powered-by-banner.test.ts`). The floor plan editor
covers the banner and the menu with its full-window modal; its Undo, Redo, Cancel and Save keep one
row down to 320 px (A502). Signed out, the Theme chooser (`wt-theme-chooser`) and then the language
chooser (`wt-language-chooser`) sit at the trailing edge, with nothing after them (see "Navigation
and language controls"). After sign-in, put Theme and Language in the account menu. Theme is a row labelled Theme
holding a joined bar (`wt-segmented-control` with `manual-activation`) of Light, Dark and Device,
words only. Device keeps the accessible name Follow device. The dashboard and the till share
`themeChoices` in `packages/ui/src/theme-choices.ts`; its `onPick` gets the choice and the bar, and
the owner closes its menu. Its `layout` uses `wt-language-chooser`'s layout names:
`group` (the account menu and the till's More and
name menus) draws the label muted and small at the start and the bar at the end, at least `--wt-space-2`
apart, with no line of its own, from `choiceGroupStyles`, which the host adopts and the language chooser's `group` layout uses
too. Outside the account menu, that row is padded `--wt-space-4` at both ends, and by as much below when it is a menu's last
row. When the bar does not fit beside its label, it goes on the next line, `--wt-space-2` under the
label and starting at its left edge. `segmented` (the till's Floor More sheet) is a `wt-menu-row` with its line under it;
there the Language bar's words are `--wt-font-size-md`, as Theme's. In a handheld's More menu the
Language and Theme bars are `--wt-space-2` apart. The account
menu pads both rows `--wt-space-2` by `--wt-space-3`, as its other rows, and pulls the language button
out by its `--wt-space-4` end padding, so its arrow ends where the Theme bar ends. The button's end
then meets the menu's clipping edge, so its keyboard focus outline is drawn inside the button
(`outline-offset: calc(-1 * var(--wt-focus-offset))` on the chooser's `trigger` part). Pinned by
`apps/till/src/widgets/till-shell.theme-row.test.ts`, the account-menu Theme-row and language-button focus-outline cases in
`apps/dashboard/src/dashboard-app.theme.test.ts`, the layout cases in
`packages/ui/src/theme-choices.test.ts` and the Floor More language case in
`apps/till/src/widgets/till-shell.device-zones.test.ts`: label size, colour and start, the bar's end
edge as far in as the label starts, the wrapped bar's place, the room below the bar in a till's name
menu without a touch screen, the `--wt-space-2` between a handheld More menu's two bars, the account
menu's arrow, a press at its language button's far end, that button's whole focus outline (390 and
1280 px, both themes), the Floor sheet's Language words and no line under Theme; the till's More-menu cases
also keep at least 8 px between the Theme label and its bar, at
390 and 1024 px. With `reselect`, which the account menu and the till's More and name
menus pass, a pick of the checked choice reaches `onPick` too and closes the menu; the till's Floor
More sheet stays open on a Theme pick and leaves it out. The Language row labels a dropdown
showing the current language's full name and a chevron. It loads the list on open, opens below its
button, and scrolls when space is short. The account menu stays open while choosing a language. Escape closes the language
list first. Picking a language closes both and returns focus to the account button. Each language
appears under its own name, left-aligned. A Theme choice closes the account menu. Measured
2026-10-17 in the plan review for A681: a 52 px stand-in in the signed-in banner shrank the lockup
to 15 px at 360 px and 45 px at 390 px, below the 60 px floor in
`apps/dashboard/src/dashboard-app.test.ts`. Measured 2026-10-18 in A582's plan (M6, with the
language chooser still in the banner): a 44 px stand-in for the help switch left the lockup 23 px
wide at 360 px and 53 px at 390 px, in English. With the language chooser in the account menu
instead, the "add no height to the banner" cases in `apps/dashboard/src/dashboard-app.help.test.ts`
check, signed in at 320, 360, 390 and 480 px, in English and Spanish, for a Demo and a Live venue,
that the lockup is at least 60 px wide at every one of those widths, that the
logo is no taller than the menu toggle, and that the banner's height does not change when the bell,
the help switch and the account menu are collapsed to no height at their own width. They pin no
height in pixels: measured locally on a68cc3661, before the switch, the banner was 94 px for a Demo
venue and 102 px for a Live one, and CI's Chromium drew this branch's banner 1 px shorter than that
(run 39113231289). In Demo and Preparation, `wt-demo-bar` shows the mode,
the current dashboard page, a link to the device page, and an "Email inbox" link to `/email`
(the inbox screen, also linked from setup's done page). Signed out, the inbox link always shows;
signed in, it shows only to a session that may open the inbox screen (a manager or an admin). The
sidebar has no entry for that screen. Keep the bar on one line so it leaves room for the page
below. Its links scroll horizontally when they do not fit, keep their minimum tap height and
remain reachable by Tab.

When the session may see alerts, the alerts bell (`dashboard-alerts-bell`, a `wt-row-actions` with
the `bell` icon and a `wt-count-badge` in its `badge` slot) sits immediately before the help switch.
The badge is red when any open alert is an error, amber when any is a warning, and the brand colour (`--wt-color-primary`) when every open alert is a notice; each listed alert's leading edge takes its own level's colour. While there are open alerts,
the trigger's accessible name includes the count, because the badge has no name of its own. The
panel lists at most five alerts and, below the drawer breakpoint (`48rem`), spans the screen's width
less a small gutter. When new alerts arrive while the page is open, a `wt-toast` appears at the trailing edge just
below the banner row, including the update bar while it shows.
Below that same breakpoint it spans the banner's width less a small gutter on each side. The notice
that a person's tax-office month file is ready, could not be prepared or was lost to a restart is a
second `wt-toast` in the same stack, drawn under the alerts pop-up when both are open, so neither
covers the other and neither pushes the page down (looked at, without the bars, in both themes at
1280 and 390 px wide on 2026-11-16). The stack's empty parts, between the two and beside the
narrower, let presses through to the page (hit-tested in
`apps/dashboard/src/dashboard-app.tax-office-download.test.ts`).
While the floor plan editor
is open, the shell hands the stack and update bar to the editor's `notices` slot, at the top of
its modal, because the modal makes the page underneath inert. Elsewhere, and in the editor while another window is open over it, the toast is not drawn while a
window is open and appears, with its full countdown, once the window closes.
While the account menu is open, the alert pop-up waits too. The bell shows the current count,
and the pop-up appears with its full countdown when the menu closes.

Signed in, the help switch (`wt-help-switch`, named "Help" / "Ayuda") sits immediately before the
account menu, after the alerts bell when that shows; signed out there is none. Help stays on while
moving between screens and goes off whenever the dashboard returns to the sign-in screen
(`#returnToLogin`, `apps/dashboard/src/dashboard-app.ts`): on logging out, on the session expiring
here or in another tab, and on a request refused for the session. In the account menu, Account
settings sits in a `wt-menu-row` whose help says what it opens (see "Help mode", "A menu option").
Pinned by `apps/dashboard/src/dashboard-app.help.test.ts`.

When the server reports a different build from the one the page first saw, an update bar
(`wt-banner`, "Waitron was updated." / "Waitron se ha actualizado." with Reload / Recargar) appears
under the banner (at the top of the floor plan editor's modal while that is open), signed
in and signed out, and stays until Reload. It never shows beside
the box-reset notice, which has its own Reload. In Demo and Preparation `wt-demo-bar` stays above
the banner. Looked at on 2026-10-11 in English and Spanish, both themes, at 390 and 1280 px wide
(screenshots), and measured at 320: the message and its button fit on one row at 390, and at 320 the Spanish bar puts Recargar under the
message without spilling sideways. Reload loads the page again; on the demo stack the reloaded page
took the new build as its own and showed no bar.

The full-disk stop opens a `wt-stop-screen` over the signed-in dashboard. Box status and
Check card payments stay accessible. The shell keeps the warning above editors that open after it.
In Floor plan, the warning sits in the editor's `notices` slot. **Open Box status** moves focus
to the destination. **Sign in as a manager** opens the existing sign-in on top of the dashboard,
so a refused sign-in leaves the current session available. The shell reads
`GET /management-api/disk-stop` passively every 30 seconds and on any `incidents` change.
Tests: `apps/dashboard/src/dashboard-app.disk-stop.test.ts` and
`apps/dashboard/src/dashboard-app.test.ts`.

### Dashboard sidebar navigation

A sidebar page uses a flat `.nav-item` button. Resting pages use regular `--wt-font-size-md` text in
`--wt-color-text-muted`. Hover uses `--wt-color-text` on `--wt-color-surface`. The current page
has `aria-current="page"`, a `--wt-color-primary` leading edge, a `--wt-color-surface-raised` band
across the row and bold `--wt-color-primary-text` text. The line and weight make the current page
identifiable by more than colour.

Section headings and folded panel titles use sentence case, normal letter spacing, 14 px
`--wt-font-size-md` and weight 600 (`--wt-font-weight-bold`) in `--wt-color-text`. Each heading has
`--wt-space-2` above it. Indent pages in a headed section to start under the heading's text. Leave
`--wt-space-1` below the last page of an open section. With a mouse, the tops of the heading text and
first page text are about 32 px apart. The last page text and next heading text are about 44 px apart.
Unheaded staff pages and folded panel pages use the regular row padding.

Overview and Bookings sit at the top as direct rows with their own icons and use the section label
colour and weight when idle. When the browser forces its own colours, idle top-level labels use
regular weight so the bold current page stays distinct. Leave `--wt-space-3` between the last row
and the divider beneath it.
Each headed section combines its core and module pages in ascending order of their declared
`order`. A headed group is its own disclosure toggle except while a search term is typed
(below). Its header is a
`<button>` with `aria-expanded` and `aria-controls` pointing at its item list, a `chevron-down`
`wt-icon` that rotates 180° when expanded (pointing down at rest — "expand this way" — up when open
— "collapse"). Every headed group starts collapsed (owner decision 2026-09-28, replacing
expanded-by-default). Collapsed state is a plain `Set<NavGroupId>` in component state, not
persisted, so each load starts collapsed again — except the group holding the page it opens.
Whenever the current screen changes (the first load, a reload, the Back button, a nav click, a
search pick), and whenever a nav row or a search pick opens a page even if it is the page already
shown, that page's group is taken out of the set, so it shows open. After that its header collapses
and reopens it like any other group's (A161, owner 2026-09-30): a header click records the opposite
of what the header shows, and outside a search the header's `aria-expanded` and the item list's
`hidden` follow the set alone. A collapsed group holding the current page hides that page's row;
arriving at another page in it opens it again. Opening a headed group, by clicking its header
or arriving at one of its pages, closes every other headed group (A325, owner 2026-10-07).
Opening a pinned page closes every headed group. Rota under Team opens at `/rota`. Its Week, Month
and staffing editors share the Rota row. An address change or Back step within the same
sidebar row leaves a manually opened group alone. Typing a search term leaves those choices
unchanged.

A group draws no header when this session cannot open any of its pages. Search also hides a group
when it removes all of its pages.

A search box sits at the top of the sidebar, above the groups: a `wt-input type="search"` with
`hide-label`, named `nav-search`, whose hidden label (its accessible name) and placeholder are both
**Search pages**. A session with no permission for another navigation page sees My schedule and Orders in its sidebar, without a search box.
A session holding only See invoices for the tax office sees Invoices alone in its sidebar, without a
search box; its account settings still open from the account menu.
While the box holds anything but spaces (a trailing space finishes the last word), the nav
shows only the pages whose label in the current language matches it by the one search rule (see
Remembered, searchable, filterable tables), so "categorias" finds "Categorías", plus each page that
matches only with its group's header read beside its label. Within a group the pages whose own label
matches come first, closest first, then the others, closest first but without the label-length tie-break,
then in nav order. A page this person may not open never appears, however exactly its name is typed. A group with no match is hidden, header and all. A group with a
match shows open whatever its collapsed state. While a term is typed each shown header stops being a
collapse control: it is a plain `<div>` with no `aria-expanded`, no click handler and no chevron (an
empty space of the chevron's width keeps the label where it was), so clicking one changes nothing.
Picking a page opens its group, as any arrival does. After the grouped page matches, search lists
named destinations inside readable pages as **Routes — in Prep stations** (Spanish:
**Rutas — en Estaciones de preparación**). Their own labels match first, followed by matches with
the containing page and section. They appear only while searching, after every matching page.
Modules declare them through `searchDestinations`; Calendar views supply their own labels and
permission gates, and Venue settings contributes each visible tab once. A disabled module, an
unreadable parent or a denied child gate removes its destinations. Click and Enter open the same
complete address through the draft-change question. Keep editing retains the search and drawer;
accepted navigation clears them. Enter opens an inner destination only when no page matches.

Settings inside department Details, Service, Tables, Transfers and Receipts add their tab to the location, for
example **Remind to fire the next course after — in Departments and zones / Service**. One available
department opens directly; several open a compact chooser, including the current department.
Open stays quiet and disabled until you choose. Cancel keeps your search. A failed read offers
Retry; no available window or a setting that has gone away explains why and offers Cancel.
The chosen department is checked again before opening. Offered tabs in the same department keep
your draft; another department uses the usual Keep editing/Discard question. Search finishes on
the window and tab, without moving focus to a field. Declarations beside the department fields
reuse their label keys and tab mapping; a mounted EN/ES check compares them with the controls
in both directions. Zone settings use **Edit zone** as their location. Their chooser labels pair the
department and zone names; the selected zone opens its existing editor, keeping an edited draft
when it is already open. Zone declarations have the same mounted EN/ES label/control check.
Search opens saved printer settings in **Edit**. Name offers receipt and A4 printers. Address and
port offer network receipt printers, and pick-up roles offer portable printers. The ruler number
and QR square open the first step of **Calibrate printer**. Continue and Back retain the calibration
draft and replace the address. Changing to another search target uses Keep editing/Discard.
The chooser shows saved printer names, including identical names across receipt and A4 printers.
Mounted EN/ES checks compare the controls with their declarations. Each setting offered in both
Edit and calibration appears once in search, under Edit.
Device settings use **Edit** as their location and require permission to manage hardware, matching
the device-list read. Kitchen-setting candidates follow the current profile and fitted station/zone
lists. A refused reader read in the editor still hides its field. The chooser shows device names
and opens the existing
Edit dialog; search does not start pairing. Mounted EN/ES checks compare its named controls and
group headings with the declarations.
Card-reader name and automatic-slip settings use **Edit** and the reader-list hardware permission.
The chooser includes disabled readers and opens the existing editor without adopting, saving or
removing a reader. Linked edits follow Back/Forward; a live refresh retains the draft.
Mounted EN/ES checks compare the named Edit controls and labels with the declarations.

Device-profile settings use the editor's tab as their location. Profile search requires permission
to configure the venue; printer and card-reader settings also require permission to manage hardware.
Ordering and shared-display profiles offer their own controls; kitchen bounds appear under
**What it can do** or **Kitchen screens** respectively. Explicit addresses open that tab; ordinary
Edit opens General. Tab clicks retain the draft and replace the address. Searching another tab
uses Keep editing/Discard, including for the same profile, and does not reload that profile after
accepted navigation. An unavailable explicit tab says it is not offered and gives you Cancel to return to the list.
Mounted EN/ES checks compare named controls, labels and tabs with declarations in both directions.

When nothing matches, the nav says **No pages
match.** in a `role="status"` message. Enter opens the first result shown, in the order shown, and does
nothing when nothing matches or the box is blank.
Opening a page from a search, by Enter or by click, clears the term and closes the phone-width
drawer, as any nav click does. Escape clears a term and goes no further, so an open drawer stays
open; Escape in an empty box closes the drawer as it does anywhere else in the shell. An Enter or
Escape that belongs to an input method's composition (reported with `isComposing` set, or by Safari
with key code 229) is left alone: it opens no page, clears no term, and the shell's Escape handler does not close the drawer for it. Ordinary page rows are
keyed by page, so at desktop width a page row pressed with Enter or Space keeps focus once the
full list comes back. A language switch keeps the term and searches the new
language's labels, and signing out empties the box.

Section headings, Overview and Bookings each use an 18 px Material Symbols Outlined icon inside
the row, with `--wt-space-3` between the icon and the label. The folded strip uses 20 px icons in
44 px buttons. These icons use `--wt-color-text-muted` at rest and `--wt-color-text` when their
section contains the current page or their button is hovered. This revises the icon placement and
resting colour from [A654](../backlog/dashboard.md#decisions-and-deliberate-limits).

The disclosure chevron is always visible in `--wt-color-text-muted`. It uses `--wt-space-4` (16 px)
and centres on the label's first line, with `--wt-space-1` between the label box and the chevron.
Search labels reserve the same trailing space.
The sidebar is 34ch wide, capped at 85vw in the phone drawer, with a border and `--wt-shadow-1`.

**Folding to a strip of icons (A654).** Wider than the drawer breakpoint, the banner's menu
toggle folds the sidebar to a narrow strip and unfolds it again, and its `aria-expanded` says
whether the full sidebar shows; on a phone it opens the drawer, which always shows the full
sidebar. The choice is kept in this browser's `localStorage`
(`waitron-dashboard-sidebar-folded`). With none kept, a window matching `(48rem < width <= 64rem)`
opens folded and any other opens unfolded, read once when the app starts. The strip holds a
magnifier first (not for staff), which unfolds the sidebar, keeps that choice and puts the cursor in
the search box; then direct buttons for the pinned pages and one button per headed section the session can
open. The shared icon tooltip appears beside each button. The section holding the current page
has a `--wt-color-primary` leading edge and a `--wt-color-surface-lifted` fill. A section with one page opens it. A
section with more opens a panel beside its icon, listing the section's name and its pages. The current
page in the panel uses `--wt-color-surface-lifted` with the sidebar's leading edge and bold text.
Hovering another page uses `--wt-color-bg`. The section's
icon button keeps the hover fill while its panel is open. The icon for the current section keeps
its lifted fill. Place the panel before its first paint and lift it to
stay inside the layout when the icon is low. Picking a page
opens it and closes the panel, and the strip stays folded. Escape closes the panel and returns focus
to its icon. A click outside it, focus leaving it, another section's icon, unfolding the sidebar, a
page change and narrowing to a phone close it too. Opening the panel focuses its first page.
In a window 40rem tall or less (a phone held sideways is wider than the drawer breakpoint) the strip
scrolls and clips its tooltips. The panel follows its icon as the strip scrolls and closes when the
icon leaves view. A panel
taller than the layout below the banner is held to the layout's height and scrolls
(checked with Settings at 844 × 390 px). Guards: the cases in
`apps/dashboard/src/dashboard-app.sidebar-fold.test.ts`, axe in both themes included. Looked at
2026-10-15 in Spanish, both themes, at 390, 1024 and 1280 px (screenshots, in a test page).

`#toggleGroup` records the clicked header's position and corrects the sidebar's scroll offset
after the DOM changes. The browser still bounds that offset to the available scroll range.
The Chromium case opening Team while Products closes checks preservation with the clicked
header visible and enough content to scroll in both states. Its fixture disables browser scroll
anchoring so that heuristic cannot mask the application correction.

The sidebar and the content column both scroll independently, bounded to the space below the
banner (`.shell { height: 100%; max-height: 100vh }` filling `apps/dashboard/index.html`'s body,
which is one window tall with its padding inside, and `.sidebar`/`.main` both `max-height: 100%;
overflow-y: auto`, except the folded strip, which scrolls only in a window 40rem tall or less) — the
page itself never scrolls. Before this, only `.sidebar` was self-contained
(`max-height: 100vh`); `.main` just grew with its content and pushed the whole page taller, so once
a screen exceeded one viewport the sidebar — capped to one screen — visibly stopped short of where
the page actually ended. Both panes now share the same bound, so they always end at the same line.

Seasons and Periods have separate module-contributed pages at `/seasons` and
`/periods`, under Venue setup. Their drafts use the ordinary dashboard navigation
question. Painted-in links open a painter with `?back=/periods`, and its Close returns
to Periods; bare painter addresses close back to Calendar.


### Dashboard authentication

Show **Please log in to continue** above the initial Email field and offer passive passkey autofill
when the browser supports it. Continue opens the password form for an email without a saved method.
An opted-in preference can select the returning method, but a modal passkey prompt still needs an
explicit action. Navigation, refresh, logout and session expiry must leave that prompt closed.
Never use server-side account status or passkey enrolment to select a public screen, because the
difference would reveal whether the account exists or has a passkey.

On method screens, use **Log in with password**, **Log in with passkey** or **Log in with Google**
as the heading. Show the address in an account box as wide as the fields: a 1px
`--wt-color-border` outline with `--wt-radius-md` corners and no fill; a muted person icon; the
address in medium weight, wrapping on a narrow screen; and a `link` **Change** at the trailing
edge, spoken as **Change email address**. **Email** is spoken but not shown (owner, 2026-11-23).
**Change** clears the current attempt and the saved email and method, then focuses the blank email
field.
The reset and account-setup page and the passkey offer after sign-in show the same account box,
without **Change**.
The password step, the code step and the reset and account-setup page keep a hidden semantic
username input for password managers. Ordinary login has no separate Cancel or Forget button.

Every step sits in a card drawn like the setup wizard's: a 1px `--wt-color-border` border,
`--wt-radius-lg` corners and the `--wt-color-surface-raised` background. It draws no logo, because
the banner above it carries the logo; it starts with any notice, then the heading. A
notice that reports a failure (session expired, account suspended) is drawn as an error: bold
(`--wt-font-weight-bold`) `--wt-color-danger` text in a box with a 1px `--wt-color-danger` border,
`--wt-radius-md` corners and `--wt-space-2` `--wt-space-3` padding. A success notice (password reset
complete) is plain `--wt-color-text`. After a box reset the card holds only the plain notice "This
box was reset." and a `primary` `wt-button` labelled **Reload** in a `wt-form-actions` row, with no
heading and no way in; when it first opens on that notice it starts no passkey autofill and reads no
Google sign-in settings, and a later session refusal does not replace it. On the email, password and passkey screens the step's
own way in is ONE full-width primary `wt-button`, and on the Google screen it is the Google button,
each with the form's one message on its own line directly above it. When there is any other way
in, an **or** line follows, then each other way in as a full-width outlined (`secondary`) button
with a leading icon hidden from assistive technology: a key for **Use your password**, a person
with a key for **Log in with passkey**, and Google's "G" for **Continue with Google**. The Google
button follows Google's custom-button rules
(<https://developers.google.com/identity/branding-guidelines>) wherever it appears, except that it keeps
several things from `wt-button` rather than Google's drawing, among them: it is at least 44px tall (`--wt-tap-min`) where Google's drawing is
40px, it spans the card's full width with its content centred, and it keeps `wt-button`'s corner
radius. From Google's rules it takes the gradient
"G" from Google's download bundle (`apps/dashboard/src/assets/google-g.svg`) at
`--wt-google-mark-size`, `--wt-google-mark-gap` from its label, Google's light and dark colours
through `--wt-color-google-button-fill`, `--wt-color-google-button-line` and
`--wt-color-google-button-text`, and Google Sans Medium, bundled
(`apps/dashboard/src/assets/google-sans-medium-latin.woff2`, registered on `document.fonts`). The
Google screen has no primary button, because Google's button must carry its "G" on a light, dark or
neutral fill (A228). The email screen offers **Continue with Google** when the venue has Google
set up, because starting a Google sign-in takes no email; whether it shows depends on the venue's
settings alone, so every visitor sees the same choices there. **I've forgotten my password** is a
small link at the right directly under the password field, on the password screen only. On the code
screen the switch between an authenticator code and a recovery code is the same kind of link under
the code field, and Back and Log in are an ordinary `wt-form-actions` row, Back bottom left. Both
small links keep a `--wt-tap-min` tap area.
Recovery opens **Check your email** with the address, delivery
guidance and a one-minute resend countdown. Use the same public acknowledgement for every address:
pending accounts receive a setup link and active accounts receive a reset link. Invitation emails
use links; the login screen has no manual invitation-code entry.

Offer **Remember my email on this device** only on initial email entry. Save the authenticated email
and successful method in localStorage only when selected; unchecked Remember writes neither local
nor session storage. Keep the current email in component memory while you change methods. Saving a
shortcut neither stores credentials nor extends the authenticated session, and one account's consent
must not carry over to a different account selected by a passkey or Google. Cancelling or completing an account-activation link leaves an unrelated saved shortcut alone; that flow has no Remember choice.

Keep an authenticator or recovery code off the password form. Request it on a separate screen only
after the server accepts the password and says the account requires a second factor. Keep the
password in component memory for the second request, and issue no session before both checks pass.

Account setup and password-reset links validate their action before showing new credentials. Show
the language chooser and the server-confirmed email on these forms. An invalid or expired action
can request a replacement with the same acknowledgement for every account state.

Three routes reach the optional passkey offer. Accepting an invitation signs the person in as part
of setting their password, so the offer follows straight away. A password reset signs nobody in, so
it sends the person to a normal sign-in first, including any enrolled second factor, and the offer
follows that sign-in. Both of those link routes always offer. An ordinary password sign-in offers as
well, but only when the server says to: someone who holds no passkey and has never settled the
offer. That answer arrives on the authenticated sign-in response itself, and must never come from
asking before sign-in whether an account exists or holds a passkey. Signing in with a passkey makes
no offer, because the person already holds one, and a Google sign-in ends in a redirect the login
screen never reads a response from, so it makes none either.

When the sign-in that led to the offer used a recovery code rather than an authenticator code,
ask for a current authenticator code before
registering anything. Both ways out — adding a passkey and skipping — record that the offer has been
settled, so it is made once rather than at every sign-in, and both then sign the person in.
Recording is bookkeeping and never a gate: when it fails, sign the person in anyway, because the
worst that follows is being offered once more.

Set up beside the authenticator app and beside Google login also starts at once, under the same
rules as Add passkey below (extended from the owner's reason for Add passkey, not asked word for
word): the first opens straight on its setup screen, the second goes to Google. That setup screen
presents the enrolment URI as a QR code, keeps the setup key behind a manual fallback, and enables
the factor only after the server accepts a current six-digit code.

Every authenticated dashboard banner includes a way to reach **Your profile** — the account menu's
"Account settings" item — including for staff with their two-page sidebar. Profile edits cannot expose role
or suspension controls.
Passkey enrollment asks for no typed name. On Security, the quiet Add passkey action shares the
Passkeys heading line; an empty-list hint sits beneath it with the row’s bottom padding. Listed
keys label their added date. Pressing Add passkey starts adding it at once, with no window of its own
first (owner, 2026-11-25): the button shows the work, and a refusal appears under the Passkeys heading
until the next press or until another change opens. An account with an authenticator app is asked for
its code first, because the server requires it with the request; that dialog’s primary action says
Add.

### Empty slots don't reserve space

`wt-card`'s `header` slot, `wt-dialog`'s `footer` slot and `wt-data-table`'s `empty-action` slot
only add their spacing/divider when something is actually projected into them — an unused slot must
not leave a spurious gap or a bare bar in the layout. The three primitives get there differently:

- `wt-card` does it in pure CSS: the header's `margin-bottom` lives on `.header ::slotted(*)`, so
  it only applies when there is slotted content for that selector to match.
- `wt-dialog` does it imperatively: `updateHasFooter()` reads `assignedNodes({ flatten: true })`
  off the footer slot — once on first render, again on every `slotchange` — and toggles a
  `.has-content` class that the footer's padding and top border are conditioned on. Its `help`
  slot's own `slotchange` toggles a `.has-help` class on the heading row (`updateHasHelp()`): while
  it holds an element, the heading row keeps half a badge's target of room after the heading, help
  on or off, so the badge starts where the words end.
- `wt-data-table`'s `empty-action` slot sits in a flex column whose spacing is its `gap`; the
  slot has no fallback content and a `<slot>` is `display: contents` by default, so with nothing
  assigned it adds no flex item and no gap. Guard: "an empty table whose screen puts nothing in the
  empty-action slot draws a box the same height as the no-matches box" in
  `packages/ui/src/components/wt-data-table.test.ts`.

If you build a primitive with an optional slot that carries its own spacing, use one of these
patterns rather than reserving space unconditionally.

## Page composition

The rules above cover individual primitives; a screen built only from them with no further
guidance drifts into an unstructured stack of label/value pairs. These rules cover how to arrange
primitives into a settings- or detail-style screen. `wt-data-table` and `wt-tabs` (see "Tabbed
management pages" below) already carry their own composition guidance — this section is for
everything else, built from `wt-card`, `wt-input`, and `wt-button`.

### Group related fields into cards

`cardFrameStyles` from `@waitron/ui` holds the card frame's declarations. Interpolate it inside a
selector when a screen needs that frame with its own phone override; it is a declaration fragment,
not a complete stylesheet for a Lit styles array.

One `wt-card` per logical group. Give the group a small label above the card — not inside it —
`--wt-font-size-sm`, bold, uppercase, `--wt-color-text-muted`. Inside the card, each field is a
row: label on top, value below, both left-aligned:

- field label: `--wt-font-size-sm`, normal weight, `--wt-color-text-muted`
- field value: `--wt-font-size-md`, bold, `--wt-color-text`

A group label and a field label are both small and muted; only the group label is bold and
uppercase. That distinction is the entire signal separating "this is a section" from "this is a
field" — apply it consistently or it stops working. (No page-content screen currently groups
fields into cards with a standalone group label above them — profile-screen.ts, the pattern's
original home, moved to `wt-tabs` instead — so this is the rule for the NEXT screen that needs it,
not a description of one that exists today; see the "Typography roles" table below.)

Separate rows with a `--wt-color-border` hairline ONLY where a row carries its own action (Password,
a passkey, "Add") — a plain field/value row (label on top, value below, no button) carries no
divider at all; between two of those, the extra line was clutter, not structure. Among rows that DO
get one, the first row in its container carries none, since the hairline marks the boundary between
rows, not a top border on every row.

### One action per row or card — matching what it actually opens

Never give a row a generic "edit this" affordance (a chevron, an icon) when the action actually
opens something bigger than that one field, and never give a card a single action when each row
inside it does something different. Four shapes cover what's needed so far:

- **A card edited as one form** (e.g. name, phone, email and language together): one "Edit" action,
  not per-row. Ordinarily that sits in a footer below the last row, separated by the same hairline
  border the rows use — UNLESS the card's own content is already wrapped in its own outer modal (a
  page-level entity like "Your profile" below), in which case Edit moves into that outer modal's own
  `wt-form-actions` footer instead, next to Close, rather than duplicating a second footer one level
  in.
- **A field whose value can't be shown** (a password, a PIN): don't render a fake masked value —
  there's nothing real to show. Put the label and its one action ("Change") on the same row.
- **A repeatable list** (passkeys today; the same shape applies to printers, staff, devices): each
  item is its own row carrying its own action ("Remove"), and an "Add" action sits in the same
  footer position the single-form case uses for "Edit".
- **A purely informational card** (a status sentence, nothing to edit): just the sentence, muted,
  with no action — unless there's actually something to configure, in which case that's the
  card's one action.

Every one of these actions opens a `wt-modal`, not an inline mode-swap that replaces the whole
page — the view stays on screen, dimmed behind the modal, exactly like a list opening its "Edit"
modal per row (`person-edit.ts`). This fixes two things an inline swap gets wrong on a page built
from these cards: the edit form no longer needs to fit the page's own (narrower) width, since a
modal sizes itself independently; and there's no more "why doesn't the current page highlight in
the sidebar while editing" confusion, since the page never stopped being the page. See "Card action
buttons" below for the button styling this pairs with, and the `wt-modal` entry under "Primitives"
above for the close-event race a shared, reused modal needs to guard against. The Languages card
on Venue settings opens one window. Its main language, offered languages, regional versions and receipt language
stay in the draft until Save. The effects box shows what the draft changes. A required language
carries its area's name and a help-mode reason.

Transitions between Venue settings and Translations have their own links. The Translations page
has its missing-name warning above the language table. A missing count opens the editor in that
language and Edit all includes its saved names. The phone table puts the status below the name.
The editor starts with the main and chosen languages. Show every language opens the wider view
and reveals Jump to language. Kind includes Set menu and Course, plus Image and Reason when their
modules contribute them. The editor offers each kind to people who can edit it. The row links
open each item's own screen. Translate all and run progress sit
at the head of the page.

The Courses list (A212) adds and renames courses in place, saving each change as it is made. It
asks in a dialog before Delete. The Courses window in the product editor has one Done button.
Profile's Add passkey and its authenticator and Google Set up can start directly. A stale sign-in
asks the person to prove themselves. An account with an authenticator app gets a window for Add
passkey and Google.

Venue settings uses `apps/dashboard/src/widgets/settings-card.ts` across three tabs. Business holds
the Business card and the Veri\*Factu module’s AEAT certificate card. Venue holds Venue, Business day,
New products, Payments (shown only to holders of `hardware.manage`) and Privacy in that order. Languages has one card and edits its settings in dialogs.
The Venue, New products and Privacy cards edit in place. On Business each Change button sits beside
its value and opens a dialog. The buttons keep their accessible names, Change legal name, Change
registered address and Change bank account. On a phone the label stacks above the value and the
button stays to their right. The Business day card opens a dialog. Since 2026-10-18 (A788) the Business day
card's one action is Change start, even while a change waits, and it shows one New start row per
waiting change ("offers only Change start while a change waits, and opens the dialog from it" and
"shows one New start row per waiting change after a Save while one already waits" in
`apps/dashboard/src/screens/business-day-start-editor.test.ts`); its dialog has no date field and
says when the change takes effect ("previews when the change takes effect and how long today's
business day runs"). Inside each card a row puts its label
beside its value, with a 260px label column on wide screens and a stacked label and value on a phone
(`settingsRows`), as the owner's approved mock-ups drew.

In the Venue card, field refusals appear under their own fields. Turn on Help to see why Province
is read-only. Time zone changes ask for acknowledgement and then focus Save. The clock preview
shows local times, with UTC transition details and backup times in a closed disclosure. A locked
postcode, city or time zone shows its reason and carries it as a description.
If a new business-day start clashes with opening hours, the dialog explains why Save is disabled
above its buttons and shows up to five distinct clashes. The opening-hours link asks before
leaving a changed start.

Printer details open in a modal over the tab they were opened from (A405). Each fact is one row,
in groups under Status, Connection, Paper and drawer, and Used by (`settingsRows`); Used by shows
only outside Edit. The view footer reads Close and Delete at the start,
Calibrate printer and Edit at the end. A receipt printer's Edit form holds the name, host and
port for network printers, paper width and resolution side by side, cash drawer attachment,
and portability. Pick-up roles appear when Portable printer is on. The Calibrate printer link
below the paper fields asks before leaving a changed form and opens the first calibration step.
The footer holds Cancel, Save and one bottom message. The list's Edit opens the details in edit
mode with the name focused. Cancel discards edits and returns to the details. Escape and leaving
the page ask before discarding an edited form. An A4 printer opens the same modal with a Paper group and no
Delete or Calibrate; Print test page and Edit sit in its footer only when the screen's `canManage`
is set. Its Edit form holds the name alone.
A disabled Bluetooth printer that no agent reports paired offers Pair again in its row's actions
and under Connection in its details; it opens a compact window that looks for the printer, then
opens the Pair dialog, or switches the printer back on when its agent already reports it paired. The Print queue's Reprint opens `apps/dashboard/src/widgets/print-job-reprint-dialog.ts`,
which holds a choice, not staged input, so it takes no draft scope and has no `*.unsaved.test.ts`.

**A screen that isn't itself a navigable destination is the whole page in a modal, not just its
edits.** `dashboard-profile-screen` (Your profile) has no sidebar entry and is reached from the
banner on any face — `dashboard-app.ts` treats it as a boolean (`profileOpen`), never a `screen`,
and wraps the whole thing (the view-mode cards from above, not only the per-field edit modals) in
one outer `wt-modal` that opens over whichever face is current and closes back to it. This is what
the "one action opens a wt-modal" rule above already gives you, applied one level up: the page's
own per-field edits still open THEIR OWN modal exactly as documented, which now nests inside the
outer one — the same relationship a list has with its own per-row edit modal, just with the list
itself also being a modal here since it has no page of its own to be a list ON. Two things this
nesting makes non-optional, not just good practice:

- **`wt-close` is `composed: true` and bubbles**, and two modals in the same ancestry both listen
  for it — without a target === currentTarget guard, dismissing the INNER modal also dismisses the
  outer one, since its close event bubbles straight through it on its way up. Both modals in this
  pair guard for exactly this (`dashboard-app.ts`'s outer one and `profile-screen.ts`'s own inner
  one, even though nothing nests inside IT today) — reproduced live: Cancel on the inner "Your
  details" form dropped all the way back to the page behind Your profile, not back to Your
  profile's own view.
- **Mount the inner content only while the outer modal is actually open.** `dashboard-profile-screen`
  fetches on `connectedCallback` (`getProfile`/`getLocales`/`getGoogleConfig`); mounting it
  unconditionally alongside the modal (rather than gated on the SAME `profileOpen` the modal's own
  `.open` reads) would make every session pay for those calls on every page load, whether or not
  anyone ever opens their profile.

Reachability by URL still matters here even though it isn't a real destination: `/profile`
opens the modal on load, with the underlying face resolving to this person's ordinary default
(never a page literally named "profile" — `#permittedScreen` never sees that value, since
`#applyRequestedScreen` intercepts it first) — closing the modal REPLACES the URL with that
underlying face's own path, so "profile" never lingers as its own stop in Back-button history.
Opening it (the banner's account menu, or the auto-open after account setup) PUSHes instead, the
same as selecting a real nav item, so the browser's own Back button closes it like any other
navigation.

### Card action buttons: calm at rest, accented on hover

A card or row's action button (Edit, Change, Add, Remove, Set up, Disable, Replace, Confirm) stays
`secondary` (plain/outlined) **at rest**, regardless of what it does — filling every action solid
at rest (an earlier version of this rule made "primary" mean "the card's one forward action" and
painted it blue always-on) reads as visual noise once a screen has several cards, each with its own
"primary" fighting for attention, and different-length labels at solid fill read as mismatched
pills. Colour appears only on **hover**, via `wt-button`'s exposed `button` CSS part:

```css
.card-action.accent-primary::part(button):hover {
  border-color: var(--wt-color-primary);
  color: var(--wt-color-primary-text);
}
.card-action.accent-danger::part(button):hover {
  border-color: var(--wt-color-danger);
  color: var(--wt-color-danger);
}
```

Use `accent-primary` for a forward/constructive action, `accent-danger` for one that removes or
disables something, and neither class for a purely maintenance action ("Replace recovery codes"
when 2FA is already on) — it gets only `wt-button`'s own border accent. This is deliberately
**not** a change to what `variant="primary"`/`"danger"` mean on `wt-button` itself — those still
render solid at rest everywhere else (the till's checkout button, for one, needs to read as
"the important action" without anyone hovering it first, and there is no hover on a touchscreen at
all). The part hook lets a screen layer an accent onto specific buttons without touching that
contract.

The account and Translations hover cases scan these actions with axe in both themes,
English and Spanish, at phone and desktop widths (`profile-screen.a11y.test.ts` and
`content-languages-screen.a11y.test.ts`).

Give every card action a fixed `min-width` (`ch`-based — see `--dashboard-sidebar-width` in
`dashboard-app.ts` for the same reasoning) so a row of differently-worded actions still reads as
one uniform set rather than a jumble of pill widths, and keep labels short — reuse the small shared
`action.*` vocabulary (`action.edit`, `action.remove`, `action.add`, `action.change`,
`action.setup`, `action.disable`, `action.replace`, `action.confirm`) rather than spelling out what
the surrounding row or card label already says. Where a short label repeats more than once on the
same screen for genuinely different things (two "Change" buttons, for Password and PIN; two "Set
up" buttons, for the authenticator and Google), give each an `aria-label` with the fuller wording —
otherwise a screen reader's "list all buttons" navigation can't tell them apart. The fuller wording
contains the drawn label word for word, as one unbroken run: "Change password" for a drawn "Change",
"Set up authenticator" for a drawn "Set up" (see "Accessible names"). A label that
appears once on the screen doesn't need one, matching the sitewide bare "Edit"/"Remove" convention.

Right-align a card's footer actions (`justify-content: flex-end`) — the same "primary action
bottom-right" rule `wt-form-actions` already applies to forms sitewide (see "Forms" above). The image library puts Edit, Adjust framing
and Delete… in the menu beside each photo's name. Delete… uses the shared delete dialog with
the thumbnail, use count and links to any blocking uses. In the image picker,
Use image fills the tile's width and uses the secondary style; the full-size photo's Use image uses
the primary style (owner, 2026-10-14, A651).

On phones, **Take photo** sits beside **Upload photos**. Upload results appear between the
header and filters, listing photos that need attention. Stop leaves the current upload to finish.
Dismiss clears the results card. Adjust framing shows the square menu list crop and the 4:3
dish page crop together, with Cancel on the left and Reset and Done on the right.

### Spacing rhythm

At the dashboard’s drawer breakpoint (`48rem` and below), remove the outer page frame and use
`--wt-space-2` for the content column’s inline gutters, so tables have more room on a phone. Keep
its block padding at `--wt-space-4`. Above that breakpoint, keep the page frame at `--wt-space-5`
and content padding at `--wt-space-4`.

Using the existing `--wt-space-*` scale:

- `--wt-space-6` between the page title and the first group label
- `--wt-space-5` between one card and the next group label (i.e. between whole sections)
- `--wt-space-2` between a group label and its card
- row padding inside a card: `--wt-space-3` vertical, `--wt-space-4` horizontal

### Left-anchor narrow content — don't centre it

A narrower `max-width` on a settings/form screen keeps line length readable, but the screen itself
stays anchored to the body's left padding, the same as a full-width `wt-data-table` screen — never
`margin-inline: auto`. Centering a narrow screen in the _remaining_ space beside the sidebar makes
it read as a visually different app from the wide table screens next to it; anchoring both to the
same edge and varying only the width does not. `backup-screen.ts` follows this with `max-width` alone. `profile-screen.ts` no longer applies here at all — it isn't a
screen positioned beside the sidebar any more; it's a modal, and its fields stop at
`--wt-form-max-width`. The one legitimate exception among actual screens is a full-page one with no
sidebar at all, like the login screen — centering a freestanding form with nothing to anchor to is
the normal, expected treatment there.

### Typography roles

| Role        | Token(s)                                    | Example                                                                                                                                                                                                                     |
| ----------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page title  | `--wt-font-size-xl`, bold                   | a screen's own `<h1>` — "Your profile" no longer qualifies: it's a `wt-modal` heading now (`--wt-font-size-lg`, its own role, not this one)                                                                                 |
| Group label | `--wt-font-size-sm`, bold, uppercase, muted | A form's `.group-label`, such as the `legend` of each fieldset in the product editor (`apps/dashboard/src/widgets/product-editor.ts`). Section headings follow [Dashboard sidebar navigation](#dashboard-sidebar-navigation). |
| Field label | `--wt-font-size-sm`, normal weight, muted   | "Name"                                                                                                                                                                                                                      |
| Field value | `--wt-font-size-md`, bold                   | "Clinton Gormley"                                                                                                                                                                                                           |

For a dashboard, module or setup page with an `<h1>`, import `pageTitleStyles` from `@waitron/ui`
and put it after `baseStyles` in the screen's static styles. Keep local margins and wrapping;
leave the title's size to the shared rule. Modal headings keep the LG role, and so do setup's
`<h2>` section headings, each sized `--wt-font-size-lg` by the component that draws it; no guard checks them.
`scripts/page-title-styles.test.ts` checks literal H1 templates and local CSS in dashboard, module
and setup screens, excluding only the floor-plan editor modal. It reads
text per file, assuming one heading-owning component; it does not resolve complex selectors,
dynamically built headings, imported styles or the full CSS cascade.

`wt-button` carries its own type sizing through its `size` property — these roles cover page text,
not button labels.

The till and station-display surfaces reuse the same tokens but have their own constraints (touch
targets, glanceability at a distance) that these rules don't yet cover; treat them separately
rather than assuming this composition applies unchanged.

### Wording

- **Keep text as short as its meaning allows** (owner, 2026-10-09, A443). Leave out what the reader
  can infer: the station ticket's rest-of-order heading reads just "Also on this order" (A366-4A).
- **An action label starts with a verb** (owner, 2026-10-09, A443): Add, Delete, Move, Remove, Save. A
  button or menu item that creates something — other than a form's submit (Forms, above) — reads
  "Add …" / "Añadir …", never "New …" / "Nuevo …"
  — "Add" is a verb like "Delete"; "New" is an adjective. A create action never says "Create" /
  "Crear", and the dialog it opens is headed "Add …" to match it (owner, 2026-10-09, A450).

### Appearance (venue themes)

Venue setup → Appearance holds two cards: Look (`apps/dashboard/src/screens/look-card.ts`, A841
slice 5), built with `settingsCard` and `settingsRows`, and below it Themes
(`apps/dashboard/src/screens/themes-card.ts`, A841 slice 13). The Look card:

- **Saved, its rows are** Theme in use, Logo (A841 slice 8, D11: "None", or the image in a
  `wt-venue-logo` `size="banner"` box with alt `""`, then "Dark screens: own version" or "Dark
  screens: on a light plate" in `--wt-color-text-muted`; the box follows the page's own Theme
  setting, so a dark dashboard draws the dark image, or the light one on its plate), Brand colour (a chip and the code or "Waitron's", then for each kind of screen, light before dark, " · {light
  screens / dark screens}" with a chip and either its Main buttons colour set by hand followed by
  ", set by hand" or the shade of its taken fix — A841 slice 6, D14; a kind of screen cannot hold
  both), Background, Corners, Text size ("100% (standard)", or the step, such as "115%") and
  Colours set by hand and Text set by hand when those rows have values. Below the warnings, **Shows
  on** lists the dashboard, tills and handhelds, station screens and the printed logo. The card
  names the screen's own Light, Dark or Device setting and the customer menu's separate style.
  The Menus link follows Menus page access. The guide link opens the Look section in the current
  dashboard language.
- **Edit opens the editor in place**, in the same card. It is offered to a person holding
  `venue.configure`, whichever theme is in use.
- **The editor has three ways in, and its heading and top line follow the latest read** (A841
  slice 13, D6): a stored theme (the Look card's Edit while it is in use, or a Themes row's Edit),
  headed "Look" while it is in use and "Edit theme: {name}" otherwise; Waitron's theme while it is
  in use (the Look card's Edit), opening on Waitron's choices and headed "Look"; and a new theme
  (the Themes card's Add theme), opening on Waitron's choices and headed "Add theme". The line
  above the choices says that saving the theme in use changes the screens and the next receipt's
  logo where the department uses the theme's logo. Otherwise it reads "Not in use.
  Saving changes no screen until you use it." For Waitron's theme and a new theme, Save opens the
  name dialog (switch on for Waitron's theme in use, off for a new one), since Waitron's theme is
  never stored into. Save stays quiet and disabled until the draft changes in all three.
- **The Logo field comes first in the editor** (`apps/dashboard/src/widgets/theme-logo-field.ts`,
  A841 slice 8, D7), before Brand colour. It reuses the department Receipt tab's picker,
  `dashboard-image-upload`, in its `venue-logo` mode: with no image, one dashed "+ Add a logo"
  button; with one, the picture on `--wt-color-logo-plate` (not a button), then Replace above
  Remove, each a `secondary` `wt-button`. Its hint is "PNG, JPEG or WebP. A see-through background,
  at least 200 pixels tall, looks best." Once there is a main image, a second picker under "For
  dark screens (optional)" offers "+ Add a version for dark screens", with the hint "Without one,
  dark screens show your logo on a light plate." until one is picked. Remove on the main image
  clears both. With no image the dashed button is 256px wide inside its padding where there is room,
  and narrower in a narrower column, its words wrapping. A `theme.invalid` naming `logo.light` or
  `logo.dark` with `reason` `image_not_found` or `dark_without_light` shows under that picker, marks
  it invalid (with an image, its plate's edge turns `--wt-color-danger`) and puts the form's one
  message at the bottom (D9); any other logo refusal is the code's own message at the bottom, with
  no field marked; inside the name dialog, the code's own message shows at the dialog's bottom instead; a logo change clears it.
- **"How it prints" closes the Logo field** (`apps/dashboard/src/widgets/theme-logo-print.ts`),
  after "For dark screens (optional)", while there is a main image. Two paper boxes show the 80 mm
  and 58 mm receipt pictures, each scaled to its share of that paper's printable width and captioned
  with its width. Each picture with no black dots has its own warning naming that width. A failed
  read replaces both with "Could not show how this logo prints." and a `secondary` Try again.
  Nothing is drawn while the image library no longer holds the image. It changes nothing in the draft.
- **Text size comes after Corners**: a `wt-slider` named `textScale`, 100 to 130 in steps of 5,
  with `marks`, `markFormat` and `continuous`. Each mark shows its step number, and the draft
  and preview follow the thumb while it is dragged. Its
  value is drawn as a percentage and spoken as "{n} percent", its hint is "100% is Waitron's
  standard size. Larger text wraps long names onto more lines.", and a muted line under it names
  the four sizes drawn. A `theme.invalid` naming `textScale` shows under the slider, with
  the form's one message at the bottom; a change of size clears it. Each preview panel ends with a
  till product button and a bill line, the product named in the venue's default content language
  when the dashboard has strings for it, else in the screen's.
- **Save as new theme… is drawn only while editing a stored theme**, in the `secondary` slot
  before Cancel, `variant="secondary"` (D8). It is never quiet-and-disabled for an unchanged draft:
  it is disabled only while a request is being sent, or after a save attempt while the brand colour's
  code or a code or text size in Advanced fails its check. It opens the name dialog with "{name} (copy)", the switch on exactly when the
  edited theme is in use, and leaves the edited theme as it was saved.
- **The editor lays out by the form's width.** From 980 px, the 400 px choices column sits
  beside the preview's two panels. The preview stays at the top of its column when the scroll
  area is at least 700 px tall, and scrolls with the form in shorter windows. Advanced is below
  both columns. The preview comes first in reading order. Below 980 px, it also appears first
  on screen, with a segmented choice for Light screens or Dark screens. That choice starts in
  the dashboard's effective mode. Inside each sample, the side menu sits beside the sample
  when its content fits and above it when the words need more room.
- **The Save row spans the form and stays at the bottom of the scrolling area.** Use Waitron's
  look is in its `start` slot from an 880 px form. On narrower forms it scrolls on its own line
  before the held row. The `secondary` slot keeps Save as new theme… and Cancel before Save.
  Below a 300 px form, the buttons use `--wt-space-2` side padding so the Spanish labels
  fit. The form's message is above the action row. This Appearance layout puts Cancel next
  to Save.
- **The preview's Light and Dark panels are painted from the draft inside the card and nowhere
  else** (`apps/dashboard/src/widgets/theme-preview.ts`). Each panel is a theme root inside the
  preview's shadow root, painted by a constructed sheet adopted into that shadow root only. The draft
  never reaches the page itself; the page repaints after a save of the theme in use, a theme
  created with its switch on, a switch, and any delete whose answer has Waitron's theme in use
  (including one that changed nothing, because Waitron's theme was already in use).
- **Each preview panel opens with a banner strip** (A841 slice 8, D10): the draft's logo in a
  `wt-venue-logo` `size="bar"` box (the light image in the light panel; the dark image, or the light
  one on its plate, in the dark panel), or with no logo Waitron's lockup (`wt-waitron-lockup`, `--wt-space-5` tall, narrowing to 140 px wide in a narrow panel) in that panel's colours,
  then the taxpayer's legal name in bold, which may wrap: on the lockup word's baseline, or centred on a
  venue's logo, as in the dashboard banner. A border runs under the strip from edge to
  edge of the panel.
- **A readability warning is drawn with the warning icon in `--wt-color-warning`, never as a field
  error**, and never disables Save. A brand-colour warning with a fix carries the fix as a button
  below it, and a fix taken shows its shade with Undo; two or more warnings with fixes add a Fix all
  line, with the button label kept on one line while the sentence wraps. The "·" before Undo travels with Undo: when Undo wraps onto a line of its own the "·" is
  clipped away, so no line starts with it. While the brand code is incomplete, the square keeps the last complete colour. The preview dims
  and names that colour, and the brand warning and shade actions wait until the code is complete. The field explains the bad code after Save is
  pressed.
- **Under Brand colour's lines, the dark version's own button colour** (A841 slice 6, D13): while
  dark Main buttons is not set by hand, a link "Pick a different colour for dark screens" opens
  Advanced at its Buttons section, waits for the opening to settle, then focuses the
  code field, leaving the other sections as
  they were; once set, the link gives way to "Buttons on dark
  screens: {colour}, set by hand · Use the brand colour", drawn with the Undo line's markup, and Use
  the brand colour clears the hand-set value. Both are disabled while a save is under
  way. The light version has no such line.
- **Advanced** (`apps/dashboard/src/widgets/theme-advanced.ts`, A841 slice 6) is a `wt-disclosure`
  below the editor and preview, closed each time the editor opens. Its closed line is "None set by
  hand. Waitron works out every colour and text size." or "{n} set by hand: {names}", then " · " and
  the "{count} hard to read" count while a hand-set value warns (brand warnings are not counted).
  Inside, under its opening line, five `wt-disclosure` sections in this order (A841 slice 12): Page
  and surfaces, Text colours and links, Buttons, Fields and focus, and Text
  (`apps/dashboard/src/widgets/advanced-sections.ts`). Each starts closed when the editor opens and
  keeps its open or closed state while Advanced closes and opens again; which are open is never
  stored. A line in `--wt-color-border` runs above each. A section's closed line is "None set by
  hand" or "{n} set by hand: {names}", naming only what is set by hand in it, then the "{count}
  hard to read" count of its own hand-set colours' warnings (Text: its text sizes'); the brand
  colour's warning counts in no section. Each colour section has its own column heads (Colour,
  Light screens, Dark screens) and one row per theme colour it holds, each with a Light and a Dark
  value drawn by `colourValueField`. Column heads show from a 600 px section. In narrower sections,
  each value has its own Light or Dark label. The empty box names the worked-out colour, with
  "Brand colour" or "Fixed" for Main buttons. A hand-set value carries a blue
  "Set by hand" status badge. Clear its code to return to the worked-out colour. A hand-set value
  that warns gets a warning line in the warning colour and icon, a "Use
  {colour}" fix button when a shade exists, and after a fix a "{screens}: fixed from {colour} ·
  Undo" line until the value changes or the editor closes. Reset all to worked-out sits at the
  bottom, after the Text section, at the right. While a value shows an error, `has-error` holds
  open both Advanced and the section holding that value; a warning opens neither.
- **Advanced's Text rows** (`apps/dashboard/src/widgets/theme-text.ts`, A841 slice 11) are the body
  of Advanced's Text section, the last one, before Reset all: Typeface and the three weights are `wt-combobox`es (`hide-label`, `search="never"`,
  `stable-width`; weights drawn as digits), each size a `wt-number-stepper` from 8 to 40 with its −
  and + named in the screen's language and "px" beside it, hidden from assistive technology. Rows
  read "Worked out" or carry the "Set by hand" status badge and a "Use worked-out size / typeface / weight"
  link, as the colour rows do; from a 600 px section the name column is the colour rows' name
  column. Away from 100% each size row has an "at {step}: {size} px" line; under it, a size drawn
  under 12 px gets the warning line and its fix button, and one drawn above Waitron's own size at
  130% gets a note in `--wt-color-text-muted` with no icon, and its own fix button. No "fixed from
  · Undo" line follows a text fix.
- **Save, or Save as new theme…, with a warning opens the Hard to read dialog**
  (`apps/dashboard/src/widgets/hard-to-read-dialog.ts`) before any name dialog (D7): one line per warning, then Back, Save
  anyway and, only when fixing all would leave no warning, Fix and save. With Fix and save offered
  it is the main button and Save anyway is `secondary`; without it, Save anyway is the main button.
  Each warning for a value that Fix and save changes names the resulting shade or text size.
- **A theme saved with warnings keeps them**: while it is the theme in use, the Look card shows one
  warning line each, in the same warning colour and icon; its row on the Themes card shows the
  "{count} hard to read" status badge whether or not it is in use.

The Themes card lists Waitron's theme first, then the venue's own, in a `wt-data-table`:

- **Its columns are Name, Colours and Status, then Actions.** Name carries a `neutral` "Built in"
  status badge on Waitron's row. Colours shows three chips (the brand colour, the light and the dark
  page colour), painted as data in each chip's `style`. Status carries a `current` "In use" and a
  `warning` "{count} hard to read" status badge. The chips are styled through `::part()`, never a
  class (Primitives, above).
- **The columns follow the card's own width, never the window's** (a `ResizeObserver` on the
  card), and the table is `wrap-to-fit`, so it never scrolls sideways: Colours shows from a 480 px
  card, Status has its own column from 400 px, and narrower still the status badges follow the name
  in the Name cell. Measured in Spanish, the wider language, the four columns need a 429 px card
  and Name, Status and Actions a 360 px one; each threshold leaves about a tenth more for a larger
  font. A 390 px window gives a 310 px card, an 800 px window with the side menu open a 420 px one.
- **The Actions column and Add theme are for `venue.configure` only**; a person without it sees
  the list alone. The row menu offers Use on every screen (not on the row in use), Edit and Rename
  (not on Waitron's row), Make a copy, and Delete in the danger colour (not on Waitron's row, and
  not on the row of the theme open in the editor). The menu opens toward the inside of the card
  with `align="end"`. Add theme is a `secondary` button in the table's `toolbar-end` slot beside
  the column chooser when the card is wide enough for both.
- **The name dialog** (`apps/dashboard/src/widgets/theme-name-dialog.ts`) serves the first save,
  Save as new theme…, Make a copy and Rename. It takes a draft scope; Make a copy and Save as new
  theme… open already savable (`saveActionState`'s `savableAtOpen`), while Rename and the first save
  open quiet. Every kind but Rename shows the
  "Use it on every screen now" switch, and while that switch is on and the theme has warnings, the
  dialog lists them under "Hard to read:". A name refusal (`theme.name_taken`, or `theme.invalid`
  naming the name field) shows under the field; any other refusal shows at the bottom.
- **The switch dialog** (`apps/dashboard/src/widgets/theme-switch-dialog.ts`) asks "Use {name} on
  every screen?" Its first list covers the dashboard, tills, handhelds, stations and the printed
  logo. Any readability warnings appear in a separate list above Back and Use it. A refusal
  appears at the bottom.
- **The delete dialog is `wt-delete-dialog`, its impact built from the card's live list**
  (`themeDeleteImpact`, `apps/dashboard/src/widgets/theme-delete.ts:7`) rather than read from the
  server: deleting the theme in use lists one change, that Waitron's theme goes on every screen.

## Event discipline

Custom events crossing a shadow boundary are `composed: true`. A native event that is itself
composed, such as `input`, also crosses that boundary, so re-emitting it without care makes the
consumer see the change twice. Native `change` is not composed (the measurement is under "Event
discipline" in [conventions-ui.md](conventions-ui.md)). **Always `stopPropagation()` the native
event before dispatching your own.** The exception is a click on an action inside a
`wt-row-actions` menu, which is not stopped, or the menu stays open (see "Tabbed management
pages"). `wt-input` and `wt-switch` are the reference implementations.

Custom events are named `wt-*` and carry data in `detail`.

## Testing

Component tests run in real Chromium via Vitest's browser mode and its Playwright provider
(`@vitest/browser-playwright`), not jsdom — the things being asserted (computed styles,
`adoptedStyleSheets`, shadow-DOM event composition) don't exist in a DOM simulator. Shared test helpers live in `packages/ui/src/test-helpers.ts`:

```ts
import { afterEach, expect, test } from "vitest";
import { cleanup, host, mount } from "../test-helpers.js";
import "./wt-button.js";

afterEach(cleanup);

test("paints from the primary token", async () => {
  const el = await mount('<wt-button variant="primary">Cobrar</wt-button>');
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  const button = el.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(button).backgroundColor).toBe("rgb(1, 2, 3)");
});
```

- `mount(html)` — creates a fresh `<div>`, appends it to `document.body`, calls `applyTokens` on it
  (making it its own theme root), sets `innerHTML` to `html`, awaits the mounted element's
  `updateComplete`, and returns that element (the markup's first child).
- `host` — a live binding to the wrapper `<div>` from the most recent `mount()` call. Set token
  overrides on it (`host.style.setProperty(...)`) to prove a component reads a token rather than
  hardcoding a value.
- `cleanup()` — removes every host mounted since the last call. Call it from `afterEach`.
- `chooseOption(el, value)` — picks `value` on a single-choice `wt-combobox` (it sets `value`,
  never `values`, so it cannot drive a `multiple` one): sets `value`, sends the `wt-change` a
  click on a row sends, with `detail: { value }` (bubbling and composed), and awaits the render.
  Unlike a click, it neither closes the list nor moves focus to the trigger. It is for a screen test
  that picks an option without driving the list; an app's test imports it as
  `@waitron/ui/src/test-helpers.js`. Its case is in `packages/ui/src/test-helpers.test.ts`.
- `chooseOptions(el, values)` — picks `values` on a `multiple` `wt-combobox` (it sets `values`,
  never `value`, so it cannot drive a single-choice one): sets `values`, sends the `wt-change` a
  click on a row sends, with `detail: { values }` (bubbling and composed), and awaits the render.
  Unlike clicks, it sends one event for the whole list, where a person ticks one row per click and
  each click sends its own. An app's test imports it as `@waitron/ui/src/test-helpers.js`. Its
  cases are in `packages/ui/src/test-helpers.test.ts`.

### Accessibility testing (axe)

Every primitive also gets an automated accessibility test, in `packages/ui/src/components/*.a11y.test.ts`
(the `.a11y.test.ts` suffix keeps it out of `no-hardcoded-chrome.test.ts`'s component glob, same as
`*.test.ts`). These run [`axe-core`](https://github.com/dequelabs/axe-core) — the real engine, not
`vitest-axe`/`jest-axe` (those target jsdom; this project runs real Chromium) — directly against the
mounted, shadow-rooted markup. Shared helpers live in `packages/ui/src/a11y-helpers.ts`:

```ts
import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-button.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-button a11y (%s theme)", (theme) => {
  test("icon-only button", async () => {
    await mountThemed(
      '<wt-button aria-label="Cerrar"><wt-icon name="close"></wt-icon></wt-button>',
      theme,
    );
    await expectNoA11yViolations(host);
  });
});
```

- `mountThemed(html, theme?)` — `mount()`, plus paints the host's own `background` from
  `--wt-color-bg` (exactly what `packages/ui/index.html`'s `.panel { background: var(--wt-color-bg) }`
  does) and, if `theme` is passed, sets `data-theme="light"|"dark"` on the host. Without the painted
  background, a component with no background of its own (e.g. `wt-switch`'s `<label>`) would be
  contrast-checked against the browser's default white page background regardless of theme —
  meaningless for dark mode.
- `expectNoA11yViolations(context)` — runs the full default axe ruleset against `context` (almost
  always `host`) and fails with a readable message (rule id, impact, offending selectors) on any
  violation, and on a `color-contrast` check axe left undecided for `equalRatio`, `fgAlpha` or
  `colorParse` (shown as `color-contrast [undecided]` with axe's message and the selectors). Any
  other undecided result passes. **The ruleset is never narrowed** — every caller runs the same,
  full default set; narrowing it to make a test pass is exactly the kind of box-ticking this exists
  to prevent.

**Shadow DOM is the whole point here** — every interesting element in these components (the actual
`<button>`, `<input>`, `<dialog>`, ...) lives inside a shadow root, and `axe.run()` does traverse
into open shadow roots automatically. `a11y-helpers.test.ts` is the standing proof of that: it mounts
an icon-only `wt-button` with a deliberately missing `aria-label` (so the only accessible-name
candidate — the `<button>` — lives entirely inside the shadow root) and asserts axe's `button-name`
rule actually fires. Do not trust a green a11y run on a shadow-DOM component you haven't seen this
kind of test go red first.

**A rule not firing is not the same as a component being accessible.** While building this suite,
stripping `wt-dialog`'s `aria-labelledby`/`aria-label` produced zero axe violations until an explicit
`role="dialog"` was added to the inner `<dialog>` — axe's `aria-dialog-name` check does not infer the
implicit role of a bare native `<dialog>` (see "Accessible names" above). Breaking a component and
watching the relevant test _fail_ is not optional busywork; it is the only way to know the test would
have caught the defect it's named after.

**Label in Name.** From axe-core 4.14.0 the default ruleset includes `label-content-name-mismatch`
(WCAG 2.5.3), which fails a control whose `aria-label` or `aria-labelledby` leaves out the text it
draws. It never looks at a control without either attribute, so for a control named by its content
the check is a `toHaveAccessibleName` read-back, not the axe run (see "Accessible names"). Nor does
a green run cover every labelled control: some roles are not checked and some mismatches are left
undecided, which `expectNoA11yViolations` passes (the measured list is in "Accessible names").

**Colour contrast** is checked as part of the same default ruleset, per theme, via `mountThemed`'s
`theme` argument — see the `describe.each(["light", "dark"])` pattern above, used throughout the
`*.a11y.test.ts` files. `expectNoA11yViolations` fails on a contrast violation, and on a contrast
check axe left undecided for a reason about the colours themselves (`equalRatio`, `fgAlpha`,
`colorParse` — text the same colour as its background is one; its helper tests show it failing;
axe 4.14.0 never sets `fgAlpha`). A check axe left undecided for any other reason (among them an
overlapping element (`bgOverlap`), an empty field such as an empty `wt-input` (`emptyValue`), a
background image or gradient, and content too short or not text) still passes, so contrast there is not checked. As of
this writing axe reports zero contrast violations for any `--wt-color-*`
pairing actually used by every primitive in the table above, in either theme, across every documented state except the disabled `wt-combobox` rows below, which axe does not score (`wt-input`
invalid, `wt-switch` checked/unchecked, `wt-dialog` open, `wt-button` icon-only and every variant,
disabled and loading states; `wt-spinner` decorative — all verified
2026-09-11; `wt-spinner` as a progress bar — verified 2026-11-15 by running
`packages/ui-core/src/components/wt-spinner.a11y.test.ts`; `wt-button` as a menu trigger, open and closed — verified 2026-09-27 by running
`packages/ui-core/src/components/wt-button.a11y.test.ts`; `wt-button` in each variant under the
pointer on `--wt-color-surface` and `--wt-color-surface-raised`, and primary and danger focused from
the keyboard and then hovered — verified 2026-10-07 by running
`packages/ui-core/src/components/wt-button.a11y.test.ts`; `wt-modal` with a primary or a danger
footer button under the pointer, and `wt-unsaved-changes`' Discard under the pointer — verified
2026-10-07 by running `packages/ui/src/components/wt-modal.a11y.test.ts` and
`packages/ui/src/components/wt-unsaved-changes.a11y.test.ts`, both themes; `wt-delete-dialog` open and ready, refused, loading, after a failed read, after a
failed delete, while deleting, with an empty impact and closed — verified 2026-10-10 by running
`packages/ui/src/components/wt-delete-dialog.a11y.test.ts`, both themes. The same suite checks a
thumbnail with empty alt text in a ready dialog and in a Close-only dialog with a link in both
themes. `wt-combobox` closed, closed and named only by a forwarded `aria-label`, open with
results, open with the add row, open with no matches, multi-select with a selection, invalid with an
error message, disabled and required — verified 2026-09-13 by running
`packages/ui/src/components/wt-combobox.a11y.test.ts`, which covers those states in both themes —
and, verified 2026-10-03 by running the same file, open with rows indented by `depth` — and,
verified 2026-11-28 by running the same file, the boxed look plain, highlighted, invalid with an
error message, disabled, and highlighted and open, each with a value chosen and then empty;
`wt-count-badge` in its neutral, warning and error tones — verified 2026-09-14 by running
`packages/ui/src/components/wt-count-badge.a11y.test.ts` — and its notice tone, verified 2026-10-15 by running the same file in both themes; `wt-lozenge` in its five tones, each also drawn plain — verified 2026-12-03 by running `packages/ui/src/components/wt-lozenge.a11y.test.ts`, both themes; `wt-choice-row` as a button at rest, focused
and hovered, and as a link with no description at rest and focused and with one hovered, in both
themes — verified 2026-10-03 by running `packages/ui/src/components/wt-choice-row.a11y.test.ts`;
`wt-toast` open in its info and error
tones, and closed — verified 2026-09-14 by running
`packages/ui/src/components/wt-toast.a11y.test.ts` — and, verified 2026-10-07 by running the same
file, open in its info and error tones holding an action button, in both themes — and, verified
2026-12-01 by running the same file, as the Undo bar (`variant="bar"`) open with its action, in both
themes; `wt-relative-time` at rest, focused, with the
exact time shown, and as a deadline already gone — verified 2026-10-06 by running
`packages/ui/src/components/wt-relative-time.a11y.test.ts`; `wt-notice` on screen, fading and gone —
verified 2026-09-30 by running `packages/ui/src/components/wt-notice.a11y.test.ts`; `wt-banner` with a message only, with an action, and with its action focused — verified
2026-10-12 by running `packages/ui/src/components/wt-banner.a11y.test.ts`, both themes; `wt-master-key-box` with its pack's PDF, without one, after a Copy, after a refused Copy and after a blocked Print — verified 2026-11-24 by running `packages/ui/src/components/wt-master-key-box.a11y.test.ts`, both themes; `wt-master-key-input` empty, filled, shown, hidden again, not whole, loaded from a PDF, not a pack, damaged, with the wrong key, without the master key, holding a help-mode badge with help off and with help on (that case with axe's `target-size` rule switched on), disabled, scanning (after another QR code) and with the camera failed — verified 2026-11-26 by running `packages/ui/src/components/wt-master-key-input.a11y.test.ts`, both themes; `wt-qr-scanner` filming, showing the caller's message as a refusal, and with the camera unavailable, and framed while filming and while showing a refusal — verified 2026-11-28 by running `packages/ui/src/components/wt-qr-scanner.a11y.test.ts`, both themes; a help-mode
`wt-help-tooltip` with help off, with help on, and with help on and its box open, and
`wt-input`, `wt-textarea`, `wt-combobox`, `wt-price-input`, `wt-number-stepper`, `wt-file-input`,
`wt-disclosure` and `wt-dialog` each holding a help-mode badge with help off and with help on —
verified 2026-10-18 by running `packages/ui/src/components/wt-help-tooltip.a11y.test.ts` (which
holds the `wt-input` and `wt-textarea` cases, as `packages/ui-core` cannot load the badge) and the
other six primitives' `*.a11y.test.ts` beside it, both themes, every help-on case with axe's `target-size` rule switched
on through `expectNoA11yViolations`'s `enable` option; `wt-menu-row` in an open menu with help off,
with help on, and with help on and its box open, `wt-help-switch` with help off and on, a
`wt-data-table` with a sortable column carrying help, with help off and on, and a `wt-tabs` with a
tab carrying help, with help off and on — verified 2026-10-18 by running
`packages/ui/src/components/wt-menu-row.a11y.test.ts`, `wt-help-switch.a11y.test.ts`,
`wt-data-table.a11y.test.ts` and `wt-tabs.a11y.test.ts`, both themes, every help-on case (and the
switch's help-off case) with `target-size` switched on; `wt-language-chooser` closed, open
with the active language checked, and closed with a page's `::part` rules showing the short code
instead of the name — verified 2026-10-02 by running
`packages/ui/src/components/wt-language-chooser.a11y.test.ts`, which since 2026-10-18 also scans
`layout="group"` with its languages and before they arrive, in both themes; `wt-theme-chooser` closed showing
each choice, and open with the active choice checked, in both themes — verified 2026-10-17 by
running `packages/ui/src/components/wt-theme-chooser.a11y.test.ts`; the field primitives in the filled
field box — `wt-input` with its label resting in an empty field, focused, with its label hidden,
disabled holding a value, invalid with an error message, and with a help button beside it, and in the outlined look at rest,
focused with a value, invalid, disabled, and dashed both empty and filled;
`wt-textarea` resting, floated over a value, with a hint, focused, invalid with and without a
message, required, disabled holding a value, with its label hidden, and with a help button;
`wt-price-input` invalid with no message, resting, resting over a hidden currency sign and fixed
unit, focused, and disabled with a fixed unit; `wt-number-stepper` empty with no hint, focused, invalid with no
message, with a long label its box widens to fit, with a label cut in a row too narrow for it,
with its label hidden, and clearable at its lowest number and blank (the two long-label states
verified 2026-10-02, the two clearable states 2026-10-03); `wt-combobox` closed with a
value chosen, open with the chosen row ticked, with icons, with groups, with an action row,
without a search box, with focus back on the trigger, compact, with a hint shown as the
placeholder, with a help button, disabled with a value chosen, and opened from the keyboard with
and without a search box — verified 2026-10-01, and open with options described by a second line
— verified 2026-10-02, and with the pointer over a described row, opened from the keyboard with a
described row active, open with a primary row in each group, with the pointer over a primary row,
and opened from the keyboard with a primary row active, closed with a disabled option chosen,
open with a disabled option and its second line, with the pointer over a disabled row, and opened
from the keyboard with a disabled row active — verified 2026-10-03, by running
`packages/ui-core/src/components/wt-input.a11y.test.ts`, `wt-textarea.a11y.test.ts` beside it, and
`packages/ui/src/components/wt-price-input.a11y.test.ts`, `wt-number-stepper.a11y.test.ts` and
`wt-combobox.a11y.test.ts`, each state in both themes). No token values needed changing, except that a primary row needed the
new `--wt-color-primary-text` (A218), because `--wt-color-primary` measured 4.32:1 on a hovered
light row. axe scores no contrast for a disabled `wt-combobox` row, because it skips
`aria-disabled` content, so `wt-combobox.a11y.test.ts` measures that row's label and second line
against the open list's panel at 4.5:1 itself (`expectReadableDisabledRow`). (axe does flag unrelated `incomplete` — not
violation — results: a `color-contrast` "background partially obscured" reading on `wt-dialog`'s
`.body` slot, an [axe/shadow-DOM slot-content limitation](https://github.com/dequelabs/axe-core), and
an `aria-prohibited-attr` note about `aria-label` on a light-DOM host that forwards it inward, which
axe can't know is deliberate. `wt-dialog` and `wt-combobox` both have that shape and both draw the
note — measured 2026-09-13 by running axe over `<wt-combobox aria-label="Dietary tags">` and, as a
control, over the same component with a visible `label` instead, which drew none. Both are engine
limitations, not defects —
verified by hand: `--wt-color-text` on `--wt-color-surface-raised` computes to ~13:1 in dark and >15:1
in light, both far past the 4.5:1 AA floor for the 14px body text involved.)

New primitives require an axe test covering every meaningfully distinct accessibility-relevant state
(not just the default render) — see the checklist below.

## Adding a primitive

For a `<pre>` preview, use `wt-text-preview`, which sets wrapping with `text-wrap: wrap`. The UI
colour guard reads CSS as text and mistakes the property name `white-space` for a colour. The
computed-style tests of `wt-text-preview` and the report dialog pin `pre-wrap`, so replacing the
shorthand keeps whitespace preservation checked.

1. Write the test first, in a real browser. Include a test proving it paints from a token — set
   the token on the `host` (see Testing, above) and assert the computed style changes. A component
   that renders correctly but ignores tokens is not a primitive.
2. Extend `LitElement`, and put `baseStyles` first in `static styles`.
3. Reflect variant-like properties so they are styleable via `:host([variant="..."])`.
4. If it's interactive (clickable/focusable/typeable), add `static override shadowRootOptions = {
...LitElement.shadowRootOptions, delegatesFocus: true }` and give the actual hit-target element
   (not just `:host`) `min-width`/`min-height: var(--wt-tap-min)` — see "Focus delegation" and
   "`--wt-tap-min`" above. Nothing needs registering with `no-hardcoded-chrome.test.ts` — it
   discovers `src/components/*.ts` automatically via `import.meta.glob`, so a new primitive is
   covered as soon as the file exists.
5. Add an axe a11y test, `src/components/<name>.a11y.test.ts` (see "Accessibility testing (axe)"
   above) — every meaningfully distinct state (open/closed, checked/unchecked, invalid, icon-only,
   ...), in both light and dark themes. Before trusting it, break the component's accessibility on
   purpose (remove an `aria-label`, unassociate a label) and confirm the test actually goes red,
   then restore the fix.
6. If it's a form field, draw it with `fieldStyles` (see Forms → "The field box"): render the
   `.field` box with `part="field"` and the `data-label` (from `fieldLabelState`), `data-invalid`,
   `data-disabled` and `data-compact` its primitive's state calls for, the label from
   `fieldLabel` (its text in a `.field-label-text` span inside the `.field-label`), and the control
   as `.field-control`, so it
   looks and behaves like the other fields. Give its host `max-width: var(--wt-field-max-width)`,
   so it stops at the form width in a `wt-modal`, and add a test that sets `--wt-field-max-width`
   on the `host` and asserts the field's width follows it
   (`packages/ui-core/src/components/wt-input.test.ts` does). Nothing else checks that a new field
   reads it, or that it uses `fieldStyles`.
7. If it draws an edge, a focus mark or a state with a box-shadow, a background or a transparent
   border, add a `@media (forced-colors: active)` block and a
   `src/components/<name>.forced-colors.test.ts` (see "Forced colours (Windows contrast themes)").
   Nothing checks that it does.
8. Add it to the workbench and to the table above.

## Workbench

```bash
pnpm --filter @waitron/ui dev
```

Serves `packages/ui/index.html` on `http://localhost:5180`, showing every primitive in light and
dark side by side, each panel driven by its own `applyTokens` call — the same two-roots-at-once
behaviour `multi-root.test.ts` asserts. Check both before committing.

## Local checks before pushing

Use focused tests while you build a change, then push through the normal hook. You get quick local
feedback on sign-offs, dependency consistency, formatting, lint, English and types. CI runs the
package suites and enforces their coverage thresholds on full runs. You do not need a full local
workspace test run just to open a PR.

The Husky hook (`.husky/pre-push`) runs `pnpm install --frozen-lockfile`, checks formatting and lint
on changed files with content caches, then typechecks changed packages and their dependents.
Global or unknown scopes keep whole-repository formatting and lint. The English check uses the
known changed paths. CI scans tracked text in `apps/` and `packages/` for English and runs the other root guards.
The hook checks commit sign-offs first and stops at a failed check with a command to reproduce it.

A documentation-only push stops after formatting. Repository machinery changes (`scripts/`,
`.husky/`, `.github/`) stop after lint, unless they touch a file `ROOT_SCOPE_CONSUMERS`
or `GLOBAL_ROOT_FILES` lists. Shared configuration, a file `GLOBAL_ROOT_FILES` lists, or an unknown push range selects all workspace typechecks. Deleting
branches without updating any ref skips the hook. Package browser and database suites run in CI
rather than in the hook.

Run a package's tests or coverage locally when you need them to reproduce a failure or investigate
changed behavior, for example `pnpm --filter @waitron/ui test:coverage`. A focused local pass does not
replace the required CI result: check that CI selected the expected packages and passed on your
current commit. CI also runs mutation and bundle checks where applicable.

`pnpm install` wires up the hook automatically through the root `prepare` script. Use the normal
hook when pushing; do not bypass a failed check to make the PR appear ready.

### Submit ordinary forms with Enter

When you finish typing a field, Enter should perform the same action as its submit button.
Bind `submitOnEnter` from `@waitron/ui` to that form's fields or dialog, and pass its specific
submit control:

```ts
html`<wt-input
  @keydown=${(event: KeyboardEvent) =>
    submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"))}
></wt-input>`;
```

For a screen with several editable rows, select the Save button for that row. The helper clicks
that existing control, so your normal validation still runs. Keep the action's in-flight guard
and disabled binding: the keyboard path uses the same action as a click.

Only single-line input fields submit implicitly. Enter in a textarea inserts a newline, and
selectors, switches, file pickers, and keypad buttons retain their own keyboard behavior. The
till's Guests, Today's seats and Split a table's Guests counts are the exception: Enter on their −
and + presses the window's main button (`submitCountOnEnter`, `apps/till/src/widgets/count-row.ts`).
A key that belongs to an input method's composition (reported with `isComposing` set, or by Safari
with key code 229), held keys, and Enter with Shift, Control, Alt, or Meta do not submit. A field
that acts on Enter or Escape itself leaves such a key alone through `belongsToComposition`, which
`@waitron/ui` exports beside `submitOnEnter`. Leave live
filters and controls that persist each edit immediately unbound. If a field edits a draft that you
commit with Save, bind it to that Save even when its preview updates as you type.

### Worked-out prep-station times

Choose a prep station in the Calendar's Month or Week Show picker to see its planned service
hours (see Calendar below). Each station has one row in its saved colour. Overlapping or touching
hours join, and gaps stay blank. A date with no orders reads Closed. Month and Week’s Show all list
departments before stations. In a read-only
Calendar, choosing a single station also shows its saved Changes after sending rule.

Prep stations itself has only Stations and Routes. Above its tabs, a warning names, zone by zone,
each station no pass screen can fire there — one set to wait for the pass, or one with a dish
already waiting at the pass — with a line for orders with no service zone last and a link to
Devices on each line; a failed read shows one line in its place. With two or more active zones, the
stations it would name in every active zone share a single line instead, drawn first. The former
Times tab and each station's "When it gets orders" link are retired. Station lists use name order,
with the Default badge at its alphabetical place and a colour square on every Stations row. Add and
Edit use `wt-colour-chooser`; a missing creation colour takes the first colour no active station
uses, or red when all choices are occupied. The Edit window sets its four minutes fields two to a
row. There is no station order field or drag handle.

### Tabbed management pages

When a management page separates concerns into selectable panels, use `wt-tabs`.
Give each tab a stable key, a localized label and a matching named slot:

```ts
html`<wt-tabs
  label="Venue settings"
  .items=${[
    { key: "receipts", label: "Receipts" },
    { key: "kitchen", label: "Stations" },
  ]}
  .value=${this.view}
  @wt-tab-change=${this.selectView}
>
  <section slot="receipts">${this.renderReceipts()}</section>
  <section slot="kitchen">${this.renderKitchen()}</section>
</wt-tabs>`;
```

An item may carry `marked`, the words for a state that tab resolves: the tab is drawn in
`--wt-color-primary-text`, selected or not, with a "*" after its label that a screen reader skips,
and is named "<label>, <marked>".

Your selection handler receives `event.detail.value`. The strip's event has its own name, so a
`wt-change` from a control inside a panel does not trigger a `wt-tab-change` handler. A `wt-tabs`
inside another strip's panel sends a `wt-tab-change` that bubbles out to the outer strip's
listener, carrying the inner strip's key; a listener that returns early unless
`event.target === event.currentTarget` ignores it and still handles the outer strip's own choice,
so a screen that nests one strip inside another's panel needs that check on the outer listener.
The component updates its own selection, while your screen records it with `UrlStateController`.
An unknown or omitted value shows the first tab. The arrow keys move focus between tabs, wrapping
at the ends, and Home and End move it to the first and last tab; none of them selects. Enter, Space
or a click selects the focused tab. The tab strip scrolls on narrow screens and brings the selected tab
into view when a page opens directly on it, whenever the strip changes width, and when the selected
tab changes width while the strip is still where it last showed that tab, or has been pulled back to
its new end because the tabs became too short to keep it where it was. A tab wider than the strip
shows its start. When the tabs overflow, the strip fades each cut end over twice `--wt-space-6`, so
a person sees that it scrolls: `wt-tabs` sets `data-overflow` (`start`, `end` or `both`) from the
scroll position, and a mask draws the fade. A selected tab stops clear of a
faded end that has another tab beyond it, and where the room beside the selected tab is short the
fade narrows to at most half of it, so that tab is not drawn faint after the strip brings it into
view. A scroll by hand never brings the selected tab back into view: it redraws the fades and, while help
is on, moves the tabs' help badges and closes the box of one that leaves view
(`wt-tabs` answers `scroll` with its overflow check and badge placement alone, run at most once per
animation frame), so it can leave the selected tab under a fade (the
"fades only the cut end", "a selected middle tab stops clear of the fade" and "the fade narrows to
leave that tab clear" cases in `packages/ui/src/components/wt-tabs.test.ts`). Hidden panels
remain mounted, so switching tabs retains their input values. Supply unique, nonempty keys and a
localized `label` for the tab group.

Prep stations uses `stations` and `routing` (Stations and Routes) at
`/prep-stations/view/<key>`. Any other key, including `times`, opens Stations and replaces
the address without adding a history entry. A retired `/station/<id>` child is dropped; Routes
keeps its own tab when an old address names a station. The tab strip wraps onto a second line
when the labels do not fit.

Stations shows each station's name, Tickets printed on (its printers, or "No printer"),
Shown on (device names linking to their editors), Held at the pass (Yes or No, with help) and Actions.
The table uses `wrapToFit`; the name grid keeps its min-content width. Clicking a row opens its editor.
A closure note beside its name reads Closed for today and its destination;
open and default stations need no closure note (`packages/venue-service/src/dashboard/station-table.ts`).
Use the till's Station screen or the station display for Close for today and Open for today.
Closing asks where new work goes; it starts with the station's "When closed for the day, send its dishes to" choice selected when that station is open, otherwise the default station. With unfinished dishes,
the same dialog asks whether waiting dishes move there or stay to finish; started dishes stay.
A manager PIN step keeps the draft after a refused PIN. Delete on Prep stations uses the shared
deletion dialog and refuses unfinished dishes. Reopening moves no dishes back.
The Counter and table order screens show the period's end or name the closed zone in a status line.
On the floor, the selected zone shows its next scheduled closing time, or says it is closed now.
The station destination dialog uses the shared draft scope and save-action state. Its reconnect
cases are in `apps/till/src/widgets/station-today-dialog.unsaved.test.ts`.
Routes shows the routing grid (`packages/venue-service/src/dashboard/routing-grid.ts`): a column
for Every zone and each active service zone, and rows in a tree under All categories, with No
category last while a product has no category or that row holds a saved choice. A row's label is its
own name, indented under its parent category. The parent path is not drawn, but a cell's accessible
name and a refusal at the bottom of the grid still read it ("Drinks › Cocktails › Mojito, Terrace:
Terrace bar, inherited"). A closed category lists only the children that hold a setting of their own
or have one further down, so outside a search a row with its own setting always shows, with every category above it
as a row; opening a category lists all its children, and closing one closes the arrows of every
category inside it, so a product that only inherits is hidden at every depth below it
(`visibleRoutingRows` and `collapseCategory`, `routing-grid-model.ts`). A refresh that moves an open
category under a closed one closes it the same way (`pruneExpanded`).
Below 40rem the row-label column is at most 128 px and table cells pad by `--wt-space-1`, so a 390 px
window shows the labels, Every zone and one zone column without scrolling (the "at phone width"
cases in `routing-grid.test.ts`). The first heading reads Category. Zone headings and the first
column stay visible while you scroll. A fade marks the right edge while there are more zones beyond it.

An editable cell is a borderless button that fills its table cell. All categories × Every zone
shows the default station. Open it to change the default if you can configure the venue. The repair note above
the table appears when there is no active default. Each destination sets the cell's colour, including
a blank cell that follows a route. A choice waiting to be saved uses the colour of its pending station.
A cell stays plain when it sends nowhere, sends to a disabled or deleted station, or its station's
stored colour is outside the shared palette. A painted cell beside another cell is parted from it by a 2px line in
`--wt-color-surface` on its start edge, drawn as an inset shadow so the button still covers the
whole cell. Pointing at a cell draws the focus outline just inside its edges and shows a hand
pointer; a painted cell keeps its fill, and a plain one is tinted with `--wt-color-surface-lifted`
(not while it shows a refusal, whose colour is under 4.5:1 on that tint in the dark theme). Keyboard
focus draws the same outline. A station or No preparation set in that cell, or
chosen there and waiting to be saved, is bold in `--wt-color-text`. An inherited Every zone
value is in `--wt-color-text-muted`. An inherited zone value is left blank when it is what the row's
own Every zone shows, judged on saved settings only (a choice waiting to be saved there does not
count) — the same station, and the same period lines for that zone's department — and
is otherwise muted (`blankZoneCell`, `routing-grid-model.ts`). Under the station, one
line per period choice in smaller text and the station's style ("Lunch, Afternoon: Downstairs bar"),
starting with a small dot in its station's `-dot` colour, hidden from screen readers; a line to No
preparation or a disabled station has no dot.
Under a line the cell stores whose period's menus offer none of the row's active products, the grid
shows "Not on Lunch menus" in the warning colour; the editor shows it under that saved line until
the line's periods or station change, and it does not change Save. Above the grid a list named
"Station colours" shows a swatch and the name of the default station and of every active station a
stored cell or line names, in the model's station order; a search does not narrow it, and it is not
drawn when empty.

A Period field (a `wt-combobox` named `period`) sits after the search field, offering All periods
and the periods of every active department, grouped by department when there is more than one; it
is not drawn when there are none. The choice is the grid's own state, never written to the address
or to storage, so the page opens on All periods, and a chosen period that a refresh removes falls
back to All periods. With one period chosen, each cell shows only where it sends work during that
period — the period line holding it, otherwise its plain station (`stationDuring`,
`routing-grid-model.ts`) — and its fill follows that station; no period lines or "Not on … menus"
flags are drawn, while refusals are, and so is a disabled station's warning, for the station the cell itself sends to during the period — its own line for the period, otherwise its own station — never for one it inherits. Names follow the rules above,
with one addition: a cell those rules leave blank is named, muted, when its station
for the period differs from its row's Every zone's saved station for the period.

Search ("Search categories and products") comes first in the toolbar and fills its row; there is
no Expand/Collapse button (A726). Where there are periods, Period follows Search on the same row,
and on a narrow screen takes its own row below it.
The search lists All categories, each
category or product whose own name matches, and every category above a match. Matching ignores case
and accents and follows `textSearch` (`packages/shared/src/text-search.ts`): every word must match,
as a whole word except the one still being typed, which may be part of one. Each matched word is
marked with `--wt-color-highlight`. All categories, and each row shown only because a match is below
it, have a muted label, except the No category heading, where muted text on its sunken fill measures 4.34:1 in the light
theme. Every category above a match starts open, and a matched category with no match under it
starts closed; an open category above a match lists only the way to its matches. Under the toolbar a count reads "1 match",
"{count} matches" or "No matches", counting matches inside closed categories too. While searching,
opening and closing categories change only the search's rows, and closing one closes the arrows
inside it; each new
query starts again from its own opening, and clearing the field brings back the tree as it was open
(the "search" cases in `routing-grid.test.ts`).

A cell's button opens the routing cell editor (`routing-cell-editor.ts`): the cell's own station is
labelled "Station" while there are no period routes, and "Any other time, and after last orders" while there is at least
one. Each route splits Periods and Station evenly beside Remove, and the fallback field ends
where the route's Station field ends. "+ Add route" adds a line of periods with a station. A zone column offers only its
department's periods, and none when the zone has no department; a line offers only periods whose
menus include the row's products, or one the cell already stores with the same choice as that line, a station or No preparation. A following cell opens with the station it follows and explains where that choice
comes from. **Set here** saves the same choice in the open cell. A cell with its own route explains
where dishes would go after clearing it. **Go back to {station}** clears the cell's choice.
**A different station at certain times** adds a period route. The default cell offers a required
active station, with Save enabled after a change.

A category, All categories or No category choice that moves products opens a notice before it is
saved. The notice names the change, lists how many products move by zone and time, and shows the
products under **Show products**. A variant appears beside its product in the list and counts under
that product. The default station uses this same notice. A product's own choice or a choice that
moves nothing saves at once.
The station editor (`station-editor.ts`) shows name, Colour, Ticket printers and the "Held at the
pass" switch, then three folds. Tickets holds the moved-slip switch, ticket grouping as joined
buttons, the "Print held groups in advance" switch and Changes after sending as joined buttons. When
it is closed holds "When closed for the day, send its dishes to", with a help bubble and a
normal-text "Ask each time" empty choice; the default station omits this fold. Station screen holds
the four late-flag fields, Done on the screen as joined buttons and the rest-of-order switch.
Save sends only what changed, in one request. Each minutes field is required and opens on the
station's own value; a blank one is marked like any other invalid value. Save first checks that
each minutes field is a whole number from 1 to 2147483647 and that waiting < overdue < forgotten;
the ready warning is in no order with them, and its own message says "Use whole minutes, at least
1.". It marks the field that fails and stays disabled until that field is fixed. A refusal from the server
that names a minutes field (`station.thresholds_invalid` or `management.request_invalid`) shows
under that field. Printers offers every active printer, shows a
disabled one as Disabled and lets it stay chosen only where the station already has it. The editor has
a read-out for a person without `hardware.manage`, which the screen cannot yet select. Colour is a
required `wt-colour-chooser`: its closed field shows the chosen colour's square and name,
and its popup offers the shared calendar palette, naming the other active stations that use each.
The editor's own station is excluded from those names. Each Stations row also shows its colour
square beside its name; both squares use the station dot colour. On Add, the shared form starts with
any ticket printers every active station uses and the first colour no active station has, or Red
when all palette colours are taken. Edit and Delete belong to the Stations row menu, in an Actions column pinned to the end;
stations appear in Spanish alphabetical order without drag grips. Add a station is the primary action.
The page is offered only to
someone with `venue.configure`; a supervisor is not offered it.

Department opening hours belong to `/opening-hours`. No switch picks between the Year, the
Month and the Week (`opening-hours-screen.ts`): a month's name in the Year opens that month, and the
Month's year, drawn as a link, opens that year's Year, keeping the department and the rest of the
address; the Week opens from the day box's Open this week (Week and Day box below).
The page opens on Year when its address names no view and
no department, zone, season or `?station=`, and on an old `/view/calendar` address
(`opening-hours-screen.ts`). A `?week=` query is ignored. `/view/year/year/<yyyy>` picks a
year; `/department/<id>` selects the department.
The page is titled Calendar (Calendario). When another module adds a view the person may read
(`calendarViews`, conventions-ui.md), a switch beside the title offers Opening hours, then each
view in `order`; with none, no switch is drawn. A chosen view replaces the Year, the Month or the Week at
`/view/<id>`, followed by that view's own `<key>/<value>` pairs, and choosing a view from Opening
hours' Month carries that month into its address, and from the Week the month of the shown week's
Monday, or, when the Week shows one day, that day's month.

Team › Rota holds a Week | Month switch that keeps the date and area, and Staffing needs opens the
current season's staffing editor. Today on each view returns to the venue's current week or month.
Month
(`packages/staffing/src/dashboard/staffing-month.ts`) shows the whole Monday-to-Sunday weeks
covering a month; each day lists the areas with a bar whose width is the area's share of the
month's largest number, and the number. ‹ › step months, its title keeps one width as the Month's
does, its year is plain text, and a Show picker offers All areas or one area
(kept in the address as `area`), and a day closed all day reads Closed. Each day's top border takes
its season's line; on a special day's dates a solid purple run (`SPECIAL_DAY_LINE`) covers it, bridging
the table's gap (`--staffing-month-gap`, halved below 560 px) to the next date of the same special
day in the same week row, with rounded ends at the run's first and last date and at a week's end.
Two special days on neighbouring dates are two runs. It has no row of season
chips and no legend. Every day is a button that opens the shared day box (Day box below): the
date, the special day's name, a line saying which season's standard staffing the day follows or
that a special day replaces it ("Special day" when no season holds it), and each shown area's total,
with ", N unfilled" when the week has a roster version. Each area's row also lists its roles,
headcounts and times. The row wraps between blocks. If a block is too wide, its role name can
wrap while the count and time stay together. Screen readers
get the same wording as the staffing painter, for example “Head chef, 1 person, 16:00–01:30”. For a person who may write, the box offers "Edit <special day> staffing" on a
special day and "Edit <season>'s standard week" on any other day a season holds; for a person who
may only look, it offers "Show <special day> staffing" and "Show <season>'s standard week", both on
a special day. Each opens that staffing painter. Every day's box ends with Rota for this week when
the person may open the Rota. The arrow keys move between the days. Below 560 px of width each bar
sits above its label. The staffing painters have their own addresses:
`/rota/view/month[/month/<yyyy-mm>][/area/<area>]/painter/season/season/<id>` and
`…/painter/special-day/special-day/<id>`; the month opens them with its own month, and with the
area in its own address. The Opening hours | Staffing switch uses the same editor entry. Close
returns to the Week, Month or Calendar address that originally opened it.

The Rota view (`packages/staffing/src/dashboard/rota-view.ts`) opens for `schedule.manage` at
`/rota/view/week/week/<monday>[/area/<area>|/area/everyone]`. Week opens on the day picked in Month,
or the venue's current week on a fresh visit. An address with a valid Monday opens that
week. A month-only address or an invalid week opens the first week of the addressed or default
month. Its bar holds ‹, the week's title, ›, Today and a Show menu (Everyone, then every area),
then at the end the week's state
(Draft or Published), "Staff still see the published week" while a published week is being
changed, what needs attention, the labour count (or a quiet "No labour rules to check against")
and the one action. With no `area`, or an unknown one, the Rota shows its first area; with no active
area it shows Everyone. The title is the week's date range in plain text, centred between the arrows. Week and Month use the same width across dates to keep Today and Show in place. The counts (unfilled, partly
uncovered, over; zero counts left out) are buttons: each press moves to the next such slot or
shift (in Everyone the unfilled count moves to the next day's header, on a phone its strip button),
wrapping, and scrolls it into view. With none left the bar reads "All slots filled", "No
shifts yet" in Everyone when the week has none, or "Nothing to fill". Publish is in the bar of every
week that is not published, quiet and disabled while the week has no shifts or its labour warnings
have not loaded; it reads "Publish changes" on a published week being changed. A published week
offers "Change this week". The open-swaps notice is a box under the bar.

A day's header names what needs attention under its date ("2 unfilled"). It reads "Closed" when no
active department opens that day, whichever area is shown, and the shown area or Everyone has no
slot that day. In an area the staff roles form the rows, a row only when the area has a slot or a
shift with that staff role that week; slots show filled, partly uncovered, unfilled and
outside-staff-role states, and assigned shifts no slot needs are marked not needed. Unassigned
shifts and shifts whose area is inactive sit under Not in a slot, shown only when a day has one. A
version's shifts outside its business week remain visible on the first or last day with the
adjacent-week label. An unfilled slot reads Fill; choosing it opens its picker beside the slot (or
on its other side, or below it, to stay inside the window), which follows the slot as the grid
scrolls and closes once the slot scrolls out of view. Staff-role holders come first, with leave or
overlapping work and their week hours against their contract, and "would go over … h contract" when
the slot would take them over it. Everyone includes the other active people. A choice writes at
once, and a refusal stays in the picker for retry; once the picker closes it shows under the bar
until the next pick, except that a phone sheet's Cancel discards it. The empty part of a cell holds "+ Add shift", its words shown on
hover or focus, which opens the shift editor with the day, area and staff role chosen. In an area
the person-level weekly labour warnings have no cell; the bar's labour count, the publish dialog and
Everyone still show them.

Show: Everyone has one row per active person, in staff-role order, then by name; a person with no
staff role comes last. Each shows their hours under the name and their shifts as cards with the
staff role's colour, area and role. Clicking the empty part of a day opens a menu of that day's open
slots, those in the person's staff roles first and the rest marked outside staff role, then
"Another shift…" (the shift editor). An area with no staffing painted for the week says so, explains
that slots come from staffing paint, and offers "Paint {season}'s standard week" (the season of the week's first ordinary day that has
one, or on a phone the shown day's; with none, the first special day's editor; "Show…" for someone who may only
read Staffing; no button without Staffing access) and "Everyone"; Everyone with no
shifts keeps everyone's rows with one line saying how to add one. A draft's shifts open the staffing
shift editor; Save waits for a changed draft, and Delete asks first. Labour warnings appear while
you plan, and Publish lets you review them before publishing anyway. Change this week copies a
published week into a draft. On a week with no saved rota or shifts, a setup card replaces the
grid if there are no roles, no active person holds a role, or the whole week has no staffing slots.
The first unfinished step gets the primary action. Month shows unfilled counts for weeks with a
roster version and offers Rota for this week to people who may open Week.

Below 560 px of the Rota's own width it shows one day at a time: the venue's business day now when
it falls in the week (until the day's changeover that is still the day before), else Monday. A seven-day strip marks the days that need attention and picks a day, a
sideways swipe steps a day, and ‹ › still step a week, keeping the weekday. In an area the day lists
each staff role's slots and cards; in Everyone each person is a button with their name, staff roles
and hours that opens the same open-slots menu. The picker and that menu open as a sheet from the
bottom ending with Cancel, and Publish sits at the foot.

The season painter (Forms above) has its own address,
`/view/season/season/<id>/department/<id>`, with `/zone/<id>` for a zone; it opens over the view
it was opened from, or the Year on a direct load, and closing it returns there. An unknown season
gives the current one, a missing department the first active one, and a zone the department does
not have the department's own week. Every other week address opens the painter in its place: an
address with no view naming a season, a department, a zone or `?station=`, and an unknown view. The
special-day painter (Forms above) has its own address too: `/view/special-day` for a new day,
with `/date/<yyyy-mm-dd>` for a new day holding that date, `/date/<yyyy-mm-dd>/to/<yyyy-mm-dd>`
for a new day holding every date from the first to the second (the editor on a picked run; `to` is
left out when the run is one day, and one later than the date by more than 365 days, earlier than
it or malformed is ignored, so the day opens on its first date alone), and
`/view/special-day/special-day/<id>` for a stored one, where `/date/<yyyy-mm-dd>` adds that date to
its draft as an unsaved change; Back or Forward to the same day with another date asks first when
the draft has changes, and then opens the stored day again with that date. It opens over the view it was opened from, or the Year on a direct
load, and closing it returns there. A save with nothing left unsaved closes it, back there; a new
day whose save leaves it open (paint made, or dropped, while the save was out) takes its own day's
address without a new history entry. An old `/view/date/date/<yyyy-mm-dd>` address is replaced by the month of that date,
and `/view/date` with no date or a bad one by the month view. After provisioning, setup's completion screen shows
the first saved Open schedule, when it is still Monday to Friday, 09:00–17:00, with a link to
Opening hours' Year.

- **Year.** Clicking a date picks it and opens the day box (below); pointing at a special day or
  public holiday names it. Days are picked as Picking days (below) says, and a picked day is filled
  with `--wt-color-primary`, its number in `--wt-color-on-primary`. Today has an inset teal outline,
  and **Today** scrolls to the current month's card in the venue's civil year. Each card has six
  week rows and a band listing its holidays and special days in date order.
  ‹ › step years, a month's name, drawn as a link ending in ›, opens that
  month (below), and when the year cannot be read the Year lists the twelve month names, each
  opening its month. The season chips offer Set hours, Edit and Delete for managers. A viewer
  opens the read-only week directly.
  The Year keeps the address's year across refreshes and offers one keyboard Tab stop in its
  grid. On a special day that is also a public holiday, the day's accessible
  name gives the holiday's name beside the special day's; the grid itself shows only the marks,
  and the day box only the special day's name.
- **Month.** `/view/month/month/<yyyy-mm>` (`opening-hours-month.ts`); with no month, the month
  holding the venue's today. At 600 px of Calendar width or wider, it draws the Monday-to-Sunday
  weeks covering the month, with neighbouring months' dates faint. The column heading names the
  weekday. Each date heading shows the day's number and a Today marker. The special-day and public
  holiday names share one line below it, with an ellipsis where a name does not fit. On phones the
  names can wrap. The holiday name is red and appears once when both names are the same. The day
  box shows the full special-day name, or the full holiday name when there is no special day.
  Each date shows a bar of hours per active department, or just the chosen department's bar. A bar shows
  each period in its own colour with a time-only title. The accessible name joins touching
  periods into one opening span. Closed stretches leave the bare track visible. Open the day
  box or Week for zone hours. Station spans keep their period colours and labels. A row with no hours that day is an empty bar in `--wt-color-track`, as in the Week, the same height as a bar with
  hours, and, unless the whole date is closed, is read out as "<name> closed". A date closed all day adds
  Closed to its first name, or reads Closed with none, and draws its names in the closed date's
  colour. Above the dates, ‹, the month's name and year, › and the Show picker share one
  row, which wraps at phone width; ‹ › step months, and the year is a link that opens the Year. The
  month's name and year sit in a box as wide as the shown year's longest month title in any
  interface language (`fixed-title.ts`), so ‹ and › stay put. Arrow keys move between
  dates, with one Tab stop. Clicking a date picks it and opens the day box (below), for a viewer
  too; days are picked as Picking days (below) says, and
  a picked date is ringed outside in `--wt-color-text`, twice as wide on today so it shows beside
  today's own inner ring in `--wt-color-primary`. Show starts on All departments, followed by
  indented departments, then pickable All prep stations and its indented stations. Month and Week add
  Show all first. Viewers get the same Show choices. When they choose one station, its saved
  Changes after sending rule appears as text above the Month or Week. The station hours hint gives
  editing directions to people who can edit the Calendar. A station option draws its named icon
  after the label in the list and the closed picker.
  Choosing one writes `/station/<id>`; choosing a group writes `/show/stations` or `/show/all`.
  A station takes precedence over a group, then a group over a department. Year keeps these keys without using them; Month and Week both use Show all to compare
  departments followed by stations.
  Each station draws one named row in its saved colour. Its bar joins overlapping or touching
  ranges on the day's scale and leaves gaps between separate stretches. Its labels give the times.
  A date with no station hours reads Closed once in a single-station view. A station's row on a
  phone shows an empty track for those hours. An all-day closed date uses its name's Closed.
  Below 600 px of Calendar width, Month shows only dates in that month,
  one date per row, with the weekday, date and Today label on a season-tinted tag. The track names
  above the dates follow Show, and Up and Down move one date. At wider widths the track names
  appear on Mondays, the bars keep their positions across the week, and Up and Down move seven dates.
  A pending station-only read draws no dates; a failed station read shows an alert.
  Show all keeps loaded department rows while its station batch is pending or refused.
  A failed station-list read leaves department choices available. The explanation remains beneath
  Show while stations are offered; both management pages remain available in the sidebar.
  Station dates open the day box but cannot select a run for an hours edit.
  On a phone, a special date has a purple top border. At wider widths, special dates carry solid
  purple runs in place of their season line, with opaque surface-colour gaps. A run joins only
  adjacent dates with the same special-day id within one week.
- **Week.** `/view/week[/department/<id>|/station/<id>][/week/<yyyy-mm-dd>]` (`opening-hours-week.ts`) draws,
  when the Week itself is 560 px wide or more, the Monday-to-Sunday week holding the `week` date,
  which need not be a Monday. A missing, malformed
  or out-of-range date shows the week holding the venue's today, and the address is left as
  written. An old `/view/week` bookmark opens the Week, not the season painter. Each day sits under
  its name, with its special day's and public holiday's names, and has one row per active
  department shown by Show. A thinner row beneath it shows each zone with different hours on that date. ‹ › step a
  week. In the title ("28 Dec 2026 – 3 Jan 2027") each month name opens that Month and each year
  that Year, keeping the department, or in the Month the station; the title keeps one width, as wide as the longest title of a
  week starting in 2026 in any interface language (`fixed-title.ts`). Time runs left to right from
  each day's changeover, every day on one scale, the week's longest day, so a shorter day's track
  ends early. The ruler above the days is labelled every two hours from Monday's changeover, so a
  week whose days have different changeovers is labelled by Monday's; where the track is too narrow
  for that it is labelled every four, six, eight, twelve or twenty-four hours, and the label before
  the last is left out when the last, kept inside the track, would come within `--wt-space-2` of it. A department's blocks carry
  their period's colour, name and times. Zone rows use an indented name and unlabelled blocks in
  the department's period colours. Stripes mark when the zone closes during the department's hours.
  The stripes are passive. The phone and spoken row text describe the zone's hours. A department
  row with no hours reads "Closed all day" on its `--wt-color-track` fill.
  Screen readers read each row's whole text. A day's name or bar opens the day box; station rows also open it from closed stretches. Focus returns to the date heading when it closes; bars show no hover or click tip. Nothing is painted in the Week. When the
  Week itself is narrower than 560 px (`PHONE_WIDTH`) it draws the `week` date alone: its special
  day's and public holiday's names over a card holding the same rows, each its name, its times in
  words and a thin bar of its blocks, with no ruler and no tips. Its title ("Tue 1 Dec") has no
  year: the weekday and day open the day box and the month opens that Month, and it keeps one width,
  as wide as the longest title for the 22nd to the 28th of each month of 2026 in any interface
  language (`dayTitleCandidateDates`). ‹ › step a day, and so does a swipe across the card with a
  finger or a pen, a left swipe to the next day and a right swipe to the one before, once it travels
  at least 48 px and more than twice as far across as down; a second finger or pen on the card ends it,
  and no swipe starts again until every one of them has lifted. Show lists prep stations as in the
  Month, to the same people. Show all appends station rows after departments. Each station uses
  the same joined hours and colour as in Month. A date with no hours in a single-station view reads
  "Closed" once in place of the row. A station-only week whose
  times have not arrived draws no days. Show all retains loaded departments while station times load or fail. All prep stations keeps every station row, including
  Closed rows, without replacing department rows in Show all.
- **Picking days.** `DayPicker` (`day-picking.ts`) picks exact dates in Year and Month.
  A click picks one day and opens its day box; a drag replaces the selection with its run.
  Shift extends the anchored run, keeping separate picks; Cmd-click on Mac or Ctrl-click elsewhere
  toggles a separate day. With two or more selected dates a sticky bottom bar shows the count,
  separate date groups, Clear and Make a special day. Clear removes the marks and returns date focus.
  Double-click or Enter on a picked date opens a new special-day draft with the full selection;
  a single stored date still opens its saved special day. A multi-date draft that includes an
  occupied date keeps the existing refusal at Save rather than merging records.
  On a phone, taps toggle dates while the bar shows; otherwise a tap opens the day box. Moving
  without a hold scrolls; holding then dragging replaces the selection. A held picked date opens
  the selection, while a held unpicked date opens alone. Arrow keys pick and focus the next date,
  Shift+arrow extends the anchored run, and Space opens the day box. A screen reader's reading-mode
  Enter arrives as a click and opens the day box; focus-mode Enter opens the selection.
  Viewers and station-only Month views keep single-date day boxes and cannot show the selection bar.
- **Day box.** `calendar-day-box.ts` draws one day in words, filled by its host and exported as
  `@waitron/venue-service/dashboard/calendar-day-box`. The Calendar opens with the long date and
  identifies the source of the hours. Ruled department sections show times in a right-aligned
  column. Each zone with different hours gets an indented row. A single muted line names the
  zones on the department's hours. Staffing uses the compact box with flat rows and its own actions.
  The Calendar's Prep stations section shows the selected station or all active stations, according
  to Show. Stations with the same confirmed hours share a row, including when they are closed.
  The section links to Periods for Last orders. A read error appears above the hours, and a missing
  reading stays in the loading state while the read is pending.
  The first action edits the named special day or the season's standard week. Ordinary dates offer
  Make a special day. Viewers can open the season's standard week, including on special days.
  Year and Month offer Open this week, which returns focus to the Week's date heading unless focus
  moved elsewhere. Actions close the box before navigating. A Year date uses the year's source and
  actions while it reads the detailed hours. The filled Calendar box opens below or above the date
  and scrolls within the available space so it clears the view toolbar. Touch or pointer openings
  on a bar use the clicked point, including on closed stretches. Keyboard openings use the date
  anchor. The point stays relative to its
  clicked row while scrolling; when that row is clipped out of view, the box closes. Focus still
  returns to the date heading. Escape and
  outside clicks close it; focus returns to the date if it was inside. A special day is deleted
  from its painter, which asks first.
- **Seasons.** The Year's chips (`season-chips.ts`) show each season's name and date range in its
  colour, in start order. Managers choose Set hours, Edit name, colour and dates or Delete from
  each chip's menu. Add season follows the chips. See [Seasons on the Calendar](#seasons-on-the-calendar)
  for the dialogs and the read-only view.
- **Local holidays.** Public holidays come only from the country's shipped calendar; add your
  town's holidays as special days. There is no separate Local holidays editor. Above its months
  the Year gives a coverage sentence only when the shown year's official list is not complete:
  not available yet, the province not recognised, none for the country, a holiday area still to
  choose, or coverage that could not be read. It still says when the address cannot pick a holiday
  area, names a repeating special day the year has no holiday for, and shows a viewer the chosen
  holiday area. Choose a holiday area here when the
  official list needs it. `opening-hours-year.ts` renders the area control and coverage, and
  `packages/venue-service/src/holidays.ts` reads the country calendar.

In Opening hours, a period stays on one line in the week grid, so hours wrap only
between periods.

Venue settings fills its tabs with panels from several owners. The page draws the only `h1`;
each panel leaves it out because its tab already names the panel through `aria-labelledby`.

**A sub-page puts its parent's name above its own** (owner, 2026-10-08, A335). A page reached from
a list or from another page draws "<parent> ›" on a line of its own above the heading,
left-aligned, at normal text size, in `--wt-color-primary-text`: the parent's name is an
underlined link back to it, inside a `nav` landmark with its own name. The page's own name is its
one `h1`, at the list page's heading size and outside the landmark, so no other heading repeats it;
the page's tabs come under it. A one-word name longer than the screen breaks inside the `h1`. A
short fact about the item sits in brackets after the `h1`, on its line where there is room, in
normal muted text. A click on the parent link with a modifier key is left to the browser.

**The menu and set menu editors put the parent link beside the name.** The row is as tall as its
list heading when its contents fit. The menu editor shows its live version and when it went live,
or **Unpublished**. A changed live menu adds a warning dot and **Unpublished changes**. A menu
with changes to publish offers **Review and publish**. From 360 to 640 px, the title gets its own row.
Below it, the publication status and time wrap beside the button, with the version phrase and
the time each kept together. The button is outlined while the current tab has edits to save or a Save is sending.
The tabs are **Structure**, **Device home page**, **Preview** and **Customer menu**.
They keep their names on one line and scroll when they run out of room.
On Preview, the heading offers **Publish later** and **Publish now** when each action is available.
At phone width the two buttons share the row equally. Both are disabled when changes in Preview have blockers. On the other tabs, the `--wt-color-danger` clash link opens Structure
with the **Clashes** filter selected. On Structure, it applies the filter and keeps the draft. See
`apps/dashboard/src/screens/menus-screen.heading.test.ts` and `menus-screen.heading.a11y.test.ts`
beside it.

The row action opens the patch dialog (`apps/dashboard/src/widgets/menu-patch-dialog.ts`), a wide
`wt-modal` headed "Patch version N of <menu>". Its edit step puts a search box above a tree of the
live version's items on the leading side, and the picked item's form on the other side; the two
stack where there is no room for both. The tree scrolls inside its own box, at most twelve
`--wt-tap-min` rows tall, with `--wt-space-1` of room around its rows for their focus ring, so an
item picked low in it stays in view beside its form. Picking an item also scrolls the dialog to
the form where that is needed, as it is when the two stack on a short screen; focus stays on the
item picked. A variant link on a dish's form goes with that form, so following one moves focus to
the variant form's heading. Each variant link is followed by its price, as putting the patch live would
leave it, in `--wt-color-text-muted`, wrapping under the link where there
is no room. Until an item is picked, the form's place reads "Pick an
item to patch." In the tree, an item with a change carries a dot in `--wt-color-primary`, and an
item with a field to correct a "!" in `--wt-color-danger`; each mark has words for a screen reader.
A section's customer-facing name in a language that every included folder showing it fixes is drawn
disabled, with "The included folder sets this name." under it in `--wt-color-text-muted` at
`--wt-font-size-sm`. That line is hidden from a screen reader, which reads the same words as the
field's description.
The fields of a dish, variant or extra end with a native checkbox, "Use the product's current allergens and
diets". A dish's covers its variants and, when it has some, says "variants included"; while it is
ticked, a variant's own is drawn ticked and disabled, with "Corrected with the dish." under it.
The footer holds Close and "Review N changes", N counting each edited field, including one whose
value fails its check. Following Forms, a field's own error, the tree's "!" and the bottom sentence
appear only once Review has been pressed. That press stays on the item shown if one of its fields
fails its check, otherwise opens the first item, in the order edited, with a field that fails, and
focuses the first field marked on the item's form. A refusal placed under a field keeps its change staged and Review enabled, and
its sentence goes when that field changes, its language is removed or fixed by an included folder, or the patch is sent again. The review step lists each change as "<item>:
<field> <old> → <new>" under "Check the changes before putting them live". A ticked checkbox gives
"Allergens" and "Dietary info" lines, or "<item>: Allergens and diets: no change"; allergens the
product has not had reviewed are named even where they stay so. A dish with variants reads "<item>,
variants included", and a variant has lines of its own only where its result differs. Under the list a
`fieldset`, "Correct these scheduled versions too", has one checkbox for each scheduled version that
differs for a ticked item, with its date and those items, ticked while it holds the old value for all
of them. An item has its lines under the date and items, worded as in the list, saying what the
correction replaces, when a copy there that differs does not hold the old value, or is of a variant
the live version lacks that takes other values than its dish. A person's tick is for that version
alone, and does not carry over to an item ticked later whose copy there does not hold
the old value. Then come the notes, with "Keep editing" and "Put live now" in the footer. A "went live" or "no longer fits" refusal, or a newer live
version arriving while changes are staged or a field needs correcting, adds a secondary "Reload" to
either step's footer, with the refusal's sentence above the buttons. While a ticked checkbox is under
review, a change to the allergens or diets of any product the live or scheduled versions hold, or to
which scheduled versions differ or when they go live, leaves the review as it is and says so the same
way, with "Reload". While that sentence shows on the review step, "Put live now" is secondary and
disabled, and "Reload" is primary (owner, 2026-11-25).

Each **Choose a price** link in Preview opens Structure with **Clashes** selected, including in a
new tab. An address ending in `/filter/clashes` applies the filter once after the table loads.
The link's filter is temporary. Leaving the filtered Structure view restores the previous price
choice. Changing or clearing the price filter removes the address segment and remembers your choice.

Preview keeps publication notices and the links to menus that include this one directly below
the editor heading. Put the Changes pane on the left and the proposed menu on the right. Below
800 px, **Changes** (with a count when there are changes) and **Menu** switch between the same
panes, which scroll with the page. Scheduled versions go below the panes.

Put **Fix before publishing** in one card at the top of the left column, and above the view selector
on phones. Show one row per price clash or set menu with problems. Give each price and its source
and link to where you can fix it. Leave **Publish now** and **Publish later** visible and disabled
when changes in Preview have blockers. Show each warning category as a compact disclosure with
an amber dot and a trailing chevron. Show the warning details in full when you ask the manager
to confirm publishing or scheduling.

In **Unpublished changes**, list each change under its group heading. Added and removed items carry their section path. A variant price change names the
dish and size and shows both amounts. Say when a price is set here or cleared if the amount stays the
same. Put the source of a shared change and any other menus it affects on their own muted line.

Link the item's name to its proposed row. Expand its ancestors, scroll it into view and mark it
with a wash across its cell and `aria-current`. Keep keyboard focus on the link on desktop. On a phone, switch to Menu and
focus the row. Removed rows without a destination read as text. Set-menu names link to their
editor while the set menu exists, and Home page changes link to the Home page tab.

Draw the menu as a read-only Structure tree with prices, variant rows, set menus and 36 px photos.
Show **Price clash** in the price slot for a disputed price. For an empty photo slot, use the same
neutral fill and icon as Structure. Keep the content language picker (including **Internal names**)
and **Expand all** above the tree. Draw the actual translation's language tag and name a missing
requested language beside its fallback. A replacement preview resets the tree's expansion and
highlight. Changing the content language makes no request.

Widget checks: `apps/dashboard/src/widgets/menu-preview-tree.test.ts` and
`menu-preview-navigation.test.ts` beside it; publication and accessibility checks remain beside
them. Screen freshness checks in `apps/dashboard/src/screens/menus-screen.test.ts` keep the
displayed snapshot and publish hash together. A failed refresh retires warning confirmation and
publish controls, drops the blockers card and keeps the known publication facts and existing
refresh error. Recovery supplies the current blockers. After a stale-hash refusal,
hide the old document while reading its replacement. Changing the dashboard interface language
rebuilds its screen, so that separate operation reads the preview again.

If a tab has an Add action, put it in the `actions` slot for the selected tab. This
places the action at the end of the tab row, outside the tab list's accessibility role, and keeps it
there on the tabs' line at every width: never let the row wrap the action onto a line of its own
(owner, 2026-10-08, A424). The tab strip takes the rest of the row and scrolls sideways beside the
action, ending where the actions area begins. The actions area keeps its whole width up to the row
less two touch targets; actions wider than that scroll within it. A selected tab wider than the
strip shows its start: in Spanish at a 390 px window (a 310 px screen), Printers' "Agentes de
impresión" tab is cut that way beside "Añadir un agente" (the "shows the selected tab whole at
every window width except the Spanish Agents tab on a phone" case in
`apps/dashboard/src/screens/printers-screen.test.ts`). Prep stations shows its one add button,
labelled "Add" and named "Add station" to a screen reader, on Stations alone, and caps its action
area at half the row through the `tab-actions` part so its tabs keep that half whatever the font
(the "shows Add station on the Stations tab alone", "keeps half of a … px tab row for the tabs" and
"at 390 px, the Stations tab shows every tab and its add button whole" cases in
`packages/venue-service/src/dashboard/prep-stations-screen.test.ts`).
Keep actions for other tabs out of sight until their tab is selected.
Products offers **Add product** beside its heading. In Tree, the All products and category menus
also offer it. A menu's Structure tab puts its adds in the root and section row menus (the
"the Structure tree" cases in
`apps/dashboard/src/screens/menus-screen.test.ts`).

Put each list in `wt-data-table`. Use `wt-row-actions` for its kebab menu — three dots, not a
hamburger; it opens a small menu of actions for one row, not the app's whole navigation, so it
needs the icon that means "more options here," not "open navigation" (see "Icons" below) — with a
label that identifies the row, such as `Actions: Restaurant`. On a page without tabs, put Add in
a menu beside the table heading. Some lists, Menus, Staff and Units among them, instead put a text
button that creates one, such as "Add menu", in the heading's row at its trailing edge (Menus at
the owner's request, W79, 2026-10-04); Menus' button moves under the heading, still at the trailing
edge, when it does not fit. Put Edit, Delete or domain-specific actions in each row's menu. A
screen may instead offer Add as a round icon-only `wt-button` (`shape="round"` with the `plus`
icon and an `aria-label`) beside the heading — but **no screen does today**, so read this as a
permission rather than a pattern with a home.
The menu uses Popover (native where available, otherwise the bundled fallback): clicking outside or pressing Escape closes it. Clicking an action
inside it closes it too; `closesMenu` in `packages/ui/src/components/wt-row-actions.ts` decides which
clicks count, judging each action before its own click listeners run, so an action that disables
itself while its request is out still closes the menu. A click on an element marked
`data-keep-open` inside the menu leaves it open — the element may be anywhere in the click's path
before the `wt-row-actions` element itself, a slotted element's own shadow root included, as a
`wt-menu-row`'s badge is; one outside the menu does not count.
The menu learns of the click only when the click reaches it, so an action's click
handler must not stop the click's propagation, or the menu stays open. Its action buttons
follow normal Tab navigation. Give each action an `icon="menu-…"` for its verb. Use the same
registered icon for links, at size `lg`. Action rows start with the icon and use normal-weight
labels, neutral hover and pressed fills, and the shared focus ring. A checked bill or counter zone
uses that same icon column for its tick. Keep the bill's label and amount layout inside the row.

**Print ▾** on a printer's or card reader's QR label
(`apps/dashboard/src/widgets/equipment-qr-label.ts`) is a `wt-row-actions` with its words in the
`trigger` slot, drawn as a primary button through `::part(trigger)`. While the code is drawn, the
printers are read or a label is sent, and when that read finds no active receipt printer, it is a
`wt-button` instead.

Put Delete last with the danger variant. Disconnect also uses danger. Keep Remove and
Disable neutral, except a card reader's **Remove…**, which is its Delete. Use `rowActionTail` to put these actions after ordinary rows and to add the
separator when both groups have rows. Use an ellipsis
when an action opens a dialog that asks for a choice, input or confirmation.

`scripts/action-menu-styles.test.ts` guards literal menu fragments, subclass callers and its named
helper list. It rejects reserved alignment-property overrides, menu-rooted item CSS, and explicit
item alignment, size and ghost attributes. It requires an icon attribute on each `wt-button` in the
fragments it scans. Check icon names, native buttons, links, dynamic values and
selectors, new detached helpers and class-only CSS during review. Rich alerts panels and forms
are outside it. A link (`<a href>`) slotted directly into the popover uses the same row styling and
keeps its navigation. One marked `aria-disabled="true"` fades and has no hover fill. A click on
it, a middle-click included, opens nothing and leaves the menu open: `wt-row-actions` cancels both
before the link's own listeners run.

The menu itself is left-aligned by default: `wt-row-actions` pins the popup's left edge under its
trigger (`align="start"`), so the menu grows rightward, and a per-row kebab at the end of a table row
opens into the margin beside the table. A menu anchored at the trailing edge of a wide surface — the
banner's account menu — passes `align="end"` instead, pinning the popup's right edge so it grows
leftward, inward over the page rather than off the screen. A per-row menu in a table inside a modal
also passes `align="end"`, since a modal has no margin beside the table.

An open menu whose size changes, as one does when help turns on and its menu rows gain their badges,
is placed again by the rule it opened with, which keeps it 8px inside the window's edges where it
fits; a closed menu is not watched. The popup is `width: max-content` within
`max-width: calc(100vw - 2 * var(--wt-space-2))` (with `fit-trigger`, its trigger's width within the
same maximum), because with an automatic width a fixed box
narrows to the room left of where it is placed, so placing it resized it and the size watcher never
settled. Measured 2026-10-18 (M3b in [2026-10-18-a582-2-dashboard-help.md](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-18-a582-2-dashboard-help.md))
at a 390px window: an automatic width stopped at a right edge of 390 instead of 382, with five
"ResizeObserver loop completed with undelivered notifications" errors, and `max-content` settled at
382 with none.

Open create and edit forms in `wt-modal`, with `wt-form-actions` in its footer. Keep validation
messages inside the modal, retain entered values after a failed save, and refresh the table after
success. Use the existing Forms contract for required markers, field errors and keyboard submission.
Only offer operations your domain supports: Delete permanently removes a department from service;
removing a product from a menu removes that offer.

### Switching off versus deleting

Something switched off but kept — an options or extras list or a user — is switched off with **Disable** (options and extras lists
are switched back on with an **Active** switch in their form), and where a screen has
an action that brings it back, that action is **Enable**. Its status reads **Active**
or **Disabled**; there is no "Enabled" status. **Delete** permanently removes a record from current use, and **Remove** for taking a row out of a list or a link off a record,
which may delete that row (Remove from this list, Remove image, a passkey). "Restore", "Add again", "Deactivate", "Reactivate" and
"Inactive" are not used for a record that is kept.

In Spanish the action is **Deshabilitar** and **Habilitar**, and the status agrees with the noun the
screen uses: **Activo** or **Deshabilitado** for a usuario;
**Activa** or **Deshabilitada** for a lista or impresora. "Desactivar", "Reactivar", "Restaurar", "Volver a añadir" and
"Inactivo" are not used for a record that is kept. A setting turned off (backups, a toggle) is not a record and keeps its own
words.

Courses and prep stations offer **Delete** on every active row, with no Status column or
Status filter. The shared dialog reads the current impact before enabling Delete. A course
clears product defaults and set-menu choices for that course. Deletion keeps course IDs already
in use and hides those courses. A station refuses deletion
while it is the default, an explicit effective KDS screen binding names it, or unfinished food
remains. A hidden inactive device does not bind; an Every-stations scope alone does not. Once deletion is
allowed, the dialog lists the settings and unsent choices that will be removed. Deleted rows
never return to these lists or become selectable again. Recorded names stay with historical
work, and adding the same name creates a different id. Station Default, Closed today/destination
and clock warnings stay because they describe current configuration. Voids and comps reasons offer Delete on every row; Delete is refused only
while the reason is the venue's last Void reason, or its last one asking for a note.

**A confirmed Delete asks with `wt-delete-dialog`.** The screen supplies the record's
`DeleteImpact` and its wording. With `DeleteDialogCopy`, the dialog shows the impact's name in
bold and lists work that ends and settings removed; with `nameInHeading` set it leaves out the
name row, and with it the `media` slot and `targetDetail`, for a heading that already names the
record. With `DeleteDialogSummaryCopy`, the screen
names the item in the heading and supplies summary text. Both forms show refusals, guidance and the
optional `irreversible` sentence, in normal weight. Put screen-owned choices in the default body slot. Set
`beforeClose` when Cancel and Escape must ask before discarding a staged choice. The Products
dialog sets `dismissible` to false while it reads the contents of a mixed selection. The shared
delete card uses `--wt-space-6` at each edge when the compact width would leave less room.

The guard in `scripts/shared-delete-dialog.test.ts` reads written modal markup in product
TypeScript files under `apps/` and `packages/`. It counts button labels of exactly `Delete` or
`Remove`, or a single template expression without nested braces containing a key ending in
`.delete`, `.remove` or `.confirm_delete`. It also counts `confirm-delete` test markers. Other
labels and confirmations without a modal, such as a two-press button, fall outside the check. Its counted exceptions include removal
buttons for attachments and drafts.

Use the full copy to show a thumbnail in the `media` slot beside the name. Give the thumbnail
empty alt text when the name already identifies it. Set `copy.targetDetail` for a muted line under
the name, such as the number of places that use a photo. The row starts with the name when you
leave the slot empty.

When a known refusal prevents deletion, keep Delete visible and disabled, unless `copy.refused`
answers (below). Put the reason in the
impact, or set `confirmDisabled` and use the body for the reason and links. An existing Close-only
dialog can set `closeOnly` and put its explanation in `blocked-detail`. When it switches to that
state, focus moves to Close as soon as the button is available. The optional `copy.refused(impact)`
is asked while the impact has refusals; when it returns `{ heading, lines }`, the dialog shows that
heading and the lines as paragraphs instead of the refusal list, and its buttons are Cancel and a
`primary` button labelled `copy.retry` that sends `wt-delete-retry`, with no Delete. When it returns
nothing, the refusal list and the disabled Delete stay. When a change to the impact removes the
button that has focus, such as Try again or Delete, focus moves to Cancel while the dialog can be
dismissed.

Delete is `secondary` and disabled with a null `impact`, during `loading`, with a set `readError`,
with any refusal in the impact or when the screen sets `confirmDisabled`. Otherwise it is `danger` and enabled. While its own delete is sent (`submitting`) it stays `danger`, disabled and busy, and
Cancel and Escape do nothing. The screen owns the requests: it sets `submitting` inside its
`wt-delete-confirm` listener, reads again on `wt-delete-retry`, and closes the dialog itself after a
delete succeeds. A failed read goes in `readError` and a refused delete in `actionError`, which
alone leaves Delete usable. Set `copy.secondary` to offer a secondary choice and handle it with
`wt-delete-secondary`. Set the label when the choice applies. If the choice depends on the impact,
wait for that read before setting it. Retry takes that slot after a failed read. Set
`submittingSecondary` while sending the secondary action. Either submission disables both choices
and dismissal. The button sending the request shows the spinner. The Themes card builds its impact
on the screen instead of reading it;
see "Appearance (venue themes)" above.

A receipt or station printer offers **Delete** and **Add**. Delete ends its waiting work and removes
its assignments, while keeping the printer's identity, name, calibration and history. Add restores
a matching retained registration with those settings; cleared assignments and ended work do not
return. A recognised printer skips naming and calibration. System-switched-off printers stay
listed with an Add-again hint. An A4 printer also offers Delete and Add: it waits under Add after
Delete or import and retains its name and print settings. Add binds it to an agent; cleared
assignments and ended jobs stay cleared.

In **Add a printer** the agents' reports of one network printer share a row, which names no agent but
as below (owner, 2026-11-25): an A4 printer's reports by host, IPP port and queue path, any other's by
host and port. An A4 report whose agent heard no queue announced joins a queue announced at its host
and port, unless some agent heard its own queue announced. An A4 printer is added through the agent the row stands for: one that can add it, then this
box's agent if it is on, then another that is on, then the lowest id (`foundPrinters`,
`apps/dashboard/src/screens/discovered-printers.ts`). Once added it is left out while the agent it
prints through reports it, unless another agent can print to it: that row offers **Use this agent**
and names the agent. An A4 printer just added through the main box shows **Added through the main
box** without an action until you close Add a printer. A USB or Bluetooth printer keeps a row for
each agent, naming the agent that found it. A row's action carries the printer's name in its
accessible name.

A device offers **Delete** and **Add**, with no Status column or filter. Delete ends sign-ins,
releases held equipment and ends its request to come back, while retaining its identity, proof,
profile and local settings. Its existing browser can ask to join under that identity, then a manager
accepts it through **Add a device**. A retired profile needs a replacement. Ended sign-ins stay ended;
free portable equipment may be taken again from its saved choices. A browser without the retained
proof joins as a new device.

A card reader offers **Remove…** (red, last in its row menu) and **Add**, with no Disable/Enable or
status filter (owner, 2026-12-05, A1854). Connection, Unavailable and Unpaired status stay visible.
Remove is refused while a payment is in progress; it removes device/profile choices and the holder
while retaining name, slip setting and history. Where the provider can unpair a paired reader and
is connected, Remove also takes it out of the provider account. Provider-verified Add restores a
matching registration that Remove left at the provider, with assignments still cleared. The
recognised Add row shows the saved name and serial, and says that adding it brings back its name
and slip setting, instead of an editable name. Add does
not restore a removed row marked as unpaired; fresh provider references create new ids.

A Remove refused `reader.provider_disconnected` re-reads its impact and explains that the
registration stays at the provider. A provider call that fails leaves the reader listed and
switched off (Unavailable), and the dialog says "{provider} didn't confirm the removal, so {name}
is switched off." While a Remove is at the provider, another Remove, a change of its profiles or an
adoption of it is refused `reader.unpair_in_progress`; an adoption that a removal at the provider
overlapped, even one that failed, is refused `reader.removed_while_adding`. Removing a reader's row menu sends focus to the Payments heading.

Products and variants offer **Delete** in their row menus. In the Products toolbar you can delete
any selection of products and categories. The window names one selected item and shows counts for
multiple items. Choose whether to move the remaining contents to the surviving parent categories
or delete them too. Directly selected products go with either choice.

Print agents offer **Delete** in the row menu and keep only active agents in the main list, with
no lifecycle status column/filter. The shared Delete confirmation explains that printers reached only
through this agent cannot print until it returns, and queued work may resume then. **Add an agent**
offers retained trusted agents by saved name, including this box's agent, before the fresh-pairing
steps. Fresh pairing creates a new identity and its A4 printers need rediscovery; self-enrolment
does not reverse Delete.

### Product availability and deletion

Use the **Available** switch in a Products row to put that product or variant on or off sale.
The change applies to every menu using it. Switching a product leaves its variants' own choices
in place. A refusal names the item above the table and restores the switch.

List starts with Name, Category, Price, Available and row actions. Tree starts with Name, Price,
Available and row actions. On desktop, the Price heading aligns with the amounts and leaves room
beside each amount for its unit. The List Category column uses a small colour marker.
On a phone, List and Tree share a full-width switch above Filters, Select, Search and Customise.
Category starts in Filters and you can show its column in Customise. Open Customise for Course,
Extras and options, Standalone, Allergens and Dietary info. Off products and variants show **Unavailable**:
a grey status badge beside their names on desktop, and plain text under their names on a phone.
A closed category counts each of its direct products once when that product or one of its active
variants is unavailable. Within a count, only the unavailable part is red.

Delete removes the product or variant from Products and keeps its past sales. Take it out of every
live or scheduled menu and publish before deleting. The refusal names the menus that still use it,
including menus where it is an extra or a Home shortcut.

In the editor, Delete on a saved variant marks it **Deleted when saved**. Choose **Keep** to
cancel the pending deletion. Use **Remove** to drop a variant you have yet to save.

Structure shows availability on the product or variant row from its own Available flag. Open
**Edit product** in the row menu to change it. Deletion removes a product from drafts and clears
deleted variants' menu prices.

### Navigation and language controls

Your selected tab belongs in the URL. `UrlStateController` reads path segments, updates them without
removing unrelated query parameters, and restores the screen on browser Back/Forward. The screen validates
identifiers against its loaded data and permissions; a URL never establishes authentication. Use
replacement history for defaults and invalid destinations, and push history for a new selection.
Keep passwords, PINs, pairing codes and unsaved form contents out of the URL. One exception: while
a new Cloud connection waits for Cloud, the **Open Cloud** link that connects it carries the box's
pairing code after the `#`. This is a link to Cloud, not the dashboard's own address (the owner's
request, 2026-11-19).

Module management tabs use `/<section>/view/<key>`. Departments always opens its list
at `/venue-operations`. A department opens at
`/venue-operations/department/<id>` in its edit dialog; its Service, Tables, Receipts and Transfers tabs add
`/view/service`, `/view/tables`, `/view/receipt` and `/view/transfers`, and a zone editor adds
`/view/zones/zone/<id>`. The list stays beneath these dialogs. Closing one returns to the list; a removed subject closes its editor.
Old top-level tab addresses are replaced with the list URL. Venue settings
(`/venue-settings`) is last in Venue setup. Its tabs are `business`, `venue` and `languages` in that order.
A tab appears only when a panel on it is visible to the session. An address naming a hidden or
retired tab opens the first visible tab. The core cards need `venue.view` to read and
`venue.configure` to edit. New products appears where the venue
charges takeaway VAT and holds the rate new products start at. The Languages card holds the default
receipt language. The Veri\*Factu module adds the AEAT certificate card, which needs `fiscal.view`
to read and `system.manage` to replace. Cancellations and discounts
(`/adjustment-reasons`) sits under Service. The dashboard preserves module-owned
`view` segments while the module validates its keys. The Menus screen (`/menus`) puts the menu's id before
the tab:
`/menus/menu/<id>/view/<key>`, with `structure`, `prices`, `home`, `preview` and `customer-menu` (`dashboardPath`,
`apps/dashboard/src/navigation.ts`). Structure adds `/section/<path>` to the current address when a
section is selected. The path joins the row's member IDs in order and encodes them as one segment.
Another tab drops that segment. Returning to Structure puts the remembered selection back in the
current address without a new history entry. Leaving a dirty Structure tab asks before discarding
its draft.

Customer menu shows **Online** and **Print** beside the style control. **Use style** stages the choice for the tab’s
Save and updates the preview. **Save as new style…** assigns the new style immediately and keeps
other edits on the tab. **Rename…**, **Make default** and **Delete…** sit beside the style picker.
The default confirmation names menus that follow the venue default. Delete names the menus using
the style when it refuses and protects the tab’s staged choice. On a wide editor, Computer fits the column beside
Settings. In the narrow editor, Computer can scroll inside the preview to show its wider layout.
When the menu is published, **Paper** in the style window uses the current Print settings and
shows a stack of sheets fitted to the preview column. On Paper, the name field stays beside
the save buttons during copy or rename while the preview stays on the current sheet. The print
action stays on the Print tab.
In Print, a wide editor shows a whole sheet on a desk beside the paper settings. Turn pages
with the buttons in the toolbar or the arrow keys while the desk has focus. On a phone, pick
**Settings** or **Preview**. The Preview view shows the sheets in a stack, and both views keep the
save bar in reach. Language, page position and **Print or save as PDF** sit above the sheets.
The preview frame prints its own pages with explicit breaks. Use the tab’s single Save for Online, Print and the
selected style. In the **Sections** card, drag a handle or press Up or Down on it to change the
print order. The first tick controls which sections print. **New page** starts an included section
on a fresh sheet. An included menu occupies one row and prints under that row's name.
**Outside sections** starts at the top and controls loose dishes and set menus together. Its
label appears only in the editor. The menu's own id identifies this row in the saved choices.

The **Layout** tiles show a diagram and a label. Two columns fills the first column before the
second and balances a short sheet. Its allergen key spans both columns. **New page** starts a new sheet in every layout. With **Side
panel** selected, a tick on each included row puts it in the narrower column. The panel uses
the style's heading colour with contrasting text, including when the rest of the sheet is white.
**Card** uses wider insets and a larger set-menu price after the courses. **Price list** shows
variant columns in the order their displayed names first appear in the selected sections. On a
later group of columns, a dish appears only if it has a price in one of those columns. A dish
first appears with its photo and description where it has its first price. Within each section,
single prices come before variant headings. Price list puts photos beside the dish name and draws
a rule beneath each row when the style asks for lines.

Set menus use **Customer menu** at `/set-menus/menu/<id>/view/customer`. The bare set address
opens its terms and dishes. The customer tab opens on paper and keeps the shared style chooser
and Save bar. It offers **Card**, **One column** and **Two columns**. The paper shows the set from
the most recent live release that offers it, with its own style and one title on each sheet.

Phone uses the narrower canvas. The language picker changes the content and
its price formatting. Search matches displayed dish and set-menu names. Top-level section links
remain visible while scrolling and underline the current section. The preview and
`apps/customer-menu` share a renderer that accepts a library logo, page, text and heading colours,
and separate System, Serif, Noto Sans or uploaded WOFF2 typefaces for headings and text. An
uploaded face previews in Phone, Computer and Paper. Save applies it to the menus using the style.
Print measures the final typeface after loading or falling back. The logo replaces the visible
menu name, which remains the heading's accessible name. **Dish names** changes the display to
capitals while preserving the published text. **Lines** mixes the menu's text and page colours to
mark dish boundaries. Choice rows in dish and set-menu details use the same divider colour.
The page colour also fills the menu's cards and fields. The heading colour
supplies the accent from which the renderer derives the section underline, set-menu border
and control colours. The page colour sets the canvas's light or dark scheme, independently of the
dashboard. A menu with no appearance or an unsupported colour or typeface uses Waitron's built-in
light palette. An unspecified heading or text typeface follows Waitron's own. The standalone app
carries the language in the address and draws without the preview frame.
Dish and set-menu names open details inside the canvas. The heading takes focus on open.
The **Menu** button restores the search, filters, scroll position and focus on the name that
opened the details. **Allergies and diets** sits beside search and opens a dialog with a
multiple-choice allergen field and a single-choice diet field. **Close** returns focus to the
trigger. When filters leave no matching dishes, the menu announces that result. Choices that declare
a selected allergen or still need review carry a mark.

An address such as `/extras/list/<id>` or `/options/list/<id>` opens that list's editor after the
page loads. Cancel, a successful save or an absent list returns to the page's base address in the
same history entry. A link between pages adds a history entry.

Use `/<section>` for dashboard destinations and `/pos/tabs/<key>` for the till's fixed primary
screens. Nested views and zones extend those paths, such as `/floor-plan/set/<set>/zone/<zone>`.
Till Schedule, Stations and Pass use `/pos/tabs/<key>/view/<destination>`, with destinations
`schedule`, `station` and `expo`. The operator Stations picker adds `/station/<id>`;
an embedded station keeps its selection local to its screen. Restore these destinations
only after login and device validation. A prep station display opens the one station screen its device
chose and cannot open operator destinations from a path. A primary key outside the device's fixed
choices returns to its home screen by replacing the current history entry.
Opening a table adds `/table/<id>/bill/<id>` to its Floor or Counter address. After sign-in, a
link opens the bill if the device can access the table and the bill is still open or placed.
After Items reopens a printed bill on this till, Back out of Pay returns to the bill selected by
the payment outcome. Back and Forward through table addresses can open the latest replacement
this till recorded since the page loaded,
while that bill is still open or placed. Otherwise, an unavailable bill returns to Floor or the
device's home in the same history entry. Changing bills replaces the address. On a phone, the
menu adds `/pane/menu` as a separate step, so Back
can return to Order for the same bill. An automatic return to Order uses the preceding step when
it already holds the same bill on Order and no edits are waiting. The table's Floor or Counter
button returns to the screen that opened it. After a reload or direct link, that button replaces
the current entry.
At a table, Pay, Split equally and the guest's share add steps under `/payment/`. Back from
the share returns to Split equally, then to Pay and the bill. Leaving Pay with an edited amount
asks whether to keep editing. The Counter Pay panel opens from the Counter screen and sits beside
the order on a wide till. Separate Counter Pay opens on its own, including on a phone and from
Find a bill.
In Table Pay and Counter Pay, Cash and Other card machine add `/payment/cash` and
`/payment/other-card`. When Cash opens its confirmation, it adds `/payment/confirm`. In these
Pay screens, **It went through** records a charge directly from `/payment/other-card`.
Back and Escape return from confirmation to the method.
Back and Escape from the method return to the screen you opened it from. From Cash they return at
once without a discard question and take nothing (owner, 2026-12-04: "neither should ask"). If
you choose Keep editing on Other card machine, your choices stay on its screen. In table Pay and in the Counter Pay panel, the
second-card question adds `/payment/second-card`. Back and Escape return to the same form with
its choices intact. **Take another** removes the question’s step before continuing the payment.
Items and its review add `/payment/items` and `/payment/items-review` in table and Counter Pay,
including when Pay sits beside the Counter order. Back and Escape take you from review to Items
with your picks still ticked, and then to Pay.
On a handheld at a table or in separate Counter Pay, the camera adds `/payment/qr` from
`/payment/pay`, `/payment/confirm` or `/payment/second-card`, including the part-paid form opened
from Find a bill. On a handheld, the camera also adds this step from Cash confirmation in the
Pay panel beside a Counter order.
Back, Escape and the camera’s Back button return to the screen beneath it with its choices intact.
A scan removes the camera’s step before sending the equipment pick.
From a table bill or Counter order, **View payments** adds `/payment/payments`, as does **Give back**
when it shows the list. **Close**, Escape or browser Back returns you to the bill or order.
**Refund** from that list adds `/payment/refund` when it opens the bill’s Refund window. Back,
Cancel and Escape return to the same list. Back with an edited amount asks whether to keep editing.
Back waits while the box records the refund. A completed refund updates the list. Back closes the
list and returns to the bill or order while it is still open.
When **Give back** opens Refund directly, it adds `/payment/refund` over the bill or Counter order.
Back, Cancel and Escape return you to that order. Back asks whether to keep an edited amount and
waits while the box records the refund.
When **Give back** shows the payments list and opens the only eligible payment’s Refund window,
Back returns to the list first. If it opens that payment’s own receipt, Back goes directly to the
bill or Counter order.
**View acknowledgment** adds `/payment/refund-acknowledgment` from that list, Pay, a guest's share, dish
review, the second-card question, **Paid** after a guest's share, **Take the next**, or a Cash
or Other card machine confirmation with its own address, once the box has sent the acknowledgment.
The full-form confirmation in separate Counter Pay adds it from `/payment/pay`.
When the acknowledgment adds a step, browser Back, Escape and the acknowledgment's **Back**
return you to the screen beneath it with your choices intact and focus on **View acknowledgment**.
While Pay is locked on **Check again**, the acknowledgment’s **Back** closes it in place.
You can still use **View payments** to read earlier acknowledgments and go Back to the list.
After a part payment at a table or in separate Counter Pay with its own address, **Paid** and
**Take the next** add `/payment/paid`. On a handheld, **Take the next** also adds this step in
the Pay panel beside a Counter order. Browser Back, Escape and the **Pay** button in Paid's top
bar return to Pay for what is still due. After an equal share, the next guest's share opens. **Next** and
**Pay the rest** remove the Paid step as they open the next form. **Back to Table** and
**Close** leave Pay.
After the final payment, the receipt takes the current payment entry and Back
skips the payment screens. Reloading a table payment address opens the bill.
At the Counter, sending an order or opening one from Waiting adds a collect step. A separate Pay
window adds the next step. Back returns to the order, then to the Counter you came from. The sent
order stays in Waiting. Closing the collection window in Find a bill returns to the search; Full invoice instead opens the receipt, and Close as deferred payment opens the pay-later window.
The [till navigation design](../superpowers/specs/2026-12-01-till-browser-back-design.md) also
covers dialogs. Draft edits leave the address alone. Menu choices belong to the
device and zone within one service-period occurrence. For example, choosing Drinks during Lunch
keeps Drinks when you return to that zone or another operator signs in on the same device. A new
occurrence expires that choice, even when its name and default menu are unchanged. Counter and
table ordering then use the server's orderable default; a null default selects no menu.

A boundary defers the grid and selected-menu change while the affected basket or draft has lines,
or a request is in flight. Availability and sending refusals still follow live offers, and price
changes retain the existing review dialog. The next empty order receives the fresh grid and
default. Menu choices use browser storage scoped by server origin, device, profile and zone, with
an in-memory fallback when storage fails. They belong in neither the path nor browser history.
Every fresh-order sign-in on a till starts at its saved starting zone. Restoring an order keeps
that order's zone and recorded prices.

Counter and table Order share one Filter beside the menu search. You can require several dietary
labels and exclude several declared allergens at once. A dish must meet every selected diet and
contain none of the excluded allergens. Gluten and Nuts offer All or their recorded kinds; an
unspecified kind matches every kind in that allergen group. While any allergen is excluded, a dish
with no declaration of its own is judged by its variants': it stays only while at least one variant
has a declaration containing none of the excluded allergens, so a dish whose allergens nobody
entered is hidden. The filter reads neither extras nor the variants of a dish that has its own
declaration, so a filtered result is not an assurance that a dish is safe to eat.

The app owns this selection. Screen and menu changes, payment, and new or parked orders retain it;
a fresh sign-in clears it. Clear all removes every selected diet and exclusion. The badge counts
each selected diet and allergen group once, regardless of how many kinds you chose. Filtering
changes the displayed offers, leaving the basket and browser history in place. Browser storage
being blocked must not stop filtering.

The production server serves app HTML for browser navigation at root dashboard paths and under `/pos/tabs`. APIs and
static assets keep their own responses; setup continues to use its existing root page.

The language controls display the names from `SUPPORTED_LOCALES` before their options load. Each app
puts `wt-language-chooser` at the trailing end of its top bar: in the setup wizard's card header,
after the logo; in the dashboard's banner only while nobody is signed in, just after the Theme
chooser with nothing following it (signed in, the languages are a dropdown in the
account menu; see "Dashboard banner"); inside More on a signed-in till or handheld. In the Floor
bottom bar's More, Language is the first row under **This device**, before Theme. The other handheld
More menu puts the language chooser in Settings, after Equipment and before Theme. A till screen with no
top bar — the sign-in and join screens, the prep station display and kiosk mode, whose shell draws no bar
— holds it at the top right, above the content. The prep station display's and kiosk mode's corner
holds an ⓘ after the Help switch and before Theme, a ghost `wt-button` named "About Waitron"
(`about.title`), drawn as the basket's ⓘ; it opens `/legal/declaration` in the shell's guide sheet, as More's About Waitron does on a till or
a handheld. The sign-in and join screens' corner starts with the same ⓘ
(`till-about-button`), which opens the declaration in a sheet of its own, since those screens are
drawn outside the shell. Setup's card header starts its controls with the same ⓘ
(`shell.about.title`), before Theme; it opens `/legal/declaration` in `setup-about-sheet`, a
`wt-modal size="full"` of its own, and Close or Escape returns focus to the ⓘ.

The Theme chooser (`wt-theme-chooser`) sits just before the language chooser in setup's card header,
the till's sign-in and join screens and the prep station display's and kiosk mode's corner, and in the
dashboard's banner while nobody is signed in (signed in, Theme is in the account menu; see
"Dashboard banner"). On a signed-in till the shell's bar has no Theme chooser: Theme, then Vibrate on button press where
the device has a touch screen and its browser supports vibration, are in the signed-in person's menu under their name, Log out is in More, and the clock actions stay under the name. On a signed-in
handheld, More holds Theme and Log out at every width, and the person's menu holds their clock
and hours actions. In the handheld More menu away from the Floor bottom bar, Theme and Vibrate on
button press end the Settings group. The Floor bottom bar's menu puts a segmented Theme control in
**This device**, followed by Vibrate on button press where the browser offers it. Log out
stays at the end of the first layer, above the "Powered by" line while a
venue logo is in use (A1096). Measured 2026-10-17 in A681's re-look of the till's person menu: as
three rows before Log out, the group pushed Log out below the visible More menu at 360×640, 360×740,
320×740 and 390×664. Measured 2026-10-17 in the real-browser look for A681: with the chooser on the
bar, at 360 px the tab strip got 148 px of the 178 px its tabs needed, and "Sala" showed as "Sa".
(Both measured before A797 slice 3, which puts Theme before Log out in the Settings group and
accepts the scroll on a short phone, and moves the chooser off a handheld's bar: build plan slice 3,
D5–D6.) A theme pick applies at once and never asks about unsaved work, unlike a language pick on
the till. The dashboard banner's lockup (`wt-waitron-lockup`) follows the choice through the theme's
tokens.

A till keeps Counter, Floor and Pass on a horizontally scrollable strip, subject to
the device and person's permissions. More shows the pending transfer count. Help, the operator and More
stay reachable while the strip scrolls. Strip controls draw keyboard outlines inside their edges.
While a venue logo is in use and has loaded, it is drawn first in the bar (`wt-venue-logo`,
`size="bar"`, alt the legal name, no fallback) while every strip control fits beside it; otherwise
the box stays in the page, out of the row and hidden, so it keeps its image and its retry. Nothing
on the strip changes size or leaves it for the logo; the strip's controls shift right by the logo's
width and the bar's gap while it shows. The bar measures again when its width, its controls, the language or the text
size change, and holds the logo steady while the zone menu is open. Accepted limit: when the logo's
address changes while it shows (a new logo, or Light/Dark switching on a theme with a dark image),
the new image is 0 px wide until it loads, so the logo leaves the row and the strip shifts back, then
forward once it loads. Cases: `apps/till/src/widgets/till-shell.counter-logo.test.ts`.

On a till, More holds Find a bill followed by Transfers where available, then My schedule, Profile when there is a profile choice,
Language, Settings, About Waitron and Log out, then, while a venue logo is in use and has not failed, a rule and
`wt-powered-by` with `login.powered_by` (A1096), last even when Testing shows. Settings holds Equipment and Zones on this device. The Stations entry appears
only under Testing on Demo or Preparation installs with the existing station permission. Live tills
keep Stations off their navigation; prep station displays retain their own fixed primary screen. Find a
bill opens the finished sales, with a strip of unpaid bills and counter orders above them and a strip of
refunds under way above that. Its Back returns to the device's home screen without replacing
the basket, and reads "Back" whatever that home is. Back from a transaction receipt
reads again every page of sales shown, with the same search, days, staff and kind. On a handheld or
a till with no counter zones, a presented counter bill opens Find a bill's collecting
dialog on what it owes, and a parked one opens the pay window, on the whole bill on a handheld
while none of it is paid and otherwise on an amount, emptying the basket when that window closes or
settles the bill. The collecting dialog offers only the ways of paying the profile allows: cash
with take-cash, card on the terminal with hand-keyed card payment, though a payment still waiting
for its answer keeps its own method; with neither it says so and offers no Collect.

A handheld's bar (A797 slice 3) holds the brand mark while it fits, Floor, then one button for each
table where the signed-in person has unsent dishes, then the person's name while it fits, the Help
switch and More, and nothing else. A table button (`bar-table` in `till-shell.ts`, built by
`barTables` in `apps/till/src/state/bar-tables.ts`) is a `role="tab"` in the bar's tab list, drawn
with the `.tab` look: the map's ✎ (`floor-unsent`) and the table's short name, its accessible name
"{table} unsent" / «{table} sin enviar» while it shows ✎. An open party gets one button however many
of its bills hold an open New order of this person's with lines; a party that is not open gets none;
a table in a zone the device does not show keeps its button. The table on screen is the selected
tab, with or without ✎, and Floor is selected when no button is. Only the selected tab is in the
Tab sequence. Left and Right select the previous or next tab, wrapping at the ends; Home selects
Floor and End selects the last table. A table left for another table
keeps its ✎ while its save is out, then until a floor read started after the save answered takes its
place, and for as long as the save has failed. Floor and the buttons start straight after the brand
mark, so Floor does not move as buttons come and go (A1122). When the buttons do not fit, Floor stays
put and only the buttons scroll sideways, in a `role="none"` box inside the tab list; an end that
hides a button fades, as `wt-tabs`'s strip does, and the selected button is scrolled clear of the
fade, or, when it is wider than the strip, scrolled to show its start, with no fade (A1121). The
fade also re-sizes when the selected button changes width; that change leaves a hand-scrolled
strip where you put it. Order
has no tab on a handheld.

Above phone width the bar fits itself, and only two things ever leave it: the brand mark first, then
the name, which moves into More with its clock actions. The brand mark (the venue's logo,
`size="bar"`, with the word "Waitron" as its fallback; the word alone with no logo) shows whenever
everything fits, and is never drawn at phone width, where the name is always in More. While the logo
has failed and the bar leaves it out at its first step, the bar steps back every
`VENUE_LOGO_RETRY_MS` so the box can ask for the image again. Every other entry is in More at every
width, in this order, the groups separated by a token-coloured rule: the name with its clock state,
the clock actions, My hours and Fix my hours, while the name is in More; Pass, Stations, Find a bill,
My schedule, Profile and Transfers, each where offered; a `role="group"` headed Settings ("Settings"
/ «Ajustes») holding Zones on this device, Equipment, the language chooser and Theme; then About
Waitron and Log out;
then, while a venue logo is in use and has not failed, `wt-powered-by` with `login.powered_by`
(A1096). With the name on the bar, its menu holds only the clock actions, My hours and Fix my hours,
and without the clock the name is drawn alone. Opening More holds its contents steady until it
closes. More opens under ☰ and, when it is taller than the room below, scrolls rather than moving up
over the bar (A1123). While items lie below what shows, its bottom `--wt-space-6` fades into its
surface colour, drawn over the items so its border and shadow stay whole; the fade goes once the last
item is reached, and follows the menu or its rows changing size as well as scrolling.
Floor, tapped after a table, opens the Floor on that table's zone when the device shows that zone
(`#floorReturnZone` in `till-app.ts`).

After a box update, while the box serves it, a till with nobody signed in and nothing open reloads by itself; otherwise the
same update bar the dashboard uses shows at the very top of the till, above the Demo or Preparation
strip and the screens. When it hides (a reset box, a refused device), what Reload waits for, and
what counts as "nothing open" are in `conventions-ui.md` → "An open page notices a box update from
one response header". Seen on
2026-10-11 on the demo stack: a till on its lock screen with nobody signed in reloaded 3.7 s after
the build changed; a signed-in till showed the bar, had not reloaded 15 s later, and came back on
the lock screen, signed out, after Reload. With the bar showing, the page itself did not scroll at
320, 390 or 1280 px wide.

At 40rem wide or less the language chooser's trigger shows the language's short code instead of
its full name, by each app's own `::part` rule (`apps/setup/src/setup-app.ts`,
`apps/dashboard/src/dashboard-app.ts`, `apps/till/src/widgets/chooser-styles.ts`); its
accessible name carries the full name either way: `Español` with the name shown, `ES Español` with
the code shown. Its menu opens downwards. The parent passes the
page's language as `active` and decides what a pick means. A signed-in operator's choice uses the
existing preference write; login, pairing and station-display choices are local UI changes.

At phone width the till's page keeps `--wt-space-2` at its edges (`apps/till/index.html`), and the
Floor, table Order, Pass, Station, Counter and Schedule screens add no side padding of
their own; Schedule also drops its card's border there. Cases:
`apps/till/src/screens/device-screens.phone-margin.test.ts`.

### Fixed device screens

You configure what a device may do through its profile. Waitron has two device types. A POS
device uses its screen size to choose a presentation, and its profile and zone selection to
decide which zones to show.

| Device and presentation | Primary screens | Home |
| --- | --- | --- |
| POS device, wide | Selected Counter and Floor zones | Named starting zone, otherwise Floor or the first selected Counter |
| POS device, narrow | Floor, Order and selected Counter zones | Named starting zone, otherwise Floor or the first selected Counter |
| Prep station display | Stations | Stations |

`isSmallScreen` in `apps/till/src/layout.ts` checks whether the screen's shorter side is under
600 px. `presentationOf` uses that result to choose the POS layout. `builtInScreensFor` in
`apps/till/src/built-in-screens.ts` provides the destinations. A wide POS device opens a table's
Order over Floor. A narrow POS device opens the Order screen. Use the open table's button on the
bar to return to it. A prep station display needs `act-as-kds` before any station, pass, pass-monitor or selection notice is
mounted. Profile screen preferences and restored URLs retain their capability checks.

A menu's Device Home Page, receipt configuration, custom themes and the floor-plan editor remain
independent. Profile writes and `/api/till` carry no authored canvas; the boot response carries the
device's `formFactor`. Configuration exports use format 17; an older export is refused as outdated,
including one with an empty canvas list. No earlier canvas settings are carried over.
Real-Chromium cases in `till-app-boot-and-counter.test.ts`, the shell suites
and `till-app-kitchen-note.test.ts` cover the fixed mounts, fallback navigation and note drafts.

On a POS device, **Choose zones for this device** lets staff choose which permitted zones
it shows and where it starts.
These choices stay with the device and profile
across operators and restarts. A display choice grants no permission.

Floor and Counter share the chooser and **More** at the bottom at every width. Below 800 CSS px,
Floor has a **Map** or **List** switch when a single room is selected. At 800 CSS px and above,
Floor has the selected room's map beside its jobs, with the zone, operator, Help and **More** in the
bottom bar. **All zones** keeps one selectable map per room alongside the combined jobs. The jobs
column scrolls independently and carries the other-zone cue on a selected room. On narrow Floor
that cue stays above the bottom bar. Collection uses green on the jobs strip, room and zone pills,
and the other-zone dot. At the station's warning time the minutes turn amber and the green pills
and dot gain an amber outline. Clearing uses dashed amber in the jobs list and zone marks, as on
the map. A till on Counter shows its venue logo above the orders when
one is set. The current counter is named in the zone chooser, which lists the shown rooms and
counters, marks the active zone and lets staff switch to **All zones**. From 800 CSS px the chooser
takes about 340 px at the start of the bar and the other buttons stay at the end. A handheld opens on its **Opens first**
zone once a choice is saved, or restores a Counter address that names a selected counter. If the
choice read fails at sign-in, Floor shows the existing notice and the app waits for a successful
read before offering Counter.

Find a bill, receipts, My hours, Hours to approve, My schedule and the signed-in kitchen drill
screens use the same two-layer **More** in their bottom bar. Their page-level Back buttons stay
with their headings. The screen behind a drill is inert. On handhelds, Find a bill shows
the operator’s table shortcuts beside More. Back from a table opened there returns to Find a bill.

**Kitchen screens** in the chooser lists the available Pass, Pass display or prep stations when
the device and profile permit them. When there is work, a green pill shows how many dishes the pass
can send out and a neutral pill shows how many sent dishes are waiting or preparing at a station.
Each opens full screen. The back button returns to the same room or counter and focuses the chooser.
The menu sheets follow the [Menu sheets](#menu-sheets) rules. In landscape, the map's drag hint
sits beside the map area when part of the plan is off-screen.

When a zone has nothing to draw, a sentence stands in for the tables: "This zone has no tables", "No table in this zone is in today's plan", or,
after a failed tables or zones read, "The tables could not be read." with Retry; while a
read is still out it draws as before. A till with no permitted zones shows an explanation, Settings
and Retry, and a handheld the same without Settings; a till whose zones read failed says the zones
could not be read instead. A
table in a zone the device does not show takes no new picks and cannot send or change its New order
there. Saving a choice that hides the open table's zone while it holds unsent dishes is refused;
other tables' unsent dishes are not checked. Live narrowing keeps the current order or payment in
place, refuses new forbidden picks and reconciles navigation when safe; while the open table's
unsent dishes hold it back, that table can still send or remove them, and the narrowing applies once
they are gone. When this device can no longer serve that table's zone (the waiting choice's `zones`
leave it out), the table cannot send or remove them either, the zones dialog refuses a save there in
the status line's words, and the narrowing applies once the person leaves the table.

### The station screen's late-send mark

A dish sent after its period ended, once the station agreed, carries "After {period} — agreed"
(`station.after_period`) in a warning chip: `--wt-color-warning` with `--wt-color-on-warning` text,
bold, the printing-problem chip's style (`.after-period`, `apps/till/src/widgets/station-queue-styles.ts`).
A dish sent after its period without asking anyone (a saved counter bill paid, a bill moved to a
table, a party finished or collected, a table split) carries "After {period}"
(`station.after_period_unasked`) in the same chip, and the ticket prints `** AFTER {PERIOD} **`. A
change between the two marks starts a new run.
On a card it is a row of its own above each run of consecutive dishes with the same mark, within
one course. The pass shows no mark. The station ticket prints the same words in
capitals between `**` above each such run. A full-width dashed divider separates that run from
the next unmarked dish within the same group and station; the next group or station heading
already separates it. Correction and MOVED slips print none.

### Identical portions share one row

An order, at a table or the counter, stores each dish as its own portion, so two identical burgers
are two lines. Screens draw identical portions in identical state as one row with a count, placed where its first member
would stand, its members in line order: the till's sent-line fallback list and the
Move dishes picker, Items in Pay (`portionGroups`, `tabLinePortionKey`,
`apps/till/src/state/portion-groups.ts`), the station screen's cards and the
pass ("2× Burger", `kitchenPortionKey`), the counter basket's retrieved order while none of it is
paid (`foldRetrievedPortions`, `apps/till/src/state/counter-portion-rows.ts`), and the dashboard's
order detail (`readBillLines`, `apps/server/src/orders-detail.ts`). Two rows stay apart when anything
the row draws or acts on
differs: the dish, its names and answers, note, course, release group, station, preparation state,
held or asked for, served or not, cancellation, prices, the extras as a set with their counts, and whatever else the
screen shows for the line, such as an allergy. Only a whole portion groups, a line of
one in a unit with no decimals; a weighed or measured line, and a line no portion is bound to,
always stand alone.

On the till, a sent row opened in place serves with Serve 1 (its first member left) and Serve {N}
(every member left); an opened row of several, which opening unfolds ([The order's sent rows](#the-orders-sent-rows-till)),
also draws one row per portion, whose Serve 1 serves that portion; Undo served in its More sheet asks how many and takes back its first that
many members; Move to station… takes every member; Change… changes every member; Move dishes picks the row's first members whole
([The dish picker](#the-dish-picker)); Discount… and Cancel… act on the row, all of it
or a count of it. On a sent row that joins served portion lines to lines with dishes left, Cancel… and
Discount… first ask which part, when both parts can be taken, "2 not served yet" (the lines left) or "1 served" (the served lines
alone, named by their own lines). A single line partly served is one line, so there Discount… takes the whole line and Cancel… the whole
line on an open bill (on a settled bill Cancel…'s count leaves the served portions out), and neither
asks which part. Fire now releases every member of the row with its extras in one group.
Finish table keeps a cancellation for each dish and groups the slips according to the station's
setting. On the station screen a tap or a move takes every member, and the pass only draws the rows. These lists keep
one row per portion: the counter basket
once any of its order is paid (`foldRetrievedPortions`); and MOVED slips, which lay out each line
alone (`printMovedSlips`, `apps/server/src/kitchen-ticket-moves.ts`).

### The order's new rows (till)

On a table's order, a dish not yet sent is one compact row (`apps/till/src/widgets/draft-row.ts`,
drawn by `till-basket` with `compactRows`, which the table order screen and the Counter set): a grip at the
left (`column-grip`, `lg`, in `--wt-color-text-muted`, in a column `--wt-space-6` + `--wt-space-1` wide,
hidden from assistive technology and not focusable; none while the order is locked, and not drawn
while the basket is under 315px wide, as on a phone that narrow (a 320px phone keeps its grip, and so does
the order column beside the menu, 400–420px wide); a row moves there through **Move**), then one button
holding the quantity (`lg`,
bold), the name (`lg`, medium), a muted `sm` second line of extras, each option's answer without its
question (“Medium”), and the note, and the price (`md`) at the right, then the split control as a
muted `chevron-down` on a row of more than one. On the second line an extra's own allergen and diet
labels follow the extra, and a line the second line wraps onto starts where its first line does.
At rest a row shows only its grip, as frame `af` 1 draws it: its selection box is a checkbox in the
grip's column, named "Select · <dish> ×<quantity> · …", hidden until it has keyboard focus. Tab
reaches it; focused, it is drawn over the grip in a `--wt-tap-min` square (24 square, radius 6, a
2px `--wt-color-border` edge, with the focus ring), and Space ticks it and starts selecting. The row
keeps no column of its own for the box, and under 315px the grip's column stays, empty, for it.
While selecting, the box is drawn in the grip's column, `--wt-space-2` in (ticked, the brand colour
with a white `check`). A pay-first table, which draws no grip, draws the box at rest in the grip's
column, `--wt-space-2` in, with the same `--wt-color-border` edge; its tap area reaches back over the
row's side margin to `--wt-tap-min` wide (under 315px, where rows reach the window's edge, over the
dish's start instead). Opened, such a row's box starts `--wt-space-1` in from the row rather than
`--wt-space-2`, so the tick, moved by the box's border alone as the quantity is, stays `--wt-space-1`
clear of both (`--draft-open-margin-start`, set on the screen's `till-basket[data-wide-tap]`).
On the Counter the row is `plain`: it draws neither the grip nor the selection box and keeps no room
for them. The quantity starts `--wt-space-3` in, aligned with the receipt-printer status when it
appears, and a vertical swipe over the row scrolls the order. The Counter also draws
its sent rows, other than a custom item's or a set menu's, as this row once its order is placed and the basket is read-only (`stage` `collect`).
The price is `draftLinePrice`
(`apps/till/src/state/draft-layout.ts`), the same per-line rule the order total adds. The row added
last is `--wt-color-surface-lifted`; on it an extra's diet badge keeps its `--wt-color-success`
border but its text reads `--wt-color-text`, since the green text measures 4.13:1 on that surface in
the light theme. A tap opens the row in place, and a second tap closes it; one row is open at a time
(`OpenDraftRow`, `apps/till/src/widgets/draft-row-open.ts`). The opened row is boxed: a 2px
`--wt-color-primary` edge, `--wt-radius-md`, on `--wt-color-surface`, inset `--wt-space-1` above and
below and `--wt-space-2` at the sides, its grip column narrowed by that side inset so the selection
box, quantity and name move only by the edge's width, while the grip reaches over the inset to keep
its full width (where the grip is not drawn, the selection box reaches over the inset instead, its
square drawn `--wt-space-1` right of its column's centre to clear the edge); on a row whose period ended, the amber `--wt-space-1` stripe is drawn inside that edge and the line keeps every opened row's inset. Its line keeps a closed row's height. On a row of more than
one, the split control keeps its full `--wt-tap-min` width and, with the price, the closed rows'
column, reaching over the box's side margin and border while its arrow stays inside; on a row of one, the price ends `--wt-space-2` in from the box's edge, as frame `g` 3
draws it. Opening a row whose box would end under the order's dock scrolls the list until the box's
lower edge sits `--wt-space-2` above the dock; a box taller than the list shows keeps its lower edge, with
Note, in view. A change of the screen's width while a row is open brings its box back the same way, once the dock has been measured again. Under its line, `--wt-space-2` in from the box's sides in `sm` text, sit the dish's
description in `--wt-color-text-muted` when it has one, then its allergens and diet labels under
bold headings, drawn by `dishFacts` (`apps/till/src/widgets/dish-facts.ts`), the same fragment the
dish information window uses, except that the row's allergen heading names the dish (“Allergens in Flan”) where the window's reads “Contains”; the window's availability switches and Add to order are not in the
box. Under them sit, wrapping, a `wt-stepper` for the count
(not on a weighed dish or a dish in a set menu; + disabled where the dish cannot be added; at 1, −
is its bin, named “Remove <dish>”, which takes the dish off as the selection foot's bin does, and
where Remove would refuse, − is disabled at 1 instead), then
**Options** and **Note**, each `--wt-tap-min` tall with a 1px `--wt-color-border` line,
`--wt-radius-md` and bold `md` text: Options opens the dish's details, and Note opens them with the
note field focused. A press on the grip that moves `SLOP_PX` drags the row at once; the grip is the
only drag. While a row is dragged (`apps/till/src/screens/draft-drag.ts`), a copy of it follows
the finger up and down inside the basket’s left and right edges, with its top normally `--wt-space-6`
lower. Over a heading, the copy sits low enough for the full heading to read above it. The copy takes no focus
(`apps/till/src/screens/draft-lift.ts`: on `--wt-color-surface` even when it is the newest dish, a `--wt-field-line-width-active` `--wt-color-primary` outline, `--wt-radius-md`, `--wt-shadow-2`, turned −1.5°, `--wt-space-1` × 2.5
in from each side, laid out at the basket's width so it shows the grip exactly when the row does,
with no selection box: the quantity follows the grip);
the row it left is a slot, a `--wt-field-line-width-active` dashed `--wt-color-border` edge with
`--wt-radius-md` and its content hidden; the course it would join sets its heading's `dropping`,
never its own course, where a drop changes nothing; the
list scrolls near its edges (`DragEdgeScroll`). On a narrow order, these edges sit just below the
sticky order bar and just above the dock. Holding the dish over the dock also scrolls the order.
While a dish is being dragged, **+ New course** appears after the last course.
It disappears on drop or cancellation. **Move** in the selection foot also offers **+ New course**.
The dashed box
(`[data-draft-new-course]`, hidden from assistive technology) is a drop target only: `menu-add` (`lg`) and
the words in bold `--wt-color-primary-text`, inside a `--wt-field-line-width-active` dashed
`--wt-color-border` edge,
`--wt-tap-min` + `--wt-space-1` tall, `--wt-radius-sm` × 2.5, its top `--wt-space-1` × 2.5 below the last row;
while a drop there would make a new course, its edge turns `--wt-color-primary` on
`--wt-color-surface-lifted`, as a lit heading does. While a row is dragged, the dock's foot gives way to `till-drag-bin` (`apps/till/src/widgets/drag-bin.ts`, hidden from assistive technology): `menu-delete` and **Remove** in bold `--wt-color-danger`, 72px tall, on `--wt-color-tab-danger-tint` inside a 2px dashed `--wt-color-danger` edge with `--wt-radius-lg`; with the row over it, it sets `hot` (solid edge and a 2px inset ring) and the lifted copy turns its outline `--wt-color-danger`, staying fully opaque so the row beneath does not show through, and sits above the bin, still aligned with the basket, its bottom `--wt-space-1` × 2.5 above the bin's top. As the finger approaches, the copy can cover the bin’s top edge and stops above the icon and **Remove** label. A drop there removes the dish, with its Undo bar, and leaves focus where it was. The selection foot's bin, Move and Send these act on the ticked rows. The selection box is
a `checkbox` named by the dish, its quantity, its guest and its second line, with each answer after
its question (“Doneness: Medium”), so rows of one dish that differ in any of those read differently.
Spec: §4 and §14.4 of `docs/superpowers/specs/2026-11-26-till-handheld-redesign-design.md`.

In New order, a course you can move has a `column-grip` in the dish grips’ leading column.
The touch area is at least `--wt-tap-min` in both directions. A fixed heading leaves the column
empty, so the titles and timing pills line up. The grip is named “Reorder {name}” in English and
“Cambiar el orden de {name}” in Spanish. Up and Down move the course and keep focus on its grip.
During a course drag, a tilted copy of the title follows the pointer. The heading leaves a dashed
box and its dishes stay visible. A dashed blue line marks the landing gap. Release to move the
course and its dishes together with their current timing, or press Escape to cancel.

**Unfolding new portions.** Tap the row's chevron to see each portion below a group row with the
dish's count and total. The group row has a raised teal chevron while open. Its portions use the
same 24 px indent and page background as sent portions. A portion opens its own Options, Note and
bin. A folded mixed group lists the count for each set of choices and sums the prices of its
portions. At a table, folding changes what you see and preserves the saved portion lines. Matching
portions group within the same course and release group when you move them back or reopen a draft.
A folded group's tick or grip acts on all its portions. At the Counter, folding identical
portions uses the existing saved-order fold and a mixed group folds on screen.

**Selecting new rows** (`apps/till/src/screens/draft-selecting.ts`, the ticks in
`apps/till/src/state/order-selection.ts`). On a table's order, Space on a new row's focused box, or a
500 ms hold on a new row's button or on an unfolded dish's own row, ticks it and starts selecting, a
hold with the finger still down; moving after that does nothing.
Not in a pay-first zone, in the set-menu Bill view, or while the order is locked, sending or running a group command. While selecting, `wt-selecting-header`
takes the top bar's place (on a till, the order column's head only), each row's box is drawn in the grip's
column, the split arrow and the last-added colour are not drawn, a ticked row is
`--wt-color-surface-lifted`, and a tap ticks or unticks instead of opening the row. Cancel, Escape
(outside a window), unticking the last row, a bill switch, a lock, a phone's Menu view and the
set-menu Bill view end it. While selecting, the course checkbox lines up above its dish checkboxes
on the left, taking the place of the course grip. It draws a bar when some dishes in that course
are ticked. It ticks the whole course,
including the rows of an unfolded dish, or clears that course if it was fully ticked. Its tap area
overlaps the heading's padding so the heading keeps its height when selection starts. The heading's words
stay where they were at rest, after the grip's column.

**The selection foot** (`renderSelectionFoot`, `apps/till/src/widgets/selection-foot.ts`) takes the
place of the quiet sentence and the foot in `[data-order-dock]` while selecting, under
the Undo bar: a `wt-foot-button-bar layout="row"` of the bin (`menu-delete`, named “Remove 3”),
**Move** and **Send these 3 now** (primary) taking the rest of the row, every count in dishes. All
three are disabled while the draft's actions are (sending, locked, a group command, a device zone
without draft actions) or the screen is busy; the bin also when nothing ticked can be removed, and
Send these when nothing ticked can be sent. The bin removes at once, with Undo, and ends selecting;
Move opens the **Move to** sheet, a `wt-step-sheet` anchored to Move (`DraftMove`,
`apps/till/src/screens/draft-move.ts`): a panel over the order column, just above Move, in a window
wider than 480 px (`--wt-menu-sheet-panel-breakpoint`), else a bottom sheet across the window, one `wt-menu-row` per place with its pill word muted at the right.
As the bills sheet does, a `--wt-color-primary` `check` stands before the course every ticked dish is
in (that button `aria-current`), and the last row, **New course**, is `--wt-color-primary-text` with a
`--wt-color-primary` `plus` in the check's column. The icon and the words stand where the bills
sheet's do, the words 10 px after the 20 px column (`checkColumnRowStyles`,
`apps/till/src/screens/check-column-rows.ts`, shared by both sheets). Choosing a place ends
selecting; dismissing the sheet keeps the ticks and hands focus back to Move. Send these fires the
ticked dishes as one group and ends selecting when they leave the draft, the ticks staying if
nothing was sent. After the bin or a send, focus goes to `#draft-title`.

### The order's sent rows (till)

Above a table's New order, the bill's sent dishes are drawn always, with no box to open
(`till-sent-orders`, `apps/till/src/widgets/sent-orders.ts`; the sections and rows come from
`sentSections`, `apps/till/src/state/sent-sections.ts`). Each fire group is a section under a
`wt-course-heading`, in firing order, then the dishes sent outside any group under one of their
own. A heading's title is its courses' names, then its state: "Fired 12 min ago", "At the pass"
when every dish still to serve waits at the pass, or "Held" while any of the group's dishes, on any
bill, still waits for Fire. A fired or at-the-pass heading carries
**Serve all**, which serves the section's released dishes still to serve; a held
heading carries **Fire**, with **Serve all** beside it when some of this bill's dishes under it are released and still to serve, and its other bills' held dishes stand under it as ordinary
rows with no price, their second line the bill's name ("Bill 2"). **Serve all**, named after its group for a screen reader as **Fire** is, is a word, not a
block: a `ghost` `wt-button`, `md` and bold, in `--wt-color-primary-text` when it can be pressed, whose 44 px tap area
spills into the heading's padding, so it adds nothing to the heading's height (a fired heading on one line is about 44 px), its word level with
the title's first line (and with **Fire**'s on a held heading), or on a line of its own, where its tap area spills into the gap above and stays clear of the title. **Fire** is outlined
(`secondary`). The time in a title ("Fired 12 min ago") is never broken at its spaces; it is broken inside a word only when the title's column beside the actions is narrower than the whole phrase.

Hold a sent group's heading and drag to rearrange it. Its title follows the finger in a tilted
copy inside the order column, at the heading’s height and in its lettering. The heading leaves a
dashed box in its place and the dishes stay visible. A dashed blue line shows the gap above the
target group, including its fire reminder, or below its dishes, depending on which half of the
heading the finger is over. A drop uses the same gap the line showed. The
heading's More menu also moves the group up or down.

The sent rows
and their headings sit on the page colour, with `--wt-space-3` below the last row; side by side,
`apps/till/src/screens/order-columns.ts` paints `till-sent-orders`
`--wt-color-bg` out to the order column's edges, while the
new dishes keep the column's `--wt-color-surface`. A row is quiet (`apps/till/src/widgets/sent-row.ts`): normal-weight muted text, the quantity
in its own column after an empty one as wide as a new row's grip, so the two kinds of row start
their quantities on one line, the name, and the price at the right, the quantity and price on the name's first line (not centred on a two-line row). Its muted second line holds the
dish's extras and note, and the row's state only when that differs from its heading's ("Held",
"At the pass", "Ready 3 min ago" in `--wt-color-warning`). A row is one dish, its served and unserved
portions together: a dish with one of three served is one row ending "1 of 3 served", whether it is
one line of 3 or three identical lines of 1 (`sentRowPortionKey`,
`apps/till/src/state/portion-groups.ts`); a served row joins the first row listed with something left of its dish; a cancelled but charged part stays a row of its own. Within
a section (`compareRows`, `apps/till/src/state/sent-sections.ts`), ready rows come first, by when
they were made ready; then the other released rows with something left, by when they were fired,
those not yet fired after them; then rows still held, in the order the bill's read lists them,
whether the section is held or fired; and last the rows with nothing left, served or cancelled but
charged, in line order. Rows with the same time go by line id.

A tap opens a sent row in place in the opened new row's box, its text in `--wt-color-text` with a
bold quantity, and a second tap closes it; one row is open at a time. After a serve the box stays
on the row that now holds what was left of it, or, once nothing is left, on a row holding its
served portions with nothing of its own to serve, and otherwise closes (`OpenSentRow`,
`apps/till/src/widgets/sent-row-open.ts`). Its quantity and name keep a closed row's place, moved
only by the box's border, and its price keeps the closed rows' right edge; for a row of one dish, its second line keeps
what the closed row shows there, the count ("1 of 3 served") included, so opening it moves
nothing. Straight under that line is one row of controls, starting under the name and with
`--wt-space-2` between them and below them: the Serve buttons, `secondary` `wt-button`s with
words in `--wt-color-primary-text`, sharing the width equally (Serve 1, and Serve {N} when more
than one is left, or one Serve for a weighed dish or one not counted in whole portions), and at
the box's right edge **More**, a `wt-row-actions` with the `kebab` icon named "More for" and the
dish, opening the till's menu sheet (`bottom-sheet`) named (`sheet-label`) by the
row's quantity and name. The sheet (`sentDishSheet`, `apps/till/src/widgets/sent-dish-sheet.ts`) starts
with the dish's facts in a `wt-dish-facts`: a caption of who sent it, when, and its station; its
count, name and price; its options, its extras with their kitchen notes, and its note; its state
with "n of m served"; and its allergens and diet labels as pills, with the allergy tag of any guest
allergic to it. Its actions follow as icon rows with a `wt-menu-row` each: Fire now, Undo served,
Change…, Discount…, Move to station…, then Cancel… in the danger tone. When Cancel… or Discount…
needs you to choose a portion, the two full-width answers take the actions' place under Back. Undo served asks how many in the how-many window when more than one whole
portion can be taken back. Change… on a held dish takes it back to New order and opens it there; on
a fired dish not started it asks "Has the kitchen started it?" in place, the same way, with Not
started yet and Started as `wt-answer-row`s under a Back named Change… (`sentChangeAsk`,
`apps/till/src/widgets/sent-change-step.ts`); on a started dish, after Started, or when the box
says the kitchen started it during the recall, the same place says the kitchen has started the
dish, as the sheet's question line, then offers The kitchen can change it while Change… is still
offered and, where Cancel… is offered, Cancel it instead… in the danger tone, as `wt-answer-row`s
under a Back named Change… (`sentChangeKitchen`); anything that hides Change… (money held on the
bill, a discount on the dish, a part cancelled) keeps the step but drops The kitchen can change it
and names Back for the dish. The kitchen
can change it opens a window holding only the dish's Change dish fields.
The dish's words, the question, a refusal and the answers share
the rows' `--wt-menu-row-padding-start` edge. A refusal is the sheet's danger message line under
the dish's words, and a question under it starts `--wt-space-4` below it, about where a row's label
would; once the box says the dish cannot go back, Cancel… takes the answers' place and Change… is no
longer offered, the question step's Back is named for the dish, and focus that was on the control
taken away moves to Cancel… once the rows take taps again, never to Fire now, where a repeated
Enter would send the dish. While Change… or Move to station… waits, that row stays busy at full
strength and keeps focus; the other rows are disabled.
Move to station… opens a `wt-step-sheet` anchored to the dish's More (`moveStationSheet`,
`apps/till/src/widgets/move-station-sheet.ts`): the stations as `wt-answer-row`s across the same sheet surface, the one making
the dish marked current with "Making it now", a Back to the dish's sheet, and one tap moves it. A row of one dish with no Serve buttons,
because a dish left is held or not released, or because it is wholly served or cancelled but
charged, shows More alone on the dish's own line, after the price and level with the name's first
line. Where the box is narrower than 330 px, as on a phone held
sideways or an upright till, the Serve buttons start under the quantity instead, so "Servir 12" keeps to one line.
Opening a row with Serve buttons whose box would end under the order's dock scrolls the list until
the box's lower edge sits `--wt-space-1` above the dock; a box too tall for that brings its last
Serve button's lower edge there instead, but never so far that the top of the dish's text (its name
and second line) goes above the top of the area the list scrolls in: where the two do not both
fit, that text stops at the area's top and the Serve buttons may sit under the dock. A row with no
Serve buttons brings its box's lower edge `--wt-space-2` above the dock instead, as an opened new
row's does; a box too tall for that scrolls no further than the top of More at the area's top, so its line
stays in view. A change of the screen's width while it is open brings it back the same
way.

A row of two or more whole portions, not weighed and not cancelled but charged, carries a muted
`chevron-down` in its end column (`unfoldArrow`, `apps/till/src/widgets/sent-row-unfold.ts`), 44 px
wide, spanning the dish's line, its icon level with the price. The arrow is a mark, not a control:
`aria-hidden`, no focus stop, and a tap on it is the row's tap. Tapping the row opens it and unfolds
it at once (owner, 2026-11-29): the row's own button carries `aria-expanded`, the arrow turns up in
`--wt-color-primary`, and the row keeps its count and price while each portion follows as a row of
one, indented `--wt-space-5`, reading its own state (Held under a Held heading too) and price, and opening on its own, an unserved
released portion with **Serve 1** for it alone. Opening a portion leaves the row unfolded; tapping
the row then opens the row's own box, still unfolded, and tapping the open row closes and folds it,
and opening any other row folds it. More never takes the arrow's
place: an opened row of several with nothing to serve says its state on the line straight under the
dish's text, with More at that line's end under the arrow (owner, 2026-11-29 15:30). More's 44 px
square is drawn centred on that line, taking no height from it. Its tap area is 44 px wide and
24 px tall (WCAG 2.2's 2.5.8 minimum), ending at the line's bottom: in Chromium on a Mac the line
is 19 px tall and More also takes the arrow box's lowest 5 px, the arrow keeping the 20 px above,
chevron included (35 px of 40 when the dish has a note line). This is a stated exception to
`--wt-tap-min`: the owner's 15:30 layout (on #4641) puts the state line straight under the name,
leaving 44 px for the arrow and More together when the dish has no note line, and the arrow keeps
its chevron so each does what it looks like; folding is also a tap anywhere else on the row
(watcher, 2026-11-29 19:41). The row's own button takes every other tap in the box from the quantity to the box's end, at least
`--wt-tap-min` tall (48 px on a Mac). The reveal brings the rows of one into view after the box, as far as the box's top allows. After **Serve 1** the box stays on the dish served,
reading Served, with More alone at its end; on a single line of several, whose dishes are told apart
only by place, it moves to the one the serve marked served. An **Undo** of that serve leaves the box open on the same dish. A serve that moves the dish into
another row closes the box, and so does folding the row. The list
remembers an unfolded row by all its portions, so it stays unfolded when a serve moves its first
portion into another row; a row is drawn unfolded only while every portion in it is one of those, so
a newly sent identical dish that joins it folds it, and a row a portion moves into never unfolds by
itself; an open row followed into such a row closes. The list forgets unfolded rows when the bill, the party or the screen's language changes:
the till rebuilds its screens on a language change (`keyed(currentLocale(), …)` in `till-app.ts`).

### The dish picker

Move dishes draws the bill's dishes through `till-portion-picker`
(`apps/till/src/widgets/portion-picker.ts`), which draws rows from the selection model
(`pickGroups` and `pickRows`, `apps/till/src/state/portion-selection.ts`) and emits `portion-picks` with the picked
line ids; the screen keeps the picks in its action draft scope, so leaving with picks or a chosen destination asks first. A
row is one dish, or [identical portions](#identical-portions-share-one-row) with their count; its
amount, extras included, is what its picked dishes take off the bill, or the whole row's while none
is picked.

- **A tick** is a native checkbox labelled with the dish's name, then each of its extras on a line
  of its own beneath, in the names the screen gives the bill's lines. A dish or extra adds its
  quantity ("Iberian ham ×0.32", "Onion ×2"), unless it is a
  single item of something counted in whole units. The − and + of a row are named by the same
  words. Ticking a row takes every member
  the floor allows; ticking a ticked row clears it. A row of several takes a − / "2 of 4" / +
  stepper once ticked, − stopping at one and + at the row's limit; a weighed or unbound line has
  the tick only.
- **A dish waiting in a held group** carries a mark beside its name: the order screen's own word,
  `table.group_held` ("Held", "En espera"), then ` · ` and its course's name when it has one, as the
  brand's text colour on `--wt-color-surface-lifted`. A dish made here has none unless an extra of it is held. A wholly cancelled dish has none, nor
  has one whose group has fired, whether or not the dish itself has a fired time yet. The rows' own read
  says which (`waitsInHeldGroup` on a bill's lines), by the rule of the order screen's `released`, and the
  till's groups read plays no part. Split a table draws it too, and there the mark moves with the panel's
  rows: firing a group or placing a held one moves its bill's revision, which the panel's timed bills read
  sees and answers with a new read of the rows. Move dishes takes its rows from the order's read, which the
  timed reads do not repeat and closing the panel does not start, so its mark stays as that read left it
  until the order is next read.
- **A blocked row** shows its tick greyed with the reason under the dish, tied to the tick by
  `aria-describedby`: "Payments keep {amount} on this bill: move fewer dishes" when one more would leave the bill's total below what it has
  received or reserved. A row holding picks keeps its tick usable so it can be cleared. The greyed box is drawn by the
  widget, because the browser's own disabled box is too faint on the light page.
- **The destinations** follow under "Move to": the party's other open bills, a part-paid one included,
  by short label in number order, then "+ New bill". Nothing is chosen at first.
- **Move** stays quiet and disabled until a dish and a destination are chosen.

The floor in the picker is the till's estimate from the bill's balance; the server's own check
decides, and its refusal closes the panel with its words. Guards: `portion-selection.test.ts`,
`portion-picker.test.ts` and `portion-picker.a11y.test.ts` (one widget, both themes), and
`till-table-order-screen.move-dishes.test.ts`; nothing checks another screen that might draw its
own dish list instead of this widget.

Split a table draws every open and presented bill of the party, in number order, through `till-split-picker`
(`apps/till/src/widgets/split-picker.ts`), which holds no picks of its own: the selection model
(`apps/till/src/state/split-selection.ts`) gives each change, the widget emits `split-picks`, and the
screen hands the selection back and keeps it in its action draft scope. Each bill's dishes are this
same `till-portion-picker`, with these additions. Here and in Move dishes, a set menu and each
dish of one have a row of their own, never a counted row, and a set menu holding dishes is marked with
their names (`table.move_dishes_includes`).

- **The whole-bill header** is a shaded row (`--wt-color-bg`, edged in `--wt-color-border`), set out so
  that its tick stays in line with its dishes' ticks: a native tick labelled with the bill's name, then `{amount} paid` when
  the bill has received money (money a card in progress has only reserved is not counted), then the
  bill's total. The tick is checked for a whole bill and indeterminate for a bill with picks. Pressing
  it makes an unticked or part-ticked bill whole and clears a whole one; a held bill's tick only clears.
  Picking every dish of a bill, a set menu's dishes counting as picked with it and a set menu that
  goes with its last dish needing no pick, makes it whole too, unless the bill
  holds this person's own unsent dishes, which
  say `table.split_own_unsent` under the header and go only with the whole bill.
- **A `whole` row** of a whole bill draws ticked with no stepper, in muted text with its tick in full
  colour, as a paler tick falls under 3:1 on the page (Departures in the A803 4c plan). A row the floor stops is not stopped, because the whole bill keeps its
  payments. Unticking a row turns the bill into picks of every other row, each up to its limit, so a
  part-paid bill's floor can leave some unticked. Where those picks would make the bill whole again,
  unticking a set menu's dish unticks the set menu too, and unticking a set menu unticks its dishes.
- **The summary** under the bills says what the leaving table takes and the staying table keeps, each
  with its amount (`table.split_takes`, `table.split_keeps`, `an empty bill` for a side with nothing).
  `table.split_nothing_to_pay` replaces the staying line when what stays owes nothing and holds its
  own money, or only paid bills stay (`leftWithNothingToPay`), or the party has no bill to draw. `table.split_new_bill_note`
  shows only while a single dish is ticked. These describe the rows on screen; the server decides.
- **A take-over row** replaces the rows of a bill someone else's unsent order holds: `{name} has an
  unsent order`, or `table.draft_taken_by`'s words for an order taken from this person, with Take over
  draft, which opens the screen's own take-over dialog. There is no bulk take-over. While such a bill
  is not ticked its tick is disabled, tied to `table.split_take_over_first` by `aria-describedby`.
  Split is quiet and disabled while a take-over is out. On the answer the bill's row goes and it keeps
  its tick and picks; a refusal goes at the foot ([Forms](#forms)), and the bill stays held unless the
  read after it shows the order gone. A refusal saying it names someone not signed in locks the till
  instead, with nothing at the foot.
- **A presented bill** goes whole or stays: `table.split_presented` under its header, its tick
  working, its rows pale and disabled with that sentence as their `aria-description`, and no picks.
- **Everything ticked.** When a press finds nothing would stay (`nothingStays`), the action row gives
  way to `table.split_nothing_stays` and its note, announced, with focus on **Move guests** (primary,
  moving the party with its guest count), **Split anyway** (secondary, disabled while a count is
  marked invalid) and Back, which goes back to the action row. Changing a tick, a read that gives
  something to stay, and a read that holds a ticked bill each go back to it too.

The hint above the bills goes for a party with no bill, as there is nothing to tick; a bill with no
dishes keeps it, as its own tick works. When a read takes away a bill holding focus, focus goes to the
bill now in its place; when none is left the picker sends `split-bills-gone` and the screen focuses the
panel's heading.

A press of Split checks in turn: a held ticked bill (nothing happens, and the button is disabled
anyway), an invalid count, then a stop a read left waiting, then Everything ticked.

**A read never takes a selected bill away silently.** A read can change a ticked bill in four ways
(`tidySplit`, whose `gone` and `changed` the screen keeps as stops for later presses):

1. **Someone else's unsent order reaches it.** It stays ticked, whole or with its picks; a selected
   bill someone else's order reaches is never dropped. Its take-over row and the foot's sentence show
   at once and Split is held. Focus on Split or the question's buttons goes to the first such bill's
   Take over draft, and focus among a bill's dishes to that bill's own. Unticking clears it, picks
   included, and its tick then cannot be set until the order is taken over or goes. When a read shows
   the order gone, its rows, tick and picks return, and its edit state has moved, so the app's
   comparison below stops the first press with `table.split_changed`.
2. **It is gone**: the read no longer lists it. It leaves the selection, and the next press sends
   nothing and says `table.split_bill_gone`, one bill per press. Listed again before that press, it
   has come back unticked, and the stop becomes `table.split_changed`.
3. **A pick is lost**: a picked dish was paid or removed, money received reached the floor, or the bill
   was presented. The pick goes, a row still there shows why, and the next press sends nothing and says
   `table.split_changed`.
4. **Picks become the whole bill**: every dish left is picked. The bill turns whole, the summary names
   it, and the next press sends nothing and says `table.split_changed`. Once whole it follows the
   whole-bill rule, so a read adds no stop of its own and the summary shows the new total. A dish
   someone sends has moved the bill's edit state, so the comparison below stops one press; a dish moved
   in with Move dishes stops nothing.

A whole bill presented or part-paid by a read stays whole and stops nothing, and an unticked bill
gaining an order gets its row and stops nothing. Behind these the app keeps, for each selected bill,
the edit state seen when it was ticked (`split-table-observe`) and, at Send, compares the selected
bills: one moved, or one with nothing recorded when ticked whose state has arrived since, sends no request and reopens the panel with `table.split_changed`; one whose state has not arrived is left to the server, unless a refusal named someone else's order on it (Forms, (b)). A
take-over from the panel and the screen's own stop replace that bill's record, so one change stops one
press.

Guards: `split-selection.test.ts` (the model alone, no widget or screen); `split-picker.test.ts` and `split-picker.a11y.test.ts` (one widget,
both themes, its listed states, not the foot); `till-table-order-screen.split-table.test.ts` and
`.split-table.unsaved.test.ts` (the screen with reads handed in as properties); and
`till-app-split-table.test.ts` (the real app against a stubbed API, not a server, which is where the
comparison at Send is checked); `till-app-split-table.snapshot.test.ts` (the rows and the party revision a
press sends come from one read) and `till-app-split-table.reads.test.ts` (the reads' time limits). Nothing checks another screen that might draw its own dish list
instead of these widgets.

### The station screen's cards

A station screen draws, in the layout's order, the columns its layout shows of the six it can draw:
Overview, Waiting + Held (`waiting`), Waiting (`waitingOnly`), Held (`held`), Preparing and Ready;
and one card per station and
group across the group's bills; dishes with no group (a counter order, a bill with no party, or
dishes moved in) make one card per station and bill (`kitchenCards`,
`apps/till/src/state/kitchen-cards.ts`). A card sits in the column of its least advanced dish, a
held dish counting as Waiting; within a column the card whose oldest fired dish was queued first
comes first, a card with no fired dish after every timed one, then the read's order of each card's
first bill, then the group's position with the no-group card first (`kitchen-cards.ts`). Its
heading holds each bill's number with any former numbers, a **Take away** mark after a takeaway
bill's number (`takeAwayMark`, `apps/till/src/widgets/take-away-mark.ts`; the pass card's heading
has it too), "Counter" before the number of a bill
with no party and no table (`isCounterOrder`), the allergy marker, each distinct place of its bills
(a bill's tables by their short names, in number order joined with "+", else the name a let-go
delivery table kept, else its label;
`cardPlaces`, `kitchen-cards.ts`; the station read's `tableShortNames`), the group's name, the course when every dish shares one, "Held, not released" when the group
is held or no dish on the card is fired ("Waiting for the pass" instead when no dish is fired and
every dish has been requested; nothing when no dish is fired and the card holds both a requested
dish and a held one), and the minutes since its oldest fired dish; under it come the whole-ticket mark (while
the heading can move something), each bill's station note and printing problem, the dishes (course
sub-heads only when the card has more than one course), and each bill's "Also on this order",
Collect and Reprint where they apply, each naming its bill's number when the card merges bills (`#card`, `apps/till/src/widgets/station-queue.ts`). Its age band
is a top border one `--wt-space-1` thick: `--wt-color-success` fresh, `--wt-color-warning` warm,
and for overdue and forgotten the whole border in `--wt-color-danger`; a forgotten card pulses
unless reduced motion is asked for (the `flash` class and the `@media` rule in
`station-queue-styles.ts`), and a card with no fired dish is dashed in `--wt-color-field-line`
(`station-queue-styles.ts`), with no band and no minutes (`station-queue.ts`).
A dish tap in "One item at a time" moves that dish; in "Whole ticket at once" it moves the card's
fired dishes at the tapped
dish's stage; the heading is a `<button>` only while the card has a fired dish not Ready, and its
tap moves the card's fired dishes at the least advanced such stage, never a dish further on
(`headingStage`, `dishesAt`, `kitchen-cards.ts`); the screen sends each dish's own advance in turn, in the order the card draws them
(`#onAdvanceDishes`, `apps/till/src/screens/till-station-screen.ts`). Each board opens with one
header row, drawn by `till-station-queue` whether or not it has cards (`.board-head`, a wrapping
flex row with a `--wt-space-3` gap): a `lead` slot the screen fills (on a station display the
station's name and today's control, or only today's control for a station drawn while unavailable,
whose notice line above the board names it; on the till's Station screen today's control, the station's
name being on its picker; nothing on the merged board), the counts line, and a secondary
**Columns** `wt-button` pushed to the row's end. After the row, a `status` slot takes the screen's
printer-down lines, then come the notices and the board. The counts line,
"5 dishes to make · 1 late" in `--wt-font-size-sm`, bold, `--wt-color-text-muted`, counts the
fired Waiting and Preparing dishes by quantity, a dish whose unit shows counting one, and the cards
with such a dish whose band is overdue or forgotten; it shows while either count is above nothing
(`thousandthsToMake`, `lateCards`, `kitchen-cards.ts`; `#header`, `station-queue.ts`). A dish at its
card's column shows no state word, a dish further on shows "Preparing" or "Ready", and a held dish on
a card with a fired dish, or on a card with none fired that holds both a requested dish and a held
one, shows "Held, not released", or "Waiting for the pass" once requested (`#stateWord`,
`station-queue.ts`).

Which cards a column holds is its own (`DRAWN`, `station-queue.ts`). `waiting`, headed Waiting on
the board and named "Waiting + Held" in Columns (`station.columns_waiting_held`), holds every card
whose least advanced dish is Waiting: first the cards with a fired dish, then, only while it holds a
card with none, the held part, then those held cards. The held part is an `h3` with `data-held-part`
reading "Held · 2", the "·" hidden from screen readers and the count in `data-held-count`
(`heldPart`, `apps/till/src/widgets/kitchen-board-parts.ts`), drawn in the column and in its tab
panel alike; a collapsed column draws neither its cards nor the part. `waitingOnly`
(`data-column="waiting-only"`, headed and named Waiting) holds only the Waiting cards with a fired
dish, and `held` (`data-column="held"`, headed and named Held) only the cards with none. On a board
with cards, a shown column is drawn even when it holds none, and a card two shown columns hold is
drawn in both.

The columns are drawn in the device's stored order. The screen reads each board's layout once,
the first time that board is drawn, with `readColumnState` (`apps/till/src/state/kitchen-columns.ts`)
under `waitron.kitchenColumns.v1.` followed by the JSON array of the server's origin, the device's
id, `"station"` and the station's id (`""` for the merged board), and never again on a refresh;
without a device id or an origin it keeps the layout in memory only (`KitchenColumnLayouts`,
`apps/till/src/state/kitchen-column-layouts.ts`). Each heading is an `h2` holding a `<button aria-expanded>` with the
column's name, its count (of cards, held cards included, 0 shown; Overview's is its rows to make) and a decorative chevron, on
`--wt-color-surface` with a 1 px `--wt-color-border` and `--wt-radius-md`; a tap sends
`toggle-column`, and the screen applies `toggleColumnCollapsed` and saves (`#onToggleColumn`). A
collapsed column draws no cards and is a strip `--wt-tap-min` wide, its heading written top to
bottom with the chevron first ("› Ready · 3"; `#heading`, `station-queue.ts`). The drawn order does
not decide a dish's state word: `#stateWord` compares the kitchen-state order (`COLUMNS`,
`station-queue.ts`). A column in the layout's `hidden` list is not drawn, and its cards still count
in the header row's counts line; every column may be hidden, and the header row and Columns stay.
Columns sends `open-columns` with its own button as `opener`, and the screen draws
`till-kitchen-columns-dialog` (`apps/till/src/widgets/kitchen-columns-dialog.ts`) for that board:
"Columns" with the board's name under it, one row per column the board draws
(`stationColumnNames`, `station-queue.ts`) in the layout's order, with ↑ and ↓ icon buttons named
"Move up Ready" and "Move down Ready" (disabled at the ends) and a Show switch. The window is a pure
view: each tap sends `column-move` or `column-show`, and the screen applies `moveColumn` or
`setColumnVisible` and saves at once (`KitchenColumnLayouts`, `kitchen-column-layouts.ts`), so it holds no
staged input, takes no draft scope and has no `*.unsaved.test.ts`; Done and Escape only close it.
The screen closes it when its board is no longer drawn or the device changes.

`STATION_COLUMNS` (`kitchen-columns.ts`) orders `overview`, `waiting`, `waitingOnly`, `held`,
`preparing` and `ready`, and hides `waitingOnly` and `held`, so a device with no stored layout draws
Overview, Waiting + Held, Preparing and Ready. The held part takes no column, so `columnsFit` counts
the combined column once, held card or not. The pass board (`till-pass-board`,
`apps/till/src/widgets/pass-board.ts`) has the same shape: `PASS_COLUMNS` orders `overview`,
`toFire`, `held`, `toFireOnly`, `inProgress` and `ready`, and hides `overview`, `held` and
`toFireOnly`; `toFire`, headed To fire and named "Held + To fire" in Columns
(`pass.columns_held_to_fire`), draws the server's To fire cards, then the same `heldPart` and the
server's held cards; `held` and `toFireOnly` draw the server's held or To fire cards alone. On the
pass board, the screen's `lead` may also hold a `--wt-color-text-muted` line naming what the pass
covers (`coversLine`, `apps/till/src/screens/till-pass-screen.ts`).

Overview is the first column by default (`STATION_COLUMNS`, `kitchen-columns.ts`), and a stored
layout without it reads with it first, shown and open (`sanitise`). Its rows come from
`overviewRows` (`apps/till/src/state/kitchen-overview.ts`) over `overviewDishes`
(`kitchen-cards.ts`): one row per prep station name across every card of the board, hidden and collapsed
columns included. A fired dish not Ready counts as making, a dish not fired as held and a Ready dish
not at all, each by `dishThousandths`, which `thousandthsToMake` also uses, so the making counts add
up to the counts line. Rows with something to make come first, then rows that are only held, each
group in the order a name first appears in the cards' order; its heading's count is `rowsToMake`,
the rows with something to make. Its body (`#overview`, `station-queue.ts`) is one `ul` on
`--wt-color-surface` with a 1 px `--wt-color-border` and `--wt-radius-md`, one row per dish: the
name, wrapped rather than cut, then the making count in bold, then, while any is held, "+2" in
`--wt-font-size-sm` and `--wt-color-text-muted`, hidden from screen readers and read as ", 2 held"
(`station.overview_held`). The column keeps `.column`'s basis and does not grow
(`.column-overview`).

A board with cards draws tabs instead of columns when `columnsFit`
(`apps/till/src/state/kitchen-board-fit.ts`) says its shown columns do not fit: an open card column
needs 16.5 times the board's text size, an open Overview its `11rem` basis, a collapsed column
`--wt-tap-min`, and each gap `--wt-space-3`. The widget measures its host in `willUpdate` before
every drawing (its width and text size, the root's text size, and the two tokens), so the first
drawing is already tabs or columns. A `ResizeObserver` asks for a drawing when the width changes; it
watches a zero-height `.width-probe` line at the top of the widget, not the host, because the
switch to tabs changes the host's height, which a watch on the host would report again in the same
frame. The tabs (`station-queue.ts`) are a `wt-segmented-control` named "Columns", one choice per
shown column in the layout's order, each "Waiting · 2", Overview's count being its rows to make. The first tab is chosen until a tap; the choice is kept while the widget is
mounted, and when the tabs are drawn with its column hidden the first shown tab becomes the choice,
so showing the column again does not bring its tab back. A heading tap that opens a collapsed
column, and so stops the columns fitting, chooses that column's tab, and moves the focus to it when
the heading held the focus. A collapsed column
keeps its tab and shows its cards when chosen, and the stored layout does not change. Under the
tabs, one `section.tab-panel` carrying the column's `data-column` holds the chosen column's cards or
Overview's list, with no heading. There Overview's list is no wider than a card column (16.5 times
`--wt-font-size-md`), so a dish's name stays near its count; at phone width (`PHONE_WIDTH`) it fills
the panel.

A tab whose column holds a late card (`lateCards`, so only Waiting and Preparing) carries
`data-late` and a `--wt-space-1` `--wt-color-danger` bar under it, outside its fill; a collapsed
column holding one carries the same bar inset across the top of its heading. An open column draws
none. While a column is late, its drawn count is hidden from screen readers and one visually hidden
span reads the count and the late words, "1, 1 late" (`#lateWords`, `station-queue.ts`): a hidden
span after the drawn count put a space before the comma in Chromium's accessible name.

### The till's late-send mark and window

An unsent dish whose period ended earlier the same business day carries "⚠ {period} ended"
(`basket.period_ended`, `periodEndedMarker` in `apps/till/src/widgets/draft-row.ts`): the "⚠" hidden
from screen readers, then the words, bold, `--wt-font-size-sm`, in `--wt-color-warning` on the
line's own background, and a `--wt-space-1` bar in `--wt-color-warning` on the line's leading edge
(`.period-ended-entry`). A dish whose station has stopped taking orders carries "⚠ {station}
closed" (`last_orders.closed`) in the same style. Colour and a symbol, never colour alone. It is a warning, not a block: it
holds neither Pay nor Send. On the counter's basket wider than a phone, a marked dish's name and
mark take the whole row and its quantity, price and buttons move to the row below, because the name
column is too narrow for the mark. A dish from a menu neither running nor ended earlier the same
business day keeps the blocked chip "Last orders have ended" (`.not-offered`).

The window is `till-late-send-dialog` (`apps/till/src/widgets/late-send-dialog.ts`), a `wt-dialog`
carrying `trackDialog()`. Its heading is "{period} has ended", or "{periods} have ended" with the
names joined by `Intl.ListFormat`; then "Check with the station before sending:" and the dishes,
one per line as `dishLine` spells them ("2× Tortilla"). The footer holds Remove them (secondary)
then Station agreed — send (primary); on a counter Park the primary reads Station agreed — save,
because a park stores the order without sending it. When Change dish adds
extras to a sent dish, the window lists the dish with its added extras ("1× Omelette + Bacon"), and
the secondary reads Don't add them, which abandons the change. For a parked order's Place,
the secondary reads Don't send them, which leaves them unsent. The window holds a choice, not staged input,
so it takes no draft scope and has no `*.unsaved.test.ts`; Escape or closing it sends nothing and
removes nothing. The app draws one at a time (`lateSendWindow` in `apps/till/src/till-app.ts`).

When Station agreed is refused for want of `venue.configure`, the manager's PIN step reuses
`till-supervisor-override-dialog` with the people from
`GET /api/service-day/authorizers`; that dialog registers its own digits with the leave coordinator.

### The notice strip (till)

`till-notice-strip` (`apps/till/src/widgets/notice-strip.ts`) shows the box's staff notices on a
signed-in till or handheld. It is app-owned, not a `wt-*` primitive. `till-shell` gives it the
`notices` slot above Counter, Floor, Order and the till's Station tab. On a narrow floor it
remains above the floor content. The shell omits it on a kiosk or a station display. `TillApp` renders that one only outside device mode, and draws its own
words-only strip above the clock-in and attendance pages (below). The update bar and the
mode line stay where they are.

- **Tones.** The strip paints each line in its tone. An error uses
  `--wt-color-notice-danger-tint` and a bold `--wt-color-danger` heading. A warning uses
  `--wt-color-notice-warning-tint` with a triangle icon. An informational notice uses
  `--wt-color-notice-info-tint` with a blue circled “i”, including severity values the till does
  not know. The strip pairs its fills with fixed notice text, hint and icon colours so venue
  branding cannot lower their contrast. The rows are at least `--wt-tap-min` tall. The PIN screen
  uses the raised surface and coloured edge for its shared lines.
- **One notice** is a plain status line, not a control; an action on it is its only button.
- **Several** make the strip's line one native `<button>` at least `--wt-tap-min` high, with
  `aria-expanded` and `aria-controls`, showing the first notice and "+N" at its trailing end. When
  the first notice has an action, the line stays a plain line and only "+N" is that button, beside
  the action, so a button never holds another. "+N" is hidden from screen readers and visually
  hidden text beside it says "N more notices" (singular for one). A tap opens a list of the other
  notices, in order, labelled "Notices", in the page's flow under the strip, so it pushes the
  screen down rather than covering the order, and it scrolls inside itself past half the screen
  height, and takes keyboard focus so it can be scrolled from the keyboard. Its focus ring, like the
  button's, is drawn inside its edges, because the strip spans the screen. While the list is open
  the toggle shows "Hide" in place of "+N", and its visually hidden text says "Hide the other
  notices"; a tap there closes it, and it closes itself when one notice or none is left.
- **Actions.** **Check the time**, drawn in place of the hint, and **Open drawer** are buttons that
  sit beside the words, never inside the sentence. One wraps below the words, still beside the icon,
  when the whole sentence and the action do not fit on one row, as on a phone.
- **The PIN screen** draws its storage notices and its waiting-for-the-time line with the same line
  (`noticeLine` and `noticeLineStyles`), each inside its own `role="status"` element: the storage
  lines with their hint, the waiting line without it, and neither with an action.
- **The clock-in and attendance pages** draw the strip above the page with `wordsOnly`: every
  notice, no action, and no hint on a clock line whose **Check the time** the box offers, as on the
  PIN screen. `TillApp` binds neither action's event there.
- **Announcing.** In both forms a visually hidden `role="status"` region holds the first notice's
  main words, so a new most-serious notice is announced whether or not the strip is a button.
- **Never in the way.** No close button, no dialog, no timer and no animation; it sends an event
  only from an action (`till-check-time`, `till-open-drawer`). With no notices it draws nothing.
  The words wrap on a phone.

Cases: `apps/till/src/widgets/notice-strip.test.ts`, its `notice-strip.a11y.test.ts`, "the notices
slot" in `apps/till/src/widgets/till-shell.test.ts`, `apps/till/src/till-app.notices.test.ts`, the
notice cases in `apps/till/src/till-app.clock.test.ts` and `apps/till/src/till-app.attendance.test.ts`,
and the toned-line cases in `apps/till/src/screens/till-lock-screen.test.ts`.

### The main-server strip (till)

`till-main-server-strip` (`apps/till/src/widgets/main-server-strip.ts`) shows on a till, handheld or
kitchen display whose server list names a spare, once the main box has not answered for 20
seconds (A947 §6.1). On the lock screen it is drawn with `panel`: it fills the screen and replaces
the sign-in, PIN pad, language and theme choosers and notice lines included, until the main box answers again, with Check again inside it while no box takes
sales. On the shell it is a strip in the waiting line's place. It is app-owned, not a `wt-*`
primitive.

- **Look.** Unlike the notice strip, the whole strip is filled with `--wt-color-danger`, its words
  in `--wt-color-on-danger`, the first line bold: the design asks for red. As a panel its buttons,
  Check again included, are drawn the other way round, filled with `--wt-color-on-danger` and
  worded in `--wt-color-danger`; a hovered one's border turns `--wt-color-danger`.
- **States.** "The main box is not answering." with a **Switch to the spare box** button while
  the spare answers and the button is allowed; the same words without the button on a kitchen
  display showing its kitchen screen or for a signed-in person without `node.manage`; "Can't reach
  the box…" with no spare-switch button when no box answers; and the refusal in place of those words
  when a press found the main box answering. Under the first line, "Last contact: 0 min ago."
  measures from the main box’s last answer, or from the first unanswered check if the main box
  has been silent since the till opened. The notice
  "If the main box answers again, the till carries on by itself." follows the buttons; neither
  shows with a refusal.
- **Announcing.** The strip is `role="alert"`; the counting line is `aria-live="off"`, so it is not
  announced at each update.
- **Before a recovery panel applies.** A compact line tells staff to check the venue's WiFi when
  no known box answers. The roster shows it at the top. The PIN step shows it in the scrollable
  notice area above the keypad so it can appear without moving the keys. Both include **Check again**.
  Enrolment, device choice, clock-in and attendance use only the compact line. If a request in
  Check your times is refused during that silence, the message appears beside **Retry read** instead.

Cases: `apps/till/src/widgets/main-server-strip.test.ts`, its `main-server-strip.a11y.test.ts`,
"main-server strip" in `apps/till/src/till-app.test.ts`, `apps/till/src/screens/till-lock-screen.test.ts`
and its `till-lock-screen.a11y.test.ts`.

### Check your times

Each question card shows the work date when it has one, the recorded or proposed times, and the
available answers. On the dashboard, the strip above **My hours** shows the question count and opens
these cards in a dialog. On the till, the cards fill the sign-in screen and **Answer later** stays in
the bottom bar.

### Box status page (dashboard)

`dashboard-box-status-screen` (`apps/dashboard/src/screens/box-status-screen.ts`, rows worked out
in `box-status-rows.ts`) is under System, before Diagnostics, for people with `system.manage`. It
reads `GET /api/box/health` every 15 seconds (passively after the first read) and the bell's own
alert list.

- **Network.** A card after the health cards and before Restart, with Wired,
  Current Wi-Fi and Saved Wi-Fi. It reads `/api/box/network` once a minute even with a live
  connection, with the first read active and later reads passive. It hides for
  `box_host.unavailable`; other failures replace its old observation with a read-failed
  notice until a successful read. When unavailable, it releases the read; reopening the page
  asks again. Its read state is separate from health and alert failures.
  Null addresses and saved names say they were not reported; disconnected connections
  say Not connected. Names are decoded as UTF-8 and rendered as text. Its guide link opens
  the page's `network` section. After a successful read, Scan Wi-Fi opens a staged-input dialog
  with a `wt-combobox` and password `wt-input` on HTTPS; HTTP shows the secure-connection refusal before collecting credentials. Unsupported security is listed but disabled.
  Join closes and clears the password on acceptance before refreshing. It warns about losing
  the page's connection, with cable/local-screen recovery when unwired. Running changes and
  unobserved acceptance hold new actions. Only a successful read begun after acceptance retires
  that local notice. Last change names the host's operation, network and outcome on reopening;
  its running-configuration outcome and the durable boot-copy outcome are worded separately.
  A read's recovery never clears an action refusal. Lost or busy requests refresh the existing network read; lost requests advise checking Last change
  before resending. The existing minute watch supplies later outcomes.
  Forget saved Wi-Fi appears only for the reported saved network. Its confirmation names
  that network, warns of connection loss and offers safe Stop before danger Forget.
  Acceptance closes the confirmation before refreshing, using the same separate running
  and boot-copy outcomes as Join.

- **Rows.** One card per part, in order: Sales, Tax agency, Continuous copy, Spare box (only while
  this box copies to a paired spare), Printers, Card readers (left out when the payments module is
  off), Clock and Disk space. Last offered upgrade appears below them after a recorded offered
  install or rollback. It shows the result and time, with no status dot. Each live row has a dot,
  the part's name in bold, a line of state, a muted line of detail, the sentence of each bell alert, and
  its actions: a Go to for the row's own screen and its alerts' screens, each once, never this page,
  and only those the person can open, then Free or Check with this device's time (below). The rows share one
  grid, so on a wide page the dots, names, words and actions each line up in a column across the
  rows, as picture 4 draws them; where the screen's own area is 600px wide or less the name sits
  above the words and the actions go under them.
- **Dots.** A `--wt-space-3` circle: `--wt-color-success` for fine, `--wt-color-warning` for needs
  attention, `--wt-color-danger` for something can't be saved or paid, with the state's words in
  visually hidden text beside it. Red is a staff notice of severity `error` (`storage.disk_full`,
  `clock.unusable`), and the Clock and Sales rows while the start waits for its time (the health
  read's `clock.waiting`); amber is any other notice and any bell alert on that row,
  whatever the alert's own severity, and the Clock row when the box's own read
  of AEAT's time is at `warning`, and the Spare box row when the spare is not following, its delay
  is unknown, or it is more than 60 seconds behind. Amber means everything still works. The legend says "red: something can't be saved or paid", not "nothing", because an
  unusable clock refuses sales while orders still save, and a waiting start takes no payment.
- **Under the rows.** A note when a staff-notice check, or the read of the records waiting to be
  sent, could not be made; a note when the bell's
  alerts could not be read (the rows still show, from the box's read); "{n} other alerts" with
  See all alerts when some alert or notice belongs to no row; and the backup-retention choice,
  its lack of immediate disk-space recovery, leaving without changes and the files to preserve.
  What fills the disk (database, backups on the box, logs, the rest of the disk) is the Disk space
  row's detail.
- **Free.** On the Disk space row, "Free {size}" with the figure the box would free, and a help-mode
  "?" that opens the guide. It is not drawn until the box's read has answered (the page draws no
  rows until then, nor until the bell's read has answered or failed). Its states follow the button rule (Forms, above): quiet and disabled
  under 500,000 bytes ("Nothing to free"), on a mirror or a fenced node (with "This box only keeps
  a read-only copy, so it can't free space here." under the row), and after a press until the box is
  read again; `primary` with `loading` while its own deletion is sent. No confirmation dialog:
  nothing it deletes is something the box cannot make again. After a press, "Freed {size}." is
  announced and every open read, the bell's too, is read again. While a backup runs, a line says
  its working files are not counted.
- **Retry now.** On the Tax agency row, before its Go to buttons, "Retry now" and a help-mode "?"
  that opens the guide's `retry-now` section. It is drawn only while the box's read carries
  `outbox`, which is `null` when the box does not send records, when its fiscal module has no
  reader for them, or when reading them failed. Its states
  follow the button rule (Forms, above): quiet and disabled while no record waits, while the row
  has no `fiscal.records_unsent` notice, while the box waits for its tax-agency certificate, and
  after a press the box answered until the box is read again; `primary` with `loading` while its
  own press is sent. While the box waits for its certificate, the bell's
  `fiscal.awaiting_certificate` alert (area `fiscal`) sits on the Tax agency row and says why; only
  when the row carries no such alert is "Nothing can be sent until the tax agency's certificate is
  installed." shown under the row's words. No confirmation. After a press, "{count} records will
  be tried again as soon as the tax agency allows the next send." (or "1 record …") is announced
  under the row's words and every open read, the bell's too, is read again; the first box read that
  shows no record waiting, or shows no `fiscal.records_unsent` notice, takes the sentence away, but
  a read whose `noticesUnavailable` is not empty does not count as showing the notice gone. "No
  record was waiting to be tried again." stays until the next press. The Tax agency row's detail is
  "Last accepted {time}" or "None accepted yet", then "Unsent since {time}" while the
  `fiscal.records_unsent` notice carries `since`, and nothing while `outbox` is `null`.
- **Check with this device's time.** On the Clock row, a `secondary` "Check with this device's
  time" button, drawn only for a person with `node.manage` and only while the box carries a
  `clock.unusable` notice. It opens a dialog headed with the same words that asks the box for its
  time. When the two differ by more than a minute, counting half the round trip, and the box runs a
  time service it can set that is not in time, it asks "The box's clock says {box}. Your device
  says {device}. Use your device's time?" with Cancel (`secondary`) and "Use this time"
  (`primary`, with `loading` while it is sent; both disabled, and the dialog not dismissible, while
  it is sent). Otherwise it shows "The box's clock says {box}. This device says {device}.", to the
  second, with, when they differ, "The box could not show that its clock is within a minute of your
  device's.", and Close alone. A
  refusal shows in the dialog's footer, worded by its
  reason, and reads every open read again. The button carries a `help-mode`
  `wt-help-tooltip` ("What this check does") that says what the check does and links to the
  guide's `box-status#clock-own-device` section, its badge hung over the button's top trailing corner
  as Free's and Retry now's are.
- **Restart the box.** At the end of the page, after everything under the rows, a section headed
  "Restart the box", drawn whether or not the box's read has answered. For a person with `system.manage` it holds a `secondary` "Restart the
  box" button with a help-mode "?" that opens the guide's `box-status#restart` section. It opens a
  dialog headed "Restart the box?" that says every till stops selling until Waitron has started
  again, with Stop (`secondary`) and Restart (`primary`, with `loading` while it is sent; both
  disabled, and the dialog not dismissible, while it is sent). A refusal shows in the dialog's
  footer, worded by its code, except `node.read_only` (a mirror), which has its own sentence. Once
  the box answers, the dialog closes and "The box is restarting. This page catches up by itself
  once it is back." is announced in the section; the first successful box read after one that
  failed since the answer, or any successful read 30 seconds or more after the answer, takes it
  away.
- **Errors.** A refused Free shows its message above the rows, and a refused Retry now under the
  Tax agency row's words; a failed box read shows the read error above the rows, never replacing a
  press's refusal.

Cases: `apps/dashboard/src/screens/box-status-screen.test.ts`, its `box-status-screen.a11y.test.ts`,
`box-status-rows.test.ts`, for Retry now `box-status-screen.retry.test.ts`,
`box-status-screen.retry.a11y.test.ts` and `box-status-rows.tax.test.ts`.

### Counter basket and payment space

A saved Counter row's × removes an unsent dish locally. On a sent dish it opens the existing
Cancel item dialog, as does the row's Cancel action; confirmation refreshes the saved basket,
or, when the cancellation settles the order, opens its receipt and clears the basket.
Discard opens a held order when its sent dishes still need cancellation. A kept charge stays payable.

When a sent Counter order offers another round, its menu adds draft dishes under **New · Not sent**.
Sent dishes stay compact under a shared `wt-course-heading` for each send time. The order number and
total appear above the shared foot. **Send** names the number of new dishes and sends them as a
separate round.
On a wide till, adding a dish beside **Paid** brings the order into that pane. If another till sends
a round while **Paid** is open, newly listed dishes use the lifted `wt-dish-pick-row` surface and
the remaining amount updates.


Keep the order visually separate from the menu, using the surface and border tokens. The basket
scrolls inside its card. Total and payment controls take the space they need below it.

Choosing a counter, or signing in with a counter as the starting zone, opens its floor. Show orders
ready to hand over above a full-width New order, then the counter’s open orders. A parked row
retrieves the order on one tap and has a separate actions menu. Sent orders expand to show their
dishes and actions. Staff choose another counter to see its orders, and open seated bills on Floor.
Back to Counter returns from the basket to the chosen counter through the draft prompt when needed.

The narrow Counter and the narrow table screen share a last-added strip in the foot of the rising
menu (`[data-menu-sheet]`), above Order. The strip must leave the final product row uncovered; side
by side, neither draws one. Adding a dish while the order is in view, including merging into an
existing line, reveals that line in the order scroller; unrelated updates preserve the scroll position. The strip's
quantity stepper is drawn only for a whole-unit dish outside a set menu, and at 1 its bin removes
the line. Its label and name open the line's dish options panel, and a held press does the same. On a narrow table screen, opening it shows Order.

An unsent Counter row, other than a custom item's or a set menu's, is the shared compact row
([The order's new rows](#the-orders-new-rows-till)), drawn plain. A tap opens it in place; there
Options and Note open the dish options panel, and a dish with no count stepper has a bin of its own.
Quantity, variant, extras and note are staged in that panel together.
An unchanged Save stays quiet and disabled; the ×, Escape and leaving keep the shared draft
protection. Sent lines are read-only. A sent, unpaid Counter dish can offer Move to station in that
panel using its separately checked movement facts. Table draft, group, course and sending controls
keep their own placement and permissions. A sent dish leaves its bill through Cancel item;
Change dish changes its details or increases its count.

On the Counter and the side-by-side table screen, the status row above the menu or selected list
shows the service and zone. Both screens show receipt-printer status when it is unknown,
unconfigured or unavailable. The printer line uses the warning colour. The narrow table screen's
rising menu shows only a closed zone. A closed department shows as its menu box's "No menu on".
The existing equipment poll supplies changes.

Park opens a small dialog for an optional name. Blank sends no label, preserving the existing
order number and retrieved-name handling; it does not create a timestamp name. Park is available
without editing the optional field. The action and list use Park and Parked orders; sending an
unpaid Counter order uses Send. Course and group Held remains distinct.

A positive-total Counter basket offers Pay beside Park. Pay opens the shared bill-payment window
with Whole bill selected. After a partial payment, its balance and Cash/Card choices stay in that
window. Reopening Pay uses the remaining balance. A placed order without an invoice uses the same
window. For an open €0.00 Counter set menu with no payments, Pay names the zone beneath the
heading and says there is nothing to pay for the set menu. **Confirm payment** finishes the order
and opens Customer document. Other zero-total Counter orders and issued-invoice collection use the
whole-order controls.
A retrieved Counter order with payments shows **Total** and **Paid** below the order, followed by
**Still to pay** if it owes money or **Overpaid** if it has an excess. The totals include edits
to the basket. Pay uses the remaining amount after the edits. **Refund** and **Keep as tip**,
where offered, appear once the order is saved. Refund opens with a payment and the excess or the
payment’s remaining amount, whichever is smaller. Entering more than the excess asks for a refund
reason. If none of the payments without a receipt can refund any of the excess, Refund opens on a
payment’s own receipt or invoice. A bill with a completed refund offers **View payments** to open its
acknowledgment and printing controls.
While taking a Counter order with a positive total, the ticket's ⋮ offers Full invoice when full
invoices are enabled. Pay also offers Full invoice instead. In practice, Approve, Decline and No answer
are offered before Card; No answer leaves recovery to a manager. Practice phones use the simulator
without selecting a hardware reader. Pay and Park use the shared medium button size; Send fills its
own row when the zone offers sending before payment.

### Shared bill payment window

**Print payment slip** appears after each confirmed payment when the device has a payment slip
printer. An earlier payer uses the Pay confirmation, or the Paid screen's link after a guest's equal share,
and the last payer uses Customer document.
Readers configured to print their own slips handle their own card payments. The till disables the
action while sending. The server queues one original for the payment. Use Print queue for copies.

At a venue with tips on, Pay on a table's whole bill with nothing received, held or printed opens
first on the guest's bill (`till-guest-bill`, `apps/till/src/widgets/guest-bill.ts`; when it shows:
`showsGuestBill`, `apps/till/src/state/guest-bill.ts`), turned to the guest: no app bar, the
guest's language chip (`choiceChip()`, opening on the receipt's language, each language named in
its own language, hidden with one language) and a quiet
**Skip ›** in the staff language (as is the failure line) on the top row, the venue's name as the receipt heads it, "Here is
your bill" (also the dialog's accessible name and the scrolling area's), the table with the date and time that Pay first
showed it, each dish under its customer-facing name, the discounts placed as the receipt places them,
and the total, with one filled foot button. The discounts and the total show only with the lines
they were read with (`guestBills`), and the total is what Pay charges, Pay's own balance: until Pay's
balance and the bill list are read at the revision of the lines shown, the total is a placeholder, and when the bill's lines
cannot be read the screen says "Request unsuccessful, please try again." in place of the total.
The guest's language pick changes only this screen, its time of day and the dialog's name included;
Pay holds it until the guest's bill goes away. A screen about money
already moving, Paid or a card being taken, is drawn instead. Skip or the foot button goes on to
Pay. The guest's bill is only Pay's first view: once Pay has shown anything else, it does not come
back while that Pay stays open (`pastGuestBill`), and a phone's device sheet that wanted to open by
itself opens when Pay shows.

Table bills open a full-screen Pay panel from the foot. To pay leads with the amount, with the bill
and tip shown separately. Whole bill starts selected. Split equally, Items and An amount are
stacked choices with a hint each and a help-mode badge linked to the payment guide. Items opens
its own panel. Its top bar goes back to Pay and names the bill with its outstanding amount. Tap a
dish row to pick all its portions. Items, Review and the remaining dishes on Paid show the saved
options and extras in muted text under the dish name. Each set menu shows its price on a row of its
own. Its dish rows show amounts for supplements and paid extras. `wt-dish-pick-row` shows a selected
portion amount beside a `wt-stepper` when more than one portion can be picked. While the box prices a new selection, the
disabled footer action keeps the previous price and the portion amount is muted. The checked
price enables **Pay for …**. Under **Paying for**, the review shows the checked rows of the new
bill. The set-menu row shows quantity and price, with its ordered dishes and empty places below it.
Covered dishes show an amount only for a supplement or paid extra. Discount rows show the deduction. While prices are unavailable, the review shows the chosen
dishes without amounts. Back returns to Items. Charge is a
large, filled action for a reader. Card takes its place, with the same icon, when a separate
machine is the device’s only card option. Otherwise Other card machine is a text action when
offered. Cash is large and is filled when it is the only permitted tender. On a phone held sideways,
the large actions sit side by side with space for the text action, leaving more room for the
stacked choices. Each choice's name keeps to one line, and its hint wraps first, then moves under
the name. Below the stacked choices, Pay offers
Full invoice instead, or shows the saved full invoice's line (`till-pay-invoice-line`), with the
receipt language under the link, or as the saved invoice box's last line, when more than one is
offered. The Items review warns when an existing receipt or full invoice will be cancelled.
Choosing every item reviews the whole
bill with its usual invoice choice. Where the box marks the bill `itemsStartAsFullInvoice`, the
Items review shows the full invoice's line with Change and Receipt instead. Receipt instead is
always offered there, because only the preview knows the items' total. The line's events are
`pay-items-choose-invoice` and `pay-items-receipt-instead`. Change opens the full invoice screen with
its save reading "Use for this payment", and the choice is held on the Pay window for one attempt,
never saved to the bill: a payment taken, a card answer that charged nothing, or Pay moving to
another bill drops it; a payment the till must send again unchanged keeps it. The Counter ticket
and table bill menus also open Full invoice. Back uses the payment draft's leave check.

After **Yes** to the own receipt question, on a device that takes orders where the box issues full
invoices, the question holds the
payer's own invoice line (`apps/till/src/widgets/pay-own-invoice.ts`), the same shared line,
starting from the bill's choice. Its events are `pay-own-choose-invoice` and
`pay-own-receipt-instead`; Receipt instead is not offered while the payment is over the
simplified-invoice limit. The choice is dropped when the answer leaves Yes or the payment is
taken, and kept for Try again after a card that charged nothing. Elsewhere Yes uses the
bill's choice and no line is shown. On a table's An amount, the **Part payment** | **Separate
receipt** choice takes the question's place: with Separate receipt chosen, Pay after the keypad
shows that line alone, in place of the bill's.

A presented bill opens the same full-screen Pay panel for its outstanding amount. The top bar
names the bill under Pay and goes back to the table. Equipment, Charge, Cash and Other card
machine use the same controls. Pay in parts and Close as deferred payment sit below the amount
when available. Other card machine opens the operation and machine fields with Back to Pay.
A payment sent with no answer opens Confirm payment with the original tender locked for resend.

On a table, Split equally opens its own full-screen panel (`till-split-equally`): a top bar whose
back says Pay, the muted question, a round `wt-stepper` for the guests, a `wt-share-list` of every
guest's share with the guests already paid ticked, the cent note when the shares still to pay
differ or every listed share is within a cent of the others without all being equal, and
a foot button naming the next guest and their share. Its button opens that guest's Pay: the title
"Guest n of m" over the bill's name, the amount line "Share … + tip …", and a `wt-share-list` with
the guests paid (`paid`), a card in progress (`pending`, "card in progress"), this guest (`current`)
and the rest (`due`), in place of the way tiles. The bill's payments list shows there only when the
bill holds a payment that is not one of the split's. On a phone held sideways the list and the
controls sit side by side. Pay's back, labelled Split equally, reopens the panel with the count kept
while who has paid and the amount left are unchanged; Back again shows the way tiles with Split
equally chosen. A Counter order asks for the people still to pay with − and +.

A payment's Paid screen is `till-paid-screen`, a full-screen panel: a top bar whose back names its
destination (**Pay** after part payment in a Pay window with its own address), with the title the host
gives ("Paid", or "Split equally" while a card is at the reader) over
the bill's name and what is left; a 56 px success circle holding the check icon, hidden from screen
readers, 18 px above the label; and a `wt-amount-block` with who paid as its label, what was taken
("€24.43 by card") at 30 px, and under it any change to give, in the text colour, and where the
receipt went. The circle and the amount block sit in one `role="status"` element from the start, so
a card going through changes a status already on the page. Content in the `result` slot takes the circle's and the
sentence's place, 16 px under the top bar and 12 px in from the sides, and is announced as part of
that status, not as a status of its own. Then comes whatever the host slots under it, and a foot
with the next step (primary), Back to the table (secondary) where the host names it, and Print
payment slip as the foot's link. Once the slip is queued, the link becomes the muted text "Slip
printed", which does nothing. A failed print keeps the link and shows the alert. On a phone held
sideways the tick and amount sit beside what the host slots and stay in view while it scrolls; in the foot, the next step and Back to the
table sit side by side with any refusal on its own line above them, and the slip sits in a
narrower column beside them.

After a guest of Split equally on a table pays, on a phone or a till, Pay shows the Paid screen
while guests are left: "Guest n paid" (on a phone while the guest's card is still at the reader,
titled "Split equally" and labelled "Guest n: card at the reader", with the card warning in place
of the tick and of what was taken), what the bill's record of the payment took (amount and
tip), and where the receipt went (on the bill's receipt or full invoice at the end, whichever
the bill is set for now, or the guest's own receipt sent to the receipt printer the device had when
the payment was received, not printed because that printer was switched off (naming it) or the
device had none assigned, or waiting for the card; or, when the guest's own receipt was a full
invoice, that invoice going the way it was chosen in Pay for that payment: "Own
invoice sent to" the device's receipt printer when it was switched on, not printed as an own
receipt is when it was not, "Own invoice goes to" another printer the till can name or "goes to the A4 printer",
or "Own invoice is being emailed to" its address), over any warnings and notices, 12 px in from
the sides, a small gap apart and 12 px above the share list,
with the next guest `current` and detailed "next", then Change the number of guests, a ghost button in `--wt-color-primary-text`, which opens
Split equally with the count kept. The foot's next step names the next guest and their share. A
till whose share card is left at the reader ends the split and shows Pay's form. Counter and Items
keep their window or form.

**An amount** on a table bill opens the shared full-screen panel with the centred 40 px amount
field and compact keypad from `amountEntry`. The remainder updates while you type. Below it, the
shared `wt-segmented-control` offers **Part payment** | **Separate receipt**, starting on Part
payment, with no line of help under it; it is shown only while the payment can have its own
receipt (`offersOwnReceipt`). With Separate receipt chosen, on a device that takes orders where the
box issues full invoices, Pay shows the payer's own invoice line.
**Pay** opens the tender screen for the amount you entered. **Add a tip** is on the card path.

After a confirmed **An amount** payment on a table bill with money still due, **Paid** shows what
was taken including any tip, with change on its own line. The bill box below the notices shows the
bill total, each payment's way and method with its net deduction, pending card amounts, and **Still
to pay** in bold. **Pay the rest** opens **Whole bill** for the same bill so staff can choose how to
pay. **Another amount** opens the empty amount field for the same bill. **Back to Table** leaves
the bill open. Payment slip uses the shared foot link.

Pay shows the server's checked amount and any required receipt answers. Charge starts the reader
for that amount. Cash opens the Cash screen (`widgets/cash-pay.ts`, frame `ah` 3): a `wt-top-bar`
"‹ Pay" over "Cash" and the bill's name; "To pay" in `wt-amount-block`; the Cash handed over field (`amountEntry`), marked as
frame D marks the field the keys type into (`active`, and a 2 px focus-ring outline) from the moment
Cash opens until a tile is chosen, with no ring round the keypad itself; Exact and three round amounts as `check-position="hidden"` `wt-choice-tile`s four across
(two by two in a sideways phone's figures under 360 px wide)
(`state/cash-amounts.ts`: the next multiple above the amount of each euro note, then of €50); a
lifted "Change to give" panel, 26 px bold change at the trailing edge; `till-numeric-pad`
`ascending`, `compact` as the keypad paragraph above says; and one button in `wt-foot-button-bar` reading "Took €90.00 · give €9.48" or
"Took €80.52 · no change" once the box's change is in. The screen opens with nothing chosen,
every time. A key clears the chosen tile and a tile clears the typed amount. Every figure is the
box's: the screen reads the payment with the cash chosen, at once after a tile and 150 ms after the
last key, and shows its amount and change; until then the change reads a muted "–" and the button is
quiet and disabled, and an answer for cash chosen before is dropped. Before cash is chosen, To pay
is the card figure without its tip. When To pay moves so that no tile offers the cash chosen, that
cash shows in the typed-amount display, so the change always has its cash on screen; a key then
starts a new amount. When the box finds the cash short, on the screen's read or on the press's own
check, the screen reads To pay without the cash, and `bill_pay.tendered_short` shows under the cash
chosen, and only there, with the button disabled; Cash shows no "Correct the highlighted fields to
continue." above the foot. A visually hidden `role="status"` line, always in the page, holds the
same message, so someone pressing keypad keys hears it. Any other
refusal of the read, or a read that failed without an answer, shows as the bottom message and
leaves the button enabled, reading Continue, as the Forms rule says of a request's refusal: a press
then asks the box itself and opens the confirmation, and choosing the same cash again reads it again.
Pay's notices show here too, in the cash column under the change, with a handheld's card still in
progress, the amount reserved for cards in progress, and, for items of a bill whose receipt is
printed, that paying for them cancels that receipt and reopens the bill. On a phone held sideways
the figures sit on the left, with To pay at frame D's 34 px and the change panel 4 px above and
below its words, and the Cash handed over field sits in a 170 px column left of the keypad, both
starting just under the top bar. Under 380 px tall the tiles are 44 px high, as frame D
draws them, and the change panel 12 px from its sides, so the change stays above the foot while a
message shows there. Under 370 px tall (640×360, 568×320) the keypad's half narrows to
the keys and Cash handed over moves under the change, so the four tiles fit in one row and the change
stays in view. When something still ends under the foot with compact keys (`CashFit`, above), Cash
is crowded: the tiles are 44 px high and the change panel has 4 px above and below its words, and
under 370 px tall the tiles lose the room round them, the change panel has 4 px above and below it,
the field sits straight under it, and the keys are 44 px high and 4 px apart. So at 360 px tall
every key stays above the foot with no refusal there or a refusal of one line, and so does the
short-cash message while no notice shows above the field. At 360 px tall and 740 or 640 px wide, a
refusal of two lines leaves less room than four rows of 44 px keys need. A notice such as a card
payment in progress pushes the field down. In those cases, the lowest key
row, or the short-cash message, scrolls into view above a foot that stays put. At 568×320 the field
and the lowest keys need a scroll. One
press, or Enter on a till's keyboard while the button is enabled (a held Enter takes once), checks
the payment with the box and takes it only if the box's figures equal those shown, with the Cash screen kept up
meanwhile. Other figures, from the check or a take refused `bill.allocation_changed`, take nothing
and appear on the Cash screen with the bottom message “The bill changed.” The confirmation uses
the refusal code's wording. Cash never asks about a tip (owner,
2026-12-04: "drop it. tips in waitron attract tax. tips in cash that nobody knows about don't"). The
confirmation opens only for an own-receipt question newly needed, a press after a refused or
unanswered read, or a lost answer, which offers Check again under the same submission.
In Table Pay and Counter Pay, choose any card tip on Pay. Other card machine shows the total
with the tip, the venue's machines and the optional operation number. **It went through**
records the payment, and **It was declined** returns to Pay. Ordinary Counter payments and Find a bill
still open the form for the payment details before confirmation.
For a presented order without a receipt, the form has fields for the machine name and operation
number. The foot button reads **It went through · €80.52**, using the bill's outstanding amount.
Pay in parts is available while there is a balance and no card payment has an unknown outcome.
A presented bill's Cash opens the same Cash screen at the bill's whole amount. There the till works
out the change as the cash less that amount, a short amount disables the button with
`bill_pay.tendered_short` under the cash, and the one press sends the cash with no check with the
box.
Find a bill's Cash, for a bill still owed, opens the same screen at what the bill still owes, with
"‹ Find a bill" as its Back, and works out the change and refuses short cash the same way; at €0.00
there is no Cash screen and Collect takes it at once. Cash Pay takes the right column at a
window width of at least 800 CSS px. It fills the window below that width and in short landscape
(maximum height 480 CSS px). Both share the screen's host,
`CashPayHost` in `widgets/cash-pay.ts`, and the check made at the press, `cashCheck`. The host
focuses the screen's keypad when Cash opens and, when it closes, the control that opened it; Cash
stays up, disabled, while its payment is sent. On Find a bill, a send that ends with no answer
returns to the sheet, which shows the cash sent; on a presented bill it closes the sheet, and Pay
opens it again showing the cash sent. Both draw the cash sent with `cashRows`, in a
`<dl class="figure-rows">` styled by `figureRowsStyles`, which Pay's confirmation also uses.
The Counter’s open €0.00 set menu with no payments uses **Confirm payment** in Pay.
Other zero-total Counter orders use the whole-order controls. Retained whole-payment confirmations
use their existing windows.

Whole bill asks the server for one share of the current balance. On a printed table bill, that
payment goes to the bill as printed. Split equally and An amount open Reopen bill with the original
number and Back. After confirmation, Pay opens the chosen step on the reopened bill. An amount
starts on Part payment. Full invoice instead opens the printed receipt's existing invoice action.
Items groups matching whole portions with the bill screen's grouping key and a count control;
the request carries the selected members' line ids (`ItemPick.lineId`), and Pay for items moves
them to a bill of their own; on a printed bill the server first reopens it, crediting its receipt,
and a window still open after the answer moves to the bill the screen moves to (see **A vanished
bill**). Items is shown disabled, with its reason below the choices, on a Counter order whose
receipt is issued, on a Counter order sent to the kitchen in a zone paid before preparation,
on a Counter order sent to the kitchen and then moved to a table, and on a printed table bill opened from Find
a bill. Once Pay > Items has credited a printed bill's receipt, a `role="status"` line
(`data-pay-credited`) above every step of the window repeats the screen's line. Successful table-bill reads refresh idle
item choices, retaining valid selections and tender input. A selected member that leaves is dropped,
never replaced by another portion. Idle Pay closes when its bill moves or merges away, including
its refund child. A pending card or payment/refund send keeps its window on the original bill. Unanswered
payments retain their original bill and request; reopening that bill at its destination uses the
retained confirmation.

On an open table bill, a printed bill and a Counter bill, Whole bill also offers Close as deferred
payment as a secondary action; the Pay window of a presented bill with no ticket offers it under
its whole-amount line, and Find a bill's collection window offers it beside Full invoice instead
for a bill whose guests left without paying. It is
hidden when the device profile lacks the action, the bill still holds money (a payment pending, or
received and not all given back) or owes nothing; on a Pay window it is disabled with its reason
shown until it can be used. It opens a confirmation window (`till-deferred-close-dialog`) listing
the bill, the invoice and the total above the final-close sentence, with Cancel, which returns to
the window it came from (from a Pay window, after a send that got no answer, or while the bill is
blocked or could not be read again, it reads the bill again instead; Find a bill's collection
window is always read again, after a send that got no answer only once the bill is known not to be
closed by that send),
and a primary Issue invoice and close (Close bill when the invoice is already issued).

### Final payment documents

A confirmed payment that settles the current bill opens the full-screen **Paid** panel. Use the confirmed
payment for the amount, method, tip and change. The document line shows completed delivery as
text and opens delivery controls when a document can still be sent, checked or handed over.
The foot offers the next payable bill and Back to the table, or starts a new Counter sale when
closing releases its basket. The slip link uses the payment’s own id. Back and Escape request the
original if it is still owed. When a table's Items payment confirms, **Paid** shows the
separate paid bill and the dishes and balance remaining on the source bill. A later card approval
opens the same screen while Pay still shows that payment and the paid ticket can be read. If
the ticket read fails, Pay confirms the charge and requests the owed receipt. For Items on a sent
Counter order, the shared **Paid** screen occupies the order column on a till and the page on
a phone. It names the paid order and the original, shows cash change and the cash received when
change is due, and offers **Handed over** when the waiting order can be handed over. **Next guest:
choose dishes** opens Items. **Pay the rest** opens Whole bill. The foot returns to the original
order while it has a balance, or to Counter after the rest is paid. **Counter** in the header
returns to the list. Receipt and invoice email open in dialogs
from Paid. The compact Customer document dialog opens after a settling edit
or a settlement with no confirmed payment. It follows the issued document, and a full invoice
keeps its recorded recipient.

### Departments and zones

You open one list, titled Departments and zones, with each department on a shaded row followed
by its indented zones. Setup notes appear below the name they concern. Their links open the place
where you can fix them. The columns are Name, Service and Counter payment. A dash shows where a zone
uses its department's setting. A value set on a zone appears even when it matches the department's.
A table-service row leaves Counter payment blank, except that a table-service department with a
counter-service zone shows its own value there. Each row opens its Edit dialog, and its menu stays
pinned at the end. You can drag a zone by its grip and follow the drop line to place it. Move past
the last zone to place it in the next department. With the grip focused, press Space to pick up the
zone, use the arrow keys to move it, and press Enter to drop it or Escape to cancel. Choose
**Move to department…** in the zone's menu to put it last in another department.

Beside the plan, or in its bottom sheet on a phone, you see Add tables and Add joined table
above the selected table's form and the tables list. Beside the plan the form reserves its space
even when no table is selected, so selecting or clearing a table does not move the list; that
space stays empty without a selection. In the phone sheet the list sits straight under the Add
buttons when nothing is selected, and a refusal, a failed check or a tap on a row in the list
scrolls the sheet so the table's form, or the refused field with its label, shows. There is no subtitle, selection hint or colour key. Add buttons sit
side by side where they fit and wrap otherwise.

The form holds Name, then Short name, then Seats, Shape and Moveable in one row of equal-height
boxes. Short name follows Name until it is typed, and its hint is its placeholder. Seats is the
narrower box. Shape shows the current Rectangle or Round icon in one button; pressing it
switches to the other shape. It has a visible Shape caption and no tooltip. Moveable is on for a
table that is not fixed. A joined table also has a required Made of picker below that row, offering
plain tables off the plan and in no other joined table; its required Seats takes 1 to 999. The
reserved form area scrolls when its content needs more room. Add tables uses the same Moveable
switch, on by default. Add tables shows the short names it will give on a second preview line,
reading a "+" in a name as a space, and refuses beside Prefix one the draft already holds; with custom names it
puts a Short name beside each Name, stacked under it when the dialog's column of fields is narrower than 480 px. Size and turn are set
on the plan. A refusal naming a field selects the table and shows its own sentence beside that
field.

The list names tables in number order under Name, Seats and Made of heads; an unset seat count
reads “—”. A joined table's Made of names its parts in number order, shortening a shared beginning
to “Counter 3, 4, 5”, and reads “—” when it has none. A part's reads “in {joined table}”. Only the
square button changes placement: a filled `--wt-color-primary` square means on the plan, an outlined
`--wt-color-text-muted` square means off it, and a filled `--wt-color-text-muted` square means a part
of a joined table. A part's square is marked disabled and does nothing. Pressing a placed table's
name selects it without changing placement; an unplaced name does nothing. Joined parts have muted
names and seats. The selected row uses `--wt-color-surface-lifted` with its name bold.

A bin asks “Delete {name}?” before the table leaves the draft. For a part, the question also names
its joined table. Undo restores the draft deletion until Save. A table's mark or refusal appears
under its name in `--wt-color-danger`, regardless of selection. Taking a table off remembers its
place while the editor stays open on that zone; pressing its square again restores that place.
A table without a remembered place uses the first free spot. If none exists, placement changes
nothing and says “No room on the plan.” Saving Add joined table also places the new joined table
at the first free spot in one draft change. If the plan is full, the dialog keeps your values and
shows the same message; its Save remains available. Cases: `floor-plan-tables-panel.test.ts`,
`floor-plan-add-joined-table.test.ts` and the `floor-plan-editor*.test.ts` files beside them in
`apps/dashboard/src/screens/`.

A department's menu offers Edit, Add a zone and Delete. A zone's menu offers Edit and Delete.
The list has no column picker. A department's receipt is edited on its dialog's Receipts tab, and a
zone's layouts are reached from the Floor plans page. Unassigned zones keep their Add to department action.
The sidebar returns to the bare list. An editor's deep link keeps that list underneath it;
closing the editor returns focus to its originating row menu, or Add when that row is gone.

Edit department is tabbed. Details holds name, trading name and, when the installed fiscal module
files one and the Receipts tab is offered (`venue.configure`), the invoice operation description. Details' Save writes the description through the
receipt request the Receipts tab uses, with the saved receipt and not the Receipts tab's draft,
after the department's settings; if that request is refused, the field shows the refusal and stays
unsaved while the settings stand. Service holds “Orders and payment”, with the service settings
and the zones that differ, and “Courses and stations”, with the manager's
PIN switch for sending after a period ends. Tables follows Service when the department has an active zone that takes orders at tables. Its No order yet and Quiet table fields set when the corresponding floor warnings appear. Each can be turned off. Needs clearing controls whether the till marks the table for clearing when the party leaves. These settings join the department’s shared Save. Courses keeps the venue’s course names, order, Fire now / Hold for later choice and each held course’s reminder delay. Receipts, between Tables and Transfers,
holds the department's receipt
editor, and is offered only to someone with `venue.configure`. Transfers holds the allowed
destinations and the receiving desk profile, and is offered only while two or more departments are
active. The dialog is wide whenever it offers Receipts, and standard otherwise, so changing tab
never changes its width. Its fixed heading and sticky tabs stay above the scrolling content.
Details, Service, Tables and Transfers share one draft and one Save; Receipts has its own draft.
The selected editor renders its Cancel/Save row directly into the modal footer, with its message
above the buttons. Changing tab keeps both drafts. A Save closes the dialog only when the other draft
is clean, and closing asks one question covering both. Changing tab never asks about unsaved
changes, because the screen's `navigationScopes` (`venue-departments-shell.ts`) lets an address
change between the open department's offered tabs through. The address keeps the open tab (`view` is
`service`, `tables`, `receipt` or `transfers`; Details has none); the list's “Set up the tax-agency
description” opens Details and focuses the description field once it appears, unless a tab
change, a click or edit on Details, or another department comes first; the image library's
receipt-logo link opens Receipts; and an address naming an unknown view, or a tab not offered, opens Details and replaces the address without adding a history
entry. A refusal naming a field, or an invalid Save, of the shared draft shows the first of Details,
Service, Tables and Transfers holding a marked field; a mark appearing in the receipt editor, such as a
refusal naming a field, while another tab shows brings back Receipts (`department-receipt-invalid`).
A tab shown this way replaces the address, the field takes focus, and every tab holding a marked
field is marked. A strip too wide for the dialog scrolls sideways inside it. Edit zone holds its
name and three service overrides. Each override offers an Inherit row that saves null. You can
also set the same value as the department. How orders start chooses Table service or Counter service. Counter service has a
paid-when choice and a collection-ticket choice. The zone's name and policy save in one request.
Edit department preserves the department's receipt policy.

The Receipts tab (`dashboard-department-receipt-editor`) holds receipt printing, trading-name
printing, address printing, logo, phone, email, subtitle and footer; a Receipts Save refused for
the description says to correct it on Details. Its fields stop at the form width, and the form and printed preview sit
beside each other where they fit and stack on a phone; the preview column holds an empty strut as
wide as 80 mm paper (`paperStrut`, `apps/dashboard/src/widgets/print-paper.ts`), so it keeps its
width before a preview draws. The tab does not repeat the venue's address; when the venue
has none, one sentence under the address switch says so. The logo is `dashboard-image-upload`'s
`logo` presentation: the picture on paper white, in a fixed box the size it prints on 80 mm paper
at 203 dpi (about 238 × 76 px; a smaller logo is enlarged, as printing enlarges it), which opens
the image library when clicked, with a ghost **Remove** beside it that clears only the receipt's
logo; with none, one dashed **+ Add a logo** box. Focus returns to the logo control when the
library closes and after Remove. Language headings name the languages staff may print in, with
the venue's receipt language first. A new department has no authored receipt content. When the
installed fiscal module offers a default description (`venueFields.defaults.operationDescription`;
Veri\*Factu's is “Venta en establecimiento”), a department without its own opens the Details tab's
description field filled in with the default and editable, the Departments list asks for no description, and
a sale there files the default; with no default offered, the field opens empty, the list shows
“Set up the tax-agency description”, and a sale is refused with
`department.operation_description_required`. Venue settings holds the receipt language; there is
no venue receipt page or live venue fallback for receipt decoration.

The zone editor holds only its fields: no opening hours and no floor plan. The floor-plan
editor returns to its `back` address when that is a dashboard path, else to the dashboard's home;
the Floor plans page's links set `back` to that page (`layoutPath`). Its header ends with Undo
and Redo, then Cancel beside Save, the owner's exception to Cancel on the left (A502).
A successful save lists affected bookings below the header in a status region. Each line pairs a
warning triangle with the notice text on the warning tint. The list expands to show every warning,
and the next save clears it. Warnings use each affected service's saved layout. The assigned table
in Bookings keeps its original id.

A zone's grip moves it to another live department. The row stays visible while you drag it,
and Escape cancels. Keyboard users pick up the grip with Space, choose with arrows and move
with Enter; focus returns to the grip after refresh. Pending moves block conflicting actions
for that zone while another zone remains usable.

Cancel precedes Save in the department and zone editors. They ignore close requests while a
write is pending. A later edit remains dirty against the submitted values when that write
finishes. A late name-clash refusal marks only the name it was submitted for. Reconnecting a
retained editor keeps its draft and restores its native modal.

Behavioral cases live in `packages/venue-service/src/dashboard/departments-zones-list.test.ts`,
`packages/venue-service/src/dashboard/departments-zones-drag.test.ts`,
`packages/venue-service/src/dashboard/service-edit-dialog.legacy.test.ts` and the
`department-edit-dialog` and `zone-edit-dialog` suites beside them. Permanent Delete keeps its
separate `service-delete-dialog` and `service-delete-editors` suites.

### Floor plans page

**Floor plans** (`/floor-plans`) compares each department's sets in a table with one column per
set and one row per zone. At widths below 600 px of content, each set has its own card. See
[the Floor plans layout](../superpowers/specs/2026-11-29-floor-plans-design.md#3-the-approved-look)
for the grid, chips, counts and states. The lead links to Periods for viewers and managers.
Viewers read plain counts and chips. Add set and the set menus are available to managers, who can open the editor for a zone and set, open a period
from its chip or change how orders start for a department with no table-service zones. The read
failure appears above the last available data and offers **Try now**.

**Add set** starts from the selected department. Rename… and Copy… start from the set's menu.
All three open `floor-plan-set-dialog.ts`. The Add heading names the department, and the form asks
for a name. A department with existing sets also shows **Start as a copy of**, with the current
default preselected and a hint about shared tables. The **Add set** button stays quiet until you
enter a name. Rename names the department in its heading. Rename and Copy use **Save** and follow
the draft (Forms).

**Make default…** asks for confirmation when any periods follow the default. It names which
periods move and which keep their choices. A failed confirmation shows its message inside the
dialog. When no periods follow the default, the action saves at once and a failure appears on the
page. **Delete…** lists the periods that use the set, says the tables stay and names any zones
that keep today's layout until **Update layout**. When periods use the set, **Replace with**
offers **Inherit** with the current default's name and then the department's other sets. The replacement is a confirmation
choice. Cases: the `floor-plans-screen*.test.ts`, `floor-plan-set-dialog*.test.ts` and
`floor-plan-set-delete-dialog*.test.ts` files.

### Periods page

Periods is a module-contributed page under Venue setup, beside Calendar, at `/periods`. It opens
from the menu, page search, the Year's Periods link and the Departments warning's Set up periods
link. It renders `periods-list` directly. Painters retain their inline period pencils and + New
period.

The list has an h1 and Add period. Its desktop table groups periods by department, with the
columns Period, Hours, Customer menu, Staff-only menus, Floor plan, Open in and pinned Actions.
Those headings repeat under each department that has periods. A department band has a larger name
and extra space above it after the first band. Desktop rows and phone cards mark the period each
department is serving with **Now** and a primary-colour bar. **Closed now** follows the department
name when it has no running period. The marks refresh with the existing minute read and are hidden
when the box cannot read its clock.

Hours groups consecutive days with identical times in the current season's standard week. A
period with no hours says “No hours yet.” and offers Set hours to a manager when there is a
season. Floor plan appears when any department offers one. The department default is muted
when inherited and shown in normal text when saved explicitly. Open in links to the season or
special-day painter with `?back=/periods`. Its chips are at least 28 px tall and their accessible
names include the period.

Below 600 px of content width, department headings group cards. A card shows the period's name and menu button,
its hours, the customer and staff-only menus, and its Open in chips where present. The name is
a link for keyboard users and a tap on the card opens the same editor. On desktop, each editable row links to `/periods/period/<id>`.
Edit in `wt-row-actions` opens the same address. Add opens `/periods/view/new`.
Viewers can follow the Open in links.

The M1 cases in `periods-list.test.ts` check that the table and its cells fit at 1280 px
in English and Spanish, including with Verdana. Their data offers no floor plan.

The editor has “Periods ›” above its h1. The Calendar painters open the same editor in a standard
modal with the period name or Add period as its heading. Both show the department under the heading.
If Add needs a department choice, it puts the picker first in the first card.

The first card puts a compact Colour swatch beside Name, with Floor plan below when offered.
Floor plan offers Inherit with the current default's name and a named choice for every plan.
The Menus card holds Customer menu and Staff-only menus. Last orders folds on Edit and starts open
on Add. Open it to set a cutoff for each station or to follow its link to Prep stations.
A failed read opens the card and shows the message inside it. The page’s footer is Cancel and Save.
Delete stays in the list menu.
Save refreshes the period data. After Add, the current season's week opens with the saved period
picked. Set hours uses the same Calendar address, with a `paint` part. Cancel returns to Periods.
When there is no season, Add returns to the list. An edit with an unsaved time waits in the form for the choices to be available. A list
refresh failure is a load error. Cancel, parent, sidebar and browser navigation ask before
discarding changed input. Invalid and viewer-only edit
addresses return to the list after loading; a period removed from live data closes its editor.
The Calendar painters retain their period pop-ups pending the owner’s answer to the watcher’s
2026-11-15 A1545 question. Their pencils, New period and Add-and-paint retain the painted draft.

The compact delete dialog (`period-delete-dialog.ts`) asks “Delete {name}?” It shows the period's
standard-week hours for the season shown in the list, names the seasons, counts repeating
or still-to-come special days and lists the prep-station routing targets that are removed.
If another period can take over, the manager first chooses between transferring the hours and
closing them. The two radio choices open clear. Delete stays disabled until the manager chooses
Close or selects a replacement in the picker. If the period has no hours, show “Not painted
anywhere. No hours change.” If it is the department's only painted period and there are no other
periods, explain that deleting it closes the department and name the department in the button.

A failed re-read keeps the last impact and preserves a valid choice. After a changed-clock refusal,
Delete stays disabled while the dialog reads the impact again. The dialog sends the revision from
the latest displayed impact. If the read fails, offer Try again. The refusal returns when the read
succeeds and stays until Delete is pressed again.
The choice confirms one deletion, so it stays in the dialog without a draft scope.
Cases: the `periods-list*.test.ts`, `period-dialog*.test.ts` and `period-delete-dialog*.test.ts`
files.

### Seasons on the Calendar

Calendar uses `wt-segmented-control` for Year, Month and Week and for switching between its modules.

Calendar Year keeps each date and month link at least `--wt-tap-min` on both axes. It fits up to
four months in a row and drops columns as space runs out. If a single month is wider than the
Calendar, its grid scrolls sideways inside the view to keep the date targets wide enough. The
Year, Month and Week keys share the marks help badge and its guide link. Year uses a red holiday
flag, while Month and Week use red text. On a closed holiday, Month uses
`--wt-color-holiday-on-closed` for the name when the date uses the closed fill. Week shows a short track beside Closed and
the same stripe pattern as its closed zone stretches.

In Calendar Year, Month and Week, a manager's tinted season chip opens a `wt-row-actions` menu. Set hours
opens that season's standard week. Edit name, colour and dates opens `seasons-window.ts` in a
`wt-modal`. Add season opens the same window with a blank name and start date. The only season's
Delete shows why the venue needs to keep it and stays focusable. A viewer's chip opens the
read-only week. The help badge beside Seasons links to `opening-hours#seasons`. Old Seasons
addresses and the Seasons search result open Calendar Year, subject to Calendar permission.

The season dialog shows Name, Colour and a visible Starts on label over Day and Month. It previews
the date range, the days that change hours and the source week for a new season. It keeps the full
draft for duplicate checks and live updates and sends the selected entry through `saveSeasons`.
A season removed by another manager stays marked in the editor. Save closes the dialog before
refreshing and returns focus to the chip or Add season. Cancel and Escape use the same draft
coordinator as dashboard navigation.

Delete opens a compact confirmation (`season-delete-dialog.ts`) with the receiving season, a
statement that special days keep their hours and the departments losing hours. Confirm waits for
the impact read. If the read fails, the dialog says what is unknown and offers the same choice.
An outdated business-day start causes a new read and asks for confirmation again. A confirmed
deletion refreshes the Calendar and puts focus on Add season.

### Department and zone rows in the hours editors

In a season’s standard week and a special day, the Department row keeps the owning department
selected for keyboard navigation while you view a zone, with an unfilled button. Activate that
department again to return to its brushes. The Zone row uses `wt-choice-tile`, with a caption from
the draft’s effective opening hours. Both rows scroll inside their own strip when space runs out.
A fade marks the edge with more choices, and the selected zone comes into view. The paint row uses
the same tiles, with the colour swatch in the `leading` slot. The pencil beside a period opens its
editor.

### Permanent department and zone Delete

Departments and zones offer Delete, with no Enable or Disable action and no availability Status
column or filter. The shared dialog names its target in bold and loads the complete current impact.
It lists refusals and removed settings before “This can't be undone.” Live work refuses deletion;
the dialog never offers to abandon it. Delete stays quiet and disabled while impact is loading or
refused. It becomes dangerous only when ready, or while its own write is pending.

After deletion, the target disappears from current choices and its open editors close. A stale id
cannot open or save its configuration. Internal receipt printing keeps the deleted department's
recorded receipt settings and media; image usage names that department without linking to its editor.
Closed today and opening hours keep their own actions. Card readers keep Disable and Enable
until their hardware Delete/Add slice lands.

Individual tables follow the floor plan editor's contract: Delete, after a confirmation, has Undo
until Save. Saving a layout preserves today's deferred removal rules. See the
[A435 step 6 reconciliation](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-11-a435-6-tables-zones-departments-delete.md)
for the hierarchy's separate immediate cleanup and retained-history limits.


### Nutrition at the till

A short press anywhere on a product button selects the dish. A held pointer press opens the product
information window without selecting it. The window shows the published description, allergens
and dietary labels, and offers Close and Add to order.

Counter and table-order lines place the dish’s allergen and positive diet icons after its name.
Each icon carries the localized name, including cereal or nut kinds. A dish with unreviewed allergens
shows no line icons. The separate As served and Diet rows are retired. Kitchen station and pass
cards draw a dish’s and each extra’s allergens as the same named icons, larger, with no
unreviewed-allergen warning.

Shift+F10 or the context-menu key opens the same information window for a focused product. Enter
still selects the dish (owner decision, 2026-10-16).

### Content-language labels

Staff language choices and translation fields pass `installedContentLanguagePresentation()`
from country-packs to the shared naming helpers. A pack’s short name keeps a tagged variant
readable; a missing name falls back to the runtime. The picker caches only base-language data,
then adds the installed packs’ variants and labels for each call. Region-only and script-only
versions stay grouped with their main language. A variant can be a main language on its own.

Give each editable translation field a label that names its language, such as
“Customer-facing name · English”. Use the dashboard’s `optionalTextFields` for names and product
descriptions. The product and Extras summaries and the live menu correction review use the same
language names as the fields. Regional names use the short form of their region where available.
Translation inputs and textareas use `wrap-label` to keep the label above the control and let a long
region name wrap on a narrow screen.

### My hours

My hours uses the same worked and rota totals and the same day rows on the till and in the dashboard.
The till adds its Back bar. The dashboard opens My hours on its own page, with Export at the end of
the heading when it is available. The hours column is about 760 px wide. The Week and Month choices sit beside the
period stepper when they fit. Day rows sit in a bordered card with large corners. The payroll note
follows the days, with its padlock.

Opening a day shows the worked total and the rota range, followed by the recorded times and who
added them. The till opens a full-screen panel with Back. The dashboard opens a dialog with the
recorded times in a bordered card with large corners. Close returns focus to the day button.

From an eligible day in **My hours**, both apps offer one **Fix my hours** action. Use the shared
correction form with a time chooser, preview and reason. The till uses its full-screen panel, and
the dashboard keeps its dialog and footer. If a live update on the dashboard changes the record
while the editor is open, keep the draft visible, disable **Ask a manager** and tell the person
to close the editor and choose **Fix my hours** again.
