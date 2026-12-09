# A1844 · Open the invoice preview from a saved link

Open a saved invoice address with the existing preview over the dated, pageable Invoices list.
Close or Back shows that list. A link to an unavailable invoice leaves the list and shows the
dismissible red notice. This is the follow-up to #5678, under [A1844 D1, D2 and §4.3](../specs/2026-12-04-items-open-as-links-design.md)
and the watcher's 9 Dec 22:03 direction in Lane H's questions.

**Current design.** Use the Reports frames `option-report-A.png`, `option-filters-A.png` and
`option-dates-A.png` in DESIGN.md, one-of-each Rounds 11 and 12, approved 2 Dec. Use the invoice
preview drawn at 1440 and 390 in Lane H's `receipts/a1844-invoice-preview/owner-preview/`, approved
8 Dec at 14:02 (“Build it as drawn”) and shipped in #5600. The owner's 8 Dec 10:41 answer uses the
floating pale red panel for a saved link that cannot open (desk `20261208-0607-p-gone-item-notice.md`).
The 8 Dec 11:35 linked-tab drawings preceded the approved preview.

**Pieces used.** Keep `wt-data-table`, its row links, filter toolbar and `wt-date-range-filter`.
Reuse `invoice-preview-dialog.ts` with its existing modal, images, read feedback and footer actions.
Reuse `DialogEntryHistory` with `UrlStateController` for Back and Close, and `ListRefusalActions`
with the table's `row-refusal` slot for the red notice. Use the existing localized
`invoice_delivery.not_found` text when the address has no matching invoice.

1. In `tax-office-screen.test.ts`, extend the saved-address and delayed-reply cases. A linked
   invoice off the first page opens from its exact read, the ordinary list and its next page remain
   available, and no PDF is downloaded. Close strips the invoice from a directly opened address.
   In the row keyboard case, pin the item address and focus on return. A missing or malformed ID
   clears the invoice address and shows the shared banner over the list. Leaving during lookup
   cannot open the old preview. Run the new assertions before writing the change.
2. In `tax-office-screen.ts`, keep the normal page read and look up a linked invoice through
   the existing `saleId` query when the normal page does not contain it. Use the same issue dates.
   Keep the linked reply tied to the current address. A row click already has the invoice and its
   focus target. Push the invoice with its issue dates from the displayed list and leave its other
   filters in place. Close an owned entry through history and clear a pasted address in place.
   An absent invoice or invalid ID clears the item; a transport failure uses the existing error
   wording without claiming the invoice is missing. Reuse the preview GET and its existing
   permission checks. The list API, print and download behaviour stay outside this change, as do
   invoice mentions in Orders, Filing cases and month files.
3. Run the focused screen and accessibility suites, scoped types, and unchanged menu and fiscal
   gates. Update the two Invoices guides and backlog. Use the isolated demo to open a row in a new
   tab and an absent ID, check Close returns to the list, and capture both states in English and
   Spanish, light and dark, at 390 and 1440. Put the screenshots in the PR and keep them out of Git.

Estimate up to 75 product lines added and 25 removed, 60–95 test lines added and 15–35 removed,
and about 10 guide and backlog lines. Keep the screen below 1,000 lines.
