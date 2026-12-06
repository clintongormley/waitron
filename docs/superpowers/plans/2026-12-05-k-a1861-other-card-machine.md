# A1861 · Other card machine from Table and Counter Pay

In Table Pay and in the Counter Pay window, staff pick a standalone card machine, see what to
charge, and enter an optional operation number. **It went through** records the charge in one
press. **It was declined** returns to the preceding Pay view without recording a payment and
clears that attempt’s operation number. O1a #4445, O1b #4451 and direct Pay #4509 are on the base.
[Design §§7.8–7.11 and 13–14](../specs/2026-11-26-till-handheld-redesign-design.md#78-kept-from-a796) ·
[O13 and stored payment](2026-11-26-o-till-payment-after-pay.md#what-this-plan-proposes).

1. Add `{id, name, paysInto}` to `till-setup.ts` and `TillInfo` in `device-session-api.ts`. Reuse
   the setup revision refresh and `till-app.ts`’s existing Pay bindings. Remember the last successful
   machine ID per venue and browser in `state/local-storage.ts`. With one machine, show its name.
   With several, preselect the remembered ID if present and enable recording once one is selected.
2. In `widgets/bill-pay-dialog.ts`, replace the Other card machine form and ordinary confirmation
   with `widgets/other-card-pay.ts`. Match `bd`’s shared Pay shell, amount and optional tip, three
   steps, 48 px boxed `wt-combobox` with bank/SumUp detail, 44 px `wt-input` and stacked actions.
   Measure `bd-light.html` and `bd-dark.html` under the approved frame folder. Keep the new rendering
   in the new widget and fit the picker detail within `wt-combobox.ts`’s 1,500-line cap. Keep
   `till-app.ts` and `bill-pay-dialog.ts` within 16,577 and 2,500 lines at this base.
3. Reuse `table-pay-quote.ts` and the existing payment send for full bills, shares, contributions
   and Items. Keep Back, stale-quote review, payment locks and the Paid result. Ask for the payer’s
   own receipt and invoice on the Pay screens before `bd`, as in §7.9’s An amount item 2.
   Keep `hand-keyed-card-payment` and the slip drawer’s `open-cash-drawer` check. Pass the manual-only
   `otherCardMachineId` and optional trimmed `externalRef` through the Till payment request builders
   and `bill-payments-api.ts`. Refuse an ID alongside free-text details. In the whole and Items
   paths (`bill-payment-types.ts`, `bill-payments.ts`, `pay-for-items.ts`), include the ID in the
   retry fingerprint and resolve it only for a new write. Keep resolution in the same transaction
   so refusal rolls back the payment and any item moves. Save the name and destination through
   `recordManualCardPayment` and print the saved name on the slip. Share the SumUp connection check.
   A disconnected SumUp machine shows **Bank** and records `other`.
4. With an empty list, omit the picker and record an unnamed payment in the venue’s SumUp
   account when connected, or another bank otherwise (`widgets/outside-card.ts`). If a machine
   is removed before recording, keep the amount and operation number, refresh the list on the
   field refusal and let staff pick again. If the refreshed list is empty, the empty-list rule
   applies. The watcher cleared this plan with these changes on 6 December at 00:53 CET.

Test first. `till-api.setup-revision.test.ts` must fail for a missing list and lost rename refresh.
Test disconnected SumUp and an unknown ID in the shared machine resolver. In
`bill-payments-api.test.ts`, check the stored name, destination and operation number, rejection
of mixed fields, rollback on removal (including Items moves) and exact replay after removal
without another payment or drawer job. The existing profile refusal test covers the unchanged check. Till’s `bill-pay-dialog.test.ts` checks selection and decline. The
handheld and Counter payment-window browser suites check the shown amount and single send, stale
review and Back. Test the new picker detail in `wt-combobox.test.ts`.

Allow +250–350 production and +150–225 test lines for this cut. Update the English and Spanish
table-service guide to say where the old fields still appear. The next cut brings the shared screen
to the printed bill, ordinary Counter and Find a bill (`find-bill-dialog.ts`), which still use
the typed machine name here. R4 and receipt/invoice issuance and filing are outside this cut. Lane K
lands after two Claude run-it reviews, current-head CI and pictured approval through Lane P. Compare
390 px against frame `bd`, with light/dark, EN/ES and wide till, portrait and landscape captures.
