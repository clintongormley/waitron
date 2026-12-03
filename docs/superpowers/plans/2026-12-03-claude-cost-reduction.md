# Cutting what Claude costs us: the known savings, then model trials

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cut the Claude usage the Waitron work burns, first by removing waste we have measured, then by
testing whether cheaper models or cheaper helpers do some jobs equally well.

**Approach:** Measure a baseline with the scripts we already have, make four low-risk changes, then run
two kinds of trial: replaying finished tasks on the cheaper model side by side, and a live trial in one
lane. The reviews stay exactly as they are in every trial, because they are how we measure "equally
good".

**Tools:** Claude Code 2.1.334 helper and command files (`~/.claude/agents`, `~/.claude/commands`),
the lane runners (`~/waitron-campaign-shared/runner-lib.sh`), the measuring scripts in
`~/waitron-campaign-shared/cost-measure/`, and this repository's `CLAUDE.md`.

**Spec:** there is no separate design document. The findings below are the spec. They come from a
2026-12-03 session that read every Claude Code conversation record on this Mac (every login folder,
counting each request once) and priced it at Anthropic's published API rates.

## Owner answers (2026-12-03)

1. **What the saving is for:** the owner answered "y" to "API billing, or more out of the
   subscriptions?", which does not pick one. Taken as: both count. The trials report dollars at API
   prices and the weekly-allowance percentage, side by side.
2. **A time-limited exception to "everything runs on Opus 5.5" for the trials: approved.** It covers
   the trial lane's `sonnet` items and the replays only, and ends with Task B3.
3. **Trial lane and account: "as you recommend".** **Lane C** (screens: the order screen's menu browser
   and the "one of each" rounds, medium-sized and not fiscal), on **javier@waitron.io
   (`~/.claude-javier`) alone**. Not L (invoices and filing), A (its current item is fiscal), B
   (discounts on invoices), O (payments), P (reviews only) or N (too few items for two weeks). B0
   step 2 pins lane C to `~/.claude-javier` alone and removes it from every other lane's pin list,
   when B2 starts and not before. Lane C uses roughly one account's week by itself, so little
   capacity is lost.
4. **Allowance for the replays: approved** (estimate $150–250 at API prices). My call: replays run on
   a pool account with room after the Friday 4 Dec reset, never on the watcher's account.
5. **(2026-12-03, during Task A2) How Codex gets the rules that move out of the root file: "Ok option
   2".** Codex reads the `.claude/rules/` files only for the folders it works in, as Claude Code
   does, rather than all of them (the owner: "I don't want to kill codex quota either"). A week after
   A2 lands, Codex's session records are checked for those reads.
6. **(2026-12-03, before B2) How lane C runs the live trial: "One item at a time".** B2 starts once
   lane C's items open at the time (TILL-REDESIGN-ORDER-MENU, A1802, the parked A1800) have landed
   or parked. During the trial lane C keeps one unparked item open at a time, and a firing runs on
   Sonnet only when every item it may touch is marked `trial: sonnet`. The plan's "the in-progress
   item's mark" assumed one item at a time, which lane C does not otherwise keep.
7. **(2026-12-03, during B2's build) The trial account: "you can use a different account for it to
   separate the trials".** javier@ also runs the watcher's hourly review and plan reads by default
   (`REVIEW_CLAUDE_DIR` in `codex-review/run.sh` and `plan.sh`), which would mix into the trial's
   figures. So lane C runs the trial on **support@waitron.io (`~/.claude-support`) alone**, an
   account no lane's pins name, and the watcher sends no review or plan read to it until Task B3.
   This replaces answer 3's javier@.

## What we found (the spec)

> **2026-12-03, Task 0:** `cost-report.py` reproduces the totals below, but by its method the last
> 7 days' command output is $3.5k, not $5.6k, and the kind-of-work rows split differently. Later
> comparisons use its baseline in `~/waitron-campaign-shared/cost-trial.md`, not these two figures.

Measured over 3 Nov – 2 Dec 2026 (transcripts before 1 Nov are already deleted by Claude Code):

- **Total at API prices: $53,985 for the 30 days.** The last 7 days cost $17,198, a pace of about
  $74,000 a month. Opus 5.5 was 98% of it.
- **By kind of token:** cache reads 45%, cache writes 37%, output 19%, fresh input almost nothing.
- **By kind of work:** reviews $11.6k, implementers $8.3k, lane runners $7.1k, the `finish-branch`
  runner $6.5k, fixing review findings $4.9k, plans and specs $4.3k, the watcher $3.7k, the owner's
  own sessions $3.2k, other helpers $2.6k, searching $0.7k.
- **The fixed starting load costs $16.7k a month (31%).** Every conversation starts at about
  72,000 tokens (median over the month; about 103,000 when measured today), and there were 16,929
  conversations averaging 45 steps. Rule of thumb: **each 1,000 tokens every conversation loads costs
  about $240 a month.** Measured parts of today's 103,000: Waitron's `CLAUDE.md` 42,245 tokens; the
  memory index 4,823; skills listing about 2,900; MCP servers about 900; everything else (Claude
  Code's own instructions, tools, global `CLAUDE.md`, plugin hooks) about 52,000. The Waitron file grew
  from 78 KB on 1 Nov to 110 KB on 1 Dec; its own §7 asks for a sweep past about 71 KB.
- **Cache expiring during pauses: $4.8k a month.** After a pause over 5 minutes the whole context is
  written again. 5,189 times in the month; 3,146 of them after pauses of only 5–10 minutes.
  Re-writing a 100,000-token context costs about $0.50; reading it from cache costs about $0.02.
  Moving everything to the 1-hour cache would cost about $8.3k more in writes to save about $4k, so
  the fix is in how waits are written, not a setting.
- **Command output carried through later steps:** an estimated $5.6k in the last 7 days (estimate:
  output characters ÷ 2.6 per token, written once, then read on every later step). Largest single
  kind: reading file slices with `sed -n` ($1.3k), then `rg`, then `git diff`. How much is avoidable
  is not known.
- **Long sessions matter less than expected:** steps after the 100th are 13% of the cost.
- **Model prices per million tokens** (input / output / cache read; cache writes are 1.25× input for
  5 minutes, 2× for an hour): Opus 5.5 $4 / $20 / $0.20; Sonnet 5.5 $2 / $10 / $0.10, exactly half of
  Opus on every kind; Haiku 5.5 $0.10 / $0.50, but $0.50 / $2.50 once a request carries over 100,000
  tokens, which 82% of ours do, so the same month on Haiku would cost about 16% of the Opus figure.
- **Explore** (Claude Code's built-in read-only search helper) starts at about 15,000 tokens. Every
  other helper starts at about 72,000. It ran 105 times in the month against about 8,700
  general-purpose helpers.

## Global constraints

- Fiscal items (anything touching `packages/fiscal-verifactu`, the chain, invoice series or the
  outbox) are **excluded from every trial**, as they were from the October effort trial.
- **Reviews do not change during a trial:** per-task reviewers, the fresh-context plan review, the
  Codex run-it seat and the convention seat keep their current models. They are the measuring
  instrument.
- Rules move **word for word**. Moving a rule into another file never rewords it (a rewording is a new
  claim, root `CLAUDE.md` §1).
- The owner's own instruction files (`~/.claude/CLAUDE.md`, the memory index) change only after the
  owner has seen the diff.
- Every trial result is a row in `~/waitron-campaign-shared/cost-trial.md`, written when the item lands
  or is abandoned. Only the owner ends a trial or changes a rule from it; the watcher reports.
- State the experiment, not the conclusion: every check below says what a failing result would print.

## Review focus

1. **A helper working in one folder needs a rule kept in another.** For example, a server change that
   touches a screen's wording rule. Task A2's map keeps every cross-cutting rule at the root, and its
   check lists each moved rule with the folders that load it.
2. **The trial lane's account is shared after all.** Then the allowance figure is meaningless. Task B0
   pins it and B2 checks the pin on every firing.
3. **A Sonnet helper quietly runs on Opus** (a model setting ignored). B0 checks the model recorded in
   the transcript, not the file.
4. **Polling every 4 minutes on a very long wait costs more than one rewrite.** Past about 100 minutes
   (25 reads at $0.02 against one $0.50 rewrite) polling loses. Task A4's rule stops polling then.
5. **Replays judged by someone who knows which model wrote which diff.** Task B1's judge gets the two
   diffs as X and Y in random order.

---

## Phase 0: baseline

### Task 0: Make the measuring scripts repeatable and record the baseline

**Files:**
- Create: `~/waitron-campaign-shared/cost-measure/cost-report.py`, `~/waitron-campaign-shared/cost-measure/README.md`
- Create: `~/waitron-campaign-shared/cost-trial.md`
- Uses: `usage.py`, `cost.py`, `byfile.py`, `seq.py`, `tools.py` in the same folder (saved 2026-12-03, written to run from a scratch folder; they write `.pkl` files into the current folder)

**Produces:** `cost-report.py --from YYYY-MM-DD --to YYYY-MM-DD [--profile <login folder>]` printing
total, per day, per kind of work, starting-load cost,
rewrites-after-pause cost, and command-output cost. Later tasks compare against its output.

- [ ] **Step 1:** Fold the five scripts into `cost-report.py`, keeping their pricing table and the
  "count each message id once" rule. The kind-of-work rules are the ones that produced the table
  above (helper type, then the helper's description, then the first words of a top-level session).
- [ ] **Step 2:** Run `python3 -I cost-report.py --from 2026-11-03 --to 2026-12-02`. Passing means:
  total within 2% of $53,985, starting load within 5% of $16.7k, rewrites within 5% of $4.8k. A
  failing run shows a different total, most likely from double-counting shared login folders.
- [ ] **Step 3:** Write the baseline figures and one `python3 ~/workspace/tools/lane-status.py`
  reading into `cost-trial.md` under "Baseline". The README says what each figure means and how it
  is estimated.

## Phase A: the known savings

### Task A1: Find out how Claude Code loads rules from subfolders, before moving any

Experiment only, nothing in the repository changes. Results go in `cost-trial.md`.

- [ ] **Step 1:** In a throwaway git repo under `mktemp -d`, put a root `CLAUDE.md` holding the
  sentence `ROOT-MARKER-1`, `pkg/a/CLAUDE.md` holding `SUB-MARKER-2`, a file `pkg/a/x.ts`, and
  `.claude/rules/b.md` with `paths: ["pkg/b/**"]` front matter holding `PATH-MARKER-3`.
- [ ] **Step 2:** Ask `claude -p --output-format json "List every sentence you were given that
  contains MARKER"` in four situations: before any file is read; after `Read pkg/a/x.ts`; inside a
  general-purpose helper that reads `pkg/a/x.ts`; with `@pkg/shared.md` imported from
  `pkg/a/CLAUDE.md`. Record the starting load (input + cache write + cache read) for each. A rule
  that does not load shows no marker and no rise in starting load; the root marker is the control
  that must always appear.
- [ ] **Step 3:** Record which mechanisms work, for which kind of session, in `cost-trial.md`. If
  neither subfolder files nor path rules load lazily for helpers, stop Task A2 and report to the
  owner. A smaller root file is then the only lever, and it is a pruning decision.

### Task A2: Split Waitron's `CLAUDE.md` so most rules load only where they apply

**Files:** root `CLAUDE.md`, new area rule files in the form Task A1 proved, and
`scripts/claude-md-pointers.test.ts` if it needs to learn the new files. Normal PR flow: the root
`CLAUDE.md` is format-checked.

- [ ] **Step 1: Map every rule.** One table row per bullet: its section, the folders whose work it
  governs, and where it goes. **Stays at the root:** §1 (writing claims), §5 (fiscal invariants), §6
  (workflow), §7, the topic-file index, and any rule whose row names folders in more than one area.
  **Candidates to move:** §2's CI and workflow traps (to the folder holding the workflows and
  `scripts/`), §3's screen rules (to the app and UI packages), §3's data rules (to `packages/db`,
  `packages/store`, `apps/server`), and §4's browser-test rules (to the UI packages). One shared
  file imported by several folders, where Task A1 showed imports load lazily.
- [ ] **Step 2: Check nothing was lost.** A one-off script lists each bullet's bold opening sentence in
  the old file and in all the new files. Passing means every one appears exactly once. A failing
  run names the bullet that is missing or duplicated.
- [ ] **Step 3: Measure.** The starting load of a session in the repo root, measured the Task A1 way.
  Target: the root file at or under 20,000 tokens (from 42,245). Report the figure whatever it is.
- [ ] **Step 4:** Update §7 to say where an area rule goes from now on. Run
  `pnpm exec vitest run scripts/claude-md-pointers.test.ts` and read its `Tests` count.
- [ ] **Step 5:** `/finish-branch`, then wait for the owner to land it (landing is the owner's call).

### Task A3: Trim the global `CLAUDE.md` and the memory index

- [ ] **Step 1:** Measure both in tokens the Task A1 way (`--append-system-prompt "$(cat <file>)"` in
  an empty folder, minus the empty folder's figure).
- [ ] **Step 2:** Global `CLAUDE.md`: move each rule's receipt (its "Cost:" line, measurements and
  dated history) into `~/.claude/docs/global-receipts.md`, leaving the rule and a one-line pointer,
  the way Waitron's file works. Target: half its measured size.
- [ ] **Step 3:** Memory index: shorten each line's hook to what recall needs. Never drop a line.
- [ ] **Step 4:** Show the owner both diffs; save only what they approve. Re-measure and record.

### Task A4: Stop the cache expiring in waits

- [ ] **Step 1:** Extend `cost-report.py` with `--pauses`. For each rewrite after a pause over 5
  minutes, it records the last tool call before the pause (name and first words) and the kind of
  work, then lists the top 10 sources by cost.
- [ ] **Step 2:** For each of the top three sources that is a polling wait (CI watches,
  `gh run watch`, sleeps, wake-ups): change it to check at most every 4 minutes while the expected
  wait is under about 90 minutes, and to wait once beyond that. Where the source is a parent waiting
  on a long helper, write it down and leave it: there is no cheap fix there.
- [ ] **Step 3:** One week later, run `--pauses` again. Passing means the rewrites from the changed
  sources fall. Record both runs.

### Task A5: Send look-ups to the search helper

- [ ] **Step 1:** In each lane's `RUNNER.md`, the watch-campaigns skill and `finish-branch.md`, add one
  line: a helper whose only job is to find or read code is dispatched as `subagent_type: "Explore"`.
  A helper that reviews or changes anything is not.
- [ ] **Step 2:** One week later, compare Explore dispatches and the cost of general-purpose
  "research/find" helpers with the baseline.

### Task A6: Make command output smaller

- [ ] **Step 1:** In `implementer.md`, `fix-worker.md` and the review briefs, add: find the lines with
  `rg -n` before reading, read the range needed rather than whole files, run tests with a quiet
  reporter and show only failures. This is guidance only; nothing enforces it.
- [ ] **Step 2:** One week later, compare `cost-report.py`'s command-output figure per tool with the
  baseline. This lever was not measured beforehand, so report the result as found.

## Phase B: the model and helper trials

### Task B0: Set up the trial helpers and check they really run on the model named

**Files (all in `~/.claude`, which every login folder shares):**
- Create: `agents/implementer-sonnet.md` (a copy of `implementer.md` with `model: sonnet`,
  `effort: medium`), `agents/fix-worker-sonnet.md` (the same for `fix-worker.md`),
  `agents/explore-haiku.md` (read-only tools, `model: haiku`, the same job as Explore)
- Create: `commands/finish-branch-sonnet.md`, generated by a small script from `finish-branch.md`
  that changes only the front matter (adds `model: sonnet`), so the two never drift. Regenerate it
  whenever `finish-branch.md` changes.

- [ ] **Step 1:** Dispatch each new helper once on a trivial task and read the model recorded in its
  transcript. Passing means `claude-sonnet-5-5` or `claude-haiku-5-5`; a failing run shows
  `claude-opus-5-5` (the setting was ignored). Check the `finish-branch-sonnet` fork the same way;
  if `model:` does not apply to a forked command, record that and drop the command from B2.
- [ ] **Step 2:** Set up the trial lane's account to be used by no other lane, through the picker's
  pins (never by hand-editing the assignment file).

### Task B1: Replay finished tasks side by side (the fair comparison)

- [ ] **Step 1: Pick the tasks.** About 24 implementer tasks and 8 fix-worker tasks from non-fiscal
  items landed in the last three weeks: a third small, a third medium, a third large by the
  original's step count. For each, record the starting commit and the exact brief the original
  helper received (the dispatch's prompt in its parent transcript), plus the original's cost and
  result.
- [ ] **Step 2: Rerun each task** in a throwaway worktree at its starting commit with the same brief:
  once as `implementer-sonnet` at medium effort, and once at high (Sonnet 5.5's effort levels were
  recalibrated, so both are worth seeing). Fix-worker tasks run once, on `fix-worker-sonnet`.
- [ ] **Step 3: Judge blind.** A fresh Opus reviewer at high effort gets the plan task, the brief and
  the two diffs labelled X and Y in random order. It runs the task's tests on each and lists real
  defects in each, using the per-task reviewer's standing questions. It also says which it would
  merge, or both. The judge never sees which model wrote which diff.
- [ ] **Step 4: Search helper.** Take 10 past look-up questions (Explore dispatches and "find/trace"
  helper descriptions) and run each on `explore-haiku` and on Explore. An Opus judge compares each
  pair with the files: correct, partly correct, or wrong.
- [ ] **Step 5:** Record one row per replay in `cost-trial.md`: task, size, arm, API-price cost,
  steps, minutes, defects found, which the judge would merge. Summarise per arm and size.

### Task B2: Live trial in one lane

Runs after Task A2 lands, so the rule-file change does not land mid-trial. Planned length: two weeks,
assessed as rows arrive, the way the October trials were.

- [ ] **Step 1: Alternate items within the trial lane.** The first item after the trial starts is
  `trial: sonnet`, the next `trial: opus`, and so on, written into the item's heading beside its
  `started` stamp and never changed. On a `sonnet` item: the lane runner on Sonnet (`runner-lib.sh`
  reads the in-progress item's mark and sets `LANE_CLAUDE_MODEL=sonnet`; add a case for it to
  `tests/runner.test.sh`), implementers as `implementer-sonnet`, spelled-out fixes as
  `fix-worker-sonnet`, and `finish-branch-sonnet`. Specs, plans and the plan review stay on Opus,
  dispatched with an explicit `model: opus`. Every review seat is unchanged.
- [ ] **Step 2: One row per item when it lands**, with the October trials' columns (implementer
  tasks, defects reviews found in code the arm wrote, fix rounds, first CI result, firing logs) plus:
  API-price cost from `cost-report.py --profile <trial account>`, the weekly-allowance percentage
  used (lane-status before and after each firing, on the trial lane's own account), and hours.
- [ ] **Step 3: Stop early** if a `sonnet` item lands a defect that later turns up on `main`, or if
  the watcher sees repeated defects the `opus` items would not plausibly have made. Tell the owner
  either way.

### Task B3: Report and decide

- [ ] **Step 1:** Once B1 is complete and B2 has at least 15 items in each arm, the watcher writes the
  assessment in `cost-trial.md`. For each role (implementer, fixes, lane runner, `finish-branch`
  runner, look-ups): cost per item in both arms, defects per task, first-CI pass rate, and the
  replays' blind verdicts.
- [ ] **Step 2: Proposed bar for moving a role to the cheaper model** (the owner may change it): cost
  per item at least 25% lower; defects per task no more than the Opus arm's plus a quarter; first-CI
  pass rate no more than one in ten lower; no defect from the cheaper arm reached `main`; and in B1,
  the judge would merge the cheaper diff at least as often as the Opus one.
- [ ] **Step 3:** The owner decides per role. Then update the global `CLAUDE.md` model-selection rules
  to match, make the winning helper files the defaults (or delete the `-sonnet` and `-haiku` copies),
  and set `Status: done` on the ledger.

## Order and what can run together

Task 0 first. A1 then A2 (a pull request). A3, A4, A5, A6, B0 and B1 can run alongside A2. B2 starts
when A2 has landed. B3 last. Expected saving from Phase
A alone, at November's volume: roughly $9,000 a month at API prices. The trials decide the rest; at
their best, moving the routine roles to Sonnet saves about 30% more.
