# A1887: make "may reopen a printed bill" the same permission as "may take payments"

Status: plan for the watcher (lane L, 2026-12-06); permissions are a risk trigger: full review; the
owner lands it. Read at main `ef021380bfb3f9fb039c9e1e2e405c585da2d4a5`, and #5325 at its head
`83721fb596`. Receipts: **[read]** a `file:line` at that main unless it names #5325's worktree;
**[ran]** a command I ran.

## 1. What gates Reopen bill and Pay for items on a printed bill today

There is **no permission for reopening**. The permission catalogue holds `payment.take`,
`sale.void`, `sale.refund`, `sale.rectify` and others, nothing about reopening
[read `packages/identity/src/permissions.ts:10-33`; ran `rg -n -i reopen packages/identity` → none].

- **Reopen bill** (`POST /api/working-orders/:id/split-after-print`) asks for a signed-in person on a
  device whose profile takes orders, and nothing about the person
  [read `apps/server/src/till-drawer-and-cancel-routes.ts:144-146`]. The corrective it files is
  approved by the signed-in person "with no permission" [read
  `packages/core/src/correction-reopen.ts:16,42`; `record-correction.ts:261`]. This has been so since
  1c2057aadf (2026-11-25) [ran `git blame -L 146,146` on the route]: the owner's "no approver PIN
  for Reopen" ("1 A") [read `docs/superpowers/plans/2026-11-24-a1515-1-pay-for-items-new-bill.md:26`].
  #5325 widens the device rule to "takes orders, or takes any payment" and still asks nothing of
  the person [read #5325 diff, `device-session.ts` `assertMayReopenPrinted`; its plan D3, `:223-229`].
- **Pay for items** already needs `payment.take` before anything is written
  [read `apps/server/src/bill-payments-api.ts:593-596`]; on a printed bill main adds "takes orders"
  [read `pay-for-items.ts:428`], which #5325 widens as above. Its preview needs only a session and
  writes nothing [read `bill-payments-api.ts:569-571`].
- **The till** offers Reopen bill on any printed bill with a receipt that was not left unpaid,
  whatever the person holds [read `apps/till/src/screens/till-table-order-screen.ts:6102,6132-6136`].
- **The "approver" words.** The dialog turns `authorization.not_permitted` on Reopen bill into
  "The person who approved this cannot issue corrective receipts and invoices." [read
  `apps/till/src/widgets/cancel-credit-dialog.ts:108`; `apps/till/src/i18n/strings.ts:2718`, Spanish
  `:5684`]. Reopen bill has no approver and asks no permission, so I believe the server never sends
  that code here (reading only: no `authorize` on the path above; not run).

So the gap the review found exists **on main today** on every till that takes orders: a person whose
role lacks `payment.take` can file the corrective and then cannot take the money. #5325 adds
payments-only tills to it. All four built-in roles hold `payment.take` [read `permissions.ts:11`,
admin `:69`], so only a custom role, or an edited one, can lack it [read
`packages/identity/src/roles.ts:294-308`: a role is created with any declared set].

## 2. Every reader of `payment.take` [ran `rg -c 'payment\.take'`, tests and `docs/` split out]

- **Server (17 matches, comments included):** `bill-payments-api.ts:428,595,655,670`; `till-draft-routes.ts:390`;
  `department-transfer-api.ts:38`; `deferred-close-api.ts:155,177`; `meal-end-api.ts:66,77-80`
  (Print the bill: "issuing the ticket is the first step of taking payment", `:72-73`);
  `bill-refunds.ts:268`; `bill-overpaid.ts:41-48`.
- **Till (10 matches):** `till-app.ts:916,8700,10376,14400,14576,14803`; `screens/print-bill.ts:155`;
  `state/bill-payment.ts:345`; comments in `till-counter-screen.ts:215`,
  `till-table-order-screen.ts:4322`. (`till-app.ts:13819` and `bill-payments-list.ts` match only
  `payment.takenOffBy`.)
- **Dashboard (role editor):** `i18n/permissions.ts:15-19`; label and help `strings.ts:19-20,106`,
  Spanish `:5331-5332,5417`; Catalan and Valencian `strings/users-and-access-roles.ts:35-37,229-230`.
- **Catalogue and roles:** `packages/identity/src/permissions.ts:11`; built-in roles take their sets
  from it when first created [read `roles.ts:151-171`]; demo seed expects it in staff, supervisor
  and manager [read `apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts:1316-1331`].
- **Guard:** `scripts/access-role-permissions.test.ts` (every declared id has a label in both
  languages). No other script under `scripts/` names `payment.take` [ran `rg -l` over `scripts`].
- **Tests:** dashboard 7 files/41 matches, server 5/30, till 20/54, identity 6/23, composition 1,
  db 1. **Docs:** 6 plans/specs, and `docs/developers/conventions-ui.md:691`. **Guide:** none.
- **Readers of a reopen permission:** none exist (section 1).

## 3. Which permissions merge, and the name

Only one of the two is a permission, so "merge" can only mean one of these:

| Reading | What changes | Cost |
| --- | --- | --- |
| **A (watcher's; recommended):** reopening becomes part of `payment.take`, on every till | Reopen bill's route asks `payment.take`; the till offers Reopen bill only to holders | ~1 server line; the gap closes on main's order-taking tills too |
| B: only on payments-only tills (the Codex ask) | as A, only when the profile lacks "takes orders" | keeps main's gap; two rules for one button |
| C: the owner may think Reopen bill needs **Issue corrective receipts and invoices** (`sale.rectify`), as the till's refusal words say | merging `sale.rectify` into `payment.take` | staff would gain every corrective, refunds' and the dashboard's included [read `record-correction.ts:261-282`]: **not recommended** |

**Keep the id `payment.take`.** Stored roles hold permission ids as text, and a role import refuses
an id the catalogue does not declare [read `roles.ts:184-200`]; a new id means rewriting stored
roles (no data-migration code before go-live, so a reset of every venue), plus about 150 test
matches. Keep the label "Take payments"; add to its help text, in all four languages, that it
also lets the person reopen a printed bill.

## 4. What an existing role gets

Nothing stored changes: no schema change, no seed change, no migration, no venue reset. A role with
`payment.take` (every built-in role) keeps Reopen bill. A custom role without it loses Reopen bill,
which today anyone signed in on an order-taking till can use. CLAUDE.md §3's "no data-migration code
until go-live" is not engaged, because no stored value changes.

## 5. Where it goes

**Recommend a separate PR off main, landed before #5325.** The gap is main's, not only #5325's; the
change is small and a risk trigger on its own, so its full review reads only it; #5325 then rebases
over one conflicting line (its route's `requireSession`) and corrects its plan's D3 and PR body.
Into #5325 instead: one landing for the owner, but #5325's green, reviewed diff changes and the
whole branch is reviewed again. Stacked on #5325: ties the fix to #5325's landing.

## 6. The change, and its refusal words

1. Server: the route asks `requireSession(deps, c, { action: "take-orders", permission:
   "payment.take" })` (on #5325: `{ permission: "payment.take" }`), as Pay for items' route does. No
   approver PIN ("1 A"). Refusal: `authorization.not_permitted` `{ permission: "payment.take" }`,
   before the bill is read or anything is filed. Pay for items is unchanged.
2. Till: Reopen bill offered only when `takesPayment` (already bound from `payment.take`,
   `till-app.ts:14576,14803`), as Print the bill is (`till-table-order-screen.ts:798-799`).
3. Words: the dialog maps that refusal to the till's existing "You do not have permission to take
   payments" / "No tienes permiso para cobrar" [read `strings.ts:2121,5083`; used by
   `widgets/pay-refusal.ts:67`]: what failed, no next step. Delete `split.refused_not_permitted`.
4. Guide: one sentence in English and Spanish after `table-service.md:977-982` (es `:1041`): "You
   need **Take payments** for this." Correct `conventions-ui.md:691` ("every role holds" is true only
   of built-in roles) and the matching comment at `take-payment-permission.test.ts:29`.

## 7. Size, tests, decisions

About 25 product lines (server 1, till 3, strings and help 10, guide 2) and 90 test lines; no
migration. Tests: new cases in `apps/server/src/take-payment-permission.test.ts` (after `:441`)
refusing Reopen bill without `payment.take` with nothing filed and the bill still printed, through a
real custom role (as `till-api.fiscal-sale-paths.test.ts:2540` edits a role), plus a printed-bill
Pay for items refusal; `till-table-order-screen.table-menu.test.ts:859-866,881,896` gain a case
without `takesPayment`; `cancel-credit-dialog.test.ts` a split refusal case near `:420`;
`apps/till/src/i18n/strings.test.ts:716-720` drops the deleted key. I expect no existing test to
change, since every test role holds `payment.take` (`take-payment-permission.test.ts:29`); not run.

Decisions for the watcher:
- **D1 Reading:** A, B or C. *Recommend A.* If the owner meant C, it needs the owner, not this plan.
- **D2 Name:** keep `payment.take` and add to its help text, or rename it. *Recommend keep.*
- **D3 Where:** separate PR first, into #5325, or stacked. *Recommend separate PR first.*
- **D4 Till:** hide Reopen bill from non-holders, or show it and refuse. *Recommend hide*, as Pay
  and Print the bill are hidden.
- **D5 Words:** reuse "You do not have permission to take payments", or a new sentence naming the
  reopen. *Recommend reuse.*
