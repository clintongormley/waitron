# A1879 · Till refusal wording

_14 December 2026 (A2037 part 1): `foot-refusal.ts` and `foot-refusal.test.ts` are gone; every till window's foot draws the red line._

## Reuse search

- `rg -n 'bill_pay\.chargeable|table\.move_dishes_floor|give_back\.lost' apps/till/src` finds Pay's
  `refusalText` in `widgets/pay-refusal.ts`, the order's `widgets/portion-picker.ts` and the refund
  windows. Keep the existing formatters and controls. Edit the words in `i18n/strings.ts` and its
  `strings/` catalogues where the audit finds a mismatch. Start the sweep from the
  [Till error inventory](../specs/2026-12-13-a2037-error-inventory.md#2-till-appstillsrc).
- `rg -n 'Request unsuccessful|sale\.error|table\.error|storage\.disk_full' apps/till/src` finds the
  existing unknown-cause words in `i18n/codes.ts` and `i18n/strings.ts`, the disk-full exception and
  `i18n/staff-notices.ts`. Reuse the fallback. Check refusal variants in those files and follow the
  callers before editing a shared key. The 5 December
  [rollout plan](2026-12-05-a1879-refusal-copy.md) names the exceptions and earlier audit.

## Current design and pieces used

- [Current drawings](../../../DESIGN.md#current-drawings) gives Pay `o`, `q`, `r` and `ah` (till
  redesign §7.1–7.11, approved 26 November with 4 December and later amendments), and the order
  `b1`, `b3`, `b5` and wide `b6` (A1984 §§1, 2, 5, 7 and 10, approved 9 December). For a refusal use
  A2037's wording rule and its 13 December approved `t-r2-…-line` for orders and `t-r4-…-line` and
  `t-r5-…-line` for windows and sheets. The earlier floating-over-buttons drawings are superseded.
  A2037 owns the visual migration.
- Keep Pay's shared `packages/ui-core/src/components/wt-form-actions.ts` and its current amount
  field, the order's existing `apps/till/src/widgets/refusal-box.ts` and window
  `apps/till/src/widgets/foot-refusal.ts` drawing until A2037 moves those surfaces, and
  `apps/till/src/widgets/notice-strip.ts` for box state. Keep the existing money formatting in Pay
  and the portion picker. This slice changes copy only.

## Till slice

1. **Finish line.** A waiter using Pay, a table order or another till window sees what failed, with
   the remaining choices still visible. Start with `bill_pay.chargeable` (no tips and a card payment
   limit of `{amount}`), `table.move_dishes_floor` (the bill must retain `{amount}` in received or
   reserved payments), `device_zones.order_in_zone`, `device_zones.table_order_in_zone`,
   `device_zones.table_order_pending`, `device_zones.table_zone_removed`,
   `modifier.no_compatible_size` and `allergy.unanswered`.
   Keep the separate-terminal refund instructions next to the confirmation switch. The portion
   entry's `table.split_quantity_whole_error` has no caller in the till. Keep the existing unknown-cause
   fallback and the full-disk and Waitron-fault exceptions. The fiscal half retains filings,
   handover recovery and clock refusals.
2. **Retain payment facts.** Keep `sale.unconfirmed` and `bill_pay.not_checked` uncertain,
   `bill_pay.sending` pending, `card.no_answer` / `card.pending_check` about the unanswered reader,
   and `bill_pay.invoice_unanswered` about the unconfirmed invoice change. Keep `give_back.lost`'s
   missing reply and never-refund-twice fact. `bill_pay.unconfirmed` says the payment could not be
   confirmed and may have gone through. The existing controls show the available choices.
3. **Fail first, then edit the existing words.** Pin the exact no-tip limit in
   `i18n/strings.test.ts`. Update the literal English and Spanish assertions in
   `widgets/portion-picker.test.ts` and keep the disabled-row and reserved-payment assertions. Use
   `i18n/strings.test.ts`, `i18n/codes.test.ts` and the existing device zone cases for other edited words. Review all five shipped
   languages, retaining any existing wording that already complies and each money placeholder. Run
   the changed assertions on the old words and observe the mismatch. Edit the catalogues, rerun with
   `pnpm --filter @waitron/till exec vitest run <files>` and read the counts. Include the affected
   Pay or order caller suites for field placement and remaining choices. The second branch to land
   resolves overlaps with A2051. Note absent recovery controls for the watcher.
4. **Show and record.** Capture changed states for Lane P in English and Spanish, both themes, at
   phone and desktop widths. The PR lists before and after by language and sources for exceptions.
   Update `docs/backlog.md` to show the Till work done and retain any unfinished Till, box or fiscal
   work. The three starting cases are about 15 changed catalogue lines. Allow 40–120 wording lines
   and 25–70 test lines for the full Till slice, with a three-hour budget.

## Follow-up slices

The watcher cleared this plan with changes on 14 December at 14:01 in Lane D's questions. A second
Till PR handles the 19 form summaries that use `form.fix_fields`. Short forms keep their inline
errors. Use A1888's count line on forms that are long at 390 px. Do Pay's `bill-pay-messages.ts`
last, after A2051 lands. Allow three hours, 60–120 code lines and 80–150 test lines for that PR.

### Box pages

Plan this slice after the Till. Start the reuse search from A2037's server-page inventory and the 5
December plan's Server row. Check the non-fiscal connection and recovery pages against their
existing `connection-bootstrap-page.test.ts`, `recovery-start-again.test.ts` and sibling page
suites. Keep the queue's fiscal, clock, initial-setup and restore master-key exclusions.
