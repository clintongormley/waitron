# Design system

Every screen in this project is built from `wt-*` primitives styled by `--wt-*` tokens.
[DESIGN.md](../../DESIGN.md) at the repository root is the rulebook for how things look: its
formats and patterns, and the drawings in the `docs/design/` files it lists, win wherever this
document disagrees (owner, 2026-12-07).
This document is how to use each shared component in code; [shared-pieces.md](shared-pieces.md)
lists the pieces.

`DESIGN.md` and `.impeccable/design.json` beside it hold hand-made copies of token values: whoever changes a
token updates the copies, and `scripts/design-md-tokens.test.ts` fails while a copy it checks
differs from its token. That check is weaker than its name; the test file's opening comment
lists what it checks and what it does not.

## Shared package boundary

`@waitron/ui-core` owns the button, input, textarea, card, icon, spinner, icon button, banner, status badge, status dot, disclosure,
form actions, error summary, dialog, modal, delete dialog, placeholder, failed-read notice and selection bar, plus theme tokens, common styles (the filled field box,
`fieldStyles`, among them), the detail list (`detailRow` and `detailListStyles`), the tick box drawing (`tickBox`),
the styles of a menu's choices (`actionChoiceStyles`), the style that keeps
Cancel first in a row of buttons that wraps (`choicesBesideClose`) and keyboard helpers.
Waitron's `@waitron/ui` keeps its existing root and deep component imports as re-exports.
For a date and time in Cloud, import `formatRecentMinute` from `@waitron/ui-core`. It calls the shared formatter with your locale, time zone and optional reference time.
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

`packages/ui/src/no-hardcoded-chrome.test.ts` scans each primitive's `static styles` and each
exported stylesheet it discovers by `import.meta.glob`, so it covers a new primitive automatically.
`packages/ui-core/src/no-hardcoded-chrome.test.ts` and
`packages/ui-core/src/tap-target-and-focus.test.ts` do the same over the shared package's own controls.
`scripts/no-hardcoded-chrome-views.test.ts` reads the declaration values in every Lit `css` tagged
template in a non-test `.ts` under `apps/dashboard/src`, `apps/till/src` and every
`packages/<name>/src/dashboard` (skipping the folders `sourceFilesIn` in
`scripts/no-till-as-issuer.mjs` ignores), and refuses hex, the colour functions, the same short
list of named colours, and `rem`/`em` (a `var()` fallback included). It does not see: `px` sizes;
styles outside a `css` tag (inline `style=` attributes, `unsafeCSS` strings, string constants such
as `DRAWER_BREAKPOINT` or `PHONE_WIDTH`, `index.html`); selectors, quoted strings and the contents
of `url(…)`; the condition of an at-rule that opens a block (a `@media` or `@container` size
condition cannot use `var()`, so app breakpoints stay literal); a value interpolated with `${…}`,
and part or all of the rest of the template after a regular expression inside `${…}` whose text
holds `//`, `/*`, a quote, a backtick or a `{`; or `apps/setup`, `apps/server` and a package's other
folders. The rule still applies to everything the guards do not see.

If a token you need does not exist, add it to the token layer — do not inline a value. A `--wt-*`
name a stylesheet reads must be declared in the token layer. `scripts/style-token-names.test.ts`
checks only that some file under `apps/` or `packages/` declares it, not where, by reading text;
its header lists what it cannot see.

## Browser support

A browser feature that is Baseline widely available may be used freely; a newer one only together
with a fallback, so the screen still works on an older iPad (owner, 2026-11-15).

Setup, dashboard and till call `startWithPopover` before mounting. It loads the bundled
`@oddbird/popover-polyfill` only when `HTMLElement.prototype` has no own `popover` property.
If that chunk fails, startup records `ui.popover_load_failed` and attempts to mount the app;
controls that query the missing API can fail during updates or interaction. Reload to retry loading
the fallback. Keep open-state CSS in the forgiving selector
`:is(:popover-open, .\:popover-open)`, escaping the backslash in a Lit CSS string.
Lit replaces the shadow-root styles the polyfill injects, so components keep `popoverVisibilityStyles`
in their own styles (`@waitron/ui`'s `baseStyles` includes it; inside `packages/ui-core`, use
`popoverBaseStyles`, which `@waitron/ui` exports as `baseStyles`). A host that uses neither must
include that fragment. The fragment also keeps open fallback surfaces above the following field. The
fallback has no native top layer. Pinned cells with an open fallback row menu need their own stacking rule. Check real
pointer hit-testing in containing tables and dialogs.

## Setting up a theme root

```ts
import { applyTokens } from "@waitron/ui";

applyTokens(document.querySelector("#app")!);
```

`applyTokens(root)` marks `root` with `data-wt-theme-root` and adopts the token stylesheet (one
cached `CSSStyleSheet`) onto `root`'s document — or its shadow root, if `root` lives inside one.
What a theme root resolves depends only on its own attributes, so two theme roots on one page, one
`data-theme="light"` and one `data-theme="dark"`, each resolve `--wt-*` independently
(`packages/ui-core/src/tokens/multi-root.test.ts`).

## Themes

Light and dark ship by default. Selection order:

1. `prefers-color-scheme` — the default, read from the OS/browser.
2. `data-theme="light" | "dark"` on the theme root — always wins, in both directions.

**The dashboard, the till and setup set `data-theme` from the Theme choice saved in this
browser.** Each app's `main.ts` calls `startThemeChoice(document.documentElement)`
(`packages/ui/src/theme-choice.ts`) before it starts the app. Light and Dark set `data-theme`;
Follow device removes it. The choice is saved under the `localStorage` key `waitron-theme` as
`light` or `dark`; Follow device removes the key, and blocked storage or an unknown value reads as
Follow device. Other open tabs follow a pick through the `storage` event. A saved value is shared
only by pages with the same scheme, host and port (read from the code, not tried on a box), so one
box reached by two names, a plain-HTTP listener beside HTTPS setup, or the dev stack's three ports
each keep their own choice.

**Each of the token layer's three blocks also sets the CSS `color-scheme` property** to match, so
controls the browser draws itself (native radios, checkboxes, scrollbars) follow the theme; the
browser never reads `data-theme`. The base block's `color-scheme: light` also stops a theme root
nested inside a dark one from being drawn dark. Both are pinned in
`packages/ui-core/src/tokens/colors.test.ts`. The dashboard nests theme roots inside its own: the
Appearance preview's two panels (`apps/dashboard/src/widgets/theme-preview.ts`) and the label print
frame (`packages/ui/src/print-label.ts`), which takes its type from `WAITRON_DEFAULTS.structure`
and a sheet's line colour from `WAITRON_DEFAULTS.light`, never from the venue or the person's theme.

Pass `printEquipmentLabel` one `EquipmentLabelContent` for a single label or an array for a
two-column A4 sheet with a thin cutting line round each label. Each label takes a QR image URL
(`qr`), a `name` and a `code`. Add a `note` to put the name above the image and the note below the
code. On a sheet with notes, the code prints at twice the name’s size. The frame waits for every image
to decode before it calls `printFrame` (by default, the browser’s print dialog). If any image
fails to decode, the frame closes without printing.

**Each staff app's `index.html` declares `<meta name="color-scheme" content="light dark">`**, so a
dark device paints the empty page dark before any code runs; once the tokens apply, the theme
root's own `color-scheme` wins. Guard: `scripts/color-scheme-meta.test.ts`, weaker than its name:
reads text.

**Every rule in the token layer is wrapped in `:where(...)`, which contributes zero specificity.**
`data-theme` wins over `prefers-color-scheme` by source order in `colors.css`, not by specificity,
and any plain selector in a deployment's own stylesheet outranks the token layer whether or not
`data-theme` is set. Regression test: `deployment rules override the token layer's defaults even
when data-theme is set` in `packages/ui-core/src/tokens/structure.test.ts`.

## Retheming a deployment

A venue changes its look on Appearance, which writes the venue-settable tokens in `THEME_TOKENS`
(`packages/ui-core/src/theme/tokens.ts`), warning about hard-to-read colours rather than refusing
them. Its sheet (`packages/ui-core/src/theme/sheet.ts`) uses a `[data-wt-theme-root]` selector.

A deployment's own stylesheet overrides tokens on the theme root with an ID selector — not an
inline style, and not a bare `[data-theme]` selector, which stops matching under Follow device. A
class or a bare `[data-wt-theme-root]` selector beats the token layer but gives way to a venue's
saved theme; an ID beats both. Never patch component styles.

```css
#app {
  --wt-color-primary: #7c3aed;
  --wt-radius-md: 0px;
}
```

Overriding `--wt-color-primary` leaves every token that holds Waitron's brand colour, or a shade of
it, at Waitron's values — `--wt-color-primary-text`, `--wt-color-primary-hover`, `--wt-color-focus`,
`--wt-color-field-label-focus`, `--wt-color-primary-disabled`, `--wt-color-surface-lifted` and
`--wt-color-stepper-button`. Overriding `--wt-color-danger` leaves `--wt-color-danger-hover`,
`--wt-color-danger-disabled`, `--wt-color-danger-pulse-dim` and `--wt-color-tab-danger-tint`;
`--wt-color-warning` leaves `--wt-color-warning-pulse-dim` and `--wt-color-tab-warning-tint`; and
`--wt-color-success` leaves `--wt-color-tab-ready-tint` and `--wt-color-badge-success-text`. Set
each one too, with a light and a dark value.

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

Single-use colours:

- `--wt-color-stepper-button`: the hover tint of `wt-number-stepper`'s − and + buttons.
- `--wt-color-google-button-*`: the dashboard's Google sign-in button only, in Google's branding
  colours.
- `--wt-color-logo-plate`: the plate a venue logo is drawn on on dark screens when it has no dark
  version. `--wt-color-paper` and `--wt-color-ink`: a print preview's paper and ink.
  `--wt-color-camera` and `--wt-color-on-camera`: `wt-qr-scanner`'s camera box and what is drawn
  over it. All five are the same in both themes, and no venue theme writes them.
- `--wt-color-surface-sunken`: a sold-out till tile. `--wt-color-track`: an empty bar track and the
  part of a `wt-slider`'s range after its thumb. `--wt-color-surface-lifted`: a `wt-data-table` row
  that opens something, while hovered or holding visible keyboard focus, and a `wt-choice-row` under
  the pointer.

Colours are semantic, not literal: there is no `--wt-color-blue`; the one named set is the calendar
palette, where the colour's name is what the operator picks. There are two overlays. The scrim,
`--wt-color-scrim`, goes behind ordinary dialogs and the dashboard's drawer. The veil,
`--wt-color-veil` with `backdrop-filter: blur(var(--wt-blur-veil))`, or `--wt-color-veil-solid` and
no blur under `prefers-reduced-transparency: reduce`, goes behind a till sheet (see
[Menu sheets](#menu-sheets)) and over what a dropdown left open in place covers. The veil's two
colours are in `structure.css`, derived from the page colour. Reuse one of the two overlays rather
than inventing a third.

`--wt-color-primary-text` is the primary colour as small text. It holds its own value rather than
reading `--wt-color-primary`, so a deployment that overrides the primary colour has to override this
one as well, with a light and a dark value: no single colour reaches 4.5:1 on both themes'
`--wt-color-bg`. A venue's theme writes it, worked out from the theme's button colour unless set by
hand (`THEME_COLOURS`, `packages/ui-core/src/theme/tokens.ts`); the dashboard and the till apply
the theme in use through `packages/ui/src/venue-theme.ts`.

Text in the brand colour — a link, a status word, a badge, a hovered card action's label — reads
`--wt-color-primary-text`. `--wt-color-primary` paints fills, lines, outlines, icons and spinners,
which need 3:1 against what they sit on rather than 4.5:1. Guard:
`scripts/primary-coloured-text.test.ts`, weaker than its name: it reads text, and refuses only a
`color:` declaration whose value is `var(--wt-color-primary)` (with or without a fallback) outside
the icons and spinners its `GRAPHIC_USES` list names by file and selector. Its header lists what it
misses:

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

`--wt-color-primary-hover` and `--wt-color-danger-hover` are the fills a primary and a danger
`wt-button` take under the pointer. `--wt-color-primary-disabled` / `--wt-color-on-primary-disabled`
and `--wt-color-danger-disabled` / `--wt-color-on-danger-disabled` are the fill and text of a
disabled, not loading, primary and danger `wt-button`. All of them hold their own values, so a
deployment that overrides `--wt-color-primary` or `--wt-color-danger` sets them too, in both themes.
A venue's custom theme writes the primary ones but never the danger ones: danger is a colour with a
meaning, outside `THEME_COLOURS`.

The calendar palette's names are `CALENDAR_COLOURS` (`packages/shared/src/calendar-colours.ts`).
The "calendar day colours" cases in `colors.test.ts` do not hold that two palette colours are told
apart by eye, which is why the words carry the meaning.

A prep station's colour (`STATION_COLOURS`, `packages/shared/src/station-colours.ts`) has a fill,
`--wt-color-station-<colour>`, a `-pale` fill and a `-dot`, and no text colour of its own.

`floorMapFillStyles` (`packages/ui/src/floor-map-fills.ts`) styles an element carrying
`data-fill="<fill>"` inside a shadow root whose styles include it, as `wt-floor-map`'s do. The
fills `free`, `seated`, `bill`, `reserved` and `calm` read `--wt-color-table-<fill>` and
`--wt-color-on-table-<fill>`; `ready` reads `--wt-color-success` and `--wt-color-on-success`;
`danger` and `warning` read their status pair; and `plain` reads `--wt-color-surface` and
`--wt-color-text`. Each zone tab tint is its tab's bar colour at 18% over `--wt-color-surface`.

`wt-lozenge` has two colours of its own: `--wt-color-badge-neutral-tint`, the neutral badge's
ground, and `--wt-color-badge-success-text`, the success badge's words on
`--wt-color-tab-ready-tint`. The other tones reuse existing colours: current is
`--wt-color-primary-text` on `--wt-color-surface-lifted`, warning `--wt-color-warning` on
`--wt-color-notice-warning-tint`, and danger `--wt-color-danger` on
`--wt-color-notice-danger-tint`. In dark, the `neutral-badge-ground` group in `contrast-rules.ts`
holds the neutral ground apart from the page, the surface and a card, and the theme derivation
warns when a dark colour set by hand comes closer.

`--wt-color-table-calm-edge` is the left edge of a calm list card. `--wt-color-danger-pulse-dim`
and `--wt-color-warning-pulse-dim` are what a pulsing floor ring, and a forgotten station card's
band and outline, reach half-way. `--wt-color-on-highlight` is the text on `--wt-color-highlight`.

The `--wt-color-field-*` tokens paint the filled form field and shared edges. See "The field box" under Forms.

| Token                            | Paints                                                    |
| -------------------------------- | --------------------------------------------------------- |
| `--wt-color-field-fill`          | the field's background                                    |
| `--wt-color-field-underline`     | the bottom line at rest and the dashed line when disabled |
| `--wt-color-field-line`          | the off switch track and shared edges                     |
| `--wt-color-field-label-focus`   | the label of the focused field                            |
| `--wt-color-field-fill-disabled` | a disabled field's background                             |
| `--wt-color-field-value`         | the value typed or chosen                                 |

**The till's Spanish words** follow [till redesign §7.18](../superpowers/specs/2026-11-26-till-handheld-redesign-design.md#718-pass-3-the-spanish-words).
`apps/till/src/i18n/strings.test.ts` reads, as text, the till's catalogue, its help text and the
tables in `codes.ts`, and refuses the dropped words there; it does not read the guide pages, nor
Spanish written inline in `codes.ts`'s message functions or in components.

### Structure

`--wt-space-1` … `--wt-space-6` (4–32px), `--wt-radius-sm|md|lg`, `--wt-font-family`,
`--wt-font-family-mono` (text read or copied character by character, such as a key or a log line),
`--wt-font-family-google` (the Google sign-in button only), `--wt-font-size-sm|md|lg|xl`,
`--wt-font-size-payment-amount` (used by `wt-amount-block`),
`--wt-font-size-news` (the live page of Go live only: three times the text size, or 64/14 of it on a
screen over 48rem wide and 30rem high, and at most 16% of the width),
`--wt-font-weight-normal|medium|bold`, `--wt-google-mark-size`, `--wt-google-mark-gap`,
`--wt-google-button-line-height`, `--wt-google-button-font-size` and
`--wt-google-button-font-weight` (Google's sign-in button, which no theme writes),
`--wt-shadow-1|2`, `--wt-focus-ring`, `--wt-focus-offset`, `--wt-state-outline`,
`--wt-menu-count-ring-width` (the ring the till's menu tiles draw round a count),
`--wt-dialog-max-width`, `--wt-modal-compact-width`,
`--wt-modal-standard-width`, `--wt-modal-max-width`, `--wt-modal-medium-height`, `--wt-modal-inline-margin`, `--wt-modal-inline-padding`, `--wt-keyboard-inset` and
`--wt-keyboard-top` (0px), `--wt-order-bar-sticky-min-height` (16rem of visible height for Pay to stay above the keyboard on a guest’s phone),
`--wt-step-sheet-panel-top` (0px; the till sets it),
`--wt-step-sheet-veil-line` (0px; the till sets it), `--wt-step-sheet-veil-foot` (0px; nothing sets it), `--wt-step-sheet-shadow-clip` (none; the till sets it), `--wt-form-max-width`,
`--wt-field-max-width`, `--wt-cell-name-max-width`,
`--wt-stepper-field-width`, `--wt-stepper-button-width`,
`--wt-slider-thumb-size` (`wt-slider`'s thumb; its marks are inset by half of it),
`--wt-help-badge-target` and `--wt-help-badge-size` (a help-mode badge's target and the circle
inside it), `--wt-camera-height`, `--wt-camera-bracket-size`, `--wt-camera-bracket-line`,
`--wt-camera-bracket-inset-block` and `--wt-camera-bracket-inset-inline` (`wt-qr-scanner`),
`--wt-price-field-width`, `--wt-opacity-disabled`, `--wt-opacity-hover`, `--wt-duration-fade`,
`--wt-duration-page`, `--wt-duration-move`, `--wt-duration-disclosure`, `--wt-duration-pulse-slow`,
`--wt-duration-pulse-fast`,
`--wt-field-height`, `--wt-field-line-width`, `--wt-field-line-width-active`,
`--wt-dropdown-row-height`, `--wt-letter-spacing-caps|wide`,
`--wt-row-field-min-width`, `--wt-date-field-max-width` (a date picker's widest),
and the sizes particular to one view: the dashboard's
`--wt-approvals-…`, `--wt-overview-…`, `--wt-menu-list-…`, `--wt-authenticator-…` and
`--wt-image-preview-…` tokens and the till's `--wt-till-…` tokens

The field tokens size the filled form field (see "The field box" under Forms): `--wt-field-height`
is a labelled field's height, above `--wt-tap-min` (`packages/ui-core/src/tokens/structure.test.ts`
holds it); `--wt-field-line-width` is the filled field's bottom line and the outlined field's border
at rest, and `--wt-field-line-width-active` the focused or invalid line; `--wt-dropdown-row-height`
is the least height of a row in `wt-combobox`'s and `wt-address-lookup`'s open lists.

Use `--wt-focus-ring` for keyboard focus and `--wt-state-outline` for outlines that also need to
show after a tap, such as a selected opening-hours block or a refused table on the floor plan.

Text sizes are in `rem`, so they follow the browser's root text size. Shared fields and their
dropdown searches use `--wt-text-control-font-size`; with a fine primary pointer the field
stylesheet uses `--wt-field-text-font-size-fine` instead. Both honour larger inherited or venue
text. A venue's theme can scale the four sizes together and set the typeface, each size and the
three weights (`fontSizes` in `packages/ui-core/src/theme/tokens.ts`; built-in typefaces in `TYPEFACES`
and uploaded families in `isUploadedTypeface`, both converted by `typefaceStack`, `packages/ui-core/src/theme/text.ts`); spacing, the
tap minimum and every other token stay as they are, and the code typeface and Google's button type
never change. Server pages that copy the rem tokens convert each back to pixels when rendering
(`fixedFontValue`), and QR labels and recovery packs convert the default sizes back to pixels at
their paper boundary.

`baseStyles` sets body text (`--wt-font-size-md`) on the host of each component that includes it,
and gives `strong`, `b`, `h1`–`h6` and `th` the Bold weight wherever a component sets none of its
own; pages built without `baseStyles` (the custodian's offline page, the server's own pages) keep
the browser's 700. `@waitron/ui`'s `baseStyles` draws no focus ring on an `h1`–`h3` with
`tabindex="-1"`, which takes focus only to place a keyboard user. Each app's `index.html` sets the body size and the Normal weight on `<body>` for
anything drawn outside the app's element; the weight is set there and not on each host, so a
component drawn inside bold text stays bold (`packages/ui-core/src/base-styles.test.ts`). The three
apps opt into native OS text scaling with `<meta name="text-scale" content="scale">`; Safari and
Firefox ignore it, so an iPhone or iPad's system Text Size setting is not followed. No real iPhone
focus-zoom or OS-text-size run has been made.

| Source, checked 2026-11-15 | Source words | Applied here |
| --- | --- | --- |
| [Chrome's text-scale guidance](https://github.com/GoogleChrome/modern-web-guidance/blob/main/skills/modern-web-guidance/guides/accessibility/respect-os-text-scale.md) | “Unsupported in: Firefox and Safari.” | The opt-in is a progressive enhancement; Safari/iPad system Text Size is outside this change. |

`--wt-duration-move` is read by `ReorderController` (`packages/ui/src/reorder-table.ts`) and by a
till sheet and the veil behind it as they come and go (`menu-sheet-styles.ts`), the phone's Menu
included (`apps/till/src/screens/table-menu-sheet.ts`). The floor rings' pulse
keyframes are in `packages/ui/src/floor-ring.ts`; a forgotten station card (`station-queue-styles.ts`) keeps its own keyframe and reads
`--wt-duration-pulse-fast`.

`wt-button` exposes its inner `<button>` as `part="button"`, so a screen can layer its own accent
onto specific buttons (`wt-button.foo::part(button):hover`). If your screen paints the border
through `::part(button)`, give it its own hover cue too: an outside part rule overrides the shared
border rule.

`wt-dialog`, `wt-help-tooltip` and `wt-relative-time`'s box read `--wt-dialog-max-width`; to resize
a dialog, set that token. `wt-modal`'s sizes each read a token: compact
`--wt-modal-compact-width`, standard `--wt-modal-standard-width`, and wide `--wt-modal-max-width`,
which is also the width of a modal given no size; `full` fills the window less
`--wt-modal-inline-margin` on every side.

`--wt-form-max-width` is the one width of a form inside a `wt-modal` (owner, 2026-09-30).
`wt-modal` sets `--wt-field-max-width` to it on its body and its footer, and every shared field
reads `--wt-field-max-width` as its `max-width` — `wt-input`, `wt-textarea`, `wt-combobox`,
`wt-address-lookup`, `wt-colour-chooser`, `wt-price-input`, `wt-number-stepper`, `wt-switch`,
`wt-slider`, and `formMessageStyles`. The field elements' label, hint and error are inside the
element, so the cap holds them too. `--wt-field-max-width` is `none` at the theme root, so outside
a modal a field is as wide as its container; a `wt-dialog` inside a modal's body inherits the cap.
It narrows nothing else. A screen does not set its own form width; it chooses the modal's size. A
screen that styles its own native control, or lays out a row of fields that would grow to fill the
modal, reads the same variable on the wrapping element or row. Guards: the form-width cases in
`packages/ui/src/components/wt-modal.test.ts`, `wt-slider`'s "the field max-width token bounds the
slider's width" and a few screen cases. A new field primitive that does not read
`--wt-field-max-width` is seen by none of them, and neither is a new screen-styled native control.

`--wt-cell-name-max-width` is the shared sizing value for name content. Its default is wider than
the default `--wt-tap-min`; `packages/ui-core/src/tokens/structure.test.ts` checks that
relationship in the shipped tokens. A form chooses how it uses the value to fit its layout.

### `--wt-tap-min`

Minimum interactive target, 44px, **on both axes**. `wt-button`, `wt-input`, `wt-textarea`,
`wt-price-input`, `wt-number-stepper`, `wt-switch`, `wt-slider`, `wt-combobox`, `wt-address-lookup`,
`wt-colour-chooser`, `wt-help-switch` and `wt-stepper` size the element that actually forms the hit
target (the inner `button` for `wt-button`; the inner `input` for `wt-input`, `wt-number-stepper`
and `wt-address-lookup`; the inner `textarea` for `wt-textarea`; the inner `input` and the unit
button for `wt-price-input`; both `:host` and `.control` for `wt-switch`; the inner range `input`
for `wt-slider`; the `.trigger` button for `wt-combobox`; the `.trigger` button and each row for
`wt-colour-chooser`; the inner `button` for `wt-help-switch`; the −, + and bin buttons for
`wt-stepper`) — never an element that can overflow its own container (see "Hit targets must not
overflow their container" below). A field's control (`.field-control` in `fieldStyles`) takes
`min-width: var(--wt-tap-min)` and `min-height: var(--wt-field-height)`, or `--wt-tap-min` in a
compact field; `wt-textarea` never lets the textarea itself fall below `--wt-tap-min`, growing the
box instead. With `wrap-label`, the label and the control share the field’s height, and a press on
either reaches the control.

The exceptions:

- `wt-number-stepper`'s two buttons are each `--wt-stepper-button-width` (24px) wide, because the
  number between them keeps them apart and 24 by 24 CSS px is WCAG 2.2's level AA minimum
  (criterion 2.5.8) (owner, A263, 2026-10-03; reaffirmed 2026-11-12, A1358).
- A `wt-help-tooltip` in help mode has a `--wt-help-badge-target` (24px) target (A582 spec §3.2).
  Its always-mode button stays `--wt-tap-min` square, and so does a help-mode badge inside a
  `wt-menu-row`. Pinned by "it is a 24px target around a 20px circle" in
  `packages/ui/src/components/wt-help-tooltip.help-mode.test.ts` and the badge case in
  `packages/ui-core/src/tokens/structure.test.ts`. axe's `target-size` rule cannot pin it: it passes
  a small target with nothing else within 24px of it, which is what a lone badge is.
- The dashboard sidebar's page rows and group headers are `--wt-space-6` (32px) tall with a fine
  pointer, `--wt-tap-min` with a coarse one (A325, owner 2026-10-07).
- On the till's opened held or served group, More's tap area is `--wt-tap-min` wide but 24px tall
  (watcher, 2026-11-29); see [The order's sent rows (till)](#the-orders-sent-rows-till). Pinned by
  the cases in `apps/till/src/widgets/sent-row-unfold.test.ts` that call `expectStateRowTaps`.
- `wt-relative-time`'s words are an inline button below `--wt-tap-min`, under criterion 2.5.8's
  exception for a target in a sentence.
- The Departments setup note "Set up the tax-agency description" is a link-style button as
  tall as its words plus `--wt-space-1` above and below, so the department's name above it and the
  note below it stay pressable. On one line in the default font that is about 25px,
  above the 24px minimum of WCAG 2.2 criterion 2.5.8.
- On a phone, the product count that ends an Extras or Options row's details line ("Used by: 2
  products") can be pressed from `--wt-space-1` above its words to twice that below them, so the list
  name above it stays pressable and the row grows no taller. In the default font that is about 27px,
  above the 24px minimum of criterion 2.5.8. Its focus outline stays close round the words. Pinned by
  "the %s count" in `apps/dashboard/src/screens/modifiers-screen.test.ts`.
- On a phone, the links under a menu's details in the Menus list ("Unpublished changes", "2 price
  clashes") are as tall as their words plus `--wt-space-2` above and below, about 31px in the
  default font, so two that wrap stay together. Criterion 2.5.8's minimum is 24px. Pinned by "draws
  each problem link as tall as its words" in `apps/dashboard/src/screens/menus-screen.test.ts`.
- A link inside a sentence or a line of details, such as an invoice number in Order details, is as
  tall as its text and can be shorter than `--wt-tap-min`, under criterion 2.5.8's exception for a
  target in a sentence. Use the focus outline from `baseStyles` and `--wt-color-primary-text`,
  except in Rota warnings where links keep the warning’s colour.
  [WCAG 2.2 criterion 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html#success-criterion-sc)
- `wt-button size="sm"` is only `--wt-space-6` tall (its `min-width` stays `--wt-tap-min`);
  `size="lg"` is at least 1.4 × `--wt-tap-min` tall, and `shape="round"` exactly `--wt-tap-min`
  square.

`min-width` is a floor, not a request: `wt-input`'s inner `<input>` sets both `width: 100%` and
`min-width: var(--wt-tap-min)`, so in a grid or flex cell narrower than 44px it **overflows that
cell rather than shrinking**. That is the rule working; widen the cell, not the component.
`packages/ui/src/tap-target-and-focus.test.ts` mounts `wt-help-switch`, `wt-help-tooltip` and every
primitive that reflects `disabled` in a narrower-than-44px host to guard this floor.

## Primitives

### Buttons on the box’s standalone pages

Pass `boxLanguageRow(locale)` to the `header` option of `renderBoxPage` for language buttons. Your page handles the clicks and updates the document language, the row’s label and the pressed button. Pass the current query parameters as a second argument for links that reload the page instead.

Use `BOX_FORM_STYLE` from `apps/server/src/guide-pages.ts` for fields and native buttons inside a
`box-form`. For a standalone button or an anchor styled as a button, include `BOX_BUTTON_STYLE`
and add `box-button`. Leave the main action filled. Use `secondary` for an outlined action and
`danger` for a destructive one. For example, outline Retry when Continue is the main action.
Use `recovery-actions` on a form or its button row to keep the buttons 12 px apart. Put Stop
first so Enter in a password field selects it.

On a failed-start page, use `administratorPasswordField(locale, message, id)` inside
`box-form`. Give the field an `id` if
the default `start-again-password` is already in use. The field uses the styles in
`start-failure-page.ts`.

Give Stop `formnovalidate` when you want it to work with an empty password. On the recovery
and download forms, use `novalidate` on the form and `required` on each required input. The
box page script checks for missing values on submit and focuses the first one. Keep the
server check too, so a browser without scripts can show the same marks and retry.
Use `aria-invalid="true"` on each missing input and `autofocus` on the first. Only link
to an error paragraph when you have a sentence, such as the explanation for a wrong password.
Carry on handles its own checks because either code can satisfy its sign-in prompt.

### Navigation with `wt-button`

Set `href` to draw a button-styled native link. Both modes expose the `button` CSS part.
The link opens with Enter and supports the browser's new-tab gestures. To open a new tab on a
plain click, set `target="_blank"`. The link then carries `rel="noopener"`. Include the new tab
in the accessible name. Enabled links use system
button colours in forced-colours mode. Use `loading`, `unavailable`, `aria-description`, `aria-haspopup`,
`aria-expanded` and `aria-invalid` on action buttons.

A disabled link keeps its accessible name and withholds its address so the browser menu offers no
destination. Links passed to `wt-row-actions` keep their address because the caller owns the anchor.
You can press Space or Enter to open a focused menu link. The menu handles Space for you.
For a text link inside a Dashboard table cell, add `tableTextLinkStyles` from `@waitron/ui` to the
screen styles and place `part="table-text-link"` on the anchor. It applies the primary text colour
and keyboard focus ring. The screen sets the underline and target size to suit the link's design.

For a dashboard window over a list, pass the URL controller, screen and child key to
[`ItemAddress`](../../packages/ui/src/item-address.ts). Read `id` when navigation changes.
Call `open(id)` for a click, `close(id)` when the window closes and `clear(id)` for an invalid link.

Use `itemEditLink` from `@waitron/ui` for Edit links in the menu. Pass `href` for the item’s address
and `open` for the in-place action. The handler receives the anchor on a plain click.
Pass `label` for an accessible name without swatch styling and `title` for a tooltip.
Pass `className` for card styles and `data` with optional `shift`, `slot`, `kind`, `target`, `style`, `day` and `fix` for the matching `data-*` attributes.
Use `pinnedRowLink` with the row address in the blank space of a sticky cell. A plain click
passes the primary row link to the handler. Start a mouse drag from the primary link on rows
that support browser link dragging. If the row has its own drag or hold action, pass
`draggable: false` and turn off the browser's long-press link menu. Pass `disabled` when the action is busy.
The dashboard routes a plain click through its navigation guard. Put `data-own-click` on a link
or on the `wt-button` that draws it when your screen handles a plain click itself. In that handler,
use `leftToBrowser` to leave modified clicks to the browser. In `apps/dashboard`, `openHere(open)`
from `navigation.ts` does this. Where a link stands in for a button, pass `pressLinkOnSpace` to the
`keydown` of the link, or of the `wt-button` that draws it, so Space opens it too. Inside `wt-row-actions`, leave this to the menu. It opens the link
when you release Space.

### Invoice page images

Use [`invoicePreviewPages`](../../apps/dashboard/src/widgets/invoice-preview-pages.ts) and its
`invoicePreviewPageStyles` with the ordered PNG pages returned by the box. Each image keeps its
dimensions and has a numbered alternative text. Invoices fits the images to the window and uses
`wt-modal` with a fixed heading and `wt-form-actions` so the invoice number and actions stay in
view. Set `--preview-image-width` to the unscaled width of a receipt’s printed area. A4 uses
210 mm. The Printers preview keeps full-width paper inside its keyboard-scrollable viewport.

### Loading placeholders

`wt-placeholder` is a shape that stands in for content on a first read. Set its size and position
where you place it; it stays out of the tab order and screen reader announcements.

Use `watchFirstRead` from `@waitron/ui/src/first-read.js` for a first read that already owns its
request, and `startFirstRead` when the screen also needs a cancellable request. Stop the timer on
an answer or when the view goes away. The existing connection-recovery screens opt in to the
fifteen-second notice. Use `listReadShapes` for a list. A till with its own shapes can keep them.

For a single till field waiting for its list, pass `FirstListRead.view` to `fieldLoading` from
`apps/till/src/widgets/first-read-notice.ts`. Include `firstReadNoticeStyles` and `FirstListRead.styles`.
The field keeps its height from the start. After 0.3 seconds you see one grey shape, and after
five seconds you see the waiting notice over it.

In a Dashboard view outside a shared table, use `FirstListRead` from
`apps/dashboard/src/widgets/first-list-read.ts` with `FirstListRead.styles`. A module package uses
the one in `@waitron/ui/src/first-list-read.js` and passes `{ locale: currentLocale }` as its third
argument, with `currentLocale` from `@waitron/dashboard-kit`. Pass the host
and a predicate that is true while the visible view waits for its first answer. Render the
feedback in the pending branch. The controller stops its timer when the predicate turns false
or the host disconnects. Read its `view` when pending cells share a table with rows that are
already available. Use `wt-placeholder` in the cells and one shared waiting notice for that read.
When two reads in the same view are pending, pass `false` as the second argument to `render`
for the one whose shapes should remain while the other read shows the waiting notice.
Use `FirstListRead.insideCardStyles` when the screen already draws the card around the shapes.
The Venue tab sets `--dashboard-first-read-notice-inset` on its waiting panels to align the
initial notice with the shapes inside their frames. When a page
assembles separate panels, their controllers can opt into `reflectWaiting`. The controller marks the
host with `data-first-read-waiting` while its notice is ready. Set
`--dashboard-first-read-notice-display: none` on later waiting panels to keep their shapes while the
first one shows its notice. When it answers, the next waiting panel shows its notice in its own place.
Put `periodTitlePlaceholder` in the `periodStepper` title element when its title is unavailable and
the list’s `FirstListRead.view` leaves `quiet`. For `workforce-hours-view`, set
`showPeriodPlaceholder` at the same stage.
Pass the longest possible dates in `candidates` to keep the arrows steady. The stepper clips only the hidden measurements when space runs short.
Set `--wt-period-title-font-size` on `.fixed-title` if the title and its placeholder need to scale
together at a smaller width.

For a heading inside a painter frame, pass `RetryFocus` from `@waitron/venue-service/dashboard/painter-parts` the host and an async callback that finds the heading in the frame’s shadow root.

Set `--wt-danger-title-size` on the app for all its danger panels. The till uses 16 px and the
Dashboard keeps the 15 px default. The size sets panel headings and aligns icons.
The panel starts its text beside the icon even on a centred screen. Headings use
`text-wrap: pretty` to avoid a lone word on the last line. A word too long for its line, such as a
long guest name, breaks inside the panel. Floating
refusals keep their own text size. A single sentence centres the icon beside the text.

On the till, `failedReadPanel(message, retry, language)` draws the inline notice for a translated
sentence. Pass the guest’s language for the guest bill. Otherwise omit it to use the till’s language.
On sign-in, separate the two failures with a newline and use `white-space: pre-line` on the title.
The panel adds no line breaks around the message.

Use `firstReadNotice` and `firstReadNoticeStyles` for a failed read. Pass `"unreachable"` for a
transport failure or `{ failed: message }` for a warning. Set `inline` for an outlined panel in the
first read's slot. In both inline and floating panels, the heading uses balanced lines.
Try again stays on the right, moving below the message only when a word would split.
In the till’s danger panel, mark a standalone alternative such as **Start the venue in the cloud**
with `data-danger-alternative` to keep it below the words on the left.
With retained content, draw `keptRead(notice, content)`: it floats the notice over
that content with a shadow and greys the content. Pass the notice itself, not a wrapper around it,
and pass `nothing` while no read has failed, so open edits and focus survive a failure. An `inline`
notice sits above the content and greys nothing, unless `greyUnderInline`, the third argument, is
`true`, as on the SumUp comparison. Set `--wt-floating-refusal-offset` on a parent to
start the floating panel lower, such as below a table's headings. If the content's elements were
spaced by their parent's `gap`, move that rule to `.read-kept-content`. For a connection failure, `connectionDetail` appears below the bold
title. On Schedule, Purchases, Check card payments, Approvals, Email, Printers, Periods, the windows that print or reprint a receipt or
invoice, and the till's Department transfers, use the in-page panel for a reload so the retained content's
actions stay visible.
Only the message is inside `role="alert"`. **Try again** stays outside the announcement and calls
the screen's own read. While the notice remains visible, a returned promise keeps the button busy
and focused until it settles. When that promise settles, Try again had keyboard focus and focus
has since fallen to the page, focus moves to a Try again drawn again in the same panel, else to the enclosing window's heading (including a panel in a slot), else the
screen's `wt-top-bar` or `h1`, unless the screen has already moved it.
If the loading screen goes away, resolve the retry promise with the new `wt-top-bar` for the same visit.
The till waits for the order to appear or **Try again** to return, since the menu can arrive before the order.
A component with a retry button of its own calls `holdRetryFocus(button)` as it is pressed and calls what it returns once the read settles. Pass `retrying` if the screen tracks this itself. Use `readStateCopy` from
`@waitron/ui/src/i18n/read-state-strings.js` for the shared waiting, retry and connection-failure
wording. It covers English, Spanish, Catalan and Valencian.
Keep the last content available through a failed refresh.
In the Dashboard, pass the original read error to `dashboardReadNotice` or `dashboardReadError`.
In a module package, `readFailure` from `@waitron/dashboard-kit` gives the same classification.
A module's panel on the Business or Venue settings tab receives the page's `VenueConnectionFailure` as `render`'s second argument. The page keeps one state per panel: call it with `true` and a retry while any of the panel's reads has lost the box connection, and with `false` when none has, including when a read fails for another reason and when the panel disconnects. While it reports `true`, leave out the panel's own failure notice, so the tab shows one "Can't reach the box." notice.
For one panel covering several reads, pass each `readFailure` result or `undefined` to
`panelReadFailure` in display order. It returns the first connection failure, otherwise the first
failure, or `undefined` if none failed. Retry every failed read.
`dashboardReadNotice` draws the in-page panel unless its `inline` argument is `false`.
Draw a floating one through `keptRead`.
`isUnreachableReadError` in `@waitron/dashboard-kit` picks the connection icon for `connection.failed` or `connection.timed_out` without a response status. Keeping the status lets a refusal from the box use the warning icon.
Pass the name of the failed read as its failure sentence. The retry callback receives the click
event. Set the notice's `retrying` argument
when the caller owns the pending state. Workforce questions and the correction dialog take a
localized message and `unreachable` flag. The approval queue takes `readError` and
`readUnreachable`. Pass the queue a `retryRead` callback that returns the read promise, as the
Dashboard and the till both do; the Dashboard and the till's own time (`TillOwnTime`) also pass one
to the correction dialog. The queue's
own Retry read button uses it too, and dispatches `retry-attendance` only without it. Pass `finishedDayHref(day)` to draw
an editable Finished days row as a link. Pass `requestEditHref(item, date)` to link **Edit** on
a request or **Propose other hours** on a dispute. A plain click on either still emits `hours-approval-edit`. The app
that supplies the address opens the editor and handles its history. On the dashboard, give the
queue’s `row-refusal` slot the result of `ListRefusalActions.render` to float the message.
Set `refusalTarget` to `"finished"` for a finished day or `"page"` for a saved link. The default is
`"hours"`. If the group disappears, the message goes above the groups. The dashboard queue’s `schedule` slot places shift swaps and absences between hour requests and finished days.
Pass `incompatibleTimes` to explain why you cannot approve a request with `readyToApply: false`.
Pass `dashboardHours` the translated **Hours** heading. Disputes appear in that list with an
amber label. Use `approvalHeading(id, title, count)` with `approvalStyles` for the same
count badge on each schedule list. Wrap each request in an `article` with a `header` for the
name and date and an `actions button-row` row with `fitButtonRow()` for the decision buttons,
Decline first and Approve last. Give each button an accessible
name that includes its action, the person and the date.

Set `busy` across the page while saving. Pass `decision` with the card’s `data-approval` id and
action (`approve`, `keep`, `decline` or `all`) for the spinner. Mark the name with `data-approval-name`
and `tabindex="-1"` so it can take focus when the previous card leaves.

Set `dashboardEmpty` to an empty string while a schedule list is loading, has requests or has
failed. Otherwise pass the translated empty message. The till supplies its own message.

Pass `reviewDifferenceMinutes` on a finished day that needs individual approval, with `reviewShifts` for the marks in the opened day. For zero worked minutes, send the full shortfall against the rota or zero without a planned shift. Use `reviewDay` to check the selected row and `reviewManager`
for the day dialog’s actions. Send `openedDay: true` only from that window.

Pass the hours approval queue each request’s `comparison` from the box. Its `minutes` values
follow the completed shifts in time order and include the venue’s paid break allowance.
The dashboard marks a dispute with a warning lozenge. The till uses its section heading.
**Keep as clocked** and **Count no hours** both send `hours-approval-settle` with
`action: "keep"`. Use `settleCommand` to send the marked approval to the box.
In My hours, pass the day’s `keptByName` and `noHours` on the correction item so the
day dialog names the manager and shows the decision.

On My hours, draw the inline panel with `firstReadNotice` in the `read-error` slot of
`workforce-hours-view`. For a refused retry after Questions closes, pass `"refusal"` as the
third argument to `ListRefusalActions.render`. Position the message absolutely in that slot,
8 px below the period controls.
Pass `retryRead` to `workforce-hours-view`, `workforce-hours-day-dialog`,
`workforce-attendance-questions` and `workforce-attendance-correction-dialog` to return the read
promise for keyboard focus; their own Retry read buttons use it too. Without it, the hours view
dispatches `hours-refresh` and the others dispatch `retry-attendance`. `ManagerDayEditor.dialog`
takes a `retryRead` option for a page whose retry does more than the editor's, as the one on Approvals
also clears its list refusal.

On Dashboard **Approvals**, pass the same day address as `openDayHref` to
`ManagerDayEditor.picker` once the worker and date are available. Plain click and Enter use the
picker’s `openDay` callback. The browser handles opening the link in another tab.
On Dashboard **Hours**, pass `everyone: true` to `ManagerDayEditor.personPicker` to put **Everyone**
first. Its value is the empty string. Opening a day from the list keeps the displayed period.
A fresh visit reads the linked day’s period.
For a declined request in `workforce-hours-day-dialog`, supply the manager’s text in `declineReason` and the employee’s in `reason`.

Pass `manager.viewerId` and `manager.withdraw(item)` to offer **Withdraw change** on that manager’s
own waiting proposals on the proposal’s date. Set `busy` while sending. For `withdrawn`, pass `requestedByName`
and `changes` for the employee’s day. History uses `withdrawnAt` and keeps the original `reason`.

For a manager’s day, set `dashboard` and pass `manager` with `name` and the selected
day’s `comparison.shifts` (or an empty list). Pass `manager.dateLabel` to include the year
when the day falls outside the period’s starting year. The dialog reads the rota from
`view.rotaShifts`. It shows pending changes and disputes from `view.items` above the
recorded times. Pass `staff` to name the manager who proposed a disputed change.
Pass a pending leave notice in `manager.pendingLeave` to show it alongside any time requests. Supply
`manager.history` below the times and `manager.actions` beside **Close**. The dialog hides
these while reading the day and omits **Fix my hours** in this mode.
Pass the signed-in person’s id in `manager.viewerId` for “You proposed”. Set `manager.closed`
for a closed month and pass the name of approved leave in `manager.leave`.
Use `manager.refusal` above the buttons for a refused Edit link or an approval refusal.

For the manager’s list in `workforce-hours-view`, set `dashboard` and pass `manager` with
`people` from the Hours read, `absenceKindName`, `pendingSickLeave` and `href(personId, date)`. Each link emits
`hours-day` with `personId` and `date` on a plain click. At 500 px and up, Everyone has a separate name column.
Omit `personId` for Everyone and set
`onlyDifferences: false` to include ordinary shifts. Listen for `hours-filter` and pass its boolean
`detail` back as `onlyDifferences`. Dashboard records the off position as `/view/all`.
Supply a `personId` to include that person’s
days without shifts through the business day and show worked and rota totals. Set `monthly`
for a calendar month so the current month reads “Worked this month”.
On the till, pass `till-hours-balance` the signed-in person’s hours as `view` and the visitor’s or device’s language as `locale`. Pass `setOpen` to tell the hours controller when the window opens and closes. The hours response includes `totals` for the month selected by `ownBalanceMonth`. The till requests tips only while the window is open.

On the Dashboard, use the `balance` slot below the total for `dashboard-hours-balance`. Pass the dashboard’s `HoursApi` as `api` and the calendar `month` in YYYY-MM format. On Days, pass the selected `personId`. **Open totals** emits `hours-open-totals` with `personId`, `month` and the button as `opener`. On My hours, omit `personId` so the card reads the signed-in person’s totals and opens **My totals** itself.

On Dashboard **My hours**, pass `dayHref(date)` to `workforce-hours-view`, `fixHref` to
`workforce-hours-day-dialog` and `editHref(questionId)` to `workforce-attendance-questions` to draw
each day row and **Fix my hours** as links. A plain click still emits `hours-day`, `fix-entry` or
`attendance-edit`. Without them, as on the till, they are buttons.
`scripts/read-error-retry.test.ts` checks for direct retry controls in Till and Dashboard markup and
Dashboard modules, including common retry translation keys. Its opening comment lists the forms
it misses.

For a shared table, set `loading` while the read is pending and supply a localized
`loadingMessage` for screen readers. Unset, it and the select, expand and collapse labels follow the
page language: Spanish, Catalan (Valencian too), otherwise English. Unset, `filterSearchPlaceholder` and
`filterNoResultsLabel` leave the filter lists' search hint and no-results line to `wt-combobox`, which
follows the page language. Set `readError` with the failure message and a retry
callback that returns the read, so Try again stays busy and keyboard focus moves on as for
`firstReadNotice`. Set `unreachable: true` when you know the box could not be reached. The notice floats over
dimmed rows below their sortable headings, inside the table's frame, or takes the place of the empty message.
With rows, the notice sits 8 px below a `row-refusal`. Without rows, the refusal floats 8 px
below the notice so you can still press Try again.
Use `errorMessage` for a plain error that
takes priority over `readError`. Use `emptyReadMessage` for the empty list sentence.

### Date and time formatting

For a Basque preview, pass `eu-ES` to the shared date, duration, list, money and percentage
formatters. When Chromium lacks Basque data, you still see `2026 urt. 15(a)`, `43,50 €` and
`% 21`. Use `readStateCopy("eu-ES")` for the wait, connection failure and retry labels.
The language stays out of the staff chooser.

Pass `gl-ES` or `gl` to the same shared formatters for Galician. The date fallback reads calendar
days after they have been projected into the display zone. The shared formatters for money,
decimal numbers, percentages and file sizes keep native rounding and group Galician digits
with a no-break space from 1 000. Printed and emailed invoices keep that space too.
Counts in the Orders, Staff and Handover intervals page ranges, Adjustments and filing use the same space in Galician.
In an alert, write `{name:count}` to group a number as `1 310` in Galician or `1.310` in Spanish.
Use plain `{name}` for identifiers so `1310` stays together.
Decimal fields use a comma and keep the digits as typed.
[Shared formatters](shared-pieces.md#helpers)

Use the named functions in `@waitron/shared` with the screen’s locale. Pass the venue’s time zone
when the screen uses venue time. A calendar date like `2026-12-07` keeps its day in every zone.
The [Formats rules](../../DESIGN.md#formats) show the approved wording.

| If you show | Call | English / Spanish |
| --- | --- | --- |
| A month heading | `formatMonthTitle` | December 2026 / Diciembre de 2026 |
| A month in a sentence | `formatMonthInSentence` | December 2026 / diciembre de 2026 |
| A week or closed date range | `formatDateRange` with both days included | 7 – 13 Dec 2026 / 7–13 dic 2026 |
| A date | `formatAbsoluteDate` | 7 Dec 2026 / 7 dic 2026 |
| A date with its year already on screen | `formatDayAndMonth` | 7 Dec / 7 dic |
| A day with its time | `formatRecentMinute` | Today 14:05 / Hoy 14:05 |
| A day alone, relative to today | `formatRecentDate` | Yesterday / Ayer |
| The time of day | `formatClockTime` | 08:04 / 08:04 |
| Two clock times | `formatTimeRange(start, end)` | 10:00–17:00 / 10:00–17:00 |
| A scheduled shift | `formatScheduledShift(shift, locale)` | Mon 7 Dec 22:00–02:00 (+1) / lun 7 dic 22:00–02:00 (+1) |
| A month in a pick list | `formatMonthName(month, locale)` | January / enero |
| A trading day | `formatBusinessDate` | Mon 7 Dec / lun 7 dic |
| The date and time of an event or deadline in email, or on the Dashboard's page for confirming the time zone | `formatAbsoluteTime` | 7 Dec 2026 08:04 / 7 dic 2026 08:04 |

Pass already formatted clock labels to `formatTimeRange`. Use `TIME_RANGE_SEPARATOR` when each
endpoint needs its own markup, such as a `time` element with a `datetime` attribute.
For recorded or scheduled shifts, pass the work date to `shortAttendanceLabel`. Pass the shift’s
start date if the work date is unavailable. Show `22:00–02:00 (+1)` when a dated shift ends the next
day. For recurring opening hours, menu periods and staffing demand, show the clock pair as
`22:00–02:00`.

`formatScheduledShift` takes the stored start and end instants and their offsets in minutes. It
returns separate `date` and `timeRange` labels so a row can wrap between the two.
`shiftWorkLines(shift, locale, zone)` returns one line per positive length with a note,
such as “Cleanup time 00:00–01:00 · Bring the terrace in”. Pass the venue time zone
when the shift’s start and end have different offsets.

Draw a person's own shifts, swaps and time off with `shiftRows`, `swapRows` and `absenceRows`
from `@waitron/workforce/schedule-rows` (on the Dashboard, `@waitron/dashboard-modules/hours-ui`).
Each takes the rows and the locale, and returns a list or its empty sentence. Pass `empty` to put
that sentence inside something of your own, as the Dashboard does with a card. Add
`scheduleRowStyles` and `emptyReadMessageStyles` to the screen's styles, and read shifts for the
dates `scheduleWindow()` gives.

- `shiftRows` leaves out a shift that has ended. `shiftRows` and `swapRows` check the time only when
  your screen draws them; they do not redraw themselves.
- `swapRows` lists every undecided swap it is given, and a decided one while its shift or its return
  shift is still to start. The box stops sending an undecided swap once either shift has started.
  Offers to answer come first.
- Accept shows only on an unanswered offer to this person, while neither week is being changed and
  the offered shift and any return shift are still to start. `accept` is called with the swap's id,
  `busy` disables Accept, and `paused` is your sentence for `swap.shift_unavailable`.

For the two requests a person makes there, a shift offered to a colleague and time off, create one
`ScheduleForms` from `@waitron/workforce/schedule-forms` (on the Dashboard,
`@waitron/dashboard-modules/hours-ui`) and add `scheduleFormStyles` to the screen's styles. Draw
`cover()` and `absence()` where each form goes. It holds both drafts and their unsaved changes,
checks and sends them, and shows each error on its field or above the button. Give it:

- `locale`, called on every draw, and `api`.
- `shifts` and `colleagues`, without the person. Return `undefined` until they are read. When your
  screen next draws, a choice no longer in a list you return is cleared, and so is a shift that has
  started.
- `busy` and `act`, your way of running a write. Do not call `refused` once the screen has left the
  page, even if it has come back since.
- `refusal`, which turns an error into the request field it names, if any, and its sentence.

Heading sizes and the space between sections stay in your screen. `leave` is the page's
unsaved-changes question, for a Back button of your own. The forms do not read or refresh any list.

Calendar and attendance day headings use `formatBusinessDate`. On phone Calendar the whole date
is the day button. Use `formatWeekday(day, locale, style)`, `formatDayNumber(day, locale)` and
`formatMonthName(month, locale, style)` for the individual grid labels. `formatSpokenDate(day, locale)`
returns a full weekday, day, month and year. `formatCalendarCellParts(day, locale, withYear)`
returns the words before and after the visible day number, with the year included by default.

On the Dashboard, write a time zone with `formatVenueZone(timeZone)` from `@waitron/dashboard-kit`,
never as a raw name such as `Europe/Madrid`. It writes "Central European Time" /
"hora de Europa central", keeps `UTC` as it is, and shows a saved zone it cannot read as it was saved.
In alert wording, write the slot as `{timeZone:zone}`. Elsewhere, use `formatZoneName` from
`@waitron/shared`, which gives the short name (`CET`) unless you pass `"longGeneric"`. Emails use the
short name. The stored value and an option's value stay the raw zone name.

Email dates keep the year so they still make sense when read later.

### Date range filters

Use `wt-date-range-filter` for preset date ranges. Give each filter a heading that names
what its dates apply to. The chip opens an anchored menu on the dashboard and a sheet when
you set `bottom-sheet` on the till. The screen owns the dates behind each preset, decides
which bounds are required and applies the filter when it gets `wt-date-preset` or `wt-date-edit`.
Set `badInputMessage` on each required date that uses `EMPTY_REQUIRED` so a partly typed
date keeps its explanation.
When a long preset crowds the other filters, set `chipText` for that preset. The sheet and
accessible label keep the full wording. Leave it unset to show the selected range.

On Bills, set `sliding` with `bottom-sheet`. Put filters before the date in the `before` slot
and the rest in the default slot. Set `--wt-filter-inset` to the page padding so you can scroll
to either edge. The From and To fields stay below the row. The row and the Merged station
controls use [the same edge fades](../../packages/ui/src/edge-fade.ts).

### Full-screen panels and payment controls

Use a full-screen `wt-dialog` for Pay, Cash and invoice details. Keep the order column’s
left edge on wide tills and let the dialog reach the bottom of the window above the keyboard.

Use `guestShareBody` and `guestShareHeading` from `apps/till/src/widgets/guest-share.ts`
for **Your share**. Both the share and the whole bill use `guestTipTiles` for the question
and choices. On the whole bill, keep the dishes and Total visible when the guest reveals
the rates. In landscape, put Total at the top of the column beside the scrolling dishes.
When Pay is docked, pass `docked` to `guestBillPanel` to keep one column in the narrow panel.
Centre **Other amount** just above **No tip**. Show three rates
side by side when they fit and stack them when the text needs more room. Show four
rates in pairs. Use `PanelKeysFit` to fit the tiles above the foot.
Percentages hand the tip back immediately.
The tile for the tip a share opens with stays marked as pressed.
**Other amount** opens the keypad, where **Done** hands back the typed tip.

When a list overflows, pass its element and the available height in pixels to
[`cutThroughRow(list, room, rows)`](../../packages/ui/src/popup-helpers.ts). Use the returned
height for the visible part of the list. The optional CSS selector `rows` defaults to group
headings and options. For a guest bill, pass `"[data-guest-name], .discount > :first-child"`.

Use `wt-full-screen-panel` when your actions need to stay visible while the details scroll. Give
the panel a container with a set height. Put the top bar in `header` and the actions in `footer`.
The default slot scrolls between them. Always set `body-label` so the area has a name when it
becomes a keyboard tab stop. For a modal, put the panel inside `wt-dialog full-screen`. The
dialog's outer body clips its content, so the panel supplies the scrolling. Set the dialog's
`aria-label` and put any heading or description in the panel itself. Send Back through
`requestClose` to keep the dialog's leave check. On a wide till, set `panelInset` on the
dialog to the order column's edge, in pixels, or to where that edge would be when no order is on
show; unset, a full-screen dialog uses
`--wt-dialog-inset-inline-start`. Set `rising` to make the panel a sheet that slides up its own
height from the bottom, white, with a line over its top and down its sides; its handle is `part="handle"`,
so a sheet can take its touch gestures. The panel does not draw what is behind it: for the veil in
place of the scrim, put `sheetBackdropStyles` from `menu-sheet-styles.ts` on the dialog's
`::part(dialog)::backdrop`, as the till's clocking-out window does.

`wt-top-bar`: set `back-label` to the previous screen's name and handle `wt-back` to navigate. Set
`close-label` instead on a full-screen panel that closes rather than goes back; it sends the same
`wt-back`. Set `back-icon` to an icon's name to draw that icon alone, and use `back-label` to name it.
Set `back-disabled` while the editor is saving. The `action` slot holds a named icon button. Set
`wrap-heading` when a long title should wrap onto more lines rather than be cut short; the title
then leaves the same width clear on each side for the Back button and a short label, and its words
are balanced across the lines they take (`text-wrap: balance`). Add `keep-back` on a bar with no
trailing action that takes width (the refund panel's help badge takes none) to keep its Back label whole beside the wrapped title: each side
then takes at least the Back button's width, up to about a third of the bar, and the title wraps to make room while staying centred. A longer label is still cut, and a
trailing action wider than the Back label can pull a long title off centre.
When the bar’s width is less than 18.7 times the title font size, the default title and subtitle
wrap without moving the controls down. Set `single-line` on Order to prevent automatic wrapping.
In a wider bar a long subtitle is cut at its end. Set `subtitle-end` to the last words of `subtitle` to
cut what comes before them first.
`focusHeading()` focuses the heading without making it a Tab stop.
Style `::part(bar)` when the approved screen uses the Back control on a transparent surface.
The till’s `renderDishOptionsPanel` uses `wt-top-bar`’s icon-only Back with the dialog’s leave
check. Pass `remove` with its state and action for editable Table and Counter drafts. Remove and
Done go in the foot, and the stepper goes beside the dish name and price in a rising sheet.
`wt-amount-block` takes the formatted amount in its default slot, a `label` and an optional
`breakdown`.

`wt-sum-lines` takes `lines` (a property only: `{ label, value, detail?, action? }[]`), `total-label`,
`total` and `label`, the list's name for screen readers. Pass every figure already formatted
(`formatMoney`, `formatDayLength`) and the total already added up. It fires no events. A long label
wraps and a figure never does. To change the lines, assign a new array. For the Rota’s hours list,
omit both `total-label` and `total` to leave out the total and its line.
Use `detail` for a note below the label. Set `detailAlign` to `start` for a full-width message
or `end` for a small note aligned under the figure. Set `tone` to `warning` (amber) or
`danger` (red) to colour the label and emphasise the figure. Use `muted` for a secondary
figure alone. Set `detailTone` to `warning` or `danger` to colour the note separately.
For a row action, pass a Lit template in `action` with a link-style `wt-button` whose spoken name
identifies the row.

Use the till’s [`amountPay()`](../../apps/till/src/widgets/amount-pay.ts) for **An amount** and **Tip** in
Table and Counter Pay. Include `amountPayStyles`. Pass the current balance, entered amount and
payer’s receipt choice. For **Tip**, pass the most staff can use as `tipLimit` and set `ownReceipt`
to `null`. Set `padValue` to an empty string until the first key replaces the suggested amount.
The keypad matches the field’s width when it sits below it, and the
notice about a reader taking less than requested is centred above the amount question. Keep
the **Pay** review and Back actions in the caller. Use `partPaidScreen()` for the **Paid** screen
that follows a part payment. It gives the Back label room to fit, with wrapping on narrow panels.

Pass `history: { payments, timeZone }` to [`refundChoices`](../../packages/ui/src/bill-money/way-lines.ts) to show each completed refund once under its choice. Include payments with nothing left to refund. Use `refundWayStyles` for the detail lines. When staff choose the payment separately, use `refundLines` under that payment instead.

Use [`paymentHistory(balance, locale, timeZone)`](../../packages/ui/src/bill-money/history.ts)
for a read-only list in the venue’s time zone. On the Dashboard, pass a fourth argument with the row renderers and `paymentNote(payment)` to show the booking reference under its payment. Omit this function on guest pages. To add controls only to refunds, pass a fourth argument with just the `refund` renderer. Payments and kept tips keep their default rows. Use `refundNote(refund, keptTipOnly)` for the refund’s reason and note. Its second argument is true when the entire refund comes from a kept tip. Return an empty string to omit the note. For a custom status, return an object with `note` and optional `message`, `counted` and `at` fields. On the till and Dashboard, return [`refundOutcome(refund, locale, timeZone, note)`](../../packages/ui/src/bill-money/refund-outcome.ts) for the status and note. For the count alone on Check card payments, use `refundCount(name, at, locale)` with the time of the count. On a read-only bill, include `refundLookupNote(refund, locale, timeZone)` before the reason to show the last SumUp check after the first minute. Use `staffBillBalance(balance, locale)` for the totals with each pending SumUp refund on its own line. Use `message` for the status of an incomplete refund and set `counted` for an amber warning when staff counted it as not refunded. Use `at` to show and sort by the time staff requested the refund, even if the answer came later. If a manager recorded a refund, put their name and recording time in `note`. If they recorded that the refund was not made, include both in `message`. When the bill also holds somebody else’s payment, the list itself starts a booking payment’s refund with “Booking payment · Acme SL”. On a page guests see, pass `false` as the fifth argument to leave that out. On the dashboard, include the drawer name in the note. To set the note with or without row renderers, pass a function with the same arguments as the sixth argument, which replaces `refundNote`. Leave it out on a guest’s page. When a completed refund has `drawer.opening` set to `failed`, the row shows “Drawer didn’t open” above the note and keeps the refunded amount. Put the list and totals inside `<section class="payments">` and include `billHistoryStyles` in the component’s styles.
The amount column shows money received and subtracts completed refunds.
Keeping a tip or using it to pay the bill moves money already received, so its amount appears only in the label. Pass `tipsUsed` with the payments. Each use takes the place of the matching `fromTip` payment and its source refunds marked `forBill`. The payment renderer receives the payment whose `submissionId` matches the use’s `id`, so you can keep its Refund button.

Use [`billTotalPair(label, value, locale)`](../../packages/ui/src/bill-money/balance.ts) inside a definition list for a label and an amount. Pass `null` to show a dash. A decimal string such as `"0.00"` shows the amount in the chosen language.

Use [`amountRemainder()`](../../packages/ui/src/bill-money/balance.ts) with a label, the amount and your money formatter. It shows a dash for an unknown balance and zero for a negative one.

Use [`guestTipChoices()`](../../packages/ui/src/bill-money/guest-tip.ts) with the guest’s wording for Other, the amount before tip, the venue’s rates, the selected percentage, the language and callbacks for a rate and Other. Pass a tip amount object when Other is selected. Supply a No label and callback for phone pills without amounts. No starts selected when neither a percentage nor Other is selected. Set `unanswered: true` beside the No label until the guest answers, so that No does not look chosen.
Pair it with `guestTipStyles`. For the first 0.4 seconds the choices and the till’s No tip ignore pointer input. Keyboard activation stays available.

Use [`typedMoney()`](../../packages/ui/src/bill-money/amount-field.ts) for amounts entered on the till or phone. It accepts up to nine whole digits and two decimal places and returns the amount with two decimal places or `null` for invalid input.

Use [`paymentStatusText(locale, paid, stopRequested)`](../../packages/ui/src/bill-money/part-paid.ts) for the status text. Pass `true` for the last argument once the server accepts a stop request. A confirmed payment takes precedence.

Use [`billPayBalance(balance, locale)`](../../packages/ui/src/bill-money/balance.ts) for the totals in Bills, View payments and the closed receipt. Paid shows the money received. Completed refunds and pending card refunds each have a separate negative row. Overpaid leaves out the amount of a pending refund. Use `refundableOverpaid(balance)` for what a Refund button names, which is the box’s own cash offer once `overpaidInAdvances` is set, and `keepableOverpaid(balance)` for what a Keep as tip button names. The box includes eligible advances in this amount, so it can exceed the refund available. For guest orders, pass the translated “To be returned” as the third argument to `billPayBalance` to replace “Overpaid”.
On the table, use `receivedOnBill(balance)` for Paid, `refundRows(balance, locale)` for both refund rows and `remainingOverpaid(balance, amount)` for Overpaid. Keep `paidOnBill(balance)` for calculations that deduct completed refunds. Moving tip money onto the bill adds nothing to Paid or Refunded. If you show a pending refund on its own row, pass the same refund object in the list `shownSeparately` to `refundRows` (third argument) or `billPayBalance` (fourth). It still reduces Overpaid. Pass the translated label immediately after `shownSeparately` to draw each listed refund in the totals with its tip included. The till and Dashboard do this for refunds waiting for SumUp.
On the till, import the two rows, `billPayBalance` and `paymentHistory` from [`bill-payments-list.ts`](../../apps/till/src/widgets/bill-payments-list.ts). These functions supply the till’s language.
On a cancelled bill, Overpaid includes the remaining tip. Leave out the separate Tip line.
In Pay, pass the submission ID in `host.checkedElsewhere` when the card button already checks that payment.
`paymentsList(host)` keeps payment numbers tied to the original payments and sends the
completed refund’s ID with `bill-refund-acknowledgment`.
Use the same list in **View payments** on a reopened bill so staff can refund a specific payment.
Pass `refundActions` in **View payments** to put the bill’s check and count controls under the waiting SumUp refund. In **Tip**, **Overpaid** and the receipt in **Bills**, pass the same controls as the fifth argument to the till’s `paymentHistory`.

Pass the balance, `busy` and `checkPending` to [`pendingRows()`](../../apps/till/src/widgets/bill-payments-list.ts).
For a pending payment with `entry: "online"`, both the short list and the till’s payment history show **Being paid online**.
Supply `cancelOnline` when staff can take payments. With `stopRequested`, both lists show **Stop requested. Checking the payment…** and hide **Cancel payment**. The till supplies the words through `host.onlineStatus` in the shared history. Keep the amount reserved until the box reports the outcome.
Only a reader row passes the payment’s submission ID to `checkPending`. Supply `countPending` for
**Count as paid** where the box offers the choice. When a counted card covers the balance,
table Pay puts the rows in the `result` slot of `till-paid-screen` to replace the tick.

When a card is still in progress, use [`secondCardPay()`](../../apps/till/src/widgets/quiet-pay.ts)
for Table Pay's second-card question. Pass the header and tender settings, quoted charge, device sheet, payment list and
`secondCardQuestion()` with its Back and Take another actions. The caller handles navigation
and Cash where offered. Only **Take another** submits the card. Pass `boxOffline` to the panel and as the fourth argument to `secondCardQuestion()` to disable Cash and Take another while the box cannot answer.

Place your `wt-button` actions in `wt-foot-button-bar`. It stacks them by default; `layout="row"`
sets them side by side, makes every visible button on a line as tall as the line, and wraps one
that does not fit unless `--wt-foot-actions-wrap` is `nowrap`. Each button's words are balanced
across the lines they take (`text-wrap: balance`).
A ghost button in the `link` slot goes below the main actions. A line in the `message` slot, such
as `formMessage(message, "message")`, goes above them as its own row of the `footer` part's grid,
outside the actions' row, under the foot's top line and 12 px above the actions. A window whose
refusal comes from a `wt-form-actions` puts that row in the slot (`slot="message"`): there it
draws only its line, laid out in place, and takes no room without one. Set `--wt-foot-padding-bottom` when the surrounding screen supplies its
own bottom inset. Set `--wt-foot-content-max-width` on a full-width foot to centre its contents at
that width while its top border still spans the screen; on a narrower screen the sides keep
`--wt-space-4`. Use the `footer` part to remove the top border when the buttons share the sheet's
surface; a rule on that part that puts the link in a column beside the actions assumes the foot
holds only the actions and the link.

In the till's `screens/order-column.ts`, pass `orderColumn` the top bar, rows and foot. The menu
callback receives whether to hide the menu. Keep the menu mounted so you keep the search when
you switch views. On a table, give the rows a `draft-title` heading when you supply a menu.
The editable Counter basket draws that heading before the first unsent dish. Later rounds keep their own headings.
A paid Counter order passes an empty menu on a wide till to keep its column at the right, and puts the
`draft-title` ID on its title in the top bar.
On the Counter, pass `counter` with `headScrolls` and `round`, and give the heading the ID
`counter-title`. The phone menu covers the order while the dishes and payment controls stay
in place and ignore input. Pass `nothing` as the column label when there is no zone name. Use
`columnInsets` and `placeColumnPanels` with the screen's render root and width flag.
On a wide order, the shell’s `order-controls` part uses `orderColumnWidth` to fit the bar below the order.
Pass the title and bill actions to `orderTopBar`. Set `inert` while the menu covers the order.
For the arrow, pass `back: orderBack(place, disabled, open)`. Use the destination’s name or an
empty string for All zones. Pass the same `back` to `menuSwitcher` on a phone while the order is empty.
Set `CounterFoot.menuInSheet` when you edit a Counter order with the menu in a sheet so the payment panel leaves weighing to the sheet.
A `RefusalFoot`'s `steps` option names the container holding the screen's next step: the lowest
primary button shown in it is scrolled clear of the refusal. A foot given `drawsLine: true` draws
the red line in its foot bar instead of the floating box; the table's and the Counter's orders do,
and the Counter's order gives no `steps`, so a refusal leaves its dishes where they were scrolled.
When an open section disappears, the menu sends `menu-section-missing`. The order foot cancels
the event to show the message above its buttons. Otherwise the menu shows a dismissible box.
A press on the order or a change in the menu, including a search, clears the line.
For the top bar's actions, give `orderBillSheet` in `screens/order-bill-sheet.ts` the heading,
rows and placement callback. Pass `description` to `billActionRow` to put a reason below the label.
You can put a nested menu before the rows. Include
`orderBillSheetStyles` once, either directly or through `billControlStyles`.
For a collection name, use `till-bill-name-dialog` with `counter` and the current name in
`value`. This keeps Save unavailable for a blank name. A table bill can still lose its name.

Use the till's `renderOrderFoot()` for order actions. On a pay-first counter, pass `preferPay` to
put **Send** without a count before **Pay**. Use `payPrimary` to highlight **Pay** when available.
On a pay-later counter, leave `preferPay` off to show **Pay** before **Send** and its dish count.
On a table order, keep **Pay** on the left and **Send** on the right. The primary button gets 1.3 times the width of the other button.
**Reopen bill** and **Finish table** follow the same widths.
Set `CounterFoot.sendLoading` while the till sends the order. The shared foot shows the spinner on **Send**.
Set `CounterFoot.payAmountPending` to centre the label without the amount while Pay remains available to open the payment window.
For a sent Counter order you can edit, pass its balance as `sentBalance` to `billOrderTotals`.
This shows the payment breakdown without adding refund controls to the order.
A reopened bill’s own screen offers **Refund** and **Keep as tip** in `billOrderTotals` and **Close** in its foot, as a table does.
While Pay opens or Keep as tip saves, set `BillDiscountsView.busy` and disable `orderBack`.
Reserve `moneyMoves` for payment activity that hides the option to put an item back.
On tables and at the Counter, the last line uses the title size for both the label and the amount
when the bill has money left to pay or an overpayment. Total and Paid stay at body size.

When an open bill has nothing left to pay, pass `closes` to draw **Print receipt** and **Email
receipt** in place of **Pay** and **Send**. With neither `print` nor `email`, the foot draws **Close bill**
under a line saying the receipt cannot be printed or emailed. Set `waiting` to grey the buttons. At a
table and at the Counter, `closes.invoice` draws Pay's invoice line above the buttons, which then say
**Print invoice** and **Email invoice**, when the bill closes as a full invoice (at a table, a reopened bill keeps its own closing buttons under the line); while the buttons wait, **Change** and **Receipt instead** fade and do nothing. On the
Counter pass `CounterFoot.closes`, with `saves` when Pay's checks and save come first.

On a reopened bill with money left to pay or give back, pass `reopened` to draw **Close** in place of
**Send**. Its `waiting` greys the button.
On a table's closed bill with money still to pay, pass `reopened` with `reopens` to draw **Reopen bill** instead,
beside **Finish table** or alone.

For a table ready to finish, pass `onFinish`
and set `payAmount` and `sendCount` to `null`. The footer uses the main button for **Finish table**.
Keep the table order's action size at the `wt-foot-button-bar` default of 52 px at both widths.
On an editable table order with nothing to send, pass `sendCount: 0` to keep **Send** disabled.
Place the table balance in the dock above the buttons so it stays in view as the order scrolls.
Show ready dishes in the order’s standing status bar. Keep the Bill requested notice beside Undo,
above the buttons and clear of the dishes.
The brief notice hides while the columns fit above the on-screen keyboard. When you
change the footer actions, `OrderFootPresses` ignores presses for 400 ms, or 800 ms when
**Finish table** replaces the buttons that close a bill. Changing the amount alone leaves Pay
available. Keep the notice close button and Undo outside the action bar.

In an open category, `till-menu-browser` gives each nested section its own heading and shortcut.
Home keeps the venue's explicit shortcuts and top-level dishes. For a heading jump, use
[`scrollSource`](../../packages/ui/src/menu-jump.ts) to find the scrolling ancestor across slots
and shadow roots. Pass the heading, scrolling element (the document's `scrollingElement` for a
page) and pinned header height in pixels to `jumpToMenuHeading`. Give the heading `tabindex="-1"`
so the jump can move focus to it.

When a wide table's menu can start another round, give `till-menu-browser` an `openRoundFor`
callback. It opens the editable bill and runs the supplied dish pick on the new bill's menu. The
same picker takes care of quantities and modifiers there.

Use [`OrderMenuBrowser`](../../apps/till/src/widgets/order-menu-browser.ts) to render the full
dish browser in Counter and Table Order. Keep one instance per screen so it can reuse the selected
menu's filtered and unfiltered dish lists. Pass the screen's menu eligibility, draft lock,
last-orders state and tile settings to `render()`. The screen can omit the menu picker and still
show set menus held by the bill. For the Counter, pass the saved unsent line IDs in
`mergeableIds` with `mergeUnitDishes`. Another tap can increase a matching line from the same
menu version. Leave out saved lines in a later round and any line whose send status is unknown.

When a dish tap, the options sheet's **Add** or the dish information's **Add** is refused because
the order's edits are locked (`store.editsLocked`) and the pick does not go to a new round through
`openRoundFor`, `till-menu-browser` dispatches `order-edit-refused`: bubbling, composed, with no
detail. `till-tender-pay` dispatches it
when a weighed dish's options sheet's **Add** is refused that way. A refusal while the order is only
sending dispatches nothing. The till app listens only on the Counter: it shows the refusal in its
band when the band is empty, and takes it down when the lock ends unless the band was written since.

On the till, a screen that puts its foot's main button last on a sideways phone reads the turn from
`SidewaysFoot` (`apps/till/src/widgets/sideways-foot.ts`), not from its own media query, and orders
the buttons with `mainLast(sideways, main, ...others)` from the same file. Give `SidewaysFoot` the
start of the foot buttons' `data-` attribute; it follows only a `wt-button` placed directly in a
`wt-foot-button-bar` in the screen's own shadow tree. If such a button carrying that attribute held
focus when an update began, and, once the new button with the same attribute name has drawn, nothing
in the screen's own shadow tree holds focus, it focuses that new button. Focus on the screen's
slotted content, or elsewhere on the page, counts as nothing held. A new button drawn disabled is
focused by the first later update that finds it enabled, unless an update before then finds focus
anywhere else on the page.

In the till’s More menu, set `FloorMenuLayer.parent` when Back should open another step.
For example, the counter list returns to **This device**. Mark the current choice with
`selected`, including **Ask each time** when you have no saved counter.

For a bill or Find, pass `refundChoices` the offers, payments, selected id, busy flag and selection callback. Use `cash` for Cash, `outside_waitron` for Outside Waitron and the payment id for a card. Pass the requested amount to cap the displayed limits. A single available method appears as text when it is the only offer.

When the box supplies refund destinations, use [`refundChoices(offers, payments, options)`](../../packages/ui/src/bill-money/way-lines.ts). Pass the staff language (`locale`), selected id (`chosen`), a refusal formatter (`reason`) and a callback that receives the selected offer (`choose`). Set `requested` to cap each limit and `busy` to disable choices during submission. For a required choice, pass the translated `requiredLabel` and set `invalid` after a missed choice. Pass the drawer chooser as `afterCash` to show it directly below Cash while Cash is selected, and [`outsideNote()`](../../packages/ui/src/bill-money/outside-note.ts) as `afterOutside` while Outside Waitron is selected. `outsideNote()` takes `locale`, `value`, `busy` and a `change(value)` callback. It holds up to 200 characters and is named `outside-note`. Pass `name` and `autocomplete` to replace the defaults, and `keydown` to handle Enter. Send the text trimmed, and only when it is not empty. Set `busy` while a refund sent outside Waitron has no answer, even when the note is empty.

To name whose money each choice returns, pass [`whoseMoney(payments, locale, requested)`](../../packages/ui/src/bill-money/whose-money.ts) as `detail`. It returns a function that takes an offer. Pass all the bill’s payments. On a bill that holds a booking’s payment and somebody else’s, it names the payer, or each payer with their amount. By default it leaves a single payer unnamed. Pass `true` as the fourth argument to name a lone booking payer when you ask how to deliver the corrected document. Include `refundWayStyles` after `wayLinesStyles` to show the name at the normal text size and colour. `uncountedCash(payments, cash, amount)` is true when none of the cash returned entered a drawer or a float. `payoutParts(payments, offer, amount)` splits an amount across the offer’s payments: cash first, then cards, then booking payments. Pass `"as-offered"` as the fourth argument to keep the order of the offer. `payerAmounts(parts, locale)` lists each payer with their amount, such as “Guests €5.00 · Acme SL €3.00”, the first repaid first, and nothing for a single payer. Include `refundWayStyles` or `dotPartStyles` so a name and its amount stay together.

Pass [`cashFrom()`](../../packages/ui/src/bill-money/cash-from.ts) as `afterCash` when staff choose a drawer. Supply `locale`, the available `drawers` (each with `id` and `name`), the selected `value`, `busy` and a `choose(id)` callback. For booking refunds, use `wayLines()` with Cash and Outside Waitron. Start on the original method, or neither for mixed methods. Select the original drawer only when it is shared and still available. Pass **Cash from** as `drawerLabel` to keep your drawer order. If the payment came from outside, switching to Cash selects the only drawer or the last one used when still available. Keep both fields through Back and sign-in. Send only the selected method’s field. For other refunds, start with the only drawer when there is one, otherwise with `readRefundDrawer(drawers) ?? ""`. Block submission on an empty value and set `attempted` to turn the empty field red. Keep the chosen drawer if it leaves the list, and send it. When the box refuses it (`drawer.assignment_changed`), clear the value and set both `unavailable` and `attempted` to show the reason under the field. After a successful refund, call `rememberRefundDrawer(id)`. The list holds only drawers, sorted by label in the page language unless you pass `drawerLabel`. With no drawer to list, leave the field out. Send the drawer already chosen, or `"none"` if there is none. `"none"` leaves the last drawer in memory. If the box refused the last drawer, say so in the form’s message. The bill's Refund, Bills and the refund in the dashboard’s Orders also leave the field out for cash that never entered a drawer or a float, and always send `"none"` for it. In Record a payment, start with neither method selected. For Cash, pass the translated **Cash to** as `drawerLabel` to list only drawers in the order supplied. Select a sole drawer. For Outside Waitron, show `outsideNote()`. With no drawers, show Outside Waitron as text above the note. If the last drawer disappears, show the warning above the buttons.

For rows you build yourself, pass [`wayLines(rows, chosen, locale, options)`](../../packages/ui/src/bill-money/way-lines.ts) the rows in display order and the selected row’s id. Include `wayLinesStyles` for the Give money back layout on the dashboard and till. The till’s tip sheet keeps its own layout. Pass the staff member’s language as `locale`. It sets the group’s spoken name and the limits. Give each row an `id`, a `name` and a `choose` callback. Pass `most` for a limit or omit it for a whole refund. Set `invalid` to mark every border in red and give the group a spoken prompt. Pass `requiredLabel` to supply that prompt even before submission. Pass `detail` only when a method needs a line under its name. A single row without a reason shows its name as plain text. Pass a `field` on a row to show it below the tile or plain text. A reason disables that row and appears beneath it. The group has a spoken name only. Pass `label` to replace the default Refund method. Pass `busy` to disable all choices while submitting.

`wt-choice-tile` exposes its own pressed state and native click, so a group can allow one choice or
several without changing the tile. For a plain tile with the tick at the end, `centered` keeps the
label in the middle and reserves equal space on both sides. With `check-position="hidden"`,
the centered label has no side padding. Whole words count towards the tile's
minimum width. For two choices, use a wrapping flex group with
two equal halves (`flex: 1 1 calc(50% - var(--wt-space-2) / 2)` for a gap of `--wt-space-2`)
so a long word can move a tile to the next line. On Cash in or out, the sideways keypad leaves a fixed
column. The screen limits the label, its padding and the tick to a share of that column’s width.
`check-position="none"` is for an immediate action and, on a tile
that is not a pill, drops the pressed state too; `check-position="hidden"` draws no tick but keeps
it. An enabled immediate tile in the default or large size starts with room for its label and the widest
unbroken part of its hint, then gives the hint the remaining width. Both can wrap in a narrow
tile. On a default-size tile that shows whether it is picked, `hint-drops` puts the hint on its own
line under the label when the label's longest word has no room beside it, as on a dish's sizes. A hint wider than the tile wraps there.
Set `.hintSuffix` to append text to a nonempty hint. Style that text with `::part(hint-suffix)`. Mark a swatch in the `leading` slot `aria-hidden="true"`. A row that opens more choices
carries `aria-expanded`, and the tile passes it to its button. On a row that opens a further
step, `chevron` draws a › at the row's end, after the hint and hidden from screen readers, as Find
a bill's actions, the found receipt's rows and Fix my hours' choices do. A tile whose label is a sign, such
as "…", is named with `accessible-name`, which its button speaks instead of the label and hint.
Set `busy` on a tile waiting on its own press instead of disabling it, so the focus on it is kept:
its button stays focusable, is announced as busy and unavailable (`aria-busy`, `aria-disabled`),
and ignores taps, Enter and Space, including a tap or key press begun while busy and ended after.
Set `round-check` to show a bordered circle in the check's place. The selected tile fills the
circle and shows its tick. A dish assigned to another guest uses `check-position="none"` and
names the guest in `hint`.

`togglePill` and `togglePillStyles` (`packages/ui/src/toggle-pill.ts`): put the pills in a
`role="group"` element with an accessible name and the `toggle-pills` class. Each pill is a native
`aria-pressed` button in the caller's own root, so the caller keeps its field name, error id,
disabled state and focus. A pill another choice switched on is `derived`, with an optional `hint`.
Set `tickAtEnd` to put the check after the label, as on the till's guest allergen buttons.

For the till menu's section shortcuts, use `togglePillStyles` with plain action buttons.
A jump moves focus to a heading and has no pressed state. The customer menu uses links and
marks the current section instead.

`allergenChoices` takes a callback that supplies pill options for each allergen. It draws its mark
unless the caller supplies an empty `icon`, as the text-only menu filter does. Use `renderKinds`
for the group under a selected cereal or nut pill. Set `columns: 2` with `allergenGridStyles` and
the `allergen-grid` class to put the kind group beneath the whole row. Use `allergen-fieldset` for
the till's caps group label. The grid's off buttons use a pale fill and a transparent border. The
labels wrap at whole words.
The Dashboard keeps the product picker's field label and wrapping group. `allergenKindChoices`
takes `gluten` or `nuts` and a callback for the options of each kind. Callers own labels,
selections and what a press does.

`GuestAllergenGrid` from `@waitron/ui/src/guest-allergen-grid.js` draws those buttons for one guest.
Give it your element and a function returning the locale. Draw its `measure()` once beside the grid,
and set `data-single-column` on the grid while its `columns` is 1. Leave `toggleKind` out of
`choices()` when you keep only the allergens. No kinds are then drawn. With `toggleKind`, also draw
a hidden element with the id `allergy-required` that says a choice is required. Each kind group uses
it as its description.

`choiceChip` and `choiceChipStyles` (`packages/ui/src/components/choice-chip.ts`): the host adopts
`choiceChipStyles`. The chip lists its `choices` in a menu, or in a bottom sheet with `sheet`, and
calls `choose` with the picked key. `chipText` replaces the chosen choice's label on the trigger. A
choice's optional `lang` marks its label with that language, and the trigger's text while it is
chosen and no `chipText` is set; a choice without one inherits the language around it. The
trigger's spoken name is `label`, not its text. For a read-only value beside those controls,
use `span.chip` with the same styles, as on the default kitchen station.

On a till PIN step, include `pinCirclesStyles` and call `pinCircles({ typed, sent, prompt, line, countdown })` above the keypad. Pass digit counts for `typed` and `sent`. A wrong PIN replaces the prompt with `line` as an alert and turns the circles red. If you cleared the entry, the circles still show how many digits you sent. Pass the seconds left as `countdown`. They appear beside the alert, hidden from screen readers. Use `pinLine({ prompt, line, countdown })` alone above the email code boxes. When Save has its own refusal, put `pinCountdown(seconds)` beside the message above Save.

Create `new PinShake(this)` once on the host and call its `shake()` for each wrong PIN. The dots shake for 300 ms unless motion is reduced. Typing clears the refusal and stops the shake. When two new PINs differ, call `shake()`, pass the message as `line` and use the length of the second entry for `sent`.

On a screen that shows today's shift, adopt `todayShiftStyles` and pass the result of `readTodayShifts(api)` and the current time to `todayShiftBox`.

For two entries of a new PIN, use `NewPinStep` from `apps/till/src/widgets/till-new-pin-step.ts`.
Pass the host's redraw callback and call `advance(draft)` on Next or Save. Use `repeating` to choose
the prompt. A mismatch starts a fresh pair. Call `reset()` when the person goes back or the box
refuses the save. The host owns the keypad, the refusal message and the write.

For an emailed code on the till, adopt `emailCodeDotsStyles` and pass the digits typed to
`emailCodeDots(code)`. The display holds six boxes from the first render. Give the entry prompt
and any refusal on the line above it. `TillPinRecoveryScreen` supplies that line for Forgot PIN and
for setting a first PIN from an invitation. It chooses the prompt from the selected person’s
invitation status and uses the same email refusal in both flows.

The till keypad's `compact` is set through `apps/till/src/widgets/compact-keys.ts` (`PanelKeysFit`,
`DialogKeysFit`). An `amountEntry` field over a compact keypad is no wider than the keypad; pass
`wideField` to keep it as wide as its form. A centred one is as wide as what holds it. The keypad's optional `locale` writes its decimal key in
that language (default: the staff's); the keys' spoken names stay in the staff's language and are
marked with it.

Do not write your own group of `aria-pressed` buttons: use `wt-segmented-control` for one choice and
round pills (`togglePill`) for several at once. `scripts/choice-controls.test.ts` holds each product
file that still draws such a group to its number of them and refuses a new file. It reads literal
template and string text. It misses markup built at run time, a group swapped for another in a
listed file, and a button template in a helper called from a list callback. The changed-dish check
looks for the shared bar's opening tag in the file. The dialog's Chromium test checks that each
discount in a several-discount sheet has its own named radio group.

`wt-segmented-control` draws its choices at `--wt-font-size-md`. On rows that stay in view, it
balances labels that wrap and uses less side padding on a phone to leave longer words room.
A row with `scroll-overflow` keeps standard wrapping and side padding.
Use `invalid` to mark a missing choice in red without a sentence. This control also accepts
`EMPTY_REQUIRED` in `error` for the same result. A refusal in `error` displays its message.
To let the group follow a value, give it a first option with `value: ""`
and `inherited: true`, the current `inheritedValue`, and a localised `inherited-suffix`. By default
the arrows and Home/End move focus and emit `wt-change`; Enter and Space activate without reaching
an enclosing form's save handler. Set `reselect` to send `wt-change` when the current choice is
activated again. Set `manual-activation` when opening a choice takes a read or changes the address,
or when a committed choice closes the menu that holds the bar: the arrows only move focus, and the
bar stops the committing click, so the menu's owner closes it and returns focus to its trigger. Use
`focusOption(value)` to return focus to a choice after replacing its layout. Set `required` on a
group the person must answer: its visible label then ends with the shared red star, 4 px after it
(`fieldFeedbackStyles`), and the group says it is required to assistive technology; a group with
`hide-label` draws no star. For a missing choice, set `invalid` or pass `EMPTY_REQUIRED` as
`error`. The label and button borders turn red. The group and the button in the tab order
report the error without a message.

A `wt-row-actions` containing exactly one directly slotted button marked `data-action="delete"`
uses its trigger as a trash button. Give that action a localized `aria-label` naming the row,
such as “Delete: Starters”, and register the `bin` icon in the application. The trigger invokes
the action's native button, so its disabled and loading states still refuse the action. `show()`
does nothing in this mode. A sole Remove or a mixed set of actions keeps the popup.

In Cloud, import `@waitron-io/ui-core/components/wt-disclosure` for a folding section
and `@waitron-io/ui-core/components/dashboard-status-dot` for a status dot.
In Waitron, keep using `@waitron/ui/src/components/wt-disclosure.js` and Dashboard's
`widgets/status-dot.js`. Put the dot beside a status word. The word carries the meaning for screen readers.
Set `tone` to `success`, `warning`, `danger`, `primary`, `muted`, `hollow` or `busy`.
Use `busy` for a spinner and `hollow` for an empty ring.

`wt-disclosure`'s `whenSettled()` promise waits through retargeting and interrupted toggles; it also
resolves when motion is reduced, an error exposes the body immediately, or the component is
disconnected. Keep links and actions in the body. `scripts/shared-disclosures.test.ts` checks literal
opening tags in app and package TypeScript source. The certificate pages use native details so you
can open them before the app loads.

What each element sends, and what its code does not show at a glance:

- `wt-button`: `aria-label`, `aria-description`, `aria-haspopup`, `aria-expanded` and `aria-invalid`
  are forwarded to the inner `<button>`. With `href`, the inner link receives `aria-label` and `aria-current`. Native `click`.
- `wt-icon-button`: `.pressed` is a property only: omit it for an action, set `false` or `true` for a
  toggle; the consumer sets it.
- `wt-card`: `cardFrameStyles` and `cardRaisedStyles` export its frame for a component drawn as a
  card, as `wt-disclosure card` is.
- `wt-disclosure`: `summaryFields` is drawn in place of `summary`, and `summaryRows` in place of
  both; `has-error` forces the section open and makes the header inert. `wt-toggle` — `{ open }`.
  Use `leading-marker` for a heading whose far end holds a count, as on Till Order’s Done section.
  It draws the same fixed-size fold triangle as `wt-course-heading`.
  A touch tap leaves the heading at its resting background. Mouse hover adds a tint, and keyboard
  focus still draws the shared ring. Set `--wt-disclosure-header-bg` on the disclosure when its
  resting heading needs a fill, as on Till’s set-menu bill and floor table list.
- Add `alternativeDividerStyles` from `@waitron/ui/src/alternative-divider.js` to draw a translated
  “or” in a paragraph with `class="alternative-divider"`. The styles draw the rules beside the word.
  Set `--wt-alternative-divider-margin` when the parent already provides vertical spacing.
- `wt-count-badge`: it has no accessible name, so the control it decorates must say the count.
  Set `--wt-count-line-height` and `--wt-count-min-width` on the badge to fit a compact space. Both default to `--wt-space-5`.
  The Dashboard menu draws it 18 px tall, or 14 px on a folded section’s icon.
  On phone menu tiles, the till sets a 20 px line height on the `badge` part to clear the dish name.
- `wt-banner`: the host takes `role="status"` unless given a role. For a button action, set `action-loading` to show the spinner and keep focus on the button while it waits. Set `action-disabled` to keep the action visible while it is unavailable. With `action-label` and `action-href`, the action is a native link. Its click bubbles without firing `wt-banner-action`. On the strip, `tone="warning"`
  shows a warning triangle and semibold 15 px text on the warning tint. The icon slot can replace
  the triangle. On the same strip, `tone="neutral"`
  uses the neutral badge tint, bold 18 px text and a minimum height of 52 px without an accent
  stripe or bottom border. With `variant="panel"`, the title wraps beside the action. If a word
  would split, the action moves to the right of the next line. `wt-banner-action` — `{}`
  (the click is stopped). `variant="floating-dismissible"` defaults to `role="alert"`; without a
  localized `close-label` it has no Close. Set `tone="error"` for a red refusal. The other
  tones use the strip’s background and text colours, with `info` as the default.
  Only `warning` and `error` show the triangle. Use `wt-toast` for success messages.
  On a Dashboard list, put it in a positioned container below
  the toolbar, where it floats over the rows. On the till, `RefusalBox` places it above the
  Counter list’s New order bar. On the floor, use `RefusalFoot` with `inStack: true` so
  `FloorRefusalBox` can place the app’s boxes and the floor’s own message together. Close uses a thin
  16 px mark and a 44 px target. If a till refusal is transient, its `RefusalBox` clear callback
  returns `false` so it preserves the last closed app error.
  Pass additional refusals to `RefusalBox.render` after `tabCovered`. Give each its own `value`,
  message (`said`) and optional `close` callback. Pay uses the notice or amount warning as its value.
  On the Bills list, use `RefusalFoot` with `inStack: true` and pass its boxes to `localRefusals` above any late card decline.
  For a receipt or refund acknowledgment, pass the page message through the default slot of `till-ticket-view` or
  `till-refund-acknowledgment`. It appears above the receipt or refund actions.
  For a board or schedule, include `localRefusalStyles` and pass each `refusalBox` to `localRefusals`. Give each box a `close` callback and a `resting` target for focus.
  `holds` says what its message slot holds. `sentence`, the default, is one message, however many
  sentences, with or without a link: the warning sign and Close are centred on the box, and the words
  keep at least 4 px clear above and below. `parts` is for a button, or a second, separate message under a
  dividing line: the sign and Close are at the top, level with the first line, with 10 px clear above
  and below. In a browser without `anchor-scope`, `parts` centres both.
  `--wt-floating-refusal-font-size` sets the words' size, by default `--wt-font-size-md`.
  Handle `wt-close` — `{}` — to clear the message.
  Only a suggestion strip takes a second button in `slot="secondary"`. Handle its click directly. The main action keeps its usual event or link.
- `ListRefusalActions`: give it the list's selector and a callback that clears the action
  message. The fifth argument to `render` sets the tone and defaults to `error`.
  Add its styles to the host and render the message at the list boundary,
  using `row-refusal` for `wt-data-table` to keep its headings clear. For a refusal inside an open
  editor, render it at the top of the editor's scrolling body so it floats over the content.
  Pass a predicate as the optional fourth constructor argument to keep the message through events
  such as the table’s initial query.
  The controller handles Close and list menu, search, filter, sort and selection changes. Close
  keeps the parent editor open and focuses the list’s direct heading, the page heading, or the
  list itself without scrolling. Call `clear()` from separate toolbar controls. Pass
  `false` as the fourth argument to `render` when the message already appeared in an alert.
  For a save that fails after its window closed, use
  `ListRefusalActions.closeAndFocus(event, clear, target)` to dismiss the message and focus the
  current page heading without passing Close to the enclosing window.
  A list read owns its own feedback.
- `wt-master-key-box`: nothing is drawn until `copy` and `masterKey` are set; the screen owns the
  button that carries on. Download, Print and Copy use the shared tools row. Call `download()` to start the same download as the button when the PDF is ready. Set `copy.downloaded` for a status message below the buttons in the same place as
  `copy.copied` when the download starts. `wt-master-key-used` — `{ action }`, for Download, a Print whose window
  opened and a Copy the browser accepted. A refused Copy or Print shows `copyFailed` or
  `printFailed` on the shared red line above the buttons.
  Add `packWarningStyles` to the containing screen for rounded warning strips with normal-weight message text.
  When Setup loses the reply containing the pack, [`replacementPack`](../../packages/dashboard-kit/src/replacement-pack.ts)
  takes the administrator’s email, a fresh password and the cover language. It returns the confirmed
  key, PDF and a `signOut` function. Pass the key, its name and a URL for the PDF to the same box.
  The screen owns the URL. Call `signOut` after rendering the key, even if the screen closed before
  it could render. If sign-out fails, keep the key visible and retry only `signOut`.
- `wt-master-key-input`: Scan and Choose PDF sit together on the left and stack at full width on a narrow phone when they do not fit. Put a hint in `slot="hint"` to show it between the field and the buttons. Set `readPack` to `loadRecoveryPackReader` and `maxPdfBytes` to
  `MAX_PACK_PDF`: until it is set every PDF is refused. Nothing is drawn until `copy` is set
  (`MASTER_KEY_FIELD_WORDS`). The field calls `wrongKey(null)` for a mistyped 28-symbol key. A server's refusal of the key goes in `error`, worded by the host and
  cleared on `wt-change`. A test awaits `pdfRead` rather than polling. It stops its scanner's
  `wt-qr-read` and `wt-qr-unavailable` at the scanner, and every inner event. `wt-change` —
  `{ masterKey? }`, only while the field holds a whole key. `fill(key)` shows a key the host already
  holds and counts it as unsaved. Pass `{ openedWith: true }` for a key the form opened with.
- `wt-qr-scanner`: every word comes from the caller. It keeps reading after every code until
  `stop()`, so a caller that refuses a code sets `message` and lets it go on.
  The shared red line appears below the video. `freeze()` stops it
  as `stop()` does and leaves the last picture on the video. `canFilm()` says
  whether the browser has `getUserMedia`. A subclass overrides the protected `onFrame(text)`, as the
  till's `till-equipment-scanner` does. `wt-qr-read` — `{ text }`, again on later frames;
  `wt-qr-unavailable` — `{ reason: "unsupported" | "refused" | "failed" }`.
- `wt-choice-row`: only the last `wt-choice-row` in its parent (`:last-of-type`) draws a bottom line,
  and a hidden row still counts as first or last. `href` makes the row a native link.
  `new-tab` opens that link in a new tab and draws `wt-icon` `open-in-new` in place of the arrow;
  `new-tab-label` is that icon's spoken text, "(opens in a new tab)" in the caller's language:
  `NEW_TAB_LINK_LABELS` with its `{label}` left empty and the space trimmed. Neither does anything without `href`.
- `wt-toast`: `close-label` is required. `show()` restarts the countdown, which is how to re-announce
  an identical message. Pressing the `action` slot's control neither closes the toast nor fires
  `wt-activate`. A notice action sits beside the message while there is room for the text,
  then moves below it. An open toast is not drawn while a `wt-dialog` or `wt-modal` it is not inside is
  open. An info notice has a thin border all round; an error notice also has a wide red starting edge.
  `variant="bar"` is the Undo bar, with `duration=0` for caller-controlled expiry. Station, Pass Ready and Pass Fire use `duration=5000` and clear the offer on `wt-close`. Positioning
  belongs to the consumer. `wt-activate` — `{}`; `wt-close` — `{}`.
- For a dashboard confirmation, render `pageToast(open, message, dismiss)` with `pageToastStyles`. Call `syncPageToast` on the toast in `updated()`. Clear the open flag in `dismiss`, which handles `wt-close`. In a module, import from `@waitron/ui/src/page-toast.js` and pass the translated close label as the fourth argument.
- For a file the box prepares in the background, extend `DownloadNotice`. Give it the live topic, the
  query, a `pressMemory` key and the `data-test` names of its notice and button. Call `watch(allowed)`
  after sign-in, `clear()` at sign-out, and draw `view()` in the shell. When the box answers a
  press on **Download**, call the press memory's `remember(id)` with the file's id. Set `requestEnds`
  to `true` if the box stops reporting `fileRequestedByYou` when a download breaks off. If the box
  refuses the read with `node.operation_page_required`, the notice stops reading until the next
  `watch(true)`. For Invoices, pass `MonthDownloadNotice.watchLine` to the screen as `refusalLine`.
  While the reason is visible, `lineVisible` hides the floating refusal. Backups dismisses its
  refusal notice when the page shows the reason, even if you leave the page later.
- `wt-notice`: the host takes `role="status"` unless given a role, hides itself (`hidden`) when its
  time is up and paints no colour of its own. `wt-notice-gone` — `{}`, not `wt-close`, which a dialog
  around it sends.
- Dashboard `fontPicker` wraps `wt-file-input`. Pass the field name, label, error, disabled state and
  selected file. Set `hasFont` for a saved font even when there is no local file. The picker shares
  the Customer menu upload and refusal wording. In Appearance, show the stored filename in Typeface and keep the picker compact. Its `onPick` callback receives the first file or
  `undefined`. If you receive a file, pass it and your family naming function to `readFont`. It returns an error or the
  hash, base64 data and loaded face. Your editor decides whether the result still belongs to the draft.
- `wt-file-input`: with `trigger`, pass the same disabled state to the slotted button. The caller
  uploads the files. `wt-change` — `{ files }`.
- `wt-input`: a `password` field that names no `autocomplete` gets `new-password`, a `search` field
  `off`. Set `spellcheck`, `autocorrect` and `autocapitalize` off on a field holding a code, key, tax
  number or printer address. `active` draws the focused look without focus, for the field a keypad
  types into. `wt-change` — `{ value }`.
  Use `suggestion` on an enabled, filled input. Its text joins the native input’s accessible description. On focus the label keeps its usual colour and the line changes. The caller owns the value and the Undo button.
- `wt-textarea`: Enter inserts a newline; `submitOnEnter` acts only on single-line inputs.
- `wt-price-input`: `unit` is also the unit button's accessible name, so supply one. `disabled` locks
  the amount and the unit button; `readonly` holds just the amount. An empty `locale` draws no euro
  sign; a dashboard or till form sets `currentLocale()`. The app registers `chevron-down`. A host that
  lays it out narrower than its box lets it run under its neighbour; give such money fields
  `min-width: min-content`. `wt-change` — `{ value }`; `wt-unit-click` — `{}`.
- `wt-number-stepper`: set translated `decreaseLabel` and `increaseLabel`; the app registers `minus`
  and `plus`. Typing emits exactly what was typed, never a clamped number. `wt-change` — `{ value }`.
  With `step="0.5"`, the buttons move to the next half in either direction. A typed 37.75
  stays 37.75 until you leave the field. Set `decimalLocale` to show the local decimal mark
  then and on button presses. The default step is 1.
- `wt-stepper`: for the till, where a count is changed by tapping; inside a form, use
  `wt-number-stepper`. `wt-change` — `{ value }` (`null` when `clearable` empties it); `wt-remove` —
  `{ value }` (a bin press; the count is unchanged).
- `wt-share-list`: the marker is hidden from screen readers, so `detail` carries anything it alone
  would show. Content in the `current` slot shows under the share whose `state` is `current`, starting
  in line with its name, and is not shown while no share is current.
- `wt-switch` draws a 32 × 16 px track by default. For **Bill requested**, set `size="menu"`
  for a 44 × 26 px track with a 20 px thumb inset by 3 px. Both sizes keep a 44 px tap target.
  `description` is read, not drawn; mark a visible hint that repeats it
  `aria-hidden="true"`. `wt-change` — `{ checked }`.
- `wt-slider`: it draws its own track and thumb, never the browser's: given an accent colour,
  Chromium picks its unfilled track from that colour's lightness alone. `wt-change` — `{ value }`, on
  release or a keyboard step (during input with `continuous`).
- `wt-dialog`: set `.dismissible=${false}` so Escape cannot close it. `opener` is where focus goes on
  close when it would otherwise be left on the body or inside the dialog. `focusHeading()` focuses
  its heading, or with none the first `wt-top-bar` or heading inside it, without making it a Tab stop. A `wt-form-actions` placed
  directly in `footer` shows its message once in the footer instead, as the red line above the
  footer's buttons. The body gives up its height before the line does; a line taller than the room
  left to it scrolls and is then a tab stop. Mark an icon in `heading-icon`
  `aria-hidden="true"`. For a Dashboard pairing confirmation, add `pairedHeadingStyles` and use
  `pairedHeadingTick` from `packages/ui/src/paired-heading.ts` in the dialog. An
  open dialog taken off the page and put back is modal again and sends no
  `wt-close`. When Escape asked for the close and nothing has been pressed since, `slideAway()`
  closes it now and keeps it drawn, inert and no longer modal while its sheet goes, answering a
  promise that settles once the sheet has gone; it answers `undefined` when nothing moves, and does
  nothing when Escape did not ask. Set `form-width` and wrap a short form in one block in the body slot. The block uses
  `--wt-form-max-width` or the space left inside the dialog, whichever is smaller. `form-width` sets
  that block's width and the dialog wraps it, so the dialog's width is the block's plus its padding,
  not `--wt-modal-standard-width`; for the standard dialog width use `wt-modal`'s `size="standard"`.
  Set `description-subtitle` when the description is only a day or a board's name: it is then muted
  and sits closer to the heading than to the content. Set `back-label` on a window's second step to
  draw an icon-only back arrow before the heading with the label as its spoken name and the description lined
  up under the heading's text; pressing it sends `wt-dialog-back` — `{}` — and leaves the dialog open, and
  the dialog never opens with focus on it. Set `back-disabled` to disable it, as while a request is
  sending; a dialog with no visible `heading` draws no back arrow. `wt-modal` adds
  `size` (unset is `wide`) and `height`. Both send `wt-close`.
- `largeSuccessMark` and `largeSuccessMarkStyles` draw a check on a solid green disc above
  a confirmation: pairing, Paid, a refund whose money all went back and is recorded, the drawer
  close's done screen, and the live page of Go live. Give the confirmation its own text because the
  mark is decorative. A screen that needs another size or margin sets it on `.large-success-mark`
  in its own styles, after the shared ones. The live page of Go live makes the disc one and a half times
  `--wt-font-size-news`, with the check at 60% of it.
- `wt-report-dialog`: give it a stable `beforeClose`. Closing, changing `cloud` or removing the dialog
  cancels its preview, save or send request. Dashboard sets `hideDownload` on the box’s own screen. It hides Download and the sentence about keeping a file. For local saving, supply `copy.local`, the
  controller’s `reportId` and `saveProblemReport` on the client. While the report is open, the controller listens for connection changes and hides saving and Cloud delivery offline. Before saving, **Technical details** contains the file
  and any Cloud attachment. After saving, the dialog hides both previews and offers Cloud delivery
  if available.
  The first edit after a failed local save sets `afterFailure` on `wt-description-change`
  so the controller gives the edited file a fresh ID. The other events are `wt-description-saved`,
  `wt-report-download` — `{ description, preview }`, and `wt-close`, all bubbling and composed.
- `wt-delete-dialog`: see "Switching off versus deleting". `wt-delete-confirm` — `{ id }`;
  `wt-delete-retry`; `wt-delete-secondary`; `wt-close` for Cancel, Close and Escape, not when the
  screen closes it.
- `wt-form-error-summary`: retiring: a form no longer shows a summary; Waitron Cloud's portal still
  uses the published component, so keep the export until that consumer and the pages listed in
  `docs/backlog/dashboard.md` are gone.
- On Backups, pair [`turnOffActions`](../../apps/dashboard/src/screens/backup-turn-off.ts) with `turnOffStyles`. Pass `armed`, `disabled` and the current `label`. Handle both presses in `press` and clear the confirmation in `cancel`. The row returns focus to Turn off after Cancel.
- `wt-form-actions`: the primary buttons line up with the bottom row when the Cancel group wraps. Its message is the red line above its buttons, drawn by
  `formMessage(message)`: the warning sign (20 px), then the words in bold 16 px
  `--wt-color-danger`, wrapping beside it, 16 px above and 12 px below. In the row, the 16 px
  counts the space the form already leaves above the row: a field's margin or the row's own (they
  meet in block layout), or a flex or grid container's gap and the row's margin; more space than
  16 px is kept. A container whose own spacing replaces that margin sets
  `--wt-form-message-margin`. Given a list, it draws each thing refused as its own line and sign,
  12 px apart whatever `--wt-form-message-margin` says, and leaves out an empty one (the Refund
  window's choices). A shadow root using `formMessage(message)` includes `formMessageStyles` (and
  `formMessageLinkStyles` where it gives links no colour of its own); `formMessage(message, slot)` puts the line in that slot. The
  row stays at the bottom of whatever scrolls unless it is directly in a dialog's `footer` or an
  ancestor sets `--wt-form-actions-in-place: true`. An ancestor sizes the `wt-button`s placed
  directly in the row's slots, links (`variant="link"`) apart, with
  `--wt-form-actions-button-height` and `--wt-form-actions-button-font-size`. The till app sets them
  to 52 px and 16 px; left unset, the buttons keep their usual size. A screen's own rule on one of
  those buttons still wins. The main group fills the room the Cancel group leaves, so a button
  in it can push itself to the row's left with an auto inline-end margin (`choicesBesideClose`, from `@waitron/ui` or `@waitron/ui-core`). `wt-form-error` — `{ message }`.
  Keep the footer outside the scrolling area. Set `jumpTargets` to a new array of headings with `tabindex="-1"` in one scroll area when you change items or languages. Each heading’s text becomes part of the text in the single button above the actions. Pass an empty array to remove it.
- `wt-help-tooltip`: the guide link needs both `guide-href` and `guide-label`. See "Help mode".
  With a guide link and no text, the box holds the link alone and the button has no description.
  `wt-guide-open` — `{ href }`, cancelable, so an app can show the guide its own way.
- `wt-menu-row`: a leading `wt-icon` sits 14 px before the label. Use the `leading` slot for decorative content before the label, for example
  `wt-initials` in a person row. Use `description` for a short muted second line under the label.
  Set `required` to show the required star after the label. The caller handles validation.
  Set `invalid` on a row inside your own button to turn its label and bottom line red. The mark is
  only visual. Give the button `role="combobox"`, `aria-expanded`, `aria-labelledby` pointing at the
  row, `aria-required` and `aria-invalid`, as in Finish table. `invalid` does nothing on an `action`
  or `href` row.
  The action button contains the leading item, label, description and trailing indicator.
  A wrapped `value` aligns each line to the end of the row’s value area.
  `busy` does not disable the button; also set `disabled` where a tap must do nothing.
  Set `href`, in place of `action`, where the row opens something with an address: it draws the
  same row as a real link. For a screen that opens it in place, add `data-own-click` and handle
  `click` with `openHere`. A `disabled` link has no address and ignores clicks.
  Put a badge, a reason or further lines in `slot="below"`. They take the full width under the row,
  in line with its label and above its `divider`, and are not part of the link’s or button’s name. A
  click there does not open the row.
  Set `--wt-menu-row-label-size` to change label size. To restore the standard size inside a
  smaller menu, use `--wt-menu-row-default-label-size` (1rem). The till’s order and table menus
  use the larger of that size and `--wt-font-size-md`.
  Use `--wt-menu-row-padding-start` and `--wt-menu-row-padding-end` to fit a row into an inset
  layout. End padding defaults to `--wt-space-4`. Finish table sets both to zero because its sheet
  supplies its own inset.
- Use `tableMenuSubheading(heading, detail, back)` with `floorTableMenuStyles`. Use `detail` for the seating time when available, or for the state and layout of an unoccupied table. Omit it on the set-menu discount sheet. Pass `false` for `back` on Floor, where the menu opens directly.
- `kitchenNoteActionRow(note, choose, disabled)`: include `tablePartyActionStyles` in the host. A
  long note can end in an ellipsis. The editor shows the full note.
- `wt-relative-time`: put the words in a sentence of the screen's own ("Updated {time}"). With
  `day-only`, check the time with `isDayOnlyTime` first. `now` (`() => Date`) is for a screen whose
  clock is replaced. Pass `recent-label` (`recentLabel` from the Dashboard wrapper) for a translated
  phrase in the first minute of a past time. From one minute, the usual elapsed time takes over.
- `pairingRequestCard` sits in a `pairing-requests` list under the pairing heading. Add
  `pairingRequestStyles` to the screen and pass the name, request instant, any request details and
  the screen’s actions. Use `pairingRequestButtons` for the full-size Deny and Pair buttons in
  that order. The screen still decides what each button does, whether it is available and
  whether Pair is primary. A Deny that requires a second press uses the danger variant for its
  confirmation. **Add a device** and **Add an agent** share this row.
- `renderPairNumbersLoading(view)`: pass the `view` of the numbers' `FirstListRead`, and keep the
  prompt above it. Add `pairNumberStyles` to the screen and put the number buttons in `.choices`:
  it sizes them and the shapes alike, so the window keeps its size when the numbers arrive. A
  two-digit button set `loading` keeps its size too: the spinner goes above the digits where the
  button is too narrow for both. Its window is `wt-modal class="pairing-dialog" size="standard"`.
  While it is open, give the window behind it `class="pairing-underlay"`, which hides it and its
  scrim.
- Add `guideLinkStyles` to the host styles. Give the link or button the class `guide-link` and put `<wt-icon name="help" aria-hidden="true"></wt-icon>` before its text.
- `answerView(answer)`: pass the result of `certificateAnswer(answer, practice)`, or `null` before
  there is an answer, and keep it on the page so that screen readers announce the change. Add
  `answerStyles` to the window.
- `wt-tabs`: the arrows move focus without selecting, because selecting can add a history entry or
  ask to leave unsaved changes. `wt-tab-change` carries `{ value }`. Set `leading` and add a
  decorative node to `leading-<key>` for a leading icon or station dot. The strip marks that node with
  `data-edge="left"` or `data-edge="right"` when it passes into the fade or beyond the strip.
  Keep the node’s size when hiding its contents. For the kitchen and Box status, include
  `tabMarkStyles` from [tab-marks.ts](../../packages/ui/src/tab-marks.ts), put the leading dot
  in a `.tab-dot-slot` on `wt-tabs.station-tabs` and render `tabEdges()` once inside the strip.
  The kitchen passes its flashing class for the most urgent warning. `detail` adds muted text,
  and `accessibleLabel` can supply a name with the detail and any visual warning. Use
  `--wt-tabs-weight` and `--wt-tabs-selected-weight` when a design calls for different weights.
  The selected weight also sizes the hidden copy that reserves the label width.
- `wt-row-actions` opens a menu. A click on an element marked `data-keep-open` inside the menu leaves it open.
  `wt-row-actions-toggle` — `{ open }`, also when it leaves the page while open, so listen on the menu
  itself.
- `onWindowToggle(listener)` hears every `wt-dialog`, `wt-step-sheet` and `wt-row-actions` that
  opens or closes, modal or not, also one that leaves the page while open. `openWindows()` lists
  those open, the earliest opened first: a modal step sheet as the `wt-dialog` it draws, and an
  action menu drawn as a bottom sheet once.
- `wt-data-table`: `wt-search-change` — `{ value }` from its built-in search. Put the floating refusal
  in `row-refusal`. It floats 4 px below the headings, over the top of the empty message or
  loading placeholders, or 8 px below a plain error or a failed-load panel that replaces the rows.
  With the box open, the waiting notice appears over the last placeholder. The table stays in place. `wt-selection-change` —
  `{ selected }`; `wt-filter-change` — `{ filters }` (not
  for a choice restored from storage); `wt-sort-change`; `wt-expand-change` — `{ key, expanded }`
  (not from `setExpanded`); `wt-columns-change` — `{ shown }`.
- `wt-combobox`: an `action` row sends `wt-combobox-action` and never becomes the value; a `disabled`
  row is reached by the keyboard but never chosen, and says why on its `description`. The emitted
  value of an empty choice stays `""`. `wt-change` —
  `{ value }` or `{ values }`; `wt-combobox-add` — `{ text }`.
- `wt-address-lookup`: pass a `provider` in the `@waitron/country` shape. Each mounted street field
  can ask five times. Typing sends `wt-change` before asking. `wt-address-chosen` — `{ address }`.
- Use `alsoBooked` from `@waitron/ui/src/booking-payment-line.js` under the booking’s table picker. Pass the date, table and current booking ID together, the locale, a read of the other parties, the guest count formatter and the words for a failed read. Include the current day’s list, or the rows when the page already has them, as the fourth key. Use `alsoBookedStyles` and `firstReadNoticeStyles` in the host.
- `wt-invoice-email-dialog` accepts `refusal.link` with `href` and `label` for a setting the person can change. It shows `labels.note` below the email address when you supply it.
  The till uses it to explain delivery for an original receipt. Omit it for a copy.
  Set `stackOnPhone` to stack its buttons on an upright phone, Cancel on top. The till sets it when
  the button also closes the bill. Set `recipient` to open it with an address filled in, ready to
  send as it is.
- `deliveryChoice` draws the controls in your form. Pass `labels`, the current `medium`, `email`
  and `emailError`. Set `showWays` to show the Print and Email buttons. With `medium` set to
  `"email"`, the address field appears even if the buttons are hidden. Set `emailOptional` when you can take payment without an address. For any other medium,
  pass `printer` to show a printer list or omit it to use the assigned printer.
  Update your form from `event.detail.value` in `onWay`, `onEmail` and `printer.onChange`.
  Use `onKeydown` to handle Enter in the address field.
- [Shared tax ID](#shared-tax-id) covers the switch and invoice letters.
- `wt-invoice-recipient-fields`: it draws in light DOM, so the host includes
  `invoiceRecipientFieldsStyles`. Pass `labels` and `locale` from the app's own strings. `check()`
  marks the fields and returns nothing, or returns the recipient and the send choice; `commit()`
  takes them as the starting point. `identifier` reads the identifier as typed, unchecked.
  `invalidFieldCount(refusal, refusalField)` counts the marked recipient controls for a long
  form's footer. Pass the refusal you are handing to the fields so that the footer and inline
  errors update together.
  `focusTaxId()` focuses the tax number field with the cursor after its text.
  `sendOnly` leaves out the recipient, so the element draws only how a document is sent; then call
  `checkSend()` in place of `check()`, or `checkSend(false)` to mark the errors without moving the
  focus. `hideSendHeading` leaves out the heading over that choice. `floatPrinterList` opens the
  printer list over what surrounds it, instead of making room below. Set `labels.printerRequired`
  to `true` to require a printer for printing and show email alone when no printer is offered.
  After a check, empty required fields turn red without a sentence. A malformed entry or a
  refused printer keeps its message. `chosenSend` reads the choice as it stands, unchecked.
  `wt-invoice-recipient-change` — `{}`;
  `wt-invoice-recipient-edit` — `{ field }`, only for the refused field.
- `wt-colour-chooser`: `value` is controlled: the host sets it from `wt-change`.
- `wt-language-chooser` and `wt-theme-chooser`: the parent sets `active`, and the component never
  changes it (nor any `data-theme`). Swap the language chooser's `name` part for `code` at phone
  width from the page, because a `packages/ui` primitive may hold no literal breakpoint.
  On the language chooser, `label` adds the field name before the current language for screen readers.
  The list aligns with the end of the button by default. Set `align="start"` to line up the start edges.
  `wt-locale-selected` — `{ code }`; `wt-theme-selected` — `{ choice }`.
- `wt-venue-logo`: it picks light or dark by its host's computed `color-scheme`. A `/media/` address
  is drawn from the server `setMediaServer` set. A size set on the host does not reach the `box`
  part. `wt-logo-load` and `wt-logo-error` — `{ src }`.
- `wt-waitron-lockup`: the host is a grid to give it the word's baseline, so a screen must not set its
  `display`. `LOCKUP_ASPECT` is the drawing's width over its height, for a screen that sets the
  lockup's width from the height it wants.
- `wt-sheet`: `heading` names the toggle, so it must be set; the app registers `chevron-down`.
  `wt-sheet-toggle` — `{ expanded }`.
- `wt-step-sheet`: the sheet sets `open` itself only in `hide()`, which closes it now and which
  `leavingSheet` calls, and in `showInMenu()`/`hideInMenu()`, which its row menu calls. Otherwise the
  page sets it. `requestClose(reason)` on an open sheet
  sends `wt-step-sheet-dismiss` with that reason, as Escape does, and answers whether the page had
  closed it by the time that was drawn. A line marked `data-sheet-message` takes
  the message look; give it `role="alert"` yourself. Opening focus goes to a row marked
  `data-sheet-start`, else the first enabled control. When a pointer action replaces the focused
  row, the sheet moves focus to the next step without a ring. `wt-step-sheet-dismiss` —
  `{ reason: "escape" | "backdrop" | "swipe" | "close" | "navigation" }`, `"navigation"` only from
  `requestClose`; a swipe that begins in a sheet opened from its heading, such as a bottom-sheet
  menu's, closes only that sheet and sends nothing from this one; `wt-step-sheet-back` — `{}`; both
  bubble and compose. Without `modal`, a tap outside while a list inside the sheet is open, such as a
  `wt-combobox`'s, closes only the list and sends no `wt-step-sheet-dismiss`. `name-detail` is read
  after `heading` in the dialog's name, for a title the page draws in the rows.
  `slot="heading"` takes a title you draw yourself, modal or not: it stays above the rows as they
  scroll. Name the sheet with `aria-label` then.
  The sheet scrolls to a `formMessage` refusal you supply as a direct row on opening or add while open.
  Add `heading-back` with `back-label` to draw the dialog's icon-only Back before the sheet heading.
  It uses the same `wt-step-sheet-back` event as the sheet's labelled Back. Set `back-disabled`
  to disable the heading button while leaving the other actions available.
- `wt-dish-facts` takes the dish name in `heading`, with optional `caption` and `price`. The built-in
  `title` attribute draws a browser tooltip. Set `subtitle` for the order sheet’s muted price and
  state line. Separate facts with ` · ` so each wraps as a unit. On sent dish sheets include
  “Taken by” and the name when recorded. Put the quantity stepper in `heading-control` beside it. Set
  `nutrition` with `allergens`, `diets`, `locale` and the translated `contains` and `dietary`
  headings. The icon row opens the names. Put review or recording wording in `nutrition-status`
  and a guest allergy tag in `pills` so they stay visible while the names are closed. Place plain
  elements directly in `pills` to get the pill styling.
- `wt-answer-row`: `current` sets `aria-current`, not `aria-pressed`. Native `click`. `opens` is reflected as an attribute and draws the `chevron` on a bordered surface. `payment-icon` (`card`, `cash`, or `calendar` for a booking's payment) draws the payment's icon before the label. `busy` holds back taps and Enter or Space, including a press begun while busy and ended after.
- `wt-count-row`: it shows only the `value` its page sets. `error` marks the host `aria-invalid`, so
  `focusFirstInvalid` finds it. Pass `EMPTY_REQUIRED` to mark the label and stepper in red
  and keep the required description without a sentence. `wt-count-change` — `{ value }`; the stepper's own `wt-change` is
  stopped.
- In [row-selection.ts](../../apps/till/src/widgets/row-selection.ts), `draftSelectBox` draws the shared
  `tickBox` for `true`, `false` or `"mixed"`. Give the row button its own accessible name and checked state.
  Pass the course name, selected count, total, disabled state and change handler to `courseSelectBox`.
  It supplies the native checkbox. Include `rowSelectionStyles` in the host.
- `wt-selecting-header`: it always holds a `role="status"` region, so keep it on the page while
  closed. `wt-selecting-cancel` — `{}`, for Cancel and for an Escape not already claimed.
  `wt-selecting-action` — `{ action }`. `wt-selecting-all` — `{ all }`.

For a till question that blocks work on the page, set `modal` on `wt-step-sheet`. Its `wt-dialog`
draws the veil over the page in place of the scrim, and returns focus to the opener. Set
`focus-sheet` to start focus on the sheet itself. The screen decides whether to close on
`wt-step-sheet-dismiss`. The
[till sheet guard](../../scripts/till-sheet-implementations.test.ts) counts literal legacy names in
application and package source. Code that builds the names or draws a copy using other names escapes
that check.

A `wt-row-actions` selection returns focus to its trigger before the action runs, so an action that
opens a dialog can take focus and return it there on close.

The Floor’s [move steps](../../apps/till/src/widgets/floor-move-steps.ts) take the question, table
options, empty-state template and table renderer for the picker. Render a table through
`tableTarget` for its usual state or `tableChoice` when supplying the hint, as the booking move
does. Confirmation takes its sentence, button label, busy state and submit callback. The caller
checks the destination, handles refusals and closes the sheet.

#### Menu sheets

`wt-row-actions` draws its bottom sheets through `wt-step-sheet`; use `bottom-sheet` on it for the
till's menu sheet, a panel above `--wt-menu-sheet-panel-breakpoint`. Set `bottom-only` on a dish
sheet to align it with the order column and cover the till bar at every width.

The sheets' shared styles are in `packages/ui/src/components/menu-sheet-styles.ts`. A sheet has a
`--wt-color-border` line over its top and down its sides, and all the way round when it is a wide
panel not joined to a bar, or a centred or wide form `modal`. The page behind it has the veil.
`--wt-row-actions-sheet-inline-inset` keeps the sheet and its veil inside a part of the window, such
as the till's order column. The till's `orderSheetPlacement` sets it, and stops the veil short of the
column's own line, so the line stays sharp. It also stops the shadow of a
sheet inside the column at both ends of the column; a panel beside its row, over the menu, keeps its
shadow. The discounts check, the changed-dish question and an approver's PIN window over either take
their place from `OrderColumnPlace` in `apps/till/src/screens/table-action-panel-placement.ts`, which
follows the column when it changes size and gives the whole screen on a phone.

A line under the last thing in a sheet is covered, however deep its row is in the page's own markup;
the row keeps its height. A box that ends the sheet keeps its bottom edge.

A sheet comes in over `--wt-duration-move`, and the veil fades in with it. One at the bottom, or a
wide panel joined to a bar (`dock-to-bar`), slides its own height. Any other wide panel moves
`--wt-space-4` from the side of the button or row it opens from, and fades in. A centred or wide
form `modal` only fades in. A step that takes the place of its open menu does not move, nor does the
menu when it takes its place back; a veil still fading in goes on with its fade. The same holds for a
`wt-row-actions` that is a row of another one's sheet, as the table menu is in the till's bill menu:
the other sheet stays open under it, not drawn, and its veil is the only one. Do not open a step
from that inner menu: the other sheet is drawn again beneath the step, with a second veil. The
till's list of sent dishes sets `data-in-place` itself (`showRowSheet`) when a redraw replaces an
open dish's sheet, so the new one does not move either. With `prefers-reduced-motion: reduce` nothing
moves or fades.

A closed sheet goes back the way it came, over the same time (a sliding one on past the reach of its
shadow), and the veil fades out with it. It is closed from the start: the events, the button's
`aria-expanded` and focus change at once, and the sheet takes no taps as it goes. Its layer still matches `:popover-open` until it has gone, so ask
`aria-expanded`, `openWindows()` or `layerLeaving(layer)` (`packages/ui-core/src/leaving-layer.ts`)
whether a menu or sheet is open. Opened again meanwhile, it comes back from where it is; one kept by
`leavingSheet` is drawn afresh and comes in from the start.
A menu open over another one's sheet gives that sheet back at once, with nothing moving; when both
close together, the one on top slides away and the veil they share fades out.

A menu the browser would close itself slides away too: after a tap outside it (the tap still lands,
on the bar kept clear below it as anywhere), Escape pressed with focus outside it, or a window
opening over it. `wt-row-actions` keeps its layer for the slide with `holdLayer` and
`onWindowOpening` (`packages/ui-core/src/leaving-layer.ts`). A tap on the page or a window opened while a
menu slides away ends its slide, and so does Escape, unless something else on the screen, such as
a keypad, takes it first.

A dialog (a `modal` step sheet, or a `rising` panel in a `wt-dialog`) closed by Escape slides or
fades away too. Its `wt-dialog` stops being modal at once and stays drawn, inert, while its sheet goes. A page
that takes such a window out of the page itself calls `slideAway()` on it first, as `leavingSheet`
does. That page places focus itself: the slide leaves focus on the page body, or in a newer modal
window open over this one.

A sheet goes at once when:

- it is a dialog closed by its own buttons or by its page, or by Escape once the person has pressed
  something else after it (an answer to the page's own question, say);
- it is a `wt-dialog` with no sliding sheet in it, by any close;
- it is closed before its slide in has started;
- its owner takes it out of the page without `leavingSheet`
  (`apps/till/src/widgets/leaving-sheet.ts`), or a step takes its place.

A `wt-step-sheet`'s `floor` and
`clear` elements are placed again when they change size or are replaced, not when they only move.
Set `--wt-step-sheet-panel-top` to a window y, such as the top of the column the sheet is beside, to
keep a `wt-step-sheet`'s wide panel's top a gap below it; the till's `orderSheetPlacement` sets it.
For `till-party-allergy-dialog`, pass `insets` from `payOrderPanePlacement` when Pay opens the sheet. Use `payment` with the ordinary question and dish steps to get the Counter’s payment labels.
Use `menuSheetBackStyles` for a Back button you put in the rows so it lines up with a step's Back.
Change the space under the last row on the `rows` part. Style a `wt-step-sheet` title through its `heading` part, exported by `wt-row-actions` for menu sheets. A sheet without
`sheet-heading` takes its name from `sheet-label`, or from the trigger's `label`. To stop the sheet
above a bottom bar, set `--wt-menu-sheet-bottom-offset` to the distance from the bar's top to the
bottom of the viewport, and add `dock-to-bar` to keep the wide panel there too. The bar's own top line
stays as it is under the sheet. A `wt-combobox` in a
sheet goes inside an element marked `data-keep-open`, and so does a `wt-dialog` a pick opens; without
the mark, a tap on the dropdown's trigger closes the sheet, as any action does.

For **You**, give `accountTimeRows` the available hours and schedule actions and
`accountSettingsRows` the callback that opens a setting. Pass `undefined` for Phone while
details are unavailable, or `null` for a known empty number. Use `clockDepartment` for the
separate row above My hours. Pass the same `TillOwnTime` instance to the Department editor
as `time` so it uses the visit’s or operator’s clock. In `till-own-account-editor`,
`done` closes the editor, `phoneSaved` receives the saved value, and `pinChanged` ends
the local sign-in. The `signedIn` editor opens full screen and passes a language pick to the
till's leave check. Open signed-in Change PIN from the shell after its sign-out check, so an
unsaved-changes dialog can close More before showing the editor.

When you supply a native button with its own role or checked state, include `actionChoiceStyles`
and give the button `data-row-choice`, with a labelled `wt-menu-row` inside it. For a leading icon, put a decorative `wt-icon` in the row’s `leading` slot. The outer button
keeps the action, its checked state and focus. A busy choice is `aria-disabled="true"` and
`aria-busy="true"`, with `busy` on its `wt-menu-row`; its page ignores presses on it.

`wt-dish-pick-row`: for a part of one row, supply `portion-label`, `portion-amount` and a
`wt-stepper variant="portion"` in the `stepper` slot, with a translated `formatCount(value, max)`.
On the till, pass the result of `dishQuantityText`, called with the whole line, as `label` and leave `quantity` empty.
This keeps the count or measure with the last word of the dish name.
A row with a blank `quantity` drops its quantity column.
Set `--wt-dish-pick-row-surface` on the row to change its background, except on a row ticked in full or a
`display-only` row marked `highlighted`, which keep their lifted colour.
Set `--wt-dish-pick-row-indent` on the row to move its content in from the start by that length. The guest menu uses the `pick` part for selectable rows, `row` for display-only rows and `portion` for the stepper strip to align all three without a coloured background.
For payments, [`portionRow()`](../../packages/ui/src/bill-money/portion-row.ts) supplies the row and stepper. Give it the selected count in `units` and the maximum in `remaining`. With `wholeFirst`, the first tick selects the maximum. Clearing the tick calls `setCount(0)`.
Pass your rows, a function that returns each row’s menu or `undefined`, and a function that returns the menu ID to [`underSetMenus()`](../../packages/ui/src/bill-money/set-menu-rows.ts). The first dish sets the position of the whole menu.

For one selectable set, pass `menuHeading: true` to `portionRow()` for the heading. Pass `inMenu: true` and `displayOnly: true` for each dish. Use `supplementAmount(price, language)` for the extra charge and include `setMenuPayRowStyles` from the same file as `underSetMenus()`.

A till list that groups set-menu dishes under their menu uses `apps/till/src/widgets/set-menu-pay-rows.ts`:
`underSetMenus` gathers each menu's dish rows under one entry, `setMenuHeadingRow` draws the menu's
bold row with its price and no count of one, and `setMenuDishAmount` gives a dish no amount when the
menu covers it, else its supplement with a leading +. Include `setMenuPayRowStyles` and mark each dish
row `data-set-menu-dish`: a dish's name moves one step in, past the tick mark's margin, or, in a list
marked `data-set-menu-unmarked` that hides the mark, through `--wt-dish-pick-row-indent`.
`wt-change` — `{ checked }`.

`wt-combobox` sorts a copy of its options by the open-list label in the page's language
(`document.documentElement.lang`). Empty-value rows, action rows and options with `fixed: true` stay
in place. For a configured sequence, a tree, dates or lifecycle states, set `preserve-order` and
state the reason beside the field; a table filter uses `preserveOrder: true`. Escape in the open list
is stopped, so inside a `wt-dialog` it closes the list and not the dialog. In a form bound with
`submitOnEnter`, Enter on the closed trigger opens the list and submits nothing. Unset, `searchPlaceholder`
and `noResultsLabel` follow the page language: Spanish, Catalan, Valencian, Galician and Basque,
otherwise English.

`wt-floor-plan-canvas` sends `wt-table-select` for a click on a table or empty grid, and the parent
decides by setting `selected`. Moves, turns and resizes are in whole grid squares and keep a table
inside the plan's top and left edge (`stepInside`, `resizeFrom` and `resizeFromCorner`,
`packages/ui/src/floor-plan-geometry.ts`). `bottomInset` is how much of the canvas its parent draws
over; `reveal(key)` scrolls the canvas, never the page, to show that table above it. Every table
draws a name. When a table with a narrower `shortLabel` is too small for its `label`, every table
with a narrower `shortLabel` shows it. A name still too wide is drawn smaller, down to 0.6 of its
size, then cut.

`wt-floor-map` refits when `fitKey` changes. Tables sharing a `joinId` are one button whose
`data-table-id` is its first member's; a table's id in an event is that attribute. The `allergy` flag
describes the party, not a dish. Set `unsent` on any member to draw one corner pencil for the
joined table. Set `--wt-floor-pencil-size` and `--wt-floor-pencil-icon` on the map to size the badge and its icon. On a turned rectangular table the pencil sits on the corner furthest up and to the right, or the top one when two tie. Fitted maps with a Key
reserve space for the pencil even before an order starts. Supply `copy.unsent(name)` to localise the spoken name. By default the map says the name followed by “unsent”.
A tap sends `wt-table-tap` at once; a press held 500 ms sends
`wt-table-details` on release, or `wt-table-drag-end` if it was dragged, after which the table is
drawn back where `tables` puts it. `canDrag` is read on each move.
Set `--wt-floor-job-size` to size the job line, its measuring text and the full cue together.
The till uses 12 px. The default is halfway between the small and medium text sizes.
Set `fitRoundCaptions` to measure captions against the curve of a round table.
The till sets it on phones and wide screens, including the incoming room during a swipe.
On circles and ovals the map can split the short job and time across lines or wrap a job
without a time. It checks the width at each line. It fits the chosen name to the top line without changing the room’s name choice.
A Forgotten pulse becomes a steady ring under reduced motion. At the default spacing,
a 2 px gap in the surface colour separates the table from the 4 px red ring.

One map is one room for table names. A table or joined party needs its short name when it draws a
name, has a narrower short name, and its full name would not fit its tile (a joined party's: its
joined box) beside the job line, cue or waiting ring it can show. Once any one does, every table and
joined party with a narrower short name shows it; otherwise every one shows its full name. Rings,
cues and job lines appearing during service do not change which form the room shows, but can make a
name smaller: a name on one line that is still too wide is drawn smaller, down to 0.6 of its size.
A name drawn alone that is still too wide at 0.6 may be drawn wider than its usual space, centred,
where it then fits whole, with the spare room its usual space keeps for glyphs whose widths round
up when drawn, inside the table's box, less a joined party's padding, and on a turned table inside
the turned shape across the name's line; wider than that, or beside a cue or job, it is cut. A name
drawn alone can wrap onto two lines on a table at least 2.4 times its text size tall, unless the
table is turned or has an allergy mark; one without a space wraps only if it is too wide for one
line at 0.6 of its size. While a drag has shrunk the view, the room keeps its form until the map
refits after the release.
Tables sharing a `linkId` (one party at tables not pushed together) are drawn linked by a line, each
with its own name in the room's form; the party's job line and cue are drawn on the first in number
order only. Each one's spoken name gives its own name, and its short name where one is drawn, then the
party's. A table turned by other than a right angle fits each caption line inside its turned
shape: the job wraps onto as few lines as fit there, else the compact job, else the name alone.
Set `tableActionsDisabled` to keep named table buttons focusable with `aria-disabled`, while
blocking table taps, details and drops. Pan and zoom remain available. The host has no `delegatesFocus`
and uses `overflow: clip`: in headless Chromium 153 a click on empty space in a `delegatesFocus` host
focused its first button, and with `overflow: hidden` the browser scrolled the host when an
off-screen table took focus.
`swipeZones` names the rooms either side; with one, a swipe across empty space on the fitted map
sends `wt-floor-map-page` (`detail.direction` -1 or 1). The
listener cancels it to take the page, then changes `fitKey`, and the next room slides in from that
side unless motion is reduced, while the room drawn on the other side of the new `swipeZones` (the
room left behind) slides off. A whole width takes `--wt-duration-page`; a shorter slide, after a
swipe or back from one too short to page, takes its share of it. A listener whose page replaces the
map with something else calls `slideAway(direction, done)` instead of changing `fitKey`: the room
slides off from where the swipe left it, the room named on that side slides in, and `done` runs once
it is off, at once under reduced motion and never if a new `fitKey` or the map's removal cuts it short. If
`done` leaves the map and its `fitKey` as they were, the room is back at rest on the next frame. A touch on a
sliding map holds it where it shows, and a drag moves it on from there: let go past `--wt-tap-min`,
it pages towards a room it is bringing in, or else slides back to rest. A touch let go without such a
drag lets the slide carry on where it was going, so a held `slideAway` still runs `done`; one dragged
back to rest never does. A hold on a table also lets the slide carry on, and the table moves only
once the map has stopped. A page the map did not start itself, whether on a newly drawn map, by a key or by an arrow the page
draws, calls `slideIn(direction)` before the map renders its new `fitKey`, so the room slides in from
that side. A `slideAway` made while a slide runs, or while a touch holds one, starts from where the
map shows; a `slideIn` made then brings the next room in a whole width from there, or two widths
during a `slideAway` the same way, so the room or name it follows leaves from where it showed.
`slideBack(direction)` answers a page the other way during a `slideAway`: it slides the room back to
rest, `done` never runs, and it returns true; otherwise it does nothing and returns false.
`slidingAway` is the `direction` of a `slideAway` under way, else 0: the till reads it so that a key or
arrow the same way opens the page after the one being opened. The till calls `slideAway` from a map to All zones or to a zone its `swipeZones` gives no tables, such as one
shown as a list, and `slideIn` on every other page that opens a map; a page to a counter's list calls neither, calls `slideBack` on a `slideAway` under way, and the room goes back to rest. All zones and a list do not slide
themselves: the name on a blank plan does, and on the way in the page replaces that once it is in.

`navigationBar(shell, order, more, emit, tables)` in `apps/till/src/widgets/floor-bar.ts` draws the till bar.
Pass the More template, and set `order` for Menu and `tables` for Tables. Bills lights by itself on the
Bills page, on a reopened bill's own screen, on a refund acknowledgment opened from
Bills and on a receipt whose Back says **Bills**. Tables emits `screen-select` with `screen: "floor"`, Bills emits `find-bill`, and Menu calls
`shell.openOrderMenu()`.
From 800 px wide, the buttons line up with the order column at the right, 420 px across in landscape
and 400 px in portrait. On smaller screens they
share the whole bar. The strip spans the floor, Counter list and Bills at both sizes.

Between All zones and a zone shown as a list nothing slides. The map draws no arrows. A page draws
arrow buttons to the rooms either side with `renderPageArrows` and `pageArrowStyles` from
`packages/ui/src/components/floor-map-paging.ts`: `--wt-tap-min` squares, hidden until the page
gives them a `display`, named by `pagePrevious` and `pageNext` with `{zone}` standing for the room.
The till draws them at phone width on every floor page (a room's map, a zone shown as a list and All
zones) and on a counter's list, at the two ends of its paging dots line above the bottom bar
(`floorZoneDots` in `apps/till/src/screens/floor-zone-paging.ts`); a wider till draws the dots
alone. The pages run All zones (where the device has a seating area), the seating areas, then the device's counters, and wrap round
(`zoneCycle` and `zoneStep`). `AllZonesPaging(host, watched, page)` pages on a sideways swipe that
starts on the background of the element `watched()` returns, not on a control, row, card or sheet;
that element needs `touch-action: pan-y`. `ZonePageKeys(host, page)` pages on Left and Right while
`host` is shown and not inert and the focus is outside a text field, menu, dialog or table; it takes
the key when `page` returns a truthy value (the floor's `"counter"` included). A counter's list sends a cancellable `zone-page` event
(`detail.direction` -1 or 1), and the shell takes it with `pageFromCounter`
(`apps/till/src/widgets/floor-bar.ts`).
Set `corner` to an element the page draws over the map's top right corner, such as the till's Key. A
fitted view then draws the room lower or smaller, only when a table would
reach into the space the element and its margins take there. It reads the element's size, not its
place, and fits again when that size changes; a zoomed or moved view stays where it is. On a
zoomed `compact` map, a room too wide to pan clear beside the element can be panned down below it. A map with
no room clear of the corner keeps its usual fit.

`till-floor-key` (`apps/till/src/widgets/floor-key.ts`) belongs to the till. It keeps
its own open state: put one where a floor map shows and it draws the button and its sheet. Set
`covered` while a notice covers the button: the button is hidden, an open sheet closes, and the button
keeps its size, so a map that has it as `corner` moves no table. Its
`tap` part is the 44 px area around the 36 px button; a page that lines the button up with something
else adjusts that part. A new map fill, outline or state needs a row in
`apps/till/src/state/floor-key.ts`, which `floor-key.test.ts` beside it checks. A list-row icon the Key
names goes in that file's `KEY_ICONS`; icons it leaves out are named by their job's words (`jobMarks` in
`apps/till/src/state/floor-jobs.ts`).

A `wt-data-table` column's `activatesRow: false` is for the Products list's Available cell only. The
guard `scripts/row-opt-out.test.ts` reads source text for `activatesRow` and allows it only in
`apps/dashboard/src/widgets/product-list.ts`, not which column there sets it; nothing checks that a
table with an Edit item opens on a row click. The controls listed by `rowActivateButtonStyles` in
`packages/ui/src/row-activate.ts` sit above the row's activator and keep their own clicks. Give a
`wt-help-tooltip` inside the row `placement="inline"` so its button sits beside its text and
opens its own help. `rowHref`
makes the activator one named link; Enter and a plain click call `rowClick` with that link as the
opener. Set `rowLinkDraggable` to `false` when every row has its own drag or hold action.
For a mixed list, pass a function that returns `false` only for those rows.

For a list where links open the records, put `rowLinkColumn(label)` last in the column list.
The label names the column for assistive technology. The column stays out of the column chooser. The pinned cell
uses the row’s address, and keyboard focus stays with the named row link.
In a list that also has row menus, or where some rows open nothing, use `rowLinkChevron()` in the pinned
end column on each row that only opens its record. Give the marker only to rows with a `rowHref`. Use `hideHeadingLabel` when
the column contains only chevrons, so the heading is visually blank.

In a plain table, put `rowActivate({ label, onClick })` from `packages/ui/src/row-activate.ts` (with
`rowActivateStyles`) in any cell: `onClick` receives the opener to give focus back to; pass `href`
for a named link. Use `pinnedRowLink` to keep the address available in a sticky actions cell.

`wt-button` has no `type` property (see Forms). `wt-button loading` ignores presses and marks itself
`aria-disabled` but stays focusable ([how it looks](../../DESIGN.md#buttons)). A button switched off with `?disabled=${busy}` is not `loading`. `wt-button unavailable`
is for an action that cannot go ahead now but whose tap should say why: it paints as `disabled`
does in every variant, except that a `loading` button keeps its loading look, and is marked
`aria-disabled`, but stays focusable and passes its click on, so the screen's handler starts nothing and shows the reason. When a status line already on the screen gives the reason, the handler does nothing. `disabled` takes the button
out of the tab order and swallows the click. `unavailable` applies to action buttons, not `href`
links. `wt-spinner` on its own is
a `role="progressbar"`, not a live region, so give `label` the localized text; beside a status text
that announces itself, use `wt-spinner decorative`. Set `--wt-spinner-play-state: paused` on a decorative ring that marks a reader waiting for a choice.

Define a `wt-data-table`'s columns and cell content in the consuming screen so domain actions stay
outside the primitive. Always supply `aria-label`; use its loading, empty and error properties
instead of replacing the table. Text sort values use `compareLabels` from `@waitron/shared`. The
`empty-action` slot shows only while `rows` is empty. When a screen supplies an action for an empty
table, the widget passes it through (`<slot name="empty-action" slot="empty-action">`). Every dashboard table passes
`tableNoMatches()` from `@waitron/dashboard-kit` as `noMatchesMessage`. A screen that filters its rows
before handing them over chooses the empty sentence itself, because the table cannot tell nothing
made from nothing matching.

Table cells line up by their first line of text. A flex-row cell takes its line from its first item,
so that item must carry text, or the row uses `align-items: baseline`. `topAligned` starts cells at
the top instead; guards: the `topAligned` case in `packages/ui/src/components/wt-data-table.test.ts`
and the "at the row's top, on one line" cases in `apps/dashboard/src/screens/menus-screen.test.ts`,
which measure three rows at 1280 px only. `denseRows` sets no row height: give the row a control with
a `--wt-tap-min` target where you need a 44 px minimum.

A reorderable table (`ReorderController.tableStyles`, `packages/ui/src/reorder-table.ts`) lines its
body cells up by the baseline. Guards, weaker than their name: the first-line cases in
`packages/ui/src/reorder-table.test.ts` (in a 300 px wide table, one theme only) and in the tests of
the Product editor, variant table, Courses list, option list, section member list, Extras list and
Prep stations screen check only that a control's middle falls within the first line's box, so a
control up to about half a line off still passes. For a one-line row, only the Product editor's and
the option list form's check that the text shares one centre line with controls beside it.

**Style your own cell markup with `part=` and `::part()`, never with a CSS class.** A cell callback
returns a template, but the nodes it produces are rendered by `wt-data-table` and so end up inside
`wt-data-table`'s shadow root — not your screen's. A stylesheet only reaches nodes inside the shadow
root that adopted it, so a `.swatch` rule in your screen's `static styles` silently matches nothing.
Put `part="swatch"` on the markup and write `wt-data-table::part(swatch)` in your screen instead. To
reach inside a nested primitive, set the token it reads on the host, or put
`exportparts="button: <name>"` on the `wt-button` and style `wt-data-table::part(<name>)`.
DOM-presence tests cannot see an unstyled cell, so assert a computed width or colour when you add a
styled cell.

**What the guard does not see.** `scripts/data-table-cell-classes.test.ts` reports a class that one
file both puts on cell markup and styles in its own `css`, and is weaker than its name. It reads each
file alone, and only a file whose text contains `<wt-data-table`. Cell markup is the value of a
`cell` property, each argument of a call to a function named `cell` and a `.rowControls=${…}`
binding, plus the bodies of the functions those call. It misses a method inherited from a superclass,
a function passed as a value (`.map(this.#row)`) rather than called, a getter, a static method called
through the class name, a helper imported from another file, and the placeholder of an `@event=${…}`
binding. It reads only the static text of `class="…"` and the keys of `classMap({…})`, and only the
class selectors of the file's own `css` templates, never an imported stylesheet or an interpolated
selector. It can wrongly refuse a class that another element in the same file styles, markup reached
through a callback the cell builds but does not run, the arguments of an unrelated function named
`cell`, and an outer function whose name a destructured or loop variable reuses at the call.

Set `pinned: "start"` on the first column of a flat table with static rows or individual cell
controls and no totals, as in By department and Device profiles → Printers. Give each name
`part="pinned-label"` to wrap long names as the viewport narrows. In a `report` table, the label
also leaves room for figures beside it. The divider stays beside the pinned label while the table
overflows. The far edge fades while there are more columns in that direction.

**A last column with `pinned: "end"` stays at the trailing edge of the table's box while the other
columns scroll sideways under it**, so a row menu can be kept on a phone's screen. Every row-menu
column keyed `actions` sets it (A155; guard: `scripts/pinned-actions-column.test.ts`, weaker than its
name: it knows a row-menu column only by a literal `key: "actions"` and reads only non-test `.ts`
files under `apps/` and `packages/`, and never checks that the column is the table's last). A column
of direct buttons uses another key. Other guards: the pinned cases in `wt-data-table.test.ts` and
`wt-data-table.a11y.test.ts`; `wt-data-table.scaled.test.ts` for the pinned cell's leading line, at
150% only; and a phone-width case per dashboard table, most built on `expectRowMenusOnScreen`
(`packages/ui/src/test-helpers.ts`), except the in-use products table, whose column holds a button and
which checks it by hand, and Alerts, whose phone rows draw their buttons inside the shared alert row
(`hiddenOnPhone` leaves the column out) and which checks them there.

**What the guard does not see.** `scripts/pinned-actions-column.test.ts` misses a key not written as
the literal `key: "actions"` (a variable, a shorthand, a computed name, an `as const`). It does not
know which objects are table columns, so every object with that literal key is held to the rule and a
data column must take another key.

What stays in view while a table scrolls is in
[Tables and their filters](../../DESIGN.md#tables-and-their-filters). The
dashboard's main column supplies `--wt-table-max`. The table card and toolbar share the same inline
edges. `wt-dialog` resets `--wt-table-max` so the dialog body owns its scrolling. Outside the
dashboard a table grows unless its caller caps it. Guards: the capped-table cases in
`packages/ui/src/components/wt-data-table.test.ts`, heading resize and reconnect cases in
`wt-data-table.lifecycle.test.ts`, both-theme cases in `wt-data-table.a11y.test.ts`, and the shell's
cases in `apps/dashboard/src/dashboard-app*.test.ts`; these suites do not inventory every dashboard
table.

Supply `rowParent` — a `(row) => string | null` returning the parent row's own key, or `null` for a
top-level row — to switch the same table into tree mode. Collapsed state lives inside the component,
not the caller. The arrow keys are left alone when they come from a control inside a cell that uses
them itself. Guard: `packages/ui/src/components/wt-data-table.tree-keys.test.ts`, weaker than its
name: of the controls that keep their keys it tries a text field, a control that cancels the key, one
naming an arrow in `aria-keyshortcuts`, and a nested table's row button and empty-table button, never
a list, a menu or Menu structure's real grips.

A tree whose box is 440 px wide or less gets the `narrow` attribute, read when the table starts
watching the box (guards: the "phone layout or not from the first frame" and "keeps the phone layout
or not it drew on its first frame" cases in
`packages/ui/src/components/wt-data-table.lifecycle.test.ts`, weaker than the rule: they cover a
first draw, not a return to the page). A screen that shows a table it drew hidden calls the table's
`measureWidth()` before the next frame (guards: the "measured when shown" cases in the same file and
the "held hidden until the products load" cases in
`apps/dashboard/src/widgets/product-browser.test.ts`, weaker than the rule: they cover the call, not
a table shown without it).

A tree also answers `isExpanded(key)`, opens or closes a branch with `setExpanded(key, expanded)`
(no event), reports the order it would draw a set of siblings in with `sortedSiblings(rows)`, and
`revealRow(key)` opens every closed branch above a row and scrolls it into view. Any table answers
`filterValues(key)`, takes a filter choice with `chooseFilter(key, values)`, and lists the rows the
search and filters show with `shownKeys()`.

### Bookings by table

On wide screens, pass the day's rooms and bookings to `wt-booking-timeline` as `day` and the
list's menu actions as `actions`. Keep the service key from `onSelect` on the screen and pass
it back as `selected` when you return from List. The timeline names other services with
unassigned bookings below the service picker. On a phone, use List.

### Remembered, searchable, filterable tables

The Filters panel puts Clear all and Close filters on separate rows when the buttons cannot fit
side by side.

Dashboard main lists offer remembered column choices. `scripts/dashboard-table-customisation.test.ts`
checks that each main table tag names a preference key and that each language has every shared
filter and column label. It is weaker than a rendered check:
it cannot see dynamically built tags or determine whether the runtime columns offer a choice. Its
file-and-label exceptions cover dialogs, pickers, the owner's Servers choice,
the fixed Old box and New box comparison in Payment differences,
and tables with fewer than two movable columns. Browser tests check each added chooser.

Use `holderNames(names, shown, locale)` from `@waitron/dashboard-kit` to list names in the order you supply. It defaults to five names and the current language. An empty list reads “No people” in English. When you have only a count, show that count instead.

For a dashboard list, give the table a `phoneRow(row, context)` callback that returns `title` and optional
`end` and `detail` content. The second argument is the same context passed to a regular cell. Set `phoneRowLabel` if the summary needs a different heading from the
first column. At 48 rem wide or less, the table uses the summary in the first column and keeps its
row controls and its pinned end columns, except one set to `hiddenOnPhone` (below). For a detail that names its value, such as “Works in: Kitchen”,
`phoneRowLabelled(label, value)` from `wt-data-table-phone-row.ts` keeps the label whole and beside
the value’s first word. If the two together are wider than the line, the word splits.
`phoneRowJoined(items, separator)` from the same file puts `", "` between names or `" · "` between
details, skips empty items and returns `nothing` when none are left. A line breaks after a separator,
never before it, unless a button or one long word before it fills the line. Top-level rows without an expand control start at the usual
text inset. Phone rows use the regular vertical padding even if the table sets `dense-rows`.
Set `hiddenOnPhone: true` on a `pinned: "end"` column to leave it out of the phone row when the summary draws the same controls itself, as Alerts does with `dashboard-alert-row`; the wide table keeps it.
Set `disclosure.label` to a short count such as “2 variants” to move a branch’s separate expand button
under its details. The button uses the cell’s bottom padding for its 44 px tap target. Optional
`disclosure.detail` stays beside the count. Use `disclosure.description` to name the row while leaving the count as the button’s label. The table keeps the row’s own
action and uses the same expand and collapse state. Products Tree and Floor plans use
`phoneJoinedRowInset` from `wt-data-table-phone-row.ts` to indent details below their parent rows.
When the whole row toggles or the row has no children to show, the count is text.

Use `PhoneRowLayout` when the screen draws a different component at each width, as in Floor plans,
Bookings and Purchases. Add `phoneRowLayoutProbe` to the screen and include `phoneRowLayoutStyles`.
Wait for `narrow` to be defined before drawing the list. Add `phone-row-table` to the phone table so it
keeps its controls during the switch. Give the controller a callback that finds a focusable target
from the previously focused element. Return a target when the switch removes that element.
Headings remain accessible and appear when focused. The search field indicates focus with its own border. Filters, search, sort and saved column choices still use the table’s regular columns. The column chooser
appears in the wide view. Use `layoutHiddenColumns` to omit particular columns from the regular
table while retaining its search, sort, filters and column choices. The fixed phone summary keeps
its heading and its pinned end columns, except a `hiddenOnPhone` one, regardless of that list.

Set `report` for one-line report rows at `--wt-tap-min` height. Mark numeric columns with
`numeric: true`. Sort on the raw number, even when the displayed value contains a currency sign or
thousands separator. Use `rowHeader: true` for the column that names each row in a report without a
row click action. For an always-open report tree, give the table a name, set `rowCollapsible` to
return false, and use `hide-tree-spacer`. Give the same report a separate `viewKey` on each screen
that shows it.

Give a report without row selection or row controls `totalsRows` to show the report's supplied
totals below the detail. Use a single heading row in a tree report with totals. Each total row has a
`label` for the first column and `cells` keyed by column. A label accepts text or Lit markup. A total cell accepts text, numbers or Lit
markup. Set `spanEmptyColumns: true` on a total row to let its label use the space up to the
first visible column with a key in `cells`. The table follows the current column order.

`wt-data-table` draws a toolbar if `searchable` is set, it offers Filters, a column is `choosable` and
the columns hold at least two movable ones (every column but the first and a `pinned: "end"` one), a
tree has an `expandAllLabel`, or the screen supplies a `toolbar-date`, `toolbar-start`,
`toolbar-end` or `toolbar-search` control. The toolbar stays available while the table is empty, while a read is
pending or refused, and when no rows match. Set `loading` for the table's waiting state and
`readError` for a refusal with a retry. The empty message and `empty-action` appear below the
toolbar when there are no rows.

The search box appears only when `searchable` is set. Set `searchLabel` to name what you can find and
`searchPlaceholder` when a different hint helps. The Filters button uses `filtersLabel` and places
a `wt-count-badge` with `tone="notice"` beside its icon. The count follows the label in
the button's name ("Filters 1"). A filtered heading draws the teal line under its visible text and
includes the filtered state in its accessible name. The filter controls, filtered headings, column chooser and
spoken column positions follow the page language. Set an individual label such as
`filtersClearAllLabel` only when your table needs different wording.

Where the panel opens is in [Tables and their filters](../../DESIGN.md#tables-and-their-filters). Its
breakpoint, `SIDE_FILTERS_WIDTH`, is fixed: [Filters sizing decision and test](../backlog/menu.md#filters-keeps-a-fixed-breakpoint).
Beside the rows it is in the flow; over the full screen it is a popover, with Tab kept inside.
Its Close button, Escape inside it, or the Filters button close it, and
the first two return focus to the button.
Put the `wt-date-range-filter` that filters this table in `toolbar-date`. The date chip leads the
toolbar, followed by Filters, `toolbar-start`, Expand all, `toolbar-end`, Search and Customise.
Custom date fields open on their own row below the chip and Filters. At stacked-search widths,
that row sits above Search and Customise.
[`shared-table-date-filters.test.ts`](../../scripts/shared-table-date-filters.test.ts) checks
for misplaced date chips in dashboard source files with a shared table and Filters panel.
It reads markup and cannot tell which request a date changes.
Put a screen-owned search field in `toolbar-search` to fill
the available width like the built-in Search. The table groups Search and Customise at 640 px or less (`STACKED_SEARCH_WIDTH`). When the narrow
toolbar offers Filters, the built-in Search shares its line with Filters and Customise wherever
they fit. A slotted Search shares the Filters line when there is no column chooser. When a table
offers the chooser at that width, a slotted Search normally shares a separate line with Customise.

Style a column's header cell by its `column-<key>` part, its sort button by `column-sort-<key>`,
and its text label by `column-heading-<key>`.

The table builds a `wt-combobox` from each column's `filter` descriptor. The "all" row's empty
string means no filter. A filter with `multiple` holds any number of choices at once; picking the
"all" row unticks everything. A row passes it when it matches any chosen value, and it counts once
in the Filters badge however many it holds. The search box is named `search` and each dropdown
`<column key>-filter`. A row must pass every active filter and the search to show. A column exposes
text to the search with `searchValue`; a column without one is not searched. A filter's `value` may
return a list for a row that belongs under several options at once; the row shows when the list
holds a chosen option. Pass `sortKey`/`sortDirection` to choose the starting sort; the table then
owns it and emits `wt-sort-change`.

**One search rule.** The table, `wt-combobox`, the screens with their own search and the server's
searches all use the matcher in `@waitron/shared` (`textSearch`, `packages/shared/src/text-search.ts`;
the venue store registers it with SQLite as `waitron_search_rank`). The till's search of
receipts, corrections and refunds in Bills is the exception: while the box's list of
customers is ready it searches that list (`apps/server/src/customer-search-list.ts`), where one or
two letters match only the start of a word. A number typed in full comes first, then an amount
written as money, then the newest. Until the list is ready, after it fails, and for Overpaid, it
uses the shared matcher. A table row matches when its
`searchValue` columns hold every word typed, in any order, ignoring accents, capitals and
punctuation; a `wt-combobox` option, when its text and its `trailing` text together do. Matches
are listed closest first (`compareSearchRanks`), ahead of the table's own sort, which then orders
rows that tie; `rowGroup` still comes before both. In a `wt-combobox`, within each group, the
options its own text matches come first.

Give the table a `viewKey` and it remembers its sort and filter choices in the tab's session storage
— never the search text. A chosen option the column's current non-empty option
list no longer includes is cleared and the stored view rewritten without it. A chosen option whose
column is not rendered, has no `filter`, or has an empty option list waits instead: it hides no rows,
stays in storage, and is checked when the column next has a non-empty list. So one `viewKey` can
serve two layouts that show different columns. A `filter` may name an `initial` option, which it
starts on until a choice is made or restored; choosing "all" over it is then stored as a choice of
its own (an empty string, or an empty list for a `multiple` filter).

When a column offers some choices while the rest load, set its filter's `optionsPending` so
the table keeps applying the remembered choice. Once the choices have loaded, omit
`optionsPending` so the table drops any saved value the column no longer offers.

`filterValues(key)` answers the values a column's filter narrows rows by now — a choice, a
restored choice or its `initial` option — and none while it narrows by "all" or its choice waits.
`chooseFilter(key, values)` chooses as a person would: only the values the filter offers now, the
first of them on a single-choice filter, and "all" when given none. The choice is reported with
`wt-filter-change` and remembered under the `viewKey`. Given values none of which the filter offers
now, it changes nothing. Pass `{ remember: false }` to show a temporary choice while preserving
the earlier one in the saved view. `restoreFilter(key)` brings back the earlier choice without a
`wt-filter-change` event. A choice made by hand becomes the saved choice.

A table with `choosable` columns draws a Customise columns icon button, but only while its current
columns hold at least two movable ones. `isColumnShown(key)` reads whether the column is displayed after applying the
saved choices. A column that can never be hidden — the first column, any `pinned: "end"` column, and
a column with no `choosable` — shows `alwaysShownColumnLabel` ("Always shown"). The last visible
movable column cannot be hidden and shows `lastShownColumnLabel` ("Keep at least one shown"). A
hidden column keeps its filter in the Filters panel, which keeps narrowing rows, and search still
reads it; it stops sorting the rows while hidden, but `sortKey` still names it. With a `viewKey`,
visibility is remembered per browser in local storage under `<viewKey>:columns` as
`{ [column key]: boolean }`, and order under `<viewKey>:column-order` as a list of keys. Clearing `viewKey` returns the table to its default
columns, order and filters; the stored choices stay and come back with the key.

For a list searched and paged by the server, pass `serverPaging` with a zero-based `page`,
positive `pageSize` and `total`. Pass only that page's flat rows. The table keeps their order and leaves their
searching, filtering and sorting to the server.

The server mode emits `wt-query-change` after its columns and remembered choices are ready,
then when its effective query changes. Its detail carries `search` (including trailing spaces),
`sortKey`, `sortDirection` and `filters`. A hidden or unavailable sort column gives an empty
`sortKey`; the caller chooses its fallback. Listen to one query path to fetch pages, and reset the page when that query
changes.

Previous and Next emit `wt-page-change` with `{ page }`. Update `serverPaging` when you receive
the requested page; the table neither changes it optimistically nor remembers it in storage.
`pageRangeLabel(from, to, total)`, `previousPageLabel` and `nextPageLabel` supply localized words.
The page controls are hidden for zero rows, a pending read or a displayed refusal.

`TableRequestController` from `@waitron/ui` owns a list's request state. Give it an injected
page-read callback; call `setQuery` for changed search/filter/sort/locale values and `move` for a
page event. It waits 200 ms after typing, resets changed queries to page zero and ignores equal
queries. Set its page to the returned page
through `move` when the server clamps it. After a refused page move, restore `page` to the page
still shown so Next can retry. It cancels its timer on disconnect. Keep observation and error
recovery in the query layer: do not release the old observation during the typing delay, or a
read's recovery can lose its failure history. The callback owns how the whole dataset is searched
and sorted; the controller makes no assumption about the callback's sort.

Put a screen-owned field in `filters-start`. Adopt `tableFilterSectionStyles` from
`wt-data-table-filter-styles.ts` and use `table-filters` around the `filter-section` elements so
screen-owned fields have the same spacing and separators as column filters. Pass active tags in
`externalFilterTags` as `TableFilterTag` entries with `key`, `label`, `choice` and `remove`. Give
the tag a `columnKey` to
mark the corresponding heading. The table combines these tags with its column choices for any
paging mode. It offers Filters as soon as there is a slotted field, a column filter or a supplied tag.
Handle `wt-filters-clear` to clear the screen-owned fields together. Its empty detail object is
sent once on Clear all when the table has a slotted filter, supplied tags or server paging. Clear
all appears inside the open panel, or beside two or more tags while the panel is closed.
Use `preset-field` on a `wt-date-range-filter` in the panel. It places its presets in a
combobox and keeps the optional date inputs below the selection.

In tree mode the table keeps a match's ancestor rows and tells each cell, via its second argument's
`ancestorOnly`, whether the row is present only to hold a descendant's place.

A tree row for which `rowJoinsParent` returns true is drawn at its parent's indent, while its
`aria-level` still puts it a level down. `rowKeepsChildOrder` keeps such children in their own order
whatever sorts the table; `sortedSiblings` answers that order too. The toggle button a branch row
draws when its `rowActivation` is not `"toggle"` carries `part="tree-toggle"`; `rowToggleParts` adds
part names after it. In tree mode the heading over the tree's column is wrapped in
`part="tree-heading"`. Supply `rowControls` to render controls in the leading column shared with
selection checkboxes, outside tree indentation, and name that column with `rowControlsLabel`;
`rowControlsAlign="center"` centres them. Put a full-width lower toolbar in the `toolbar-bottom`
slot.

Use `wt-modal` for an add or edit form. Give it a `size` chosen by its content: `compact`
(`--wt-modal-compact-width`), `standard` (`--wt-modal-standard-width`), `wide`
(`--wt-modal-max-width`) or `full` (the viewport less `--wt-modal-inline-margin` on all four sides).
A modal given no size, or a value not listed, is wide. Each size but full reads only its own
token: an ancestor's `--wt-modal-max-width` resizes an unsized or wide modal and leaves a compact or
standard one alone. A size is not passed down to a modal opened inside another.

`height="medium"` (`--wt-modal-medium-height`) gives a modal of any size one fixed height; it is not
shrink-to-fit (owner, 2026-10-15). `height` takes only `medium`: unset, or any other value, keeps
the height the size gives.
The inline padding of its body and footer (`--wt-modal-inline-padding`) is never less than half the
help badge's target (`--wt-help-badge-target`), so a badge hanging off a full-width field stays
inside the modal. It is a fluid `clamp()` value rather than a breakpoint because a media query cannot
read a custom property, and `packages/ui/src/no-hardcoded-chrome.test.ts` refuses a literal `px` or
`rem` breakpoint in a `packages/ui` primitive. Unlike `wt-dialog`, the body is a Tab stop even when
it does not scroll, and the modal opens with focus on its body. Put `wt-form-actions` in its `footer`
slot; the dialog then shows that row's message in its footer, above the buttons. This needs the
`wt-form-actions` itself in the footer slot: one wrapped in another element shows its own message
inside its row.

Opt into `fixed-heading` on `wt-dialog` or `wt-modal` to keep the heading, description and help
above the scrolling body. Opt into `sticky` on `wt-tabs` to keep its strip at the top of that
scroller. Both options default off. A component that sticks its own row at the top of a dialog's
scrolling body sets `--wt-tabs-sticky-height` on its host to that row's height plus 1 px, as
`TillUseHeight` does, so a focused field stops below it.

`wt-dialog` exposes `::part(heading-row)` for the flex row that holds the heading and `help` slot
and, with `back-label`, the back arrow.
The restore time check uses that part to place the language links at the trailing edge.

For the drive and Cloud backup lists, Setup’s `backupChoiceStyles` styles a `fieldset.backup-choices` with a legend and a `ul` of radio labels. Each label is at least `--wt-tap-min` tall.

Use `tickList` and `tickListStyles` from `@waitron/ui` for a searchable tick list. Include
`baseStyles` in the component for the shared keyboard focus ring and row sizing. **Select all
listed** changes only visible choices that can be ticked. Keep the selection in the caller's draft. Set `--tick-list-footer-height` on the host to leave room for a sticky footer when a row
receives focus. Use `tickListRows` with `tickListStyles` in shorter groups; give the group a
fieldset and legend. Add `tick-list-full-size` beside `tick-list` for 20 px checkboxes on rows
whose labels are at least `--wt-tap-min` tall, including when a reason appears under the name. These rows have no dividers.
A full-size row with a reason or an error under it stands 16 px (`--wt-space-4`) above the next
row; one-line rows still touch.
A row's `required: true` adds a red `*` after its label and the box's native `required`.
For a missing tick, set `error` to `EMPTY_REQUIRED`. The label turns red, the box reports
that it is invalid and its reason stays linked. Any other non-empty `error` shows in red under its reason, joins the box's description and marks it `aria-invalid="true"`.
`tickGroup(options)` takes the same options as `tickListRows` and draws its rows full size in a
plain `div class="tick-list tick-list-full-size"`, with no fieldset and no legend. Use it for a
stand-alone tick, or a tick under a visible heading, where a legend would only repeat the tick's
sentence or the heading, so a screen reader would read it twice. It looks the same as the fieldset
version. A group that needs a title of its own still uses a fieldset and legend around
`tickListRows`.

Use `mainOrSpare(successor, sending, error, choose, back, liveSince, spareWarning)` from setup’s
`screens/setup-recovery.ts` before confirming a restore. Pass the full replacement ID
or `null`, and the last write time if the box supplied one. On the stopped restaurant’s page,
pass `spareWarning` only when the box could read its own sales and counted unsent invoice
records. It appears under **Add this box as a spare**. The caller focuses the heading
and handles `"main"`, `"spare"` and Back. Main lets the person review the two statements.
Spare takes them to the join page if they agree to discard any unsaved changes.

**A reused `wt-modal` and a late close.** The native `<dialog>`'s `close` event lands asynchronously
relative to the `open` change that triggers it. `wt-dialog` drops a close report that arrives while
its native dialog is open again. A report for a dialog that is still shut
does arrive, so a handler that turns `wt-close` into a Cancel checks that it is still meant to be
open, as `apps/dashboard/src/widgets/product-editor.ts` does; a page reusing one modal for every edit
arms a flag when it closes the modal itself, as `apps/dashboard/src/screens/profile-screen.ts`
(`#closeModal`) does. A dialog with `dismissible` off whose `open` is still true is shown again and
sends no `wt-close`.

You can set `open` while the component is detached; it opens after attachment. Cancelling that
opening before attachment leaves it closed.

Set `open` to show or close the modal, and listen for `wt-close` to handle dismissal, including
Escape. In Chromium, on close the browser hands focus back to whatever had it when the dialog opened
(or as a dialog taken off the page was put back). When that element was removed, disabled or hidden
while the dialog was open, or was the page body, `wt-dialog` (and `wt-modal`) moves focus: to
`opener`, an optional property naming where focus should go, when that is still on the page and
takes focus. Otherwise it walks outward from the element that had focus at opening (or from the
dialog), trying the tab stops (`packages/ui-core/src/tabbable.ts`) inside each enclosing element; the
first that takes focus keeps it, and when none does focus stays where the browser left it. This happens before `wt-close` is sent, so a screen that
hands focus back itself, from `wt-close` or after the update, still has the last word.

Variant- and state-like properties (`variant`, `size`, `align`, `name`, `raised`, `disabled`,
`loading`, `unavailable`, `decorative`, `checked`, `invalid`, `open`) all reflect to attributes, which is what makes
`:host([variant="..."])`-style styling possible — see "Adding a primitive" below.

### Built-in icons

`wt-icon` in `@waitron/ui-core` includes `account-person`, `calendar`, `check`, `chevron-down`, `chevron-left`, `chevron-right`, `close`, `close-thin`, `download`, `hamburger`, `inherit`, `menu-retry`, `menu-search`, `search`, `search-clear` and `warning`.
Importing `@waitron/ui` registers the shared icons in `packages/ui/src/components/wt-icon.ts`.
Use `menu-contract` for **Open contract…** in a user’s menu.
Use `menu-guests` for the two-person icon on the bill menu’s table link and the Guests row.
Use `open-in-new` on links that open a separate tab, as in the till’s Dashboard row and the Dashboard’s public menu link.
Some links that open a separate tab have no icon, such as the two app store links under an
authenticator app’s set-up; the spoken names of those two say they open a new tab.
Register other icons in the consuming app using `registerIcons`; a name an app registers again
replaces the shared drawing there.

```ts
import { registerIcons } from "@waitron/ui";
registerIcons({ "my-icon": "M2 8 L6 12 L14 4" });
```

Register the other names used by primitives, such as the `wt-row-actions` kebab icon, in each
consuming app so they draw there. `grep -rn "registerIcons(" apps` lists the registrations.
`chevron-down` and `check`, which `wt-combobox` and `wt-colour-chooser` draw, are built in.
`DROPDOWN_ICONS` (exported from `@waitron/ui`) holds the same two drawings; `DASHBOARD_ICONS` spreads
it in and the till and setup apps register it. Each app's `src/dropdown-icons.test.ts` mounts a
`wt-combobox` and checks that its chevron and its chosen row's tick draw.

### Selection mode

Clear the selection when you navigate. Cancel clears the selection and exits selection
mode. It does not cancel a Delete you have already requested.

Use the dashboard layout of `wt-selecting-header` directly below Search. Keep the header mounted and
open it when you enter Select mode. Pass the count, Cancel and More actions labels in the current
language. Use `cancel-accessible-label` when another Cancel on the page has a different purpose.
Cancel is at the left and a destructive action, white with a red line and red words, at the right edge.
Pass action IDs, labels and any destructive, disabled or loading states. Handle `wt-selecting-action`
using its `detail.action` ID. `focusAction(id)` focuses that action's button; Units calls it before
opening its destination picker so the dialog can return focus to Move to… on browsers that leave
focus where it was after a click.
Where the list has no heading row with its own box, set `select-all-label` to show a tick box before
the count. The label is spoken only. Pass `selected-count` and `selectable-count`: the box is empty when
nothing is ticked, a dash when some rows are, and ticked when all are. Leave greyed rows out of both counts and include rows that
are not loaded yet. `wt-selecting-all` sends `{ all }`: `true` asks the page to tick every row, `false`
to clear them.

The bar stays on one line and folds by what fits, not at a set width. When the line is too long, the
last ordinary action goes under More actions, together with every destructive one, then one more
ordinary action at a time. An only action never folds, so a bar with one action needs no
`more-label`; a bar with two or more does. `focusAction(id)` does nothing for a folded action. Pass
`countWidthLabel` with the count at 2 or more, so that going from one ticked row to two moves nothing.
Write the count label as the number, its word and then, after ", ", anything about hidden rows:
"2 selected, 1 hidden" may take two lines, broken after the comma.
The bar's 4 px edge takes `--wt-form-actions-surface`, or the page colour where none is set.

When the line is still too long with everything folded, or with its only action, the bar is tight
(`data-tight`). The word after the number is then cut with "…", and dropped where not even the dots
fit. The label's first word and what follows the comma are never cut. The status region keeps the full words for a screen
reader. If there is still too little room, an only action's words take more than one line, broken
inside a word where a whole one does not fit, with a hyphen where the browser knows the language.
Where only a few letters of large text would fit beside the number, that action takes a line of its
own below, at the right edge.
While a folded action runs, a spinner takes the place of the More actions dots. Guard: `packages/ui-core/src/components/wt-selecting-header.folding.test.ts`,
weaker than the rule: it checks named widths, labels and text sizes in Chromium, with a stand-in for
the menu. `packages/ui/src/components/wt-selecting-header.menu.test.ts` checks the bar with
`wt-row-actions` itself.

In Waitron, import the bar from `@waitron/ui`, which brings its menu. In Cloud, import
`@waitron-io/ui-core/components/wt-selecting-header`. That package has no `wt-row-actions`, so the bar
never folds there: give it one action.

Guard: `scripts/dashboard-selection-bar.test.ts`, weaker than its name. It looks for a literal
table selection binding, a live count and a button with a known action word in the same source
file. It can miss counts with unfamiliar wording, buttons whose labels are set through a property,
and controls assembled across files. It can flag an unrelated action in a file that also draws a
live selection count.

### Status badges (`wt-lozenge`)

`tone` is `neutral` (the default), `current`, `success`, `warning` or `danger`. Padding follows the text
direction, including in forced colours. A badge never grows
past the box that holds it: words too long end in an ellipsis unless `wrap` is set. A badge may draw
as plain text where a tight phone row needs it: an ancestor, or a `::part` rule on the badge, sets
`--wt-lozenge-plain: true`, which works only in browsers that support style container queries.

Themes, Access roles and Units use `listNameWithBadge` for the wide name cell. Add `listNameBadgeStyles`
to the Dashboard screen and pass the name with `part="name"` and the lozenge with `part="row-badge"`.
The badge wraps below the name when the cell runs out of room. On a phone, use `phoneRowJoined`
to place the badge among the details below the title. Leave `part="row-badge"` off there: its negative
margin is for the wide cell, and on a phone it pulls the badge onto the lines above and below.
Themes and Access roles still set it on a phone.

`wt-course-heading` uses a neutral badge for passive Held. Its `mark-label` supplies both the badge
text and the words in the accessible heading. Use `mark-action` when staff can change the timing
from the heading itself. The `mark` part exposes the badge’s outer box. The text inside the badge
uses the lozenge’s colour and font-size tokens.

Set `.expanded` on `wt-course-heading` to draw the title as a toggle with the same fold triangle as
`wt-disclosure` with `leading-marker`, beside its first line. Separate actions sit outside the toggle.
Set `--wt-course-heading-title-basis: max-content` where an action group moves below the title
whenever it would make the title wrap, as on Till Order’s held courses with Fire and Serve all.
Handle `wt-toggle` with `{ open }` to update the value and show or hide your rows. The `end` slot
holds separate actions or a count. Calling `focus()` on a heading with `.expanded` set focuses its
toggle.

`scripts/status-badge-styles.test.ts` refuses a `.pill`, `.badge` or `.tag` class, or a `pill`,
`badge` or `tag` part, in a `css` rule outside `wt-lozenge`, bar the files it lists with a reason.
It also checks the till portion picker's `.mark` class.
It is weaker than its name: it reads, as text, every template tagged `css` in `.ts` files under
`apps/` and `packages/`, other than tests and `src/testing/`; a badge drawn under another class
name, through a `${…}` expression or `unsafeCSS`, in a `style` attribute, a `<style>` element, a
`.css` file or a template with another tag passes.

### Icon buttons with a tooltip (`wt-icon-button`)

Give `wt-icon-button` a localized `label` and an `icon`; bind `.pressed=${state}` for a toggle,
including its initial `false`, and omit it for an action. Set `disabled` while the action is
unavailable. The consumer changes the pressed state; the component emits the native click once.

Native controls with their own count or trigger paths use `iconButtonStyles` and `trackIconTooltip`
(`packages/ui-core/src/icon-button.ts`, also exported by `@waitron/ui`) instead: the table's Filters and
Customise buttons, the till's menu Filter, and the folded sidebar strip. The pressed look follows the
button's `aria-pressed` or `aria-expanded`. Its name is its `aria-label`; an `aria-hidden`
`.icon-tooltip` inside it repeats that name. Bind `trackIconTooltip` to the button's
`pointerenter`, `pointerleave`, `focus` and `blur`: while the pointer is on it or it has focus,
Escape hides the tooltip, which can show again once both have left (WCAG 1.4.13). Binding it also
means a click on a showing tooltip does not press its button. Set `--wt-icon-tooltip-above: 1` on an
ancestor to open the tooltip above the button, where below it would cover another control, and
`--wt-icon-tooltip-end: 1` to end it where the button ends, for a button at a trailing edge.

### Password visibility

For a password, PIN, passphrase or provider secret, set `type="password"` on `wt-input`.
Bind `.passwordVisibility` with localized `show` and `hide` button names and `shown`
and `hidden` announcements. Use a distinct button name for a confirmation field. If a form
resets and keeps the same field and value, call `maskPassword()` to hide revealed text.

### Kitchen board choices

On a dedicated station or pass, use `kitchenDeviceHeader` from
`apps/till/src/widgets/kitchen-device-header.ts`. Pass the board name and the device’s language
loader and device-chooser setting. Add the board’s counts and a station action when present. Supply
the Columns guide link to show Columns and handle its `open-columns` event with the existing
Columns dialog. Set `controls.switching` to the translated destination message for the neutral `wt-banner` below the header. Keep the old screen inert and announce the message outside it. Pass `controls.account` with the device API and the venue’s `clockingAvailable` setting
to open **You** in a dialog. A dedicated Pass display supplies `viewOnly`, omits **You** and uses
the default work columns.

Pass `controls.size` and `controls.pickSize` for **Text size**. The device keeps one selection
across boards. Use the board’s body, small, kitchen dish, count, note and detail font tokens for
new content. They scale together at 100%, 115% or 130%. Keep the header and dialogs at their
usual sizes.

For a Station device, supply `controls.stations` with the summary and the callback that opens
`kitchenStationSettings`. Pass the current layout and its change handler for the Merged and Tabs
choice. Give the sheet the header’s menu opener and the effective Control, Watch
and Off choices. When a Station device only watches, give the existing Pass display those station
names and keep the Stations callback available. The till’s Station and Pass views use their normal
Back and Columns controls.
For the ☰ on a `wt-row-actions` trigger, place `screenMenuIcon` inside the row actions and include
`screenMenuIconStyles` in the host’s styles. The till floor and the kitchen device header use both.

In a Device profile, use `renderTillKitchenChoice` from
`apps/dashboard/src/widgets/device-profile-kitchen.ts`. Pass the current board kind, its scope
controls, any refusal, and the callback that updates the draft. A till can choose **None**.
Inside the **Which screen it shows** group on a kitchen profile, pass `kitchenDisplay: true`
to offer the three board kinds and use the group heading as the accessible name. The bar explains
handheld use for a till station and unavailable actions for a pass monitor. The board's scope starts directly below, at the same left edge.

### Accessible, clickable labels (`wt-input`, `wt-textarea`, `wt-price-input`, `wt-number-stepper`, `wt-switch`, `wt-slider`, `wt-combobox`)

On a non-compact `wt-combobox` with its label inside the field, use `wrap-label` to let a long
label take another line. A single line keeps the usual field height, as in Change staffing.

Use `label-above` on `wt-input` for a separate label above a compact field. The required star stays with the label.

All of them associate their visible `<label>` with the control through a real `for`/`id` pair —
not by wrapping the control inside the `<label>`. A named `wt-input` or `wt-combobox` uses that
semantic name for its `name` and `id`. An unnamed input, an unnamed combobox, every `wt-switch` and
every `wt-slider` use a module-level counter (`wt-input-N` / `wt-combobox-trigger-N` /
`wt-switch-N` / `wt-slider-N`). A named `wt-address-lookup` likewise uses its name for its input's
`name` and `id`; an unnamed one uses a counter (`wt-address-lookup-N`). If you add a labelled
primitive, follow this pattern.

- `wt-switch`: `name` forwards your semantic field name to the native input; unnamed switches
  omit it. Because the control also carries `role="switch"`, its `<input>` additionally sets
  `aria-label` from the `label` property. Use `required` for the shared visual marker on a visible
  label. Validate the answer in the form, as for the separate terminal confirmation.
  On the Dashboard, use `switchWithHint` and `switchHintStyles` from
  `apps/dashboard/src/widgets/switch-hint.ts` for a hint under a switch. Set the same text
  in `description`. Pass `null` to hide the hint while keeping the same switch and its focus.
  Clear the description too so screen readers no longer announce the hint.
- `wt-combobox`: the visible `<label>`'s `for` points at the inner `.trigger` button's `id`. The
  trigger also carries `aria-labelledby` (see "Accessible names").
- `wt-colour-chooser` gives its `.trigger` the same id (`wt-colour-chooser-trigger-N` when unnamed);
  its label names the trigger through `aria-labelledby`, not `for`.
- `wt-textarea`, `wt-price-input` and `wt-number-stepper` follow `wt-input`.

A closed pick-several field's accessible name includes every picked name. A combobox option's `icon`
appears in the open list and its picked field or link trigger; use `iconLabel` when the icon carries
meaning, otherwise the icon is decorative.

### Check the time

Use `wt-box-time-dialog` with `locale`, `open` and a `view`. Use the `waiting` view with the wait message in the default slot. Close sends `close` unless you set `required`. For a developer box with only its own reading, omit `deviceAt` and set `differs` to false. Otherwise an asking view supplies both epoch readings, the host’s decision about whether they differ, and any refusal or pending action. In an asking view, `checkAgain` gives the device-correction step a way to refresh the readings. Listen for `wt-box-time-action` and read `detail.action`. The host checks authority and sends clock requests. Set `required` to remove dismissal and `seconds` to display seconds in both readings. Pass `timeZone` when the readings should use the venue’s zone, as in Setup. Restore slots its language links into the window heading. Setup uses the same slot for its language chooser.

### Accessible names (`wt-button`, `wt-dialog`, `wt-input`, `wt-combobox`)

An `aria-label` or `aria-labelledby` on a control that draws text must contain that text word for
word, as one unbroken run of the name's words (WCAG 2.5.3, Label in Name). axe-core 4.14 checks it
(`label-content-name-mismatch`), after dropping anything in parentheses from both the drawn text and
the name, so "Bar 1 (B1)" fails on a control that draws "B1". It checks only a control a mounted test
draws, and only where the control has an `aria-label` or `aria-labelledby`: a fix that removes the `aria-label` is checked by
reading the name back (`toHaveAccessibleName`), not by a green axe run. Measured with axe-core
4.14.0 in headless Chromium on 2026-10-17, each control given an `aria-label` that leaves out the
text it draws: a `button`, a link, an `option`, a `tab`, a `menuitem`, and a button drawing a single
digit failed; a `group`, an `img`, a heading and a table cell were not checked; a `checkbox`,
`radio`, `switch`, `menuitemcheckbox` and `menuitemradio`, and a button drawing a single letter, "×"
or "…", came back undecided. `expectNoA11yViolations` fails on no undecided result other than colour
contrast, so those pass. Context the eye gets from the layout goes in visually hidden text inside
the control, or stands before or after the drawn words in an `aria-label`, never between them.

A shadow-DOM host's own `aria-label` attribute does not reach the focusable element inside its
shadow root on its own. Every primitive that can otherwise end up with no accessible name forwards
one:

- `wt-button`: declares `@property({ attribute: "aria-label" }) override ariaLabel` and binds it
  onto the inner button or link — needed for icon-only buttons.
- `wt-dialog`: points the inner `<dialog>`'s `aria-labelledby` at its `<h2>` (`wt-dialog-heading-N`)
  whenever `heading` is set; with no `heading`, set `aria-label` on `<wt-dialog>`. The inner
  `<dialog>` carries an explicit `role="dialog"`: axe-core's `aria-dialog-name` check runs only
  against an explicit `role="dialog"`/`role="alertdialog"`, so removing it blinds
  `wt-dialog.test.ts` and the a11y suite to a dialog with no name. Do not remove it.
- `wt-input`: `invalid` sets `aria-invalid` on the inner `<input>`.
- `wt-combobox`: the closed trigger is named by its label and then its own text — the chosen
  value, all picked names for a multiple choice, or the placeholder. Its `aria-labelledby` lists the label's id and then the ids of the trigger's named icon, its text and the chosen option's `trailing` text,
  never the trigger's own id: with its own id in that list, axe-core 4.14 reported the link-style
  trigger as having no name (`button-name`). Where no label is drawn — `hide-label` with a `label`,
  or no `label` and a forwarded host `aria-label` — a `hidden` span inside the trigger holds that
  text and stands first in the list instead. The forwarded `aria-label` is used only when `label` is
  empty, and also names the panel's search `<input>`.
- A required dropdown or colour field sets `aria-required="true"` on its combobox trigger.
  `wt-colour-chooser`'s trigger has `aria-haspopup="dialog"`, because its panel is a
  `role="dialog"` holding a radio group, not a listbox.
- `hide-label` with a `label` names the control from `label` in `wt-input`, `wt-textarea`,
  `wt-price-input` and `wt-number-stepper`, and in `wt-combobox` as described above.

### Hit targets must not overflow their container

A primitive's tap target must come from the element that forms its visible/layout box, not from an
inner control stretched past that box's edges with `position: absolute`, which steals clicks from
whatever is stacked next to it. If you build a primitive where the hit target is a covering,
invisible native control, size the _container_ (as `wt-switch` sizes `:host` and `.control`), and
let the control fill it via `inset: 0` with no size of its own.

### Forced colours (Windows contrast themes)

With a Windows contrast theme on, the browser deletes box-shadows, paints backgrounds as the page
colour and paints transparent borders in the text colour. So a primitive that draws an edge, a focus
mark or a state with a box-shadow, a background or a transparent border also draws it inside
`@media (forced-colors: active)`, with an ordinary border or outline in system colours
(`CanvasText`, `Canvas`, `Highlight`, `HighlightText`, `GrayText`). It uses
`forced-color-adjust: none` only where the browser would otherwise repaint a colour it needs, and
then also sets any focus ring on that element, which the theme would otherwise leave in the brand
colour. Combobox and table hover fills gain no outline because it would imitate keyboard focus.
No test covers the calendar's Select days keyboard-focus ring.

### Focus delegation

A primitive that wraps exactly one native focusable control (a single `<button>` or `<input>`) sets:

```ts
static override shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };
```

Without this, calling `.focus()` on the host leaves the inner control unfocused, so keyboard
interaction and `:focus-visible` styling never engage. A pure container slotting other primitives
does not need it. One that wraps several can still set it — `wt-price-input` and `wt-combobox` do —
and a host `.focus()` then lands on the first focusable control inside.
`grep -n delegatesFocusShadowRootOptions packages/ui/src/components/*.ts` shows which primitives set
it today.

### Following a media query

`MediaQueryController` (`packages/ui/src/media-query-controller.ts`) takes its host and a media query,
such as `"(min-width: 800px)"`. Its `matches` holds the answer: read when the host is put in the page,
followed while it stays there, and read again when it comes back. While the host is in the page, a
change redraws it, or runs the third argument instead when one is passed; a change found when the
host comes back always redraws it. CSS still lays out
what it can; use the controller when the markup or a property changes with the width, as in
`wt-form-actions`'s `stacked`.

### Copying text

`CopyFeedback` (`packages/ui/src/copy-feedback.ts`) takes its host, copies text and remembers how the
last copy went. It draws nothing: the screen supplies the button, the words, the tick, a
`role="status"` line and the red line.

- `copy(text, target)` answers `true`, or `false` when the browser refuses or has no clipboard. It
  answers `undefined` when `clear()` ran, or the host left the page, before the browser answered.
- `copied(target)` is `true` for two seconds after a copy, and `false` after a failed one until the
  next copy starts or `clear()` runs. Otherwise it is `undefined`.
- `target` names the button on a screen with several, and can be left out where there is one. Only
  the latest result is kept, so a copy from one button ends what the other says.
- `clear()` forgets the result, as when the text changes. It does not redraw the host.

`onlineAddressInput` (`apps/dashboard/src/widgets/online-address-input.ts`) takes the field name,
editable word, required and saving flags, error text, edit callback, optional prefix and optional example. The example defaults to the menu address example.
Include `onlineAddressStyles` in your host. Pass the host name and localised path together
as the prefix, for example `cafe.example/pedir/`. The callback receives only the editable word.

`OnlineSharing` (`apps/dashboard/src/widgets/online-sharing.ts`) uses two targets for a menu's link
and embed code. Add `onlineSharingStyles` to your host and pass the host to the constructor.
Call `setPublicUrl` with the saved URL or `undefined` when you have no link to share.
For a saved URL, render `controls(url, name, addressChanged, allowEmbed)`. The name goes on
the printed label. Set `addressChanged` to show the hint while a new address is unsaved.
Keep `allowEmbed` false for pages that take orders.

### A code to scan

`codeSquare({ name, label, code, loading })` (`packages/ui/src/code-square.ts`) draws `name` in bold
and the code under it, at most 272 px wide. Add `codeSquareStyles` to the screen's styles.

- `code` is `qrSvg`'s drawing. While it is `undefined` the square holds `loading`; when it is `null`
  only the name is drawn, and the screen says what failed.
- `label` is read aloud in place of the drawing.

### Help mode

Help mode is one app-wide switch that shows or hides the help badges. It lives in
`packages/ui/src/help-mode.ts`: `currentHelpMode()` reads it, `setHelpMode(on)` sets it and tells its
listeners only when the value changes, `subscribeHelpMode(listener)` returns an unsubscribe, and
`HelpModeController` redraws a Lit element when it changes — and once when the element is put back
in the page. It is held in memory only, so a reload starts with help off. `wt-help-switch` is the
button that turns it on and off.

The till's screen badges are built by `helpBadge` (`apps/till/src/widgets/help-badge.ts`) with
their text from `apps/till/src/i18n/help-strings.ts`. A part carrying `help-inset`
(`kitchenHelpStyles` in `help-badge.ts`) keeps its badge inside the part's trailing edge. A help-mode badge's inner button
is in the page even while the badge is hidden.

- A help badge is `<wt-help-tooltip mode="help-mode">` placed in a primitive's `help` slot, or
  drawn by a primitive from its own `help` (a `wt-menu-row`, a `wt-data-table` column, a `wt-tabs`
  item) — a screen draws one loose only inside a box it positions itself. With help on it hangs over
  the top trailing corner of the nearest positioned box, so a badge with no positioned wrapper hangs
  over some far ancestor's corner — except in a `wt-menu-row`, where it takes its own square in the
  flow, and in `wt-tabs`, which places each badge itself (below).
- A primitive that offers a `help` slot makes the slot's wrapper `position: relative`: `.row` in
  `fieldStyles` for `wt-input`, `wt-textarea`, `wt-combobox`, `wt-price-input` and `wt-file-input`
  (and `wt-master-key-input`, whose slot is its inner `wt-input`'s); the stepper's own grid, which
  places a help-mode badge in the field box's cell; `wt-disclosure`'s header row; `wt-dialog`'s
  heading row.
- The setup wizard keeps always mode. Every other badge takes `mode="help-mode"`. Guard:
  `scripts/help-tooltip-mode.test.ts`, weaker than its name — it reads literals as text; what it
  does not see is in [conventions-ui.md](conventions-ui.md).
- In a right-to-left page the badge hangs over the top left corner (it is placed with
  `inset-inline-end`).

**A menu option.** An option in a `wt-row-actions` menu takes its help through `wt-menu-row`:
`<wt-menu-row help="…" help-label="Help: Edit"><wt-button icon="menu-edit">Edit…</wt-button></wt-menu-row>`.
The badge carries `data-keep-open`, so a tap on it opens its box and leaves the menu open without
running the option. Tab goes from an option to its badge, then to the next option; the first Escape
closes only the box and puts focus back on the badge, and the next closes the menu. `help-label` is
the badge's whole name, because the row cannot read its option's label. Only a `wt-button` option is
supported: `wt-row-actions` styles a link as an action row only when the link is its direct child
(`::slotted(a[href])`), which a link inside a `wt-menu-row` is not.

**A table column.** A `wt-data-table` column's `help` (`{ text, label }`) puts the badge over the
heading's label, not over the heading cell, whose top corner is at the table's scrolling edge, where
the badge would be cut off. On a sortable column the badge sits beside the sort button, so a tap on
it does not sort. Unless a filter on it is active, the heading is named by the column's `label` alone, so the help text does not join
its name.

**Read more in the guide.** A badge can link to a guide section: the screen sets `guide-href` to the
address `guidePageHref` builds from a page, optional section and locale, and `guide-label` to the
screen's words for the link (`help.guide_link`), because a primitive shows no fixed words. The click
first sends `wt-guide-open` from the badge; a listener that cancels it keeps the link from opening,
so the app can show the guide its own way, as `till-shell` does
(`packages/ui/src/components/wt-help-tooltip.guide-event.test.ts`). For a row action, set
`guide-href` and `guide-label` on `wt-menu-row`.

**A guide over the current screen.** Import `@waitron/ui/src/guide-sheet.js`. Set
`waitron-guide-sheet`’s `href` to a local guide address and `locale` to the staff language.
Set `heading` to replace the guide title. On `guide-close`, clear the address or remove the
sheet and focus the opener. In a browser running on the box itself, Dashboard, Setup and handover call `captureGuideLink` for a click or a middle click. It cancels navigation for local guide links and returns the address and the control to focus on close.
The till uses `till-guide-sheet` to track the open dialog and follow language changes.

**Open on your phone.** On the box’s Dashboard, call `registerPhoneActions` from
`@waitron/ui/src/open-on-phone.js` with a function that supplies the translated heading,
network line, Close label, `noAddress` for a null host, `error` for a failed request and `readHost`. Call the returned function on disconnect.
Give local guides first choice of clicks, then pass the rest to `capturePhoneLink` for file
inputs, download links and links that open a new tab. The Dashboard passes them to
`captureBoxScreenLink` (`apps/dashboard/src/go-live-way-in.ts`), which also catches its Go live link. Mark links to other boxes with `data-box-address` to show the same network line without changing the address.

For a button, call `divertToPhone(destination)` from `@waitron/ui/src/phone-action.js`
before doing any work. It dispatches `wt-open-on-phone` on the document and returns true
when the listener cancels the event. Stop there. Omit the destination for the current page.
Pass a page the person can reopen after signing in, with no secrets or instructions to run
an action. For the recovery pack on Overview, pass `shortAddress` to `openOnPhone(options, opener, url)`
and use `onClose` to refresh the list. The short address shows only the origin in
text while the code keeps the page path.

**A tab.** Set `help` on a `wt-tabs` item with `text` and `label`. To link to the guide, also set
`guideHref` and `guideLabel`. The badge sits after the label and any warning triangle. Its reserved space
keeps it clear of the next tab. The underline keeps the usual padding on both sides of its label.
The tabs stay in place when Help mode is toggled. The badge stays outside the `tablist`, which owns only tabs.
Opening the badge or following its guide link keeps the selected tab.

Guards: `packages/ui/src/components/wt-help-tooltip.help-mode.test.ts`,
`packages/ui/src/components/wt-help-tooltip.slots.test.ts`, `wt-help-switch.test.ts`,
`wt-menu-row.test.ts`, `wt-data-table.help.test.ts` and `wt-tabs.help.test.ts`. A badge a screen
places outside a primitive's `help` slot is checked only by that screen's own tests.

### Table types

Import `@waitron/venue-service/dashboard/table-type-dialog`. Mount a fresh `wt-table-type-dialog` with the Dashboard `request`, `departmentId` and the enclosing draft’s `draftParent` identifier. Pass the saved row as `type` to edit it. The dialog saves the name, seats and loss per joined side. Remove it on `wt-close` or `wt-table-type-saved`. The latter carries the row in `detail`. Read the list again for current table counts.

### Shared tax ID

Use `sharedTaxIdFields` from `@waitron/ui/src/shared-tax-id-fields.js` for the switch and invoice letters.
Pass `value`, `locale`, `error` (from `lettersError`), `change` and `onLeave`. You can also pass `disabled`
and `onKeydown`. Style `.field`, `.field.with-hint` and `.field-hint` in the host or pass `withLine` to
draw the switch with its line. On the Dashboard, pass `switchWithHint`.
Keep the typed letters when the switch is off. Pass a refusal in `error` while the field is visible
or in `switchError` while it is hidden. Include `fieldFeedbackStyles` for the line below the switch.
The switch reads that line as its description. Clear the refusal when the person edits the field or switch.

### Forms

How a form, its fields and its buttons look, and what they say, is in DESIGN.md:
[Buttons](../../DESIGN.md#buttons), [Inputs / Fields](../../DESIGN.md#inputs--fields) and
[Pop-ups, sheets and dialogs](../../DESIGN.md#pop-ups-sheets-and-dialogs). The rulebook wins where
they disagree.

When you use `dashboard-content-translation-window` for one item, pass `descriptions` as a
language-to-text map. Use `{}` for blank descriptions and omit the property for names alone.
For a variant, pass `parentDescriptions` for hints while every description is blank.
Listen on the window for `description-change`. Its `detail` holds the new map, separate
from the name edits in `TranslationDrafts`.

Use `translatedField` from `widgets/form-translations.ts` with `translationActionStyles`
to edit the first language and list the others under it. Pass the staff name for a
customer name. Pass the translation read to mark names whose saved source has changed.
For **Keep as it is**, follow it with the draft’s `reviewedNames` and a callback that
replaces that batch in the draft. Include the batch when you save the form. For a description, pass the parent’s descriptions (if any) and a
function that reads the draft’s current descriptions. Give the field context an
`error` function keyed by field and language, such as `description-en`.

When you open translations from a form, mount `dashboard-form-translations` for that
opening. Pass the language configuration, item, waiting offers and current form values.
For product and variant drafts, pass the Dashboard `api`, the category name or null in
`category` and the product’s name in `parentName` for a variant. Leave the API out for live
menus. With the API, the window checks service availability when you open it. Only
**Translate** requests suggestions for blank names. The window passes
the languages still waiting to the shared fields in `translating`.
Omit `description` when the form edits names alone, as in the nested variant editor.
For a new product or variant, pass its kind and an empty item id. The dialog uses `fieldsOnly` to omit the link
back to the editor. On **Done**, put the returned names, descriptions and any
`reviewedNames` into your draft. Remove the dialog on **Done** or **Cancel**.
The form owns **Save**.

For editable rows such as the zones on Department details, line up the fields and actions
across rows. On a phone, keep the action beside the name and put Service below it. Wrap a
refusal under its field. Add an empty row without choosing a service and focus its name.
Save the rows with the form. Give an unsaved row a **Remove** button with **Undo** above
the form buttons. For a saved row, use the bin in `wt-row-actions`, ask before deleting
and keep the other edits when the deletion completes.

When you change a form for another reason, move it onto `FormFeedback` in the same change.

On a fieldset or a labelled group, use `${groupError(errorId)}` from `@waitron/ui`.
Pass the id of the visible error paragraph under the choices. The group takes focus through
`focusFirstInvalid` and describes itself with that paragraph. Pass `undefined` when the error
clears. The helper owns `aria-invalid`, `aria-describedby` and `tabindex` on that group.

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

Dashboard’s `dashboard-image-upload` accepts `error` and `invalid` on the full and venue-logo
variants. The error appears below the picker with the shared field styles and is read as the
accessible description of its Choose, Add or Replace button. Set `invalid` so the form can focus the affected
picker.

Field errors wrap within the control's existing width without widening it. An intrinsic-width
number stepper may widen to fit its error; a stepper given an explicit width keeps that width.
Use `fieldFeedbackStyles` on the host for existing controls without their own `error` property,
with `class="error"` on the message below the control. A host whose stylesheet includes these rules,
including through a bundle such as `cashPayStyles`, reserves that class for field messages.
`fieldStyles` includes these rules and also styles the editable control itself.

For a group you label yourself, place `requiredMarker(required)` from `@waitron/ui` after the label text. It draws the star when required. Give the group an accessible label and link its error with `groupError`.

For a mandatory `wt-switch` confirmation, set `required` to show the shared red star on its label
and expose the required state to assistive technology. Set `invalid` after a failed press to mark the
native input invalid and turn the visible label red. Clear it when the person confirms.
The form still decides when to accept submission.

`wt-button` has no `type` property. A `<button type="submit">` rendered inside a shadow root is
**not form-associated**: clicking it produces zero native `submit` events, and the enclosing
`<form>`'s `.elements` never lists any `wt-input`/`wt-button` inside a shadow root either. Full form
association via `ElementInternals` is out of scope for this design system: listen for `wt-change` on
each field and call your own submit handler on the triggering `wt-button`'s `click` event.

For a price, amount, percentage or measured quantity, accept either `2.80` or `2,80` in every
screen language, and do not add thousands separators to editable values. Multiple marks or spaces
inside the number are refused beside the field rather than interpreted as grouping.

Use `wt-price-input` with `locale` for money. Add `align-amount-end` in table columns. For a percentage, use `wt-price-input` with `fixed-unit`,
`unit="%"` and `decimal-locale=${currentLocale()}`. Keep the percent sign out of the label.
When the field loses focus, it displays a valid value with `formatPercent` from `@waitron/shared`.
In a left-aligned field the sign precedes the number in Basque and follows it in the other
dashboard languages. This also applies to an inherited percentage. The number displays up to two decimal
places. The field keeps the entered decimal string for submission and restores its full precision
for editing. A field with an error keeps the entered digits visible for correction.
For a quantity such as annual hours, set `fixed-unit`, `unit="h"`, `decimal-locale` and
`inherited`. The unit sits beside the inherited number. The field groups thousands for display. A fixed inherited
quantity without a currency or percent sign forwards the separators you enter. Your form
can then distinguish a group of thousands from a decimal fraction.
For another decimal without a currency sign, give
`wt-input` or `wt-price-input` `decimal-locale=${currentLocale()}`. The controls forward a valid
entry as an exact dot-decimal string in `wt-change.detail.value`; invalid text stays available to
your form's checks. `parseDecimalInput` and `formatDecimalInput` from `@waitron/ui-core` (also
exported by `@waitron/ui`) share this conversion. Keep the conversion in the browser so a Spanish keyboard does not change the amount stored.
Server code that prints a quantity imports `formatDecimalInput` from `@waitron/ui-core/decimal-input`,
which loads no component.

`formatQuantityName` from `@waitron/shared` joins a formatted quantity, an optional unit and the
item name. Use `formatQuantityName("2", "Croquette")` for `2 × Croquette` and
`formatQuantityName("1,25", "Fish", "kg")` for `1,25 kg Fish`. Pass the quantity with the screen’s
decimal mark and trailing zeros removed.

For Dashboard Order details, Order and Counter rows, Last added, draft summaries, sent dish sheets, short till
lists, the guest’s own phone and a set menu’s courses on the printed menu, use `formatNameWithQuantity` from
`@waitron/shared`. Pass the formatted amount first, then the name and optional unit.
`formatNameWithQuantity("2", "Croquette")` gives `Croquette × 2` and
`formatNameWithQuantity("1", "Fish", "kg")` gives `Fish 1 kg`. An empty amount or a count of one
leaves the name alone; `formatNameWithQuantity("1", "Croquette", "", true)` gives `Croquette × 1`. Non-breaking spaces keep the
amount with the last word.

On paper, on staff screens and for a dish in **Our order** or among the dishes a guest chooses to
pay for on their phone, an amount in one of Waitron's own
units (a line with a `hardwareUnit`) goes first through `readableQuantity` from `@waitron/shared`: `200 g` below one kilogram
or litre, `1.25 kg` from one up. An extra in **Our order** shows its count per dish, `Cheese × 2`, even when it has a
portion in grams. A venue's own unit has no `hardwareUnit`, and keeps its amount and short
name. Convert only when printing or drawing. Until then the amount stays in the unit the line was saved
in: a kitchen slip can replace it with the amount sent earlier, and the till's `storedExtraLabel` divides
an extra's amount by its dish's. Only the notice that tells the kitchen screens about a cancelled
extra, "150 g HAM", is saved already converted. A price keeps the saved unit too: 200 g is priced per kg.
On kitchen paper and the bag slip `printedAmount` in `apps/server/src/kitchen-ticket.ts` does this, and on
receipts and invoices `quantityText` in `packages/orders-sales/src/receipt-figures.ts` does.

On the till, the helpers in `apps/till/src/widgets/dish-format.ts` do it. Pass `quantityText` or
`dishQuantityText` the whole line, not its `unitName`: the unit's words alone also typecheck, and the
amount then shows no unit. `dishQuantityText` uses the till's language; the guest's bill passes its own as
the fourth input. For a dish not yet sent, `draftUnit` gives the product's unit. The server's
Fire summary, and the till's check of it, use `groupSummaryText` from `@waitron/shared`. On the server,
`readStaffDishUnits` in `apps/server/src/staff-unit-names.ts` gives a saved line's `unitName` and
`hardwareUnit` together, to spread into what a staff screen receives.

For a field that takes grams or millilitres, `typedUnit`, `storedFromTyped` and `typedFromStored` convert what
is typed and what is saved. Check the text with `isTypedAmount` first: converted, `1250.0` g would pass as
1.25 kg. `editedFromTyped` checks and converts for a field whose saved amount can be edited, and gives "" for
text it refuses. On the till, use `apps/till/src/state/typed-amount.ts`.

On kitchen paper, the bag slip, receipts, the printed bill and invoices, `quantityForDisplay` from
`@waitron/orders-sales/receipt-lines.js` removes trailing zeros and uses the paper language’s decimal
mark. On kitchen paper, the bag slip, and simplified receipts and the printed bill on the roll,
`formatNameWithQuantity` then puts the amount after the name.
On kitchen paper and the bag slip a dish always shows its count, `Tortilla × 1`, and an extra taken once
is its name alone, `+ Cheese`. A long dish name continues four characters in. A HOLD CHANGED slip says in
a word before the name whether the dish was added or taken off: `ADD: Paella × 2`, `CANCEL: Ham 200 g`.
When only an extra came off, the dish has no word and the extra's own line does: `CANCEL: Cheese × 2`. `emitItem` in `apps/server/src/kitchen-ticket.ts`
prints the dish and the lines under it, and `extraLabel` in `apps/server/src/kitchen-ticket-items.ts`
words an extra.
A full invoice’s table and an A4 page keep the amount in a column of their own. On the roll, a full
invoice’s dish with no filed net figures prints outside that table, and `quantityLead` from
`@waitron/shared` writes what goes before its name: `quantityLead("2")` gives `2 × `,
`quantityLead("1,25", "kg")` gives `1,25 kg `, and an empty amount gives nothing. Use its length to
indent a long name’s next lines.
On receipts and invoices, take the quantity and its unit from `quantityText` in
`packages/orders-sales/src/receipt-figures.ts`, which can turn a weight into a count of priced
portions. It calls `quantityForDisplay` for every other quantity.

For kitchen dishes, `dishLine` writes a counted dish as `2 × Croquette` and a measured one as
`500 g Pulpo` or `1.25 kg Pulpo`. A venue's own unit shows its word in the screen language. Pass `dishLineParts` to `kitchenDishName` on
Station, Pass and Pass display. It puts the quantity in its own column and starts the wrapping name
beside it. On narrow cards, the quantity and name share a line. Give `kitchenCard` the result of
`cardQuantities` for all the card's rows, so that the rows line up.

For extras under a dish, use `kitchenExtraLabel` from `apps/till/src/widgets/dish-format.ts`.
Pass `amount`, `unitName` and `hardwareUnit` for an extra measured per dish, as in `250 g Cheese`, or
`perDish` for a counted extra, as in `2 × Lime`. The label leaves the count off when there is one.
Draft order rows, the basket, selection, Last added and draft summaries use `orderExtraLabel`, from the
same file, with the order line and the extra: its portion times its count for one dish, `Cheese 100 g`,
or the count alone for an extra sold as Each. A folded draft row shows matching portions. Pass one portion’s extras, short
staff answers from `optionNames` and note to `rowMore`. With `rowTextStyles`, each detail that
fits the column moves to the next line whole. On a kitchen screen, pass the label to `kitchenExtraLine`
to show the `+` marker. Use `kitchenExtraStyles` with
`class="dish-extras"` on the lines below the dish name.

Use `together` to add the portions in a folded dish row. Pass the result to `coursePriceText`.
When every portion belongs to a set menu and the total is zero, mark the price with `data-in-menu`.
The menu names wrap within the column. Keep money on one line.

Sent Table rows and their More sheet use `sentExtraText` with the per-dish quantities
from Current orders. The Counter basket shows a sent dish's extras as they were sent, with
`storedExtraLabel`, and a new dish's with `orderExtraLabel`. A parked dish's sheet uses `unsentExtra`. Pass the extras and options to `rowMore` with `rowTextStyles` so a detail
that fits the column moves to the next line whole. For a folded row, include the note after the
options. For a single row or an opened portion, draw the note on its own line with `rowNote`.

Use `kitchenCard` from `apps/till/src/widgets/kitchen-card.ts` with `kitchenCardStyles`.
Pass `heldAllergies` as guest names (`who`) and `allergens` for one band above the notes. Station selects fully held cards. Pass uses the box’s selection. Only a dish warning sets the header marker.
Give it the card’s bills, band and age timestamp, its content and any actions.
The template pairs each joined bill’s place and numbers, draws
its whole border and duration label, and adds a divider when an action is present. Use `wt-button` with class `card-action` for the main 64 px button below the dishes. Use `card-action-secondary` for Move to keep its smaller type at the same height. Fire and Ready are primary. Start has a dark or light outline to match the text. On Station, put each dish’s button in the same space as Undo when the card has several rows. Keep the heading and dish names plain. On a narrow kitchen card, the age can wrap below the place name. Use `kitchenNoteLine(note, classes)` from `row-text.ts` for the marked note under a dish or guest warning.
On Merged, give the card `station` (the name) and `stationColour` for a tag before the order number.
`overviewList` shows the kitchen name at 19 px and the quantity to make at 24 px. The 15 px held label sits below the count alongside the second line of a wrapped name. Below 208 px, it takes its own line. These sizes scale with the base text size. An empty list takes up no space.

Pass the name and colour maps keyed by station ID to `overviewList`. It draws a labelled dot for
each ID in the row’s `stationIds`. A missing colour uses a muted dot and a neutral tag.
The age moves below the title when they cannot fit together without splitting a word.

On Merged, pass `stationSummary(station)` as the `chip` property of `till-station-today`.
Keep one instance per available controlled station, keyed by its ID so a refresh keeps the
confirmation with the station you chose. Supply `reportChipError` to show a refusal below the
scrolling row. The next attempt clears it. A refusal about the open dialog stays there. Leave `chip` unset for the ordinary station controls.

Use `columnHeading` with `kitchenBoardStyles` for Station, Pass and Pass display column buttons.
Pass the column key, translated name, count, collapsed state and toggle callback. Station can also
pass the number of late cards for the collapsed strip. The horizontal bar is at least 52 px at the
default tap size, with a 19 px name in sentence case, the neutral `wt-lozenge` for the count and a
muted chevron at the trailing edge. At the default text size, the count's numerals are 17 px. A
collapsed column stays a horizontal bar in the Pass list and folds to a vertical strip where
columns sit side by side. The strip shows the chevron, name and pill in that order. Overview
stays at 176 px on boards up to 1200 px wide at the default size and grows to at most 250 px
on wider boards. Below 208 px, the open Overview bar tightens its gaps and the count’s side padding.
Use `heldPart(count)` above held cards grouped under other cards. It draws a muted, bold
16 px heading in sentence case at the default size.

On Station, Pass and Pass display, add `kitchenBoardStyles` to the host's styles. It uses
`--wt-font-size-kitchen-dish` for the wrapping name and `--wt-font-size-kitchen-detail` for
option answers, extras, dish notes and guest allergy warnings. The warning uses
`--wt-font-weight-kitchen-allergy` at every dish state. Extras use muted ink and
`kitchenExtraAllergens` draws their named icons. Use `dishNote` for the recorded note with its
speech-mark icon and `kitchenAllergyBlock` for the guest's warning. Pass the saved
block with `sentAnyway` only for a confirmed match. A match in `clashes` alone does not
show the label. For a shared dish pass the matching guests in order. Set `forTable` to false
on Counter orders to omit the table heading. Draw options and extras
before the note, other-station references, Contains and the warning. Align these with the name
and indent the extras beneath them.

Use `kitchenDishName` to align the quantities and names within each card, and pass every row's
`dishLineParts` through `cardQuantities` to the card's `quantities`. An amount in one of Waitron's
own units, `200 g`, stays on one line; a venue's own long unit name wraps. A name can use the side
margin up to 4 px from the card's edge and breaks a word only when it cannot fit on its own line.
Station passes the details with a finished name so Undo can move below the row when the available
space beside the button cannot hold a whole word. The details wrap across the text column beneath
the name and gain more room when Undo moves below. Below 300 px inside the card, the count and name
share the line if they fit and the details start at the card's left inset. A finished dish with
a guest allergy warning uses the full row for its details, with Undo below. The warning stays
at 19 px extra bold.

Give each amount step its own `AmountFeedback`. Pass the local check to `error(message)` and use the
returned sentence both under the field and to disable the action. On an invalid press, call
`refuse(root)` to show the error and focus the first invalid field. Reset on a new step or bill.
Keep checks for busy equipment and permissions separate so they still block the first press.

For Cash, pass the step’s feedback and render root to `cashPay`. Set `ready` for availability,
including any pending quote. Pass a short quote as `short` and a field refusal from a payment
request as `error`. `CashPayHost` supplies the feedback, root and local shortfall for screens
that calculate change themselves.

Use [`amountField`](../../packages/ui/src/bill-money/amount-field.ts) for a refund or tip amount with the device keyboard. Pass `name`, `label`, `locale`, `value` and a `change` handler. Render its `field` and read the decimal string from `event.detail.value`. The till wrapper sets `keypad: true` and calls `setEditing` as focus moves to and from the keypad.

Use [`terminalStep`](../../packages/ui/src/bill-money/terminal-step.ts) with the formatted total, locale and Back label. Render its `body`, `footer.main` and `footer.others`. Track the switch with `confirm`. On Record, set `attempted` and send only if `confirmed` is true. Set `sending` during the request. The till supplies its early press guard and any PIN hint. Include `refundStepStyles` for the step layout and amount. Pressing Record without confirmation focuses the switch and turns its label red. Wrap the refund’s `wt-form-actions` in `refundFooter()` so a refusal shows below the money left to refund.

Place [`terminalNotice(api, id, locale, amount, sale)`](../../packages/ui/src/bill-money/terminal-notice.ts) above the refund choices. Pass the bill ID or set `sale` for a receipt ID. Supply the amount only while showing the terminal instructions. Leaving that step asks the box to clear the notice. The notice never disables a choice.

On the till, use [`amountEntry`](shared-pieces.md#fields-and-forms) to put the keypad with an
amount field. A centred entry (`centered: true`) hides the field's own label: render the `label` it returns, the
muted line above the field, and add `centeredAmountEntryStyles`. Its box has no line inside it, and an error turns
all four sides red. Pass `reserveError` the local sentence to keep its space while hidden. For a whole screen of one centred amount, as Pay’s An amount, Cash
in or out, a waiter's float and the drawer close draw it, also add `centeredAmountColumnStyles(layout, entry)`.
`layout` is the only child of the screen's scrolling column and holds one element of words, then `entry`; `entry`
holds one element with the label, the field and what goes under it, then the keypad. Upright that is one column with
the keypad at its foot. On a phone held sideways the words, the amount and the keypad stand side by side, and
`data-words-above` on `layout` puts the words above the other two below 740 px wide (`NARROW_LANDSCAPE_PHONE`).
`data-words-above="small"`, for words that fit a narrower column, does so only below 660 px (`SMALL_LANDSCAPE_PHONE`).
On a sideways phone, the centred amount fields share a starting text size based on the narrowest
column. The box keeps its height as you type. The digits and currency can shrink together once
you enter a fifth whole digit.
Set `placeholderChosen` when the placeholder is an amount already chosen, such as a quick amount, which the first
key replaces: it is drawn in the text colour. The field uses `inputmode="none"` to keep the device
keyboard shut and accepts physical keys in the editable text box. The shared `till-numeric-pad`
keeps the key's resting border on touchscreens without hover. A window holding it takes
compact keys where full-size keys would make its body scroll (`DialogKeysFit` in
`apps/till/src/widgets/compact-keys.ts`; name the window when the screen draws others too), and then
`tight` and `tightest`, which the refund windows draw with `[data-tight]` and `[data-tightest]`
(`bill-refund-compact.ts`), and then the list of refund ways scrolls (`refundWayStyles`): in Bills,
elsewhere only with earlier refunds, and only where one and a half choices show. A `wt-full-screen-panel` holding it, such as Cash or the guest's custom
amount, uses `PanelKeysFit` from the same file, naming the panel, the content it holds and, if
only the keys must end above the foot, the keys: compact keys first, then `crowded`, which each
screen draws with its own `[data-crowded]` styles, then `tight`, which a screen may draw. The guest's
bill and share use `PanelKeysFit` to fit the tip tiles and draw the first step too,
with their own `[data-compact]` styles, and `tight` with `[data-tight]`. No step goes back while the panel stays shown at the same screen size. Pass
`locale` to write the amount and the keypad's decimal
key in another language, such as the guest's; it defaults to the staff's. Cash and the guest's custom
amount, which mark the field the keys type into rather than the keypad, add
`keypadAmountEntryStyles` with the selector of the element holding both. For a phone held
sideways, both also add `sidewaysAmountEntryStyles(layout, entry)`: the field in a 170 px column
left of the keypad, both at the top, and the screen's other words and figures in the room beside
them. Add it after the screen's own rules for the field and keypad, whose field rule it overrides
only by coming later. Cash moves its field under its figures below 370 px tall.

When a form shows its errors, and where, is in [Inputs / Fields](../../DESIGN.md#inputs--fields). For
a dashboard number field's own early error (A1807), give `FormFeedback` the field's edit and
focus-out events. Use its
filtered validation messages both beside fields and to hold Save until the edited number is valid.
The screen supplies its existing validator and resets the visited fields when the editor resets.
An error summary at the top of a form makes the page jump when it clears.
Besides an unchanged draft, a save already in progress or a nested window open (below), only the
form's own checks disable the action.

- mark every required field with `required`; `wt-input` renders the visible asterisk and forwards
  the native constraint. A field with `hide-label` draws no asterisk, so where one sits in a table
  column with a visible heading, that heading carries the `*` while any row's field is required;
- when a required value is missing on submission, pass `EMPTY_REQUIRED` as `error` on
  `wt-input`, `wt-textarea`, `wt-combobox`, `wt-file-input`, `wt-count-row` and `wt-number-stepper`.
  Keep the marker out of `wt-slider` and `wt-colour-chooser` because they display it.
  For dates and times, set `badInputMessage` on `wt-input` to explain an incomplete or impossible
  entry when the form has no usable value but the field still shows what you typed.
  Count it as an error even though `bottomMessage` leaves it out. When someone enters a value
  in the wrong format, pass a sentence explaining the problem. Keep any refusal from the box
  even if handling it clears the field.
  Move focus to the first invalid field with `focusFirstInvalid(form)`, passing the
  shadow root when it holds only the form, and the form or dialog element when the shadow root
  holds more (a table, other panels), so focus cannot land on a marked control elsewhere on the
  page, and keep the entered values;
- from then on the form re-checks itself on every change: a fixed field loses its message, a field
  broken again gets it back. When the last one is fixed, the action works again and the bottom message goes;
- an error that comes back from a request — the server refused, a conflict, the server could not be
  reached — never disables the action by itself. When handling it empties or reveals a required
  field, that field's own check holds the action until the field is filled. A refusal names a field
  through its code or params; its sentence stays under that field until the
  operator changes that field or submits again. In a short form, use `focusFirstInvalid` when a
  box refusal marks a field so its explanation is read. A sign-in's refusal marks no field
  ("A login's refusal never says whether the account exists" in
  [conventions-ui.md](conventions-ui.md)). A refusal that names no field the form shows (a
  network failure, a conflict, a field in a language the form does not show) goes in the bottom
  message instead, until the operator submits again;
- which forms are long, with the 390 px check, and the line a long form adds are in
  [Inputs / Fields](../../DESIGN.md#inputs--fields), "Error". Bring a refusal that names no displayed field to `wt-form-actions` so
  its own sentence is visible and announced. In a long form it can sit alongside the field count.
  The `scripts/dashboard-form-refusal-wording.test.ts` guard is weaker
  than its name. It looks for known instructions in source strings. Check the rendered form for
  instructions assembled at runtime;
- a folded section (`wt-disclosure`) holding an invalid field opens on a failed submission — every
  fold around it, when folds nest — so the focus lands on the field;
- reopening or resetting a form starts it again: no messages; a form that saves (below) has its
  action quiet and disabled until something changes (enabled at once if it opens already savable),
  and any other form has it enabled unless it waits for a choice, a selection or a load (below).

What a form's submit button says is in [Buttons](../../DESIGN.md#buttons), "Words". Nothing guards
it across screens.

How the primary action of a form that saves looks and works until something changes is in
[Buttons](../../DESIGN.md#buttons), "Waiting for a change" (A331). "Changed" is the draft scope's `isDirty()`, never a second comparison
written per screen (two stated exceptions: the till's profile dialog
and Fix my hours, below):

- take the scope with `draftScopeFor(this, owner)` from `@waitron/ui`. It hands back the
  application's `coordinator` (`undefined` where no `LeaveController` is above the form, as in a
  widget test) and a `scope` that follows the draft either way. Gate the leave paths on the
  coordinator, not on the scope;
- leave an unchanged passive snapshot's baseline alone: calling `scope.commit` also retires an
  unanswered leave choice (`invalidate` in `packages/ui-core/src/unsaved-changes.ts`);
- a form that takes its scope in `willUpdate` and disposes it on disconnect takes a new scope only
  while `this.isConnected`, and asks for an update when it is put back (Lit runs none on
  reconnect); otherwise, once put back, it does not ask before discarding an edit. An edit made
  before the form is taken out still counts once it is put back: keep the value the scope last
  committed in a field the disconnect does not clear, commit it into the new scope, and clear it
  wherever the form really reopens. Keep which record the form opened across a disconnect, or it
  re-seeds its fields and replaces the edit. Each form doing this has a reconnect case in its
  `*.unsaved.test.ts`;
- bind the action through `saveActionState(scope)`: `variant=${s.variant}` and
  `?disabled=${s.unchanged || <the form's own conditions>}`;
- return early from the save handler while `saveActionState(scope).unchanged`. `disabled` stops a
  person, not a test: a `.click()` on the `wt-button` host still reaches the host's click listener
  while its inner button is disabled;
- a create form with nothing typed is unchanged. A form whose opened state is already savable (a
  duplicate, a pre-filled value the operator must confirm) passes `{ savableAtOpen: true }`, so it
  is never stuck disabled;
- a changed form that is blocked — failing its own checks after the first press, busy, a nested
  window open — stays drawn `primary` and disabled. While its own save is being sent it may show
  `loading` without `disabled`, which keeps focus on it, as Fix my hours' Send and the managers' Save
  there do. A refused save leaves the draft changed, so the
  action stays enabled;
- a button that is not a save, waiting for a choice, a selection or a load or ruled out by its row's
  state, follows the same entry in Buttons (A416, A427); set its `variant` from the conditions that
  already disable it.
  **Exception: quiet Pay with unsent dishes** (A803 slice 3, owner amendment 5; greyed out, A1976):
  the till's Pay buttons are drawn `unavailable`, painted as `disabled` but still tappable, and the
  tap explains (`bill_pay.unsent`). On the order screen, Pay and Pay the rest are `secondary`, since
  Send is then the main action. Guards: in `apps/till/src/`, `screens/till-table-order-screen.panel-footer.test.ts`
  ("quiet Pay while this bill has unsent dishes"), `widgets/tender-pay.test.ts` ("A803 table pay"),
  `till-app-bill-payments.test.ts` ("A803 quiet Pay …") and
  `screens/till-table-order-screen.bill-controls.a11y.test.ts` ("A803 quiet Pay", both themes).
  **Exception: Cash and Other card machine on Pay while a card payment is unconfirmed** (owner,
  10 Dec 2026, A1945). On a presented bill’s Pay, draw both buttons as `unavailable`.
  In Bills, use `heldRemainder` when the reader holds the full remaining amount and the
  box has yet to offer a choice. A tap sends nothing. Explain why with
  `deferred_close.payment_unconfirmed`. When the reader holds only part, keep the rest payable.
  Guards: in `apps/till/src/`, `widgets/presented-pay-dialog.test.ts` ("while a card payment is
  unconfirmed"), `widgets/presented-pay-dialog.a11y.test.ts` (both themes),
  `till-app-handheld-pay-presented.test.ts` and `till-app-find-bill-pay.test.ts` ("greyed %s" and "a second card decline").
  Not covered: a button disabled only while a request is being sent, an action blocked by its own
  field checks on other screens, and the sign-in screens. Nothing guards it across screens.
  **Exception: the manager's PIN's Authorise** (`till-supervisor-override-dialog`) stays `primary`
  in its window, sheet and step forms, disabled while no PIN is typed or a wait after wrong PINs
  runs; while the PIN is checked the step shows a spinner instead, and the window and the sheet,
  whose hosts do not pass `busy`, keep it disabled until another digit is typed (watcher, 2026-12-11
  21:02, A1762 PR 7).
  Guard: "draws an unavailable Authorise in the main colour in the %s" in
  `apps/till/src/widgets/supervisor-override-dialog.test.ts`, the three forms as they open only.

The forms that follow the rule are listed in the A331
[backlog](../backlog/dashboard.md#a-forms-save-stays-quiet-and-disabled-until-something-changes-a331-owner-2026-10-07)
entry and [plan](../superpowers/plans/2026-10-07-a331-save-follows-changes.md), and nothing guards it
across screens. Its stated exceptions:

- the till's profile dialog writes its own comparison (`chosen !== activeProfileId`,
  `apps/till/src/widgets/profile-dialog.ts`): a scope
  registered with the till's coordinator would make the switch itself ask every time;
- Fix my hours' **Send for approval** (`packages/workforce/src/hours-ui/attendance-correction-dialog.ts`,
  A1979) stays `primary`, pale while disabled, shows a spinner instead while it is being sent, and is
  enabled only once Why is filled and a time differs from what the window opened with or an added break
  has a time (`canSendFix`, beside the draft scope): owner, 11 Dec 2026,
  frame h2a of `2026-12-09-check-your-times`. Opened from a till use, it shows only on the time step
  and also waits until every time shown is typed (`tillUseFilled`). Opened on the whole day from a
  rota-shift card, it waits for both times, or just the remaining time when the other is already
  requested (`rotaShiftFilled`). The Rota pill fills the same fields. Read the calendar date the
  shift starts on with `fixMyHoursDayToRead` before calling `fixMyHoursOpening`. The shared
  `workforce-attendance-questions` card and the question in My hours use that same date
  for the heading and the shift range (`attendanceQuestionDate`).
- a confirmation with no staged input (Servers' Remove, a Disable or Remove confirmation) takes no
  draft scope;
- provider operations, the setup wizard's step and recovery controls keep their own rules. If you add a setup editor that saves already stored settings, use
  `draftScopeFor` and `saveActionState` with the early return;
- a page the box serves with no script (the replaced main box's Download) never disables its button: the browser's `required` stops an empty send.

Give every field an explicit semantic `name`. Use the standard autocomplete purposes where they
exist: `username` for a login email, `current-password` for a login password, and `new-password`
for password creation and confirmation. A secret that is not the person's own sign-in, such as a
provider's API key or a Wi-Fi password, takes `new-password` or `off`; `wt-input` gives any
`password` field that names no purpose `new-password` (and a `search` field that names none `off`).
A customer's details typed on a shared till or office
machine take `autocomplete="off"` instead, so one customer's details are not offered to the next. A
generated name such as `wt-input-2` describes the widget, not the value.

To let someone check what they typed, set `.passwordVisibility` on a `wt-input` with
`type="password"`, with localized action labels and status messages for both states, named
distinctly when a form has more than one password field. An action in the `end` slot takes precedence over the
shared password button. The field reserves the width of your button as its text changes.

Put the final action row at the bottom of the form with `wt-form-actions`. Its default slot stays on
the bottom right. Put the expected primary action there. Put Cancel or Back in the `cancel` slot so
it stays on the bottom left. The `start` slot holds a leading action before it. Where a Close or No
must wrap with the other choices as one row (the till's time window, the merge window's three
choices, `wt-delete-dialog`), put it unslotted first and add `choicesBesideClose`; see `wt-form-actions` above. Use the `above`
slot for a full-width bar inside the sticky footer, above the message and buttons. An empty
`above` slot takes no space. The floor plan editor's header is the owner's exception: Undo, Redo,
then Cancel beside Save (A502). When you have no unsaved changes, Cancel reads Close (A2527). **A destructive action in the row — Delete, Clear setting — goes in
the `cancel` slot after Cancel, keeping its danger look. Give both controls directly to the slot;
`wt-form-actions` owns their wrapping group and `--wt-space-2` gap, so Save
stands alone on the right: `[Cancel] [Delete] … [Save]`** (owner, 2026-10-16). A painter's top bar
follows it too (A762 plan, Decision 10). Nothing guards it across screens. A secondary action that belongs beside the primary action goes in the
`secondary` slot. Where the row shares a line with something else, show the message with `formMessage`
directly before that line, or let the row take the full width while it has a message. The sign-in screens put their own way in outside `wt-form-actions`; see
"Dashboard authentication".

Use `painterSeasonChip(seasons, seasonId, busy, step)` from `@waitron/venue-service/dashboard/painter-parts`.
Include `seasonStepperStyles` and `seasonTintStyles`. The previous button calls `step(-1)` and the next calls `step(1)`.
For a department choice, use `painterZonePicker` with `painterZonePickerStyles` and `watchPainterZoneStrips(this)`.
Omit `zoneDays` and set `zoneId` to `undefined` to show only departments. The selection then stays on the current department until you update the model.

Import `HoursEdit` and `addHoursStyles` from `@waitron/venue-service/painter`. Give the window the parent draft’s scope id and the day’s cutover time.
In `render`, pass the callback to add a period as the fifth argument. For a fixed list of profiles, pass `{ label, empty }` there instead. The empty choice removes booking hours. Dispose of the window’s scope when you close it.

Use `painterViewSwitch(views, side, busy)` from `@waitron/venue-service/dashboard/painter-parts`.
Give each choice an `id`, a translated `label` and an `open` callback for switching editors.
Pass the current editor’s id as `side` and omit its callback. Set `busy` while saving.
Route each switch through the same unsaved changes check you use when leaving the editor.

If the editor opens on a saved season or special day, set `painterOnly: true` on its Calendar view
to keep it out of the heading and search. Register its path in `calendarPainter` with the same id.
To add a line to Show, return the open blocks from `calendarPainter.show`, supply `detail` when you want text in place of the hours and use the `date` passed to `path` to open the day you pressed.
Use `host.otherPainter(kind, id, departmentId)` for the switch choices. Supply the Opening hours
callback with `host.open` and pass `host.closePainter` to the frame’s `painter-close` event.
Use `host.pickDepartment(id)` only when your editor keeps the draft for all departments.
It replaces the department in the address without asking you to discard edits.

Import `watchPainterPhone` and `phoneStyles` from `@waitron/venue-service/painter`.
Use `watchPainterPhone(this, true).matches` to choose the day list below 720 px wide or 480 px high.
Create the watcher once per editor. Put `.day-choices` and the selected day's list inside
`.phone-week` for two columns in landscape from 640 px wide.
Use `joinPlacedRanges` from the same package entry to show touching or overlapping service times
as one interval. Pass clock times and their minute offsets from the start of the business day.

For a row of day buttons, import `PainterDayStrip` from `@waitron/venue-service/painter`.
Pass `days` with a key, a short label, a spoken name including the hours and a list of coloured
blocks. Count each block’s start and end in minutes from the business day’s start.
For overlapping blocks, pass each block’s zero-based `lane` and the number of `lanes` in its group.
Omit both for a full-width block.
Set `selected` to the current key. When you receive `day-pick`, use `event.detail` as the new key.

Import `hoursFields` from the same package for From and To. Include `addHoursStyles` in your editor’s styles to put both fields on one line. Pass the draft times, the business day’s
start, the error for To and a callback that receives `startsAt` or `endsAt` and the chosen time.
By default you can choose the business day’s boundary even at 06:10. Pass `{ quartersOnly: true }`
as the fifth argument to offer only quarter hours. For a day starting at 06:10, the earliest start
is 06:15 and the latest end is 06:00 the following morning. Check the chosen pair before saving. Pass `startError` in the same options to mark From.

For Staffing Help, import `guideHref` from `@waitron/venue-service/painter` and pass `guideHref("staffing")` to the tooltip’s `guide-href`.

Use `hoursActions(adding, disabled, submit)` inside a `wt-modal` for the Calendar footer.
Add shows Cancel and Add. Change shows Cancel, Delete and Save. Pass `true` as the fourth
argument to hide Delete when there is no block to remove. Your callback receives `true`
for Delete and `false` for Add or Save. Cancel asks the modal to close.

Import `PainterDayList` from the same package and pass `rows` in business-day order.
Give each row a `name` and, for part of a day, `times`. Use `colour` for a period,
`striped` for a closure and `muted` for background hours. Set `inherited` to show
the season’s hours in grey with ↳ on a special day. Supply `open` only
when the person can change that row. It turns the whole row into a button with a chevron.
If Save identifies a day or row, set `invalid` on that day or row to mark it in red.

Pass the stored block’s `startsAt` on an editable row so the season editor can return focus to it.
Use `phoneArea` for the department picker. Omit `days` to leave zones out. For a phone editor with one layer of hours, import `phoneDay` and `stripWeekday` from `@waitron/venue-service/painter`. Pass the day, its periods, the heading and `false` for a department. The eighth argument names gaps and empty days. Pass `true` after it for booking hours so Add hours looks for space between whole quarter hours. Use **No bookings** for booking profiles because the department may still be open. Use `stripWeekday` for the short weekday label.

Use `dateChooser` from the same package for a phone list with one column per date. Supply the columns, current days, a refusal callback and an action to apply each copy. Use `copyDayRefusal` with the source hours, destination column and default day start to refuse hours that cross the destination’s day start.

For **Copy to…**, import `CopyChooser` from `@waitron/venue-service/painter`. Set `modal: true`
for the phone list and include `paintPopupStyles` from the same package in the editor’s styles
to space the checkboxes. Leave `modal` unset to open the choices beside the day menu in the grid.

When clearing the changes on a date brings back the season’s hours, set `followSeason` on
`paint-grid`. The day menu then says **Follow the season**. The grid offers **Copy to…**
only when it has another column. If you call `columnMenu` directly, omit `copy` for a single date.

For the shared resize handles, put `data-resizable` on the block button and give its two edge spans `data-edge="start"` and `data-edge="end"`. Each edge takes at most a quarter of the block so you can still press the middle of a short block.

When an empty day can still be open, set `emptyLabel` on `paint-grid`. It names the eraser and tells screen readers what an empty day means while keeping the opening hours visible. Pass `blockDetail(paint, cutover, day)` to show sittings in place of hours. Use the other blocks in `day` to decide which block owns a sitting on a shared boundary. Set `opening-hours-behind` for a faint background. Pass `closedBehind` with each closed column’s key and label to show the label at the top right. Return an empty string for a short block. The button keeps its hours in its accessible name. Pass the keys of dates that still take all their blocks from the season in `following` to mark those blocks with ↳. Pass `restoreSeason` to offer **Follow the season** alongside **Clear**. The callback receives the date key. When you clear an empty date that follows its season, the `paint-change` detail includes `clear: true` so you can distinguish that choice from an eraser stroke over empty hours.

On wide screens, pass `changeHours` to `paint-grid` to open your hours window. You get the day key and start time. The third argument holds proposed new hours and the fourth holds an existing block. Only one is set. With `followSeason`, the existing block can be the part of a season period still visible after changes. Clicking empty space picks the quarter you clicked. Enter starts at the business day boundary by default. For booking hours, set the grid’s `quartersOnly` property and pass `true` as the last argument to `HoursEdit`. If the day starts at 05:07, Enter and Add hours on an empty day offer 05:15 to 05:30. You can drag or resize up to 05:00 the next morning. With this callback, a touch drag paints only after a hold.

In `painter-frame`, set `phoneList` while showing the day list to keep the actions in the footer. Put Delete in the `actions` slot to group it with Cancel on the left and keep Save on the right. In read-only mode the footer offers Close. Set `dirty` when the draft changes. Set `invalid` after a failed check to keep Save disabled until the fields are valid. Pass a failed Save in `refusal` and information such as dropped edits in `notice`.
For a failed read, put `firstReadNotice` in the header’s `hint` slot, as in `special-day-painter`. The frame draws the refusal with `formMessage` under the
top bar or, when the buttons move to the phone footer, directly above them.

Outside a dialog's footer, the row stays at the bottom of whatever scrolls while the form above it
scrolls, its message included (owner, 2026-11-14, A1530). It sits on an opaque background read from
`--wt-form-actions-surface`, which a container sets to the colour it paints. The row moves only
within its parent element, so that parent holds the row's own form and nothing above it. While the
row is held, in browsers that support scroll-state container queries (Chromium) or scroll-driven
animations (WebKit 27.2), it draws a line along its top and paints its scroller's bottom padding
below itself in its own colour; with a message, that line and 8 px of its colour are drawn above
the message, over what scrolls under it. In WebKit 27.2 a row its parent keeps from moving, such as the first
thing in a short parent, also draws both while it is below the scroller's foot, until it reaches its
own place; Chromium does not. When focus
moves to a field the held row covers, the row scrolls it above itself. The row's own
`scrollIntoView` scrolls to where it rests at its form's end. A row with no slotted element and no
message takes no room. A row in a dialog's `footer` slot is left as it was, since the footer
already stays in view, and so is a row under an element that sets `--wt-form-actions-in-place: true`
(only where style container queries are supported).

**A screen does not draw its own form field.** A `<select>`, a `<textarea>`, or an `<input>` that
takes text or a file is drawn by a field primitive; where none fits, add to one or add one. Guard:
`scripts/native-form-fields.test.ts`, weaker than its name: it reads text, and only the literals
of non-test `.ts` files under `apps/` and `packages/`, so a field made with
`document.createElement`, from markup no single literal holds, or with its tag name split across a
`${…}` is invisible to it, and the field primitives' own files, and `wt-data-table`'s (its search
box), are not read at all. The files it allows by name are each held to the number of
lines they draw a field on, so a field swapped for another, a hidden input made visible, or a field
added on a line that already has one passes.

#### Protect an edited dialog before closing it

When a dialog holds staged edits, give its owner a draft scope with `draftScopeFor(this, owner)`
from `@waitron/ui`, which registers it with the shared coordinator when one is above the form; that
package also exports the `DraftOwner`, `DraftScope`, `LeaveCoordinator` and `LeaveReason` types for
form owners. Compare the values your form would submit with its detached
starting snapshot. Call `changed()` after edits and reverts, and `commit(submitted)` as soon as
that write succeeds, before refreshing. Saving a child form commits its child scope only.

Bind the dialog's `beforeClose` property to a scoped coordinator request and return whether its
outcome is `"proceeded"`. Keep the callback reference stable while that editor is open:
`WtDialog.requestClose` rejects a pending close if its `beforeClose` callback changes. Route Cancel through
`requestClose("cancel")`: it restores the selected drafts and leaves without asking. `requestClose`
is refused while another leave is in progress, so a window whose Cancel must always stop a pending
action closes itself directly, as "Confirm it is you" does. Close, Back,
Skip and switching actions use `"navigation"` and still ask about unsaved work. Route an existing
backdrop action through `requestClose("backdrop")`. Native Escape uses the same gate,
even after Chromium dropped focus to the page body, unless a non-manual popover or a modal
`<dialog>` that is not a wt-dialog's is open above it (the "page-body Escape" cases in
`packages/ui-core/src/components/wt-dialog.test.ts`; the row menu case is in the `packages/ui` file of the same name). The dialog stays open while asking, and a later answer cannot close a different opening. `closeAfter("saved")` and
`closeAfter("security")` bypass a pending question for a successful write or forced teardown.
An owner's `open` binding still controls rendering; it is not a user-dismissal path.

Use one `LeaveController` from `@waitron/ui` in each application shell. Render its confirmation
with `render(copy)` and resolve that same coordinator from a connected descendant with
`leaveCoordinatorFor(element)`; the request crosses shadow roots and stops at the nearest shell.
Dispose each form scope when its owner leaves. The controller disposes its registry on shell
disconnect and creates a new one on reconnect. Call its `forceReset()` for a forced security exit. The coordinator's `isAsking()` says
whether a leave question is on screen, for code about to change something that question covers.

For an action that leaves every registered editor, call
`coordinator.request({ scopes: "all", reason, proceed })`. Keep editing preserves every selected
input; Discard restores only dirty inputs before your continuation runs. An explicit ID list
selects those owners and their descendants, while `[]` selects none. Supply `except: [retainedOwner]`
when the action keeps an editor mounted, or hands its text to the screen that replaces it (the
Dashboard's in-place sign-in excepts a `handOver`'s `draft`); its descendants are retained too. A new or changed
affected owner invalidates an unanswered question.

The controller renders one `wt-unsaved-changes` per application, supplying `heading`, `message`,
`keepLabel` and `discardLabel` from that application's translations. `render(copy, true)` stacks its
buttons, Keep above Discard, as the till does on a phone. It emits `wt-unsaved-choice`
with `detail: { decision: "keep" | "discard" }`. Escape chooses Keep. Closing its `open` property
for an aborted request emits no choice.
Keep the original editor mounted until the coordinator approves leaving, so Keep restores focus
and preserves the draft. Read-only and automatically saved forms need no draft scope.

The dashboard, till and setup shells share this controller and the accepted-history adapter,
`NavigationGuard`, whose `forward` says whether the entry being decided is later than the accepted
one, as on Forward. The dashboard
catches a link click before the link's own handler sees it, so a link that handles a plain click
itself carries `data-own-click` to keep it, and a link with `aria-disabled="true"` is cancelled
there and goes nowhere.

Each form owns its comparison and successful-write boundary. Compare membership for selected
ID sets and preserve order for submitted positions. Read-only views, immediately saved controls
and safety acknowledgements remain exempt.

The dirty-only unload listener requests the browser's own warning. The
[design](../superpowers/specs/2026-10-05-unsaved-changes-warning-design.md) records activation and
platform limits; mobile process termination and every-platform reliability are unverified.
Sign-in screens — the dashboard's sign-in screen, including the account set-up and password-reset
form an emailed link opens, and the till's PIN sign-in — take no part in the leave check: they
register no draft scope, never ask, and never request the unload warning (owner, 2026-10-11, A499).

#### Choose a setting's control by the question it asks

DESIGN.md says which: [Choosing one](../../DESIGN.md#choosing-one). The "draws yes/no settings as
switches…" case in `station-editor.test.ts` pins the station editor alone; nothing checks other
screens.

#### The field box

Every field primitive — `wt-input`, `wt-textarea`, `wt-price-input`, `wt-number-stepper`,
`wt-combobox`, `wt-address-lookup` and `wt-colour-chooser` — draws the same filled field box, from one shared stylesheet, `fieldStyles`
(`packages/ui-core/src/field-styles.ts`; `packages/ui` imports it as
`@waitron/ui-core/field-styles`). `wt-input`'s `variant="outlined"` (which `wt-price-input` inherits)
and `wt-combobox`'s `variant="boxed"` draw a border on every side instead, with `boxedFieldStyles`
from the same file (see "The boxed field" below). The box is `.field`, exposed as the `field` part. Inside it sit the label, a real `<label for>`
(`wt-colour-chooser`'s label instead names its button through `aria-labelledby`), and the control,
`.field-control`, which has no border or background of its own.

The box carries data attributes its primitive sets, and `fieldStyles` draws each, except
`data-search`, which only `wt-combobox`'s own styles read:

- **The label rests or floats** (`data-label`, from `fieldLabelState`; `wt-number-stepper`'s
  always floats). It rests while the field is empty and unfocused, has no hint and no placeholder,
  and is not a date or time type. The resting rule also leaves out a box whose control the browser
  marks `:autofill`; `packages/ui-core/src/field-styles.test.ts` checks only that the rule is there
  and parses, and `wt-input.test.ts` forces Chromium's autofill pseudo-class but does not exercise
  the browser's saved-password flow. The label's ellipsis is on `.field-label-text`, so a required
  field's `*` is never the part cut.
- **Focus** (`:focus-within`). The underline thickens while you edit. When the inner control has
  keyboard focus, the underlined box also draws `--wt-focus-ring` at `--wt-focus-offset`. Clicking
  or tapping clears the ring. Typing after a click keeps it hidden. Navigation keys such as Tab,
  the arrows, Home and End bring it back. Opening a dropdown moves focus into the popup and clears
  the field's ring. A dropdown with a search box also drops its thick underline while open.
- **Invalid** (`data-invalid`, from `invalid` or a non-empty `error`). The danger line stays visible
  while you edit. The message is a paragraph under the box, read after the hint in the control's
  `aria-describedby`.
- **Disabled** (`data-disabled`): the dashed bottom line is drawn by the box's `::after`, so a
  disabled field is as tall as an enabled one. A disabled field box is not dimmed by
  `--wt-opacity-disabled`.
- **Compact** (`data-compact`, whenever no label is drawn: `hide-label`, `variant="outlined"`, or no `label` at all): the
  box's least height is `--wt-tap-min` instead of `--wt-field-height`.

When a field takes a `wt-help-tooltip` rather than a hint (below) is in
[Help bubble](../../DESIGN.md#help-bubble). Give its question-mark button a localized `aria-label`. Place it in the
`help` slot of a `wt-input`, `wt-textarea`, `wt-combobox`, `wt-price-input`, `wt-number-stepper` or
`wt-file-input`, which puts it beside the field box, outside the box, so it never sits in the
control's own click area. Hardware puts its Scan button in the `wt-combobox` `help` slot so
the field error spans the reader choice and the button.

#### The boxed field

`wt-combobox variant="boxed"` is a dropdown drawn as a box rather than a filled field, for a list of
choices on a sheet. Add `label-above` to show the muted label and its required mark above a 48px
dropdown. The label names and opens the control and turns red when the field is invalid and enabled. `highlight` marks a choice that
has just changed. A thicker border moves neither the label nor the value.
The thicker border marks focus on a valid boxed field. An invalid boxed field can also show the
keyboard ring.

The border, its focus, invalid and disabled forms, and the missing bottom line come from
`boxedFieldStyles` in `packages/ui-core/src/field-styles.ts`, which `wt-input`'s
`variant="outlined"` uses too. A primitive adds it after `fieldStyles`, puts `data-boxed` on its
`.field`, and declares there `--wt-field-box-fill`, its background, and
`--wt-field-box-line-invalid`, an invalid field's border width. The till's big centred amount
does not use it: `centeredAmountEntryStyles` turns an ordinary `wt-price-input` into a box with its
own copy of the border and of the invalid and disabled looks, so change both together. For a
standalone search, pass
`type="search"`, a `placeholder` that names what you can find, and a localized `clear-label`.
While it has text, ✕ clears it and returns focus to the
input. Escape clears editable search text outside text composition. The hint names the input
unless you pass `label`.
`scripts/native-form-fields.test.ts` checks fields written with `type="search"` and `wt-input`
fields with `search` as a hyphen-separated part of their `name`. It checks that they use the
outlined variant with a clear label. The scan reads literal markup and skips computed types and names.

#### Inherited values

Pass an `inherited` value to `wt-input`, `wt-textarea` or `wt-price-input` when leaving
the field empty uses a value from elsewhere. A nonempty `value` takes precedence over the
placeholder and hint. The empty control shows that value with a small arrow and adds the value
and its optional localised `suffix` to the control's description. Set `inTable: true` to hide the
arrow in a repeated column. A price uses its normal number format.

In a single-choice `wt-combobox`, supply one empty-string option with `inherited: true` and a
localised `label` such as “Inherit: Mains”. Its `valueLabel` gives the closed text on its own.
The row stays first during search. Enter picks the active match or Add action. If neither is
available, move to the Inherit row with the arrow keys and press Enter, or click it. The closed
trigger shows the arrow unless `inTable` is set and adds `inheritedSuffix` to the accessible
description if supplied.

For multiple choices, add `show-empty-option` to use the same Inherit row. Choosing it
clears `values`. Give **Any till** its own nonempty value and set `exclusive: true` on
that option. Choosing it clears the named tills. Choosing a named till clears **Any till**.
Clearing the last choice restores inheritance.

In a `wt-segmented-control`, give the empty-string Inherit button a localised label without the
followed choice's name. It shows the arrow. While Inherit is selected, the followed button
stays unchecked and gets a ring. The group description says the followed value and the
localised suffix. Choosing any of the other buttons fixes the value and removes the ring.

#### Printer lines

A `wt-combobox` option's `trailing` text is drawn muted and small after its text in the open list,
and on the closed field, where it joins the field's accessible name. At least `--wt-space-4`
separates it from the text, and on the closed field twice `--wt-space-1` from the arrow. In a pick-one
list where any option has `trailing` text, each unchosen row keeps an empty space the tick's width,
so the `trailing` text ends at the same edge on every row; a list without it draws no such space.
`stable-width` reserves each option's text together with its `trailing` text.
A pick-several field shows it closed while exactly one option is picked, or while none is and
`show-empty-option` shows the empty option. A search matches the `trailing` text as well as the
option's text, listing, within its group, an option whose text alone matches before one that
needs its `trailing`. Where the closed field is too narrow for both on one line, the name is cut
with an ellipsis first, down to its first word (or first six characters, where that word is longer)
and an ellipsis; narrower still, the `trailing` text moves to a line of its own under the name, the
name's line cut with an ellipsis if it still does not fit and the `trailing` text wrapping between
its words onto further lines, breaking inside a word only where that word alone is wider than the
line. Where an open row is too narrow
for both, the option's text and its `trailing` text each get at least half the width beside the
gap, or all they need if less. In an open row both wrap, the `trailing` text's lines ending at the row's shared edge; where its share
would break one of its words, each part gets at least its longest word instead, so the name wraps
between its words first, unless the two longest words do not fit side by side. Wherever the
`trailing` text wraps, closed or open, it breaks between its parts (the pieces between ` · `
separators) before inside one, and a separator shows only between two parts on the same line,
never at a line's start or end; its text stays the `trailing` string. An open list
grows past its field to fit its longest row, up to the window's width less 8 px a side, so only a row
too long for the window shares its line that way.

A printer row puts the printer's name in `label` and `printerDetail(locale, { paper, state })`
from `@waitron/ui` in `trailing`. `paper` is `58mm`, `80mm`, `a4`, `letter`, or `receipt` where
the screen knows only that it is a receipt printer; `state` is `busy` or `switched_off`. It
returns the paper, then ` · `, then the state, either alone, or "" when neither is given. Its
words are English, Spanish and Catalan (Valencian uses the Catalan words): "58 mm", "80 mm" and
"A4" in every language; "Letter", "receipt paper", "busy" and "switched off" in English.
An Inherit row for a printer puts the followed printer's `printerDetail` in `trailing` the same
way, and the closed field shows it after the `valueLabel`.
On the till, the paid bill's printer choice, Print again, the full invoice's Printer list (closed
as the name with its paper in grey) and the corrective invoice's delivery list draw their printer
rows this way. The full invoice's Printer list, the corrective invoice's delivery list and Print
again take their rows from `groupedPrinterOptions`
([source](../../apps/till/src/state/invoice-printer-options.ts)): the A4 printers, then the receipt
printers, under the headings "A4 printers" and "Receipt printers". Each group leads with the
device's own printer, captioned, or in the corrective list with the printer it goes to; the
corrective list adds Email after the groups.
In the device profile's printer table, the name and `printerDetail`'s text sit in one cell, the
text muted and small. On a screen wider than 768 px the text ends at the cell's end on every row,
at least `--wt-space-4` after the name; at 768 px and narrower it sits on a line of its own under
the name.

#### Hints

What a hint is for and where it goes is in [Inputs / Fields](../../DESIGN.md#inputs--fields), "Hints".
The `hint` of
`wt-input`, `wt-textarea`, `wt-price-input` and `wt-number-stepper` shows inside the empty field as
its placeholder, and `wt-combobox`'s as the trigger's text while nothing is chosen; in a single-line
field a hint too long for the field is cut with an ellipsis. Chromium draws
that ellipsis only while the field is not focused; a focused field clips the hint at its edge. The
hint is also kept, hidden from sight, as the control's accessible description, because a
placeholder disappears once the field holds a value. A `placeholder` set as well wins: the field
shows it, and the hint is then only the description. A control with no text box has no placeholder, so its hint is a muted line,
first in its `aria-describedby`: under the control for `wt-segmented-control` and `wt-slider`, and
inside the drop box for `wt-file-input`. A paragraph placed beside the `wt-input` cannot be its
description: in Chromium an `aria-describedby` naming an id outside the input's shadow root gave the
input no description.

For a number field whose explanation would be cut short, use `help-text` on `wt-input` or
`wt-price-input` (A1856). The text wraps below the field and its label stays floated. The input's
accessible description starts with the help text, followed by any inherited value, error, currency
sign and fixed unit. Use `placeholder` for a separate short example. If you also set `hint`, it can
still supply the placeholder, and `help-text` supplies the accessible description. `wt-input` draws
the help text at `--wt-font-size-sm`; a screen sizes it through `::part(help-text)`, as Fix my hours
does for its next-day line.

In the editors of products, variants, options lists, options and extras lists, a blank prep station
name, and a blank customer-facing name in the venue's default content language, show the record's
own Name as their placeholder; a blank customer-facing name in any other language shows the default
language's customer-facing name, or Name while that is blank too. Each follows the field it copies
as it is typed (`optionalTextFields`, `apps/dashboard/src/widgets/form-fields.ts`).
For receipt messages, pass `receiptLanguageName` as `options.languageName` to show the same
language names as the receipt editor. Keep the full receipt locale as the field key.

#### Addresses

Use `wt-address-lookup` for the street field ([Inputs / Fields](../../DESIGN.md#inputs--fields),
"Address"). It offers suggestions when it has a provider. Choose a suggestion to fill the editable fields,
then check them and press Save or Next. Google Maps appears in the suggestions and below the filled
street. The credit stays if the provider becomes unavailable and clears when you edit, reset or
save the address. A suggestion in another country leaves the typed address in place and shows the
refusal below Street. A street field hidden behind a switch stays mounted, so the five-search limit
survives toggling the switch.

### Fold a long form into collapsible sections with summaries

What stays visible, what folds and what a closed section says are in
[Expand and collapse](../../DESIGN.md#expand-and-collapse). In code, a part that folds is a
`wt-disclosure`.

Pass what is set inside the section as `summary`, as
named values in `summaryFields`, or as rows of named values in `summaryRows`. Mark a value that needs
someone's attention `warning`, and a value the section takes from elsewhere
`placeholder`.

For a section holding a validation error, set `has-error`: it forces `open` true and makes the header
inert. Clearing `has-error` does not re-collapse the section. A folded section may hold folded sections, each with
its own closed line; an invalid field opens every fold around it, and a warning opens none.

Closing a section does not discard its
draft. `wt-disclosure` emits `wt-toggle` with `{ open }`, and reflects `open` and `has-error` as
attributes, so a host can style or query the state from outside. Reduced motion opens and closes at
once. The body is a plain default slot, so every rule under "Forms" above still applies inside it.

### Lay out a long form in a dialog as cards

How it looks is in [Cards / Containers](../../DESIGN.md#cards--containers). In code, set
`--wt-dialog-surface: var(--wt-color-bg)` on the `wt-dialog` (or the
`wt-modal` around one), which colours the footer too, and put each part
of the form in a `wt-card raised`. A part that folds is a `wt-disclosure card`, which draws with
`wt-card`'s own frame and raised styles (`cardFrameStyles` and `cardRaisedStyles`, exported from
`packages/ui-core/src/components/wt-card.ts`), so the folding card and the fixed ones match. Within
a card, a group of fields sits under a `.group-label` heading. The owner's decisions are 11-13 of
`docs/superpowers/specs/2026-11-23-product-editor-quieter-design.md`.

`wt-price-input` is the money field a priced form wants: an amount joined to a trailing unit
button. The button's visible text is its accessible name, so a unit button's `unit` must never be
empty. A plain money field with no unit is `fixed-unit` with no `unit`, as `priceField`
(`apps/dashboard/src/widgets/form-fields.ts`) draws it. Its `locale` draws the euro sign in the
amount where that language writes it. It emits `wt-change` on input and `wt-unit-click` when the
button is pressed; `focusUnit()` puts focus back on the button.

### Dashboard banner

In Demo and Preparation, put `wt-demo-bar` above the banner. The banner shows the
venue's logo when one is set (`wt-venue-logo`, `size="banner"`, alt empty, Waitron's lockup in its
fallback slot), else the canonical Waitron lockup, and then the deployment taxpayer's legal name.
While a browser with no saved copy of the venue's theme waits for its first theme read, the logo's
place is an empty `wt-venue-logo` `size="banner"` box; a read that fails or passes its time limit
(`VENUE_THEME_TIME_LIMIT_MS`) ends the wait with the lockup. The floor plan editor covers the banner with its full-window modal, so the shell hands the toast
stack and the update bar to the editor's `notices` slot while it is open.

Signed out, `wt-theme-chooser` and then `wt-language-chooser` sit at the trailing edge; signed in,
Theme and Language are in the account menu. The dashboard and the till share
`menuChoices` in `packages/ui/src/theme-choices.ts` draws the bar for Theme and kitchen text size. Pass `name`, `label`, the `active` value, `choices` with a value and label each, `layout`, `reselect` and `onPick`. Use `group` with `choiceGroupStyles` for the kitchen menu. Arrow keys move focus. Set `reselect` to call `onPick` even for the current choice.

`themeChoices` in `packages/ui/src/theme-choices.ts`: a `wt-segmented-control` with
`manual-activation`; its `onPick` gets the choice and the bar, and the owner closes its menu. Use
`layout: "group"` for a label beside the bar or `"buttons"` for a label above three separate
buttons in the dashboard account menu. Both use `choiceGroupStyles` on the host. The buttons use
the optional `icon` on each `wt-segmented-control` option, drawn before the text.
The `"segmented"` layout uses a `wt-menu-row`. With `reselect`, a pick
of the checked choice reaches `onPick` too.

The "add no height to the banner" cases in `apps/dashboard/src/dashboard-app.help.test.ts` check
the lockup's least width and that the trailing controls add no height, at 320 to 480 px; they pin
no height in pixels.

When the session may see alerts, the alerts bell (`dashboard-alerts-bell`, a `wt-row-actions` with
the `bell` icon and a `wt-count-badge` in its `badge` slot) sits immediately before the help switch.
While there are open alerts, the trigger's accessible name includes the count, because the badge has
no name of its own. The new-alerts `wt-toast` is not drawn while a window or the
account menu is open and appears, with its full countdown, once it closes.

The bell and the Alerts page's phone rows draw each alert with `dashboard-alert-row`
(`apps/dashboard/src/widgets/alert-row.ts`). Give it the alert, the open filing-case ids from
`openFilingCaseIds` over the whole list, `canOpen` and `busy`; `handled` adds a line under the grey
one and draws no buttons, for a list of handled alerts. Its Mark handled
sends `wt-alert-handle` with `{ incidentId, key }` and carries `data-keep-open`, so a `wt-row-actions`
panel stays open; Go to sends `wt-alert-go-to` with the destination. The parent runs the action and
passes `busy` back. It carries its own styles, so it keeps its look inside a `wt-data-table` cell.
Which buttons an alert offers comes from `alertButtons` (`apps/dashboard/src/widgets/alert-format.ts`),
and `alertButtonTemplates`, beside it, draws them, in the row and in the Alerts page's wide table.

Help (`wt-help-switch`) stays on while moving between screens and goes off whenever the dashboard
returns to the sign-in screen (`#returnToLogin`, `apps/dashboard/src/dashboard-app.ts`).

When the server reports a different build from the one the page first saw, an update bar
(`wt-banner` with Reload) appears under the banner and stays until Reload.

### Dashboard sidebar navigation

A sidebar page uses a flat `.nav-item` button; the current page has `aria-current="page"`. Each
headed section combines its core and module pages in ascending order of their declared `order`.
Every headed group starts collapsed (owner decision 2026-09-28). Collapsed state is a plain
`Set<NavGroupId>` in component state, not persisted, except that whenever the current screen
changes, or a nav row or a search pick opens a page, that page's group is taken out of the set
(A161, owner 2026-09-30). Opening a headed group, by clicking its header or arriving at one of its
pages, closes every other headed group (A325, owner 2026-10-07). A group draws no header when this session cannot open any of its pages.
`#toggleGroup` records the clicked header's position and corrects the sidebar's scroll offset
after the DOM changes.

A search box sits at the top of the sidebar: a `wt-input type="search"` with `hide-label`, named
`nav-search`. It matches page labels in the
current language by the one search rule (see Remembered, searchable, filterable tables); a page this
person may not open never appears. After the pages, search lists named destinations inside
readable pages; modules declare them through `searchDestinations`, and a disabled module, an
unreadable parent or a denied child gate removes them. They open through the draft-change question.
An Enter or Escape that belongs to an input method's
composition (`isComposing`, or key code 229 in Safari) is left alone.

**Folding to a strip of icons (A654).** Wider than the drawer breakpoint, the banner's menu
toggle folds the sidebar to a narrow strip and unfolds it again, and its `aria-expanded` says
whether the full sidebar shows; on a phone it opens the drawer, which always shows the full
sidebar. The choice is kept in this browser's `localStorage`
(`waitron-dashboard-sidebar-folded`). With none kept, a window matching `(48rem < width <= 64rem)`
opens folded and any other opens unfolded, read once when the app starts. Guards: the cases in `apps/dashboard/src/dashboard-app.sidebar-fold.test.ts`, axe in both themes included.

### Dashboard authentication

The rules on choosing a public screen, the modal passkey prompt and Remember are in the root
`CLAUDE.md` §3 ("Dashboard login offers methods without revealing account enrolment").

The password step, the code step and the reset and account-setup page keep a hidden semantic
username input for password managers. On the email, password and passkey screens the step's own way
in is ONE full-width primary `wt-button`, and on the Google screen it is the Google button, each
with the form's one message on its own line directly above it. The Google button follows Google's
custom-button rules (<https://developers.google.com/identity/branding-guidelines>), except that it
keeps `wt-button`'s tap height, width and corner radius; its "G" and font are bundled in
`apps/dashboard/src/assets/`. The Google screen has no primary button, because Google's button must carry its "G" on a light, dark or
neutral fill (A228). Whether the email screen offers **Continue with Google** depends on the
venue's settings alone, so every visitor sees the same choices there. Recovery shows the same
public acknowledgement for every address.

Offer **Remember my email on this device** only on initial email entry. One account's consent
must not carry over to a different account selected by a passkey or Google.

Keep the code off the password form. At the venue, show the code screen when the server accepts
the password and asks for a second factor. From outside, show it after any ordinary password,
right or wrong. Keep the password in component memory for the second request. Issue no session
before both checks pass.

An ordinary password sign-in offers a passkey only when the authenticated sign-in response says to,
never from asking before sign-in whether an account exists or holds a passkey. Recording that the
offer was settled is never a gate: when it fails, sign the person in anyway.

### Empty slots don't reserve space

`wt-card`'s `header` slot, `wt-dialog`'s `footer` slot and `wt-data-table`'s `empty-action` slot
only add their spacing/divider when something is actually projected into them — an unused slot must
not leave a spurious gap or a bare bar in the layout. The three primitives get there differently:

- `wt-card` in CSS: the header's `margin-bottom` lives on `.header ::slotted(*)`.
- `wt-dialog` in script: `updateHasFooter()` and `updateHasHelp()` read the slot on first render
  and on every `slotchange` and toggle `.has-content` and `.has-help`.
- `wt-data-table`'s `empty-action` slot has no fallback content and is `display: contents`, so
  with nothing assigned it adds no flex item and no gap. Guard: "an empty table whose screen puts nothing in the
  empty-action slot draws a box the same height as the no-matches box" in
  `packages/ui/src/components/wt-data-table.test.ts`.

If you build a primitive with an optional slot that carries its own spacing, use one of these
patterns rather than reserving space unconditionally.

## Page composition

Call [`watchKeyboardInsets(window, root)`](../../packages/ui/src/keyboard-inset.ts) on the element
that contains your sheets. It sets `--wt-keyboard-top` and `--wt-keyboard-inset` as the visible
area moves or shrinks at normal zoom. Call the returned function when you remove the page.
When a `wt-foot-button-bar` follows the visible area above the keyboard, mark it with `data-keyboard-band`.
As the keyboard opens or changes height, the helper scrolls a focused text field inside that
bar only as far as needed to bring it into view.

How a settings or detail screen looks (group labels, card rows, spacing, left-anchoring, card
actions) is in [DESIGN.md](../../DESIGN.md) → Typography, Layout and Components. What code needs:

- `cardFrameStyles` from `@waitron/ui` holds the card frame's declarations. Interpolate it inside a
  selector when a screen needs that frame with its own phone override; it is a declaration fragment,
  not a complete stylesheet for a Lit styles array.
- `packages/ui/src/settings-card.ts` (`settingsCard`, `settingsRows`) draws each fact and
  its label ([Hierarchy](../../DESIGN.md#hierarchy)); on wide screens the label column is
  `--wt-settings-label-width` wide.

### Standalone button rows

For window buttons, follow [Button row and pinned footer](../../DESIGN.md#button-row-and-pinned-footer). Stack equal answers in a window that asks one question.

Add `buttonRowStyles` from `@waitron/ui` to your Lit styles. For plain HTML, include
`BUTTON_ROW_STYLE` from `@waitron/ui-core/button-row-style` in the page styles.

In Lit, put `${fitButtonRow()}` on the `button-row` wrapper. You can import both
`buttonRowStyles` and `fitButtonRow` from `@waitron/ui-core/button-row-style` or `@waitron/ui`.
Make each visible button a direct child. Use `wt-button`, `button` or the class `button`
for a link that starts an action or looks like a button. Leave plain navigation links unmarked.
A button with a help badge can sit inside a span alongside its badge.

If you position a popover by its height, call `fitButtonRowNow(row)` from the same
module after you show the popover and before you measure it. Otherwise the buttons
can stack after you position the popover and push its bottom off the screen.

- For tools you can use again, add the class `tools` to the wrapper. Put Back first
  and Delete last. The tools stay together at the left.
- For answers, put the main one last. Give the way out, such as Cancel, the attribute
  `data-exit`. It stays at the left, with a secondary danger button beside it.
  The other answers group at the right. Below 600 px a pair takes the two edges.

The row measures its own width. Below 600 px, if two or more buttons cannot fit
on one line, they stack at full width in the order you wrote them.

To put actions beside a heading, give their parent the class `with-button-row`. Put the
heading first and the `button-row` second. The buttons stay together at the right until
the row wraps below the heading, where it fills the line.

### One action per row or card — matching what it actually opens

Which action a card or a row gets, and where it stands, is in
[Cards / Containers](../../DESIGN.md#cards--containers), "Editing from a card". Each one opens a
`wt-modal`. A card already inside a modal puts its Edit in that modal's `wt-form-actions` footer.

**A screen that isn't itself a navigable destination is the whole page in a modal**
(`dashboard-profile-screen`, opened through `profileOpen` in `dashboard-app.ts`). In Account settings,
**Edit** replaces the rows in **Your details** with the form. Changing tabs with unsaved edits
asks whether to discard them. Smaller forms such as **Change PIN** open in a second modal.
Two traps:

- **`wt-close` is `composed: true` and bubbles**, so when two modals nest, each listener needs an
  `event.target === event.currentTarget` guard, or dismissing the inner modal also closes the outer.
- **Mount the inner content only while the outer modal is open** (gated on the same state the
  modal's `open` reads): content that fetches on `connectedCallback` would otherwise fetch on every
  page load.

### Card action buttons: calm at rest, accented on hover

`wt-button` exposes its inner button as the `button` CSS part. A card action stays
`variant="secondary"` and takes its hover accent through that part:

```css
.card-action {
  min-width: 12ch;
}
.card-action.accent-primary::part(button):hover {
  border-color: var(--wt-color-primary);
  color: var(--wt-color-primary-text);
}
.card-action.accent-danger::part(button):hover {
  border-color: var(--wt-color-danger);
  color: var(--wt-color-danger);
}
```

This does not change what `variant="primary"`/`"danger"` mean on `wt-button`: those stay solid at
rest everywhere else. Where a short label repeats on the same screen for different things (two
"Change" buttons, for Password and PIN), give each an `aria-label` with the fuller wording, which
contains the drawn label word for word (see "Accessible names").

### Typography roles

| Role        | Token(s)                                    | Example                                                                                    |
| ----------- | ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Page title  | `--wt-font-size-xl`, bold                   | a screen's own `<h1>`                                                                      |
| Group label | `--wt-font-size-sm`, bold, uppercase, muted | the `legend` of each fieldset in the product editor (`apps/dashboard/src/widgets/product-editor.ts`) |
| Field label | `--wt-font-size-sm`, normal weight, muted   | "Name"                                                                                     |
| Field value | `--wt-font-size-md`, bold                   | "Clinton Gormley"                                                                          |

For a dashboard, module or setup page with an `<h1>`, import `pageTitleStyles` from `@waitron/ui`
and put it after `baseStyles` in the screen's static styles. Keep local margins and wrapping;
leave the title's size to the shared rule. Modal headings, and setup's `<h2>` section headings,
are sized `--wt-font-size-lg` by the component that draws them; no guard checks them.
`scripts/page-title-styles.test.ts` checks literal H1 templates and local CSS in dashboard, module
and setup screens, excluding the floor-plan editor modal and Go live's live page, whose larger title
the owner approved. Its text scan reads inline CSS and one
level of named CSS exports adopted from relative imports. It assumes one heading-owning component
per screen and covers literal headings and simple selectors.

`wt-button` carries its own type sizing through its `size` property; these roles cover page text,
not button labels. The till and station-display surfaces have their own constraints that these
roles don't cover.

### Wording

What a button or menu item says, and how short text is, are in
[Buttons](../../DESIGN.md#buttons), "Words".

## Event discipline

Custom events crossing a shadow boundary are `composed: true`. A native event that is itself
composed, such as `input`, also crosses that boundary, so re-emitting it without care makes the
consumer see the change twice. Native `change` is not composed (the measurement is under "Event
discipline" in [conventions-ui.md](conventions-ui.md)). **Always `stopPropagation()` the native
event before dispatching your own.** The exception is a click on an action inside a
`wt-row-actions` menu, which is not stopped, or the menu stays open (see "Tabbed management
pages"). `wt-input` and `wt-switch` are the reference implementations.

Custom events are named `wt-*` and carry data in `detail`.

## Adding a primitive

Set `--wt-text-preview-max` on `wt-text-preview` to limit the height of a long reply. The named region scrolls inside its border. By default it grows with the text.

For a `<pre>` preview, use `wt-text-preview`, which sets wrapping with `text-wrap: wrap`. The UI
colour guard reads CSS as text and mistakes the property name `white-space` for a colour. The
computed-style tests of `wt-text-preview` and the report dialog pin `pre-wrap`, so replacing the
shorthand keeps whitespace preservation checked.

1. Write the test first, in a real browser. Include a test proving it paints from a token: set the
   token on `host` (`packages/ui/src/test-helpers.ts`) and assert the computed style changes. A
   component that renders correctly but ignores tokens is not a primitive.
2. Extend `LitElement`, and put `baseStyles` first in `static styles`.
3. Reflect variant-like properties so they are styleable via `:host([variant="..."])`.
4. If it's interactive (clickable/focusable/typeable), add `static override shadowRootOptions = {
...LitElement.shadowRootOptions, delegatesFocus: true }` and give the actual hit-target element
   (not just `:host`) `min-width`/`min-height: var(--wt-tap-min)` — see "Focus delegation" and
   "`--wt-tap-min`" above. Nothing needs registering with `no-hardcoded-chrome.test.ts` — it
   discovers `src/components/*.ts` automatically via `import.meta.glob`, so a new primitive is
   covered as soon as the file exists.
5. Add an axe a11y test, `src/components/<name>.a11y.test.ts` (see
   [testing-guide.md](testing-guide.md)) — every meaningfully distinct state (open/closed,
   checked/unchecked, invalid, icon-only, ...), in both light and dark themes. Before trusting it,
   break the component's accessibility on purpose (remove an `aria-label`, unassociate a label) and
   confirm the test actually goes red, then restore the fix.
6. If it's a form field, draw it with `fieldStyles` (see Forms → "The field box"): render the
   `.field` box with `part="field"` and the `data-label` (from `fieldLabelState`), `data-invalid`,
   `data-disabled` and `data-compact` its primitive's state calls for, the label from
   `fieldLabel` (its text in a `.field-label-text` span inside the `.field-label`), and the control
   as `.field-control`. Give its host `max-width: var(--wt-field-max-width)`, and add a test that
   sets `--wt-field-max-width` on the `host` and asserts the field's width follows it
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

## Shared screen helpers

### Address links

`linkAddress(message, params, path?)` in [passkey-sign-in.ts](../../packages/ui/src/passkey-sign-in.ts)
links the first occurrence of an HTTP or HTTPS address from `params.address`. Omit the path to
link to the address as written. Cloud services passes `"/cloud"` to open the same page at the
configured name and port. The link still shows the address alone.

### Zone tabs

`buildZoneTabs(zones, closedLabel)` in [floor.ts](../../packages/ui/src/floor.ts) returns
a key and display name for each zone. Supply `id`, `name` and an optional `closed` flag.
It sorts by name with `compareNamedLabels` before adding the optional translated label
to closed zones.

### Touch measures

`packages/ui/src/gestures.ts` exports the measures `Gestures` uses: `LONG_PRESS_MS` (a hold),
`TOUCH_DRAG_MS` (a touch that has not lasted this long is not dragging yet), `SLOP_PX`,
`DOUBLE_TAP_MS` and `DOUBLE_TAP_PX`. Read them rather than copying the numbers: the till's
`apps/till/src/cancelled-tap.ts` takes a press the browser cancelled as a tap when it lasted less
than `TOUCH_DRAG_MS` and moved less than 2 × `SLOP_PX`.

### Facts beside their labels

In Waitron, import `detailRow` and `detailListStyles` from `@waitron/ui`. In Cloud, use
`@waitron-io/ui-core/detail-list` once your installed release includes it.
Include `detailListStyles` with your screen styles and draw each fact with
`detailRow(label, value)` inside `<dl class="details">`. The label column takes its widest label
and is muted (`--wt-color-text-muted`); the value takes the rest and wraps anywhere, so a long
value never pushes the page sideways. The value can be text or markup. Name a stored country with
`countryNameFor(code, locale)` from `@waitron/country-packs`.

### A row with its own button

Include `actionRowStyles` from `@waitron/dashboard-kit` on a Dashboard card. A `.action-row` holds a `.fact` (a
muted `.caption`, then a `.value`), the button, then any `.under` lines, which take the full width.
With large text the button goes under the fact. Add `.next` for the hairline above a following row,
and `.long` where a phone should give the value the full width under its caption. Rows in separate
components line up in one card, as on **Go live**.

### Steps of a long job

Import `progressSteps(steps, locale)` and `progressStepsStyles` from
`@waitron/ui/src/progress-steps.js`. Each step has a `name`, a `label` and a `state`: `done`,
`working` or `waiting`. The caller words the label for the state, such as "Certificate checked" for
a step that is done. The list itself says "Done:", "In progress:" or "Not started:" before each
label, for a screen reader; `progressWord(locale, state)` from
`@waitron/ui/src/i18n/progress-words.js` gives the same words for an announcement. The row carries `data-test="step-<name>"`. The list is not a live region: put it in one, or
announce each change yourself, as **Going live** does.

### A booking's payments

Import `paymentLines(payments, locale, href?, showNotes?)` from `@waitron/ui/src/booking-payment-line.js`. It
labels each payment **Advance payment** and shows, under it, what became of the payment once it is used, kept or
refunded, in its own words for the locale. `href(payment)` returns the document's address and makes
its number a link. Leave it out for plain text, as the till does. Pass `true` for `showNotes` on
the Dashboard to show `payment.note` and `payment.outcome.note` under their respective lines.
Leave it unset in the till’s booking window to hide both. Include `paymentLineStyles` in a
shadow root that draws the lines itself; inside `wt-data-table`, style the parts
`booking-payment-line` and `booking-payment-word`. `paymentLine` and `paymentState` give the two
texts alone. Set the payment’s `place` to `"outside_waitron"` or `{ id, name, opening }` for a drawer.
For a refund, set `outcome.place` to `"outside_waitron"` or `{ name, opening }` for a
drawer. `opening` is `"waiting"`, `"failed"`, `"unknown"` or `"done"`. If you draw the two lines yourself,
put `drawerWarning(payment.place, locale)` below the payment and
`drawerWarning(payment.outcome?.place, locale)` below the refund. It appears only for a failed opening. Use `waitingForDrawer(payment)` to check whether either opening still needs a refresh.

### Dashboard editor parent link

Import `parentLink` and `parentLinkStyles` from `@waitron/ui/src/parent-link.js`.
Include `parentLinkStyles` with your screen styles and call `parentLink` with the parent page's
`href`, translated `label` and translated `landmark` name. The helper draws the underlined
anchor inside a named `nav`. Keep your title and any decorative separator beside the landmark.

Pass `back` for an ordinary click. Inside the Dashboard shell the link router handles that click
first, so `back` runs only where the shell is absent, such as in a screen's own tests. The browser
handles modified and middle clicks.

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
`@waitron/ui` exports beside `submitOnEnter`. Leave live filters and controls that persist each
edit immediately unbound. If a field edits a draft that you commit with Save, bind it to that Save
even when its preview updates as you type.

### Tabbed management pages

When a management page separates concerns into selectable panels, use `wt-tabs`, with a stable,
unique, nonempty key, a localized label and a matching named slot for each tab. Set `marked` to the
localized reason when a tab contains an invalid setting. The label and warning triangle use the
danger colour, and a screen reader announces the label followed by the reason.

A `wt-tabs` inside another strip's panel sends a `wt-tab-change` that bubbles out to the outer
strip's listener, carrying the inner strip's key; the outer listener needs an
`event.target === event.currentTarget` check. The component updates its own selection, while your
screen records it with `UrlStateController`. An unknown or omitted value shows the first tab.
Hidden panels remain mounted, so switching tabs retains their input values. A scroll by hand never
brings the selected tab back into view, so it can leave the selected tab under a fade.

If a tab has an Add action, put it in the `actions` slot for the selected tab, and keep actions for
other tabs out of sight until their tab is selected. On a department page, the tab row is full.
Put **Add period** and **Add set** beside the introductory sentence on their respective tabs
(owner, 27 December 2026, A2523, round 7).

`wt-row-actions` closes when an action inside it is clicked; `closesMenu`
(`packages/ui/src/components/wt-row-actions.ts`) judges each action before its own click
listeners run, so an action that disables itself while its request is out still closes the menu.
The menu learns of the click only when the click reaches it, so an action's click handler must not
stop the click's propagation, or the menu stays open. A link slotted directly into the popover
keeps its navigation; one marked `aria-disabled="true"` opens nothing on a click or middle-click
and leaves the menu open. Use `rowActionTail` to put Delete, Remove and Disable after ordinary rows
and to add the separator when both groups have rows.

For an ordinary pop-up, a trailing ⋮ needs no alignment setting. The pop-up lines up with the end
of the trigger by default and follows the text direction. Use `align="start"` for a leading trigger.

When a `bottom-sheet` menu opens as a panel in a window wider than
`--wt-menu-sheet-panel-breakpoint`, `end` uses the right edge and `start` uses the left.
For a trailing trigger in right-to-left text on that panel, use `align="start"`.

`scripts/action-menu-styles.test.ts` guards literal menu fragments, subclass callers and its named
helper list. It rejects reserved alignment-property overrides, menu-rooted item CSS, and explicit
item alignment, size and ghost attributes, and requires an icon attribute on each `wt-button` in
the fragments it scans. Check icon names, native buttons, links, dynamic values and selectors, new
detached helpers and class-only CSS during review. Rich alerts panels and forms are outside it.

### Switching off versus deleting

Which word goes with which action, and the status each leaves, are in
[Row action menus](../../DESIGN.md#row-action-menus), "Disable, Delete and Remove". A printer line's
muted text (`printerDetail`) uses a switched-off printer's one status word
([one of each, Round 11](../superpowers/specs/2026-12-02-one-of-each-ui-design.md#round-11--delete-questions-date-filters-a-field-per-language-printer-choosers-a1812)).

**Resetting a box.** Use [`resetConfirmation`](../../packages/ui/src/components/wt-reset-confirmation.ts) inside a host with `baseStyles`. Pass `t` for the reset labels, `word` for the current text, `busy` while waiting and `error` for a refusal above the actions. Update the word in `change`. Enter in the field calls `stop`. Check the exact word again in `reset`. The template keeps the footer directly inside `wt-dialog`. Dashboard adds its export link in `beforeInput`. Set `boxPage` on the recovery page to keep the label inside the field and group both buttons at the start of the row. Pass the ordinary Setup address to `waitForSetup` and supply a callback to show the slow restart message after one minute. The check continues until Setup is ready or the caller cancels it. On the failed-start page, pass `true` as the fourth argument to check for recovery after that minute. If recovery answers, the browser reloads the page once. The installed browser at `https://waitron.local` returns to the address display. Other browsers and peer pages keep the supplied address.

**A confirmed Delete asks with `wt-delete-dialog`.** The screen supplies the record's
`DeleteImpact` and its wording, and owns the requests: it sets `submitting` inside its
`wt-delete-confirm` listener, reads again on `wt-delete-retry`, and closes the dialog itself after a
delete succeeds. A failed preview goes in `readError`. Use `readUnreachable` with the shared
connection wording when the box did not answer. The panel in the dialog body retries the
preview. When the impact stays visible, the panel leaves 12 px above it. Put a refused delete in `actionError` in the footer. That message alone leaves Delete usable. When a known refusal prevents deletion, put the reason in the impact,
or set `confirmDisabled` and use the body for the reason and links. The optional
`copy.refused(impact)` is asked while the impact has refusals; when it returns `{ heading, lines }`,
the dialog shows them instead of the refusal list, with Cancel and a `primary` `copy.retry` button
that sends `wt-delete-retry`. Set `copy.nameInHeading` for a question that includes the item’s
name. The dialog omits the separate name line. Set `copy.secondary` to offer a secondary choice, handled with
`wt-delete-secondary`; if the choice depends on the impact, wait for that read before setting it.
Use `readErrorKeepsImpact` when a failed refresh leaves the previous preview usable and the
delete checks the revision from that preview. The period dialog uses it to keep Delete beside
Cancel while the panel offers another read. Set `confirmDescription` to the visible reason that
an unfinished choice holds Delete disabled, then clear it once the choice is complete.
The dialog draws `irreversible` in bold, so give it only the "can't be undone" sentence; any other
closing line, such as what is kept or what happens on Save, goes in `note`, drawn in normal weight
just before it. Its buttons wrap as one row, Cancel first (`choicesBesideClose`), so a second choice
or Delete that does not fit goes on the next line; a lone Cancel or Close stands at the right. The words of the title and
of the bold sentence are in
[Pop-ups, sheets and dialogs](../../DESIGN.md#pop-ups-sheets-and-dialogs), "A Delete window's words".
A `DeleteDialogCopy` whose title names the record sets `nameInHeading`, which
stops the dialog drawing the name again under the title (a summary copy never draws that line). The
image library's photo question, with its thumbnail and usage line, is the one
plain copy that keeps the name line.

In Cloud, import `@waitron-io/ui-core/components/wt-delete-dialog`, and the `DeleteImpact` type from
`@waitron-io/ui-core`.

The guard in `scripts/shared-delete-dialog.test.ts` reads written modal markup in product
TypeScript files under `apps/` and `packages/`. It counts button labels of exactly `Delete` or
`Remove`, or a single template expression with at most one level of nested braces containing a key
ending in `.delete`, `.remove`, `.confirm_delete` or `.delete_named`. It also counts `confirm-delete`
test markers. Other labels and
confirmations without a modal, such as a two-press button, fall outside the check. Its counted
exceptions include removal buttons for attachments and drafts, and the shift editor's own Delete, which opens the shared dialog.

### Navigation and language controls

`UrlStateController` reads path segments, updates them without removing unrelated query
parameters, and restores the screen on browser Back/Forward. The screen validates identifiers
against its loaded data and permissions; a URL never establishes authentication. Use replacement
history for defaults and invalid destinations, and push history for a new selection. Keep
passwords, PINs, pairing codes and unsaved form contents out of the URL.

### Counter list rows

On All zones, wrap each Counter row in an inert container while offline. Sort newest first by `parkedTime(order)`, which uses the opening
time when the order has no recorded park. The parked row shows the source table without the collection
name. Keep the same label in Move to a table. A negative `outstanding`
on an order with payments shows how much was overpaid.

Use `counterFloorRow(order, now, options)` and `counterListRowStyles` for Parked, Preparing and Ready to hand over.
In Preparing, pass the number of unsent dishes as `unsent` to show “not sent” before the time.
For Parked, include `parkedRowStyles` and pass `parkedDetail(order, now)` as `detail` to show the same dishes, staff name and elapsed time as All zones.
Pass the open action and the action or amount. Pass the ready time in Ready to hand over and the send time in Preparing. In Preparing, pass
`preparationTiming`: a late row writes "Late 12 min" in bold amber, a forgotten one "Forgotten 23 min"
in bold red.
The row keeps the number, time and amount visible when it shortens the name or dish list.
A tap on the row opens the order. The separate action handles its own tap. Move to a table and, on unsent orders, Cancel order belong in the open order’s bill menu.
Pass a preview only for an order closed with payment deferred. Opening it shows the full list below
the heading. For a paid order, send `open-paid-order` with its ID. `CounterPaidOrder` uses
`remainingDishes` with an undefined label to draw read-only sent rows. A string label selects the
Paid screen's list. Both views group set menus. The order column uses `sentCells` for the quantity,
name, details and kitchen note, and `readyToHandOver` for the footer.

### All zones (till)

Use `floorOverview` in `apps/till/src/screens/floor-overview.ts` with the device’s seating areas,
listed tables, `floorZoneMarks` and `counterZoneSummaries`. On All zones, Forgotten and Late take priority
over Collect, in that order.
Counters come before seating areas at every width. Each zone opens from a
`wt-choice-tile` row. Its hint shows the top alert or the free or ready count. Parked orders
follow the zones and open by order and counter id. Pending transfers sit above the rows.
Bills in the bottom bar opens the searchable list for all zones in `till-find-bill-screen`.

### The order's sent rows (till)

On the till's opened held or served group, More's tap area is 44 px wide and 24 px tall (WCAG
2.2's 2.5.8 minimum), a stated exception to `--wt-tap-min` (watcher, 2026-11-29 19:41). Pinned by
the cases in `apps/till/src/widgets/sent-row-unfold.test.ts` that call `expectStateRowTaps`.
More's sheet, like a dish not yet sent's, opens with focus on the sheet itself, named for the
dish, so a control in the dish's facts never takes the first focus.

A screen whose order area runs wider than the rows sets `--sent-row-bleed` on `till-sent-orders`,
and `--draft-row-bleed` on the new dishes' `till-basket` and their course heading. `rowLineBleed`
(`apps/till/src/widgets/row-text.ts`) paints each sent and new row's bottom line, and a new row's
background, that far past the row's box without moving the row or its words. A new course's grip
reaches out into the same room, so its heading's words start where a sent course's do. An open sent row's
clear box (`openRowClear` in `apps/till/src/widgets/sent-row-open.ts`), which the dish's ⋮ and the
sheets raised from it keep clear of, reaches that far past where a closed row starts. With neither set, as
on the Counter, the rows draw within their own box. The table order sets them in
`table-order-layout.ts` (narrow) and `order-column-styles.ts` (side by side); the pixels are read by
`apps/till/src/screens/till-table-order-screen.row-lines.test.ts`. `rowLineBleed`'s `left` or
`right` sets that side's reach alone; a menu-ended new row uses it to keep its amber edge at its
start. In forced colours a border image keeps its own colours, so every stylesheet that uses
`rowLineBleed`, and the course heading's band, turns it off in a `@media (forced-colors: active)`
block, and the row draws within its own box.

Use `orderAlert(waits, section)` to pick the most urgent wait for a course heading.
For a bill, pass its waits without a section. Forgotten comes before Late, then the oldest
wait wins. Pass that wait and the current time in milliseconds to `alertWords`.
On Order, `till-table-warning-band` takes the other bill’s label, wait and switch action
in `otherBill`. Set `courseWaitsShown` once the order read succeeds. The band still shows other jobs
such as Bill requested. If the read fails, the table’s own wait stays visible.

When both Sent and New order have dishes, the table order gives `till-sent-orders` zero end padding
through `--sent-panel-padding-end` and draws a divider across the order before the New order heading.
The heading uses the same band at every width (`table-order-screen-styles.ts`).

Draw the × at the right edge of a dish's, an extra's or a discount's line with `removeX`
(`apps/till/src/widgets/remove-x.ts`), and with `putBack` beside what was taken off a reopened bill,
which it puts back. Pass the words a screen reader says, and what to do on a
press. Include `removeXStyles` in the styles of the component that draws it: they keep the focus
ring inside the button, which can end at the screen's edge, and put the spinner in the ×'s place
while `loading` is set.

### A dish not yet sent (till)

On the Counter, tap an unsent dish to open `draftDishSheet`. For a saved dish, `savedDishView`
supplies the facts and any Discount action. Use the menu's allergen and diet information for
the dish and its extras. The bill listing can omit an unreviewed dish's declarations.
The row button carries the line IDs in `data-comp-dish` to position the Discount sheet beside the dish.

### The dish picker

Move dishes draws the bill's dishes through `till-portion-picker`
(`apps/till/src/widgets/portion-picker.ts`), and Split a table through `till-split-picker`
(`apps/till/src/widgets/split-picker.ts`). In quantity mode, set `locked` for one fixed portion
with its price and quantity. The picker shows extras before options for both new and sent dishes.
Pass the recorded `unitName` and `hardwareUnit` on measured lines so the amount includes its unit.
For an unsent dish pass `draft` with its name (including any weight),
`details` from `draftDishChoices`, formatted price and local portion IDs. For a custom item that moves as one line, pass its unit count as `lockedQuantity` so the fixed control shows how many units move. Clear `draft` and leave
`rows` empty if the selection changes. The picker returns the selected IDs in `portion-picks`. Resolve the selected
lines to saved IDs after saving the draft. The holder checks whether the selected portion can move.
Guards for the first: `portion-selection.test.ts`,
`portion-picker.test.ts` and `portion-picker.a11y.test.ts` (one widget, both themes), and
`till-table-order-screen.move-dishes.test.ts`. For the second: `split-selection.test.ts` (the model
alone); `split-picker.test.ts` and `split-picker.a11y.test.ts` (one widget, both themes, its listed
states, not the foot); `till-table-order-screen.split-table.test.ts` and
`.split-table.unsaved.test.ts` (the screen with reads handed in as properties);
`till-app-split-table.test.ts` (the real app against a stubbed API, not a server);
`till-app-split-table.snapshot.test.ts` and `till-app-split-table.reads.test.ts`. Nothing checks
another screen that might draw its own dish list instead of these widgets.

### Guest allergies and dish assignments (till)

Pass `check.allergy` to `till-late-send-dialog` for the **Allergies?** question. Saved guests skip the tiles.
Use `guestAllergyQuestion` from `@waitron/ui/src/guest-allergy-question.js` for the pair of tiles.
Supply the translated labels in `none` and `allergies` and the actions in `no` and `yes`.
Pass `answer` to mark a choice and `returned` to mark Add allergies with `data-sheet-start`.
In `wt-step-sheet`, this gives the marked choice priority for initial focus when enabled.
Your sheet supplies the layout for `.answers`. The tiles use `data-allergy-none` and
`data-allergy-add`. In standalone mode they use `data-none` and `data-allergies` instead,
and None carries the start marker. Leave `returned` unset in that mode.
For the separate question use `standalone` for large tiles without ticks.
Use `disableNone` and `disableAllergies` to block the actions separately.
Keep one `till-party-allergy-dialog` in `check` mode for the order check and its allergy steps.
Pass the order column’s `insets`, a stable `scopeKey` and a `view` with `partyId`, `snapshot` and
`dishes`. Set `checkHeading` and supply the heading and questions through the heading and default
slots for the order check. Clear `checkHeading` to show the editor in the same sheet.
Use `checkSheetRows` in both dialogs to leave room for the first control’s focus ring.
The alert’s Back and primary action take a full row each when they wrap.

For marked table dishes, use the same check as Counter. Pass the preparation key as
`check.scopeKey` and the number of marked portions as `check.closedCount`. The list groups like
portions. Keep the original lines for removal. **Send anyway** selects the agreement and **Send**
submits both answers. Set `unanswered` to disable removal while the box’s reply is unknown.
Without a marked dish, keep the direct table allergy question.

A new Counter order has a null party ID and snapshot. The editor starts with the first guest.
A clash on a dish or extra opens **Allergy alert** before you return to Pay. Keep the
`allergy-confirm` event’s `detail.patch` with the check until the person confirms the order.
Pass that patch as `staged` to reopen the assignment step with the same guests and dishes.
With saved guests, pass their snapshot and only unassigned dishes. The editor opens at
assignment and keeps the guest details fixed.
See `apps/till/src/widgets/party-allergy-dialog.test.ts`.

### Table warnings (till)

Use `warningStrip({ fill: "warning", icon: "calendar", text })` from
`apps/till/src/widgets/table-status.ts` for bookings affected by seating guests or changing a layout.
The strip balances long lines and keeps its pale background even on a floor map.
Include `tableWarningBandStyles` in the host’s styles and wrap the strips in
`.table-warning-bands` to space them 8 px apart. Omit the optional answers and bill link
to keep the strip informational. After Join, wrap each booking strip or failed read in
`dismissibleWarning(content, close)` from the same file. Give only the booking message
`role="status"`. The ✕ returns keyboard focus to the host screen and calls `close`.
See `apps/till/src/screens/till-floor-screen.today-joins.test.ts`.

`warningAnswerButton(table, reply, name, pending, offline)`, from the same file, sends
`table-warning-answer` itself. It is greyed while `offline` is true or its answer is in `pending`.
Leave it out where the device may not answer.

### Guest count (till)

Use `guestPad(value, change, confirm)` from `apps/till/src/widgets/seat-dialog.ts`.
Pass the count as a string. Read the next value from `event.detail.value` in `change`.
Handle Enter in `confirm` and check the count there. The caller supplies the action buttons.
For each booking warning, pass the guest name, table label and time to `bookingWarning`
from the same file and use the table warning styles above.

### The table picker (till)

`tablePicker(tables, pick, { empty, zones?, ownPartyId?, newOrder? })`
(`apps/till/src/widgets/table-picker.ts`) returns the list only; the caller keeps its own frame
(heading, Cancel or Back) and adds `tablePickerStyles` to its styles. For a new order, pass `zones` and
`newOrder: { ownZoneId, query }` to search free tables by their displayed name. You get a grid
grouped by room, with the device’s room first. To count the same tables before a search, call
`pickableTables(tables, zones, { ownZoneId, query: "" })`.

By default the picker draws `tables` in the order given: pass them through `pickableTables(tables, zones)` to leave out free tables in zones that seat
no guests and sort by name. `zones` marks a table in a closed zone; `ownPartyId` makes the acting
party's tables read as theirs. `pick` is never called for a table that needs clearing or moving.
`counterTarget(closed, pick)` draws The counter for a list that draws its own table rows
(Move this bill). Each tile names a table by its own name alone ("2", "B1"), with
no word in front; a table held by another party with no name of its own reads "Seated", and a free table with a booking still due today "Booked for 21:00". `pickableTables` gives each
table the soonest booking of any table it is joined to today, so pass it every table of each join; a list that does
not use it (Move a delivery, a transfer's Destination) calls `withJoinedBookings(tables)`
(`apps/till/src/state/floor-look.ts`). Tests: `table-picker.test.ts`.

### Other card machine (till)

`otherCardPay(view)` (`apps/till/src/widgets/other-card-pay.ts`) returns the whole screen, drawn
through `quietPay`; the caller adds `otherCardPayStyles` to its styles. The caller holds the state
and passes it in: `machines`, `machineId`, `reference`, `refused`, `feedback`, `recovery` (the
refusal's recovery link, or `nothing`), `notice` (what a
sticker's tap or scan did while the screen is open, drawn under the fields), `busy` and `ready`. The screen sends no events; it calls
`choose(id)`, `type(reference)`, `record()` (It went through, and Enter in the operation number
while It went through is enabled), `decline()` (It was declined) and `back()`. The same file's
`openingMachine(machines, venue)` gives the machine the screen opens on, and
`otherCardEntry(machines, machineId, reference, sumUpConnected)` what it records, or `undefined`
while a listed machine is not chosen. `quietPay`'s `titleWithBadge` takes `payTitle(title)`, which
replaces the plain title when the venue has a mode badge. Tests: `bill-pay-dialog.test.ts` and
`presented-pay-dialog.test.ts`.

### The notice strip (till)

`till-notice-strip` (`apps/till/src/widgets/notice-strip.ts`) is app-owned, not a `wt-*`
primitive. `till-shell` gives it the `notices` slot; the shell omits it on a kiosk or a station
display. It sends an event only from an action (`till-check-time`, `till-open-drawer`). With
`wordsOnly` it draws every notice with no action. The PIN screen draws its own notice lines with
the same `noticeLine` and `noticeLineStyles`.

Pass waiting orders in arrival order through `orders`. Give each one a table label and a
`review` callback. Include the room after sign-in. Without it the strip shows only the
table label and its waiting message beside **Review**. Expanding one count leaves the
other list alone.

The order bar uses `holdPressesWhileBusy` from `packages/ui/src/busy-press.ts`.
Its callback receives the pointerdown, keydown or click event. Use the event’s
`composedPath()` to let presses reach an open payment dialog through its shadow DOM.

### The main-server strip (till)

`till-main-server-strip` (`apps/till/src/widgets/main-server-strip.ts`) is app-owned, not a `wt-*`
primitive. On the lock screen it is drawn with `panel` and replaces the sign-in; on the shell it is
a strip in the waiting line's place.

### One reason for several dishes (till)

Finish table uses `reasonStep` from `apps/till/src/widgets/reason-steps.ts` to choose one reason
for all dishes. Pass its ID as `currentId` to mark the selected row.
For a reason that needs a note, it draws the same `noteField` as `fewWordsStep`.
Pass the note, busy state, error, input callback and optional placeholder.

Put [`ignoreEarlyPress()`](../../packages/ui/src/ignore-early-press.ts) on a newly shown button, as in Pay and refunds, or on the element around
newly shown actions, as in `goStep` and Finish table’s footer. It ignores clicks from a pointer,
Enter or Space press begun in the first 500 ms after the element appears. It also cancels the
repeats of a held Enter, however long it is held. A click without a preceding press still counts.

### The approval step (till)

`till-supervisor-override-dialog` (`apps/till/src/widgets/supervisor-override-dialog.ts`) is
app-owned, not a `wt-*` primitive. With `step` it draws no window of its own, only **Who
approves**, a row with one dot for each digit typed (empty before the first), the PIN pad, and
**Cancel** and **Authorise** stuck to the foot of the rows of the
`wt-step-sheet` that holds it. It takes `authorizers` (the people listed in **Who approves**),
`error` (the box's refusal of the last PIN sent, for the approver it names), `reason` (a line above
**Who approves**) and `busy` (while the host checks a PIN: **Authorise** shows it and nothing more is
sent). It sends `override-confirm` with `{ personId, pin }`, and `override-cancel` from **Cancel**;
both bubble and compose.
`requestLeave(reason, proceed)` asks through the nearest `LeaveController` whether to drop typed
digits before calling `proceed`; with none typed it does not ask.
Drawn plain, with neither `step` nor `sheet`, the same parts stand in a `wt-dialog` headed
**Approval needed**. There, and in the sheet, **Escape** asks about typed digits and **Cancel** drops
them without asking, while the step's **Cancel** asks.
In every form, focus goes to the PIN pad when the **Who approves** list closes with somebody chosen
who is not waiting, so a keyboard can choose, type the PIN and press Enter.
In every form, a refused PIN that brings no wait puts focus on the PIN pad if **Authorise** held it and
is now disabled, or if nothing in the prompt held it; focus anywhere else in the prompt, such as
**Who approves** or **Cancel**, stays. A wait moves focus to **Who approves** in the step only; in the window and the
sheet the pad takes the digits typed once the wait ends. Where the rows scroll, they scroll so the
edge above the buttons cuts no key row. With no wait running (a wrong PIN, say) the line above the
dots first scrolls to the top of the rows, as far as they scroll. Then, where a key row is cut, they scroll back just far
enough that the row lies wholly below the edge if the rows are scrolled that far, and otherwise on
just far enough that it lies wholly above; while the approver waits out too many wrong PINs they
always scroll on. While the refusal shows, until a digit is typed, that last check repeats
whenever the rows change size, as when the device turns. While the approver waits, it also scrolls
**Who approves** whole into view where it can without cutting a key row.
In every form a wrong PIN turns the digits sent red, shakes them once (not under reduced motion;
`reducedMotion` overrides the query) and says **Wrong PIN.** in a line kept one line tall just above
the dots; a wait says **Too many wrong PINs. 30 s** there, counting down. The first digit typed, or
choosing another approver, clears both; so does the wait ending. A sheet that draws the step afresh
with a refusal shows four red dots, the shortest PIN. The line's words are announced as an alert; a wait's seconds are hidden from screen readers, so they are not read out each second. Any other
refusal is the red line above **Cancel** and **Authorise** (`formMessage`) until a digit is typed.

A sheet draws the step with the helpers in `apps/till/src/widgets/approval-step.ts`:

- `approvalStep({ approval, what, busy })` draws `what` as a muted line (none when it is empty),
  then the step, from the `ApprovalAsked` the host passes in.
- `approvalStepStyles` goes in the sheet's styles. Without it the rows keep their end padding, so
  the pad's keys show below the stuck buttons, and what is approved sits against **Who approves**.
- `leaveApproval(root, reason, proceed)` takes the sheet's `wt-step-sheet-dismiss` reason and calls
  the step's `requestLeave` with it: a swipe down as a tap outside; an Escape, a tap outside or the
  browser's Back (`"navigation"`) as itself, each asking first when digits are typed; and `"close"`
  (the close button of a modal form-layout sheet, which these sheets do not draw) as `"cancel"`,
  which drops them without asking.
  Route the sheet's dismiss through it while the step shows, or a dismiss drops typed digits
  without the question.
- `new ApprovalPlacement(host, () => this.approval !== null)` decides where the step is drawn:
  hand `wt-step-sheet` `.anchor=${placement.anchor(this.anchor)}`. Where the sheet draws a side
  panel beside the anchor and that panel's height limit leaves its rows less than 240 px, it gives
  no anchor, so the step rises from the bottom. It decides again when the window resizes; the step
  keeps its approver, digits and focus.

The dish Cancel, Discount and extra's Cancel sheets use all four. Tests:
`approval-step.unsaved.test.ts`, the "approval step" cases of `cancel-sheet.test.ts`,
`discount-sheet.test.ts` and `extra-cancel-sheet.test.ts`, `supervisor-override-dialog.test.ts`,
and the `reachedShell` cases in `till-app-adjustments.test.ts`.

### Periods page

The M1 cases in `periods-list.test.ts` check that the table and its cells fit at 1280 px in English
and Spanish, including with Verdana. Their data offers no floor plan.

## Document email

Pass theme defaults and a `BookingEmail` to `bookingEmail` from `@waitron/ui-core/email`. Set the message class, venue display name, guest locale, venue time zone and booking facts. Pass the venue’s default language as `fallback` for unsupported guest languages. Leave out `until` for an open-ended sitting. Leave out `changeUntil` when the deadline has passed or the email has no `bookingUrl`. Use an empty string for a missing venue phone or address. Supply only checked links. Use `bookingUrl` for the private booking or request and `bookAgainUrl` for a new booking after a decline or cancellation. Pass `logo` only with the attached image. Use the returned subject, text and HTML together. Render reminders on each delivery attempt. The subject and heading change from “See you tomorrow” to “See you today” at local midnight at the start of the booking’s business day. A table at 00:15 on Sunday that belongs to Saturday night keeps “today” from Saturday morning until arrival.

Use `invoiceEmail` from `@waitron/ui-core/email` for a receipt or invoice. Pass the theme defaults, then the sender, locale, invoice number, invoice type and decimal total. Set `practice` and `duplicate` separately so the practice mark comes first. For a cancelled collection order, pass the order number and refund amount in `cancellation`. The amount going back on the card can differ from the signed total on the correction. Attach the PDF separately.

Pass the light and dark defaults to `renderEmail` from `@waitron/ui-core/email` with the sender and title. Pass `opening` with a `title` and `sentence` to introduce a corrective receipt after the sender in both formats. Include `highlight` for a labelled total or code. Omit it for warnings and test messages. Pass `rows` as pairs of labels and values for report figures and bank details. A row with one text and no value is a sentence about the row above it: it runs across both columns, with no line above it. Use `body` for the text before the button. Set `subtitle` for a line below the title, such as the roles in an invitation. Set `deadline` for the expiry below the code and above the button. The result contains HTML and plain text. Set `language` to the document language and `noticeLanguage` for a translated privacy notice. Both versions use the same facts in the same order. Use the badge for a practice document or a copy, the action for the order link and the final notice for the issuer’s privacy wording and contacts. Pass the display width and height in `logo` only when you attach the white-backed PNG with content ID `logo@waitron`.
