# `@waitron/till`

The Counter POS till — the walk-up cash-sale browser app (Lit + Vite). It is the front end for the
server's till HTTP API (`/api/*`): the operator logs in on a lock screen, rings a basket on the
counter screen, takes cash, and gets a filed Veri\*Factu ticket with its QR.

Slice 1 (**7a — walk-up cash sale**) of the Counter POS, built in #60.
The till sends its requests over HTTP. The Server handles database access and registers till route
groups in `apps/server/src/till-api.ts` and device routes in `apps/server/src/device-api.ts`.

## Counter ordering

The fixed till bar keeps Counter, Floor, Parked, Waiting, Transfers and Pass together, with
counts for the order lists and transfers. More holds the secondary actions at every width. Parked
orders and Waiting replace the menu-side view while your current basket stays in place. Expand an
order to read its recorded dishes, extras and note before choosing an action.

Filter beside search combines dietary choices and declared-allergen exclusions. The line's
information action, a held press or a mouse double click opens the row's full-screen dish options panel. Unsent
quantity, extras and note are staged together; sent facts stay read-only on the Counter; on a table, a dish's Sent window can change it. Both order screens give
the last-added strip its own space and reveal a dish when an addition creates or grows its line.
Park opens an optional-name dialog and preserves the order's existing name/number rules.

2026-10-20, A738: these controls replace the earlier lists-under-products layout described in the
historical slice notes below. The [current UI contract](../../docs/developers/design-system.md#counter-basket-and-payment-space)
gives the status, row-panel and draft rules. The separate A739
payment redesign remains open.

## Table ordering

**2026-10-19, A773-1:** the counter flow and slice boundaries below describe the early counter
implementation. At a table, work on the bill you want to charge. Its sent dishes sit
above **New order**, where you arrange dishes before sending them.

New order separates **Fire now**, new held groups and dishes that will join an existing held group.
**Send** sends the eligible dishes in that arrangement immediately, without a preview or a
second bill choice. To fire only some dishes, select them and press **Fire**. Fresh dishes that
cannot currently be sold stay in New order.

Use **Change…** under a sent dish's **More** (⋮) to take a held or not-started dish back to **New
order** to change and send again; for a started dish it says the kitchen has started it and offers
**The kitchen can change it**, which opens **Change dish**, or **Cancel it instead…**, which opens
the **Cancel** sheet. It is hidden while the bill holds a payment, and on a served, discounted,
set-menu, own-price or partly cancelled dish.
At a table, **Cancel…** under a sent dish's **More** (⋮) opens the **Cancel** sheet to remove sent
dishes. At the counter, × on a sent dish opens the **Cancel item** window. Unsent dishes stay in
**New order**, where you can edit or remove them before sending.

Each bill has one saved New order and one editor while it contains unsent dishes. You and a
colleague can edit different bills at the same table. On the same bill, a colleague's saved dishes
are read-only until you confirm **Take over**. That transfers the saved arrangement in place;
it does not send the dishes. Groups belong to the table and can contain dishes from several bills.

A new payment is refused while its bill has unsent dishes. The till says **This bill cannot be paid
while it has unsent dishes.** Another bill's unsent dishes do not block this payment.

On a saved Counter bill, × removes an unsent dish locally and opens **Cancel item** for a sent
dish. The row's Cancel action opens the same window. Discard opens a held order whose sent dishes
still need cancellation; a kept charge remains on the bill to pay. Whole-basket saves refuse to
remove or reduce sent dishes and their extras.

On a paid bill, the **Cancel** sheet offers **Cancel and refund**, and the **Cancel item** window
**Refund**, only when this device can return an original cash or card payment that still has money
available toward the bill. The device profile must allow that payment method. When payments have
money left but this device's profile allows none of their methods, they say **This device cannot
refund this payment.** Cancelling the dish stops its kitchen work; returning
money remains a separate step.

The [courses and groups design](../../docs/superpowers/specs/2026-10-16-a773-courses-and-groups-design.md)
and [one-editor-per-bill amendment](../../docs/superpowers/specs/2026-10-17-a773-one-editor-design.md)
define the table workflow.

## The flow

`<till-app>` (`src/till-app.ts`) runs the whole journey and never gates on anything but the sale
itself:

1. **Lock screen** — pick your name from the people the device's profile admits (`GET /api/staff`)
   and enter a PIN (`POST /api/session`).
2. **Counter screen** — a fixed composition of the menu browser, basket, total and pay
   widgets, showing the menu offers of its profile's starting zone when the profile has a
   department, or else the venue's counter-default zone (`GET /api/default-service-zone/offers`).
   A person who signs in again with nobody else signed in between comes back to the zone they left,
   while it is still offered, and the menu they chose there.
3. **Pay** — pay the whole bill or take part payments with Items, An amount or Split equally.
   The bill payment request sends your basket to the server, which prices it from the menu.
4. **Ticket** — the AEAT verification QR first when there is one (after any practice warning), then
   the filed invoice number, per-rate VAT desglose and change, then "new sale". Logging out keeps
   the basket for the next operator.

## Open the till

Open the box’s address with `/pos/` at the end, such as `https://waitron.local/pos/`.
The bare box address opens the dashboard. Replace older till bookmarks and home-screen shortcuts
with this address. An enrolled browser keeps its device sign-in.

### Retire the reconnect page

In the release that removes the page, remove the call to `registerOfflineWorker()` and emit
`buildRetiredOfflineWorker()` from the Vite plugin at the same `/pos/offline-worker.js` URL.
Keep serving that replacement so devices that skip releases can fetch it. It activates and
unregisters itself without reloading an open till.
Chromium can keep the old worker registered under `/till/` after its script there returns 404.

## Running it in dev

The till is a same-origin front end: the default stack runs the server's till API on `:8080` and
Vite at `http://localhost:5190/pos/`. `wa-wt ls` shows the ports when you run another worktree beside it. The proxy
inspects that stack's box state and sends `/api` and `/media` to HTTP for a leaf-less demo or HTTPS
for a server using its persisted self-signed leaf (`vite.config.ts`).

1. **Provision a venue.** `waitron-provision venue` creates the taxpayer row, the venue, the node (SIF)
   and invoice series a sellable venue needs — see
   ["Provisioning a venue"](../server/README.md#provisioning-a-venue) in the server README.

2. **Read its node id.** The `venue` command prints it. You can also query
   `venue.db` inside your provisioned directory for its node id:

   ```sql
   select id as node_id from nodes;
   ```

   Invoice issuance reads the live series for the invoice's purpose inside its write transaction,
   so switching series does not require a server restart.

3. **Boot the server** with `WAITRON_NODE_ID`. A trading start refuses unless that node's row is in the database. This is the normal server boot
   ([server README](../server/README.md#running-it)) — the credential key ring and the rest apply
   unchanged, and the server must open the SAME venue directory you provisioned, or the till sells
   into a database nobody serves. The variables below identify the box and choose the till settings:

   ```bash
   WAITRON_VENUE_DIR=<the directory you provisioned> \
   WAITRON_CREDENTIALS_KEY=<base64, 32 bytes> \
   WAITRON_NODE_ID=<node_id> \
   node apps/server/dist/server.js
   ```

   (Build the bundle first with `pnpm --filter @waitron/server build`, as the server README
   describes — running from source needs `WAITRON_MIGRATIONS_DIR` set.)

4. **Run the till** and open it:

   ```bash
   pnpm --filter @waitron/till dev
   # → http://localhost:5190/pos/
   ```

5. **Try it on a phone (Android):** see
   [the development stack](../../docs/developers/workflow-guide.md#the-development-stack-from-a-worktree)
   in the workflow guide.

### Box identity and till settings

| Variable          | Required | Default | What it is                             |
| ----------------- | -------- | ------- | -------------------------------------- |
| `WAITRON_NODE_ID` | yes      | —       | The identity of this box in the venue. |

To offer tips at the till, open **Venue settings** in the dashboard and, on its **Venue** tab, turn on **Offer tips at the till** in the **Payments** box.

Kitchen-ticket frames and collection-number captions read the saved default content language at
each new render: Spanish selects Spanish, every other default or missing setting selects English.
Kitchen reprints use the current frame and recorded names and bilingual allergy instructions;
resending an existing job to its own printer keeps its bytes, and on another printer keeps its words, only centred. Snapshot-unit selection still reads the formatter locale.

You do not supply a venue setting: the box serves the one venue in its database. An adopted spare serves its pending status before looking for its own node row.

After this identity-setting rename, reset your existing throwaway demo or test venue with
`wa-wt reset demo <worktree-name>` before starting it (Claude, for its own copy:
`wa-wt reset own demo <worktree-name>`). Provisioning writes the new settings;
there is no fallback to the old names.

The server reads box identity through `tryLoadNodeIdentity` (`apps/server/src/node-config.ts`).
With `WAITRON_NODE_ID` unset or empty, you get setup mode.
A malformed node identity refuses startup with `server.node_config_invalid`. Ordinary trading
refuses the same way if the configured node has no database row. Pending adoption serves its
status before that lookup. These errors name the setting without echoing its value.

The server combines the node identity and fiscal runtime values in
`TradingContext` (`apps/server/src/trading-context.ts`). Its invoicing backend belongs to the node.

### A no-browser check

There is no one-command in-process walk of the login → menu → cash-sale path. What covers that path
is `apps/server`'s own suites — `src/till-api.*.test.ts` and `src/till-sale*.test.ts` — and, for a
by-hand check, the dev stack (`pnpm dev:setup`, then `wa-wt demo <worktree-name>`), which provisions
a venue and serves the real till.

## What this slice does and does not do

> **As of 7b (park & retrieve, 2026-08-06):** the scope below was written for slice 1 (7a). Since then
> **7b park & retrieve** has landed on this package — the Hold/Park control, the **cross-till**
> held-orders list, and retrieve/discard/pay of a parked order. Two "out of scope" items below are
> lifted by 7b and no longer appear in that list: park & retrieve itself, and "one till per server".
> 7c (prepare & collect) is still out. Built in #61.
>
> **2026-09-30 (lane B item B15):** a bill can now be paid in several payments, and the bill payment
> dialog gives a payment back before the invoice: given back by someone who may give refunds, or
> approved with a supervisor's or manager's PIN; a card keyed on a separate terminal always takes one
> PIN. So "No refunds" below no longer covers a bill payment given back before its invoice.
>
> **2026-10-01 (lane B item B16):** the counter's held-orders card also lists the counter orders
> still waiting — sent to the kitchen but not paid, handed over but not paid, or paid with dishes sent
> to the kitchen but not yet handed over — with **Hand over** and **Pay**. An order sent without payment can be handed over before it
> is paid; Pay loads it into the basket to take its payment.

**In scope (slice 1 / 7a):** one walk-up **cash** sale — choose products, weigh or count them, take
cash, print the filed ticket with its Veri\*Factu QR.

**Out of scope, deliberately:**

- **Cash only.** No card / Terminal tender or any other method.
- **No offline.** The till needs the server reachable — no store-and-forward.
- **No hardware.** Scales, receipt printers and cash drawers are not driven yet.
- **No refunds, voids or corrections** UI.
- **No screen designer.** The device's form factor selects fixed screens: Counter/Floor on a
  till, Floor/Order on a handheld, and Kitchen on a kitchen display. Configure a menu's Device Home
  Page, receipt settings and the floor plan in the dashboard; these remain separate features.
- **7c prepare & collect** (kitchen states) — the remaining Counter POS slice — is not here. (7b park
  & retrieve HAS landed; see the note above.)
- **The Vite page stays on loopback HTTP in development.** Its proxy matches the server transport:
  HTTP for a fresh demo, or HTTPS when shared box state contains the development leaf. Server-issued
  session cookies follow that resolved transport. The packaged box provides LAN binding and serves the
  built app over its trusted HTTPS origin.
