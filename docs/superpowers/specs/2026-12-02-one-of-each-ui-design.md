# One of each in the interface — design

Status: the split, the order and the five measures below were decided with the owner on 2026-12-02
("go"). Each design round adds its own decisions here, or in a spec of its own linked from here.
Anything marked "builder's call" or "my call" is not the owner's.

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
2. **Shared pieces are built and never adopted.** `wt-selecting-header` and `wt-step-sheet` are used
   only by the demo page; `wt-dish-facts`, `wt-data-table-message` and `DocumentPrinterForm` by
   nothing.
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
