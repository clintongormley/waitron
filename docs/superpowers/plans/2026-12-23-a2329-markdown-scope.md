## Reuse search

- `rg -n 'changed-packages|outputs.deploy' .github/workflows/ci.yml .husky/pre-push` found one classifier for CI and the hook. `rg -n 'isInertPath|owningPackage|isImageInputPath' scripts/changed-{packages,scope}.mjs` traces #6980’s cause. Nested deploy prose survives the filter at `changed-packages.mjs:169`, has no package at line 237 and selects `global`. CI runs unscoped gates (`ci.yml:277`) even with `full=false`. Keep the separate image decision at lines 162 and `ci.yml:935`.
- `git ls-files '*.md' ':!docs/**' ':!apps/**' ':!packages/**' 'bench/*/package.json'` also found `bench/box-installer/README.md` and `bench/real-upgrade/README.md` outside packages. Only `bench/sqlite-failover` has a bench manifest.
- `rg -n 'nutrition-icons|third-party/README.md' packages/ui-core/{scripts/build,test/package-consumer.test}.mjs scripts/deploy-image-env.test.ts .github/workflows/image-smoke.yml` found a package reader. UI Core copies the nutrition notices (build line 46) and checks the packed README (test lines 164–169). Root and image checks read the third-party notices.

## A2329 · One PR, three hours

1. **Fail first.** In `scripts/changed-packages.test.mjs` add “deploy prose keeps image smoke without widening package selection”. Run `pnpm exec vitest run scripts/changed-packages.test.mjs`. Expect `global` where `formatScope` should give documentation, code false, no packages, root false and deploy true for deploy/README.md in both modes.
2. **Check the boundaries.** In `scripts/changed-scope.test.mjs` add “only audited prose skips package checks”. Cover the ten paths below and keep new files, the nutrition README and Dockerfile classified as code. Remove only the stale comment at lines 232–233. In the package suite check mixed changes.
   - Brand README keeps the four brand readers.
   - A member README including bench/sqlite-failover keeps its package.
   - Hook machinery keeps root scope. Unknown inputs and empty diffs stay global.
   - In `scripts/ci-workflow.test.mjs` use `selection` for “deploy prose preserves image and guide checks”. Image stays on with code false. A staff guide keeps test-guides. Adding server source selects server without separate guides, till, bookings or shared mutation.
3. **Run those suites before fixing.** Extend the existing explicit list in `scripts/changed-scope.mjs` with README.md in bench/{box-installer,real-upgrade}, deploy, deploy/tunnel, deploy/third-party and its {iosevka,noto-sans-mono,noto-sans,unicode-cldr} folders, plus deploy/third-party/iosevka/LICENSE.md. Leave nutrition-icons global for its package check. No change to deploy detection, workflow, hook or package lookup. Document the split in `docs/developers/ci-and-gates.md`.
4. **Verify.** Run `pnpm exec vitest run scripts/{changed-scope,changed-packages,ci-workflow,pre-push,root-scope-consumers}.test.mjs scripts/{deploy-image-env,guide-links,claude-md-pointers}.test.ts` and check counts. Replay #6900–6999 before and after through the workflow gates. Seven heads narrowed to packages in the preliminary replay, none to documentation or root. Report job counts and other triggers in the PR. Flag the existing root LICENSE-GRANTS.md copy in UI Core separately. No new reporting tool.

Land-check:
product: 10-14
tests: 40-85
files:
- docs/developers/ci-and-gates.md
- docs/superpowers/plans/2026-12-23-a2329-markdown-scope.md
- scripts/changed-packages.test.mjs
- scripts/changed-scope.mjs
- scripts/changed-scope.test.mjs
- scripts/ci-workflow.test.mjs
