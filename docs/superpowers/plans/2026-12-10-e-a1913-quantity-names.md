# A1913 · Shared quantity labels on kitchen screens

Staff see `2 × Croqueta` on the station queue, pass, late-send dialog and Make now. The owner wrote `"2 x Croqueta" and this should be a shared component used everywhere` at 12:18 on 7 Dec, in `~/waitron-campaign-shared/desk/done/20261207-1148-p-a1906-quantity-times.md`. The watcher’s reading in Lane E’s queue gives `×` one space on each side. [Quantities and weights](../../../DESIGN.md#quantities-and-weights)

## Current design and pieces used

- **Current design.** [Current drawings](../../../DESIGN.md#current-drawings) names `till/aj` for reaching station and pass, approved 26 Nov, and `mockups/2026-11-29-station-notes/html/` frames 1–5 for notes, approved 29 Nov. Use main’s board layouts and the 7 Dec quantity format. Lane P updates DESIGN.md’s formatter reference after landing. The rule already exists.
- **Pieces used.** Under `apps/till/src/widgets/`, `station-queue.ts`, `pass-board.ts`, `late-send-dialog.ts` and `make-now.ts` already draw dish labels through `dish-format.ts`. Reuse their rows, notices, details, buttons and late-send `wt-dialog`. `kitchen-board-parts.ts` and `queue-crossrefs.ts` format placed and cross-station extras, and `late-send-prompts.ts` prepares extras for the dialog. Reuse these text and accessible-name paths and `quantityText` for decimal marks, trimming and saved units.

## Build and check

1. Change expected labels first. Run `@waitron/till`’s `dish-format.test.ts`, both `station-queue` label suites, `pass-board.dishes.test.ts`, `till-pass-screen.test.ts`, `make-now.test.ts`, `till-app-boot-and-counter.test.ts`, `late-send-dialog.test.ts`, `till-app-late-send.test.ts` and `text-size.layout.test.ts`. Keep the action, fit, grouping and accessibility assertions. Add a case in `late-send-prompts.test.ts` calling `lateSendPrompt` for `extras`: quantity 2 gives `2 × Cheese` and quantity 1 gives `Bacon`. Observe failures on old labels such as `2× Croqueta`, `0,5 kg× Pulpo` and `Cheese x2`. Check the shared public export first in `packages/shared/src/quantity.test.ts` with `2 × Croquette` and `0,35 kg × Octopus`.
2. Add `formatQuantityName(amount: string, name: string): string` in `packages/shared/src/quantity.ts` and export it from `index.ts`. Join the supplied strings with ` × `. Use it in `dishLine`, `dishQuantityText` and `extraLine` in `dish-format.ts`. Let `queue-crossrefs.ts`’s extra formatter return the full label for it and `kitchen-board-parts.ts`. Use the same join for counted extras in `late-send-prompts.ts`. Preserve signs, source names, billed and produced amounts and the omission of a single counted extra’s quantity. Use `quantityText` on weighed extras so `0.250 kg` becomes `0.25 kg`, with the screen’s decimal mark. Rerun the affected suites. Run `till-app-floor-job-list.test.ts` and `cancel-credit-dialog.test.ts` as controls for existing spaced labels.
3. Keep the saved `cancelledExtra` notice text for the paper cut. `apps/server/src/kitchen-ticket-corrections.ts` uses the same text on the slip, and `adjustments-extra-cancel.test.ts` pins it. Capture the ordinary station, pass, late-send and Make now examples before and after at 390 px and desktop, EN/ES, both themes. Include a measured extra and a two-dish Make now case with two extras per dish. Keep per-dish counts and show the Counter preview alongside, which shows the total. Ask the watcher to confirm those examples with the owner before landing. Retitle the two measured-extra tests that currently compare the screen to the paper ticket.
4. Add `scripts/shared-quantity-names.test.ts` for direct template joins using `×` or `x` over product source under `apps/` and `packages/`, following `sourceFilesIn`. Keep an explicit baseline of remaining joins, including `countedExtraText`, and distinguish dimension strings and standalone counts. It checks literal joins. Prove it in a disposable checkout by restoring an old join and adding a duplicate in a different product file. Document the formatter in `shared-pieces.md` and `design-system.md`, the Make now wording in `products.md`, and the label on a grouped row in the EN/ES `kitchen-service.md` guides. Keep screenshots outside Git for Lane P.

Estimate 25–40 product lines added and 12–25 removed, and 115–160 test lines added and 90–125 removed. Budget three hours to open the PR. Other screens, standalone counts, receipts, printed bills and kitchen tickets stay in A1913. Check `×` on the receipt printer in the paper cut and document the `x` fallback if needed. The backlog has no entry to close for this cut.

**11 December, owner decision.** Extras listed under a dish quantity show the amount for each dish,
including in Make now and the Counter preview. The owner chose “1” in the answered desk note
`20261211-0012-e-a1913-extra-amounts.md`, relayed in Lane E’s questions at 11:07.
The Make now response adds the measured amount per dish using the saved order line’s quantity.
The Counter preview divides the saved extra quantity by the dish quantity and displays the saved
unit for a measured extra. The updated pictures compare both with the Station.

**11 December, 16:44 CET, watcher decision after A1980 landed.** Measured dishes keep the unit in the
screen language and read `0.5 kg Pulpo`. Counted dishes use `2 × Croqueta`. The watcher also cleared
moving three matches in the guard's file counts after #5746 moved the corresponding code.

**11 December, 17:39 CET, watcher decision.** Extras follow the dish format when a unit appears.
A weighed extra reads `+ 0,25 kg Queso`. A counted extra keeps the multiplication sign, as in
`+ 2 × Lima`.
