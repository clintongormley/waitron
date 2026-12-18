# A2037 part 5 · Setup and the box’s own pages

## Reuse search

I repeated [inventory §4](../specs/2026-12-13-a2037-error-inventory.md#4-setup-app-and-server-pages) at `56d693be27` with `rg` for `.error`, alerts, status, danger colours and refusal helpers in `apps/{setup,server}/src`, checking [shared pieces](../../developers/shared-pieces.md), [forms](../../developers/design-system.md#forms) and [A1912](2026-12-10-a1912-shared-form-messages.md).

- Keep #6054’s line on sign-in, handover, all three restore forms and box recovery. #6112 removed short-form summaries and gave the two alternative codes one message. Keep Start again’s password error and separate data-loss warning.
- #6160 addressed P’s four button findings as A2074 (`questions-to-2026-12-15.md` lines 642–645). Recheck them in PR 2 without changing them.

## Current design

- [A2037, The rule and The sweep](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-rule), owner 13 Dec 2026. [DESIGN.md’s refusal line](../../../DESIGN.md#refusal-line), frame `e3-form-line`, replaces boxes above buttons. Keep other Setup layouts as built.
- One-of-each round 13, `pB-recovery-{390,1280}`, owner 2 Dec. Button details came from P and the watcher on 15 Dec. Keep `before-{file,location,cloud}` (13 Dec) and the old-box warning under its heading (14 Dec).

## Pieces used

- Use `wt-form-actions.error` or, for custom rows, `formMessage` with `formMessageStyles` from `packages/ui-core/src/components/wt-form-actions.ts`. Reserve `screens/red-line.ts` for facts without a refused press. Keep sibling `wt-button.ts`, Setup’s `form-styles.ts` for fields and `screens/old-box-question.ts`.
- Use `renderBoxPage`, `BOX_BUTTON_STYLE` and `formLine` from `apps/server/src/guide-pages.ts` with `FORM_MESSAGE_STYLE` from `packages/ui-core/src/form-message-style.ts`. Keep `screens/restore-clock-waiting.ts` and its shared `packages/ui/src/components/wt-box-time-dialog.ts`.

## Two independent pull requests

Together the estimates exceed the three-hour limit. Each stem names both `.ts` and `.test.ts`. Extend the browser test first, see it fail on placement, change the view and rerun. Preserve wording and behaviour checks.

**1 · Setup** · 155 code lines, 175 test lines, 2½ hours in `apps/setup/src/`.

| Files under `screens/` | What the test must show |
| --- | --- |
| `connection-screen`, `review-screen` | Refused Continue, Join or Provision appears above the buttons. Test clearing on a new attempt in `setup-app.test.ts`. |
| `provisioning-screen`, `reset-screen` | Trust help precedes the line above Retry, Reset or Reload. With no action keep the failure under its heading before help. Refused Reset precedes Reload. Resetting stays a status. |
| `fiscal-test-screen` | Show failed requests and rejections with escaped details. Use the same line for an uncertain reply to Run, preserving its distinct words. Only acceptance unlocks Continue. |
| `initial-setup-screen`, `done-screen` | Failed verification precedes Reconnect. Key refusal (including automatic comparison) and refused clock changes precede clock buttons. Keep unavailable modules, same-device and automatic retry notices separate. |

- `setup-app` and `setup-app-held-refusals.test.ts` distinguish refused Start again above Reconnect from initial unavailability. Keep focus and confirmation. Reconnect clears the refusal without repeating the write.
- Leave the automatic drive list read and Look again together as loads (`widgets/drive-backups.ts:180–204`). Keep both field styles. Run `scripts/shared-refusal-lines.test.ts` with its exact counts unchanged.

**2 · Box connection** · 35 code lines, 65 test lines, 1 hour in `apps/server/src/`.

- `connection-bootstrap-page` follows `restricted-page.ts`. Place one escaped line before Repair or Reconnect even after the button moves. Clear on retry or Stop. Keep initial status, certificate warnings, repair restrictions and disabled controls while sending.
- Run `{recovery-start-again,recovery-surface,recovery-restore,waiting-start}.test.ts`. Check styled Start again radio buttons, at most one teal action, red “Throw this restore away” and Enter choosing Stop. Carry on and shutdown allow a first press. Preserve HTTPS, sign-in and both mandatory ticks.
- In `carry-on.ts:316`, show a refused HTTP submission with `formLine`, following `recovery-administrator.ts:199`. In `waiting-start.test.ts`, check that the 403 response shows the refusal once on the shared line.
- Keep the handover and newer main box messages (`carry-on.ts:128,409`), wipe in progress (`restricted-page.ts:384`) and unavailable clock page (`start-clock-waiting.ts:271`). These describe the box’s state. [DESIGN.md](../../../DESIGN.md#refusal-line) keeps that information on the notice strip, in alerts or on the stop screen. Keep the handover master-key prompt as a prompt.

## Finish line

One `role="alert"` per refusal, warning sign and bold red text, 16 px below content and 12 px above buttons until the next edit or press. Fixed buttons stay put. Send P local before/after pictures for each Setup row above (plus Start again), failed Repair, moved Reconnect, refused Carry on over HTTP and the four button checks in English and Spanish, light and dark, at 390 and 1440 px. Update A2037 and A1912 in `docs/backlog.md` and `docs/backlog/{dashboard,till}.md` as each part lands. Leave failed loads, fields, master-key prompts, lane K’s A1612 restore review and `wt-form-error-summary` (Cloud portal, C47) alone.
