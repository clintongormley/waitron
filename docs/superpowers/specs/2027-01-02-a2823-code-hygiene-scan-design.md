# A2823: keep the code simple, at review, in CI and every night

2027-01-02. The owner: "we should build a regular code-hygiene scan that looks for stuff like this, plus the things we're already checking with the code logic, reuse, and simplification flowchart. because these things keep on reappearing, i
don't see how to stop them at the root", then "yes" to the three parts below. On file sizes: "and yet apparently there are some files over 6000 lines!"

## Why they come back

A review sees one change, so nobody sees the 79th copy of a check. Reviewers are asked what is missing, never what is unnecessary. About 2,100 commits landed in the two weeks before this, so a cleaned-up area is soon out of date.

## 1. At review (done, 2 January)

`~/workspace/tools/review-standing-questions.md`, which every review starts with, has an eighth question: can this check ever say no? Left: the same question in the implementer's brief (`subagent_type: "implementer"`) and in the lanes'
rules, so that the check is not written in the first place. One sentence each.

## 2. In CI: counts that may only go down

One guard, `scripts/code-hygiene.test.ts`, with its limits in one JSON file, beside `product-file-size.test.ts` and built the same way: today's count is the limit, and when the count falls the limit must follow. That method works: since
24 November, code files over 1,000 lines went from 93 to 54, and `till-app.ts` from about 26,000 lines to 6,706.

| Count | Today | Where a first version is |
|---|---|---|
| Functions whose bodies are word-for-word the same | 143 groups, 1,704 lines (ebf27da510) | `simplify/prepare-readers.sh`, `identical.md` |
| Exported functions only tests use | 189, 3,596 lines (the same commit, matched by name) | `simplify/testonly.cjs` |
| Requests that no screen, agent, other box or Cloud sends | not counted | compare the mounted routes with the clients; the exceptions are listed by name |
| A database read whose answer is only used to refuse when it is missing, for a row nothing deletes | 24 calls of one, 79 of another | `simplify/checks/guards.cjs` is a start |
| Test files over 2,000 lines | 274; the biggest has 15,488 | `product-file-size.test.ts` skips test files |

- The scripts are under `~/workspace/.waitron-dev/claude/logic-map/` on the owner's Mac. They are throwaway: take the idea and write it once, properly.
- **Each count first proves itself on a known case, both ways:** it catches one we know about, and passes one that only looks like it. A count that is often wrong is left out, and the pull request says so. The last two rows of code may well fail this.
- The message names the file and the thing to reuse or delete. Raising a limit needs the watcher or the owner, as for file sizes.
- It reads the code once, for all counts, in under 30 seconds, and only in the root checks.
- A moved function must not count as a new one.

Four pull requests: copies; test-only code; requests nobody sends; the rest.

## 3. Every night: one section

- The 45 sections, and what has changed since each was last read, come from `simplify/sections.cjs`, `done.json` and `track.cjs`. Move these three out of the throwaway folder into `~/workspace/tools/code-hygiene/`, with their tests. The logic map's
  Simplified tab goes on reading them.
- **Which section:** the one with the most lines changed since it was last read. Skip a section a lane is rewriting, and say so. Tax code is read like the rest, and nothing in it is changed without the owner.
- **How:** one fresh reader, read-only, on a frozen copy, with the brief we have (`BRIEF-four-questions.md`): reuse, simplification, wasted work, special cases, and the new one, checks that can never say no (`simplify/checks/BRIEF.md`). It gets what
  was found before, so that it doesn't report it again, and what the owner decided to leave.
- **Files over the size limit** in that section get a proposal for where to cut them.
- **The watcher checks the findings by hand**, then sorts them:
  - nobody would notice, and no money or tax: straight to a lane, in small pull requests;
  - a person would notice, or it touches money or tax: onto the logic map, as questions for the owner, a few at a time;
  - wrong, or not worth it: recorded, so that it isn't found again.
- **It must not pile up.** With more than three unfinished clean-ups, the night is skipped. New findings wait for old fixes.
- **Cost:** about half a million tokens a night for reading (four readers on 2 January used 450,000 to 690,000 each), plus the fixes. About six weeks for everything once.
- **After four weeks, look at whether it earns its keep:** lines removed, findings that were wrong, and whether new ones still appear in sections already read. If part 1 and 2 work, the nights get fewer. The owner decides.

## Not included

The review of workflows with the owner goes on as it is: a scan can't decide what Waitron should do. No automatic edits: a lane makes each change, with tests, and it is reviewed.

## Who does what

Part 1's rest and part 3: the watcher. Part 2: one lane, light review; the guard changes no product code. Part 2 can start at once. Part 3 starts when the clean-up of the checks found on 2 January is queued.
