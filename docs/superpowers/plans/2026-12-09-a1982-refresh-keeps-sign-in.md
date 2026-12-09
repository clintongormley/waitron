# A1982: a refresh keeps the person signed in — plan

Status: built, 2026-12-09, lane A. The owner's request is quoted under "The outcome".

## The outcome

The owner, 9 December 2026: "if i refresh the page on an Order screen, it makes me login again".
When this lands, a staff member who reloads the till page (the browser's refresh, pull-to-refresh
on a phone) stays signed in and comes back on the same screen, table and bill. Closing the tab or
the installed app still signs them out of the page, and the device's idle sign-out still applies,
counting the time the page was gone. The Reload bar's wait for unanswered requests is unchanged.

## What is true today (read, file:line on main f5acc44543)

- The box keeps the sign-in in an httpOnly cookie set by `POST /api/session`
  (`apps/server/src/till-session.ts:76-85`, no `Max-Age`, so a browser-session cookie). A reload
  keeps the cookie and the open `till_sessions` row: nothing ends the session on reload, `pagehide`
  or tab close (`apps/till/src/till-app.ts:865-869` only pauses the live stream; boot never sends
  `DELETE /api/session`).
- The till keeps who is signed in only in memory: `#onLoggedIn` sets `#tabPerson` (the person header
  source) and `#enterSignedIn` sets `operatorName`, `operatorPersonId` and `permissions`
  (`till-app.ts:3646-3652`, `3663-3938`). Boot shows the lock screen (`till-app.ts:3468`).
- After a sign-in the till already restores the addressed table, bill and screen from the URL
  (`till-navigation.ts:184-207`, used at `till-app.ts:3841-3877`); payment, collect and
  found-document steps are not restored (`till-app-open-table.test.ts:2385-2391`), and the basket
  and other in-memory sale context are not (`till-app.ts:3708`). This plan keeps both as they are.
- No route answers "who is signed in on this cookie"; `signedInPersonOn` answers only whether the
  request's person header names the session's person (`till-session.ts:142-153`).
  `requireSession` refuses an ended or unknown session (`session.required`, 401), a removed device
  (`device.unauthorized`), a shared display, and a request whose person header does not name the
  session's person (`session.person_not_signed_in`, 409) (`till-session.ts:215-270`).
- There is no server-side idle expiry. The idle sign-out is the till's own timer
  (`apps/till/src/session-activity.ts`, `#idleDeadline`), lost on reload.
- Only `till-session.ts` and the DELETE handler may read the cookie
  (`apps/server/src/till-api.session-person.test.ts:364-387`).

## The design

Tell "a reload of this tab" from "a new tab or app" with `sessionStorage`, which a browser keeps
across a reload of the same tab and drops when the tab or app is closed (but see the limits below:
a browser that brings a closed tab back, or duplicates one, brings its storage too). The cookie
stays the only credential: the page stores who it believes is signed in (not a token), and the box
confirms it.

1. **Server: `GET /api/session`** answers the open session the cookie names, when the request's
   person header names its person: `{ personId, displayName, permissions, locale }`, the same
   shape `POST /api/session` answers plus `displayName` (the lock screen takes the name from the
   roster; a restore has no roster pick). It runs every check a PIN sign-in runs that a session
   could have outlived, because today's forced re-sign-in on reload re-applies them:
   - `requireSession` (an ended or unknown session, another person's session, a removed device and
     a shared display are refused as on every session route);
   - device proof always (`assertRequestDevice`, as `PUT /api/session/locale` does,
     `till-session-routes.ts:154-155`), because `requireSession` proves the device only with the
     dev-device header or an action (`till-session.ts:230`);
   - the device's CURRENT profile still admits the person (`canUseDeviceProfile`,
     `packages/identity/src/profile-admission.ts:27`), because taking a role off a profile's
     sign-in list ends no session (the dashboard's profile update calls `setProfileAdmission` and
     nothing else). Changing a device's profile does end the sessions it no longer admits
     (`endSessionsNotAdmitted`, `device-api.ts:896`, `device.ts:302`). Refused as
     `session.required` with a log-only `reason`.
   Suspension, a cleared or changed PIN already end sessions (`staff.ts:186-189, 357-359,
   373-377`; `profile.ts:394-398`), and permissions are re-read on each check
   (`authorize.ts:60-62`); the PIN throttle is not bypassed, since the cookie was earned with a PIN.
   Permissions and locale are read the way `loginWithPin` reads them. Passive: no device sighting.
   **Why a route and not `/api/device/me`:** `device/me` answers a wrong person as "nobody" without
   a refusal and is read on every sign-in and identity refresh; one route whose only job is "is this
   page's person still signed in here" keeps the auth checks in one place and testable on their
   own, at the cost of one request on a reload.
2. **Till: a page-lifetime note** (`apps/till/src/state/page-sign-in.ts`, new): `save`, `read`,
   `clear` and `stampIdleBy` over one `sessionStorage` key holding
   `{ personId, displayName, idleBy: number | null }`. `idleBy` is when the idle sign-out would
   fire, in `Date.now()` milliseconds; `null` means the device has no idle sign-out. Reading a
   missing, malformed or unreadable value (storage refused) answers nothing; writing never throws.
3. **Till: write the note** when a PIN sign-in completes (`#onLoggedIn`), with `idleBy` = now plus
   the device's `inactivityTimeoutSeconds` (`null` when it has none), so a page that crashes before
   it is ever hidden is still judged. Stamp it again from `SessionActivity` on `visibilitychange`
   to hidden, through a new read-only `idleDeadline()` returning the timer's real
   deadline: the later of the idle deadline and the card-reader allowance
   (`session-activity.ts:174-177`), or `null` while no idle timer runs; `null` is written only on
   a device with no idle sign-out. Hidden comes before a phone
   freezes or discards a background tab, so a tab the phone discards and reloads later is judged by
   the same deadline. On a reload, `pagehide` fires while the page is still visible and hidden
   follows (the per-task reviewer's run in Chromium and WebKit, 2026-12-09), so stamping on
   `pagehide` would do nothing.
4. **Till: clear the note** on every way the operator's sign-in ends in the page. Every sign-out
   meets at `#endOperatorSession` (`till-app.ts:11346`), called from `#onLogout` (Log out, idle,
   `session.required` from clocking, lost transfer access, give-back, hours approval,
   `#onPersonRefused`) and the server switch: clear it there.
5. **Till: restore at boot.** Decided once, at the start of `#boot`, and only when nobody is signed
   in and no sign-in is under way (`operatorName === ""`, not `#loginPending`): never on a re-boot
   while signed in (`#onDeviceUnauthorized`, `till-app.ts:6216-6221`), never on a kitchen display
   or shared display, the join screen or the dev device chooser. The note is read once per page
   load, and nothing is restored once the lock screen has been drawn, so the re-boot `#onSalesWait`
   runs after a failed first boot (`till-app.ts:1072-1077`) does not restore (per-task review,
   2026-12-09); the loading view's Try again starts the boot and the restore again. When the note
   names a person:
   - From the first render of that boot, the till draws the sign-in loading view
     (`signInReadView`, `state/first-read.ts`) instead of the lock screen, so no staff list or
     keypad can be tapped and none flashes. Its timed stages (placeholders, waiting, unreachable
     with Try again) run from that first render, not from the session read, so a box that never
     answers the till's own reads still reaches Try again.
   - `idleBy` is set and `Date.now() >= idleBy`, judged when boot finishes and again when the
     box answers: the idle sign-out happened while the page was gone. End the box session as an idle sign-out does (`DELETE /api/session` naming the person,
     best effort), clear the note, and show the lock screen as an idle sign-out leaves it.
   - Otherwise set `#tabPerson` to the note's person and send `GET /api/session` once boot has
     read `/api/till` and the device identity. On an answer, sign in exactly as a PIN sign-in does
     (`#onLoggedIn`'s path, with the answer's locale and name): the clock-in and attendance prompts
     run as at a PIN sign-in, worked out from the box's state, so an "End break?" still showing at
     the reload comes back. The URL is kept, so the existing sign-in path restores the screen,
     table and bill. Before sending, record `#signIns`, `#operatorSession`, `api` and the boot, and
     drop the answer if any changed.
   - On a refusal (401, 409, `device.unauthorized`): clear the note, clear `#tabPerson`, show the
     lock screen as today. On no answer (the box unreachable, a 5xx): show what boot shows today
     and KEEP the note, so a pull-to-refresh after the Wi-Fi drops can restore on the next reload;
     its `idleBy` still bounds it.
   - 2026-12-09, finish-branch review: the idle sign-out is judged by the device's setting when
     boot reads it, so on a device that has none the note's `idleBy` no longer ends the sign-in, and
     on one that has one a note with no `idleBy` ends it. `GET /api/session` is sent beside the
     device identity read, once `/api/till` has answered and unless it names a kitchen display; its
     answer is still applied only after boot, under the checks above. `#tabPerson` is not set: the
     check and the idle sign-out's `DELETE /api/session` name the note's person themselves.
6. **The idle timer after a restore** starts fresh from the restore (a reload is the person at the
   device). Decided here, stated in the PR.
7. **Docs and comments that state the old behaviour** change in the same PR: the
   `#busyForReload` comment "A reload signs the operator out" (`till-app.ts:779`) and
   `docs/developers/conventions-ui.md` "A signed-in person counts because a reload signs them out"
   (about line 1022). The build-update rule itself is unchanged: a signed-in person still makes the
   till wait and show the bar rather than reload by itself. Its stated reason becomes what a reload
   still drops for a signed-in person, each with a receipt: the Pay, collect and found-document
   steps (`till-navigation.ts:184-199`), open dialogs and in-memory sale context
   (`till-app.ts:3708`). The 2026-10-11 run note ("came back on the lock screen, signed out",
   about line 1046) is a dated record and stays. Backlog: delete A1982's entry in
   `docs/backlog/till.md` and its index line in `docs/backlog.md` (about line 489), and add to
   A1978's entry what Task 3 measured about the installed app.

## Two tabs, limits, and what this does not change

- Two tabs on one device share the cookie (one name per device outside the dev-device header).
  Person B signing in on tab 2 replaces A's cookie; tab 1 reloading with A's note is refused
  `session.person_not_signed_in`, clears its note and shows the lock screen. Same as a request
  from tab 1 today.
- A new tab or a reopened app shows the lock screen, as today. The box session it leaves open is
  left as today (no change to what ends a server session).
- **Limits, stated in the PR and measured in Task 3:** a browser that restores a closed tab
  ("Reopen closed tab", a session restore after the browser restarts) or duplicates one carries the
  note, so that tab comes back signed in if the cookie and `idleBy` still allow it. A reload while
  the till is on a spare box starts again at the page's own box (`apps/till/src/main.ts:31`,
  `api/server-router.ts:112`), which does not hold the spare's session: the restore is refused and
  the person signs in again.
  2026-12-09, finish-branch review: the restore now also requires the page's navigation to be a
  reload, which supersedes the sentence above for every load the browser does not report as a
  reload (measured in Chromium: a tab this page opens, a Back or Forward visit, a fresh
  navigation); what "Reopen closed tab" or a session restore reports is not measured.
- No change to `POST`/`DELETE /api/session`, permissions, the PIN throttle or the cookie.

## Tasks (one implementer each, test first)

**Task 1 — server route** (`apps/server`): `GET /api/session` in `till-session-routes.ts`, reading
the cookie only through `till-session.ts` helpers. Tests beside the existing session-route suites
(a new `till-api.session-resume.test.ts`): answers the open session's person, name, permissions and
locale; refuses with no cookie, after `DELETE`, with a person header naming someone else, with no
person header, without the device cookie (device proof), for a removed device, when the person's role
was taken off the device profile's sign-in list; answers on the per-device cookie under the dev-device header. Error codes
reused, none new. Run `scripts/errors-reachable.test.ts` and the cookie-reader guard in
`till-api.session-person.test.ts`.

**Task 2 — till** (`apps/till`): the client call (`DeviceSessionApi.resume(personId)`, naming the
person explicitly), `page-sign-in.ts`, `SessionActivity.idleDeadline()`, the save/stamp/clear wiring
and the boot restore. Tests in the till's browser suites using the existing remount pattern
(`history.replaceState` then remount, as `till-app-open-table.test.ts:2394-2400`):
- signed in on a table's bill URL, remount with the note → signed in, on that table and bill; a
  `MutationObserver` over the app's render sees no staff list or keypad at any point; the person
  header names the person;
- the clock-in prompt still opens after a restore when the box says the person is not clocked in;
- no note → lock screen, no `GET /api/session` sent;
- note present, box refuses (401, 409) → lock screen, note cleared; no answer → note kept;
- `idleBy` in the past → `DELETE /api/session` sent carrying the person header, lock screen, no
  `GET /api/session`;
- a PIN sign-in started while the restore's read is out → the restore's late answer is dropped
  (only reachable if the lock screen were tappable; keep the case only if the implementer finds a
  real way for it to happen, else state in the PR why it cannot);
- a re-boot while signed in (`#onDeviceUnauthorized`) sends no `GET /api/session`; a kitchen display
  with a note restores nothing;
- `#endOperatorSession` clears the note (Log out and a person refusal, as the two kinds of caller);
- sign-in writes `idleBy` = now + timeout; hidden restamps it; a device with no idle
  timeout writes `null` and restores whatever the gap;
- unit cases for `page-sign-in.ts` (missing, malformed after a build changes its shape, storage
  throwing) and for `idleDeadline()`.

**Task 3 — real check, a condition of the branch being done**: on the dev stack
(`wa-wt demo <worktree>`), in Playwright's Chromium at phone width: sign in, open a table's bill,
`page.reload()` → same table and bill, signed in; close the page and open a new one in the same
context → lock screen; with a short idle timeout set on the profile, hide the page past it and
reload → lock screen and the box session ended. Then on an Android phone (Chrome tab and the
installed app): pull-to-refresh on a bill, swipe the app away and reopen, Chrome's tab restore.
Record each result in the PR; what could not be run on a phone is said plainly with the exact
steps for the owner.

## Review weight

Auth change (a new session-reading route): full ceremony — per-task reviews and the full
`/finish-branch` wave. No fiscal code is touched.
