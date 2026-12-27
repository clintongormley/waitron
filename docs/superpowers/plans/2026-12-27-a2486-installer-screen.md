# A2486 · USB installer on the box · K row 11

## Reuse search

- `rg 'installerStatus|nextInstallerStep|networkStatus|installerReturn|formatInstallerNotice' scripts/box deploy/box` found the decisions in `installer-policy.mjs` and `installer-network.mjs`. Keep both. Extend `i18n/installer.mjs` so the screen and `installer-return.mjs` share the venue notice. Keep the latter’s keyboard and firmware handling in place.
- `rg 'renderBoxPage|box-languages|formLine' apps/server/src` found the plain box page. Use it at build time in `scripts/box/installer-screen-page.ts` to produce a standalone page.

## Current design

- The owner approved [B3 §§5–5.6 and 7.7](../specs/2026-10-21-b3-usb-installer-design.md) with changes on 26 October 2026. Historical pictures 1 (unattended status), 2 (return), 3 right (network wait) and 4 (removal) are in `3ef533f4fe^:docs/backlog/mockups/b3-usb-installer/`. Set aside the earlier setup-code views and picture 3’s phone form.
- [Current drawings](../../../DESIGN.md#screens-with-no-approved-drawing) has no installer entry. **Before building**, the watcher needs P to confirm frames 1–4 for local use and obtain owner approval for missing views and words in both languages. Cover no disk, multiple disks, unavailable security chip (TPM), Secure Boot off or in setup mode, return with reinstall blocked, pause, retries and other stops. Check every progress and removal line. Use only owner-seen wording, with box/servidor and no next-step advice in refusals.

## Pieces used

- Reuse `apps/server/src/guide-pages.ts` for the card, logo and theme (`renderBoxPage`), language controls (`.box-languages`), progress and warning paragraphs, and refusals (`formLine` with `BOX_FORM_STYLE`).
- Extend `formatInstallerNotice` in `scripts/box/i18n/installer.mjs` per language, preserving bilingual console output. Format policy waits with `formatDuration` from `packages/shared/src/duration-format.ts`.

## Finish and checks

After Claude review and watcher clearance, deliver a read-only local page K can update at each decision. For each step, see the expected failure, implement and rerun `pnpm exec vitest run --maxWorkers=2 scripts/box/installer-screen.test.mjs scripts/box/installer-presentation.test.mjs`.

- [ ] **Progress.** Drive `installer-screen.mjs` with real `installerStatus(decision.state)` and `networkStatus` results, plus the policy deadline, current tick and USB presence. Check loading, network wait, clock, download, retries, verified erase wait, writing and restart. Show only reported progress. Distinguish early removal, `safeToRemove` and the final wait for a present or reinserted stick. Check stop reasons and the release version for an outdated stick.
- [ ] **Protection.** Test disk-count and hardware faults together, TPM precedence and a healthy installation. Show why a fresh install stops. On an existing box show which check blocks reinstall, even while paused, without interrupting [automatic return](../../backlog/box.md#decisions-and-deliberate-limits) (owner, 3 November). Test the policy’s 15-second wait and 120 seconds idle after a key. Never infer protection from missing information.
- [ ] **Return and language.** Pass only the checked venue tag separately for local display. Test literal names, Live-only loss warning, unknown status without a tag and unchanged public output. Switch from Spanish to English in one tap without resetting progress or deadlines. Inspect both themes at 390 and 1280 px.

K’s `receipts/b3-real/parallel.md` leaves phone access, inspection, erase controls, integration, writing and restart to rows 10 and 12–15. No recipe, rig or hardware changes.

Update the B3 entry in both backlog files. If another open PR touches that entry, follow the watcher’s 23 December rule for a separate docs update after landing.

Land-check:
product: 260-340
tests: 365-455
files:
- docs/backlog.md
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-27-a2486-installer-screen.md
- scripts/box/installer-screen-page.ts
- scripts/box/installer-screen.mjs
- scripts/box/installer-screen.test.mjs
- scripts/box/i18n/installer.mjs
- scripts/box/installer-presentation.test.mjs
