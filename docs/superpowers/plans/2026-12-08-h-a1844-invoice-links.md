# A1844 · Open an issued invoice from its row link

The owner agreed to standard browser links and an item window over the list on 4 December.
On 8 December at 11:55 the owner asked for a page preview with download and print actions, then
approved the drawing at 14:02. The preview landed in #5600. The watcher’s 9 December 21:01
instruction splits the invoice link from opening the preview directly from that address.
[A1844 §2 and §5](../specs/2026-12-04-items-open-as-links-design.md).

**Current design.** Use the Reports frames `option-report-A.png`, `option-filters-A.png` and
`option-dates-A.png` in `DESIGN.md`, approved on 2 December in Rounds 11 and 12. Keep the approved
#5600 preview. For an address that cannot open, the owner’s 8 December 10:41 answer was “we have
just had a design come through for situations like this, with the floating red bar. use the same
answer” (`desk/done/20261208-0607-p-gone-item-notice.md`).

**Pieces used.** Keep the same table, date range filter, toolbar and page preview. Use `rowHref`
in `packages/ui/src/components/wt-data-table.ts` for normal browser link gestures. Reuse
`apps/dashboard/src/widgets/invoice-preview-dialog.ts` for the preview and #5386’s shared panel
for the later unavailable-invoice notice.

1. **Row addresses.** In `tax-office-api.ts` and `tax-office-list.ts`, accept a `saleId` in the
   existing authorised Invoices read, within the same issue-date range. Send it through
   `api/reporting-api.ts`. In `navigation.ts` and `tax-office-screen.ts`, give each row a dated
   address carrying its ID. The dashboard path check rejects a slash encoded in an invoice number.
   A new tab shows just the matching invoice within the dates. Click and Enter open the existing
   preview, Escape returns focus to the row, and changing a filter clears the invoice address.
2. **Preview on arrival.** In the next PR, open the #5600 preview from that same address. Keep the
   same actions and use the shared #5386 panel for links that cannot open. Closing the preview or
   going Back leaves the dated list. Order invoice mentions, filing cases and month files have
   their own scope.
3. **Checks for the row addresses.** Use the changed client, screen and server list suites to
   check exact reads, date boundaries, invalid input and keyboard behaviour. Run the existing
   accessibility, download, menu and unchanged fiscal checks. In the demo, middle-click into a
   second tab and check the matching row and the existing preview in both themes at phone and
   desktop widths. The two branch reviews cover the exact read and the Dashboard–Server contract.

**Design rule change:** Invoices uses the standard row-link rule. A regular click opens the page
preview, and the address opens the matching invoice in its dates.

Keep `tax-office-screen.ts` within 1,000 lines. The row address cut estimates 30–55 product lines
added and 15–35 removed, and 80–115 test lines added and 5–20 removed.
