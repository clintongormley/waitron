# A1643: a correction leaves what is left of an invoice in a shape a new invoice can carry

Status: plan, 8 December 2026, lane L. Asked for by the owner on #5611 (picker, 8 December 20:30,
lane L's `questions.md`, "WATCHER 2026-12-08 20:30"): "instead, if we get into this situation, we
should always move 1 cent across, then we never get blocked in the next step". The watcher's brief
is under the same heading. Fiscal: two Codex run-it reviews; the owner lands.

**Deviation, 8 December 2026.** This plan first had the correction re-split what is left like a
fresh sale, with `splitGross`. That rule is replaced by the one-cent move in §2, which the watcher
accepted at 22:36, because `splitGross` flips a correction's sign on line-rounded bills of several
lines. Ten €1.00 lines at 21% are stored as 8.30 + 1.70. Giving back €9.76 takes 8.07 + 1.69 and
leaves 0.23 + 0.01. A further one-cent give-back leaves €0.23, which `splitGross` splits as
0.19 + 0.04, so that give-back of 0.01 would take 0.04 of base and −0.03 of VAT (filed as −0.04 and
+0.03). The one-cent move takes 0.01 + 0.00 and leaves 0.22 + 0.01. Measured with a scratch Vitest
file calling the branch's `correctionBaseAtRate` and `splitGross`.

## 1. Outcome

After a give-back or a refund that leaves a few cents on an invoice, staff can still use **Change
customer** and **Make full invoice** on it. Today both fail with a 409 record check failure
(`S1_CUOTA_REPERCUTIDA_SIGN`). Example: €37.00 at 10% is base 33.64 plus VAT 3.36. Giving back
€36.95 takes off 33.59 + 3.36 and leaves 0.05 + 0.00, a pair AEAT refuses on a new invoice because
0.05 × 10% rounds to 0.01. After this change the give-back takes off 33.60 + 3.35 and leaves
0.04 + 0.01.

## 2. Should this exist, and the simplest way

The need is the owner's: never be blocked at the next step. The simplest way is one change in core,
in `correctionBaseAtRate` (`packages/core/src/correction-allocation.ts:183-223`). It decides the
base a correction by differences takes at each VAT rate. Both the calculator that proposes a split
(`allocateCorrectionAmounts`, `:122`) and the writer's check of a supplied split
(`checkPartialCorrectionHistory`, `partial-correction-breakdown.ts:264`) use it. Every give-back and
refund files through `fileCorrectionIn` (`apps/server/src/invoice-corrections.ts:612`; called from
`invoice-correction-cash.ts:219`, `invoice-corrections.ts:722` and `invoice-correction-alerts.ts:201`),
which takes that calculator's split (`:634`). It is the only non-test caller that passes
`partialVatBreakdown` (`:662`, found with `rg partialVatBreakdown`).

**The rule, as built** (`correctionBaseAtRate`, `correction-allocation.ts:183-223`). Today's split
runs first (`:189-194`), kept within two limits (`:198-199`, `:205-206`): the correction's own base is no less
than 0.00 and no more than its gross, and it takes no more base or VAT than the rate still holds.
The code then works out the base and VAT that would be left at the rate (`:209-213`). If
`vatSignRefused` refuses that pair (`:214`), exactly one cent moves: from VAT to base when the base
left is 0.00, so the correction takes one cent less base (`:215-216`); otherwise from base to VAT,
so it takes one cent more (`:217`). The move stands only within the same limits (`:219-220`).
Otherwise the usual split stands and the refused pair is left as it was. This is for a stored pair with
no cent to move, such as 0.15 + 0.00 at 4% or 0.00 + 0.02 at 21%, which a sale does not store but a
writer could: there, moving the cent would give the correction a negative base or VAT and refuse the
give-back (`correction-allocation.test.ts:662`, `:669`). Examples: €37.00 at
10% less €36.95 leaves 0.04 + 0.01 (`:630`); €28.50 at 21% (23.55 + 4.95) less €28.49 leaves 0.01 +
0.00 instead of 0.00 + 0.01 (`:644`).

**The limits, added in review** (both Codex reviews ran first; the second found it). Before this,
the usual split was kept within the rate's whole base and VAT only, so where earlier takings did
not follow the rate, the correction's own base or VAT could come out negative. An invoice that took off an advance whose deduction it re-split
could then refuse a one-cent give-back, on `main` as on this branch: five €0.37 dishes at 4% less a
€1.18 advance file €0.67 as 0.64 + 0.03, and giving back €0.01 worked out as −0.02 base and +0.03
VAT (`sale.correction_history_unusable`). With the limits that cent goes back as 0.00 + 0.01,
leaving 0.64 + 0.02 (`correction-allocation.test.ts:685`, `partial-correction-breakdown.test.ts:716`).
The test that expected an earlier correction filed wholly as base (0.11 + 0.00 at 21%), or wholly as
VAT, to make the next cent refused now expects 0.00 + 0.01 or 0.01 + 0.00
(`correction-allocation.test.ts:263`); that refusal was #2653's on purpose. A history whose earlier
takings at a rate exceed the invoice's base or VAT there is refused
(`sale.correction_history_unusable`): by the calculator at every rate (`remainingLines`,
`correction-allocation.ts:311-319`), and by the writer's check at each rate the correction takes a
dish from (`correction-allocation.ts:200-204`, `partial-correction-breakdown.test.ts:767`). Before
the limits, the writer refused some such splits as `sale.correction_breakdown_invalid` and accepted
others.

**Where the code lives.** Core cannot import `@waitron/menu`, because menu depends on core.
`baseFromGross`, `vatSignRefused`, `centToMove` and `splitGross` moved from menu to
`packages/shared/src/vat-split.ts`, exported from shared's `index.ts:154`. Menu
re-exports `baseFromGross`, `splitGross` and `vatSignRefused` (`pricing.ts:26`), so `rateLines` and
the server importers stay as they are. The one-cent move uses only `vatSignRefused`
(`correction-allocation.ts:13`, `:214`). `baseFromGross` and `centToMove` moved with it because the
core grid test prices bills as a sale does (`pricedAsSale`), and core's tests cannot import menu;
`splitGross` moved to keep the family in one file. The helpers' tests are in
`packages/shared/src/vat-split.test.ts`.

**Restatements** need nothing of their own. A restatement files what is left: the latest version
plus the change (`restate`, `restatement-figures.ts:22`). Today `restatementFigures`
(`record-correction.ts:549-600`) falls back to filing by differences when what is left would fail
the check. After this change it passes, so €8.95 given back of a €9.00 receipt (8.19 + 0.81 at
10%) files a substitution of 0.04 + 0.01 (`apps/server/src/give-back-restatement.e2e.test.ts:242`), and €35.99 given back of a
€36.00 receipt (32.72 + 3.28 at 10%) files a substitution of 0.01 + 0.00 (`:257`). The fallback still serves a correction sent as lines without a split, whose VAT is
worked out from the line bases (`packages/core/src/record-correction.test.ts:3328`).

**Reopen (A1950, #5633).** A close sends the fresh price less the latest version, so what it
restates is `rateLines`' fresh pricing (`pricing.ts:193-236`), which already applies the cent rule
(`:217`). I did not test lines of opposite sign cancelling to base 0.00. Where a close only takes
lines off at a rate, #5633 checks it against `correctionBaseAtRate`. For one €0.05 dish left, that
check expects 0.05 + 0.00 today while the fresh pricing gives 0.04 + 0.01; after this change both give
0.04 + 0.01. #5633 touches neither `correction-allocation.ts` nor `pricing.ts`. Whichever of this PR
and #5633 lands second adds a test: a reopen close leaving one €0.05 dish at 10% is accepted and
leaves 0.04 + 0.01 (watcher, 22:12).

**Already written:** nothing changes (before go-live, CLAUDE.md §3).

## 3. #5611

Close #5611 and replace it with a new PR from `main`. Carry over its two server test setups for
€37.00 / €36.95 (`customer-change-reissue.test.ts`, `full-invoice-reissue-api.test.ts`), with the
expected result changed from refused to succeeds. Drop the rest: the till's refusal sentences and
codes, `left_not_invoiceable`, the reissue checks and `recordCheckRefuses`. Once core leaves what
remains with a VAT sign AEAT accepts, the refusal #5611 named no longer reaches them (point 2 of §8
is the exception). What is left can still fail AEAT's formula check
(`S1_CUOTA_REPERCUTIDA_FORMULA`) where a bill's line rounding builds up, as on a bill of 2,000
€0.06 lines at 10% given back €0.05, on `main` as on this branch (both Codex reviews, 8 December).

## 4. Files and tests (failing tests first)

- `packages/core/src/correction-allocation.test.ts` (each case fails on `main` first):
  - €37.00 at 10% giving back €36.95 → 33.60 + 3.35 (today 33.59 + 3.36).
  - At 21%, €10.28 (8.50 + 1.78) giving back €10.23 → 8.46 + 1.77, leaving 0.04 + 0.01 (today it
    leaves 0.05 + 0.00).
  - Base 0.00 shape: €28.50 at 21% (23.55 + 4.95) giving back €28.49 → 23.54 + 4.95, leaving
    0.01 + 0.00 (today 0.00 + 0.01).
  - Controls that pass before and after: €36.98 off €37.00 still leaves 0.02 + 0.00, since 0.002
    rounds to nothing; a full give-back leaves nothing.
  - An invoice whose advance came off at the same rate: what counts as "left" is what the invoice
    holds.
- `partial-correction-breakdown.test.ts`: the writer accepts a supplied 33.60 / 3.35 and refuses
  33.59 / 3.36.
- `apps/server`: Change customer and Make full invoice succeed on €37.00 / €36.95, and the new
  invoice is 0.04 + 0.01 (today a 409). In `give-back-restatement.e2e.test.ts`, €8.95 given back of
  a €9.00 receipt files a substitution of 0.04 + 0.01 (today by differences). These writes pass the
  chain's own record check (`packages/fiscal-verifactu/src/chain.ts:182`), with the moved cent.

**The experiment I ran**, on the `splitGross` prototype this plan first proposed (see the deviation
note at the top). A Vitest file in a `mktemp -d` folder imported the worktree's
`correction-allocation.ts`, `pricing.ts` and the installed `@waitron/verifactu` 0.2.1 `validate`,
with the rule as a prototype around `correctionBaseAtRate`.

- On the example, today's calculator printed `[["10.00","33.59","3.36"]]` and the prototype printed
  `33.60 3.35 left: 0.04 0.01`.
- `validate` gave `[]` for −33.60 / −3.35 filed three ways: as an R1 by differences, as an R5 by
  differences, and as a plain F2, which has no correction exemption.
- It gave `[]` for 0.04 / 0.01 filed as an F1 and as an R5 substitution. Controls: 0.05 / 0.00 filed
  both ways, and a pair of opposite signs, each gave `["S1_CUOTA_REPERCUTIDA_SIGN"]`.
- Grid, 1,226,697 cases at 4%, 10% and 21%: sales of €0.10–€60.00 taken every 7 cents; every
  give-back leaving up to €1.00 plus every 13th cent below that; and pairs of give-backs. Today's
  rule leaves a refused remainder in 42,630 cases. The prototype changed exactly those 42,630.
  After it, no remainder was refused, every changed correction passed `validate` as an R1 by
  differences, no amount changed sign, and every changed remainder equalled `splitGross` of the
  gross left.
- In 8,474 of the changed cases (2,201 today), the correction's own pair would fail the sign check
  on an ordinary invoice, for example 0.14 + 0.00 at 4%. They pass only because a correction by
  differences is exempt (`formulaExempt`, `validate.js:950`). §6 asks AEAT.

## 5. No change for any other correction

No permanent test keeps a frozen copy of the old `correctionBaseAtRate`. The comparison of the old
function with the one-cent move over a grid ran once, outside the repository; its counts go in the
PR body. Two grids stay as tests in `packages/core/src/correction-allocation.test.ts`:

- one-line bills at 4, 10 and 21%, given back in one or two steps, checking that no remainder is a
  pair `vatSignRefused` refuses and no amount taken or left is negative (`:720`);
- line-rounded bills of 2 to 10 lines, priced as a sale prices them, given back down to their last
  cents one cent at a time, checking the same and that the give-backs add up to the invoice's base
  and VAT (`:763`).

The golden huella test (`write-path.e2e.test.ts`) and `inmutabilidad.test.ts` pass unedited.

## 6. AEAT test service

No mode of the verifactu repo's `scripts/live-aeat.mjs` files these shapes. The closest:
- `final-cent-correction` files R5 corrections by differences of 0.00 / −0.02 and −0.02 / −0.01
  (`:570-578`); I found no recorded result for it.
- `advance-rest` case 4 is an F2 whose VAT is 0.04 away from base × rate (3.92 / 0.43). AEAT
  answered `Correcto` (run 44707265624, `docs/compliance/2026-11-19-adviser-meeting.md:874-878`).

Needed: a new mode, `one-cent-remainder`, landed in verifactu first and run before this PR lands.
It files thirteen records:
- an F1 of €37.00, its R1 by differences of −33.60 / −3.35, the R1 credit of the rest −0.04 / −0.01,
  and a new F1 of 0.04 / 0.01 to another customer;
- an F2 of €0.31 at 4% and its R5 by differences of −0.14 / 0.00;
- an F2 of €37.00 and an R5 substitution restating it to 0.04 / 0.01;
- a control F2 of 0.05 / 0.00, expected `Incorrecto`;
- the line-rounded bill: an F2 of ten €1.00 lines at 21% (8.30 + 1.70), R5s by differences of
  −8.07 / −1.69 and then −0.01 / 0.00, and an R5 substitution restating 0.22 + 0.01.

The PR is done when everything except the control comes back `Correcto`.

## 7. Size, review, landing

- Production code: about 15 lines in `correction-allocation.ts`, about 40 lines moved to shared,
  and one re-export.
- Tests: about 250 lines, about 90 of them carried from #5611, plus the moved menu tests.
- Verifactu mode: about 150 lines.

Fiscal, so the full path: per-task review, then `/finish-branch` with two Codex run-it reviews side
by side. The owner lands both PRs, verifactu first.

## 8. Settled by the watcher (2026-12-08 22:12)

1. A remainder of 0.00 base and 0.01 VAT gets the same rule, the cent moving from VAT to base:
   built.
2. The fiscal-records repair API
   (`packages/fiscal-verifactu/src/record-remedy-corrective-http.ts:82`) stays as it is: it accepts
   a correction as lines without a split, and core works out its VAT from bases the caller chose
   (`record-sale.ts:132-145`), so it can still leave such a remainder. The PR body names it as the
   one path that can.
3. The AEAT test-service mode in §6 runs before this PR lands.
