---
paths:
  - "apps/dashboard/**"
  - "apps/till/**"
  - "apps/setup/**"
  - "apps/customer-menu/**"
  - "apps/server/src/guide/**"
  - "packages/ui/**"
  - "packages/ui-core/**"
  - "packages/dashboard-kit/**"
  - "packages/dashboard-modules/**"
  - "packages/layouts/**"
  - "packages/*/src/dashboard/**"
  - "packages/*/src/setup/**"
  - "apps/server/src/i18n/**"
  - "apps/server/src/carry-on*.ts"
  - "apps/server/src/cloud-sign-in-callback*.ts"
  - "apps/server/src/connection-bootstrap*.ts"
  - "apps/server/src/customer-menu-public*.ts"
  - "apps/server/src/declaration-pages*.ts"
  - "apps/server/src/guide-*.ts"
  - "apps/server/src/handover-gate*.ts"
  - "apps/server/src/box-screen-page*.ts"
  - "apps/server/src/html-page*.ts"
  - "apps/server/src/page-theme*.ts"
  - "apps/server/src/recovery-administrator*.ts"
  - "apps/server/src/recovery-safe-mode*.ts"
  - "apps/server/src/recovery-go-live*.ts"
  - "apps/server/src/recovery-restore*.ts"
  - "apps/server/src/recovery-start-again*.ts"
  - "apps/server/src/recovery-surface*.ts"
  - "apps/server/src/removed-spare-page*.ts"
  - "apps/server/src/restricted-page*.ts"
  - "apps/server/src/setup-api*.ts"
  - "apps/server/src/spare-read-gate*.ts"
  - "apps/server/src/start-clock-waiting*.ts"
  - "apps/server/src/start-failure-*.ts"
  - "apps/server/src/trust-page*.ts"
  - "apps/server/src/waiting-*.ts"
  - "apps/print-agent/src/setup-page*.ts"
  - "packages/workforce/src/hours-ui/**"
  - "packages/fiscal-verifactu/src/custodian/**"
  - "packages/shared/src/content-languages*.ts"
  - "DESIGN.md"
  - "docs/design/**"
  - "docs/developers/shared-pieces.md"
  - "docs/developers/design-system.md"
  - "docs/developers/conventions-ui.md"
---

# Rules for screens, forms and the dashboard

The root `CLAUDE.md`'s rules still apply. Paths below are written from the repository root; links
are relative to this file.

## From §3: Screens, forms and the dashboard

- **[DESIGN.md](../../DESIGN.md) is the rulebook for anything a person sees** (owner, 2026-12-07): open
  the `docs/design/` file its list names for the screen and build from the drawings there. In
  DESIGN.md read the sections its list names beside that file, not the whole:
  write each kind of thing as Formats says, and draw each repeated piece with the shared component
  Patterns names; the
  [shared pieces list](../../docs/developers/shared-pieces.md) says where each piece is, and
  [design-system.md](../../docs/developers/design-system.md) how to use it in code. DESIGN.md and
  the files in `docs/design/` win where they disagree. Only the design-review lane edits them; a PR
  that changes a look writes
  a `Design rule change:` line in its description instead. A PR that adds, changes or deletes a
  shared piece updates its entries in the shared pieces list and design-system.md in the same PR,
  and the design-review lane may prune or reword them (watcher, 2026-12-07). Nothing guards it.

- **A dashboard item a person opens is a real link to an address that opens it** (owner, 2026-12-04, A1844).
  [Spec](../../docs/superpowers/specs/2026-12-04-items-open-as-links-design.md). Nothing guards it.

- **New or changed forms use [design-system.md](../../docs/developers/design-system.md) → Forms.**
  Mark required fields and put an error beside each invalid field. Keep the top free of a validation
  summary. Short forms show only inline field errors. Long forms also show one localized line above
  the buttons saying what failed, such as “1 field is not valid.” (owner, 2026-12-06, “Short: none;
  long: say what”, long-form rollout planned for A1888 cut 2). For an in-page form, use the 390 px
  check in Forms. Staff details is a long form, as the owner named it. Keypads, sign-in steps and
  single-field settings use short-form feedback. After a first invalid press, keep the action disabled until local checks pass.
  A field refusal appears beside its field. A field’s own message may say what to enter there
  (owner, 2026-12-06).
  Use the shared form message for a request refusal above the buttons. Guard:
  `scripts/shared-refusal-lines.test.ts`, weaker than its name: it counts simple literal
  `.error` selectors by file, so a new use of a counted rule can pass.
  A request refusal alone never disables the action (owner, 2026-09-29). Saves stay quiet and
  disabled until the draft changes, using `draftScopeFor`,
  `saveActionState` and a save-handler early return (owner, 2026-10-07, A331). Other actions stay quiet while awaiting a choice,
  selection or load, or barred by row state; use their own colour when actionable or sending (owner,
  2026-10-08, A416/A427). Exceptions are in the Forms contract; nothing guards these across screens.
  Short explanations fit in the placeholder without a “?” button (owner, 2026-10-03, A237,
  unguarded). A1856 uses visible help below the number field when its explanation would be cut
  short in the box. Inputs have semantic `name`s, never widget ids. Other dated decisions and the
  sign-in exception:
  [conventions-ui.md](../../docs/developers/conventions-ui.md).
- **A screen uses the shared piece for anything in the [shared UI catalogue](../../docs/developers/shared-pieces.md).
  A new shared piece lands with its first users.** Guard: `scripts/shared-ui-users.test.ts`, weaker
  than its name. [Limits](../../docs/developers/conventions-ui.md#shared-ui-pieces-land-with-their-first-users).
- **A screen does not draw its own form field**: a `<select>`, a `<textarea>`, or a text or file
  `<input>` comes from a field primitive; where none fits, add to one or add one (owner,
  2026-10-01). Guard: `scripts/native-form-fields.test.ts`, weaker than its name.
- **An address form offers suggestions in its street field through `wt-address-lookup`** when it
  has a provider. The field stays editable without one (owner, 2026-11-25).
  [Addresses](../../docs/developers/design-system.md#addresses).
- **A `wt-help-tooltip` outside the setup wizard carries `mode="help-mode"`**, so it shows only while
  help is on (owner, 2026-10-18, A582 design §7). Guard: `scripts/help-tooltip-mode.test.ts`, weaker than its name. What it misses is in [conventions-ui.md](../../docs/developers/conventions-ui.md).
- **A help bubble orients: the main points in a few short sentences, anything people would not find
  by trying, and a link to the guide for the rest** (owner, 2026-11-03, A1315). Write it from the
  code that does what it describes, never from memory. Nothing guards it.
  [Receipt](../../docs/developers/conventions-ui.md#a-help-bubble-orients).
- **A guide sentence earns its place by changing what staff do; never explain exceptions and corner
  cases the code handles by itself** (owner, 2026-11-04, A803 4b). Cut it, do not reword it. Nothing
  guards it. [Receipt](../../docs/developers/conventions-ui.md#a-guide-says-what-to-do-not-how-the-code-decides).
- **A screen change updates its guide in every language under `apps/server/src/guide/` (watcher, 22 Dec 2026).** Every section
  heading carries a shared `{#id}`; dashboard/till links use each app's `help-guide.ts`. Guards:
  `apps/server/src/guide-content.test.ts` and `scripts/guide-links.test.ts`, weaker than their
  names. [Limits](../../docs/developers/conventions-ui.md#root-receipts-moved-on-2026-11-02).
- **The till's screen of tables is "Tables" in English and "Mesas" in Spanish wherever a person
  sees its name; identifiers, keys and zone names keep theirs** (owner, 2026-12-07, A1900). Guards:
  `apps/till/src/i18n/tables-word.test.ts` and the screen-of-tables case in
  `apps/server/src/guide-box-word.test.ts`, weaker than their names.
  [Limits](../../docs/developers/conventions-ui.md#the-tills-screen-of-tables-is-tables-and-mesas).
- **Before treating a numeric field as whole numbers, follow its checks and wire conversion and try
  a fraction.** Receipt: [conventions-ui.md](../../docs/developers/conventions-ui.md).
- **Normalising a field while typing preserves the native selection.** Guards: the EN/ES caret cases
  in `wt-input.test.ts` and `wt-price-input.test.ts`; see
  [conventions-ui.md](../../docs/developers/conventions-ui.md).
- **Size a slotted element from the outer tree through `::part` and container units, never by a
  size `@container` query across the slot**: WebKit 27.2 did not match it, Chromium did. Nothing
  guards it. [Receipt](../../docs/developers/conventions-ui.md#size-a-slotted-element-from-the-outer-tree-not-by-a-container-query-across-the-slot).
- **A new dashboard dialog or page holding staged input takes a draft scope from `draftScopeFor` and has a `*.unsaved.test.ts`.** Nothing checks it across
  screens. See [design-system.md](../../docs/developers/design-system.md).
- **Resolve live content and receipt snapshots separately.** Filtering snapshots by enabled content
  languages hid recorded names.
- **A screen puts a refusal beside a field by what the error CARRIES, checked where it is thrown.**
- **A successful write followed by a failed refresh is a load failure, not a failed save.** Close the
  editor after the write succeeds, then refresh separately — a retained create form invites a
  duplicate submission.
- **Automatic dashboard reads are passive session activity.** Use the shared query controller or the
  request primitive's `passive` option, or polling keeps an unattended dashboard signed in. Observer
  callbacks assign snapshots; they do not rerun loaders that reset drafts.
- **A screen that shows a read's and an action's failure in one field remembers which one set it:
  the reads' recovery clears only a read's message, a reload that can finish after another action
  failed clears only a read's message, and a read's failure does not replace an action's**. Nothing
  guards it across screens. See
  [dashboard-live-updates.md](../../docs/developers/dashboard-live-updates.md).
- **A one-off reload beside a live subscription never replaces a snapshot whose read was sent after
  the reload's, and both paths apply the same replacement checks. A screen that does not number its
  reads keeps any snapshot delivered after the reload began.** Covered in
  `apps/dashboard/src/screens/devices-screen.test.ts` and, for numbered reads,
  `apps/dashboard/src/screens/payments-screen.bill-recovery.test.ts`; the receipt is in
  [conventions-ui.md](../../docs/developers/conventions-ui.md#a-one-off-reload-beside-a-live-subscription-keeps-the-newer-snapshot).
- **A value the till takes from its start read either refreshes through `setupRevision` or is listed
  as fixed until reload**, with why, in [conventions-ui.md](../../docs/developers/conventions-ui.md).
  Nothing guards it.
- **A background API client does not make POST requests passive.** Only GETs are marked passive;
  automatic pairing renewal uses its own authenticated route.
- **A module adds a Calendar view through `calendarViews` on its `DashboardContribution`, never by
  venue-service importing it, and never names its address words in `apps/dashboard/src/navigation.ts`**.
  Nothing guards the second half. See [conventions-ui.md](../../docs/developers/conventions-ui.md).
- **The dashboard banner is persistent identity chrome** — top of the page, full width, the taxpayer's
  legal name. The account menu sits at the trailing edge only when a session exists.
  [Detail](../../docs/developers/conventions-ui.md#root-receipts-moved-on-2026-11-02).
- **The dashboard and the till match the browser's `Accept-Language` when no language is saved.**
  Guard against a late locale response overwriting an authenticated person's language or an explicit
  choice.
- **A `wt-data-table` row-menu column is keyed `actions` and declared `pinned: "end"`** (owner, A155).
  Guard: `scripts/pinned-actions-column.test.ts`, weaker than its name. A data column must use another key.
- **A table row with an open or edit action opens from a click anywhere on it; only the links and
  controls inside it keep their own action** (owner, 2026-12-03, reversing A813). The one column
  whose blank space opens nothing is the Products list's Available (owner, 2026-11-24 spec §3, kept
  2026-12-03). Guard: `scripts/row-opt-out.test.ts`, weaker than its name.
  [Limits](../../docs/developers/design-system.md#primitives).
- **Markup a screen hands to `wt-data-table` as a cell is styled with `part=`/`::part()`, never a
  CSS class.** Guard: `scripts/data-table-cell-classes.test.ts`, weaker than its name.
  Receipt: [design-system.md](../../docs/developers/design-system.md#primitives).
- **Every colour, spacing, radius and font reads a declared `--wt-*` token; no hex, named colours,
  `rem` or `em`; system colours only inside `@media (forced-colors: active)`, which nothing guards.** Guards:
  `packages/ui/src/no-hardcoded-chrome.test.ts` (UI package only),
  `scripts/no-hardcoded-chrome-views.test.ts`, weaker than its name
  ([limits](../../docs/developers/conventions-ui.md#no-hardcoded-chrome)), and
  `scripts/style-token-names.test.ts`, weaker than its name.
- **App and package styles keep text upright**, including placeholders and inherited values (owner, 2026-11-24, A1570).
  Guard: `scripts/no-italic-styles.test.ts`, weaker than its name: it reads written CSS declarations as text.
- **Inherited field values use the shared cue** (owner, A1570). Keep “Same as…” and “(default)” out of inheritance wording.
  The closed By zone summary says “Same as the department” when the whole section inherits its settings (A2523, round 7).
  Guard: `scripts/inherited-value-wording.test.ts`, weaker than its name.
  [Limits](../../docs/developers/conventions-ui.md#inherited-value-wording).
- **Text in the brand colour reads `--wt-color-primary-text`; `--wt-color-primary` paints fills,
  lines and icons.** Guard: `scripts/primary-coloured-text.test.ts`, weaker than its name. What it misses is in
  [design-system.md](../../docs/developers/design-system.md).
- **A new `wt-*` primitive needs two specific tests**, not "some tests": a token-painting test, and an
  axe accessibility test in a sibling `*.a11y.test.ts` covering each distinct state in both themes.
- **A shared `wt-*` component's custom events are named `wt-*`, carry `detail`, and are dispatched
  `bubbles: true, composed: true` — and the triggering event is stopped with
  `event.stopPropagation()` before re-emitting**, or, for a composed trigger such as `input`, the
  consumer observes the change twice. App screens and app-owned components may name their own
  events plainly.
- **A till foot that draws its buttons in another order on a sideways phone reads the turn from
  `SidewaysFoot`, orders its buttons with `mainLast`, and marks its buttons with the attribute prefix
  it gives it**
  ([design-system.md](../../docs/developers/design-system.md#full-screen-panels-and-payment-controls)).
  Cost: on #5508 the guest's bill, then Pay and Paid, each redrew a focused foot button on the turn
  and dropped a keyboard or screen-reader user's focus to the page until review caught it. Guard:
  `apps/till/src/widgets/sideways-foot.test.ts`, weaker than the rule: it tests the controller and
  `mainLast`, not that every sideways foot uses them.

## From §4: Testing

- **A reopened polling dialog owns a new in-flight gate.** Reset it on close and guard its release
  with the request's generation, or an old read blocks the reopened dialog.
- **Position a native popover before its first paint.** [Detail](../../docs/developers/testing-guide.md).
