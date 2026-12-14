# UI review — the polished-product walkthrough tracker

The authoritative state of the UI walkthrough, one piece of the open work [backlog.md](backlog.md) lists by
area.

We walk every chunk of functionality in **customer-journey order**: Claude boots the app and shows
the owner how each area works today (screenshots + plain English), the owner then plays with it and
corrects what is wrong or unintuitive, and the fixes land. This file records where we are so the
walkthrough survives a context clear.

**Run path:** `wa-wt demo <worktree-name>` — till <http://localhost:5190/app/>, dashboard
<http://localhost:5191/>, setup <http://localhost:5192/setup/>. Those are the default ports; use `wa-wt ls`
for another worktree's till and dashboard URLs. The default server on `:8080` uses HTTP without a
development box leaf and HTTPS when one is present; each Vite proxy selects the same protocol. The
till enrols itself on first load in dev mode, with no code or approval step. Till PIN **5555**;
dashboard **owner@demo.waitron.local / dashPass123**.

**Running the stack from a worktree.** Start it with `wa-wt demo <worktree-name>` or
`wa-wt onboarding <worktree-name>`
(`~/workspace/tools/wa-wt`, since 2026-09-06), never with a bare `pnpm dev*`. The owner's stack
always uses the first port slot (till 5190, dashboard 5191, server 8080) and, unless the checkout
keeps its own venue, the shared one in `$HOME/workspace/.waitron-dev/box`, one at a time: starting another of the owner's checkouts stops
the previous one. Claude's stacks take the other seven slots, each 100 above the last, with a venue
and settings of their own under `$HOME/workspace/.waitron-dev/claude/<name>`, and never stop the
owner's. The venue is a directory of SQLite files on the host. `wa-wt ls` names every running
instance, who started it, and its URLs. Use `wa-wt logs <name>` and `wa-wt down <name>` to act on
one while more than one runs. The owner rebuilds the shared demo venue with `wa-wt reset demo
<name>`; Claude rebuilds it only from the main checkout (`wa-wt reset demo waitron`) and rebuilds its own copy
with `wa-wt reset own demo <name>`. Rules and limits:
`docs/developers/workflow-guide.md` → _The owner's dev stack and Claude's_.

`docker-compose.yml` declares one service, `mailpit` — the practice email inbox. No container holds
any part of the dev venue, so Compose has nothing a reset could clear. The reason to keep using
`wa-wt` for it is unchanged: an unqualified `docker compose up` from a worktree names the compose
project after the directory and starts a SECOND copy of that service, fighting for the fixed 1025
and 8025 ports. The same collision, back when this file declared a Postgres service with a named
volume, is what left the stray `waitron-feat-onboarding-slice1b-setup-mode-boot_waitron-dev-db`
volume behind. `wa-wt` brings it up under the fixed project `waitron`.

Changing between demo and onboarding REMOVES the chosen instance's venue directory, preserves its
development CA (`wa-wt` clears that instance's box state except `tls`, then `dev:reset`
`rm -rf`s the venue directory — `resetVenueDir` in `apps/server/scripts/dev-setup.ts`), and rebuilds
the selected target. The owner uses `wa-wt reset demo [name]` or `wa-wt reset onboarding [name]` to rebuild
without changing target; Claude uses `wa-wt reset own demo <name>` or `wa-wt reset own onboarding <name>`,
or `wa-wt reset demo waitron` for the shared venue. In demo mode the till re-enrols itself on first load after that — no code,
no approval step.

The print agent starts with the stack and connects to that stack's server port. It waits for
the server to listen, then uses HTTP or HTTPS to match the development box. With HTTPS, it reads
the public CA from its box state, so you do not need a working port 80 listener. Its token and
configuration live in that box state's `print-agent/` directory; restarting the instance retains
them, while resetting the target clears them with the database. Once the box is provisioned as
the primary, the agent enrols automatically. You can check its status at <http://localhost:9110>
for the first slot, and 100 higher for each slot after it (9210, 9310, …); `wa-wt ls` names the
slot's till, dashboard and server ports, not this one.

`/health` reports `ok:false` on the dev venue because the fiscal drain has no AEAT credentials; the
till and API serve normally regardless.

**Historical note, 2026-10-22:** A843 retired `/api/products`. Use the till's
`/api/default-service-zone/offers` or selected-zone offers request when investigating a current
catalogue load. The following incident describes the earlier route and development stack.

**Gotcha (cost ~an hour on 2026-09-01):** if the till shows a blank/error screen after login and
`/api/products` returns 500, the `:8080` server is a **stale orphan** from a previous session that no
longer matches the (re)seeded DB — it is not a `main` bug (the demo proves products serves fine).
Restart it: `kill` the `:8080` node PID, then `pnpm --filter @waitron/server dev` (or restart the whole
stack). The front-end vite servers can stay up.

**Status legend:**

- ⬜ **not examined** — not yet looked at
- 🔍 **shown** — Claude has walked it; awaiting the owner's hands-on pass
- 👤 **reviewing** — owner is playing with it / feeding back
- 🔧 **corrections logged** — issues captured below, fixes not yet landed
- ✅ **done** — reviewed, and any corrections have landed

**Sequencing (revised 2026-09-12, from `backlog.md` → *What to work on next*):** the goal is a
standalone on-prem primary, so the setup wizard (area 1) is no longer parked — its corrections are
listed under the backlog's _The setup wizard, onboarding and the demo venue_ (formerly A2). Walk areas 2–20 at the real box; area 19 (device
management) carries the register-versus-device decision
([`2026-09-05-register-and-device-model-decision.md`](https://github.com/clintongormley/waitron/blob/6ff3d446d64a366f3cd5c780e4f40a29d04e5e63/docs/superpowers/specs/2026-09-05-register-and-device-model-decision.md): keep both — register = the
drawer, device = the screen; the no-migration half landed #269; _2026-10-03: superseded by A238 —
a till is a device, [2026-10-03-till-is-a-device-design.md](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/specs/2026-10-03-till-is-a-device-design.md)_). A correction that needs a new table
needs CLAUDE.md §3's classification line and nothing else.

## Walkthrough order & status

| # | Area | App | Status | Corrections logged |
| --- | --- | --- | --- | --- |
| 1 | First-run setup & onboarding wizard | setup | 🔧 | B1 connection flow implemented on its feature branch. Walked on the real box 2026-09-13; what that walk found is specced in onboarding flow corrections (#347) and fixed on the `onboarding` branch — the wizard is a centred modal instead of a full-width page, it asks your name before your display name, tooltips stay on screen, the province question comes before the answer derived from it, your account is created in your browser's language, and a first sign-in offers you a passkey. Not merged at the time of writing. Still open: the device trust walkthrough, and the A2 wizard items — chiefly that the wizard's own text is English only, with no language chooser. Since 2026-09-28 (C39) the wizard is a centred page with the Waitron logo, not a modal. Since 2026-09-29 (C40) the first choice screen's certificate note shows only when the connection step was skipped because the server offers no certificate to download (for example, when it presents one an installer supplied); since 2026-11-22 (SETUP-FIRST-PAGE-PLAIN part 1) that screen has no certificate note. Since 2026-09-29 (C42) the wizard reads in Spanish or English, opens in the browser's language, and has the language chooser at the bottom right of every screen. Since 2026-09-30 (C93) the chooser sits in a footer below each screen (`wt-language-footer`). Since 2026-10-02 (A187) it sits at the trailing end of the card's header, beside the logo, and `wt-language-footer` is gone. |
| 2 | Till login & shift start (PIN) | till | 🔍 | shown 2026-09-01 — see candidates below, awaiting owner |
| 3 | Counter / walk-up sales — menu, basket, modifiers, notes, park/retrieve, pay, receipt | till | 🔍 | shown 2026-09-01 — candidates below, awaiting owner |
| 4 | Tables & tabs — floor view, open / move / join / merge / transfer / split | till | ⬜ | |
| 5 | Coursing & rounds — build, hold/fire, course move, change/cancel | till | ⬜ | |
| 6 | Handheld tableside ordering & cash-at-table | till (handheld) | ⬜ | |
| 7 | KDS — stations, tickets, courses/fire, expo, printing, timing alerts | till (KDS) | ⬜ | |
| 8 | Payments — cash, manual card, integrated reader, tips | till | ⬜ | |
| 9 | Dashboard home — business overview | dashboard | ⬜ | |
| 10 | Menu management — products, recipes, images, allergens, dietary, modifiers, membership | dashboard | ⬜ | |
| 11 | Floor plan editor (spatial canvas) | dashboard | ⬜ | |
| 12 | Table & service status config | dashboard | ⬜ | 2026-10-19: venue-made table statuses and their screen were retired by A757 slice 2 |
| 13 | Stations, routing & printers (Impresoras) config | dashboard | ⬜ | |
| 14 | Reporting — daily close, cierre Z, VAT, modelo 303, purchase invoices | dashboard | ⬜ | |
| 15 | Staff / users / roles / login methods | dashboard | ⬜ | |
| 16 | Workforce — registro de jornada, scheduling, roster, requests | dashboard | ⬜ | |
| 17 | Bookings — reservations day-list | dashboard | ⬜ | |
| 18 | Diagnostics & logs viewer | dashboard | ⬜ | |
| 19 | Device management — enrol / disable | dashboard | ⬜ | |
| 20 | Departments and zones — invoice locales and receipt choices; Prep stations — printer assignments | dashboard | ⬜ | |

## Corrections log

As the owner finds issues they land here as a checklist per area, then become fixes. Keep each item
one line; the fix's detail belongs in its PR/commit, not here.

### General UI corrections — 2026-09-06

2026-12-13: use `/app/` and `/app/tabs/<key>` for the device app.

2026-12-01: use `/pos/` and `/pos/tabs/<key>` for the till.

2026-11-17: the till now opens at `/till/` and uses `/till/tabs/<key>`; the bare box address
opens the dashboard. See the [current navigation contract](superpowers/specs/2026-12-01-a1761-pos-device-design.md).

2026-10-16: the canvas navigation described in this historical walk is retired by A182 part 2.
Use the [fixed device screens](superpowers/specs/2026-12-01-a1761-pos-device-design.md) contract for
current primary navigation; menu Home Page, receipt and floor-plan editing remain separate.

Owner scope: **all UI**. Landed as #249. Plan: UI navigation and controls.

- Keep the selected navigation tab in the URL so Back, Forward and refresh restore it. Includes
  dashboard sections, till canvas tabs, Schedule, Kitchen/station selection, Pass, Allergens, floor
  views/zones and saved canvas editor tabs.
  A requested destination still needs the current session's permissions and device canvas.
  Paths use `/manage/<section>` and `/tabs/<key>`, with nested selections as path segments.
  2026-11-17: current paths are `/<section>` and `/till/tabs/<key>`; the addresses above record this historical walk.
- Keep unsaved canvas tabs out of URL writes, including when you reselect them. Embedded station
  pickers keep their selection local; an enrolled kitchen display opens the kitchen screen its device chose.
- Keep history for meaningful navigation. Payment and modifier steps do not add entries. Since A740
  (2026-10-17), menu memory belongs to the device, profile and zone for one service-period occurrence,
  including another operator's login or a browser restart. A boundary expires the choice; an active
  basket, draft or request defers the grid/default change until the next safe empty order.
  2026-12-02: the [current till navigation contract](superpowers/specs/2026-12-01-a1761-pos-device-design.md)
  gives table Pay, Split equally and the guest's share their own steps.
  2026-12-11 (A1984): every window over a table's order, Options included, takes its own step.
  2026-12-12 (A2014): windows on the floor and the Counter too; windows inside Pay and the Counter's
  own payment, windows inside a destination such as Find a bill or Hours, the Counter's phone menu
  and the floor basket still take none.
  2026-12-12 (A2014, part 2): windows over Pay too; windows inside the Counter's own payment, windows
  inside a destination such as Find a bill or Hours (Pay opened from Find a bill included), the
  Counter's phone menu and the floor basket still take none.
  2026-12-12 (A2014, part 3): windows inside the Counter's own payment too, and any window open while
  an order is collected there; the Counter's paid pane, the delivery screen over a table's paid
  receipt, windows inside a destination (Pay opened from Find a bill included), the Counter's phone
  menu and the floor basket still take none.
- Remember vegan, vegetarian, no-meat and no-fish filters throughout the login, shared by counter and
  table ordering. New and parked orders retain the selection; a new login clears it. Filter changes
  leave the till on the history entry it was on and leave the basket intact.
- Enter submits an ordinary form through its existing action and validation. Multiline fields,
  selectors, file pickers and focused keypad buttons keep their normal keyboard behavior.
- Show **English** or **Español** immediately, including before the language menu is opened.
- Keep the language chooser at the bottom right, including PIN entry, pairing and kitchen displays.
  Its menu opens upwards. Kitchen displays change language locally because no staff member is signed in.
  Since 2026-09-30 (C93) the setup wizard and the dashboard put it in a footer at the foot of the
  page (`wt-language-footer`); the till keeps it at the bottom right until lane B's B18. Since
  2026-10-01 (B18), the till uses the shared footer too, after its sign-in content or shell region.
  Since 2026-10-02 (A187) every app puts it at the trailing end of its top bar, and a till screen
  with no bar (sign-in, join, kitchen display) at the top right; its menu opens downwards.

The setup wizard receives the form behavior. It has no translated UI or language chooser, and wizard
steps are not tabs; this change does not persist setup credentials or unfinished form contents. (Since 2026-09-29, C42, the wizard is translated and has the language chooser.)

### 2 — Till login & shift start

Candidates from the first look (awaiting owner confirmation — not yet fixes):

- [ ] Layout is sparse and top-left-aligned with a large empty area — reads more like a debug form
      than a polished POS lock screen (no centring, no branding, no "tap to begin").
- [ ] "Choose your name" (who you are) sits directly above "Set up as kitchen display / waiter
      handheld" (what this device is) — two different concepts stacked with no separation; a staff
      member could tap a device-mode button by mistake.
- [ ] The admin user shows as **"Administradora"** (Spanish) among otherwise English staff names with
      an `en-GB` locale — likely a seed-data naming choice; confirm whether the admin should have a
      real person name.
      Update 2026-10-23 (A975): fresh developer venues use **"Administrator"**. The choice of a real
      person's name remains open; retained demo venues keep their recorded names until reset.
- [x] Language label and placement decided 2026-09-06: **English**, bottom right throughout the UI.
      Implementation is covered by the general corrections above. Placement changed 2026-09-30
      (C93, owner): the setup wizard and the dashboard show the chooser in a footer below the
      page's content instead of floating over it; the till moves later (lane B's B18). Placement
      changed again 2026-10-02 (A187, owner): the trailing end of the top bar, in every app.

### 3 — Counter / walk-up sales

Much more polished than the login screen (proper top bar, product grid, basket column). Candidates
(awaiting owner confirmation):

- [ ] **Held order "#4 · 0 · €0.00"** — a held order with zero items / €0.00 in the Held orders list;
      looks like an empty basket got held (seed artifact or a real "can hold nothing" gap). Confirm.
- [x] **"Pay" vs "Card" as two big buttons** — relationship is unclear (is Pay = cash, Card = card?);
      the tender each triggers should read plainly. Resolved by B30: the button reads Cash beside Card.
- [ ] **Top bar mixes navigation, actions and identity** — Allergens / Floor / Kitchen / Pass / My
      schedule / Marta Ruiz / Log out sit in one undifferentiated row; consider grouping
      (navigate vs act vs who-am-I). (2026-10-08, A378: at phone width the actions and the name
      moved into a More menu; wider screens unchanged. Since 2026-10-08 (A395), wider screens move them
      into More as far as the bar needs to stay one row. Since 2026-10-10 (A425), the actions run left
      to right in priority order, Find a bill first and Transfers last, and More takes them from the
      right; the operator's name and Log out stay after the language chooser and leave last.
      Since 2026-10-16 (A737 Part 1), Find a bill stays in More at every width; the remaining
      actions retain their priority.)
- [ ] **Per-kg deli items** (e.g. White tuna belly €54.00/kg) — confirm the add-to-basket weight-entry
      flow is intuitive when tapped (not yet exercised).
- [ ] **Menu tab labels** — "Casa Delgado" (the venue name?) vs "Menú del Día"; confirm the à-la-carte
      tab should carry the venue name.
- [x] The counter uses the same language-name and bottom-right placement decision as login.
      Implementation is covered by the general corrections above. Since 2026-10-02 (A187) the
      chooser sits in the till's top bar, before the operator's name. On a phone, since 2026-10-08
      (A378), it sits before the More menu that holds the name. Since A395 (2026-10-08), at any width it sits
      before the More menu once the name has moved there.


### B1 — certificate installation and recovery, 2026-09-12

Implementation: `feat/box-trust-onboarding`. **This receipt is dated: it was taken on 2026-09-12,
against pages both of which were restructured on 2026-09-13** — the guide gained four numbered steps
and lost a section, and the wizard's first screen was rewritten. Treat it as covering the earlier
pages, not the current ones; the 2026-09-13 branch rendered the guide in headless Chromium in both
themes at 390px and ran the wizard's own browser suite, but did not repeat the Firefox and WebKit
passes. The original run: the guide and built wizard were exercised in Chromium, Firefox and WebKit
on macOS, including HTTP/HTTPS certificate downloads, keyboard disclosure and 390/1280-pixel
layouts. Those runs used isolated profiles with the fixture certificate error ignored;
they verify rendering and navigation, not system trust. Setup accessibility checks cover light and
dark themes. Designed and built in #330.

For each row, install the box's current certificate through the displayed settings, close/reopen the
browser without a warning, complete the setup connection check, then repeat after a re-image using
the old-certificate recovery instructions. Record the actual OS and browser versions when run.

| Device | Browsers to walk | First trust installation | Replacement after re-image |
| --- | --- | --- | --- |
| macOS | Safari, Chrome, Edge, Firefox | Pending | Pending |
| Windows | Edge, Chrome, Firefox | Pending | Pending |
| Linux | Chrome/Chromium, Edge, Firefox | Pending | Pending |
| ChromeOS | Chrome | Pending | Pending |
| Android | Chrome, Edge, Firefox, Samsung Internet | Pending | Pending |
| iPhone/iPad | Safari, Chrome, Edge, Firefox | Pending | Pending |

**Owner reported the device walkthrough done on 2026-09-14.** The table was not filled in per row, so
the versions walked are not recorded, and whether the HTTPS-only row below was walked is not stated.

Also walk a browser with HTTPS-only navigation enabled. **The guide no longer documents a way
through this** — the section carrying the browser's HTTP exception and the transfer-from-another-device
route was deleted on 2026-09-13 (#346). So this row is now
walking an UNANSWERED case: record what the operator is actually left with, because that is the
finding. `deploy/README.md` still carries the advice for whoever installed the box, and neither ever
claimed an HTTP link overrides browser or administrator policy.
