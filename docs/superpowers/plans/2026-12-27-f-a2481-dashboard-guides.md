# A2481 · Read a guide and return to Dashboard on the box

## Reuse search

- First, `apps/server/src/request-from-box.ts:78`. Reuse `requestProvenFromBox(c)` for display only. `216941313e:deploy/box/waitron-screen.sh` maps waitron.local to 127.0.0.1 with host networking (`deploy/compose.yml:17`). Line 69 accepts missing addresses. No browser marker or permission change.
- `rg 'guideHref|guidePageHref|wt-guide-open|captureAppLinks' apps packages` found links and bubbles across Dashboard and modules. Keep their URLs. `captureAppLinks` skips new tabs and `isDashboardPath` excludes help. Leave About’s declaration frame alone.

## Current design

- [B3 §9, One window, no tabs](../specs/2026-10-21-b3-usb-installer-design.md#9-the-boxs-screen-the-owners-18-q2-and-q3), owner 26 Oct 2026. Lane F watcher 27 Dec 01:56 and 01:59 supersede the separate X. Guides PR first. Launcher, host controls and other destinations stay separate.
- `DESIGN.md:2074–2078,5395–5400` · No guide-specific frame. Keep main’s full modal under the 7 Dec rule. Till sheet frames m2b, m2e and m3a–m3f (owner 10 Dec) supersede round 1 for sheet surfaces. Keep Help bubble and footer patterns. No format change.

## Pieces used

- Move the till’s heading, iframe, per-load Escape and activity listeners into `packages/ui/src/guide-sheet.ts`. Reuse `ui-core/src/components/{wt-modal,wt-form-actions,wt-button}.ts` for the full window and Close. Keep a thin till subclass for `trackDialog()`, locale changes, About headings and `guide-close`. Dashboard supplies `action.close` and the till’s Guide wording in each locale (`help.guide_title`, include in the shell catalogue check).

## Tests first

- [ ] `spa-api.test.ts` · In `spa-api.ts`, opt in only Dashboard under `mountBuiltApps`. Expect `<html data-box-guides>` and `no-store` on proven loopback at `/` and saved routes. Preserve framing policy. Check LAN, missing socket, assets, till and `createStaffApp`’s separate loopback mount stay unmarked.
- [ ] `guide-page-href.test.ts` · Extend `guide-page-href.ts` to recognise only same-origin `/help/<language>/<page>` links. Keep the query and section. Reject lookalikes and foreign origins.
- [ ] `dashboard-app.help.test.ts` · Read the flag in `DashboardApp` at mount, before `getMe` and signed-out `#seedLocale()`. One sheet beside `#renderPage()` covers login, zone repair and signed-in screens. Test a fixture link during session discovery. Leave login’s privacy link and `main.ts`’s separate public fiscal page alone.
- [ ] One Dashboard handler takes anchors from `click` and middle `auxclick` via `composedPath()`. For bubble clicks cancel only `wt-help-tooltip.ts`’s `wt-guide-open`. Test Email, Box status, Backups’ `wt-menu-row` and Profile help. Expect one frame even on modified clicks, unchanged URL and draft. Over Remove mail server, Close and frame Escape each contain `wt-close`, clear the frame and refocus the opener in the still usable dialog. Off-box preserve same-tab and new-tab defaults.
- [ ] Watch each new check fail then pass, serially with `--maxWorkers=2`. Rerun `guide-sheet.test.ts`, `guide-sheet.fragment.test.ts`, `guide-sheet.a11y.test.ts`, `till-shell.about.test.ts`, `guide-links.test.ts`, `guide-content.test.ts` and `staff-catalogues.test.ts`. Document both callers in the developer guides below and Close in all five Box status guides. Get lane P’s picture pass before requesting landing. Ask the watcher before exceeding 220 product lines including the move.

Land-check:
product: 175-220
tests: 140-240
files:
- apps/server/src/spa-api.ts
- apps/server/src/spa-api.test.ts
- apps/server/src/guide/*/box-status.md
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.help.test.ts
- apps/dashboard/src/widgets/guide-sheet.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/sign-in-shell*.ts
- apps/till/src/widgets/guide-sheet.ts
- packages/ui/src/guide-sheet.ts
- packages/ui/src/guide-page-href.ts
- packages/ui/src/guide-page-href.test.ts
- scripts/staff-catalogues.test.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/developers/conventions-ui.md
- docs/superpowers/plans/2026-12-27-f-a2481-dashboard-guides.md
