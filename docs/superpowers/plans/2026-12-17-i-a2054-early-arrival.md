# A2054 · My hours — arriving at 23:50 for a 00:30 shift

## Reuse search

- Searched `before_work_date`, `clockInDateByDayStart` and `attendanceEditDateInRange` in `packages/workforce/src/` (paths below). Keep `hours-ui/fix-my-hours-rows.ts` and `fix-from-rota-shift.ts`. They already date 23:50 on the previous evening and 03:00 on the card date. Extend the shared range check in `attendance-day-edit.ts`. Lane I’s temporary browser assertion at `hours-ui/attendance-correction-dialog.rota-shift.test.ts:258` hit “The shift can’t start before the work date.” with both times missing and with the finish pending.
- Traced `fixMyHoursOpening` and `executeAttendanceCommand` across both apps. Keep the dated whole-day request. Switching its date would change which recorded times the box lets you edit. Dropping it would lose the whole-day checks and pending-time pairing.

## Current design

- `DESIGN.md` → Till, redesign §§7.14–7.15 (27 Nov 2026). Keep the 11 Dec approved `h1c` card, `h3/h4f` day and `h2a/h2d` editor over `cb`, plus 12 Dec’s `h2b` breaks. Dashboard My hours (`hX`, one-of-each round 13, 2 Dec) shares the editor. The 14 Dec refusal was the watcher’s, without a frame.

## Pieces used

- In `hours-ui/`, keep `attendance-question-body.ts` and `time.ts` for the question and range, `fix-my-hours-rota.ts` for the pill, `fix-my-hours-fields.ts` for times, muted dates, errors, offset, breaks and Why. Keep `packages/ui/src/components/wt-{dialog,choice-tile,input,combobox,textarea,form-actions,button}.ts` and `packages/shared/src/{date-time,duration-format}.ts` for dates and duration.

## One correction through approval

1. In `hours-ui/attendance-correction-dialog.ts` pass the rota business date to the range check only for the card’s missing clock-in. Allow it only when the card date is `nextDate(businessDay)`. Extend `previewDayMinutes` in `attendance-day-edit.ts` to include that exact new start alongside the displayed day’s sessions. Keep the preview hidden for a lone time.
2. `till-own-time.ts` and `my-hours-panel.ts` send the question id and scheduled local date through `apps/server/src/{till,management}-attendance-api.ts`. In `attendance-response-commands.ts`, reuse the canonical question and `readRotaSubjects` check against the saved start and offset. Grant that earlier date only to one still-missing clock-in within the saved business-day bounds. Keep all other date, target, reason, permission, revision, overlap and sequence checks, including manager proposals.
3. Keep `corrections.ts` checking a pending finish without appending it twice. Both apps use `hours-ui/hours-approval-queue.ts` to recheck the request on the card date and show the arrival’s own date. Keep `requestCorrectionGroup` and `decideCorrectionGroup` appending requests and decisions. `projection.ts` counts the shift on the clock-in date. Leave that day for separate approval. No new fields, routes, storage or payroll rules.

## Proof and size

- First fail then pass both browser cases above. Assert 25 Nov 23:50 → 26 Nov 03:00, offset +60, request date 26, 190 minutes or only the missing start. Extend `apps/till/src/till-app.attendance.test.ts` for the sent request. Rerun Dashboard’s `widgets/my-hours-panel.test.ts`.
- In `attendance-response-commands.test.ts:1716` extend the 5–6 January fixture. First reproduce `correction.invalid/target_scope`. Approve both cases (start first when separate), verify one 190-minute session on 5 January, intact chain and no duplicate. Refuse an earlier day, ordinary card and unrelated edits without writes. Rerun `hours-ui/hours-approval-queue.test.ts` and the server’s `attendance-request.test.ts`.
- Update `apps/server/src/guide/{en,es}/staff.md`, delete A2054 from `docs/backlog.md` and flag the refusal change for Lane P. Send English and Spanish pictures at 390 and 1024 px. Wait for Lane P and green CI. Estimate **30–45 added code lines** and **75–100 added test lines**.
