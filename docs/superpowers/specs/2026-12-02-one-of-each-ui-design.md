# One of each in the interface — design

**30 December 2026.** See [One Hours page, part 6](../plans/2026-12-30-a2677-hours.md#6-retire-planned-vs-actual) for the replacement of Planned vs actual.

Status: the split, the order and the five measures below were decided with the owner on 2026-12-02
("go"). Each design round adds its own decisions here, or in a spec of its own linked from here.
Anything marked "builder's call" or "my call" is not the owner's.

2026-12-09: the till's `adjustment-dialog.ts`, named below as a user to move, is deleted (A1762 PR 6b-2).

2026-12-12: a till sheet's grab bar is 10 px under its top line (`--wt-menu-sheet-handle-gap`), and
the page behind it is frosted, not dimmed (A1975 PR 1a).

The owner's words: after the sweep, "yes, for all the groups, one by one. also come up with a plan for ensuring that we won't get into this situation in the future again"; to the proposed split, order and five measures, "go" (session `waitron-95`, 2026-12-02).

## Why

After the drag work found seven drag looks
([one-drag-look](2026-12-02-one-drag-look-design.md)), the owner asked: "What other features have
we reimplemented more than once across the UI, which we should consolidate into a single version?"
Then: "yes, for all the groups, one by one. also come up with a plan for ensuring that we won't get
into this situation in the future again".

On 2026-12-02 a read-only sweep of `apps/` and `packages/` (four searches that read code, not the
running app) found about two dozen features built more than once. About fifteen of its claims were
checked by hand and all held. The file lists below are where each sweep found copies: a starting
list, not a complete one.

## Three causes

1. **Modules cannot reach the dashboard's own helpers.** `venue-service`, `staffing`, `adjustments`,
   `media`, `fiscal-verifactu` and `bookings` depend on `@waitron/ui` and `@waitron/dashboard-kit`,
   never on `apps/dashboard`. Anything kept in `apps/dashboard/src/widgets/` (`colorField`,
   `save-file.ts`, `nameFields`/`optionalTextFields`, `product-media.ts`) is out of their reach, so
   they build their own.
2. **Some shared pieces still need product users.** The workbench shows `wt-step-sheet` and
   `wt-dish-facts`. `DocumentPrinterForm` awaits its first product caller (2026-12-07: deleted
   in #5419, which had no use for it). The till now uses
   `wt-selecting-header`. Inside `wt-data-table`, the `tableMessage` helper renders empty and
   no-match rows.
3. **Nobody finds the shared pieces.** Their description is the Primitives part of a 5,700-line
   `docs/developers/design-system.md`, and no plan or review brief asks whether one already does the
   job.

## A1794 — consolidations with no look to decide

The shared version wins as it stands. One lane item, split into PRs as the lane sees fit (builder's
call). Each PR keeps every behaviour the old copies' tests assert, unless this section changes it.

1. **Accent-insensitive search everywhere** (a bug: a guest typing "cafe" does not find "Café").
   `apps/customer-menu/src/customer-menu-filters.ts:47` and
   `apps/dashboard/src/screens/diagnostics-screen.ts:311` match with `toLowerCase().includes`; both
   move to `packages/shared/src/text-search.ts`.
2. **The show-password eye is `wt-input`'s own** (`passwordVisibility`,
   `packages/ui-core/src/components/wt-input.ts`). Hand-made toggles: dashboard `login-screen.ts`,
   `backup-screen.ts`, `widgets/fresh-sign-in.ts`, `stream-settings-panel.ts`,
   `widgets/email-settings-form.ts`, `fiscal-verifactu/src/dashboard/certificate-dialog.ts`, setup's
   `password-icon.ts` and its users, and `apps/setup/src/screens/emergency-start-screen.ts` (a text
   button). Secret fields that have none get it: Stripe and SumUp key fields
   (`stripe-connect-form.ts`, `sumup-connect-form.ts`), `certificate-diagnosis.ts`, the payments PIN
   in `payments-screen.ts`.
3. **One rule for initials: `wt-initials`'s.** `apps/dashboard/src/account-menu.ts`'s own
   `initials()` takes first and last word ("Mary Jane Smith" → MS) where `wt-initials` takes the first
   two (MJ). My call: `wt-initials`'s first two, since a Spanish name's last word is the second
   surname.
4. **One QR code maker.** Two libraries (`qrcode`, `qrcode-generator`) and generators in
   `box-label.ts`, `switch-label.ts`, `equipment-qr-label.ts`, `devices-screen.ts`,
   `menu-online-save.ts`, `authenticator-enrolment.ts`, `apps/till/src/qr.ts`; `qrModules` twice
   (`apps/server/src/qr-matrix.ts`, `packages/recovery-pack/src/qr.ts`); the box label drawn twice
   (`apps/setup/src/widgets/box-label.ts`, `apps/dashboard/src/widgets/switch-label.ts`). One library,
   one module, one quiet-zone margin (builder's call which, kept to the QR standard's four modules).
   The server and recovery pack need it without a browser: where it lives is the builder's call.
5. **One file-download helper**, `apps/dashboard/src/save-file.ts`, moved into `@waitron/ui` so
   modules reach it. About fifteen hand-written blob downloads (e.g. `backup-screen.ts`,
   `staff-screen.ts`, the orders dialogs) move onto it. Image previews that use `createObjectURL` are
   not downloads and stay.
6. **One problem-report screen.** `apps/till/src/problem-report.ts`, `apps/dashboard/src/…` and
   `apps/setup/src/…` (about 200 lines each) become one shared piece.
7. **One passkey sign-in routine** for `apps/dashboard/src/screens/login-screen.ts` (with
   `passkey-errors.ts`) and `apps/setup/src/screens/handover-screen.ts`. The server's string page
   `apps/server/src/restricted-page.ts` joins only if it can load the shared code; if not, say why at
   its site.
8. **Behind the scenes** (no visible change):
   - one guide-link helper instead of four `guideHref`s (till, dashboard, `fiscal-verifactu`,
     `venue-service`), in `@waitron/dashboard-kit` or `@waitron/ui` (builder's call);
   - press-and-hold and swipe through `packages/ui/src/gestures.ts`:
     `venue-service/src/dashboard/day-picking.ts`'s own hold timer and drag threshold,
     `day-swipe.ts` (also used by `staffing/rota-view.ts`), and the long-press menu suppressed inline
     in `menu-tiles.ts` and `basket.ts`. The till's bottom-sheet swipe waits for round 1;
   - refresh timers onto `@waitron/dashboard-kit`'s live data or `TickingClock`: `card-waiting.ts`,
     `main-server-strip.ts`, setup `handover-screen.ts`, dashboard `login-screen.ts`,
     `till-pass-screen.ts`, `till-station-screen.ts`, `kitchen-screen-notice.ts`,
     `diagnostics-screen.ts`, `demo-printer-screen.ts`, `dashboard-overview-screen.ts`,
     `dashboard-app.ts`, `prep-stations-screen.ts`, `model-watch.ts`; print-delivery status is polled
     twice (`apps/till/src/screens/ticket-delivery.ts`, `widgets/order-detail-dialog.ts`);
   - arrow keys: one calendar-grid helper for `day-picking.ts` and
     `staffing/src/dashboard/staffing-month.ts`; the till shell's tab keys (`till-shell.ts`
     `#onTabsKeydown`) on the same rule as `wt-tabs`. My call: tab strips wrap at the ends and grids
     stop, as the WAI-ARIA patterns do.

## The design rounds, in order

Each is decided with the owner on pictures of today and a mock-up, then built by a lane from its
decisions. Most visible, and most built-upon, first.

1. Pop-up panels and bottom sheets
2. "Loading", "nothing here" and "couldn't load, try again"
3. How dates and times read (and "N min ago")
4. Status badges and pills
5. Expand/collapse sections
6. The bar while rows are ticked
7. Search boxes and pick-several lists
8. Number, money, percentage and time-of-day entry
9. Colour pickers
10. Tabs, switch-between-options controls and top bars
11. Delete confirmations, from/to date filters, a text field per language, the printer chooser
12. Report tables
13. Features built twice: my shifts (till and dashboard), dish details (till and customer menu),
    invoice email and customer dialogs, attendance corrections, the box's plain pages

## A1795 — keeping it one of each

1. **App helpers a module needs live in a shared package.** Each round moves the helpers it touches
   out of `apps/dashboard/src/widgets/` into `@waitron/ui` or `@waitron/dashboard-kit` (A1794 moves
   `save-file.ts`).
2. **Every shared piece has a real user.** A guard lists every `wt-*` element `@waitron/ui` and
   `@waitron/ui-core` define, and the exported helpers named in it, and fails when one has no use
   outside its package, tests and the demo page. Today's unused pieces start on an allowlist that
   only shrinks: each round adopts or deletes its entries. A new shared piece therefore lands with
   its first screens moved onto it.
3. **Hand-made copies are refused outside their shared home.** As each consolidation lands, the
   same PR adds a check that refuses a new copy, in the shape of `scripts/native-form-fields.test.ts`
   (an ESLint `no-restricted-imports` or `no-restricted-syntax` rule where the copy is an import or
   an API call, so the editor and the pre-push hook catch it: builder's call). Starting set: date and
   time formatting outside the date helpers (round 3), QR libraries outside the one module (A1794),
   blob downloads outside the download helper (A1794), hand-made password toggles (A1794), `<details>`
   in screens (round 5), error-and-retry blocks (round 2). Each guard names what it misses, as
   CLAUDE.md requires.
4. **A short catalogue of shared pieces**, `docs/developers/shared-pieces.md`: one line each on what
   it is and when to use it, and a pointer to its section of `packages/ui`'s demo page, which is the
   visual catalogue (screenshots are never committed). CLAUDE.md §3 gains one rule: a screen uses the
   shared piece for anything the catalogue lists, and a new shared piece lands with its first users.
   The plan-review and convention-review briefs gain one standing question: "Does a shared piece
   already do this, and if a new one is made, which screens move onto it in this change?"
5. **A monthly duplicate sweep** by the watcher, the same four areas as the 2026-12-02 sweep
   (interaction, display, forms, containers), reporting only copies new since the last sweep.

Measures 2 and 4 land first, as one PR; 3 lands piece by piece with its rounds; 5 is the watcher's.

## Round 1 — pop-ups and sheets (A1798)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-popups-and-sheets/`: `today-*.png` are every kind as
it looked that day, with the measurements below taken from the live pages; `option-sheet-B.png` is
the approved sheet; `option-sheet-A.png` and `option-sheet-P.png` were rejected. The HTML they
were drawn from is in `html/`.

### The owner's decisions

1. **Every bottom sheet is white with its rows running edge to edge**, separated by lines (picture
   `option-sheet-B.png`, chosen over the pale grey sheet with rows in white rounded blocks). This
   replaces the "Menu sheets" grouping in `docs/developers/design-system.md`
   (`data-sheet-group`, `--wt-color-menu-sheet-ground`).
2. **Sheets are the till's only.** The dashboard, and every module's dashboard screens, keep
   anchored pop-ups at every width, phones included. The rota's phone sheet
   (`packages/staffing/src/dashboard/rota-popup.ts`, its `[sheet]` mode) goes back to a pop-up.
3. **A panel opened from a bottom bar is continuous with the bar** (owner, about #4932, relayed by
   the watcher): "these popup menus are supposed to be continuous with the lower bar and have square
   corners at the bottom and only rounded corners at the top. isn't there a standard menu design
   that you can reuse?"

### Calls stated to the owner and left unchanged (mine, not the owner's)

- **One pop-up look**: today's shared one — `--wt-radius-md` corners, `--wt-shadow-2`, a 1px
  `--wt-color-border` line, `--wt-color-surface`, no scrim. The product appearance panel
  (`apps/dashboard/src/widgets/product-appearance.ts`: 16px corners, 16px padding, 8px gap) takes it.
- **One way to place a pop-up**: `popupPlacement` (`packages/ui/src/popup-helpers.ts`). Onto it move
  `placePopover` (`packages/venue-service/src/dashboard/paint-grid-parts.ts`, used by
  `calendar-day-box.ts`, `paint-grid-add-hours.ts` and `rota-popup.ts`, whose `#anchorInView` copy
  goes too), and the hand-written placement in `product-appearance.ts`, `wt-help-tooltip.ts` and
  `wt-relative-time.ts`. One gap between a pop-up and what opened it (today 0, 4 or 8px; builder's
  call which token). `MenuPopover` (`packages/ui/src/menu-popover.ts`, the language and theme
  choosers) and `wt-row-actions` become one menu (builder's call which survives).
- **A pop-up follows what opened it when the page scrolls.** Today only the calendar day box does;
  the row menu and the combobox list stay put and drift away.
- **Focus**: a menu or list puts it on its first choice, a panel with fields on its first field; a
  help bubble or a time's tooltip leaves it where it was.
- **One sheet** for every till sheet: `apps/till/src/widgets/bottom-sheet.ts`, `wt-row-actions`'
  `bottom-sheet` menu variant and `wt-step-sheet` become one piece (builder's call which survives;
  `wt-step-sheet`'s steps with their back link are kept). It closes with a swipe down, a tap on the
  scrim or Escape; one holding unsaved changes asks first, as dialogs do. Its swipe goes through
  `packages/ui/src/gestures.ts` (the part A1794 left for this round).
- **The till's menu browser** (`apps/till/src/screens/table-menu-sheet.ts`, `menu-cover.ts`) stays a
  work surface that closes only from its Order bar, and takes the sheet's top, grab bar, shadow and
  white ground (today off-white).
- **The floor-plan editor's `wt-sheet`** is a panel inside the editor, not a sheet, and is left
  alone.

### How it looks

**A pop-up** (dashboard at every width; till above 480px where it is not a sheet): a
`--wt-color-surface` panel with `--wt-radius-md` corners on all four sides, a 1px solid
`--wt-color-border` line, `--wt-shadow-2`, no scrim behind it. It sits beside what opened it, the
gap one token, flipping to the side with room. As in `wt-row-actions`, a menu row shows the icon
before the label. Dangerous choices such as Delete use `--wt-color-danger` for text and icons. A
1px `--wt-color-border` line appears between choices and between groups in action menus.

**A sheet** (till, up to 480px; picture `option-sheet-B.png`):

- The ground is `--wt-color-surface` (white in light, the dark surface in dark), top corners
  `--wt-radius-lg`, bottom corners square, flush with the bottom of the screen and its safe area.
- A grab bar is centred at the top: 40 × 5px, fully rounded, `--wt-color-border`, `--wt-space-3`
  from the top edge.
- A heading, when there is one, sits under the grab bar, start-aligned: small, uppercase, letter-spaced,
  `--wt-color-text-muted`, as `data-sheet-heading` draws it today.
- Rows run the full width of the sheet, with no rounded block around them: each at least
  `--wt-tap-min` tall, the label at the start in the body size, a chevron (`›`, `--wt-color-text-muted`)
  at the end when the row opens a further step, an icon before the label only where the menu already
  has one. A 1px `--wt-color-border` line under every row, the last included.
- A sheet holding a message and buttons (picture: "Check the discount") puts its title, text and
  full-width buttons straight on the white ground with `--wt-space-4` side padding: no card around
  them.
- Behind it, `--wt-color-scrim`. Its shadow is the upward `--wt-menu-sheet-shadow`.
- Opened from a bottom bar, the panel joins the bar: rounded top corners, square bottom corners, no
  gap (decision 3). Above 480px the till's existing wide panel stays (420px, above its trigger, as
  design-system.md says), drawn on the same white ground with rows edge to edge.

### Building it (builder's call, within the above)

- `docs/developers/design-system.md`'s "Menu sheets" is rewritten for the white sheet;
  `DESIGN.md`'s shadow and scrim lines checked against what lands.
- The pieces this round adopts or removes come off A1795's unused-piece allowlist
  (`wt-step-sheet`), and its measure-3 guard for this round refuses pop-up placement written outside
  `popup-helpers.ts` (shape: builder's call).
- Each pull request shows each changed pop-up and sheet open, light and dark, at 390px for the till
  and at desktop width for the dashboard, beside `option-sheet-B.png` or the matching `today-*.png`.

### Where the owner's answers are recorded

The owner answered in the Claude Code session `waitron-95` on 2026-12-02, through the question picker.
Each question below is quoted as the owner saw it, then the answer the owner picked, verbatim.

- Question: "Round 1, question 1 of 2: what should every bottom sheet look like? The two pictures just above show both on the same two sheets: the till's Bill ⋮ menu (a list of choices) and "Check the discount" (a message with buttons). A: a pale grey sheet with its rows and content in white rounded blocks. This is the till's menu sheet today, written into the design rules, so the till's menus wouldn't change. B: a white sheet with rows running edge to edge, separated by lines. This is what the step sheet and the discount sheet look like today; it's lighter, and the till's menus would change."
  Answer: **"B: white, edge to edge"**
- Question: "Round 1, question 2 of 2: on a phone, should menus and choice panels become bottom sheets everywhere? […] A: on any screen up to 480px wide, in the till and the dashboard, every menu and choice panel (row menus, colour choice, calendar day box, hours painter, rota slot) rises as a sheet. A help bubble stays a small pop-up. B: keep pop-ups on the dashboard even on a phone. Only the till uses sheets, and the rota's phone sheet goes back to being a pop-up."
  Answer: **"B: pop-ups on the dashboard"**
- Decision 3 is the owner's own words, quoted above, given in another session about #4932 and relayed by the watcher.
- The "calls stated to the owner" were listed in the message just before question 1, as my calls the owner could change; the owner answered the questions without changing them.

## Round 2 — loading, couldn't load, nothing here (A1799)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-load-empty-error/`: `today-*.png` are the states as
they looked that day (slow and failed loads faked in the browser), with measurements taken from the
live pages; `option-L.png`, `option-F.png` and `option-E.png` each show the two choices put to the
owner, the approved one first (A) in every picture. The HTML is in `html/`.

### The owner's decisions

1. **While a page loads, grey shapes stand where its content will be, on every app** (option A of
   `option-L.png`, chosen over a grey "Loading …" line with a spinner). This is the till's first
   read, taken to the dashboard and every module screen, timer and "still waiting" notice included.
2. **A failed load is a pale red notice box** with a warning sign, the message and **Try again**
   inside it at its end (option A of `option-F.png`, as Floor plans draws it today), chosen over a
   red line with a button under it. It matches the till's failure notice.
3. **"Nothing here" is a grey sentence centred in the list's own frame, with room around it**
   (option A of `option-E.png`, as `wt-data-table` draws it today), chosen over a start-aligned
   sentence like a first row. The till's "Basket is empty", "No open orders" and "No products
   match" take it too.

### Calls stated to the owner and left unchanged (mine)

- One shared piece each for loading, couldn't load and nothing here, in `@waitron/ui`, used by the
  till, the dashboard and every module. The till's first-read timer and notice
  (`apps/till/src/widgets/first-read-notice.ts`, its timer in the till screens) move into it. The
  `tableMessage` helper in `wt-data-table` becomes the empty piece or gives way to it.
- The button always says **Try again** (today also "Retry" and "Try now"); the message names what
  failed: "`[thing]` could not be loaded." `wt-data-table`'s own failure message gains the button.
- The till's failure notice says "Can't reach the box … Check this phone is on the venue's WiFi"
  even when the box answered with an error (seen with a 500). It keeps that wording only when the box
  cannot be reached, and otherwise says what could not be loaded.
- Every loading and empty sentence is one colour and size (today dark or grey, 12px or 14px).
- An empty list does not repeat an Add button its page already shows (Units shows "Add unit"
  twice today).
- The till keeps its timing: nothing for the first 0.3s, shapes after it, the "still waiting" notice
  after 5s. A failure shows at once.
- A module screen keeps its page heading when its load fails (Venue operations loses it today).

### How it looks

**Loading** (`option-L.png`, A): the page heading, description and controls that need no data stay
in place. Where the content will be, use `wt-placeholder` shapes with `--wt-radius-md` corners.
They use the default border colour, stay still and stay out of screen reader announcements.
A list or table gets a few row-shaped bars of varying width inside its own frame. A card of fields
gets field-shaped bars, and the till can keep its own Floor and order shapes. Nothing shows for the first 0.3s. After 5s the "Still waiting for the
box…" notice appears over the shapes as the till draws it today: light blue
(`--wt-color-surface-lifted`) ground, grey text, the spinner at its start, `role="status"`.

**Couldn't load** (`option-F.png`, A): a box where the content would be, full width of the content
column: a `--wt-color-notice-danger-tint` ground and a 1px `--wt-color-danger-pulse-dim` line,
`--wt-radius-lg` corners, `--wt-space-3` × `--wt-space-4` padding, as Floor plans' `.read-notice`
draws it today (`packages/venue-service/src/dashboard/floor-plans-screen.ts`; the till's failure
notice uses `--wt-color-tab-danger-tint`, which one survives is the builder's call). At its start the
warning-triangle icon in `--wt-color-danger`; then the message in `--wt-color-text` body size; at its
end a secondary **Try again** button. The message has `role="alert"`, with the button outside the
announcement. On the till the same box floats over the
loading area as the first-read notice does today, with the till's own icon for a box it cannot reach.

**Nothing here** (`option-E.png`, A): one sentence in `--wt-color-text-muted`, body size, centred
across the list's own frame, `--wt-space-6` above and below it, `role="status"`. No icon and no
border of its own: the frame is the list's or table's. A page whose Add button is visible adds no
button here.

### Building it (builder's call, within the above)

- Starting lists from the 2026-12-02 sweep, not complete: about 42 files write their own error and
  retry block (e.g. `apps/dashboard/src/screens/venue-privacy-panel.ts`, `appearance-screen.ts`,
  `modifiers-screen.ts`, `set-menus-screen.ts`, `email-settings-panel.ts`,
  `department-receipt-editor.ts`, `widgets/menu-patch-dialog.ts`, `menu-online-preview.ts`); about
  20 their own "Loading…" line (`menus.loading`, `myschedule.loading`, `zone_repair.loading`,
  `apps/till/src/screens/till-schedule-screen.ts`); about 90 their own empty line, 20 with their own
  `.empty {}` rule (e.g. `till-pass-screen.ts`, `station-queue.ts`, `basket.ts`, `menu-browser.ts`,
  `floor-zone-menu.ts`). `apps/dashboard/src/screens/products-list-load-feedback.ts` serves one
  screen and folds in.
- A1795's measure-3 guard for this round refuses a new hand-written error-and-retry block outside
  the shared piece (shape: builder's call).
- `docs/developers/design-system.md`'s "Loading placeholders" is rewritten for every app.
- Each pull request shows each changed screen loading, failed and empty, light and dark, beside the
  matching `option-*.png`.

### Where the owner's answers are recorded

The owner answered in the Claude Code session `waitron-95` on 2026-12-02, through the question picker.
Each question below is quoted as the owner saw it, then the answer the owner picked, verbatim.

- Question: "Round 2, question 1 of 3: how should a dashboard page look while it loads? […] A: grey shapes stand where the list will be, as the till already does. After 5 seconds the till's "still waiting" notice appears over them. […] B: one quiet grey line with a small spinner, "Loading menus…", under the heading."
  Answer: **"A: grey shapes (Recommended)"**
- Question: "Round 2, question 2 of 3: how should "couldn't load" look? […] A: a pale red box with a warning sign, the message, and Try again inside it at the end. Floor plans looks like this today, and so does the till's failure notice. B: a red line of text with a Try again button under it."
  Answer: **"A: notice box (Recommended)"**
- Question: "Round 2, question 3 of 3: how should "nothing here" look? […] A: a grey sentence centred in the list's frame, with room around it, as the tables do today […]. B: a grey sentence at the start of the list's frame, like a first row […]. Either way it's the same grey and the same text size everywhere, and the till's "Basket is empty", "No open orders" and "No products match" take the same look."
  Answer: **"A: centred (Recommended)"**
- The calls were listed in the message just before question 1, as my calls the owner could change; the owner answered without changing them.

## Round 3 — how dates and times read (A1801)

Decided with the owner on 2026-12-02, in words rather than pictures.

### The owner's decisions

1. **A date with a time reads "Today 13:09", "Yesterday 23:59", "3 Nov 13:09", and "3 Nov 2025
   13:09" in another year** (Spanish "Hoy 13:09", "Ayer 23:59", "3 nov 13:09"), on every app: the
   dashboard's `formatRecentMinute` (`apps/dashboard/src/date-utils.ts`) today. Chosen over always
   "2 Dec 2026, 13:09" and over always "02/12/2026 13:09".
2. **How long ago always says "ago"**: "12 min ago", "Ready 12 min ago", "Fired 12 min ago", "Last
   contact 12 min ago"; Spanish "hace 12 min", "Listo hace 12 min", "Marchado hace 12 min". Past an
   hour, "1 h 15 min ago" ("hace 1 h 15 min"), never "75 min". Chosen over the short "Fired 12 min".

**Printers, 2026-12-07.** The Printers page uses the shared time display with the exact date
and time available on demand. See [the Printers page decisions](2026-12-01-printers-page-design.md#print-agents-p5).

**Floor map exception, 2026-12-04.** The option put to the owner was “Land it, with the short
‘9′’ (and ‘75′’ past an hour) kept only in the map's tight spots (Recommended).” The owner answered
**“Short form on map (Recommended)”** at 12:59. The full localized age stays in the table's accessible
name and anywhere else the age is shown. The question and answer are in the campaign desk record
`waitron-campaign-shared/desk/done/20261204-0530-i-a1801-pr4-floor-age-labels.md`.

### Calls stated to the owner and left unchanged (mine)

- Always the 24-hour clock, whatever the browser's language or region.
- Seconds only where a person watches a live wait (a card payment's countdown, "1:05") or reads the
  diagnostics log.
- A percentage follows the language through one shared helper: "10%" in English, "10 %" in Spanish
  (`apps/till/src/widgets/adjustment-dialog.ts` joins "%" by hand today).
- A date without a time takes the same shape: "3 Nov", "3 Nov 2025"; calendar and business-day
  helpers in `packages/dashboard-kit/src/date-format.ts` that already add a weekday keep it (builder's
  call to fold them into one module).

### Where the owner's answers are recorded

The owner answered in the Claude Code session `waitron-95` on 2026-12-02, through the question picker.
Each question below is quoted as the owner saw it, then the answer the owner picked, verbatim.

- Question: "Round 3, question 1 of 2: how should a date with a time read, in lists, history and details on every app? A: near dates say the day in words: "Today 13:09", "Yesterday 23:59", "3 Nov 13:09", and "3 Nov 2025 13:09" in another year. In Spanish: "Hoy 13:09", "Ayer 23:59", "3 nov 13:09". This is the dashboard's history today. B: always the full date: "2 Dec 2026, 13:09", as setup does today. C: always numeric: "02/12/2026 13:09", as the till does today."
  Answer: **"A: Today / Yesterday / 3 Nov (Recommended)"**
- Question: "Round 3, question 2 of 2: how should "how long ago" read? Past an hour it becomes "1 h 15 min" either way, instead of today's "75 min". A: short, with no "ago": "12 min", "Ready 12 min", "Fired 12 min", "Last contact 12 min". […] B: always with "ago": "12 min ago", "Ready 12 min ago", "Fired 12 min ago", "Last contact 12 min ago". Spanish: "hace 12 min", "Listo hace 12 min". A card payment's live countdown keeps minutes and seconds ("1:05") either way."
  Answer: **"B: "Fired 12 min ago""**
- The calls (24-hour clock, seconds, percentages) were listed in the message just before question 1, as my calls the owner could change; the owner answered without changing them.

### Building it (builder's call, within the above)

- One date-and-time module, reachable by the till, the dashboard, setup and every module (so in a
  shared package, not `apps/dashboard`), and one "how long ago" helper. It replaces the till's
  `clockDateTime` (`apps/till/src/i18n/t.ts`), setup's `localTime` (`apps/setup/src/i18n/t.ts`),
  `formatIsoMinute` (`packages/dashboard-kit/src/date-format.ts`) where it shows a moment to a
  person, and about 35 inline calls; starting list from the 2026-12-02 sweep, not complete:
  `backup-screen.ts`, `stream-settings-panel.ts`, `cloud-services-screen.ts`, `diagnostics-screen.ts`
  (seconds kept), `widgets/backup-settings-evidence.ts`, `demo-printer-screen.ts` (passes no locale),
  `widgets/alert-format.ts`, `widgets/order-detail-dialog.ts`, `menu-publications.ts`,
  `drawer-close-history.ts`, `backup-audit.ts`, `apps/till/src/widgets/bill-payments-list.ts`,
  `department-transfers.ts`, `attendance-history.ts`, `till-refund-acknowledgment.ts`,
  `packages/media/src/dashboard/image-library.ts`.
- Both clock-check screens show the full date and year, for example "2 Dec 2026 13:09". That
  keeps both dates visible when the clock being checked would give a misleading "Today".
- Setup uses the full date and year inside sentences that name a deadline, clock reading or saved
  event. The till’s refund acknowledgment shows the full date in UTC. Standalone history and copy
  activity labels still use Today and Yesterday.
- "How long ago": the till's copies of `Math.floor((now - since) / 60_000)` (`widgets/fired-ago.ts`,
  `station-queue.ts`, `counter-waiting.ts`, `pass-board.ts`, `sent-row.ts`, `state/floor-look.ts`,
  `state/floor-jobs.ts`, `state/table-signals.ts`, `state/release-reminder.ts`,
  `till-clock-in-screen.ts`), `main-server-strip.ts`'s seconds-then-minutes, `wt-relative-time` and
  `packages/shared/src/duration-format.ts` come onto it; the strings `clock.elapsed_minutes`,
  `counter.floor_minutes`, `station.stale_ago`, `floor.ready_bar_waited`, `table.row_ready_ago`,
  `table.group_fired_ago`, `server.last_contact_minutes` are reworded in English and Spanish. A
  label the till shows where space is tight (a floor table's chip) is checked at 390px with the
  longer wording.
- From 24 hours, ordinary ages keep the whole-day wording, for example "3 days ago".
- A1795's measure-3 guard for this round refuses `toLocaleString`, `toLocaleDateString`,
  `toLocaleTimeString` and `Intl.DateTimeFormat` outside the date module, for moments shown to a
  person (the guard names what it misses).

## Round 4 — status badges (A1802)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-badges/`: `today-*.png` are seventeen badges as
drawn that day, measured from the live pages; `option-pills-A.png` is the approved look, `-B` and
`-C` the rejected ones; the HTML is in `html/`.

### The owner's decision

**Every status badge is a soft tint with text in its meaning's colour and no border**
(`option-pills-A.png`), chosen over solid colour with white text (as the till's My hours today) and
over white with a coloured outline (as `wt-lozenge`'s "Note required" today).

### Where the owner's answer is recorded

The owner answered in the Claude Code session `waitron-95` on 2026-12-02, through the question picker.

- Question: "Round 4, question 1 of 1: which look should every status badge take? The three pictures
  just above show the same seven badges from today's screens (My hours, Appearance, Cancel reasons,
  Rota, Find a bill) each way. A: soft tinted background with text in the meaning's colour and no
  border. Calm, but the colour still reads. B: solid colour with white text, as the till's My hours
  does today. The strongest, and it catches the eye in every row. C: white inside with an outline in
  the meaning's colour, as \"Note required\" does today. The lightest, and colour shows only in the
  outline and text."
  Answer: **"A: soft tint (Recommended)"**
- The calls below were listed in the message just before the question, as my calls the owner could
  change; the owner answered without changing them.

### Calls stated to the owner and left unchanged (mine)

- One shared badge with five meanings: neutral (grey), current or in use (blue), going well
  (green), needs a look (amber), failed or money back (red). The meaning comes from what the badge
  says, never from the screen it is on.
- Count badges (`wt-count-badge`: the bell's "2", a menu tile's count, the More button's count) are a
  different piece and stay as they are.
- The till floor card's "3 to serve" badge is white on a white card today, so invisible; it is fixed
  here.
- Plain-text details stay text: the Orders screen's marks ("Credited in part") and the menu list's
  "Published · 2 h ago".
- Pill-shaped buttons are not badges: Find a bill's filter chips and the till's course "sends now ⇄"
  go to round 10.

### How it looks

A badge (`option-pills-A.png`): inline, fully rounded (`--wt-radius-full`), `--wt-font-size-sm` text
at weight 600, `--wt-space-1` above and below and `--wt-space-2` to `--wt-space-3` at the sides
(builder's call within those), no border, no icon, never wrapping. Per meaning, ground and text:

- neutral: a light grey tint, `--wt-color-text` (no token for the tint today: builder adds one);
- current or in use: `--wt-color-surface-lifted`, text a dark primary that passes contrast on it;
- going well: `--wt-color-tab-ready-tint`, `--wt-color-success`;
- needs a look: `--wt-color-notice-warning-tint`, `--wt-color-warning`;
- failed or money back: `--wt-color-notice-danger-tint`, `--wt-color-danger`.

Every pair passes the repository's contrast rules in light and dark (builder adds dark values where a
tint has none); the tokens named here are a starting point, not a promise that each pair passes.

### Building it (builder's call, within the above)

- `wt-lozenge` becomes the badge (or is replaced by it) and takes the five meanings.
- Starting list from the 2026-12-02 sweep, not complete: `apps/till/src/screens/till-hours-screen.ts`
  `.pill`, `till-floor-screen.ts` `.badge` (the floor card's "Reserved 20:30" and "3 to serve"),
  `find-bill-row.ts` `.tag`, `apps/dashboard/src/widgets/purchase-list.ts` `.badge`, `theme-advanced.ts`
  and `theme-text.ts` `.tag`, the Appearance "Built in", "In use" and "Shows on" marks,
  `apps/setup/src/mode-pill.ts`, the rota's "Draft" (`packages/staffing`),
  `packages/adjustments/src/dashboard/reason-tables.ts` and `apps/dashboard/src/widgets/option-list-form.ts`
  (already `wt-lozenge`). The till's allergen chips on sent dishes were not seen; if they are status
  badges they take it, if they are a different thing the builder says why.
- `docs/developers/design-system.md` gains the badge, its five meanings and when to use each; A1795's
  measure-3 guard for this round refuses a new `.pill`, `.badge` or `.tag` style outside the shared
  piece (shape: builder's call).
- Each pull request shows each changed badge, light and dark, beside `option-pills-A.png`.

## Round 5 — expand/collapse sections (A1803)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-disclosures/`: `today-*.png` are thirty pictures of
sections as drawn that day, closed and open; `option-disclosure-A.png` is the approved placement,
`-B` and `-C` the rejected ones; `option-marker-chevron.png` is the approved arrow and
`option-marker-triangle.png` the rejected one; the HTML is in `html/`.

### The owner's decisions

- **Every expand/collapse section puts its arrow at the far end of the heading row, pointing down
  while closed and up while open** (`option-disclosure-A.png`). Rejected: the arrow just after the
  heading (as `wt-disclosure` draws it today) and the arrow before the heading, pointing right and
  turning down (as the browser's own triangle).
- **The arrow is the thin chevron, not a solid triangle** (`option-marker-chevron.png`). The owner
  asked this alongside the first answer; the follow-up question settled it.

### Where the owner's answers are recorded

The owner answered in the Claude Code session `b7e6199b-9119-4edb-ad51-1b75548ee91b` (VS Code) on
2026-12-02, through the question picker.

- Question: "Round 5, question 1 of 1: where should the open/close arrow sit on every
  expand/collapse section? The three pictures just above show the same sections (Add a printer,
  Drawer close history, Appearance, the passkey QR code, and the till's set menu, \"7 tables free\"
  and Settings) each way. A: at the far end of the row, turning to point up when open. It sits in
  one column down the page, and the till's Settings and the dashboard's left-hand menu already do
  this. B: just after the heading, as the shared piece does today. The arrow moves with the
  heading's length. C: before the heading, pointing right and turning down when open, like the
  browser's triangle. The heading and its contents move in to make room."
  Answer, typed in the free-text field: **"far end, also should we use chevrons or triangles"**
- Question: "Round 5, follow-up to question 1: with the arrow at the far end, should it be a thin
  chevron or a solid triangle? The two pictures just above show the same sections each way.
  Chevron: the same thin arrow Waitron uses on dropdown fields, the dashboard's left-hand menu and
  the till's Back. Triangle: the browser's own solid marker; heavier, but small, and the only
  triangle in the app."
  Answer: **"Thin chevron (Recommended)"**
- The calls below were listed in the message just before the first question, as my calls the owner
  could change; the owner answered without changing them.

### Calls stated to the owner and left unchanged (mine)

- The whole heading row opens and closes the section, and lights up under the pointer. Today some
  open only from the small marker, and only two react to the pointer.
- One arrow drawing everywhere; the browser's black triangle goes. The arrow turns and the section
  slides open, without movement for people who switched animations off.
- A closed section may show a one-line summary under its heading ("None set by hand"), as
  `wt-disclosure` already does.
- The dashboard's left-hand menu groups (navigation) keep their arrow at the far end whatever was
  picked. A product row with variants in the Products table keeps its arrow at the row's start,
  because the row's end holds the switch and the ⋮ menu; it uses the same chevron drawing.
- Not this piece, left as they are: counter orders that grow when tapped, and the till's notice
  strip with its "+2".
- Check card payments' "SumUp comparison" button, which opens a panel today, becomes this piece.

### How it looks

A section (`option-disclosure-A.png`): a heading row at least `--wt-tap-min` high, heading text at
`--wt-font-weight-bold` in `--wt-color-text`, the chevron (`wt-icon` `chevron-down`, at
`--wt-font-size-sm` or a little larger, `--wt-color-text-muted`) at the row's inline end. The arrow
points down while closed and turns 180° to point up while open; the body slides open over
`--wt-duration-disclosure`; neither moves under `prefers-reduced-motion`. The whole row is one
button: under the pointer or with keyboard focus its ground turns a faint tint
(`--wt-color-surface-raised`, the data table's row hover, is the starting point; builder's call),
with the usual focus ring. A closed section's summary line sits under the heading in
`--wt-color-text-muted` at `--wt-font-size-sm`. Sections in a list are divided by a
`--wt-color-border` rule. On the till the heading takes the till's row text size, so "7 tables free"
and Settings read as they do today.

### Building it (builder's call, within the above)

- `packages/ui/src/components/wt-disclosure.ts` moves its chevron from just after the heading to the
  row's end and gains the row hover; every section below uses it (or a till twin built on it, if a
  till row needs it; builder says why).
- Starting list from the 2026-12-02 sweep, not complete. Native `<details>`:
  `apps/dashboard/src/screens/printers-screen.ts` (Check a known address),
  `apps/dashboard/src/widgets/drawer-close-history.ts`, `apps/dashboard/src/screens/venue-details-panel.ts`
  (times in UTC), `apps/dashboard/src/screens/profile-screen.ts` (Can't scan the QR code?),
  `apps/setup/src/screens/handover-screen.ts`, `apps/setup/src/certificate-export-help.ts`,
  `apps/till/src/widgets/floor-bar.ts`, `apps/till/src/screens/floor-job-list.ts` (N tables free),
  `apps/till/src/widgets/set-menu-bill-view.ts`, `apps/till/src/widgets/till-shell.ts` (More menu's
  Settings and Testing). Hand-made toggles: `apps/dashboard/src/screens/payments-screen.ts` (SumUp
  comparison); check `packages/venue-service/src/dashboard/special-day-details.ts` and
  `apps/till/src/widgets/held-orders.ts`. The box's string-rendered pages
  (`apps/server/src/connection-bootstrap-page.ts`, `apps/server/src/trust-page.ts`) cannot load the
  component; they take the same look in their own styles or the builder says why not.
- The Products table's variant expander (`packages/ui/src/components/wt-data-table.ts`) and the
  sidebar groups (`apps/dashboard/src/sidebar-heading-styles.ts`) switch to the same chevron drawing
  if they draw another.
- `docs/developers/design-system.md` gains the section piece and when to use it; A1795's measure-3
  guard for this round refuses a new `<details>` outside the shared piece and the box's
  string-rendered pages (shape: builder's call).
- Each pull request shows each changed section, closed and open, light and dark, beside
  `option-disclosure-A.png`.

## Round 6 — the bar while rows are ticked (A1804)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-selection-bar/`: `today-*.png` are seven pictures of
ticked rows as drawn that day; `option-selection-A.png` is the approved look, `-B` and `-C` the
rejected ones; the HTML is in `html/`.

### The owner's decision

**While rows are ticked, the dashboard shows a dark bar over the table — the count, the actions and
Cancel — the same look as the till's approved selecting header** (`option-selection-A.png`). Chosen
over a dark bar floating at the bottom of the window with a ✕, and over a light blue bar over the
table.

### Where the owner's answer is recorded

The owner answered in the Claude Code session `b7e6199b-9119-4edb-ad51-1b75548ee91b` (VS Code) on
2026-12-02, through the question picker.

- Question: "Round 6, question 1 of 1: which bar should the dashboard show while rows are ticked?
  The three pictures just above show Products with two rows ticked, desktop and phone. A: a dark bar
  over the table, the same look as the till's approved \"2 selected\" bar, so the two apps match. B:
  a dark bar floating at the bottom of the window, always in view, wherever you are in the list. C: a
  light blue bar over the table, gentler, tinted like the ticked rows."
  Answer: **"A: dark, over the table (Recommended)"**
- The calls below were listed in the message just before the question, as my calls the owner could
  change; the owner answered without changing them.

### Calls stated to the owner and left unchanged (mine)

- The till is not reopened: lane N's 9d builds the frames the owner approved in the till redesign
  (`af` 3's dark "N selected" header with Cancel at the top; `bi` 1's foot with the bin, Move and
  "Send these"). This round brings the dashboard to the same header look.
- Every dashboard list with tick boxes and actions for the ticked rows uses this one bar: Products,
  Menus' Structure, the Units screen's "Products sold in …" pop-up, and any other found.
- The bar always says how many are ticked and has one way out, named Cancel (today "Done" on
  Products and Menus, "Cancel selection" on Units). Escape does the same.
- Delete, and anything else that destroys, is red and comes last among the actions.
- On a phone, the count and Cancel sit on the first line and the actions on the second; the first
  one or two actions show and the rest go under ⋮.
- The bar sticks to the top of the window while a long list scrolls (today the buttons scroll away).
- The Units pop-up's "Move selected to… [list] Move" becomes one "Move to…" button that asks where,
  as Products does.

### How it looks

The bar (`option-selection-A.png`) is `wt-selecting-header`'s look: ground `--wt-color-text`, text
`--wt-color-surface`, "N selected" at `--wt-font-size-lg` bold in a `role="status"` region, Cancel at
the inline end outlined in the text's colour. The dashboard's version adds the actions between the
count and Cancel: buttons outlined in a light line on the dark ground with `--wt-color-surface` text;
a destroying action filled `--wt-color-danger` with `--wt-color-surface` text. Rounded
(`--wt-radius-md` or the table's own radius), `--wt-space-3` below it before the table, and sticky at
the top of the scrolling area. It replaces today's plain row of buttons in the same place; the
toolbar above (filter, search, List/Tree) stays. In forced colours it follows the header's existing
rule. Light and dark both pass the repository's contrast rules (builder's check: `--wt-color-text`
as a ground in dark mode is light, so the pair inverts).

> _27 December 2026 (D780):_ this look, the dark bar decided above and the two lines on a phone are
> replaced. In `wt-selecting-header`, Cancel is now at the left, before the
> count, and on the dashboard a destructive action is at the right edge (owner, 25 December 2026,
> 22:43). The bar is one line in the pale colour of a ticked row, with white buttons, a destructive one
> outlined in red, and what does not fit goes under More actions (owner, 26 December 2026, 23:02).

### Building it (builder's call, within the above)

- `packages/ui/src/components/wt-selecting-header.ts` (built for the till by lane N's 9d-1, #4890)
  gains an actions slot and the phone wrap, or the dashboard bar is a twin built on it; builder says
  which. Build after #4890 lands, so both apps share one piece.
- Starting list from the 2026-12-02 sweep, not complete: `apps/dashboard/src/widgets/product-list-toolbar.ts`
  (Products), `apps/dashboard/src/screens/menus-screen.ts` (Structure), `apps/dashboard/src/screens/units-screen.ts`
  (Products sold in … pop-up). Pick-several pickers that only count ("3 selected" in
  `section-add-products.ts`, `home-shortcut-picker.ts`, staffing's places) are round 7's, not this bar.
- `docs/developers/design-system.md` gains the bar and when it shows; A1795's measure-3 guard for this
  round refuses a new hand-made "{count} selected" action row outside the shared piece (shape:
  builder's call).
- Each pull request shows each changed screen with rows ticked, desktop and phone, light and dark,
  beside `option-selection-A.png`.

## Round 7 — search boxes and pick-several lists (A1806)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-search-and-pick/`: `today-*.png` are forty-seven
pictures of search boxes and pick-several fields as drawn that day; `option-search-A.png` is the
approved search box, `-B` and `-C` the rejected ones; `option-pick-A.png` is the approved closed
pick-several field, `-B` and `-C` the rejected ones; the HTML is in `html/`.

### The owner's decisions

- **Every search box is a white outlined box with a magnifying glass at its start, a hint inside
  it and ✕ to clear** (`option-search-A.png`) — the till's and the menu preview's look today.
  Rejected: the dashboard's grey form-field box with the same magnifying glass, hint and ✕; and the
  grey box with a small label above what is typed (Staff and Orders today).
- **A closed pick-several field shows the picked names in one line, "Manager, Staff"; names that
  do not fit become "+1", "+2"** (`option-pick-A.png`). The field stays one line; the picks are
  changed by opening it. Rejected: each name as a tag with ✕ inside a field that grows, and the
  count ("2 selected") shown today.

### Where the owner's answers are recorded

The owner answered in the Claude Code session `d3ec538a-c295-49d9-b289-8235645c018f` (VS Code) on
2026-12-02, through the question picker.

- Question: "Round 7, question 1 of 2: which look should every search box take? The three pictures
  just above show Products (typed), Users (empty) and the till's menu search each way. A: a white box
  with a magnifying glass, the hint inside and ✕ to clear. The till and the menu preview already look
  like this, and it reads as \"search\", not as a form field to fill in. B: the grey box every
  dashboard form field uses, with the magnifying glass, hint and ✕. It is the look of most dashboard
  search boxes today. C: the grey form-field box with a small label above what you type, as Staff and
  Orders do today. It is taller, and the label repeats what the hint would say."
  Answer: **"A: white with magnifier (Recommended)"**
- Question: "Round 7, question 2 of 2: once several things are picked and the list is closed, what
  should the field show? The three pictures just above show a person's access roles and a staffing
  role's Places and People each way. A: the names in one line, as \"Manager, Staff\"; what doesn't
  fit becomes \"+1\". The field stays one line like every other field, and you open it to change the
  picks. B: each name as a small tag with ✕ to take it out without opening the list; the field grows
  taller as more are picked. C: a count, \"2 selected\", as today, so you have to open it to see
  which."
  Answer: **"A: names in a line, +N (Recommended)"**
- The calls below were listed in the messages just before each question, as my calls the owner
  could change; the owner answered without changing them. One was corrected after the answers, and
  the correction was told to the owner: see the last call.

### Calls stated to the owner and left unchanged (mine)

- One search box on every app: dashboard, till, customer menu, setup.
- The hint says what is searched ("Search products", "Search the log"); ✕ clears as soon as
  something is typed (the log search and Orders have none today); Escape clears too.
- Results narrow as you type; when nothing matches, the list says so in round 2's "nothing here"
  look.
- Search ignores accents (already A1794's).
- The Routes grid keeps its yellow highlight on matched words and its "3 matches" line, since its
  matches are scattered through a grid; no other list gains either.
- On/off pill buttons that pick several (a product's allergens and diets, the till's diet filter)
  are round 10's, with the other switch-between-options controls.
- The open pick-several list stays as today: tick boxes, a search line at its top when the list is
  long, group headings ("Departments", "Prep stations").
- The person editor's boxes with Remove buttons under Access roles go; the field shows the names.
- "Add products" to a menu section keeps its full tick list, because picking is that pop-up's whole
  job: one shared tick list (search, "Select all listed", ticks, the count at the foot), and the
  other hand-made tick lists move onto it.
- Correction, told to the owner after the second answer: the message before question 2 also named
  the venue languages panel and the allergen "contains" list as hand-made copies to remove. Checked
  afterwards: the venue languages panel is a list of language rows, each with its own notes and a
  Remove or Undo, not a pick-several field, so it stays. `dashboard-allergen-picker`
  (`apps/dashboard/src/widgets/allergen-picker.ts`) is used by no screen — only its own tests, and
  `product-editor.test.ts:643` asserts it is absent — so it is deleted, not moved.

### How it looks

The search box (`option-search-A.png`) uses `wt-input variant="outlined" type="search"`.
It draws a `--wt-color-field-line` border at rest, on `--wt-color-surface`, and stands
`--wt-tap-min` high. The magnifying glass takes `--wt-color-text-muted` at rest and
`--wt-color-text` on focus. The hint names what you can search and gives the field its accessible
name. The hint and typed text start at 16 px at the default scale. Once you type, ✕ clears
the field. Focus shows the usual focus ring.

The closed pick-several field (`option-pick-A.png`): the shared dropdown's usual grey field and
label; the value line lists the picked names in the list's own order, joined by the language's list
separator ("Manager, Staff"), on one line. Names that do not fit are cut at a whole name and counted
as "+N" in `--wt-color-text-muted`; never cut mid-word. The accessible name reads every picked name.
Nothing picked shows the field's placeholder, as today.

### Building it (builder's call, within the above)

- Search boxes use the shared outlined search in `wt-input`. The screens identified in the
  2026-12-02 pictures and the first search include
  `apps/dashboard/src/dashboard-app.ts` (the left-hand menu's page search),
  `apps/dashboard/src/widgets/product-list-toolbar.ts`, `packages/ui/src/components/wt-data-table.ts`
  (its own `searchable` box, used by Set menus, Devices, Printers, Modifiers, Units, Alerts and
  others), `apps/dashboard/src/screens/staff-screen.ts`, `apps/dashboard/src/screens/orders-screen.ts`,
  `apps/dashboard/src/screens/diagnostics-screen.ts`, `apps/dashboard/src/screens/menus-screen.ts`,
  `apps/dashboard/src/widgets/menu-patch-dialog.ts`, `apps/dashboard/src/widgets/section-add-products.ts`,
  `packages/venue-service/src/dashboard/routing-grid.ts`, `packages/adjustments/src/dashboard/reasons-screen.ts`,
  `apps/till/src/screens/till-find-bill-screen.ts`, `apps/customer-menu/src/customer-menu-page.ts`.
  The wt-combobox's own search line inside its open list stays as it is.
- Pick-several. `packages/ui/src/components/wt-combobox.ts`'s `selectedText` (multiple choice)
  gives names and "+N" in place of `countLabel`; every `multiple` combobox gains it at once (users
  today include `person-edit.ts`, `person-form.ts`, `home-shortcut-picker.ts`, `staff-screen.ts`,
  `staffing/src/dashboard/staff-role-dialog.ts`, `venue-service`'s `station-editor.ts`,
  `period-dialog.ts` and `routing-cell-editor.ts`, `floor-plan-table-panel.ts`,
  `floor-plan-add-joined-table.ts`, `printer-edit-form.ts`, `apps/till/src/widgets/split-joined-dialog.ts`,
  `customer-menu-page.ts`). `countLabel` goes if nothing else needs it. `person-edit.ts`'s Remove
  boxes go. Delete `apps/dashboard/src/widgets/allergen-picker.ts` and what only it uses.
- The tick list. `apps/dashboard/src/widgets/section-add-products.ts`'s list becomes one shared
  piece in `@waitron/ui`; check `add-to-menus.ts`, `set-menu-dish-choices.ts`, `menu-patch-review.ts`,
  `equipment-profile-picker.ts` and `live-declarations-dialog.ts` and move each that is the same
  thing onto it (builder says which are not, and why).
- `docs/developers/design-system.md` gains the search box, the closed pick-several field and the
  tick list; A1795's measure-3 guard for this round refuses a `type="search"` field outside the one
  search box (shape: builder's call).
- Each pull request shows each changed screen, empty and typed (or closed and open), light and dark,
  beside `option-search-A.png` or `option-pick-A.png`.

## Round 8 — number, money, percentage and time-of-day entry (A1807)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-number-entry/`: `01-…` to `84-…` and `today-60…66`
are fields as drawn that day (at rest, typed, and with a wrong value), described in `notes.md` there;
`option-money-A/B/C.png`, `option-counts-A/B.png`, `option-time-A/B.png` and
`option-keypad-A/B/C.png` are the options shown; the HTML is in `html/`.

### What the pictures showed

Money had four looks (the full-size price field, the compact one in table rows, the till's keypad
entry, and a plain box with no € sign in the till's Pay dialog); percentages three (% after the
number, no % at all with "(%)" in the label, and the till's plain discount box); whole numbers five
(the dashboard's − number + box, the browser's number box with tiny arrows, a box showing "1.000",
the till's button-only stepper, and a plain box for "People still to pay"). Times were the browser's
time box everywhere they are typed. The till's one keypad piece (`till-numeric-pad`) was used in two
key orders. No number field anywhere showed a message on leaving it with a wrong value; checks
waited for Save or Continue.

### The owner's decisions

- **Money always shows two decimals once you leave the field (3.5 reads 3.50). In a form the amount
  sits on the left after €, under its label; in a table column (extras, variants, set-menu
  surcharges) it sits on the right, so amounts line up as in the read-only tables**
  (`option-money-B.png`'s product form with `option-money-C.png`'s extras column). Rejected: as
  typed (today); always on the left; always on the right.
- **Every count on the dashboard is the − number + box, and the number can still be typed**
  (`option-counts-A.png`). Rejected: a plain box with no buttons.
- **A time of day is the browser's own time box inside the usual field**: --:-- when empty, a
  clock button, the phone's own time wheel (`option-time-A.png`). Rejected: a Waitron box that
  reads "930" as 09:30.
- **Every amount typed on the till uses the till's on-screen keypad under the value** — Pay
  (cash handed over, an amount, a tip), discounts and refunds included; the tablet's own keyboard
  never opens for a number (`option-keypad-A.png`). Rejected: the keypad only where it is today.
- **The keypad has 1 2 3 on its top row, everywhere** (`option-keypad-C.png`, left). Rejected:
  7 8 9 on top, which the Deli weight and a typed price use today.

### Where the owner's answers are recorded

The owner answered in the Claude Code session `8028fd33-2eb4-479e-b7a3-d475f0a9df04` (VS Code) on
2026-12-02, through the question picker. The pictures named in each question were opened in the same
turn as it.

- Question, first asking: "1 of 4 — How should a typed amount of money read once you move on from
  the field? Today it stays exactly as typed, so the extras list shows €2.5 right under €1.50. (A, B
  and C are the three pictures just above.)" with "B: two decimals (Recommended)", "C: two decimals,
  on the right", "A: as today". The owner replied in "Other": **"why do you recommend b over c?"** I
  answered that B suits forms, C suits columns, and that the read-only tables already put amounts on
  the right, and offered D. Question, second asking: "1 of 4 — How should a typed amount of money
  read once you move on from the field? All options except A tidy 3.5 to 3.50. D = B's product form
  (amount on the left) plus C's extras column (amounts on the right, as read-only tables already
  show them)." Answer: **"D: left in forms, right in columns (Recommended)"**
- Question: "2 of 4 — How should a count (seats, dishes in a set menu, backups kept) look on the
  dashboard? (A and B are the two pictures just above.) Most counts are small numbers people nudge
  by one or two, often on a tablet." Answer: **"A: − number + box (Recommended)"**
- Question: "3 of 4 — How should a time of day (shift From/To, a booking's time, when the backup
  runs) be typed on the dashboard? (A and B are the two pictures just above.)" Answer: **"A: the
  browser's time box (Recommended)"**. Before it I told the owner that headless Chromium showed
  21:30 under en-GB, en-US and es-ES, and that Safari on an iPad was not tried.
- Question: "4 of 5 — On the till, when someone types an amount (cash handed over, an amount to pay,
  a tip, a discount, a refund), what should they type it on? Today the table Pay, discount and
  refund boxes open the tablet's own keyboard, while cash at the counter, weights, the float and the
  drawer count use the till's big on-screen keypad. (A and B are the two pictures just above.)"
  Answer: **"A: till keypad everywhere (Recommended)"**
- Question: "5 of 5 — Which order should the till's one keypad use, everywhere (PIN, cash, weight,
  discount, float, drawer)? (Both orders are in the picture just above, on the Deli weight.)"
  Answer: **"1 2 3 on top (Recommended)"**
- The calls below were listed in the messages before question 1 (dashboard), after question 3
  (durations and the port) and before question 4 (till), as my calls the owner could change; the
  owner answered without changing them.

### Calls stated to the owner and left unchanged (mine)

- Every percentage shows "%" after the number, as money shows € before it; "(%)" leaves labels
  ("Estimated margin (%)" becomes "Estimated margin").
- One money field for every amount and one percentage field for every percentage; the browser's
  tiny up/down arrows go from every number box.
- A number field holding a value it cannot use (letters, a negative price, three decimals on money,
  over a limit) gets the Forms contract's inline error when it is left, and the save stays disabled
  until it is fixed (design-system.md → Forms). Today none does.
- Phones are asked for the decimal keyboard for money, percentages and weights, and the digits
  keyboard for counts.
- A portion reads 0.5 or 1, never 0.500 or 1.000.
- Durations are counts: a prep station's "Late after" minutes and the attendance close-grace days
  take the − number + box with the unit after the number ("15 min").
- A printer's network port stays a plain box asking for digits only: it names something, nobody
  nudges it.
- On the till, the value above the keypad is the usual field look with the amount on the right,
  as a calculator writes it, € before it and % or kg after it.
- On the till, counts (a dish's quantity, "People still to pay") use the till's − number + buttons
  (`wt-stepper`), not the keypad; seating guests keeps its quick number tiles, with the keypad for
  more. The PIN keeps hiding its digits as dots.
- Not changed by this round: opening hours, which are painted on the Calendar's quarter-hour grid
  and added from a list of quarter-hour times; dates (round 11's from/to date filters).

### How it looks

The money field (`wt-price-input`) as drawn today: the 56px filled field with `wt-input`'s ground
and bottom line, label above, € in `--wt-color-text-muted` before the amount.
On leaving the field a number it can read is rewritten with two decimals in the venue's decimal
separator; what was typed is kept while the field has focus. In a table row (the compact 44px field
without a label, with the coloured line down its start edge) the amount and € sit at the inline
end, before any unit ("ea", "srv"), and the unit stays at the end. A percentage is the same field
with a fixed "%" unit after the number and no €.

The count field is `wt-number-stepper` as drawn today: − and + as `--wt-color-primary` icons at
the two ends of the filled field, the number centred and typable, 56px with a label or 44px without
one in table rows; a unit, when it has one, follows the number in `--wt-color-text-muted`.

The time field is `wt-input` `type="time"`: the browser's own hours:minutes box and clock button
inside the filled field, 24-hour as the browser draws it for the venue's language.

The till's number entry: the field (label, value at the inline end, € before or % / kg after)
directly above `till-numeric-pad`, keys 1 2 3 / 4 5 6 / 7 8 9 / decimal mark, 0, ⌫ (the decimal key shows the language's
decimal mark, as today; the pad's whole-number mode, `mode="pin"`, used today by the PIN and
seating guests, has Clear in that place), large white keys with the `--wt-color-border` outline as the pad draws them
today; the dialog's buttons below the pad. The PIN pad keeps its dots.

### Building it (builder's call, within the above)

- Money and percentages. `packages/ui/src/components/wt-price-input.ts` gains the two-decimal
  rewrite on leaving and an end-aligned look for table rows (an attribute or a part; builder's
  call), and an inline error for a value it cannot read. Users today: `apps/dashboard/src/widgets/`
  `extra-list-form.ts`, `form-fields.ts`, `menu-structure-price-cell.ts`, `product-editor.ts`,
  `purchase-form.ts`, `set-menu-dish-choices.ts`, `set-menu-dishes.ts`;
  `packages/adjustments/src/dashboard/reasons-screen.ts`; the till's `till-drawer-close.ts`,
  `adjustment-dialog.ts`, `changed-dish-dialog.ts`, `custom-item-dialog.ts`, `find-bill-dialog.ts`,
  `give-back-form.ts`, `tender-pay.ts`. Plain boxes holding money or a percentage move onto it:
  `packages/venue-service/src/dashboard/department-settings.ts` (estimated margin),
  `apps/till/src/widgets/adjustment-dialog.ts` (percentage off), `bill-pay-dialog.ts` (cash handed
  over, an amount, a tip). Starting list, not complete: grep for `inputmode="decimal"` and for
  money or percent words in `wt-input` labels.
- Counts. Every `wt-input type="number"` that holds a count becomes `wt-number-stepper`:
  `apps/dashboard/src/widgets/set-menu-lines-form.ts`, `packages/bookings/src/dashboard/booking-form.ts`
  (party size), `packages/venue-service/src/dashboard/station-editor-timings.ts`,
  `apps/dashboard/src/screens/attendance-corrections-screen.ts`. `printers-screen.ts`'s port stays a
  plain `wt-input` with `inputmode="numeric"`, without `type="number"`. The extras portion field
  (`extra-list-form.ts`) drops trailing zeros. `wt-number-stepper` gains a unit after the number if
  it has none.
- Times. The `type="time"` users stay on `wt-input` (`backup-screen.ts`,
  `attendance-proposal-dialog.ts`, `menu-publications.ts`, the till's
  `attendance-correction-dialog.ts`, `booking-form.ts`, `staffing/src/dashboard/shift-edit-dialog.ts`);
  check each draws inside the usual filled field.
- The till. `apps/till/src/widgets/numeric-pad.ts` puts 1 2 3 on top for every mode (its
  `ascending` option goes); its users (`tender-pay.ts`, `custom-item-dialog.ts`, `cash-pay.ts`,
  `seat-dialog.ts`, `supervisor-override-dialog.ts`, `till-lock-screen.ts`, `till-drawer-close.ts`,
  `till-drawer-cash.ts`, `till-waiter-float.ts`) follow. The till's amount fields that open the
  tablet's keyboard today gain the pad and stop opening the keyboard: `bill-pay-dialog.ts`,
  `adjustment-dialog.ts`, `give-back-form.ts`, `find-bill-dialog.ts`, `changed-dish-dialog.ts`
  (builder lists any further one, and says if a screen has no room for the pad and what it did).
  "People still to pay" (`split-equally.ts`) becomes `wt-stepper`.
- `docs/developers/design-system.md` gains the money, percentage, count and time fields and the
  till's number entry; A1795's measure-3 guard for this round refuses `type="number"` outside the
  shared fields and `ascending` on the pad (shape: builder's call).
- Each pull request shows each changed field at rest, typed and with a wrong value, light and dark,
  beside the matching `option-*.png`.

## Round 9 — colour pickers (A1809)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-colour-pickers/`: `01-…` to `14-…` are the colour
controls as drawn that day, described in `notes.md` there; `option-colour-A1.png` and
`option-colour-A1-phone.png` are the approved panel, `option-colour-D.png` the approved brand and
page colour field; `-A`, `-A2`, `-A3`, `-B`, `-C` and `-E` were shown and rejected; the HTML is in
`html/`.

### What the pictures showed

Five looks and two colour lists. The menu (categories, sections, product tiles, an included menu
shown as a folder) drew a grid of 24 colour squares always on show, plus Black, a "none" button
("Inherit" or "No colour") and Custom, which opens the browser's colour window; it stores a
`#rrggbb` code. The theme's brand colour drew the same grid without Black and with a code box. The
customer menu's style and the theme's advanced colours drew a small colour square beside a code
box. Staff roles, prep stations and seasons drew `wt-colour-chooser`: a field showing the colour
and its name that opens 16 named tiles, each saying what already uses it; periods drew the same
chooser shrunk to a square button. The 16 names are theme tokens (`--wt-color-palette-*`, each with
an `--wt-color-on-palette-*` text colour), so they follow dark mode; the menu's codes do not.

### The owner's decisions

- **Colours that mark things apart — menu categories, sections and product tiles, staff roles,
  prep stations, periods, seasons — use one chooser: the field showing the colour and its name,
  opening the 16 named colours.** The owner liked each colour saying what already uses it, but
  called the tile panel "pretty ugly. the lines aren't aligned, too many borders"; of three redrawn
  panels the owner chose **a list in two columns: the colour, its name, and what uses it lined up
  at the row's end, no borders, the chosen row tinted with a tick** (`option-colour-A1.png`); on a
  phone, one column scrolling inside the dialog (`option-colour-A1-phone.png`). Rejected: the
  bordered tiles (`-A`); large swatches with names under (`-A2`); swatches with a list of only the
  used ones (`-A3`); the menu's grid everywhere (`-B`).
- **No custom colours: the 16 named colours everywhere, the menu included.** Rejected: a
  "Custom…" row in the menu's places (`-C`).
- **Brand and page colours — the theme's brand colour, the customer menu's page, text and heading
  colours, the theme's advanced colours — use one field: a square showing the colour, which opens
  the colour window, a box for its code, ✕ to go back to the default, and, when blank, the box
  naming the default that applies** ("Default · Waitron's #007392") (`option-colour-D.png`).
  Rejected: the same with the 24 suggested squares under the brand colour (`-E`).

### Where the owner's answers are recorded

The owner answered in the Claude Code session `8028fd33-2eb4-479e-b7a3-d475f0a9df04` (VS Code) on
2026-12-02, through the question picker. The pictures named in each question were opened in the same
turn as it.

- Question, first asking: "1 of 2 — Colours that mark things apart (menu categories, sections and
  product tiles; staff roles, prep stations, periods, seasons): which one chooser? (A, B and C are
  the three pictures just above.) A's and C's 16 colours each have a matching readable text colour
  and follow dark mode; B's are fixed colour codes." with "A: named tiles, no custom
  (Recommended)", "C: named tiles, menu adds Custom…", "B: the menu's grid everywhere". The owner
  answered in "Other": **"i like in these situations that it says what uses it already, but think
  the layout of A is pretty ugly. the lines aren't aligned, too many borders. have another go at
  making it pretty"**. I drew A1, A2 and A3 and split the custom question out.
- Question: "1 of 3 — Which look for the open colour panel (the same 16 named colours, each showing
  what already uses it)? (A1, A2 and A3 are the three pictures above.)" The owner answered in
  "Other": **"A1 - what does it look like on a phone"**. I recorded A1, showed
  `option-colour-A1-phone.png` (closed; open as one column scrolling inside the dialog, the last
  row fading; scrolled), said A1 was recorded and that "Stop here" was there to change the phone
  version; the owner went on to the next question.
- Question: "2 of 3 — Should the menu's places (categories, sections, product tiles) also offer a
  Custom colour, beyond the 16 named ones? Today they offer any colour through Custom; staff roles,
  stations, periods and seasons never have." Answer: **"No custom colours (Recommended)"**
- Question: "3 of 3 — Brand and page colours (the theme's brand colour; the customer menu's page,
  text and heading colours; the theme's advanced colours): which field? (D and E are the two
  pictures just above.)" Answer: **"D: square + code, default named (Recommended)"**
- The calls below were listed in the message before the first asking, and the last one before
  question 3, as my calls the owner could change; the owner answered without changing them.

### Calls stated to the owner and left unchanged (mine)

- Two jobs, two pieces: marking things apart (the named colours) and brand and page colours (any
  colour).
- Periods lose their square button and seasons their larger square: both take the same full
  field.
- A menu place with nothing chosen follows its parent's colour, shown with the inherited cue (the
  value in muted ink with the small arrow, design-system.md → Inherited values); where there is no
  parent, "No colour" is the list's first row.
- Category colour waits for Save, as every other dialog does; today it saves on the click.
- On a phone the list scrolls inside its dialog; today the tile panel runs past the dialog's foot.
- The theme's advanced colours take the brand and page field: blank means "worked out", and the
  worked-out colour shows in the box in muted ink.

### How it looks

The closed field is `wt-colour-chooser`'s today: the filled field box, label, a 20px rounded square
of the colour and its name, chevron at the end. The open list (`option-colour-A1.png`): a panel on
`--wt-color-surface` with `--wt-radius-lg` corners and `--wt-shadow-1`, no border on any row; two
columns of rows, each `--wt-tap-min` high: a 22px square of the colour with a hairline inner edge,
the name, then what already uses it in `--wt-color-text-muted` at `--wt-font-size-sm` lined up at
the row's end (cut with an ellipsis, its whole text in the row's accessible name), then a tick
column. The chosen row is tinted with a light tint of the primary (builder's call of token; the
dropdown has no tinted chosen row to copy), its name bold, a `check` icon in `--wt-color-primary` at the end. Colours
run down the first column then the second, in the palette's order. Below the dashboard's phone
width it is one column scrolling inside the dialog, its last visible row fading.

The brand and page colour field (`option-colour-D.png`): a 56px square showing the colour (a
`<button>` that opens the browser's colour window), then the filled field box holding its code;
✕ at the box's end clears to the default; blank, the box shows "Default · <name or code>" in
`--wt-color-text-muted`, and the square shows the default colour (a hatched square when the default
has no single colour). A code that is not a colour gets the Forms inline error.

### Building it (builder's call, within the above)

- One chooser. `packages/ui/src/components/wt-colour-chooser.ts` gains the two-column list in place
  of its bordered tiles, a "No colour" row and the inherited cue where the place allows them, and
  the phone layout. Its users today: `packages/staffing/src/dashboard/staff-role-dialog.ts`,
  `packages/venue-service/src/dashboard/period-dialog.ts` (its square-button form goes),
  `seasons-window.ts` (its larger square goes), `station-editor.ts`.
- The menu moves onto it. `apps/dashboard/src/widgets/color-field.ts`'s grid goes, with
  `CATEGORY_PALETTE` (`packages/ui/src/category-color.ts`) once nothing uses it. Its users:
  `category-color-form.ts`, `category-create-form.ts`, `include-folder-form.ts`,
  `section-details-form.ts`, `product-editor.ts`. The menu's stored colours become palette names, as
  staff roles' and stations' are: `categories.color`, `products.color` (`packages/db/src/schema/menus.ts`)
  and `sections.color` (`packages/db/src/schema/menu/sections.ts`) hold a `CalendarColour` or null,
  by the schema rule (change the TypeScript schema, rebuild the starting migration; pre-live, so
  the demo venue and starter content, `packages/menu/src/provisioning.ts`, are written with names,
  and nothing converts old codes). Every reader that paints a menu colour paints the palette token
  pair instead: the till's `apps/till/src/widgets/menu-tiles.ts` and `apps/till/src/api/menu-api.ts`,
  the dashboard's menu lists (`swatch-styles.ts`, `menu-structure-*`, `product-list-*`,
  `menu-tree-presentation.ts`), and the customer menu where it paints a section colour; builder
  lists the rest from a grep and says which it changed.
- Brand and page colours. One field for `theme-advanced.ts`'s brand colour (its grid goes),
  `look-card.ts`, `menu-customer-style-dialog.ts`'s page, text and heading colours, and the
  theme's advanced colours; `color-field.ts`'s `colourValueField` is the starting point.
- `docs/developers/design-system.md` gains both; A1795's measure-3 guard for this round refuses an
  `input type="color"` outside the brand and page colour field (shape: builder's call).
- Each pull request shows each changed place closed and open, light and dark, and at phone width,
  beside `option-colour-A1.png`, `option-colour-A1-phone.png` or `option-colour-D.png`.

## Round 10 — tabs, switches and top bars (A1811)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-tabs-and-switches/`: `d…` are the dashboard's
controls and `t…` the till's as drawn that day, described in `notes-dashboard.md` and
`notes-till.md` there; `option-pickone-A.png` and `option-several-A.png` are the approved looks;
`option-pickone-B.png`, `option-several-B.png` and `option-several-C.png` were shown and rejected;
the HTML is in `html/`.

### What the pictures showed

The dashboard has one top bar (the banner, then each page's 44-tall header row) and two shared
switches: `wt-tabs` (text tabs, the chosen one underlined in teal) on about ten pages, and
`wt-segmented-control` (joined buttons) as both a view switch (List/Tree, Week/Month,
Online/Print, Phone/Computer) and a pick-one field. On 2026-11-29 the owner had the segmented
control's chosen option drawn in the text colour across the dashboard
([appearance design §2 item 3](2026-11-29-appearance-design.md)); `apps/dashboard/src/dashboard-app.ts`
does it by setting `--wt-segmented-selected-fill`, so the till and setup kept the teal default and
two till dialogs asked for black through `variant="dark"`. Beside these, hand-made copies: the
Calendar's Year/Month/Week (`calendar-navigation.ts`, with its own `segmented-styles.ts`), the
season painter's paint and zone rows (separate boxes, the chosen one outlined in black), the till's
own separate buttons (`segmented-control-styles.ts`, teal when chosen), and the till's language
and theme buttons. Several things can be turned on at once in two looks: the product editor's
allergen and diet pills (round, teal when on, light blue when switched on by another, "from
Vegan") and the till's diet filter (a column of rectangles, teal when on). The till's top bars,
sheet heads, choice tiles, course pill and Find a bill chips are the till redesign's approved
frames ([till redesign §14.2](2026-11-26-till-handheld-redesign-design.md#142-pieces-used-on-every-screen)).

### The owner's decisions

- **Pick one of a few: the chosen option is filled with the text colour, its words in the surface
  colour, in every app** — the till and the setup page follow the dashboard's 2026-11-29 look
  (`option-pickone-A.png`). Rejected: the till and setup keeping teal (`option-pickone-B.png`).
- **Things that can be turned on several at a time — a product's allergens and diets, the till's
  diet filter — are round pills everywhere. A pill that is on is filled black with a ✓, as the
  chosen option of a pick-one bar is; one switched on by another ("· from Vegan") is pale grey with
  a ✓** (`option-several-A.png`). The till's filter becomes wrapping pills in place of its column of
  rectangles. Rejected: pills pale blue with a teal edge when on (`option-several-B.png`, first
  chosen, then changed by the owner the same afternoon); tick boxes in columns
  (`option-several-C.png`).

### Where the owner's answers are recorded

The owner answered in the Claude Code session `8fdcff20-44af-4dfb-b7ba-cbc6def8f8f4` (VS Code) on
2026-12-02, through the question picker. The pictures named in each question were opened in the same
turn as it.

- Question: "1 of 2 — Pick one of a few (the joined bar: Week/Month, Eat in/Take away,
  Percentage/Amount): should the till and setup take the dashboard's black chosen option from 29
  November? (A and B are the two pictures above.)" Answer: **"A: black everywhere (Recommended)"**
- Question: "2 of 2 — Options you can turn several of on (a product's allergens and diets on the
  dashboard; the till's diet filter): which look, everywhere? (A, B and C are the three pictures
  above.)" Answer: **"B: pills, pale blue when on"** (my recommendation was A). After round 10
  was written up and queued, the owner changed it in the same session, in plain text: **"change the
  pick several to black"** — that is, A.
- The calls below were listed in the message before the first question as my calls the owner could
  change; the owner answered without changing them.

### Calls stated to the owner and left unchanged (mine)

- Tabs and the joined bar both stay, for two jobs: `wt-tabs` switches between parts of a page that
  hold different things (Alerts' Open and Handled); the joined bar shows the same things another way
  (List or Tree, Week or Month, Phone or Computer).
- Hand-made copies move onto the shared pieces: the Calendar's Year/Month/Week, the till's own
  separate buttons (kitchen column tabs, station picker, the demo card outcome), the till's
  language and theme buttons and the "Other card machine" choice take the joined bar; the Calendar
  painter's paint and zone rows become choice tiles.
- The till keeps the till redesign's approved frames: top bars, sheet heads, choice tiles, the
  course "sends now" pill and Find a bill's round filter chips. My schedule's own heading takes the
  shared top bar.
- The dashboard's removable filter tag ("Status: Current users ×", the shared table toolbar's) goes
  to round 12 with the table toolbars.
- On/off buttons in a toolbar (the Calendar's "Select days", Help) stay buttons; when on they take
  the look of a pill that is on.
- Every option's words are bold, chosen or not; the Print editor's unchosen ones are regular today.

### How it looks

The joined bar (`option-pickone-A.png`) is `wt-segmented-control` as the dashboard draws it today:
buttons `--wt-tap-min` tall joined in one row, a 1px `--wt-color-border` line around each,
`--wt-radius-md` on the outer corners only, words `--wt-font-weight-bold`. The chosen option is
filled with `--wt-color-text`, its words in `--wt-color-surface`; the others are
`--wt-color-surface` with `--wt-color-text` words. In the dark theme the same two tokens give a
light option on a dark ground.

A pill (`option-several-A.png`): `--wt-radius-full`, `--wt-tap-min` tall, a 1px
`--wt-color-border` line on `--wt-color-surface`, the icon (where the place has one today) then the
name. On: filled with `--wt-color-text`, its edge the same colour, a `check` icon before the name,
words and icon in `--wt-color-surface`, bold — the pick-one bar's chosen colours. Switched on by
another: a pale grey fill with no edge (the drawing used `#eceef2`, lighter than
`--wt-color-surface-sunken`; token: builder's call, and it must stay readable in the dark theme),
the `check` icon, the name in `--wt-color-text` and "· from Vegan" in `--wt-color-text-muted`. "Contains none of the 14" keeps its dashed line. Pills wrap, `--wt-space-2`
apart; a pill's own kinds (Wheat, Rye…) wrap on the row under it, indented, as today.

### Building it (builder's call, within the above)

- The joined bar. `packages/ui/src/components/wt-segmented-control.ts`'s default chosen fill
  becomes the text colour, so `dashboard-app.ts`'s override goes and `variant="dark"`
  (`apps/till/src/widgets/adjustment-dialog.ts`, `invoice-details-fields.ts`) keeps only what else
  it changes, or goes (builder's call). Till and setup users that change look:
  `apps/till/src/widgets/dining-choice.ts`, `theme-chooser.ts`, `screens/till-hours-screen.ts`,
  `apps/setup/src/screens/handover-screen.ts`. `packages/venue-service/src/dashboard/painter-zone-picker.ts`
  sets its own chosen fill (`[data-zone]`): it follows the shared look unless the builder finds a
  stated reason, and says which. The Print editor's regular-weight options
  (`apps/dashboard/src/widgets/menu-print-editor.ts`) go bold.
- Copies onto the joined bar: `packages/venue-service/src/dashboard/calendar-navigation.ts` (with
  `segmented-styles.ts`, also used by `special-day-painter.ts`); `apps/till/src/widgets/segmented-control-styles.ts`
  and its users `tender-pay.ts`, `station-queue.ts`, `screens/till-station-screen.ts`,
  `screens/till-table-order-screen.ts`; `apps/till/src/widgets/outside-card.ts`; the language and
  theme buttons `packages/ui/src/components/wt-language-chooser.ts` and
  `packages/ui/src/theme-choices.ts` where they are drawn as buttons. A keyboard role changes with
  each: `aria-pressed` buttons become the bar's radios.
- Copies onto choice tiles: `packages/venue-service/src/dashboard/paint-row.ts` and
  `painter-zone-picker.ts`'s zone row (the paint pots keep their colour dot and pencil).
- The pills. One shared pill group in `@waitron/ui` (name: builder's call), landing with both users:
  `apps/dashboard/src/widgets/product-nutrition-picker.ts` and `apps/till/src/widgets/diet-filter.ts`
  (its column of rectangles goes; its kinds sub-list and Back stay as they are). Toolbar on/off
  buttons take the "on" look: `packages/venue-service/src/dashboard/calendar-selection.ts`'s Select
  days and `packages/ui/src/components/wt-help-switch.ts`.
- My schedule (`apps/till/src/screens/till-schedule-screen.ts`) takes `wt-top-bar`.
- `docs/developers/design-system.md` states when to use tabs and when the joined bar, and gains the
  pill; A1795's measure-3 guard for this round refuses a new `aria-pressed` button group outside the
  shared pieces (shape: builder's call; it says what it misses).
- Each pull request shows each changed place light and dark, and at phone width where it changes,
  beside `option-pickone-A.png` or `option-several-A.png`.

## Round 11 — delete questions, date filters, a field per language, printer choosers (A1812)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-deletes-dates-languages-printers/`: `a…` are the
dashboard's delete questions and printer choosers (`notes-deletes-printers.md`), `b…` its date
filters and per-language fields (`notes-dates-languages.md`), `t…` the till's
(`notes-till.md`), as drawn that day; `option-delete-A.png` and `option-dates-A.png` are the
approved looks, `option-delete-B.png` and `option-dates-B.png` were shown and rejected; the
HTML is in `html/`.

### What the pictures showed

- **Deleting.** The shared `wt-delete-dialog` (Cancel at the left, a red Delete at the right,
  what changes, "This can't be undone.") serves units, staff roles, prep stations, courses,
  reasons, extras and options lists, departments and zones, images, printers, devices, themes and
  card readers. Menus, menu sections, products, product folders, floor-plan tables, device
  profiles, passkeys and boxes draw their own question; most look alike, but the device profile's
  is narrower with both buttons at the right, the passkey's Remove is teal, and the image
  library's refusal has only Close. Some things go with no question: menu items taken out in the
  menu editor (its unsaved draft), an empty product folder (read in the code), and on the till a
  dish removed by the phone's bin with nothing on screen to bring it back. The till's "Delete this
  guest?" is its own small box built from `wt-dialog`; a guest with no dishes ticked goes
  without asking. Removing ticked dishes shows "Water removed · Undo", as the till redesign's
  frames do.
- **Dates.** Every date box is the shared `wt-input type="date"`. Around it: From/To side by
  side (Sales and takings, Orders with an "Any date" switch, Invoices' Issued and Operation pairs,
  the adjustment report), one day (Bookings, the card-payment comparison, To approve, Planned vs
  actual's "Week"), and two hand-made steppers, the Rota's "‹ range › Today" and Hours'
  "Previous / Next" in words, with the till's My hours "‹ period ›" a third. Only the till's Find a
  bill offers ready-made ranges: a "Today ⌄" chip listing Today, Yesterday, This business day,
  Last 7 days, This month, From / To and Any date.
- **A field per language.** Nearly every form shares `optionalTextFields`
  (`apps/dashboard/src/widgets/form-fields.ts`): one field per content language, stacked, the
  label ending in a code, "Customer-facing name (es)". The product editor draws its description
  itself in the same style. The Translations page and its editor were decided on 2026-11-28
  ([languages design](2026-11-28-languages-and-translations-design.md)) and are not this round's.
  The till shows no text in several languages.
- **Printers.** The dashboard has four shapes for four jobs (a device profile's switch per printer
  with ordering and a default, a prep station's pick-several dropdown, a device's single dropdown
  with "Inherit: …", the reprint dialog's single dropdown); each shows only the printer's name. The
  till always uses `wt-combobox`, but Pay's list says when a printer is busy or switched off and
  the paid bill's list shows paper size and an inherited row without the state.

### The owner's decisions

- **A saved thing always asks before it is deleted, in the one delete dialog — even when nothing
  else depends on it (an empty folder, a guest with no dishes ticked). Only unsaved things — a
  dish on an unsent order, an item in the menu editor's unsaved draft — go at once, with an Undo
  bar** (`option-delete-A.png`). Rejected: a saved thing nothing depends on going at once with
  Undo for a few seconds, its delete saved only after (`option-delete-B.png`).
- **One date filter everywhere: the till's Find a bill chip.** A chip naming the range ("This
  month ⌄") opens a list of ready-made ranges; "From / To" shows the two date boxes under it
  (`option-dates-A.png`). Rejected: the dashboard keeping two bare date boxes while the till
  keeps its chip (`option-dates-B.png`).

### Where the owner's answers are recorded

The owner answered in the Claude Code session `8fdcff20-44af-4dfb-b7ba-cbc6def8f8f4` (VS Code) on
2026-12-02, through the question picker. The pictures named in each question were opened in the same
turn as it.

- Question: "1 of 2 — Deleting something already saved (A and B are the two pictures above):
  should it always ask first, or go at once with Undo when nothing else depends on it (an empty
  folder, a guest with no dishes ticked)?" Answer: **"A: saved things always ask (Recommended)"**
- Question: "2 of 2 — Date filters above a report or list (Sales and takings, Orders, Invoices, the
  adjustment report…): which, everywhere? (A and B are the two pictures above.)" Answer: **"A: the
  till's chip (Recommended)"**
- The calls below were listed in the message before the first question as my calls the owner could
  change; the owner answered without changing them. The ranges each screen offers and the VAT
  return keeping its Year and Period were said in the message before question 2.

### Calls stated to the owner and left unchanged (mine)

- One delete dialog wherever a question is asked: "Delete Beer?", what changes, "This can't be
  undone.", Cancel at the left, a red Delete at the right. The own copies move onto it: products,
  product folders, floor-plan tables, menu sections, boxes, device profiles, passkeys and the till's
  guest. The passkey's Remove turns red.
- A refused delete keeps the shared look: the reason, with Delete greyed out; the image library's
  Close-only refusal moves onto it.
- Choices inside a delete stay, in the same dialog: keep a folder's products or delete them too,
  choose a new main menu, Disable instead.
- The till's phone bin gets the Undo bar the till redesign's frames already show.
- One way to step through weeks and months: the Rota's "‹ range › Today". Hours' "Previous / Next"
  and the till's My hours "‹ period ›" move onto it. A single day stays one date box.
- Which ranges a date chip offers suits each screen (builder's call); the VAT return keeps its Year
  and Period, which follow the tax periods.
- A field per language stays one field per language, as nearly every form has it; its label names
  the language in words, "Customer-facing name · English", not "(en)"; the product description
  moves onto the shared fields.
- Printers: one printer is chosen with the shared dropdown, several with round 7's pick-several
  field; device profiles keep their switch-and-order list. Every printer line shows its name, then
  in `--wt-color-text-muted` its paper size and, when it is not ready, "busy" or "switched off"; an
  inherited printer takes the shared inherited cue (design-system.md → Inherited values).

### How it looks

The delete dialog (`option-delete-A.png`) is `wt-delete-dialog` as it is: a centred
`wt-modal` card, the title "Delete <name>?" in bold, then "What changes" with its list where the
impact has one, then "This can't be undone." in bold; a line, then Cancel (outlined) at the left
and Delete (`--wt-color-danger` fill) at the right. On a phone it stays a centred card on both
apps. The Undo bar is the till's `wt-toast` as it is: dark, the words at the left and Undo at the
right.

The date chip (`option-dates-A.png`) is Find a bill's: `--wt-radius-full`, a 1px
`--wt-color-border` line on `--wt-color-surface`, bold words naming the range ("Today", "This
month", or the dates chosen, "1 Nov – 15 Nov"), then `chevron-down`. It opens the shared menu
(`wt-row-actions`) with a "Dates" heading and one row per range, the chosen row tinted with a
`check`. Choosing "From / To" shows the two date boxes (`wt-input type="date"`) under the chip
row, side by side, From then To; the chip then names the dates. Other filters of the same screen
sit beside it as chips where they are choices of one ("Any department ⌄").

### Building it (builder's call, within the above)

- Deleting. Onto `packages/ui/src/components/wt-delete-dialog.ts`: `apps/dashboard/src/widgets/product-category-delete.ts`
  (folders, including an empty one, which today goes without asking), `menu-delete-dialog.ts`,
  `product-browser.ts` (one product and several),
  `screens/floor-plan-editor.ts`, `screens/menus-screen.ts` (sections), `screens/servers-screen.ts`,
  `screens/device-profiles-screen.ts`, `screens/profile-screen.ts` (passkeys),
  `widgets/menu-customer-style-dialog.ts`, `packages/media/src/dashboard/image-library.ts`'s
  refusal, and the till's `apps/till/src/widgets/party-allergy-dialog.ts` (which then always
  asks). The menu editor's removals from its unsaved draft get the Undo bar; the till's phone bin
  (`apps/till/src/widgets/last-added.ts`) gets the Undo bar removing ticked dishes already has.
  Cancelling a booking (`packages/bookings/src/dashboard/bookings-screen.ts`) is not a delete and
  is not changed here.
- Date filters. One shared date-range chip in `@waitron/ui` (name: builder's call), from
  `apps/till/src/screens/find-bill-sheets.ts`'s chip and `till-find-bill-screen.ts`'s From / To,
  landing with Find a bill and the dashboard's filters: `dashboard-sales-screen.ts`,
  `orders-screen.ts` (its "Any date" switch becomes the chip's "Any date"), `tax-office-screen.ts`
  (both pairs; Issued always holds a range), `packages/adjustments/src/dashboard/adjustment-report-screen.ts`.
  Not filters, and unchanged: the time-off form's From/To (`my-schedule-screen.ts`), the hours
  export's dates (`attendance-export-dialog.ts`), and one-day boxes (Bookings, the card-payment
  comparison, To approve, Planned vs actual).
- The stepper. The Rota's "‹ range › Today" (`packages/staffing/src/dashboard/rota-view.ts` or
  `rota-screen.ts`) becomes a shared piece; `apps/dashboard/src/widgets/my-hours-panel.ts`'s
  Previous / Next and `apps/till/src/screens/till-hours-screen.ts`'s period line move onto it.
- Fields per language. `optionalTextFields`' label takes the language's name; the product
  editor's description (`product-editor.ts`) moves onto it; `nameFields`, which no screen uses,
  is adopted or deleted (A1795's allowlist).
- Printers. One printer option line (name, muted paper size and state, inherited cue) used by
  `apps/dashboard/src/widgets/device-profile-equipment.ts`, `packages/venue-service/src/dashboard/station-editor.ts`
  (onto the pick-several field), the device's printers (`screens/devices-screen.ts`),
  `widgets/order-reprint-dialog.ts`, and the till's `widgets/pay-equipment.ts`,
  `pay-device-sheet.ts`, `pay-invoice-line.ts` and the paid bill's print choice.
- `docs/developers/design-system.md` gains the date chip, the stepper and the printer line, and
  says when a delete asks and when it offers Undo; A1795's measure-3 guard for this round refuses a
  `wt-dialog` or `wt-modal` whose action is a delete outside `wt-delete-dialog` (shape:
  builder's call; it says what it misses).
- Each pull request shows each changed place light and dark, and at phone width, beside
  `option-delete-A.png` or `option-dates-A.png`.

## Round 12 — report tables (A1815)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-report-tables/`: `r…` are the dashboard's report
tables (`notes-reports.md`), `l…` the shared table's toolbar and filter states and the till's
report-like screens (`notes-lists-till.md`), as drawn that day; `option-report-A.png` and
`option-filters-A.png` are the approved looks; `option-report-B.png`, `option-report-C.png`,
`option-filters-B.png` and `option-filters-C.png` were shown and rejected; the HTML is in
`html/`.

### What the pictures showed

Four looks for a report table. A full grid, a line round every cell, bold headings and first
column, 34px rows, a totals row with only its label bold: Sales and takings
(`apps/dashboard/src/screens/dashboard-sales-screen.ts` with `widgets/top-sellers-table.ts` and
`widgets/department-takings-table.ts`) and Planned vs actual (`screens/planned-actual-screen.ts`,
its numbers on the left). The same two widgets drawn compact on the Overview
(`screens/dashboard-overview-screen.ts`): lines between rows only, 26px rows. Plain ruled rows
on the page with small grey headings: the Adjustment report's By action and By stage
(`packages/adjustments/src/dashboard/reason-tables.ts`). And the shared `wt-data-table`, a
white rounded card with small grey headings and 69–72px rows: Orders, Invoices, Fiscal filing, the
adjustment report's By person, the card-payment comparison; its number alignment differs per
screen (Orders' money on the left), none uses even-width digits, none has a totals row. So the
Adjustment report shows two looks on one page.

A chosen filter shows four ways: a count on the Filters funnel (every list with one); a teal line
under a filtered column's heading (only when the filter belongs to a column and the column is on
screen); a removable tag, "Status: Current users ×", which is an ordinary button
`apps/dashboard/src/screens/staff-screen.ts` places under the toolbar (Users only); and nothing
beyond the field's own value where a screen draws its own filter row (Orders, Invoices, which
round 11 moves onto chips). The till has no report table: closing the drawer is label-and-amount
rows, My hours a list, and the receipt preview a picture of the printed receipt.

### The owner's decisions

- **Every report table is the shared table's card: a white rounded card, small grey headings,
  lines between rows, numbers on the right in even-width digits, and a bold Total row under a dark
  line** (`option-report-A.png`). Rejected: plain ruled rows on the page, like a printed
  statement (`option-report-B.png`); the full grid (`option-report-C.png`).
- **On a list with Filters, each chosen filter shows as a tag under the toolbar — "Status: Current
  ✕" — with Clear all; the count on the funnel and the line under a filtered heading stay**
  (`option-filters-A.png`). Users' own tag becomes the shared one. Rejected: the count and the
  heading line alone (`option-filters-B.png`); every filter as a toolbar chip with no Filters
  panel (`option-filters-C.png`).

### Where the owner's answers are recorded

The owner answered in the Claude Code session `8fdcff20-44af-4dfb-b7ba-cbc6def8f8f4` (VS Code) on
2026-12-02, through the question picker. The pictures named in each question were opened in the same
turn as it.

- Question: "1 of 2 — One look for every report table (Sales and takings, Overview, Adjustment
  report, Orders, Invoices…)? (A, B and C are the three pictures above.)" Answer: **"A: the
  shared card (Recommended)"**
- Question: "2 of 2 — On a list with Filters (Users, Products, Devices, Printers…), how do you see
  which filters are on? (A, B and C are the three pictures above.)" Answer: **"A: a tag per filter
  (Recommended)"**
- The calls below were listed in the message before the first question as my calls the owner could
  change; the owner answered without changing them.

### Calls stated to the owner and left unchanged (mine)

- Every report table becomes `wt-data-table` (Sales and takings, the Overview, the Adjustment
  report, Planned vs actual), which gains a totals row; reports then take the lists' column chooser
  and sorting. **2026-12-04:** the owner chose daily rows without a Total row for Planned vs
  actual and asked to see time in hours. [Planned vs actual plan](../plans/2026-12-04-d-a1815-planned-actual-table.md).
- Numbers sit on the right in every table, in even-width digits (round 8 already put money on the
  right in table columns); Orders' money and Planned vs actual's numbers move.
- A one-line row is `--wt-tap-min` tall; only rows holding two lines grow.
- On a phone a report scrolls sideways inside its card, as the shared table does.
- The till has no report table and changes nothing here.
- The Overview's date reads "2026-12-02"; round 3 (A1801) covers how a date reads, so it goes to
  that item's lane.

### How it looks

A report table (`option-report-A.png`) is `wt-data-table`'s card: `--wt-color-surface`, a 1px
`--wt-color-border` line, the corners it has today (`--wt-radius-md`); headings `--wt-font-size-sm` bold in
`--wt-color-text-muted` with a line under them; a line between rows; text at the left, numbers at
the right with `font-variant-numeric: tabular-nums`. The Total row: every cell bold, a 2px
`--wt-color-text` line above it, the last row. A table's name sits above its card as today's
section heading.

A filter tag (`option-filters-A.png`): under the toolbar, `--wt-radius-full`,
`--wt-color-surface-lifted` fill, bold `--wt-font-size-sm` words "<filter>: <choice>", then an
`x` icon button (its own tap target, named "Remove <filter>: <choice>"); tags wrap
`--wt-space-2` apart, and a "Clear all" text button in `--wt-color-primary-text` follows the
last when two or more show. Removing a tag clears that filter as choosing its "Any …" does.

### Building it (builder's call, within the above)

- The table. `packages/ui/src/components/wt-data-table.ts` gains a totals row (a footer the
  sorting leaves at the bottom) and a numeric column kind that right-aligns with even-width digits.
  Onto it: `dashboard-sales-screen.ts`, `top-sellers-table.ts`, `department-takings-table.ts`
  (and with them the Overview, `dashboard-overview-screen.ts`), `planned-actual-screen.ts`,
  `packages/adjustments/src/dashboard/reason-tables.ts`. Every `wt-data-table` user with a
  money or count column takes the numeric kind; `orders-screen.ts` first.
  **2026-12-06:** The three Adjustment report breakdowns above come from
  `packages/adjustments/src/dashboard/adjustment-report-screen.ts`. The `reason-tables.ts`
  reference here and in the picture notes is the editable, reorderable list in Adjustments
  settings. The Adjustment report plan covers the three report breakdowns.
- The tags. `wt-data-table` draws a tag per chosen filter from its own filter state, with Clear
  all; `staff-screen.ts`'s own tag button goes. A screen-owned filter outside the table's state
  (if any remains after round 11) says so at its site.
- `docs/developers/design-system.md` (Remembered, searchable, filterable tables) gains the totals
  row, the numeric column and the tags; A1795's measure-3 guard for this round refuses a `<table>`
  element in a dashboard or module screen outside `packages/ui` (shape: builder's call; the rota and
  calendar grids are not report tables and stay, named in its allowlist; it says what it misses).
- Each pull request shows each changed report and list light and dark, and at phone width, beside
  `option-report-A.png` or `option-filters-A.png`.

## Round 13 — features built twice (A1817)

Decided with the owner on 2026-12-02. Pictures, never committed, are in
`~/waitron-campaign-shared/mockups/2026-12-02-built-twice/`: `p…` the box's plain pages, rendered
from their own render functions (`notes-plain-pages.md`); `h…` hours on the till and the dashboard
with one made-up week on both (`notes-hours.md`); `d…` a dish's details and `i…` the invoice
dialogs (`notes-dish-and-invoice.md`). The approved looks are `pB-recovery-1280.png` and
`pB-recovery-390.png` (plain pages), `hX-dash-my-hours-1440.png` (hours) and
`dD-chevron-pair.png` (dish facts). `pA-recovery-*.png`, `dA-tap-pair.png`, `dB-expand-pair.png`
and `dC-key-pair.png` were shown and not chosen. The HTML is in `html/`.

### What the pictures showed

**The box's plain pages.** Twelve pages already share one shell, `renderBoxPage` /
`renderLogoBoxPage` with `BOX_FORM_STYLE` in `apps/server/src/guide-pages.ts`: the waiting pages,
restricted, spare, standing-down, removed-spare, the carry-on answers, the guides and the
declaration. Its tokens are a copy in `apps/server/src/html-page-tokens.ts` that
`scripts/guide-page-tokens.test.ts` compares with `packages/ui-core`. It is flat on the grey page,
with no panel. Four pages roll their own style: the trust page (`trust-page.ts`), the connection
page (`connection-bootstrap-page.ts`), the till's offline page (`apps/till/src/offline-worker.ts`)
and the print agent's setup page (`apps/print-agent/src/setup-page.ts`). The token test checks none of
them. In the browser's default Times font, with grey native buttons: the recovery page
(`recovery-surface.ts`, "Waitron did not start"), the pages drawn through `renderDocument` in
`html-page.ts` (the restore's clock wait in `start-clock-waiting.ts`, the recovery answer pages in
`recovery-start-again.ts`, `recovery-restore.ts` and `recovery-bookings.ts`), the main-box-back page
(`spare-read-gate.ts`), the Cloud sign-in return (`cloud-sign-in-callback.ts`), the setup
placeholder (`setup-api.ts`) and the customer-menu list (`customer-menu-public.ts`). None of these
pages can load the apps' files. Each shell page's content policy allows inline style only. The trust
and connection pages are served over plain HTTP before a device trusts the box. The recovery page
runs when the main server has failed. The offline page is drawn by the till's service worker. The
print agent is a separate program.

**Hours.** The till's My hours, a day, Fix my hours, Check your times, To approve and the day editor
are the owner's design of 2026-11-27 (till spec §7.14–7.15, built by A1627, #4600). The dashboard's
copy (`widgets/my-hours-panel.ts`, `hours-record.ts`, `attendance-proposal-dialog.ts`,
`screens/attendance-corrections-screen.ts`, `attendance-finished-days.ts`,
`attendance-day-editor.ts`) is about 2,950 lines beside the till's 3,760. On a worker's own hours
it has no approval state, no labels such as Not approved yet, and no rota total. Its Fix my hours
puts a button beside every time, its button says "Save" rather than "Ask a manager", and it lets a
second request go on a day that already has one waiting. Its questions sit near the bottom of the
page. Its To approve cards carry only Details, and it prints raw timestamps. Its finished days show
no worked time and cannot be opened. A manager has no side-menu link to their own hours. Neither app
approves hours with a PIN any more.

**A dish's details.** The till shows the same facts three ways: holding a menu tile opens a window
with one allergen per line with icons (`apps/till/src/widgets/product-info.ts`, through
`dish-facts.ts`); an opened new dish shows icon and name wrapping across the row
(`draft-row-open.ts`); the sent dish's ⋮ sheet shows grey pills with no icons (`sent-dish-sheet.ts`
through `wt-dish-facts`). The guest's dish page (`apps/customer-menu/src/customer-menu-page.ts`) has
a photo, the venue's colours and every variant with its price. The names of allergens and diets
are kept twice: `apps/till/src/i18n/allergen-names.ts` with `dietLabel` in
`apps/till/src/widgets/nutrition-icons.ts`, and `packages/shared/src/i18n/guest-menu.ts`, read by the
customer menu through `customer-menu-dish.ts`.

**Invoices.** The two invoice-email dialogs (`apps/till/src/widgets/invoice-email-dialog.ts`,
`apps/dashboard/src/widgets/invoice-email-dialog.ts`) have the same English words, the same address
check and one server function behind both (`requestEmailDelivery`). They differ in who sends, where
the buttons sit, and whether the address is trimmed. The till's full-invoice step (who an invoice
is made out to: `invoice-details-fields.ts`, `invoice-details-screen.ts`) and the dashboard's "Find
an invoice customer" (`widgets/invoice-customer-dialog.ts`, a search of past invoices to download a
customer's data) are different jobs. They share only the identifier type and tax number fields,
which they ask in a different order. The till runs the full Spanish check
(`recipientIdentifierResult`). The dashboard checks only letters and digits
(`widgets/invoice-tax-id.ts`, a copy of `apps/server/src/invoice-customer-tax-id.ts`). Both were run
on the same values: "B12345678" (wrong check letter) and "1234X" pass the dashboard and are refused
by the till.

### The owner's decisions

- **Every plain page the box serves has one look: a white card on the grey page, the logo in its
  header, like the setup app** (`pB-recovery-1280.png`, `pB-recovery-390.png`). Not chosen: the
  flat look the twelve shell pages have today (`pA-recovery-1280.png`).
- **Hours become one shared set**: the till's My hours, a day, Fix my hours, Check your times, To
  approve and the day editor are shared pieces both apps use, laid out wider on the dashboard
  (`hX-dash-my-hours-1440.png`). Not chosen: two copies made alike.
- **On the till a dish's allergens and diet labels are icons only, in all three places** (holding a
  menu tile, an opened new dish, the sent dish's sheet). **A chevron with no words opens them; open,
  they list one per line, icon then name, not wrapping** (`dD-chevron-pair.png`). Shown first and
  not chosen as asked: icon and name wrapping, grey pills, one per line always; then, as the owner
  asked to see, tap an icon for its name (`dA-tap-pair.png`), a "Show names" link
  (`dB-expand-pair.png`) and a key of every icon (`dC-key-pair.png`).

### Where the owner's answers are recorded

The owner answered in the Claude Code session `46be7f2f-421f-4f66-a281-a5980bf71496` (VS Code) on
2026-12-02, through the question picker. The pictures named in each question were opened in the same
turn as it.

- Question: "Round 13, question 1 of about 5. The box's plain pages (waiting, did not start,
  certificate, connection repair, print agent setup…) all get one look. Which look?" Answer:
  **"Card, like setup (Recommended)"**
- Question: "Round 13, question 2 of about 5. Hours (My hours, Fix my hours, a day, the manager's To
  approve list and day editor) exist twice, and the till's copy is your 27 Nov design. What happens
  to the dashboard's copy?" Answer: **"One shared set (Recommended)"**
- Question: "Round 13, question 3 of 4. On the till, a dish's allergens and diet labels look three
  different ways (info window, opened new dish, sent dish sheet). Which one look should all three
  use?" Answer, typed: **"Just icons, but icons are either (a) clickable to show the names (b)
  expandable or (c) come with a key eg at the bottom of a printed menu. Show me mockups"**
- Question: "Round 13, question 3 of 4 (again). The till shows a dish's allergens and diet labels
  as icons only, in all three places. How does someone find out what an icon means?" Answer, typed:
  **"A chevron (like show names) but without "show names". Then when they expand, show one per
  line, not wrapping"**
- On the drawing of that answer (`dD-chevron-pair.png`) and the invoice calls below, the owner
  wrote: **"looks good"**.
- The calls below were listed in the messages before each question, or after the last, as my
  calls the owner could change; the owner answered without changing them.

### Calls stated to the owner and left unchanged (mine)

- **Plain pages.** Every plain page uses the one shell, the Times pages and the four with their own
  style included. The print agent, a separate program, carries a copy of the shell's style that a
  test compares with the original. No wording changes: the recovery page's words are fixed by
  error code (CLAUDE.md). Details read as label and value rows, the label above on a phone. Logs
  sit in a grey box. The 2 December decision kept English / Español links on the pages that
  already had them. On 3 December at 12:53 the owner chose “Land, add the language switch” for
  recovery and the restore clock (Lane K `questions.md`, watcher’s 12:53 note).
  The recovery pages, their form answers and the restore clock offer English and Español without
  sign-in. [PR #5067](https://github.com/clintongormley/waitron/pull/5067)
- **Hours.** The dashboard keeps what only it has: export, the manager's Hours page for any person
  (pay periods, the full history of every recorded time), and Planned vs actual. A manager gets a
  side-menu link to their own hours. The mock-up names it "My hours"; whether that is a new entry
  or the My schedule entry staff have today is the builder's call. On the dashboard, open questions
  about one's times sit at the top of My hours with "Check your times".
- **Dish details.** The guest's dish page keeps its own look: it is the venue's customer-facing
  menu, styled from the dashboard, with the photo and the variants. It and the till share one list
  of allergen and diet names and the icons. "Allergens not yet reviewed" stays on the till. The
  guest page keeps leaving that section out and showing its fixed allergy notice.
- **Invoices.** The two email dialogs become one shared dialog, drawn as each app's pop-up or sheet
  (round 1); the address is always trimmed before it is sent. The till's invoice-customer step and
  the dashboard's customer search stay separate jobs, sharing one identifier type and tax number
  pair: the same order, the same label, and the till's full check (`recipientIdentifierResult`),
  so the dashboard stops searching numbers that cannot exist.

### How it looks

**A plain page** (`pB-recovery-*.png`): the page `--wt-color-bg`. A card at most 720px wide,
centred, `--wt-space-5` from the top, on `--wt-color-surface` with a 1px `--wt-color-border` line,
`--wt-radius-lg` corners, and `--wt-space-5` / `--wt-space-6` inside. Its header holds the logo at
the start and, where a page has them, the language links at the end, over a 1px
`--wt-color-border` line. Below it come the h1 (`--wt-font-size-xl`), then text at
`--wt-font-size-md`. Buttons and fields are the shell's today (`BOX_FORM_STYLE`). Details are a
two-column grid, the label in `--wt-color-text-muted`. A log or stack sits in a grey box:
`--wt-color-surface-sunken`-like fill (builder's call between existing tokens), 1px border,
`--wt-radius-md`, 12px monospace, scrolling sideways. Under 480px wide the card's margin and inside
shrink to `--wt-space-2` / `--wt-space-4`, corners `--wt-radius-md`, and label and value stack.
Light and dark as the shell is today.

**Hours on the dashboard** (`hX-dash-my-hours-1440.png`): the till's pieces in the dashboard's
content column, at most about 760px wide. They are the Week | Month control and the ‹ period ›
stepper on one line, the light-blue total panel, the day rows in a white bordered card with
`--wt-radius-lg` corners, and the payroll padlock line. A questions strip above them carries
"Check your times", and Export sits at the heading's end. The till's own sizes and tokens are
§7.15's.

**A dish's facts on the till** (`dD-chevron-pair.png`): one row of round icon chips, 40px, on
`--wt-color-surface` with a 1px `--wt-color-border` line. The allergens come first, then a thin
divider, then the diet labels. A thin chevron sits at the row's far end, and the whole row opens it
(round 5). Each chip's accessible name is its allergen's name. Open, a "Contains" and a "Dietary"
small bold heading each head one line per item: the icon, 22px, then its name with any kind
("Cereals containing gluten (Wheat)"). "Allergens not yet reviewed" shows in place of the icons
when it applies.

### Building it (builder's call, within the above)

- **Plain pages.** `renderBoxPage` draws the card (with the surface and radius tokens added to
  `html-page-tokens.ts`). Onto it: `recovery-surface.ts` and the recovery answer pages,
  `renderDocument`'s users (then `renderDocument` goes), `trust-page.ts`,
  `connection-bootstrap-page.ts`, `spare-read-gate.ts`'s main-back page,
  `cloud-sign-in-callback.ts`, `setup-api.ts`'s placeholder and `customer-menu-public.ts`'s list.
  Each keeps its own content policy and its way of being served. The till's offline page and
  `apps/print-agent/src/setup-page.ts` take a copy of the shell's style (built in, as the offline
  page's seven tokens are today; the print agent imports no other Waitron package).
  `scripts/guide-page-tokens.test.ts` grows to compare every copy. A1795's measure-3 guard for
  this round refuses a whole HTML document string outside the shell and the two named copies (it
  says what it misses). Each PR shows every page it moves at laptop and phone width, light and
  dark, beside `pB-recovery-*.png`.
- **Hours.** The till's screens and their state move into one shared home both apps can import:
  a browser folder in `@waitron/workforce`, or a package of its own. They take the API through a
  seat, because the till's routes (`/api/attendance/…`) and the dashboard's
  (`/management-api/attendance/…`, `/management-api/me/attendance/…`) differ. Each app keeps its
  frame. The dashboard copies listed above go, with their 61 duplicated text keys merged. The
  dashboard keeps export (`attendance-export-dialog.ts`), the Hours page for a chosen person and
  Planned vs actual, and gains the manager's own link. `docs/developers/design-system.md` and
  both apps' guides change with it.
- **Dish details.** One facts block in `@waitron/ui`: `wt-dish-facts` grows the icon row, the
  chevron and the one-per-line list, or a piece beside it. It is used by `product-info.ts`,
  `draft-row-open.ts` and `sent-dish-sheet.ts`; `apps/till/src/widgets/dish-facts.ts` goes. The
  names come from one list in `@waitron/shared` (the guest wording's file or a neighbour), read by
  the till, the kitchen and pass boards, and the customer menu. The till's
  `allergen-names.ts` and `dietLabel` go.
- **Invoices.** One email dialog in `@waitron/ui` (or `@waitron/dashboard-kit` if the till can
  reach it), taking a send seat, so the till's app and the dashboard's API each send their own way.
  One identifier type and tax number field pair beside it, checking with
  `recipientIdentifierResult`. `apps/dashboard/src/widgets/invoice-tax-id.ts` goes, and the
  server's search refuses the same numbers the field does (`invoice-customer-tax-id.ts`).
