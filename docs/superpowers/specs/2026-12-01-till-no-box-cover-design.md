# Till: a full-screen cover replaces sign-in while no box takes sales — design

Status: decided with the owner on 2026-12-01. Every decision here is the owner's unless it is marked
"builder's call".

## Why

The owner, looking at the sign-in screen while the till waited for a box: "what's the point of
showing the login when we can't talk to the server? i've seen other screenshots which cover the
screen in red and show the error message. that is probably better. also, we should just check again
automatially every $x seconds (with backoff), not have a button (or just a small circle with arrow
or something".

What the till does today (traced through the code on 2026-12-01, not run against every state):

- `ServerRouter` (`apps/till/src/api/server-router.ts`) asks every shown box `GET /api/node`. It
  reports `waiting` when no box answers `acceptingSales: true`, and `noBoxAnswering` when none
  answers at all. It asks every 5 seconds with no backoff and no limit ("No failure count ends
  probing", owner, 2026-09-05), each ask timing out after 3 seconds.
- While waiting, the sign-in screen (`apps/till/src/screens/till-lock-screen.ts`) still shows the
  staff names and the PIN pad, with a "No box is taking sales right now" line (or the "Can't reach
  the box" banner) and a **Check again** button that calls `router.probeNow()`.
- A sign-in cannot succeed in any of those states. With no box answering, the till answers the
  request itself with `server.waiting_sales` (`server-router.ts`, `withServerTarget`). A box that
  answers but does not take sales either has no till session route (the waiting app,
  `waiting-start.ts`; the restricted start; the replacement hold; the cloud-locked copy; the
  time-zone repair start) or refuses every write (a spare or mirror through the read-only gate; a
  box shutting down). Nothing on the till needs a signed-in person then: **Switch to spare** and
  the cloud emergency button take no till session.
- A start waiting for its time to be confirmed is **not** one of these states: that box still
  answers `acceptingSales: true` (`apps/server/src/node-api.ts`, where only trading admission, the
  box taking no sales or an admin shutdown turn it false), so staff can sign in and confirm the
  time as today. This was checked in the code, not run.
- The till can tell exactly one reason apart: a starting box waiting on its backup check answers
  `waitingFor: "bucket"` (`waiting-start.ts`), which the router keeps. It cannot tell a box that is
  restarting from one that is off or out of WiFi reach: neither answers.

## Decisions

1. **While no box takes sales, the full-screen sign-in shows a cover instead of the staff names and
   the PIN pad.** The cover is the shared `wt-stop-screen`: a heading, one sentence, and the check
   line from decision 4. No venue logo and no **Report a problem** (a report goes through the box,
   which cannot be reached). Which cover:

   | Till's state                                                          | Cover                | Heading                  | Sentence                                                              |
   | --------------------------------------------------------------------- | -------------------- | ------------------------ | --------------------------------------------------------------------- |
   | No box answers (`noBoxAnswering`)                                     | red (danger)         | Can't reach the box      | It may be restarting, or this device may be off the venue's WiFi.    |
   | A box answers, none takes sales, no reason given                      | red (danger)         | No box is taking sales   | The till carries on as soon as one does.                              |
   | A box answers `waitingFor: "bucket"` (its start-up backup check)      | page colours         | The box is starting up   | The till carries on as soon as it is ready.                           |

   The owner on the third row: "i wouldn't bother about 'the box is checking...' just 'The box is
   starting up'. Red when we can't reach it or it isn't taking sales". The sentences are the
   builder's call within that; Spanish twins use "servidor" for box.

2. **The "main box is not answering" panel keeps priority and stays as it is.** When
   `till-main-server-strip` shows full-screen (the main box silent for 20 seconds with a spare or a
   cloud entrance to switch to), it is shown, not a cover: it is the one state with something to do.
   Its own **Check again** button stays.

3. **The cover appears only after the state has held for two asks in a row** (about 10 seconds at
   the first interval), so one dropped answer during service does not flash the screen. It goes
   away at the first ask that finds a box taking sales. The exact mechanism is the builder's call.

4. **The till checks again by itself, slowing down while nothing changes: 5, 10, 20, then every 30
   seconds.** It goes back to 5 seconds as soon as any box's answer changes, and when someone presses
   the check button. Probing still never stops. The cost, stated for the record: a box that comes
   back can wait up to 30 seconds to be noticed after a long outage. The backoff is the router's, so
   it also applies while someone is signed in (the signed-in screens' banners are otherwise
   unchanged).

5. **The cover shows "Checking again in N s", counting down each second, beside a small round
   button with a circular-arrow icon** that checks at once. While an ask is running the line says
   "Checking…". The button is at least 44 by 44 pixels, named "Check now" for a screen reader, and
   draws in the cover's own text colour (the danger cover's on-danger colour, the page cover's text
   colour). The circular-arrow icon is added to the shared icon registry (`wt-icon`); the
   **Check again** button and the waiting line leave the sign-in screen.

6. **`wt-stop-screen` gains a page-coloured variant** for the third row (a property such as
   `tone="neutral"`; the name is the builder's call), painted from the page background and text
   tokens. The red variant is unchanged for every existing use (the disk-full screen).

## Out of scope

- The banners on signed-in screens (`till-app.ts`'s `serverConnectionNotice` uses) keep their
  wording and layout; only the router's backoff reaches them.
- The kitchen's compact sign-in, which shows no waiting line today.
- Giving the till a reason for every other "not taking sales" state (shutting down, waiting for the
  other box, spare, handed over). That needs the box to send one; the owner was told and did not ask
  for it.

## What the build must show

- Screenshots in the PR of all three covers, light and dark, at desktop and phone width.
- Tests that fail without the change: the names and PIN pad are absent while each state holds; the
  cover is absent after a single missed ask and present after two; the countdown follows 5, 10, 20,
  30 and resets on a changed answer and on the button; the main-server panel still wins; a
  time-confirmation start (box answering `acceptingSales: true`) still shows the sign-in.
- The guide: check `apps/server/src/guide/{en,es}/` for any sentence about the sign-in's waiting line
  or its **Check again** button and update both languages. `servers.md`'s **Check again** belongs to
  the main-server panel, which is unchanged.

The owner saw a rough version of the red and page-coloured covers (the real `wt-stop-screen` with
this layout, opened by hand in a browser tab) on 2026-12-01 before these decisions were final.
