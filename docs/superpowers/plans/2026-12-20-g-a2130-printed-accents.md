# A2130 · Keep capital accents on printed receipts and kitchen tickets

## Reuse search

- `rg -l 'build-glyph-table|glyphRows|TEXT_BAND_HEIGHT' packages/printing apps/server/src docs/developers` found one generator to change. The drawing, PDF and ruler already use the table height.
- `rg -l 'formatSampleReceipt|formatKitchenTicket|renderTicketPdf|formatTenderRefundAcknowledgment' apps/server/src` found three formatters and a PDF renderer to reuse. Decoded text can hide clipping.

## Current design

- `DESIGN.md` Current drawings, Counter `c5`, §8 (owner, 9 Dec 2026). Keep the QR at the receipt’s top.
- Allergy window frame 13, “What reaches the kitchen” (owner, 14 Dec 2026). Keep warnings under each dish. Restore accents without changing words, wrapping, Formats or Patterns.

## Pieces used

- `apps/server/src` keeps `receipt-ticket.ts`, `receipt-dates.ts`, `receipt-money.ts` and `kitchen-ticket.ts` for layout, dates, amounts and allergies.
- `packages/printing/src` keeps `layout.ts` for columns and QR sizing, `text.ts` for letters, `raster-text.ts` for pictures and `escpos.ts` for commands.

## One change and its checks

1. In printing’s `text.test.ts`, require nonempty `glyphRows` with row zero blank for A–Z and ÀÁÇÈÉÍÏÑÒÓÚÜ in both cases (Spanish, Catalan, Galician, Basque). First run `pnpm --filter @waitron/printing test src/text.test.ts`. Use `it.each` so eleven of the twelve listed capitals (all except Ç) show their ink, starting with À (`0e0`).
2. Check Iosevka Term Bold 34.9.0 with `shasum -a 256` against the original header. In `packages/printing/scripts/build-glyph-table.mjs` set `CELL_HEIGHT` 30 and `BASELINE` 24, update the comment and regenerate `src/glyphs.ts`. Keep 12-dot width and 24 px type. Expect 339 entries and only ď, ĥ, ŉ losing half-covered dots.
3. **Rerun the test.** With the verified font, `node inspect` at generator line 136 gave maxima of 0–104 for coverage row 12 across the twelve listed capitals, below the 128 threshold. Compare all 339 new rows 2–29 with the old rows 0–27 once. Investigate any difference. If ink remains, report the offending rows in Lane G’s `questions.md` before changing the test or dimensions. Report an unavailable or mismatched font there too. Never hand-draw letters.
4. Update `test/expected-band.ts`, `text.test.ts`, `escpos.test.ts` and `raster-text.test.ts` for 30/60 dots. Keep rules centred. Say in the PR and check that rules (rows 14–15) read as hyphens and full rows of em dashes (15–16) now read as em dashes instead of hyphens.
5. Update server `.test.ts` suites `receipt-styles`, `receipt-ticket`, `receipt-issuer`, `equipment-label`, `equipment-label-api`, `print-api` and `order-number-slip` for text heights, QR detection and 210/240-dot numbers. Run all changed suites plus `ticket-pdf` for dots and searchable text alignment and `test-page` for ruler labels and ticks.
6. **For campaign watcher clearance**, keep both 4 MiB limits in `print-job-preview.ts` and correct its comment. At 576 dots, 2,000 lines need 4,320,000 image bytes plus 16,000 header bytes. In `print-job-preview.test.ts` check 1,934 lines fit, 1,935 truncate and 2,000 still fit at 512 dots.

Before and after, run Spanish examples from `sample-receipt.test.ts`, `tender-refund-receipt.test.ts` and `kitchen-ticket.allergy.test.ts` (with `crustaceans`) through `ticketDrawing` and `renderTicketPdf` in `ticket-pdf.ts`. Show **JUSTIFICANTE DE DEVOLUCIÓN** and **CRUSTÁCEOS** at one pixel per dot. Keep pictures outside Git.

Update heights and em dashes in `docs/developers/conventions-ui.md`. Remove the clipping item in `docs/backlog/printers.md`. Update the adjacent preview limit and tell readers in the PR that 80 mm, 203 dpi previews fit 1,934 plain lines where 2,000 fit before. The PR’s design rule line gives 28 to 30 dots per normal line, about 7% or 0.25 mm at 203 dpi. The owner lands it.

Estimated lines added/removed are +6/−6 by hand, +341/−341 generated (357-line file), +100/−80 tests, +2/−2 test support and +6/−12 documentation.
