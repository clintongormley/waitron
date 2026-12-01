# A1740. Run the server typecheck alongside the rest of the workspace

Two main pushes hit the compiler deadline on AMD EPYC 7763 GitHub runners.
[30 November, first attempt](https://github.com/clintongormley/waitron/actions/runs/46397150545/attempts/1)
and [1 December](https://github.com/clintongormley/waitron/actions/runs/46609735153/job/142512004548)
both finished 53 projects and spent 182 and 172 seconds getting to Server, which had only 77 and
79 seconds left. Both restored the same pnpm cache, with no swap-out or memory kill. Passing hosted
checks sampled nearby took 161–203 seconds in the compiler and spent 52–68 seconds in Server alone.
The failure shows that the queue of earlier projects and the slowest project exhaust one deadline
in series. It does not isolate a cause inside the compiler or runner.

## One pull request

- [ ] In `scripts/ci-workflow.test.mjs`, adapt the existing typecheck workflow guard first. It
  should fail on the old job because it has one member. Require the exact two complementary
  pnpm selectors, both routed job names and labels, the compiler's failure exit on either member,
  and the existing hosted deadline. Keep the aggregate check that makes a failed member red.
- [ ] In `.github/workflows/ci.yml`, use the existing numbered matrix and disposable inventory
  convention. Member 1 runs `pnpm -r --filter '@waitron/server' --fail-if-no-match typecheck`.
  Member 2 uses the complementary `!@waitron/server` filter. Give each member the same current
  checkout, locked install, memory target, deadline and diagnostic steps. Keep the `code` gate
  and `ci` dependency, with both members reporting when one fails.
- [ ] Run the workflow guard and use pnpm to compare the combined member lists to the unfiltered
  workspace with no duplicates. On the PR and its main merge, read both jobs on the exact head.
  A hosted qualification needs both members under four minutes from start to finish, with checkout
  around ten seconds or less, a clean GitHub incident window and no download 5xx. Record runner,
  setup and compiler times. A pass on a faster model does not establish a measurement on the 7763.
- [ ] Update `docs/developers/ci-and-gates.md` and the CI section of `docs/backlog.md` to describe
  the two checks. A1740 is tracked in the lane queue. Run the normal finish and landing checks.

Expect about 15 workflow lines and 30 guard lines plus short docs. The split spends one extra
checkout and install on each code-selected run. Package scripts, compiler inputs, pre-push checks
and cache policy stay as they are.
