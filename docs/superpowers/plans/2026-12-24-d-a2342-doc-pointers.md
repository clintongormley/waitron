# A2342 · Check document pointers before a push · Lane D

## Reuse search

`git diff-tree --no-commit-id --name-only -r d692d7ab34 | node scripts/changed-packages.mjs`
reports `scope=documentation`. The push changed `docs/developers/conventions-data.md`.
Use `governedFiles()` and `TOPIC_FILES` in `scripts/claude-md-pointers.test.ts:19–27,70–79`
to identify the documents the check reads. Match only these paths in the hook.

- `CLAUDE.md` at the repository root
- `.claude/rules/*.md` directly in that directory
- In `docs/developers/`, exactly `ci-and-gates.md`, `conventions-ui.md`, `conventions-data.md`,
  `testing-guide.md`, `workflow-guide.md`, `design-system.md` and `writing-claims.md`

Reuse the hook’s combined `changed_paths` and `run_step`. The existing `fixture` in
`scripts/pre-push.test.mjs` runs the hook and records pnpm arguments. Set
`PUSH_FAIL=root-tests` to simulate a Vitest failure.

## Test first, then change the hook

1. In `scripts/pre-push.test.mjs` add **checks pointers once on a docs-only push to main**.
   Use the incident document and a main-to-main ref. Expect success and exactly install,
   formatting and the single command below. **Blocks a failed pointer check** repeats
   the push with the failure switch and expects exit 1, the blocked step and its reproduction command.
2. Add **checks pointers before the machinery exit** with `CLAUDE.md`, `.claude/rules/ci.md`
   and `scripts/helper.mjs` together. Expect one check before lint. Exercise each document
   kind alone too. Neither exit should say “and tests skipped”. **Skips unrelated documents** keeps
   `docs/developers/products.md` and a nested rule at install and formatting only.
3. Run `pnpm exec vitest run --maxWorkers=2 scripts/pre-push.test.mjs`. Watch the pointer
   call go missing and the simulated failure return 0.
4. In `.husky/pre-push` after formatting, before either early exit (lines 208–221),
   use anchored grep -E on changed_paths, including removed files. Match rule names with [^/]* so a slash cannot match. Avoid check_changed, which filters deleted files.
   On a match run `pnpm exec vitest run --maxWorkers=2 scripts/claude-md-pointers.test.ts`
   through `run_step`. Update the header and both skip messages to distinguish package
   tests from this check. Keep the existing exits for documentation and machinery.
5. Rerun the hook suite, then run the pointer command separately. Check both passing counts.

Leave ref deletions, unknown ranges, scope selection, CI and the pointer suite unchanged.
An unknown range skips this check. It reads the working tree, so an untracked file can mask a missing target. Changes to targets alone do not trigger it. Keep the seven names aligned with TOPIC_FILES when that list changes. Estimate 12–25 added hook lines and
35–70 added test lines.

Land-check:
product: 12-25
tests: 35-70
files:
- .husky/pre-push
- scripts/pre-push.test.mjs
- docs/superpowers/plans/2026-12-24-d-a2342-doc-pointers.md
