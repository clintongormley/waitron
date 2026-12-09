# A1844 · Open the invoice preview from a saved link

Open a saved invoice address with the existing preview over the dated, pageable Invoices list.
Close shows that list. Back also closes a preview opened from a row. A link to an unavailable
invoice leaves the list and shows the dismissible red notice. This follows #5678, under
[A1844 D1, D2 and §4.3](../specs/2026-12-04-items-open-as-links-design.md)
and the watcher's 9 Dec 22:03 direction in Lane H's questions.

**Current design.** Use the Reports frames `option-report-A.png`, `option-filters-A.png` and
`option-dates-A.png` in DESIGN.md, one-of-each Rounds 11 and 12, approved 2 Dec. Use the invoice
preview drawn at 1440 and 390 in Lane H's `receipts/a1844-invoice-preview/owner-preview/`, approved
8 Dec at 14:02 (“Build it as drawn”) and shipped in #5600. The owner's 8 Dec 10:41 answer uses the
floating pale red panel for a saved link that cannot open (desk `20261208-0607-p-gone-item-notice.md`).
Use the floating panel placement in r7b and r16 in `mockups/2026-12-09-refusal-look/` in the
campaign's shared folder, per the watcher's 9 Dec 22:18 clearance. r16 shows it on Invoices.
The 8 Dec 11:35 linked-tab drawings preceded the approved preview. The darker red and the
month-file refusal are Lane B's work.

Design rule change: a saved invoice link that cannot open shows the floating red panel over the list, in one sentence.

**Pieces used.** Keep `wt-data-table`, its row links, filter toolbar and `wt-date-range-filter`.
Reuse `invoice-preview-dialog.ts` with its existing modal, images, read feedback and footer actions.
Reuse `DialogEntryHistory` with `UrlStateController` for Back and Close, and `ListRefusalActions`
with the table's `row-refusal` slot for the red notice. Reuse the localized Invoice heading and
`invoice_delivery.not_found` message.

1. In `tax-office-screen.test.ts`, extend the saved-link, late-reply, row keyboard and retry cases.
   Prove an off-page invoice opens over the regular paginated list with no PDF download, and
   Close clears a pasted link, including uppercase IDs. Cover Back and Forward, retained pages
   and focus, and pending search and incomplete dates when opening from a row. Check malformed IDs
   and missing replies clear the item and expose the dismissible notice. Keep retry assertions for
   a recoverable read failure and give the preview row fixtures valid IDs.
2. In `tax-office-screen.ts`, key list reads by filters. Row clicks commit a pending search and
   preserve an incomplete date on invoice-only navigation, following Orders. Push the invoice with
   the displayed issue dates through `DialogEntryHistory.writeStep` with `start: true`. Keep the
   current filters on a plain click. Row links
   for new tabs keep the issued date range. Use the original address word for Close. Let history
   restore the list on Back and reopen on Forward. When the preview opened from a saved address,
   return focus to the Invoices heading. Ignore a close report after the address changed.
3. In `invoice-preview-dialog.ts`, open the existing preview GET directly with the addressed ID.
   Start with the existing localized Invoice title if the number is unknown. Use the returned number
   for the heading and filename. If the read fails, use the number from the loaded list when it
   contains the invoice. Disable Download only when neither source has the number. Reuse the
   window's cancellation guard. On a malformed ID or `invoice_delivery.not_found`, clear the item
   and show the red notice. Keep the notice when the dead ID leaves the address. Clear it on a new
   open, dismissal or change of list filters, including from browser history.
   Keep the existing retry or authorization feedback for other failures and the app's sign-in handling.
4. Remove the interim list's `saleId` filter from `reporting-api.ts`, `tax-office-api.ts` and
   `tax-office-list.ts` and its dedicated client and server test cases. The preview GET now owns
   the invoice lookup. Keep the remaining list and permission assertions. Order invoice mentions,
   filing cases and month files stay outside this slice.
5. Run test-first, then the focused Dashboard, client and Server suites, scoped types, and unchanged
   menu and fiscal gates. Update the two Invoices guides and backlog. In the isolated demo open a
   row in a new tab and open an absent ID, then capture both states in English and Spanish, light
   and dark, at 390 and 1440. Put the screenshots in the PR and keep them out of Git.

Estimate up to 100 product lines added and 40 removed, up to 125 test lines added and 60 removed,
and about 10 guide and backlog lines. Keep the screen below 1,000 lines.
