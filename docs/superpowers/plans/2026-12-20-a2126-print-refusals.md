# A2126 · Keep print agent setup open after a refusal

## Reuse search

- `rg -n '409|renderRoot|networkRefused' apps/print-agent/src/setup-page.ts` found two refusals per action. Extend GET’s `renderRoot`. The invalid-address page omits connection details.
- `rg -n 'formLine|FORM_MESSAGE_STYLE|dangerIconMarkup|replaceState' apps/server/src packages/ui-core/src` found the box line and `cloud-sign-in-callback.ts`’s history pattern. Share the line through UI core. A server dependency would create a cycle (`apps/server/package.json:104`).

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · `pB-recovery-{390,1280}`, [one-of-each round 13](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817), owner 2 Dec 2026.
- `e3-form-line`, [A2037, The red line](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-red-line), owner 13 Dec 2026, supersedes `e2`. Follow [Refusal line](../../../DESIGN.md#refusal-line), including Carry on’s buttonless layout (watcher, 18 Dec).

## Pieces used

- Keep `apps/print-agent/src/setup-page.ts`’s `layout`, logo, connection details, `formCard`, `resetCard`, countdown and `bluetoothCard`. Use `alreadyJoined`, `resetUnavailable` and `noReset` from `src/i18n/setup-page.ts` in the request language.
- Move the line markup and input dismissal from `apps/server/src/guide-pages.ts` into `packages/ui-core/src/form-message-style.ts` beside `FORM_MESSAGE_STYLE`. Keep the server’s `formLine` interface, pass each app’s HTML escaper and use `dangerIconMarkup("warning")` from `danger-icon-paths.ts`. No copied CSS or triangle.

## Finish line and files

1. Refused Save after joining, Reset and Cancel reset return the setup card as HTML 409. Use the checked snapshot for immediate refusals. When `configure`, `beginNetworkReset` or `cancelNetworkReset` returns false, reread the snapshot and reapply `networkRefused` before rendering. Remote callers get only plain 403 if the agent reconnected.
2. Let `renderRoot` choose the current controls. Insert one `role="alert"` line 16 px below content and 12 px above Save, Reset or countdown Cancel. Remove the adjacent button’s extra margin. With no button (connected locally, spare without countdown, locked address), end the relevant section with the line before Bluetooth. Clear on edit or next submission. On 409 alone use `history.replaceState` for `/` so refresh reads current state. No timer, new controls or changes to reset rules, 400, 405, 303 or status JSON.
3. Add `@waitron/ui-core` to `apps/print-agent/package.json` and update `pnpm-lock.yaml`. Bundle its helpers without Lit. Leave `packages/print-agent` independent (`eslint.config.js:131`). Correct only the rationale in `scripts/native-form-fields.test.ts`. Update `docs/developers/{shared-pieces,design-system}.md`.

## Tests by layer

- **Routes first.** In `apps/print-agent/src/setup-page.test.ts`, see all six cases fail on plain text, then pass with exact words, shared style, one alert and only current actions. Change state during each failed operation (Save → joined, Reset → spare, Cancel → editable). Check countdown, remote reconnection (403, no details) and existing call counts. Run `setup-page.network.test.ts` for real sockets.
- **Shared line.** Test escaping, optional id and triangle in `packages/ui-core/src/components/wt-form-actions.test.ts`. Run server `guide-pages.test.ts` and root `guide-page-tokens` and `native-form-fields` tests.
- **Distribution.** Run `pnpm --filter @waitron/print-agent-app build`. Serve setup outside the workspace with only the files shipped by `deploy/Dockerfile:134–136`.
- **Browser.** Check edit, next press and refresh (GET only, no stale alert). Give lane P refused Reset pictures in English and Spanish, light and dark, 390 and 1280 px. Check spacing with and without a button.

**Estimate** · 80–110 production lines and 100–140 test lines.
