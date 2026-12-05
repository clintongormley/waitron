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
   and Items. Keep Back, receipt choices, stale-quote review, payment locks and the Paid result.
   Keep `hand-keyed-card-payment` and the slip drawer’s `open-cash-drawer` check. Pass the manual-only
   `otherCardMachineId` and optional trimmed `externalRef` through the Till payment request builders
   and `bill-payments-api.ts`. Refuse an ID alongside free-text details. In the whole and Items
   paths (`bill-payment-types.ts`, `bill-payments.ts`, `pay-for-items.ts`), include the ID in the
   retry fingerprint and resolve it only for a new write. Keep resolution in the same transaction
   so refusal rolls back the payment and any item moves. Save the name and destination through
   `recordManualCardPayment` and print the saved name on the slip. Share the SumUp connection check.
   A disconnected SumUp machine shows **Bank** and records `other`.
4. **Proposed for watcher clearance.** With no configured machine, omit the picker and keep
   unnamed hand-keyed payments available under today’s default destination. If a selected machine
   is removed before recording, hold the amount and reference, refresh the list on the field
   refusal and never select a replacement automatically. Settle the recovery choice before build.

Test first. `till-api.setup-revision.test.ts` must fail for a missing list and lost rename refresh.
`bill-payments-api.test.ts` must fail for a missing stored name/destination. Cover disconnected
SumUp, mixed details, profile refusal, removal rollback and an exact replay after removal without
another payment or drawer job. Till’s `bill-pay-dialog.test.ts` checks selection and decline. The
handheld and Counter payment-window browser suites check the shown amount and single send, stale
review and Back. Test the new picker detail in `wt-combobox.test.ts`.

Allow +250–350 production and +150–225 test lines for this cut. Update the English and Spanish
table-service guide to say where the old fields still appear. The next cut brings the shared screen
to the printed-bill and ordinary Counter entries, which keep their existing paths in this cut.
Find a bill recovery, R4, and receipt/invoice issuance and filing are outside this cut. Lane K
lands after two Claude run-it reviews, current-head CI and pictured approval through Lane P. Compare
390 px against frame `bd`, with light/dark, EN/ES and wide till, portrait and landscape captures.
