# A950: let a venue with a bucket go back after a night upgrade that does not open

**Need** (watcher, 27 Dec 10:36): on a venue with a bucket, two writes made about a minute after the new version starts stop the box going back. Follows #7484, as its own pull request. "Ran" below means a small script calling the real `changeSinceCopy`. Everything else was read, not run.

**Every numbered release has the same problem, bucket or not.** On a venue that files with Veri\*Factu, the first selling start of a new release adds that release's declaration to `declaraciones_responsables` before the server listens (`keepRunningDeclaration`, `boot.ts` about 2159). Ran: one new row there gives `table declaraciones_responsables in venue.db`, so the box stays on the new version. #7484's tests miss it because neither the source start nor the rehearsal image carries a declaration. Cure: let that table gain rows; a changed or removed row still counts. Going back loses only the declaration of a version that wrote nothing else. Delaying the insert is worse: that version could file records with no declaration kept. **It is a fiscal table, so the owner decided: yes (answer 3).**

## Reuse search
Housekeeping's 10-minute wait (`housekeeping.ts:168`, a bare number today); `steadyNow` (`packages/shared`), which a clock correction does not move; the list in `copy.mjs`; `writeDeclarationFolder` (server test helper). Nothing new is needed.

## Change
| File | Change | Lines |
|---|---|---|
| `scripts/box/upgrades/copy.mjs` | add `_litestream_seq` to `TABLES_CHANGING_BY_THEMSELVES`; let `declaraciones_responsables` only gain rows | 1–3 |
| `job-runner.ts`, `housekeeping.ts` | the 10 minutes become one exported constant, used by both waits | 3–5 |
| `backup-stopped-email.ts` | new required `quiet()`; `check()` returns when it is true, after working out `places`, unless a waiting email must be cancelled | 3–5 |
| `box-alert-email.ts` | the same `quiet()` holds the emails of answer 2 | 5–10 |
| `box-alert-email.ts` | unless told otherwise, `quiet` is true until 10 steady minutes after the start | 1–3 |
| `replacement-hold.ts` | a replaced box, which only waits, holds no email | 1 |

- **The look at the backups goes on each minute,** so the one-hour count and good backups seen meanwhile are kept.
- **Restart within the 10 minutes:** the wait begins again. Only what was in memory is lost: "working again" waits for the next good backup, and a first failure is emailed up to one backup interval late. Today's gap is the same, but 60 seconds long.
- **Rejected:** skipping the whole look (loses the above); delaying the whole alert job (a box that keeps restarting would never email); letting the `settings` row differ (it is the venue's settings).
- **`_litestream_lock` stays off the list.** It was empty in every run, and a new empty table already counts as no change (ran). If Litestream ever writes there, the box stays on the new version, the safe side.
- **Odd shapes of `_litestream_seq`:** gone from the live file but in the copy: still a change, named as today. New, or with other columns: no change. Unreadable file: an error, so the box stays.

## Tests
1. `copy.test.mjs`: seq 1→2, no row→row, and a new table with a row give `null`; seq table removed, or a row in `_litestream_lock`, is named; an added declaration row gives `null`, a changed or removed one is named. Fails if the list loses a word or is widened.
2. `backup-stopped-email.test.ts`: while quiet, no save, no mail row and no bucket listing, even with a failure old enough to email; afterwards one save with the backup's own time and one email. Fails without the early return. A waiting email is still cancelled while quiet. Existing cases pass `quiet: () => false`, unchanged.
3. `boot.box-emails.test.ts` (about 1625–1690) pins today's timing. First assert two looks save and send nothing, then move steady time on 10 minutes and keep every old assertion. Stricter than now; fails if boot does not pass the wait.
4. `upgrade-go-back.test.ts`: the second start carries a new release's declaration. Fails today, naming the declaration table.

5. `box-alert-email.duty.test.ts`: while quiet, low space and the filing warning are not queued, a clock before 2024, a replaced box and a full disk are emailed; afterwards a problem still standing is, one that ended is not.

**Changed checks:** only 3. The existing cases in `box-alert-email.duty.test.ts` stay as they are.

**Rehearsal** (`B3_UPGRADE_BUCKET=1`, commit 4939f63013, not yet run): it stops the new server only after `_litestream_seq` has moved, then requires "rolled-back" and the same sales and records. It must fail before this change, naming `_litestream_seq`, and pass after. Give its new version a declaration folder, or it cannot see the finding above. *27 December, later: it passed with this change in the emulator ([what it covered](../../backlog/box.md#automatic-upgrades-with-rollback-until-a-clean-running-restart)).*

## Every other writer in the first 3–4 minutes (no paired spare)
| When | What | Stops going back? |
|---|---|---|
| Handled by #7484 | housekeeping; last-seen times and batteries; `node_sealed_state` | no |
| Before listening | release declaration | **yes, every new release** |
| Before listening | unplanned-stop alert (known exception); "started without an answer" alert (needs an unplanned stop and a silent bucket); leftovers: interrupted mail and invoice claims, setup clock notes, backup-deletion records, new producer | only if there is something to write |
| 60 s, then each minute | alert emails: `backup_watch` (this plan). **A standing problem is emailed again after every start**: low space or unusable clock at about 60 s, filing warning at about 120 s | **yes, if one stands and email is set up** (cured for low space and the filing warning; answer 2). Not cured: an unsent email about a passing problem (low space, clock, filing warning) is cancelled at the first check, and an unsent "backup stopped" email once that place is good again, removed or switched off. Each is a change, so the box stays |
| At once | `fiscal.drain`, `fiscal.reconciliation`, `payments.reconcile`, `card.follow_up`, `mail.send`, `receipt.owed`, `fiscal.refused_corrections`, `fiscal.certificate_reminders`, `menu.activation`, `attendance.end_of_day` and monthly hours, `bills.close_of_day`, `collection.release`, `cloud.suggestions`, `demo.printer` | only if work is due: real work, so staying is right |
| 15 s | `clock.watch` | only after a clock step |
| Any | print agent: address if changed; waiting print jobs | only then |
| Any | bucket copy (only Litestream's own table), `cloud.connection` (venue id, only if none is held), `storage.free_space` (only when it deletes old backups) | otherwise no |
| Any | tamper watch, name tag, error and problem reports, scheduled backups and downloads, tax-office files, customer search, replacement check | no: files, memory or the bucket |

## Documents that become untrue
`.claude/rules/data.md` 257–266 ("Never add to those lists to make room for a write" needs its exceptions named); `deploy/README.md` about 683–700; `docs/developers/conventions-data.md` 6227–6250 (when `backup_watch` is saved); go-back plan section 2 (dated note). Guides: none, `box-status.md` promises no minutes.

## Left out
Paired boxes; a new version that opens and fails later.

## Standing questions
1. *Should it exist?* Yes: without it a venue with a bucket never goes back. Letting one table differ and delaying one save is the simplest way found. Still unavailable without the declaration cure: going back from any real release. 2. *Size:* 13 code and test files, 7 documents, none generated. 3. *Approval:* `~/waitron-campaign/questions.md`, "WATCHER 2026-12-27 10:36", covers the two Litestream tables and the delayed save, once its experiments pass; "11:03" the three causes, the waiting emails and the size; "11:49" the clock email going at once; "WATCHER 2026-12-27 11:24" there records the owner's yes to the declaration table. The owner lands it. 4. *Scratch:* `mktemp -d` only. 5. Not a screen change. 6. Search only inside the one worktree.

## Answers (watcher, 27 December 2026, 11:03) and what was built
1. **`_litestream_seq` may differ: yes.** The 10:36 yes also covers `_litestream_lock`, but it never changed in any run, so it stays off the list.
2. **The `backup_watch` save and its two emails wait 10 minutes after a start: yes. So do repeated emails about a standing problem: yes.** Built for low space and the filing warning. After a start the box cannot tell a repeat from a new problem, because these episodes live in memory only; so both kinds wait, and one still standing after 10 minutes is emailed then.
   - **What an owner loses:** such an email comes up to about 10 minutes later after a start; none comes if the problem ends within them, or if the box never stays on for 10 minutes. The bell shows alerts as before.
   - **Smaller than holding every alert email:** alerts stored in the database are emailed once, not after every start, so holding them would only delay news (box replaced, unplanned stop, clock set). They go at once, as do a rolled-back upgrade and a full disk, which is emailed without a write.
   - **`clock.unusable` goes at once, unlike the watcher's 11:03 answer; the watcher accepted this at 11:49.** Its email says "sales can't be recorded", and an email about refused sales must not wait. A box whose clock reads before 28 October 2024 therefore still stays on the new version.
   - **Added after review:** within the 10 minutes, a waiting "backup stopped" email that is no longer true is cancelled at once, otherwise it would still go out. That is a write, so the box then stays on the new version.
   - **Not held:** the email that a backup was refused for lack of room. It needs a backup to run, and be refused, before the comparison.
3. **`declaraciones_responsables` may gain rows: yes.** The owner, 27 December, 11:24: "Yes, it may go (Recommended)", to: when the box goes back from a version that never opened, may that version's declaration row be ignored in the comparison and go with the going back.
4. **The three experiments are done** (lane A's report to the watcher, 11:17, which also lists what they did not cover): after going back, the box never takes itself for replaced, and a restore from the bucket equals the live data.

```
Land-check:
product: 15-60
tests: 60-140
files:
- scripts/box/upgrades/copy.mjs
- scripts/box/upgrades/copy.test.mjs
- apps/server/src/backup-stopped-email.ts
- apps/server/src/backup-stopped-email.test.ts
- apps/server/src/box-alert-email.ts
- apps/server/src/box-alert-email.duty.test.ts
- apps/server/src/job-runner.ts
- apps/server/src/housekeeping.ts
- apps/server/src/replacement-hold.ts
- apps/server/src/testing/box-email-duty.ts
- apps/server/src/boot.box-emails.test.ts
- apps/server/src/upgrade-go-back.test.ts
- .claude/rules/data.md
- packages/fiscal-verifactu/src/schema/declarations.ts
- packages/fiscal-verifactu/src/classification.ts
- docs/superpowers/specs/2026-10-21-a940-declaracion-responsable-design.md
- deploy/README.md
- docs/developers/conventions-data.md
- docs/superpowers/plans/*a950*
- docs/backlog/box.md
```
