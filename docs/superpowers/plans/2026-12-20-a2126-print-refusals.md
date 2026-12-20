# A2126 · Keep print agent setup open after a refusal

## Reuse search

- `rg -n '409|renderRoot|networkRefused' apps/print-agent/src/setup-page.ts` found two exits per action. Extend GET’s renderer. The invalid-address page omits connection details.
- `rg -n 'formLine|FORM_MESSAGE_STYLE|dangerIconMarkup|replaceState' apps/server/src packages/ui-core/src` found the box line and the history pattern in `cloud-sign-in-callback.ts`. Importing the server would create a cycle (`apps/server/package.json:104`). Follow [round 13](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817), lines 1558–59 and 1617–20, for this standalone page’s checked copy. The app already uses the transport package. No new dependency or server change.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · `pB-recovery-{390,1280}`, one-of-each round 13, owner 2 Dec 2026.
- `e3`, [A2037, The red line](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-red-line), owner 13 Dec 2026, supersedes `e2`. Follow [Refusal line](../../../DESIGN.md#refusal-line), including Carry on’s buttonless layout (watcher, 18 Dec).

## Pieces used

- Keep `apps/print-agent/src/setup-page.ts`’s layout, logo, connection details, address form, reset card, countdown and Bluetooth notice. Use `alreadyJoined`, `resetUnavailable` and `noReset` from `src/i18n/setup-page.ts`.
- Match `apps/server/src/guide-pages.ts`’s `formLine` with local escaping, the warning triangle from `packages/ui-core/src/danger-icon-paths.ts` and the literal line style from `form-message-style.ts` in `PAGE_STYLE`. Include the missing field maximum width token. Remove extra button margin after the line for both direct and form-wrapped buttons.

## Finish line

Return the current setup page with one alert and HTTP 409. Use the checked snapshot for immediate refusals. After a failed configure, reset or cancellation, read again and apply `networkRefused` before rendering. A connected agent still returns plain 403 to remote callers. Keep the 400 field error, plain 405, successful redirects, status JSON and reset rules.

| Refused press | If its button remains | If it disappeared |
| --- | --- | --- |
| Save after joining | Joined agents have no Save | After connection details |
| Reset | Above Reset | After connection details, before any countdown or address section |
| Cancel reset | Above Cancel | After connection details, before any reset or address section |

With no connection details, put a displaced line after the address introduction before the fields, or after the read-only address. Keep Bluetooth last. Use 16 px above and 12 px before a button, with only card padding below a final line. Clear on edit or submission. On 409 alone replace the history entry with `/` to avoid offering to resend a refused reset on refresh. Correct the script description in `scripts/native-form-fields.test.ts` without changing its allowance.

## Checks

- In `apps/print-agent/src/setup-page.test.ts` first see the six paths fail on plain text. Check exact words, one alert, placement, current actions and call counts. Change state during each failed operation, including remote reconnection (403, no details). Run `setup-page.network.test.ts` for real sockets.
- Extend `scripts/guide-page-tokens.test.ts` to compare the literal style, tokens and rendered alert including triangle with the originals. Run the native fields guard. Record placement for lane P in the PR’s design rule change.
- Check edit, submission and refresh (GET only) in Chromium. Send lane P Reset in English and Spanish, light and dark, 390 and 1280 px, plus Save, Cancel and a connected page without buttons.

**Estimate** · 90–120 production lines and 100–140 test lines.
