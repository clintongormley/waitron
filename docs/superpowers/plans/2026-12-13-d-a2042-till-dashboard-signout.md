# A2042 · End the browser’s Dashboard sign-in from Till Log out

## Reuse search

- `rg -n '#onLogout\(|\.logout\(|/api/session' apps/till/src apps/server/src/till-session-routes.ts` finds the confirmed menu action and the existing DELETE. The idle timer and You visits also use DELETE. Keep the same request and mark it only from the confirmed **Log out** action.
- `rg -n 'endManagementSession|readManagementSessionToken' apps/server/src packages/server-kit/src packages/identity/src` finds Dashboard’s DELETE and its token-scoped sign-out. Reuse its token reader, UUID check and sign-out function inside the till DELETE’s existing transaction. `boot.ts` applies the box’s cross-origin settings to `/api/*`. Reusing the Till request keeps both ends together when the till and serving box are on different addresses.
- `rg -n 'management_session.required|#onVisibilityChange' apps/dashboard/src` finds the login return. Reuse it and `me-api.ts`’s existing session check.

## Result

The watcher’s 13 December 16:17 note in `~/waitron-campaign-d/questions.md` records the owner’s choice “Land, then tie logouts (Recommended)” after [A2038](2026-12-13-d-a2038-till-dashboard-link.md). Press **Log out** on the till. The open Dashboard tab in the same browser shows its existing sign-in screen on its next authenticated request. A second browser profile or device keeps its own sign-in. Till idle sign-out leaves an active Dashboard alone, and **Done** ends only a short **You** visit.

This works when the till and Dashboard share the serving box’s login cookie storage. The cookie has `Path=/` and no `Domain`, which makes it “returned only to the host that sent it.” WebKit says Home Screen web apps’ website data is “kept isolated from Safari,” so check which browser opens Dashboard on an installed till and report cases where the apps hold different sign-ins. [MDN cookie attributes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#attributes) · [WebKit storage isolation](https://webkit.org/tracking-prevention/#home-screen-web-application-domain-exempt-from-itp)

## Build and verify

1. In `apps/till/src/till-app-drafts.test.ts`, check that confirming **Log out** opts in to Dashboard sign-out and that the existing idle case sends the normal logout. In `apps/till/src/api/client.test.ts`, check that the opt-in adds `?signOutDashboard=1`, and keep the default and named requests’ existing body and person assertions. In `apps/server/src/till-api.sign-in.test.ts`, sign a Dashboard user in twice and use that user’s first cookie with a different till operator’s cookie. A normal DELETE preserves the Dashboard sign-in. A marked DELETE for a live shift ends both sent sign-ins, leaves the second Dashboard sign-in usable and records the till operator as the actor. A refused person check ends neither. Run the three focused files and see the new cases fail before editing product code.
2. In `apps/till/src/till-app.ts`, pass the opt-in only after the menu’s existing unsaved-work check. In `api/device-session-api.ts`, add the optional second argument to `logout` and append the query option for that call. In `apps/server/src/till-session-routes.ts`, use it after the till person check and close both sessions in the same transaction. Let `endManagementSession` in `packages/identity/src/management-session.ts` accept the till operator as an optional audit actor, retaining the Dashboard account as subject and the existing `signed_out` reason. Let the next Dashboard sign-in replace the dead cookie, so an older Till response cannot expire a newer Dashboard cookie. Update the existing sign-out decision in `docs/backlog/till.md`.
3. Run the changed files plus Server `src/till-api.session-person.test.ts` and Identity `src/management-session.test.ts`. In the isolated demo, open Dashboard from the browser till and the installed Chromium POS, then try **Log out** and check Dashboard on its next request. Verify a second browser profile stays signed in and record the iOS device result if available. Use two Claude run-it reviews for the sign-out change.

Expect 25–40 production lines and 50–80 test lines added.
