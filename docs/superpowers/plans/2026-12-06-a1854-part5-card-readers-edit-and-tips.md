# A1854 Part 5 — Card readers: editing a reader, and tips on Venue settings (plan)

Status: draft for the watcher's approval. Spec:
[2026-12-04-a1854-card-readers-design.md](../specs/2026-12-04-a1854-card-readers-design.md), Part 5
(frames `r13.png` and `r14.png` in `~/waitron-campaign-shared/mockups/2026-12-04-a1854-card-readers/`;
the owner answered "Yes, as drawn (Recommended)" to frame questions 9 and 10). Parts 1–4a landed as
#5270, #5273, #5307, #5311, #5318 and #5327; 4b is #5339. Not fiscal; no migration.

**What a manager can do when this lands:** open a reader's Edit and see, besides its name and the
"Prints its own slip" switch, which devices and which device profiles use it, with a link to Device
profiles to change that; and turn tips on or off in a Payments box on Venue settings → Venue, saved
on its own, while the Card readers page keeps only the Prepare-box test-accounts switch.

**Review path.** PR 5a (edit) is the light path. PR 5b (tips) moves a setting guarded by a permission
to another page and changes who reaches it through the dashboard, so it takes the full review path
(hourly review 2026-12-05 16:53, recorded on the queue item).

## What is there today

- **Edit** is `payments-screen.ts` `#renderEditor()` (lines 2441–2520): heading
  "{Edit card reader}: {name}" (`payments.edit_reader`), a `wt-input` Name, a `wt-switch`
  "Prints its own slip automatically" (`payments.prints_own_slip_automatically`, no hint), footer
  Cancel / Save (disabled until a change, `saveActionState`). The switch's label key is also the
  settings-search entry (`payments-screen.ts:95`, field name `prints-own-slip-automatically`;
  `dashboard-app.search-reader-settings.test.ts`).
- **Who uses a reader:** the readers list answer (`GET /management-api/payments/readers`,
  `apps/server/src/payments-readers-routes.ts:40-90`) gives each reader `usedBy: {name,
  fromProfile}[]`: active devices whose chosen reader, or whose profile's default reader, it is. It
  does not name profiles. A profile's readers are `device_profiles.card_readers` `{ids, defaultId}`
  (`packages/payments/src/device-readers.ts:104-112`); the dashboard reads them one profile at a
  time (`getProfileReaders`, `apps/dashboard/src/api/payments-api.ts:269`).
- **Tips and test accounts** are one panel, `apps/dashboard/src/screens/payments-settings-panel.ts`
  ("Settings", two switches, one Save), placed under the reader table (`payments-screen.ts:2596`),
  saved by `PUT /management-api/payments/settings`, which requires both `tipsEnabled` and
  `testProviders` (`apps/server/src/payments-provider-settings-routes.ts:92-117`) under
  `PAYMENTS_MANAGE`, which is `hardware.manage` (`apps/server/src/payments-api-deps.ts:40`;
  `payments-api.ts:76-91`). The panel also tells the page whether card payments are simulated
  (`payment-simulator-changed`), which draws the banner at the top of Card readers
  (`payments-screen.ts:2588-2594`).
- **Venue settings** panels are `CORE_SETTINGS_PANELS` (`apps/dashboard/src/screens/venue-settings-panels.ts`),
  each with `requiresPermission`; the app shows a panel when the session holds it
  (`dashboard-app.ts:2885-2887` `#mayOpen`, `:2908`). The Venue settings page itself opens with
  `venue.view` (its nav item names no permission, so `#mayOpen` falls back to `venue.view`,
  `dashboard-app.ts:361`, `:2886`). Defaults: `venue.view` supervisor and manager,
  `hardware.manage` manager (`packages/identity/src/permissions.ts:22`, `:28`).
- The guide's "Enable tips or a test account" (`apps/server/src/guide/en/modules.md:16-23`, and
  `es/`) sends people to Card readers → Settings for both.
- `payments-screen.ts` is 2,714 lines of its 2,750 cap (`scripts/product-file-size-limits.json`).

## PR 5a — Edit (r13)

### Task 1 — the server names the profiles that list a reader

In the readers list route, read every profile's `id`, `name` and `card_readers` once in the same
transaction and add `profiles: string[]` to each reader: the names of the profiles whose `ids` hold
it, in name order (see Q1). `ReaderRow` in `payments-api.ts` gains `profiles`. One query for all
readers, not one per profile. Route test in `payments-api.test.ts` (or the readers routes' own test
file, whichever holds the `usedBy` cases): a reader listed by two profiles, one listed by none, a
profile listing a reader that is not its default.

### Task 2 — the edit dialog

- Heading "Edit {name}" (`payments.edit_reader` becomes a fill string; es "Editar {name}"; ca and
  va to match).
- Switch label **Prints its own slip** with the hint "The reader prints the card slip itself, so
  the till doesn't print one." as the `wt-switch` description (es "Imprime su propio justificante" /
  "El lector imprime el justificante de la tarjeta, así que la caja no imprime ninguno."; ca and va
  to match). Rename the key to `payments.prints_own_slip` and keep the search field name
  `prints-own-slip-automatically` (it is an id, not words); the settings search then finds the new
  label.
- Under it a bold **Used by** label, then read-only lines:
  - "{devices} · chosen on the device" for the reader's `usedBy` entries with `fromProfile: false`;
  - "{profiles} · device profiles" for its `profiles`;
  - the part after the dot muted; names joined with `Intl.ListFormat` conjunction in the current
    locale, as `printer-delete-copy.ts:81` does; each line only when it has names; muted "None"
    (the list's existing word) when both are empty.
  - then **Change in Device profiles**, a real link to the Device profiles page (`href`, so
    Ctrl-click opens a new tab, the owner's A1844 rule); a plain click goes through the
    unsaved-changes question like any leaving, as `connectProviderButton`'s link does
    (`apps/dashboard/src/screens/card-provider-needed.ts:7-13`, `wt-button` `href`).
- The Used by section and its styles live in a new `apps/dashboard/src/widgets/reader-used-by.ts`
  render function, so the screen stays under its cap; if the screen still passes 2,750 lines, the
  editor's render moves to `apps/dashboard/src/widgets/reader-editor-dialog.ts` too (state stays in
  the screen).
- Footer unchanged: Cancel, Save disabled until a change.
- **Tests:** heading, label and hint, both Used by lines with their muted parts, "None", the link's
  `href`, in `payments-screen.test.ts` (or `payments-screen.save-state.test.ts` beside the editor's
  cases); the renamed label still found by `dashboard-app.search-reader-settings.test.ts`; the
  link's leaving question in `payment-readers.unsaved.test.ts`.
- Guide: the Card readers section in `printers.md` (en, es) names "Prints its own slip" and the
  Used by lines where it describes Edit.

## PR 5b — tips on Venue settings (r14)

### Task 3 — each switch saves alone

`PUT /management-api/payments/settings` takes `tipsEnabled` and `testProviders` as each optional,
at least one present (`management.request_invalid` with `field: "tipsEnabled"` when neither); a
field left out keeps its stored value. Same permission, revision check and prepare-only refusal as
today; the simulator is re-applied only when `testProviders` was sent and changed. Route tests: tips
alone leaves test accounts as stored and the reverse; neither is refused; a stale revision is still
refused; a session without `hardware.manage` is still refused for each.

### Task 4 — the Payments box on Venue settings → Venue

- New `apps/dashboard/src/screens/venue-payments-panel.ts` (`dashboard-venue-payments-panel`): a
  box titled **Payments** with the switch "Offer tips at the till", hint "Staff can add a tip when
  taking a card payment." (es "El personal puede añadir una propina al cobrar con tarjeta."; ca and
  va to match), and Save at the box's bottom right; it sends `tipsEnabled` alone. It follows the
  other Venue panels' shape (`venue-privacy-panel.ts`: `wt-card`, `draftScopeFor`, unsaved-changes,
  out-of-date refresh keeping the person's change).
- In `CORE_SETTINGS_PANELS` between Defaults and Privacy, `tab: "venue"`, `requiresPermission:
  "hardware.manage"` (the server's gate), never read-only: whoever sees it may save it.
- Who reaches it: see Q2.
- **Tests:** its own `venue-payments-panel.test.ts`, `.unsaved.test.ts` and `.a11y.test.ts` as its
  siblings have; the panel order and its absence without `hardware.manage` in
  `venue-settings-screen.test.ts`.

### Task 5 — Card readers keeps only the test-accounts switch

- `payments-settings-panel.ts` keeps only "Use card providers' test accounts", sending
  `testProviders` alone, and draws nothing on a box that is not a Prepare box (it still reports
  `payment-simulator-changed`, which the banner needs). Its "Settings" heading stays (r14 draws the
  switch "under the banner" with no frame of its own: see Q3).
- Tips strings leave the Card readers panel; its tests lose the tips cases, which move to the new
  panel's tests with the same strictness (listed under "Changed test checks").
- Guide: "Enable tips or a test account" splits: tips on **Venue settings → Venue → Payments**; the
  test accounts stay on Card readers (en, es). Help-guide anchors that point to `#payment-settings`
  are checked.

## Order and size

PR 5a: Tasks 1–2. PR 5b: Tasks 3–5. Each works alone. Every PR shows its screens beside r13/r14,
light and dark, with the differences listed (for 5b also Venue settings at phone width).

## Questions

- **Q1 — which profiles count as "device profiles" in Used by?** (a) **recommended:** profiles whose
  list of readers holds it (what the paired step's ticks and Device profiles set); (b) only profiles
  whose default reader it is (the ones whose devices take it without choosing).
- **Q2 — who reaches the tips switch?** Today anyone holding `hardware.manage` changes tips on Card
  readers. Venue settings opens with `venue.view`. With the default roles both are managers, so
  nothing changes; a custom role with `hardware.manage` and no `venue.view` would lose tips.
  (a) **recommended:** Venue settings also opens for a session holding the permission of any of
  its boxes (here `hardware.manage`), showing only the boxes it may see; (b) leave the page on
  `venue.view` and say in the PR that such a custom role loses tips.
- **Q3 — where the test-accounts switch sits on Card readers.** (a) **recommended:** its box moves to
  the top of the page, straight under the "Card payments are simulated" banner, as r14's question
  said; (b) it stays where the old Settings box was, under the table.
- **Q4 — two PRs** (5a light, 5b full review). (a) **recommended:** two; (b) one, all on the full
  path.
