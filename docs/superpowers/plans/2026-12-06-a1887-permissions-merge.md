# A1887: make "may reopen a printed bill" the same permission as "may take payments"

Status: plan for the watcher (lane L, 2026-12-06), revised after its fresh-context review;
permissions are a risk trigger: full review; the owner lands it. Read at main
`ef021380bfb3f9fb039c9e1e2e405c585da2d4a5`, #5325 at `83721fb596` and #5222 at `70e156eff3`.
Receipts: **[read]** a `file:line` at that main unless it names a PR; **[ran]** a command I ran;
**[reviewer ran]** the review's own experiment, not repeated here.

## 1. Today

There is **no permission for reopening** [read `packages/identity/src/permissions.ts:10-33`; ran
`rg -n -i reopen packages/identity` → none].

- **Reopen bill** (`POST /api/working-orders/:id/split-after-print`) asks for a session on a device
  that takes orders, nothing about the person [read `apps/server/src/till-drawer-and-cancel-routes.ts:144-146`];
  the corrective is approved by the signed-in person "with no permission" [read
  `packages/core/src/correction-reopen.ts:16,42`]. Since 1c2057aadf (2026-11-25) [ran `git blame`],
  the owner's "no approver PIN for Reopen" ("1 A") [read `docs/superpowers/plans/2026-11-24-a1515-1-pay-for-items-new-bill.md:26`].
  #5325 widens the device rule to "takes orders, or takes any payment" [read #5325, `assertMayReopenPrinted`].
- **Pay for items** checks `payment.take` on arrival only [read `apps/server/src/bill-payments-api.ts:595`].
  **Print the bill** checks it on arrival and again inside its write, "because access may be
  withdrawn while the request waits in the queue" [read `meal-end-api.ts:49-66`, `:78-81`].
- **The till** offers Reopen bill on any printed bill with a receipt, whoever is signed in [read
  `apps/till/src/screens/till-table-order-screen.ts:6102,6132-6136`]. Its refusal words for
  `authorization.not_permitted` speak of an approver who does not exist here [read
  `widgets/cancel-credit-dialog.ts:108`, `i18n/strings.ts:2718`].
- **#5222** (lane E, open) adds a second way in: on a printed table bill, the Pay dialog's **Split
  equally** or **An amount** confirms Reopen bill through `cancel-credit.ts` `openForPayment` and
  the same route [read `gh pr diff 5222`, `till-app.ts` `#onPayReopen`, `bill-pay-dialog.ts` `pay-reopen`].

So on main a person whose role lacks `payment.take` can file the corrective and then cannot collect.
Every built-in role holds it [read `permissions.ts:11,69`]; only a custom or edited role can lack it
[read `packages/identity/src/roles.ts:294-308`].

## 2. Who reads `payment.take` [ran `rg -c 'payment\.take'`]

Server routes: `bill-payments-api.ts`, `till-draft-routes.ts:390`, `department-transfer-api.ts:38`,
`deferred-close-api.ts`, `meal-end-api.ts`, `bill-refunds.ts:268`, `bill-overpaid.ts`. Till:
`till-app.ts:916,8700,10376,14400,14576,14803`, `screens/print-bill.ts:155`,
`state/bill-payment.ts:345`. Dashboard role editor labels in four languages; the catalogue and
built-in roles; guard `scripts/access-role-permissions.test.ts`. No reader of a reopen permission.

## 3. The reading of "Those permissions should be merged" (owner, 2026-12-06 09:34)

- **A (recommended):** reopening becomes part of `payment.take` on every till.
- B: only on payments-only tills (#5325's case): keeps main's gap; two rules for one button.
- C: merge **Issue corrective receipts and invoices** (`sale.rectify`), as the till's words
  suggest: staff would gain every corrective [read `record-correction.ts:261-282`]. Not recommended.
- **The reviewer's other reading:** the same "can reopen, cannot collect" on a device whose profile
  takes orders but no payment method. Payment methods are device-profile actions (`take-cash`,
  `integrated-card-payment`, `hand-keyed-card-payment`), not a person's permission [read
  `packages/layouts/src/device-types.ts:37-48`]. The owner's words were about permissions, so
  **keep it out** unless the watcher says otherwise.

Keep the id `payment.take`: a role import refuses undeclared ids [read `roles.ts:184-200`], so a
new id means rewriting stored roles. Keep the label "Take payments"; its help text, in all four
languages, adds that it also lets the person reopen a printed bill. Nothing stored changes: a role
with `payment.take` keeps Reopen bill; a custom role without it loses it.

## 4. The change

1. **Server:** the route asks `requireSession(deps, c, { action: "take-orders", permission:
   "payment.take" })` (on #5325: `{ permission: "payment.take" }`), on arrival only (D6). Refusal
   `authorization.not_permitted { permission: "payment.take" }`, before the bill is read. No approver
   PIN. `requireSession` checks the permission before the device's actions [read
   `apps/server/src/till-session.ts:229-234`], so a non-holder on a till that does not take orders
   is now told about the permission, not the device. Harmless: both refuse and file nothing.
2. **Till, bill menu:** Reopen bill offered only when `takesPayment` (bound from `payment.take`,
   `till-app.ts:14576,14803`), as Print the bill is (`till-table-order-screen.ts:798-799`).
3. **Till, #5222's Pay-dialog path:** the order screen's Pay is not hidden from non-holders on main:
   `#payOffered` reads `canSettle` [read `till-table-order-screen.ts:4272-4278`], which nothing
   binds [ran `git grep canSettle` → defaults only]; the floor's Pay does check [read
   `till-app.ts:8698-8705`]. Not run in a browser. The Pay dialog's other ways are already refused
   to a non-holder with "You do not have permission to take payments" [read
   `widgets/pay-refusal.ts:67`], so Split equally or An amount there follows them: the server
   refuses Reopen bill and the confirm dialog shows that sentence. If Pay turns out never to open
   for a non-holder, the path is unreachable and nothing changes. Hiding Pay itself is main's own gap,
   outside this plan.
4. **Words:** the dialog matches the refusal on `code` and `permission === "payment.take"`, as
   `isTakePaymentRefusal` does [read `state/bill-payment.ts:345`], not on every
   `authorization.not_permitted`, and shows `take_payment.not_permitted` ("You do not have permission
   to take payments" / "No tienes permiso para cobrar", `strings.ts:2121,5083`): what failed, no next
   step. Delete `split.refused_not_permitted`; split no longer inherits the approver line from
   `REFUSALS` (`cancel-credit-dialog.ts:82-88`), so another permission refusal falls to
   `codeMessage` (`:237`).
5. **Guide:** after `table-service.md:977-982` (es `:1041`): "You need **Take payments** for this."
6. **Prose to correct:** `conventions-ui.md:691` and `take-payment-permission.test.ts:29` ("every
   role holds" is true only of built-in roles); #5325's plan D3 and PR body. **Kept deliberately:**
   `correction-reopen.ts:16` ("Its person authorizes, with no permission") and
   `split-after-print.ts:104-108`, still true of those functions; the route asks the permission.

## 5. Where it goes, and landing order

**Recommend a separate PR off main, landed before #5325**: the gap is main's, and its full review
then reads only it; #5325 rebases over one line. #5222 overlaps in `cancel-credit-dialog.ts` (it
edits `:158`, `:423`, `:456`, `:475`; this PR `:82-108`, `:233-240`) and `table-service.md` (it
edits `:1393-1409`; this PR `:977-982`). Overlap is never a reason to wait (owner, 2026-11-01,
`~/waitron-campaign-l/RUNNER.md:31-33`): whoever lands second rebases and keeps both sides.

## 6. Tests, each with its deletion control

- Server, `take-payment-permission.test.ts` after `:441`: Reopen bill refused without `payment.take`
  (the file's `gate.deny`, `:29-31`), nothing filed, the bill still printed. Control: remove
  `permission: "payment.take"` from the route → this case fails.
- Till, `till-table-order-screen.table-menu.test.ts` near `:1058`: no Reopen bill without
  `takesPayment`. Control: remove the `takesPayment` condition from `#billDocumentItems`
  (`:6132`) → it fails.
- Dialog, `cancel-credit-dialog.test.ts` near `:420`: a split refused for `payment.take` reads "You
  do not have permission to take payments". Control: restore the old mapping at `:108` → it fails.
- `apps/till/src/i18n/strings.test.ts:716-720` drops the deleted key.
- No printed-bill Pay for items case: `take-payment-permission.test.ts:441-461` already refuses it,
  since the route checks `payment.take` before reading the bill (`bill-payments-api.ts:595`).
- Existing tests [reviewer ran]: a throwaway worktree at `ef021380bf` with the route line applied ran
  all 31 server test files that call split-after-print [ran `git grep -l split-after-print` → 31]:
  1,407 passed. The control, asking `sale.rectify` instead, failed 5 in `split-after-print.test.ts`
  (including "needs no sale.rectify", `:373`), so the line was live. Till tests were not run.

About 25 product lines and 70 test lines; no migration.

## Decisions for the watcher

- **D1 Reading:** A, B or C. *Recommend A.* C needs the owner, not this plan.
- **D2 Name:** keep `payment.take` with longer help text, or rename. *Recommend keep.*
- **D3 Where:** separate PR first, into #5325, or stacked. *Recommend separate PR first.*
- **D4 Till:** on the bill menu, hide Reopen bill from non-holders or show and refuse. *Recommend
  hide*, as Print the bill is. On #5222's Pay path, refuse with the server's words (section 4.3).
- **D5 Words:** reuse "You do not have permission to take payments", or new words. *Recommend reuse.*
- **D6 When the permission is checked:** (a) on arrival only, as Pay for items; or (b) also inside
  the issuance transaction in `reopenToSplitIn` (`apps/server/src/split-after-print.ts:109`), as
  Print the bill, which would also cover Pay for items on a printed bill. *Recommend (a)*: a
  permission withdrawn while a request waits in the queue is the kind of clash the owner drops
  ("An unlikely clash like these gets dropped, not fixed", 2026-11-09, `RUNNER.md:83`). Its test is
  the new arrival case above, as `take-payment-permission.test.ts:448` is Pay for items'; (b) would
  need its own in-transaction case.
- **D7 Payment methods on the device:** in or out of scope. *Recommend out* (section 3).
