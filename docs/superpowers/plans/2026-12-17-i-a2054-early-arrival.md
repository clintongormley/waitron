# A2054 · My hours — arriving at 23:50 for a 00:30 shift

## Reuse search

- Searched `before_work_date`, `clockInDateByDayStart` and `attendanceEditDateInRange` in `packages/workforce/src/` (paths below). Keep `hours-ui/fix-my-hours-rows.ts` and `fix-from-rota-shift.ts`. They already date 23:50 on the previous evening and 03:00 on the card date. Extend the shared range check in `attendance-day-edit.ts`. Lane I’s temporary browser assertion at `hours-ui/attendance-correction-dialog.rota-shift.test.ts:258` hit “The shift can’t start before the work date.” with both times missing and with the finish pending.
- Traced `fixMyHoursOpening` and `executeAttendanceCommand` across both apps. Keep the dated whole-day request. Switching its date would change which recorded times the box lets you edit. Dropping it would lose the whole-day checks and pending-time pairing.

## Current design

- `DESIGN.md` → Till, redesign §§7.14–7.15 (27 Nov 2026). Keep the 11 Dec approved `h1c` card, `h3/h4f` day and `h2a/h2d` editor over `cb`, plus 12 Dec’s `h2b` breaks. Dashboard My hours (`hX`, one-of-each round 13, 2 Dec) shares the editor. The 14 Dec refusal was the watcher’s, without a frame.

## Pieces used

- In `hours-ui/`, keep `attendance-question-body.ts` and `time.ts` for the question and range, `fix-my-hours-rota.ts` for the pill, `fix-my-hours-fields.ts` for times, muted dates, errors, offset, breaks and Why. Keep `packages/ui/src/components/wt-{dialog,choice-tile,input,combobox,textarea,form-actions,button}.ts` and `packages/shared/src/{date-time,duration-format}.ts` for dates and duration.

## One correction through approval

1. You can send 23:50 on 25 November for the 00:30 shift on 26 November, including when its finish already awaits approval. Keep the question id and date both apps send today. In `hours-ui/attendance-correction-dialog.ts` and `attendance-response-commands.ts`, pass the business date to the shared check only for the rota card’s one still-missing clock-in when the scheduled local start is on the next calendar date. On the box reuse the canonical question and the saved shift check at lines 254–263.
2. **Watcher, 17 Dec 07:44.** Use the start of that business day as the earliest instant (05:00 in the fixture, so even 06:00 qualifies). Read the existing day’s start instant alongside its date in `canonicalQuestion`. The card already assigns times before the boundary to the next date. Keep the other date, target, reason, permission, revision, ordering and manager limits. A clash outside the displayed day still gets the box’s existing refusal on submission.
3. Show “Worked would be” for the earlier start using the arrival date, keeping the lone time without a preview. Remove the unused refusal and its four translations (watcher, 07:49). Keep `previewDayMinutes`, the approval queue’s dated times and `corrections.ts` pairing unchanged. Append requests and decisions as today. Count hours on the actual arrival date without approving that day from this card. A separately approved pending finish takes the open shift’s date and approves that day (watcher, 07:53). Keep closed snapshots frozen and report later differences as today. No changes to apps, APIs, storage or payroll rules.

## Proof and size

- Reverse the watcher’s 14 Dec refusal expectation at line 258 in both cases. Assert 25 Nov 23:50 → 26 Nov 03:00 at +60, request date 26, only missing times sent and no misleading total alongside `clockedLunch()`.
- Extend `attendance-response-commands.test.ts:1716` after reproducing `correction.invalid` at line 348. Approve both variants, start first if separate. Verify one 190-minute session on 5 January, history intact and no day approval from the card. Only the separate finish approval approves that day. Test the agreed boundary, ordinary card and unrelated dates. Rerun `pay-period-closure.test.ts` and `hours-ui/hours-approval-queue.test.ts`.
- Delete A2054 from `docs/backlog.md`. Send Lane P the replacement for `DESIGN.md:1966` (allow this arrival and count the shift on the arrival date) and English and Spanish pictures at 390 and 1024 px. Wait for Lane P and green CI. Estimate **25–40 added code lines** and **65–95 added test lines**.

## Watcher clarification, 17 December 08:02 and 08:07

Count all shifts in the editor in `previewDayMinutes`, including lunch (6 h 35 with the night shift). A manager using Change can keep the exact previous-evening arrival from the request being replaced. Test the changed finish in the manager dialog and the box, which must refuse a different previous-evening time. The watcher cleared 69 added production lines and 152 added test lines.
