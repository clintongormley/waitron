# A1861 · Other card machine

From Pay, staff see exactly what to charge on a standalone machine. They type the amount there, wait
for acceptance, then record it with **It went through · €…**. The slip number is optional. **It was
declined** returns to the preceding Pay view with zero writes. O1a #4445 (`927f24af5c`), O1b #4451
(`cbc28c6850`) and direct Pay I 15c #4509 (`0d31a52ce2`) are on this base. [Design §§7.8–7.11,
13–14](../specs/2026-11-26-till-handheld-redesign-design.md#78-kept-from-a796) ·
[O13](2026-11-26-o-till-payment-after-pay.md#the-prs-in-order) · [Stored
payment](2026-11-26-o-till-payment-after-pay.md#what-this-plan-proposes) ·
[O1](2026-11-26-o1-other-card-machines.md).

## Build

1. **Read the venue list.** Return `{id, name, paysInto}` rows beside `sumUpConnected` in
   `apps/server/src/till-setup.ts`. `/api/till` (`till-session-routes.ts`) and `/api/menu-state`
   (`till-menu-routes.ts`) already hash that setup. Add the list to
   `apps/till/src/api/device-session-api.ts` (`TillInfo`) and pass it to Pay through `till-app.ts`’s
   `#applyVenueSetup`. Use `state/local-storage.ts` for a venue/device-scoped last successfully used
   ID. Show one machine as text. With several, preselect that ID only while offered, otherwise ask
   for a choice.
2. **Compose frame `bd`.** Add `apps/till/src/widgets/other-card-pay.ts` with the full-screen panel,
   top bar and amount block from `quiet-pay.ts`, plus `wt-foot-button-bar`. Match the Pay back link,
   bill subtitle, charge and bill/share/items plus card-tip breakdown, lifted three steps, 48 px
   boxed `wt-combobox` opening below, always-visible 44 px `wt-input` for the slip number, and
   stacked result buttons. Reuse the picker with an optional muted trailing detail for bank/SumUp in
   the field and list. Measure `bd-light.html`, `bd-dark.html` and `base.css` under
   `~/waitron-campaign-shared/mockups/2026-11-26-till-handheld-redesign/html`. Add `i18n/strings.ts`
   copy and update both `apps/server/src/guide/{en,es}/table-service.md` guides.
3. **Keep the existing Pay paths.** Table `bill-pay` and `counter-bill-pay` reach
   `widgets/bill-pay-dialog.ts`, where `other-card` currently goes through `bill-pay-preview` and a
   second Confirm. Replace the ordinary pair with the result screen. Reuse
   `state/table-pay-quote.ts` for a checked manual amount, including on manual-only profiles. Keep
   receipt answers and card tip editable before charging. Keep kitchen and second-card checks, fresh
   review on changed allocation, exact retry, and Paid/next guest through `#onBillPayConfirm`.
   Preserve whole, share, amount and Items, printed-bill restrictions, Back and the wide Counter
   inset. Printed table `pay-presented` uses `widgets/presented-pay-dialog.ts` and `#payWholeTab`.
   Ordinary Counter uses `screens/till-counter-screen.ts` and `widgets/tender-pay.ts`
   (`confirm-payment`/`collect-order`, including Card without a reader). Reuse those sends and
   amount checks. Keep `till-app.ts` within its cap and Find Bill recovery on its existing route.
4. **Record the chosen machine.** Send manual-only `otherCardMachineId` and optional trimmed
   `externalRef` through `apps/till/src/api/{client,payments-api,item-payment-types}.ts` and
   `state/{bill-payment,pay-for-items}.ts`, including the whole-bill retry key. Parse the ID in
   `apps/server/src/bill-payments-api.ts` for `/payments` and `/item-payments`, and carry it through
   `bill-payment-types.ts` and `pay-for-items.ts`. In `bill-payments.ts` resolve it through
   `outside-card.ts` from venue settings after replay lookup. Save the name and destination via
   `recordManualCardPayment` and use the same name on the slip. A disconnected SumUp machine records
   `other` under the setup connection rule. Preserve existing no-ID requests. Cash requires
   `take-cash` and carries no tip (4 Dec decision). The slip drawer requires `open-cash-drawer`.
   Outside O13 are dashboard edits, refunds, receipt/invoice issuance and filing, schema and export
   changes.

## Check and finish

- **Red first, then rerun the same assertions.** Server `till-api.setup-revision.test.ts` first
  fails to see the list or its rename on refresh. `bill-payments-api.test.ts` first lacks the
  ID-derived snapshot on both routes. Pin disconnected SumUp, refusal on cash/reader, and exact
  replay after removal with one payment and one permitted drawer job. Till `bill-pay-dialog.test.ts`
  first lacks the result buttons. Pin one/many/remembered selection and decline with zero writes. In
  `till-app-handheld-pay.test.ts` and `till-app-counter-payment-window.test.ts`, the old extra
  Confirm first fails the one-press write assertion. Pin shown charge, stale quote, part/Items and
  docked Back. Extend `presented-pay-dialog.test.ts` and `tender-pay.test.ts` for the retained
  whole-bill paths, and `wt-combobox.test.ts` for the detail in both states.
- **Open decision for the watcher.** The design leaves zero machines and removal between charging
  and recording open. Recommend today's manual entry for an empty list and an explicit manual
  fallback after a removed-machine field refusal, preserving the operation number and the one
  charge.
- **Size and review.** Estimate 350–500 product lines and 200–300 test lines. If this exceeds three
  hours, land Table and docked Counter Pay with the setup read and ID-to-payment path first, keeping
  the printed and ordinary Counter entries working for the next slice. Compare built and approved
  `bd` side by side at 390 px in both themes and list differences. Send phone/till,
  portrait/landscape, EN/ES pictures through Lane P for “ready for the owner” before the owner's
  picture decision. Use two Claude payment run-it seats and green current-head CI. The owner lands a
  change to how a receipt or invoice is issued or filed.
