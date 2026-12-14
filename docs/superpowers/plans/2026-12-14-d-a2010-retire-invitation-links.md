# A2010 · Retire Dashboard invitation links (5a-2)

## Reuse search

`git grep -n -E 'account-actions/(inspect|complete)|inspectAccountAction|completeAccountAction|invitationTokenFromUrl|get\("purpose"\)'` finds the old link screen and boot shortcut, two AccountApi methods, the server routes and their inventories. Use ordinary Dashboard sign-in and the existing temporary-password check and Save from #6040. Keep Identity's code completion in `packages/identity/src/account-action.ts` and the existing mail issuer. The two Identity link helpers have only the retiring server callers and internal tests. Keep the Identity and storage internals out of this HTTP and Dashboard cut so the shared credential-write assertions stay in place.

## Current design and pieces used

[DESIGN.md](../../../DESIGN.md#current-drawings) and [A2010 §6](../specs/2026-12-11-a2010-account-section-design.md#6-emailed-temporary-passwords) name frame `d4` (owner, 11 December) and the ordinary Password field in its place for entering the digits (owner, 14 December at 15:58). An old link reaches the ordinary Dashboard entry. Use its sign-in card in `apps/dashboard/src/screens/login-screen.ts`, `wt-input` for fields and `wt-form-actions` with its buttons and refusal line. The temporary-password Save still draws the same card and fields. No new screen or copy.

## Finish line

A new invitee enters the emailed temporary password at ordinary Dashboard sign-in and sets a password and PIN. An old link can only open the ordinary Dashboard entry, which keeps an existing sign-in. The box no longer offers the link inspection route or accepts a link token at Save. Password reset and email/PIN recovery stay on their existing paths. #6040 and its paired Cloud mail check are the prerequisite.

## Changes and proofs

- Dashboard. Start with an app-level test in `apps/dashboard/src/dashboard-app.test.ts` that opens an old invitation URL with a live session and sees the signed-in Dashboard. The old boot shortcut should make it fail. Cover the signed-out entry and keep the existing temporary-password invitation and reset cases in `apps/dashboard/src/screens/login-screen.test.ts`. In `dashboard-app.ts` let the existing session probe choose the screen. In `screens/login-screen.ts` remove the link reader, form and Save branch. Remove their calls in `api/account-api.ts`, the two names in `scripts/dashboard-client-split.json` and the link-only keys in `i18n/strings.ts` and `i18n/strings/sign-in-shell.ts`. Retire tests that only assert link redemption. Keep shared assertions such as recovery validation, focus, and guarding unsaved credential changes on the supported flow.
- Server. Start in `apps/server/src/management-api.accounts-and-receipt-config.test.ts` with a still-valid synthetic link issued by its existing fixture. Expect 404 from `POST /management-api/account-actions/inspect` and `account_action.invalid` with no management cookie from a token-only `POST /management-api/account-actions/complete`. Both assertions must fail before the removal. Preserve the existing invitation and reset Save cases. Remove both link branches from `management-account-routes.ts` while keeping the code shape, refusal and Save limiter. Delete only the inspect entry from `zone-repair-serving.ts` and `packages/diagnostics/src/path-patterns.ts`. Move inspect from allowed to denied in `zone-repair-serving.test.ts` and retain the complete case there.
- Run the changed Dashboard, Server and diagnostics test files. Run the root client-split and route-inventory guards that name the edited inventories. Open the current sign-in and setup in English and Spanish, light and dark, phone and desktop. Send Lane P before and after pictures for the removed link entry. The PR's design rule line records that an old Dashboard invitation URL opens the ordinary Dashboard entry. Remove just the retired link work from `docs/backlog.md` when the cut lands.

Expected diff is +15–50/−180–300 product lines and +35–100/−150–350 test lines. Paired-till invitation, mail, Identity and schema changes are outside this cut. Sign-in requires two finish-branch reviews.
