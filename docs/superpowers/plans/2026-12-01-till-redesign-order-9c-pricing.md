# The box prices a held order so Pay shows its amount under the Undo bar (after till redesign 9c-2)

Status: cleared by the watcher on 2026-12-01 at 10:21, with the three defaults below accepted; built on
`feat/n-till-order-9c-pricing`. Written 2026-12-01 against `feat/n-till-order-9c-2-bin-undo` at
`28f323fbfd`. Owner decision (2026-12-01 09:36, relayed by the watcher): "The box prices an unsaved order so Pay
shows the amount at once (about a day, its own PR after 9c-2)." Its own branch, cut from `main` once 9c-2 has landed.

## What staff get

After removing a dish that has not been sent, Pay at the foot shows the amount straight away while the Undo bar is
up, on venues with set menus or bill discounts too. Today Pay shows no amount there.

## Why Pay is blank today (read from the code; the first till test reproduces it)

- The **draft** is the table's dishes not yet sent to the kitchen. The till saves it to the box 0.4 s after each change
  (`DRAFT_SAVE_DELAY_MS`, `apps/till/src/state/draft-sync.ts:40`). 9c-2's Undo **holds** that save while the bar
  shows (`DraftUndo.remove`, `apps/till/src/screens/draft-undo.ts:62`), so Undo can put back the same dish under the same line id.
- With set menus or discounts, Pay shows only the box's own price for the draft (the **quote**;
  `till-table-order-screen.ts:1741-1786`). The quote comes from `GET /api/parties/:id/bills/:billId/draft-preview`
  (`apps/server/src/till-draft-routes.ts:131-143`), which prices the saved draft (`readDraftPreview`,
  `set-menu-draft-preview.ts:15-41`). While an edit is unsaved the till asks for no quote (`till-app.ts:14279-14290`,
  `draft-sync.ts:495-497`, `table-draft-preview.ts:47-52`).

Alternatives rejected. (a) Save at once and let Undo save the dish back: the box refuses a line id it no longer holds
(`order-drafts.ts:384`), and deleting a line also deletes its allergy ticks, which are linked to it by a foreign key that
removes them with it (`order-drafts.ts:1419`). (b) Let the till add up the price itself: this is what the quote exists
to avoid (`till-table-order-screen.ts:1746-1748`). (c) A GET that leaves out the removed ids: it is right only while
the screen is "the saved lines minus the removals". The till cannot know that, because a tap on an existing line keeps
its id (`draft-sync.ts:888-894`), so it would need a new flag in `DraftSync`.

## The shape: a quote for lines the till sends

**Box.** A new `POST /api/parties/:id/bills/:billId/draft-preview` with body `{ lines }`, each line in the
save's shape (`toDraftLineInput`, `apps/till/src/state/draft-lines.ts:19`). It answers today's `DraftPreview`.
- **Order of checks:** `requireSession` runs first, so a request naming the wrong person is refused before the body is
  read. Then come the party and bill-id checks and `checkZones`, all before any line check, so a till outside the zone
  cannot learn which ids a draft holds. The work runs in the same `deps.db.withWriteLock` turn as the GET (`:133-140`).
  The route passes `passive: true`, with one line at the route saying why: the quote records no "last seen" time for
  the device, as its GET twin does (`till-session.ts:224-240`). The other `passive: true` routes I checked are all GETs.
  The check that a change came from the box's own page already covers the route (`app.use("*", …)`, `boot.ts:1316`).
- **Shared line step.** In `order-drafts.ts`, move how the save turns an incoming line into a stored one (the set-menu
  fallback and `allowStale`, `:387-400`) into one helper. `saveDraft` and the new `readGivenDraftRound` both call it.
  `readGivenDraftRound` does the following, refusing with `management.request_invalid` and `field: "lines.N.<name>"`:
  - parses with `parseDraftLines` (`:1147`);
  - reads the open draft as `readDraftRound` does (`:286-296`);
  - refuses a line with no id, an id the draft does not hold, or an id named twice (as the save does, `:381-386`);
  - refuses a line whose menu item, variant, menu version or set menu differs from its stored line, so only quantity,
    options, extras, note and course can differ. A strange body therefore never reaches `offers.get(…)!`
    (`set-menu-draft-preview.ts:53`) to answer 500;
  - runs `requireCourses` (`:1196`), because a course change keeps the line's id.

  It skips the save's checks on places, which pricing flattens anyway (`shapeDraftRound`, `:341-348`), and its zone,
  set-menu and not-sold-separately checks. Every line's dish matches a stored line that passed those checks at its
  save, and pricing refuses whatever it cannot price. It then runs the second half of `readDraftRound` (`:298-320`),
  moved into one function both use. `readDraftPreview` takes an optional round in place of its call at `:27`.
- **Nothing is written.** Quote mode skips pricing's only write, `confirmLateDishes` (`working-order-pricing.ts:657-660`).
  The fresh read ran a check that compares every table before and after: the GET quote changed none, with set menus and a
  discount, while a real save changed `order_drafts` and `order_draft_lines`. Task 1 makes that check permanent.

**Till.** It asks only while the save is held: about one extra request per removal. Any change to the lines ends
the hold (`draft-undo.ts:123-134`).
- `drafts-api.ts`: `previewDraftLines(partyId, billId, lines, { signal })`.
- `draftPreviewAuthority` takes an optional held `{ key, lines }`: `key` is the removal number from `DraftUndo`, and
  `lines` are the screen's lines. The hold stands in for the saved-revision check (`table-draft-preview.ts:47-52`), and
  every other check stays. The till asks only when every line has a saved id; otherwise Pay stays blank as today.
- `TableDraftPreview`: the key is one of the fields `follow()` compares (`:88-97`), so a new removal cancels an answer
  still out. `#read` sends a POST when its target carries lines, and a GET otherwise. The lines live on the target, so
  the 3 s retry and Pay's `askAgain` resend the same lines. An answer is taken only for the current target, with the
  same bill, bill revision, draft id and draft revision (`:126-132`). An answer for an earlier removal, or one arriving
  after the bar closes, is dropped.
- **Failed or slow:** today's path applies: one more try after 3 s, then "price unavailable". Pay stays blank and still
  opens (`till-table-order-screen.ts:3123-3130`). The request goes only to the venue's own box, so no outside service
  sits on the sale's path (CLAUDE.md §5). Payment still saves the draft first and charges the box's figure.

## What it looks like

One visible change: Pay shows the amount under the Undo bar, as in the third phone of frame **bi**, "After removing"
(`~/waitron-campaign-shared/mockups/2026-11-26-till-handheld-redesign/bi-light.png`, `bi-dark.png`): "Pay €65.40"
under "Croquettes removed · Undo". No new wording in either language, and nothing for the guide.

## Tasks (each well under 100 tool calls; failing test first)

1. **Box: quote for given lines** (`order-drafts.ts`, `set-menu-draft-preview.ts`, `till-draft-routes.ts`). New
   `apps/server/src/till-api.draft-preview-lines.test.ts`:
   - **Compare with a save.** On a draft with a held whole-bill discount, and again with a set menu, POST the lines minus
     one dish; then save those lines and GET. Compare only what both calls compute the same way: `total`, `exact`,
     `discounts`, `menus` without `key`, and `lines` with each set-menu key replaced by its menu's position in
     `menus`. Keys and `draftRevision` are generated fresh on each call. Do not loosen the comparison beyond this.
   - **Writes nothing.** Read every table from `sqlite_master` before and after the POST and compare them. A control
     saves a draft and must show `order_drafts` and `order_draft_lines` changed. Add a closed-zone case with a late dish,
     reusing the closed-zone draft in `till-api.zone-closed.test.ts` (its GET quote, about `:936`).
   - **Refusals check the error code:** a missing id, an unknown id or a repeated id → `management.request_invalid`
     `lines.N.id`; a changed menu item → `lines.N.menuItemId`; another party's bill → `bill.other_party`; a till outside
     the zone gets the zone refusal, not a line refusal.
   - **Route lists:** add a row to the "session device (source)" group in `till-api.profile-actions.test.ts`, and a row
     plus a refusing case to `till-api.profile-zones.test.ts`. `till-api.session-person.test.ts` needs no `BLIND` or
     `BODIES` entry, because the sign-in is checked before the body is read. That guard is weaker than its name.
2a. **Till state** (`drafts-api.ts`, `table-draft-preview.ts`), with `table-draft-preview.test.ts` cases:
   - a held target sends its lines and takes the answer;
   - an answer for an earlier removal is ignored;
   - the retry resends the same lines, and a failure ends "unavailable".
2b. **Undo and screen wiring** (`draft-undo.ts`, the screen), with a new `till-table-order-screen.undo-price.test.ts`:
   - on a discount venue, Pay reads the box's amount while the bar shows, before `UNDO_SHOWN_MS` (it fails first);
   - a tap that raises a saved line's quantity, then a removal within 0.4 s, is priced at the new quantity;
   - a venue with no set menus or discounts sends no request.

   Add `previewDraftLines` to the test fakes that stub `getDraftPreview`: `till-app-set-menus.test.ts`,
   `till-app-table-unsent.test.ts`, `till-table-order-screen.set-menus.test.ts` and `…bill-discounts.test.ts`. The
   screen has 43 lines left under its limit (`scripts/product-file-size-limits.json:34`), so the logic stays out of it.

## Risk triggers (checked by reading)

It touches money shown before payment only: no VAT, invoices, record chain or filing. The answer's amounts carry no tax
rates (`working-order-pricing.ts:295-296`). The new handler calls nothing fiscal. The file it joins does, for the save
route (`withIssuanceTransaction`, `issueIfFullyPaid`, `till-draft-routes.ts:1,11`). The triggers it does touch are a
new till route and a new request between till and box, so it takes the full review path. Guards to run:
- the two route-list tests and `till-api.session-person.test.ts`;
- `scripts/write-path-tables.test.ts`;
- `scripts/product-file-size.test.ts` (`order-drafts.ts` is at 1,662 of 1,750);
- `scripts/errors-reachable.test.ts`;
- the quote cases in `till-api.set-menu-send.test.ts` and `till-api.zone-closed.test.ts`.

## Open points (defaults accepted by the watcher, 2026-12-01 10:21)

1. **Pay briefly blank:** for under a second when the bar closes, while the held save lands and its quote returns. Also
   briefly "price unavailable" if a save was already on its way when the removal happened. Both already happen after
   any edit today. Default: accept.
2. **A dish added under 0.4 s before the removal** has no saved id yet, so Pay stays blank for that bar. Default: accept.
3. **The instant amount after every edit, not only under Undo:** default no. Only Undo was asked for, and every edit
   would send another request to the box.

## Size

Production about 130 lines: box about 75, till about 55. Tests about 380 lines: box about 200, till about 180.
About a day to a day and a half.

## Changes after the fresh read (`plan-read.md`)

- **1 (Important):** added a shared helper that both the save and the quote use to turn an incoming line into a
  stored one; a line whose dish, variant, menu version or set menu differs from its stored line is refused; the list
  of save checks the quote runs and skips; and a `lines.N.menuItemId` test.
- **2 (Important):** the comparison now leaves out generated keys and `draftRevision`, and says exactly what it compares.
- **3 (Important):** "writes nothing" now compares every table, with a save as a control, plus a closed-zone case.
- **4:** added the till case for a quantity tapped up just before a removal.
- **5:** the reason for `passive: true` is corrected and stated once, at the route.
- **6:** recorded why the ids-only GET was rejected (alternative c).
- **7:** POST or GET by target; the retry resends the same lines; the brief "unavailable" moment is in open point 1;
  the test fakes are listed.
- **8:** zone check before any line check; an id named twice is refused; the own-page check is noted.
- **9:** task 2 is split into 2a (state) and 2b (wiring).
- **10:** the fiscal sentence now names only what the new handler calls.
- **Receipts:** the allergy-tick receipt now points at the foreign-key comment (`:1419`). I kept
  `DRAFT_SAVE_DELAY_MS` at `draft-sync.ts:40`, not 39: `sed -n 40p` prints that line.
