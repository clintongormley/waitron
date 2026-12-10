# A1990 · Pause shift swaps · PR #5711

The owner agreed to “Pause while it’s a draft” on 10 Dec at 12:54 (`desk/done/20261210-0326-d-a1990-swap-shifts.md`). The watcher’s 12:58 relay says unchanged offers return on publication and offers for changed or removed shifts are withdrawn. This replaces the [earlier plan’s](2026-12-10-d-a1990-shift-swap-details.md) Accept rule. The watcher cleared this plan at 20:59 the same day. Offers still name one colleague.

## Box behaviour

- Keep `packages/workforce/src/clocking.ts`’s existing copy mapping and offer ID. Both referenced shifts must belong to the named people and be published with no draft for their period before staff can accept. In `shift-swaps.ts`, share the availability check with `schedule-reads.ts`. Check identity and offer state before availability. Either side can pause an exchange, even across weeks.
- Refuse new offers against draft, currently being edited or superseded shifts, after both existence and ownership checks. The old published shift can still appear in the picker while its draft is open. An abandoned draft keeps the pause in place. Add `swap.shift_unavailable` in Workforce `errors.ts`, map it to 409 in Server `me-api.ts` and `schedule-api.ts`, and translate it in both apps’ `i18n/codes.ts` (“The rota for this shift is being changed.” / “El cuadrante de este turno se está modificando.”).
- Withdraw `requested` and `accepted` offers when a saved edit changes either shift’s person or hours, including offsets, or either shift is removed. The offer disappears for both people. Save the shift and withdraw the offer in the existing `clocking.ts` transaction before removal can turn an exchange into a giveaway. Equal saves and area or role edits keep the offer. Restoring the original hours after saving different hours leaves the offer withdrawn. At publication, withdraw pending offers still pointing at the outgoing version. Preserve the existing decisions and decided history rules.

## Current design and pieces used

- **Current design.** [DESIGN.md](../../../DESIGN.md#screens-with-no-approved-drawing) uses main’s screens for Approvals, My schedule and Rota (owner, 7 Dec). Follow Business day (7 Dec) and Time range (8 Dec). The 10 Dec decision changes eligibility.
- **Pieces used.** Keep the rows, status text, empty states and `wt-button` actions in `apps/dashboard/src/screens/{approvals,my-schedule}-screen.ts` and `apps/till/src/screens/till-schedule-screen.ts`. Reuse Workforce `hours-ui/time.ts`’s `formatScheduledShift`, including `(+1)`. Keep the Return shift line. Hide Accept in the two staff screens when either required time is unavailable. Use their existing refresh paths.
- In `packages/staffing/src/dashboard/strings.ts`, keep the Rota dialogs and counts. Use “Saving this change withdraws the open swap.” / “Guardar este cambio retira el cambio de turno pendiente.” and “Deleting this shift withdraws its open swaps.” / “Eliminar este turno retira sus cambios de turno pendientes.” The week notice says “Unaccepted offers pause while the rota is in draft.” / “Las ofertas sin aceptar se pausan mientras el cuadrante está en borrador.” Update the English and Spanish staff guides, the A585 note in `docs/backlog/workforce.md` and the dated pointer at A585 spec decision 5.

## Tests and size

- In Workforce `scheduling.test.ts`, replace the draft Accept expectation with a refusal and same-ID acceptance after unchanged publication. Update `schedule-reads.test.ts`’s changed-hours and late-request cases to expect withdrawal. In `shift-swaps.test.ts`, cover a return shift in a different draft week and a new request against the old published shift. Pin removal of either side, retained no-op saves and decided history in the corresponding existing cases. Run the tests red, then green.
- In Server `me-api.test.ts` and `schedule-api.test.ts`, check 409 and the same refusal code. In both My schedule screen tests, check the missing Accept and its return on refresh. Run the existing Approvals and Staffing shift editor and rota notice tests. Retake Approvals and My schedule pictures at 390 and 1440 px, English and Spanish, both themes, for Lane P and the owner before landing.

Estimated rework on top of #5711: 110–150 added product lines and 125–175 added test lines, plus the guide and backlog notes. One PR with the existing schema and endpoints.
