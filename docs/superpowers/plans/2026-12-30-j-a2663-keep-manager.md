# A2663 — Sign in as a manager to keep a booking payment

## Reuse search

I searched for `permission_sign_in.keep`, `roleHasPermission`, `registerModulePermissions`
and `BOOKINGS_PERMISSIONS` in apps and packages. Keep and Refund already call
`signInInPlace` with the refused right. The dashboard chooses the title from that right.
On 1efb96c995 a fresh Node process calling the identity lookup for a manager returned
false for `booking.manage` and true for `sale.rectify`. Registering the declaration from
`packages/bookings/src/permissions.ts` changed only the first result. The server registers
module rights at boot. Reuse that declaration for the title without changing any grants.

## Current design

Follow DESIGN.md “Signing in for one action, in place (Dashboard)” lines 2011–17.
The owner chose the a2370-8 window on 28 December. The watcher specified the role and
action on 29 December. Keep the #7749 layout. Only the role word changes.

## Pieces used

Keep the choice and refusal in `packages/bookings/src/dashboard/booking-payment-actions.ts`,
the dialogue, login form and Cancel button in `apps/dashboard/src/dashboard-app.ts`
(`#permissionDialog`), and the existing translated manager title and Keep action in
`apps/dashboard/src/i18n/strings.ts` and its sign-in-shell dictionaries.

## One change

- [ ] Add a booking.manage / keep row to “names the default role” in
  `dashboard-app.permission-continuation.test.ts`. Run it in the dashboard browser suite.
  Expect “Sign in as a manager to keep this payment” and observe administrator first.
- [ ] Export the existing booking permission declaration through the Bookings dashboard
  entry and the dashboard module registry. Call `registerModulePermissions` once in
  `dashboard-app.ts` at module scope using that declaration. Keep the existing title
  lookup, refused right, retry, translations and server checks. Refund will also say
  manager when refused for booking.manage (routes.ts lines 275–281).
- [ ] Run that file including the administrator control and the Bookings payment action
  tests. Check the heading in each interface language, light and dark, phone and desktop.
  Remove only the #7749 line from the dashboard backlog. Commit and send pictures to P
  before pushing. After P passes and the PR opens, file a landing request.
  Expect about 8 product lines and one test line.

Land-check:
product: 3-15
tests: 1-8
files:
- docs/superpowers/plans/2026-12-30-j-a2663-keep-manager.md
- docs/backlog/dashboard.md
- packages/bookings/src/dashboard/index.ts
- packages/dashboard-modules/src/index.ts
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.permission-continuation.test.ts
