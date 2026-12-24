# A2364, pull request 1b: a saved, unsent order notices a change of unit

Design: [Units that belong together](../specs/2026-12-24-a2364-units-that-belong-design.md), section 4.
**Status: not built** (watcher, 24 December 2026, 14:20). The till already shows the new price and unit on the row, and the remaining case is too rare for about 130 lines and a new refusal. Pull request 4 shows the amount with its new unit in "The menu has changed" instead.
"The code" means the short unit name in `hardware_unit` (`kg`, `g`, `mg`; `l` and `ml` once pull request 1 lands), empty for anything else. "A draft line" is one unsent dish of a saved table order, a row of `order_draft_lines`. "Tried" means I built it and ran it on 24 December 2026 in a throwaway worktree of `11bc7e9ae0`, since removed. Everything else is from reading the file named.

**Where this plan departs from the design's first text (the design now says 1). The watcher confirms these before building:**
1. **No new column.** Each draft line already stores `menu_version_id`, the published menu it was priced from, and the box keeps every published menu whole, with each dish's unit. The box works the code out from there. So there is no venue reset, and this can land before or after pull request 1.
2. **An order already on the screen keeps today's window** when the menu changes, or when the zone's main menu does. That window shows both units and both prices, so nobody is asked to type the amount again.
3. **One case stays as it is today:** a dish taken back while its unit is unchanged, whose unit changes before it is sent again (section 7).
## 1. Reuse search
Searched `packages` and `apps` with `rg` for `orderDraftLines`, `menuVersionId`, `readRecordedDocuments`, `lineBlock`, `unit_changed`, `earlierPriceUnknown`, `fromDraftLine`, `placementOffer`, `offer_not_allowed`.

| Found | Use |
| --- | --- |
| `menu_version_id` on draft lines | As is. Saving, moving, merging and splitting carry it already |
| `readRecordedDocuments` (`packages/menu/src/menu-publication.ts:329`): old published menus, cached | As is |
| `lineBlock` and its `unit_changed` reason (`apps/till/src/state/menu-refresh.ts`), today only for an amount with too many decimals | One more condition |
| `placementOffer` (`packages/menu/src/placement-offer.ts`): finds a parked dish on the destination's menu, for the box and the till, and refuses different allergens | One more answer, `unit` |
| `earlierPriceUnknown`: "saved from an older menu" | Not enough: also set when only the price changed |

**Current design:** the "menu has changed" window and the mark on a blocked row (#831), and the refusal under "Where does it go?", as built on `main`. No drawing changes, so none is needed.
**Pieces used:** the row's mark (`draft-row.ts`), Remove and Keep (`flag-choice.ts`), the window (`basket-refresh-dialog.ts`), the amount field in the dish's details (`modifier-picker-fields.ts`), the refusal line of `order-destination.ts`. No new piece and no new words: "The quantity no longer fits its unit", with and without the dish's name, exists in every till language.
## 2. What it delivers, and whether it should exist
**Need:** today a saved `2`, meaning 2 kg, is read as 2 g once the dish is sold per gram, and the bill is wrong. Afterwards that line is blocked, and is not sent until someone types its amount or removes it. Only whole amounts slip through today: `0.35` is already blocked when the new unit has no decimals.

It is rare: a unit must be changed and published while an order sits unsent. For a saved line the window names the dish and its new total, but not the unit. A miss means a wrong invoice and a correction, so it is worth this small form and not a column. Showing the unit in the window is simpler, but leaves the wrong amount one press away and needs a drawing.
**A venue's own units need nothing:** they have no code, so Each to Portion, or one own unit to another, is not noticed, and neither has a size Waitron knows. No price, total or record changes.
## 3. What changes
- **Box, reading drafts:** a new `apps/server/src/draft-line-units.ts` compares the unit in the line's own menu with today's. When they differ, **or the dish is not offered now**, it sends `earlierUnit` with the line. Set menus, lines with no menu version and lines on today's menu are skipped, so an ordinary read loads nothing more. A version that lacks the dish sends nothing.
- **Till:** `lineBlock` answers `unit_changed` when `earlierUnit` is there and differs from the live dish's code. A dish not offered is still "not on the menu" and keeps its `earlierUnit`; back with the same unit, it is good.
- **Typing a different amount** clears `earlierUnit` and the old menu version, so the box prices the line from today's menu, **but only while the dish is on offer**. Off the menu, both stay. `adoptLine` clears `earlierUnit` too. The till never sends it back.
- **Taking back a sent dish** keeps that dish's own menu version when its unit differs or it is not offered now; otherwise none, as today.
- **Placing a parked order:** `placementOffer` answers `unit` when the two dishes, or their chosen sizes, have different codes, on the same menu entry too. The box refuses with `service_zone.offer_not_allowed` and reason `unit`, as it does for allergens. `placement-lines.ts` needs no change.
## 4. Every path

| Path | What happens |
| --- | --- |
| Save and reload a table order; hand it to another person or till | The same rows, read again: carried by `menu_version_id` (save and reload tried) |
| Merge bills, split, move to another table (`moveDraftsToBill`, `splitDraft`, `moveBillDraftsToParty`) | Rows are copied with their version: carried. Lines from two menu versions never merge |
| Take back a sent dish (`line-recall.ts`) | **Changes**, as above (tried: unit changed, and off the menu then back by another unit) |
| Parked counter order to a table or another counter, on the same menu or a different one | **Changes:** refused, nothing moves (all four tried; on `main` all four went through, one arriving as `2.000`) |
| Counter order to a named open bill | **Changes:** "Coffee: the quantity no longer fits its unit", from the till's own check or from the box's refusal (both tried) |
| Unsaved lines the till holds in memory after someone else changed the bill (`draft-sync.ts`, `candidate`) | Kept whole, menu version and `earlierUnit` included; put back, they are lines on the screen (departure 2) |
| Counter order in memory or parked; phone guests (`guest-order.ts:150`); live order-state event (`order-state-counts.ts`) | A counter order is not a draft line, and holds its own price and unit until placed; guests never write a draft line and cannot order a measured dish; the event sends counts, not lines. Need nothing |
| Sending | The box already refuses an old version, and the till leaves blocked rows out (tried: nothing was sent) |
| `bill-unsent`, `station-delete`, `course-delete`, `order-group-transfer`, `till-last-orders`, party allergies; offline copy | They read ids, places or amounts only; I found no offline copy of draft lines on the till. Need nothing |

**After a refused parked order nobody is stuck.** It stays at the counter, unlocked. Staff remove the dish and add it again, and the order goes (tried on the box, to a table and to a counter). If only the counter's own menu is still the old one, adding it again is refused again; the order goes without that dish (tried), which is then added at the destination.
## 5. The database shape
Nothing changes: no column, no migration, **no venue reset**.
## 6. The tasks
Command: `pnpm --filter <package> exec vitest run <file> -t "<case>" --maxWorkers=2 --reporter=default`. Write the test, see it fail as described, then change the code. I saw every failure below, except where marked.
### Task 1. The box says the earlier unit
Export a small "code of this dish or size" function from `placement-offer.ts`; add `draft-line-units.ts`; call it in `readOpenDrafts`; export `offersFor` and `DraftOffers`. **`order-drafts.ts` is at 1,741 lines with a cap of 1,750; mine reached 1,746.**
- `@waitron/server`, `src/order-drafts.db.test.ts`: save a line sold by `kg`, change the dish to Each and publish. Expect `kg` on that line and none on two unchanged ones; fails with `undefined`. An Each dish off the menu: expect `null`, fails with `undefined`.
### Task 2. The till blocks the line, keeps it and frees it
Files: `drafts-api.ts`, `draft-lines.ts`, `menu-refresh.ts`, `working-order-lines.ts` (a small `withAmount`), `working-order.ts`. **`working-order.ts` is at exactly 1,000 lines, the limit**; shorten the index check in `setLineQuantity` (999 when tried).
- `@waitron/till`, `src/state/draft-lines.test.ts`: `kg` to `g`, and `kg` to Each, are blocked; fails "expected undefined to be 'unit_changed'". Not offered, then back in `kg`: good; back in `g`: blocked. **Lower the amount while it is off the menu, then back in `g`: still blocked;** without the "on offer" condition it fails, saved with no version. In the menu window: fails "expected [] to deeply equal ['unit_changed']".
- `src/till-app-drafts-menu.test.ts`: open a saved `2` from `kg`, now sold by `g`. Send sends nothing; typing 2000 in the details frees it, and Send sends 2000. (Tried with the code only.)
- These pass **unedited** (tried): "keeps a not-offered line…", "keeps a weighed dish no longer offered…", and `menu-refresh.test.ts`.
### Task 3. Taken-back dishes and parked orders
- `@waitron/server`, `src/line-recall.db.test.ts`: send a dish by Each, change it to `kg`, take it back; and the same with it off the menu, then back by `kg`. Expect its own version and `earlierUnit: null`; both fail with `menuVersionId: null`.
- `@waitron/menu`, `src/placement-offer.test.ts`: another unit on the same entry, on another entry, and on the size only. Its fixture dishes need a `unit`; no expectation changes. (Tried with the code only.)
- `@waitron/server`, `src/party-move-bill.test.ts`: the four parked cases, nothing moved, then the dish retyped and placed. All four fail because the order is placed.
- `@waitron/till`, `src/till-app-device-zones.test.ts`, "open bill picker sends to a named order": two kinds, refused by the till and by the box; both fail "expected null to be truthy". `order-destination.ts` gets the words for `unit`; add it to the reasons in `packages/venue-service/src/errors.ts`.
- To finish, run `scripts/product-file-size.test.ts` (passed when tried), and typecheck `menu`, `venue-service`, `server` and `till`.
## 7. Risks, and what a reader should try
- **Known gap:** a dish taken back while still sold by the same unit is saved without a menu version, meaning "price it from today's menu", so a later change is not noticed. The same holds once an amount has been retyped. Saving today's version instead might open the window for taken-back dishes, a visible change. Not tried. A dish taken back while off the menu keeps its old version, so when it returns the till may show the "menu has changed" window, as for any saved line. Today it takes the new price silently.
- **Typing the same number again does not free the line.** If 2 really is right, staff remove the dish and add it again. **Blocking a good dish** is the fault to look for: sold out and back; off the menu and back; only the price changed; a size with its own unit.
- **What ran:** with the whole change, 11 server files (846 tests, after a slip in my own test edit was put right), 10 till files (1,250) and `placement-offer.test.ts` (15) passed. No whole suite was run, and the speed of reading an old menu was not measured.
## 8. Size
The trial added 129 lines of product code, 42 of them the new file, and about 440 of tests with debugging in them. It is not smaller than the first version: one shared rule replaced two, but the "on offer" and taken-back cases came in.

Land-check:
product: 85-140
tests: 180-380
files:
- apps/server/src/draft-line-units*.ts
- apps/server/src/line-recall*.ts
- apps/server/src/order-drafts*.ts
- apps/server/src/party-move-bill.test.ts
- apps/till/src/api/drafts-api.ts
- apps/till/src/screens/order-destination.ts
- apps/till/src/state/draft-lines*.ts
- apps/till/src/state/menu-refresh*.ts
- apps/till/src/state/working-order*.ts
- apps/till/src/till-app-device-zones.test.ts
- apps/till/src/till-app-drafts-menu.test.ts
- docs/superpowers/*
- packages/menu/src/placement-offer*.ts
- packages/venue-service/src/errors.ts
## 9. Who lands it
**The watcher's landing gate.** No file above matches `~/waitron-campaign-shared/landing/fiscal-paths.txt`, and no sale line, invoice or tax record is touched. Existing words appear in new cases, so the watcher says whether lane P must look first.
