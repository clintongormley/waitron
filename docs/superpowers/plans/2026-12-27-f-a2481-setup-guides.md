# A2481 · Close a guide and return to Setup or the replaced box

## Reuse search

- `rg 'guidePageHref|/help/|guide-href'` in Setup and Server found four links. Keep their addresses and off-box behaviour. In `apps/setup/src/screens/`, `cert-screen.ts:404` (aeat-certificate#venue-details or #refusals) and `email-screen.ts:411` (email#test-results) open new tabs. `handover-screen.ts:2116` (servers#emergency) and Server’s `waiting-page.ts:162` (backup-recovery#replaced-box) use the same tab.
- `rg 'mountGuidePages|mountSetupSpa|mountHandoverPage|mountReplacementPage' apps/server/src` found public guides before Setup, handover and replacement (`boot.ts:1155`, `guide-pages.ts:510`). The separate waiting server mounts handover without guides (`startup-wait.ts:100–102`).

## Current design

- [B3 §9, One window, no tabs](../specs/2026-10-21-b3-usb-installer-design.md#9-the-boxs-screen-the-owners-18-q2-and-q3), owner 26 Oct 2026, line 27. Lane F watcher, `questions.md`, 27 Dec 02:18, assigned “a small pull request after this one, with the same sheet” following #7436 (`13fd0e1660`).
- `DESIGN.md:2074–2078,5395–5400` · Till frames m2b, m2e, m3a–m3f (owner 10 Dec) supersede round 1. Keep the underlying pages, formats and words. No new drawing, browser controls, external links, trust-page changes or installer work.

## Pieces used

- Keep `guidePageHref`, `renderLogoBoxPage` and `packages/ui/src/guide-sheet.ts` unchanged. The sheet supplies the heading, frame, Escape and translated Close via `packages/ui-core/src/components/{wt-modal,wt-form-actions,wt-button}.ts`.

## Tests first · one PR

- [ ] `spa-api.test.ts` · Mark only `requestProvenFromBox` responses. Fix `spa-api.ts:142`’s literal `<html>` match to preserve Setup’s `lang="en-GB"`. Enable `boxGuides` for normal Setup (`setup-api.ts:231` → `setup-spa.ts:27`) and `handover-page-mount.ts:43`. Keep first-setup resolution, assets, remote staff, network and unknown callers unmarked.
- [ ] `boot.start-check.test.ts` · Reproduce missing #emergency during waiting. Mount public guides with `mountGuidePages` alongside waiting handover. Check both local and remote reads. Only the local page opens the sheet.
- [ ] `main.guides.test.ts` · Share Dashboard’s link detection and cancellation (`dashboard-app.ts:1165–1181`) beside `localGuideHref`. Setup’s `main.ts` handles click and middle auxclick once per marked document, including handover outside `setup-app`. Test Enter, plain, modified and middle clicks, one localized sheet, unchanged address and draft, untouched other links and focus restored on `guide-close`.
- [ ] `boot.stop-mark.test.ts` · Check the stopped box serves the guide and script. In `replacement-hold.ts:53` reuse `start-clock-waiting.ts:210–232`’s `mountSetup` with `config.setupAppDir`. Allow only `/replaced-ui/assets/*` under that prefix. In `waiting-page.ts` add the module with `data-box-guides` only for proven loopback with a valid manifest entry. Otherwise keep the plain link. In `main.ts` look for `[data-box-guides]` on either host. For a marked module use the page language, attach the sheet to the body and return before wizard startup. Check the original theme and notice with and without the bundle.
- [ ] Reuse the Setup build in `handover-browser.e2e.test.ts:90–188`. Headless Chromium must reach both sections, follow a link, then Close or Escape without a popup, wizard request or lost notice. Vite emits a manifest and relative asset URLs. The image copies Setup’s whole build and the guides (`apps/setup/vite.config.ts`, `apps/server/scripts/copy-migrations.mjs:25`, `deploy/Dockerfile:249,266,336`).

Run each new check failing then passing, serially with `pnpm --filter @waitron/<app> exec vitest run <file> --maxWorkers=2`. Rerun `main.{handover,recovery-reset,popover,diagnostics}.test.ts`, `dashboard-app.help.test.ts`, `{cert,email,handover}-screen.test.ts`, `guide-pages.test.ts` and `scripts/guide-links.test.ts`. Update the developer guides below. Report new and moved lines separately. Get Lane P’s picture pass before landing request (390/1280, both themes, English, Spanish and Galician).

Land-check:
product: 60-100
tests: 100-175
files:
- apps/dashboard/src/dashboard-app.ts
- packages/ui/src/guide-page-href.ts
- apps/setup/src/main.ts
- apps/setup/src/main.guides.test.ts
- apps/server/src/spa-api.ts
- apps/server/src/spa-api.test.ts
- apps/server/src/setup-api.ts
- apps/server/src/setup-spa.ts
- apps/server/src/handover-page-mount.ts
- apps/server/src/startup-wait.ts
- apps/server/src/boot.start-check.test.ts
- apps/server/src/replacement-hold.ts
- apps/server/src/waiting-page.ts
- apps/server/src/boot.stop-mark.test.ts
- apps/server/src/handover-browser.e2e.test.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/developers/conventions-ui.md
- docs/superpowers/plans/2026-12-27-f-a2481-setup-guides.md
