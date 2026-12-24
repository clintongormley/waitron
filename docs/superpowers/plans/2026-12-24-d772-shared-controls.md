# D772 · Share the status dot and disclosure with Cloud

## Reuse search

- `rg --files apps/dashboard packages/ui packages/ui-core | rg 'status-dot|disclosure|account-menu|fold-marker'`
  found the dot in Dashboard and the folding section in `ui`. Move both unchanged into `ui-core`.
- `rg -n 'i18n/t|my-hours|/profile|wt-row-actions' apps/dashboard/src/account-menu.ts`
  found Dashboard translations, staff links, permission checks and a menu from `@waitron/ui`.
  Leave those dependencies in Dashboard. Cloud keeps its own menu (watcher, Lane E, 24 Dec 16:11, point 2).

## Current design

`DESIGN.md` → Current drawings. The print queue uses a dot beside a status word
(`p4`, `2026-12-01-printers-page-design.md` §1, approved 1 Dec). Keep the whole heading clickable
and the chevron at the far end (`option-disclosure-A.png`, `option-marker-chevron.png`,
`2026-12-02-one-of-each-ui-design.md` round 5, approved 2 Dec). No change to appearance or formats.

## Pieces used

- `apps/dashboard/src/widgets/status-dot.ts` draws `dashboard-status-dot`. Keep all seven tones
  and use core’s `wt-spinner` when busy.
- `packages/ui/src/components/wt-disclosure.ts` can use core’s card, icon, base styles and focus
  helpers. Its triangle comes from `packages/ui/src/fold-marker.ts`, shared with `wt-course-heading`.
  The chevron is registered in `packages/ui/src/components/wt-icon.ts:173`.

## One Waitron pull request

- [ ] In `packages/ui-core/src/components/`, start `dashboard-status-dot.test.ts` and
  `wt-disclosure.test.ts` with “the package registers the dot” and “the disclosure draws its arrow”.
  Import only the package root. Run `pnpm --filter @waitron/ui-core exec vitest run --maxWorkers=2 dashboard-status-dot wt-disclosure wt-icon`.
  Watch both fail on missing tags. Move standalone tests alongside them, preserving every assertion.
- [ ] Move both classes to matching files, the triangle to `src/fold-marker.ts` and the chevron
  path and registration to core’s `wt-icon.ts`. Use local imports. Re-export from the old files,
  including the icon constant. Keep tags, types, events and styles. Export both controls from
  `src/index.ts`. Add their `./components/` paths and `./fold-marker` to both `package.json` export
  maps. Include the helper in `tsconfig.build.json`. Update the README and both guides below.
- [ ] Rerun and check that both pass. Check the actual arrow path, one `wt-toggle` per click, forced opening on
  error and the busy ring disappearing. Repeat with `@waitron/ui` and `wt-disclosure fold-marker`
  (menu, touch, accessibility and course headings), then `@waitron/dashboard` and `widgets/status-dot`
  (table cell). Check pass counts.
- [ ] In `test/consumer/main.ts` check that root and individual imports give the same registered
  classes and the arrow renders. On a clean commit run `pnpm --filter @waitron/ui-core test:package`
  for the workspace and registry packages.

After landing, check the merge commit’s `ui-core` job in `.github/workflows/publish-ui.yml`.
A qualifying push to `main` runs checks and publishes private `@waitron-io/ui-core@0.2.<run number>`
on success. Record that version for the first Cloud pull request that needs it. No version bump,
manual publish, workflow edit, Cloud change or page work here.

Roughly 560 product lines and 1,250 test lines move. New work is exports and focused checks.

```
Land-check:
product: 570-640
tests: 1250-1380
files:
- apps/dashboard/src/widgets/status-dot*.ts
- packages/ui/src/components/wt-disclosure*.ts
- packages/ui/src/components/wt-icon.ts
- packages/ui/src/fold-marker.ts
- packages/ui-core/src/components/dashboard-status-dot*.ts
- packages/ui-core/src/components/wt-disclosure*.ts
- packages/ui-core/src/components/wt-icon.ts
- packages/ui-core/src/fold-marker.ts
- packages/ui-core/src/index.ts
- packages/ui-core/package.json
- packages/ui-core/tsconfig.build.json
- packages/ui-core/test/consumer/main.ts
- packages/ui-core/README.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```
