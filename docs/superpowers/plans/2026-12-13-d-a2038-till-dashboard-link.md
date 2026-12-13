# A2038 · Open Dashboard from the till’s More menu

## Reuse search

- `rg -n 'passwordHash|googleSubject|webauthnCredentials' packages/identity/src/admin-anchor.ts`
  finds the active account and credential check. Share it with the till’s session answer.
  An active account with a password, linked Google account or passkey qualifies even
  without a role. See `manager-login.ts:112`, `passkey.ts:299` and `google-oidc.ts:154` in
  Identity, the personal pages in `apps/dashboard/src/dashboard-app.ts:2889` and `:2923`,
  and the PIN-only rule in `apps/server/src/guide/en/staff.md:30`.
- `rg -n 'enterSignedIn|#endOperatorSession|#serverOrigin' apps/till/src/till-app.ts`
  finds the operator session and the serving box address. `dashboard-app.ts:2624` links
  to `/`. The Node check accepted `/` and refused `/pos/` and `/api/session`. Pairing
  uses the configured management origin (`apps/server/src/boot.ts:3156`). Use the
  serving box so the link reaches Dashboard after a spare takes over and the box that
  served the till page is down. Reuse `spa-api.ts` and the dev redirect in
  `scripts/dev-server-proxy.ts`. The prompt in `till-enrol-screen.ts:469` gives written
  directions. `recovery-refusal.ts:47` uses a local link in a new tab.
- `rg -n 'floorMenu|floorMoreSheet|data-row-choice' apps/till/src/widgets` finds the shared
  More sheet and My hours row. `rg -n 'demo_bar.dashboard' apps/dashboard/src/i18n`
  finds Dashboard, Panel and Tauler. Move those values to a shared translation file and
  keep the Dashboard keys so `strings/alerts.ts:46` still resolves Tauler. Valencian uses
  the Catalan fallback. Galician uses Panel, from the till’s `i18n/strings/sign-in.ts:159`.

## Current design and pieces used

- Follow [Floor ☰ menu](../../../DESIGN.md#current-drawings), A1975 frames `m1a`–`m1h`
  and [the build plan, PR 2](2026-12-12-a1975-calmer-phone-till.md), approved 10 December.
  Use the 11 December [A2010 spec §§1–2](../specs/2026-12-11-a2010-account-section-design.md#decisions)
  and `t1`/`t4` for existing row content. Set aside the older Floor menu drawings and
  the A2010 grey sheet cards, as DESIGN.md directs.
- Add one first-layer Dashboard link after This device. Reuse `floorMoreSheet` and
  `wt-row-actions` for the sheet and the My hours `data-row-choice` style with the
  `wt-menu-row` face. Use the localized Dashboard name on the row and include the shared
  new-tab announcement in the accessible name, as the Dashboard’s public menu link does.
  Put the shared `open-in-new` icon at the end of the row, the same size as Help’s
  question mark and aligned with the row chevrons. It uses the Dashboard’s existing drawing.
  The owner approved this row with “y” on 13 December, recorded at 16:02 in
  `~/waitron-campaign-d/questions.md`.

## Build and verify

1. In `packages/identity/src/admin-anchor.test.ts` check password, Google and passkey
   enrollment without an access role, plus PIN-only manager and suspended accounts.
   The Server’s `till-api.session-pin.test.ts` and `till-api.session-resume.test.ts`
   check the signed-in person’s answer. A PIN-only manager and an enrolled visitor get no field. Run both with
   `pnpm --filter @waitron/server exec vitest run src/till-api.session-pin.test.ts src/till-api.session-resume.test.ts`
   and see the enrolled cases fail first.
2. Share the existing credential condition in `packages/identity/src/admin-anchor.ts`
   and export a person-scoped `hasDashboardEnrollment` from `index.ts`. Add optional
   `dashboardEnrolled: true` in `apps/server/src/till-session-routes.ts` using the
   confirmed operator in the existing authenticated POST and GET reads. The field
   describes enrollment at sign-in or resume. Dashboard verifies the credential in the
   new tab. Google requires configuration on the box, and a passkey uses the Dashboard
   address it was registered for. Rerun the two Server files and `src/admin-anchor.test.ts`
   in `@waitron/identity` to check the shared rule.
3. In `apps/till/src/till-app-refresh-sign-in.test.ts` check the link on PIN sign-in and
   resume, then its absence when a PIN-only operator signs in after logout. Make the test router’s
   serving box differ from the page origin and check the link chooses the serving box.
   In `widgets/till-shell.test.ts`, check the one native link’s new-tab attributes and
   all five locale labels. Run both files with `pnpm --filter @waitron/till exec vitest run`
   before implementation and see the missing link fail.
4. Carry the optional field through `api/device-session-api.ts`, `screens/till-lock-screen.ts`
   and the existing operator state in `till-app.ts`. It follows zone retry and profile
   switch for the same operator. Logout and a box switch end the till sign-in and clear
   its enrollment value. After sign-in,
   pass `/` on `#serverOrigin()` to `widgets/{till-shell,till-shell-menus,floor-menu-layers}.ts`.
   Render the anchor with `target="_blank"` and `rel="noopener"`. Give the app catalogues
   the same Dashboard name via `packages/shared/src/i18n/app-names.ts` and its barrel,
   including the Dashboard’s demo bar and alert source keys.
   Rerun the Till files and the root product file-size guard.

Expect 60–95 product lines and 85–125 test lines. Scope is the link and its visibility.
Capture More before and after at 390 and 1024 px, English and Spanish, light and dark.
Check the destination from the browser till and the installed POS in a disposable browser
profile. Give the pictures to Lane P and follow the queue’s picture clearance. The PR’s `Design rule change:` line names the new conditional
row. Use both Claude review seats for the sign-in and Server–Till changes.
