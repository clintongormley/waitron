## Reuse search

- `rg -n 'changed-packages|outputs.deploy' .github/workflows/ci.yml .husky/pre-push` found one classifier for CI and the hook. `rg -n 'isInertPath|owningPackage|isImageInputPath' scripts/changed-{packages,scope}.mjs` traces #6980’s cause. Nested deploy prose survives the filter at `changed-packages.mjs:169`, has no package at line 237 and selects `global`. CI runs unscoped gates (`ci.yml:277`) even with `full=false`. Keep the separate image decision at lines 162 and `ci.yml:935`.
- `git ls-files '*.md' ':!docs/**' ':!apps/**' ':!packages/**' 'bench/*/package.json'` also found `bench/box-installer/README.md` and `bench/real-upgrade/README.md` outside packages. Only `bench/sqlite-failover` has a bench manifest.
- `rg -n 'nutrition-icons|third-party/README.md' packages/ui-core/{scripts/build,test/package-consumer.test}.mjs scripts/deploy-image-env.test.ts .github/workflows/image-smoke.yml` found a package reader. UI Core copies the nutrition notices (build line 46) and checks the packed README (test lines 164–169). Root and image checks read the third-party notices.

## A2329 · One PR, three hours

1. **Fail first.** In `scripts/changed-packages.test.mjs` add “deploy prose keeps image smoke without widening package selection”. Run `pnpm exec vitest run scripts/changed-packages.test.mjs`. Expect `global` where `formatScope` should give `documentation`, `code=false`, empty packages, `root=false` and `deploy=true` for `deploy/README.md` in both modes. With a staff guide and server source, expect only `@waitron/server` and no separate guide job.
2. **Cover mixed changes before fixing.** In `scripts/changed-scope.test.mjs` add “only audited prose skips package checks” for nested deploy Markdown and both bench folders, including a non-README. In the package suite pair prose with brand README (four readers), package and member bench READMEs (owner), machinery (root), Dockerfile and unknown paths (global). Keep empty diffs global and root Markdown documentation. In `scripts/ci-workflow.test.mjs` reuse `selection` for “deploy prose preserves image and guide checks”. Expect image on even with `code=false`. Guides with prose keep `test-guides`. Adding server code still skips till, bookings and shared mutation. The nutrition README gives `packages=@waitron/ui-core`, `ui_core=true` and `deploy=true`. Run the three suites and confirm the failing selections.
3. **Keep the readers.** In `scripts/changed-scope.mjs` extend `isInertPath` for lowercase `.md` under `deploy/`, `bench/box-installer/` and `bench/real-upgrade/`, except `deploy/third-party/nutrition-icons/`. In `scripts/changed-packages.mjs` attribute that directory’s Markdown to `packages/ui-core` in the owner lookup. Keep missing readers global. Preserve `deploy` from all paths before filtering. Remove the stale image condition comment in the scope test. Document the split in `docs/developers/ci-and-gates.md`.
4. **Verify.** Run `pnpm exec vitest run scripts/{changed-scope,changed-packages,ci-workflow,pre-push,root-scope-consumers}.test.mjs scripts/{deploy-image-env,guide-links,claude-md-pointers}.test.ts` and check passing counts. Keep workflow, hook, format, link and full verification rules unchanged. Driver handles review, clearance and the last 100 PRs. Compare old and new selections on complete path lists, count runs losing jobs and name other avoidable single-path triggers in the PR. No new reporting tool.

Land-check:
product: 8-24
tests: 45-95
files:
- docs/developers/ci-and-gates.md
- docs/superpowers/plans/2026-12-23-a2329-markdown-scope.md
- scripts/changed-packages.mjs
- scripts/changed-packages.test.mjs
- scripts/changed-scope.mjs
- scripts/changed-scope.test.mjs
- scripts/ci-workflow.test.mjs
