# A1887: a till that takes payments but not orders can reopen a printed bill for payment

Status: plan for approval (lane L, 2026-12-06), from `main` at `ad5e0c7db7`. One pull request,
server only. It changes **who may issue** the corrective that Reopen bill files, so the owner lands
it. No record, hash, chain, number, series or stored line changes, and no migration.

**The owner's words** (5 Dec, relayed to lane E 11:17): "we need to be able to reopen the bill (ie
issue a corrective) and proceed to let the customers pay however they want"
(`~/waitron-campaign-shared/desk/done/20261205-0500-e-a1747-presented-pay.md:33`). Those words are
about reopening in general. Applying them to a till that takes payments but not orders is the
watcher's reading (6 Dec, 04:57), not the owner's, which is one more reason the owner lands this.
Lane E's #5222 (open, till files and docs only) does the reopen on tills that take orders. The
watcher agreed at 04:57 that #5222 offers only whole-bill payment on a till that takes payments but
not orders; a small lane E follow-up offers every way to pay there once this lands.

How claims were checked: "read" means I read the code at that line. Two things were run, both on
`main` at `ad5e0c7db7`: the current tests named in §5
(`pnpm exec vitest run src/till-api.profile-actions.test.ts src/full-invoice-reissue-api.test.ts src/split-after-print.test.ts -t "<the seven names>"`
in `apps/server`: 7 passed), and the kitchen-notice probe in §3.

## 1. What a person gets, and what they do not

A venue sets up a device profile (the settings a group of tills share) that **takes cash** or
**takes cards**, but not **takes orders**, for example a till by the door that only takes payment.
Today, when guests at a table with a printed bill decide to split it, that till cannot reopen the
bill: the server refuses. Once this lands, the server lets that till reopen the bill. Reopening
cancels the printed receipt with a corrective receipt and puts the same dishes back on an open bill.
The till can also take a payment for chosen dishes on a printed bill, which reopens the bill the same
way first. Lane E's follow-up then shows every way to pay on that till.

What it does **not** do: that till still cannot stop dishes the kitchen has not served (**Stop these
dishes and reopen** still needs **takes orders**). It cannot change the customer on a bill or swap a
receipt for a full invoice. It cannot add, remove or move dishes except by paying for them. A bill
with dishes not marked served is still refused as it is today. No till screen changes in this pull
request.

## 2. The rule

The three **payment actions** are the profile settings that let a till take money: `take-cash`,
`integrated-card-payment` and `hand-keyed-card-payment` (`packages/layouts/src/device-types.ts:37-48`).
The till already treats "holds any of the three" as "may take payment"
(`#canPayFromFloor`, `apps/till/src/till-app.ts:8695-8701`). No starter profile lacks `take-orders`
(`packages/layouts/src/device-profile.ts:95-161`), so only a profile the venue makes is affected. A
kitchen display never holds a payment action (`device-profile.ts:21-25,38`), so it gains nothing.

A new helper beside `assertTakesTender` in `apps/server/src/device-session.ts`,
`assertMayReopenPrinted(device, { stopsDishes })`: it passes when the profile allows `take-orders`,
or when `stopsDishes` is false and the profile allows any payment action. Otherwise it refuses
`device.forbidden_action` with `action: "take-orders"`, the code and parameters refused today
(`device-session.ts:328-337`). Like `assertProfileAction`, it lets a request with no device
binding (`null`) through (`device-session.ts:333`). That matters for Pay for items, whose
`reopenIfPrinted` takes `DeviceBinding | null` (`pay-for-items.ts:411`), and is no wider than the
`take-orders` check it replaces there. The till already has words for the refusal: "This device's
profile doesn't allow that." / "El perfil de este dispositivo no lo permite."
(`apps/till/src/i18n/codes.ts:991-994`). They say what failed and nothing else.

**Reopen bill** (`POST /api/working-orders/:id/split-after-print`,
`apps/server/src/till-drawer-and-cancel-routes.ts:144-175`). Today the route checks for `take-orders`
when it reads the sign-in (`:146`), then the zone (`:150`), then the body (`:151-156`). The new route
keeps that order for every refusal that exists today:

1. Read the sign-in with no action, then call `assertRequestDevice`, as the payment route does
   (`bill-payments-api.ts:428-429`). The request must still prove it comes from that till.
2. `assertMayReopenPrinted(session.device, { stopsDishes: false })`: a till with neither order taking
   nor a payment action is refused here, where it is refused today.
3. `gateZones` (`:150`), then read and check the body, both unchanged.
4. Only when `stopUnserved` is true: `assertMayReopenPrinted(session.device, { stopsDishes: true })`.

So the only new refusal comes last. A till that takes payments but not orders, sending
`stopUnserved: true`, is refused `device.forbidden_action` / `take-orders` after the zone and body
checks and before the bill is read or anything is written.

**Pay for items on a printed bill** (`apps/server/src/pay-for-items.ts:405-450`). `:428`'s
`assertProfileAction(device, "take-orders")` becomes `assertMayReopenPrinted(device, { stopsDishes: false })`.
This path never asks to stop dishes. It calls `reopenToSplitIn` without `stopUnserved`
(`:431-438`), which defaults to false (`split-after-print.ts:116`). With it false, a bill with any
dish not served is refused `bill.unserved_dishes` (`split-after-print.ts:161-174`), so
`stopHeldDishes` (`:120`) and `takeOffCopies` (`:131`) receive an empty list. The kitchen step that
every reopen also takes is covered in §3. Moving the chosen dishes to a bill of their own is the
same move this till already makes on an open bill (test "pays for items on an open bill on a till
without take-orders", `till-api.profile-actions.test.ts:1400`). The invoice choice still needs
`take-orders` (`pay-for-items.ts:471`), and so does a basket or invoice on a payment
(`bill-payments-api.ts:454,480`). Neither changes. The doc comment at `pay-for-items.ts:502-509` is
updated to match.

**Full invoice on a printed receipt** (`apps/server/src/full-invoice-reissue-api.ts:88,106`): out of
scope; see D2.

## 3. What does not loosen

- **The kitchen is not told to stop anything.** Every reopen also calls `abandonPlacedOrder`
  (`working-order-counter.ts:392-428`, called at `split-after-print.ts:129`). It sends the kitchen a
  "void" notice for each line, extras included, that was sent but has no served time and whose sent
  quantity is above its served quantity (`:397-415`). The unserved-dish refusal looks only at
  top-level dishes and subtracts cancelled quantities (`meal-end.ts:259-299`), so the two could in
  principle differ. By reading, the shapes I could find do not differ:
  - Marking a dish served also marks its extras served, in proportion, with the same served time
    (`working-order-serving.ts:289-302`).
  - Cancelling part of a sent dish lowers the kitchen ticket's quantity to what is left, extras
    included, or deletes the ticket (`line-service-cancel.ts:145-161`). The sent quantity then equals
    the served quantity.

  **Probe run.** In a throwaway checkout of `ad5e0c7db7` (`git worktree add --detach` in a
  `mktemp -d` folder, removed after), I added three cases to `split-after-print.test.ts`'s "Reopen bill
  stopping the dishes that never came" block. Each counted the bill's `kitchen_notices` rows of kind
  `void` before and after a reopen with `stopUnserved` off. The command, in `apps/server`, was
  `pnpm exec vitest run src/split-after-print.test.ts --reporter=default -t "PROBE|takes off the unserved portion of a dish and its extras"`.
  - **P1:** a Steak with a Croquettes extra, served and printed: before `[]`, after `[]`.
  - **P2:** two Steaks with extras, one cancelled unserved and one served: one void before (the
    cancel's own) and the same one after.
  - **P3:** a Tarta served, plus a started Steak with an extra cancelled keeping its charge, printed
    with Print anyway: one void before and the same one after.

  The failing case would have shown an extra void row after the reopen. The control was the existing
  test "takes off the unserved portion of a dish and its extras, keeping the served one"
  (`split-after-print.test.ts:1341`), run in the same command. It reopens with stopping on and asserts
  two voids read through the same query, so the query does see them. 4 passed.

  This runs the same whichever till reopens, so it is not new with this change. Moving a served line
  between bills (`line-service-state.ts:152-159`, `working-order-transfer.ts:652`) is a shape I did not
  probe. **Recommendation (D5): no extra server guard.** N1 asserts that no void is written for a
  dish with an extra, and any shape found later would affect order-taking tills equally.
- **Which areas a till serves:** `gateZones` stays on both routes (`till-drawer-and-cancel-routes.ts:150`,
  `bill-payments-api.ts:573,599`). Its checks run on the till's profile, whatever actions it holds.
- **The table's revision and who is editing the bill:** `guardBillParty` and `requireBillEditors`
  still run before the reopen (`pay-for-items.ts:429-430`).
- **Cash drawer:** neither reopen path opens a drawer. A search of `split-after-print.ts`,
  `split-after-print-money.ts`, `cancel-credit.ts` and `pay-for-items.ts` finds no use of "drawer".
  The payment that follows still checks `assertTakesTender` and `assertTakesCash`
  (`device-session.ts:355-377`, `bill-payments-api.ts:437,602`).
- **Who the person must be:** unchanged (D3; superseded 2026-12-06 by #5365, see D3). Reopen bill asked for no person permission when this plan was written
  (`till-drawer-and-cancel-routes.ts:146` named none). The corrective names the signed-in person (`packages/core/src/correction-reopen.ts:42`), as the test
  "needs no sale.rectify, and names unserved dishes first" (`split-after-print.test.ts:373`) shows.
- **The corrective itself:** it is built by `creditWholeInvoice` (`cancel-credit.ts:87-156`) and
  `recordCorrection`, from the invoice and the request settings. None of `cancel-credit.ts`,
  `split-after-print*.ts`, `correction-reopen.ts` or `record-correction.ts` reads a profile action. A
  search for `profileAllows|assertProfileAction|capabilities|DeviceBinding` returns nothing. So the
  corrective is the same whichever till issues it. The pull request touches only `apps/server/src`, so
  `computeHuella`, the chain, numbering and the record builders stay as they are. The golden hash test
  (`packages/fiscal-verifactu/src/write-path.e2e.test.ts`) and `inmutabilidad.test.ts` pass with no
  edits.

## 4. Where it changes

`device-session.ts` (+~15 lines, the helper), `till-drawer-and-cancel-routes.ts` (~10 lines changed),
`pay-for-items.ts` (1 line plus its doc comment). About 25 product lines. No schema or migration file,
no `packages/` file and no till file is touched.

## 5. Tests

Tests go in `apps/server/src/till-api.profile-actions.test.ts`, the file that checks which profile
action each route needs. Each property is tested once. What the corrective files, and how the copies
are made, stay with `split-after-print.test.ts` and are not tested again. Written first and seen to
fail.

New:

- **N1** "reopens a printed bill on a till that takes payments but not orders, filing its corrective
  and telling the kitchen nothing". It runs once for each payment action, on a profile holding only
  that action. It uses a table bill with a dish that has an extra, served and printed. The file's venue
  has no extras list yet, so the setup adds one, as `split-after-print.test.ts:111-125` does. It
  asserts:
  - 200 and a `correctiveNumber`;
  - the printed bill `abandoned`, and one more sale on file;
  - no `kitchen_notices` row of kind `void` for the bill (the §3 property).
- **N2** "refuses Stop these dishes and reopen on a till without take-orders, writing nothing".
  Setup: a table bill of a Caña and a Flan, both sent to the kitchen, the Caña marked served and the
  Flan not, printed with Print anyway, nothing paid and not handed over. That is the case where
  stopping is allowed (`canStop`, `split-after-print.ts:169-172`). A profile holding only `take-cash`
  sends `stopUnserved: true`. It gets 403 `device.forbidden_action` / `take-orders`, the bill stays
  `placed`, and the bill, sale, service-cancellation and void-notice counts are unchanged. Control in
  the same test: a profile with every action sends the same request and gets 200, which shows the
  request would have stopped the Flan.
- **N3** "refuses Reopen bill on a till that neither takes orders nor takes payment, writing nothing". A
  profile with no payment action and no `take-orders` sends `{}` and gets `device.forbidden_action` /
  `take-orders`. Nothing is filed.
- **N4** "refuses Pay for items' preview on a printed bill on a till that neither takes orders nor takes
  payment". The preview is the only Pay for items request that reaches this check without a payment
  action: the payment itself is refused earlier by `assertTakesTender` (`bill-payments-api.ts:602`).

The five existing tests lane E named (all on `main`; the receipt is lane E's
`payments-only-named-gates.log`):

| Test | Becomes |
| --- | --- |
| `full-invoice-reissue-api.test.ts:460` "refuses a till whose profile lacks take-orders, writing nothing" | **Stays** (D2) |
| Route map row (`:240`) "refuses POST …/split-after-print without take-orders" | **Moves**: the row leaves `ROUTES`. The route joins `EXTERNAL_ACTION_ROUTES` (`:526`) as its own entry with proof `matching request (source)`, `actions` set to `take-orders`, `take-cash`, `integrated-card-payment` and `hand-keyed-card-payment`, and a `basis` naming N1, N2 and N3. Its single-action refusal is now N3, and the stopping refusal N2 |
| `:1212` "takes a presented bill's cash payment on a till without take-orders" | **Stays** |
| `:1307` "refuses Pay for items on a printed bill on a till without take-orders, reopening nothing" | **Changes** to "pays for items on a printed bill on a till without take-orders, reopening it": 200, the printed bill `abandoned`, a corrective and the item's ticket on file. The refusal moves to N4 |
| `:1318` "refuses its preview the same way" | **Splits**: becomes "previews it the same way, writing nothing" (200, counts unchanged); the refusal moves to N4 |

The Pay for items preview's `EXTERNAL_ACTION_ROUTES` entry (`:527-532`) also changes. Its `actions`
become the same four, and its `basis` names the changed `:1318` test, N4, and the unchanged
invoice-choice test it already names. The `actions` field is a declaration typed against
`ProfileAction` (`:520`), not a behaviour check: the named tests are the evidence.

All four changes (the moved route-map row, the changed `:1307` test, the split `:1318` test and the
preview entry) go in the pull request's "Changed test checks". The inventory walk (`:933`, "classifies every mounted till …
route and checks its declared device proof") still sends each route without the till's proof and
with another till's, and expects `device.unauthorized`. It reads both `ROUTES` and
`EXTERNAL_ACTION_ROUTES` (`:986-1001`), so it still covers Reopen bill after the move, and it fails if
the new route drops `assertRequestDevice`.

**Deletion controls**, each run once and its failure recorded in the pull request:

- Make the helper accept `take-orders` only, as today, and N1 fails (it is also N1's first red run).
- Drop step 4 from the route, and N2 fails with 200. _(2026-12-06: since the `canStop` fix it fails
  with `409 bill.unserved_dishes`, `canStop: false`, the service's own refusal.)_
- Make the helper pass when no action matches, and N3 fails.
- Restore `take-orders` at `pay-for-items.ts:428`, and the changed `:1307` test fails.
- Remove the helper call there, and N4 fails.

## 6. Decisions for the watcher and owner

- **D1. Which actions count:** any of the three payment actions. `close-deferred` (closing a bill as
  owed, `deferred-close-api.ts:152`) does not count, because it takes no money. *Recommend as stated.*
- **D2. Full invoice on a printed receipt stays with order taking.** Swapping a receipt for a full
  invoice files two records and records a customer's tax details. It is a choice of document, not a way
  to pay, and the same customer details need `take-orders` everywhere else (`pay-for-items.ts:471`,
  `bill-payments-api.ts:454`). On a till that does not take orders, a payment's document already
  follows the bill's choice (`apps/server/src/guide/en/table-service.md:1426-1428`). *Recommend out of
  scope.* Bringing it in would change the two checks at `full-invoice-reissue-api.ts:88,106` and the
  test at `full-invoice-reissue-api.test.ts:460`.
- **D3. No new person permission.** _(Superseded 2026-12-06: on the owner's "Those permissions should
  be merged", #5365 made Reopen bill ask the person for `payment.take` on every till, and the till
  hides it from a person without it; see `2026-12-06-a1887-permissions-merge.md`. #5325 keeps that
  check and adds this plan's device rule beside it.)_ Reopen bill asks none today on any till. *Recommend keeping it
  that way*: the payment that follows still needs the `payment.take` permission
  (`bill-payments-api.ts:428`). The alternative is to require `payment.take` only on this path. That
  refuses with `authorization.not_permitted`, whose Reopen bill words describe an approver
  (`apps/till/src/i18n/strings.ts:2718`), so it would need new words. The cost of not requiring it: on
  a payments-only till, someone without `payment.take` could file the corrective and then be unable to
  take the payment. The bill is left open for someone who can. D4 closes that on the till.
- **D4. For lane E's follow-up, not this pull request:** on a till without `take-orders`:
  _(2026-12-06: #5365 offers Reopen bill only to a person holding `payment.take`, and #5325 answers
  `canStop: false` to a device without `take-orders`, so the till does not offer Stop these dishes
  and reopen there. The Pay window on a printed bill still offers such a till only the whole bill,
  `bill-pay-dialog.ts` `wholeAsPrinted`.)_
  - offer Reopen bill (and Pay for items on a printed bill) only to a person holding `payment.take`,
    the till's own rule for offering payment (`#canPayFromFloor`, `till-app.ts:8695-8701`);
  - do not show **Stop these dishes and reopen**, its sentence (`strings.ts:2711-2713`), or
    **Full invoice**. The server refuses both.
- **D5. No server guard on the kitchen step** (see §3). *Recommend as stated*: the probe found no added void
  in the three shapes tried, N1 pins the dish-with-an-extra shape, and the step is shared with
  order-taking tills.

## 7. Size

About 25 product lines and about 180 test lines, in one pull request. No migration: no schema,
`packages/db` or migration file changes. It is a fiscal authority change, so the owner lands it. It
can be built now. It does not touch #5222's files.
