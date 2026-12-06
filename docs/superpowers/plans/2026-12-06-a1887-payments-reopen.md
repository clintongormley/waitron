# A1887: a till that takes payments but not orders can reopen a printed bill for payment

Status: plan for approval (lane L, 2026-12-06), from `main` at `ad5e0c7db7`. One pull request,
server only. It changes **who may issue** the corrective that Reopen bill files, so the owner lands
it. No record, hash, chain, number, series or stored line changes, and no migration.

**The owner's words** (5 Dec, relayed to lane E 11:17): "we need to be able to reopen the bill (ie
issue a corrective) and proceed to let the customers pay however they want". Lane E's #5222 (open,
till files and docs only) does this on tills that take orders. The watcher agreed at 04:57 on 6 Dec
that #5222 offers only whole-bill payment on a till that takes payments but not orders; a small lane E
follow-up offers every way to pay there once this lands.

How claims were checked: "read" means I read the code at that line. The only thing run was the
current tests named in §5, on `main` at `ad5e0c7db7`:
`pnpm exec vitest run src/till-api.profile-actions.test.ts src/full-invoice-reissue-api.test.ts src/split-after-print.test.ts -t "<the seven names>"`
in `apps/server`: 7 passed.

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
(`device-session.ts:328-337`). The till already has words for it: "This device's profile doesn't
allow that." / "El perfil de este dispositivo no lo permite." (`apps/till/src/i18n/codes.ts:991-994`).
They say what failed and nothing else.

**Reopen bill** (`POST /api/working-orders/:id/split-after-print`,
`apps/server/src/till-drawer-and-cancel-routes.ts:144-175`). Today the route checks for `take-orders`
when it reads the sign-in (`:146`). New order: read the sign-in with no action, then
`assertRequestDevice` as the payment route does (`bill-payments-api.ts:428-429`), so the request
must still prove it comes from that till. Then read the body, then
`assertMayReopenPrinted(session.device, { stopsDishes: stopUnserved === true })`, then `gateZones`
(`:150`, unchanged). A till that takes payments but not orders, sending `stopUnserved: true`, gets
`device.forbidden_action` / `take-orders` before the bill is read or anything is written.

**Pay for items on a printed bill** (`apps/server/src/pay-for-items.ts:405-450`). `:428`'s
`assertProfileAction(device, "take-orders")` becomes `assertMayReopenPrinted(device, { stopsDishes: false })`.
This path cannot stop dishes. It calls `reopenToSplitIn` without `stopUnserved` (`:431-438`), which
defaults to false (`split-after-print.ts:116`). With it false, a bill with any dish not served is
refused `bill.unserved_dishes` (`split-after-print.ts:161-174`), so `stopHeldDishes` (`:120`) and
`takeOffCopies` (`:131`) receive an empty list. Moving the chosen dishes to a bill of their own is the
same move this till already makes on an open bill (test "pays for items on an open bill on a till
without take-orders", `till-api.profile-actions.test.ts:1400`). The invoice choice still needs
`take-orders` (`pay-for-items.ts:471`), and so does a basket or invoice on a payment
(`bill-payments-api.ts:454,480`). Neither changes. The doc comment at `pay-for-items.ts:502-509` is
updated to match.

**Full invoice on a printed receipt** (`apps/server/src/full-invoice-reissue-api.ts:88,106`): out of
scope; see D2.

## 3. What does not loosen

- **Which areas a till serves:** `gateZones` stays on both routes (`till-drawer-and-cancel-routes.ts:150`,
  `bill-payments-api.ts:573,599`). Its checks run on the till's profile, whatever actions it holds.
- **The table's revision and who is editing the bill:** `guardBillParty` and `requireBillEditors`
  still run before the reopen (`pay-for-items.ts:429-430`).
- **Cash drawer:** neither reopen path opens a drawer. A search of `split-after-print.ts`,
  `split-after-print-money.ts`, `cancel-credit.ts` and `pay-for-items.ts` finds no use of "drawer".
  The payment that follows still checks `assertTakesTender` and `assertTakesCash`
  (`device-session.ts:355-377`, `bill-payments-api.ts:437,602`).
- **Who the person must be:** unchanged (D3). Reopen bill asks for no person permission today
  (`till-drawer-and-cancel-routes.ts:146` names none). The corrective names the signed-in person (`packages/core/src/correction-reopen.ts:42`), as the test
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

`device-session.ts` (+~15 lines, the helper), `till-drawer-and-cancel-routes.ts` (~8 lines changed),
`pay-for-items.ts` (1 line plus its doc comment). About 25 product lines. No schema or migration file,
no `packages/` file and no till file is touched.

## 5. Tests

Tests go in `apps/server/src/till-api.profile-actions.test.ts`, the file that checks which profile
action each route needs. Each property is tested once. What the corrective files, and how the copies
are made, stay with `split-after-print.test.ts` and are not tested again. Written first and seen to
fail.

New:

- **N1** "reopens a printed bill on a till that takes payments but not orders, filing its corrective".
  It runs once for each payment action, on a profile holding only that action, using the existing
  `printedTableBill()` (`:1291`). It asserts 200, a `correctiveNumber`, the printed bill `abandoned`,
  and one more sale on file.
- **N2** "refuses Stop these dishes and reopen on a till without take-orders, writing nothing". It
  uses a printed bill with one dish served and one not, so stopping is allowed (`canStop`). A profile
  holding `take-cash` sends `stopUnserved: true`: it gets 403 `device.forbidden_action` / `take-orders`,
  the bill stays `placed`, and the bill, sale and service-cancellation counts are unchanged. Control in
  the same test: a profile with every action sends the same request and gets 200, which shows the
  request would have stopped a dish.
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
| Route map row (`:240`) "refuses POST …/split-after-print without take-orders" | **Changes**: body `{}` becomes `{ stopUnserved: true }`, with the same expected refusal. The `{}` refusal moves to N3 |
| `:1212` "takes a presented bill's cash payment on a till without take-orders" | **Stays** |
| `:1307` "refuses Pay for items on a printed bill on a till without take-orders, reopening nothing" | **Changes** to "pays for items on a printed bill on a till without take-orders, reopening it": 200, the printed bill `abandoned`, a corrective and the item's ticket on file. The refusal moves to N4 |
| `:1318` "refuses its preview the same way" | **Splits**: becomes "previews it the same way, writing nothing" (200, counts unchanged); the refusal moves to N4. The `basis` text at `:531` is updated to name N4 |

All three go in the pull request's "Changed test checks". The inventory walk
(`:933`, "classifies every mounted till … route and checks its declared device proof") still sends
each route without the till's proof and with another till's, and expects `device.unauthorized`. It
fails if the new route drops `assertRequestDevice`.

**Deletion controls**, each run once and its failure recorded in the pull request:

- Drop `stopsDishes` from the route's call, and N2 fails with 200.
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
- **D3. No new person permission.** Reopen bill asks none today on any till. *Recommend keeping it
  that way*: the payment that follows still needs the `payment.take` permission
  (`bill-payments-api.ts:428`). The alternative is to require `payment.take` only on this path. That
  refuses with `authorization.not_permitted`, whose Reopen bill words describe an approver
  (`apps/till/src/i18n/strings.ts:2718`), so it would need new words.
- **D4. For lane E's follow-up, not this pull request:** on a till without `take-orders`, do not show
  **Stop these dishes and reopen** or its sentence (`strings.ts:2711-2713`), or **Full invoice**.
  The server refuses both.

## 7. Size

About 25 product lines and about 150 test lines, in one pull request. No migration: no schema,
`packages/db` or migration file changes. It is a fiscal authority change, so the owner lands it. It
can be built now. It does not touch #5222's files.
