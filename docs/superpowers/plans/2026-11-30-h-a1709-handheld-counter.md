# Open Counter on handhelds (A1709, 9b.2) · PLAN FOR APPROVAL

On a phone or tablet, choose a permitted counter, see its ready, open and parked orders, and use
[9b.1's ticket](2026-11-30-h-a1709-counter-order.md). **Floor** returns to the table floor.
The [design Status](../specs/2026-11-26-till-handheld-redesign-design.md) records the owner's
26 November approval. The watcher assigned 9b at 18:55 on 30 November and split it at 19:03.
Use the design's §§3, 9.4 and 9.8. #4550 already splits seating from Counter and requires a reset
of existing mixed demo venues.

- [ ] **Start with the chooser.** Replace `state/device-zones.test.ts` assertions that keep Counter
  off handhelds. In `till-app-device-zones.test.ts`, choose a permitted counter from a different
  Floor zone on a phone and tablet. Verify its zone-specific ready mark, queue, New order and Back
  to that queue. Verify Floor returns to the previous zone or All zones. Check which counter opens
  on a saved start and on a permitted restored route with a different profile default. A restored
  route without a selected counter and a stale choice after a profile switch stay off Counter.
  Observe the new failures first. Verify the queue has a Floor control and More without tabs.
- [ ] **Reuse the till's routing.** In `state/device-zones.ts` split Counter and Floor using the
  same selected service modes as the till. In `built-in-screens.ts` keep Floor the handheld
  default. In `till-app.ts` use the selected Counter list for screen and zone resolution, startup
  offers, both sides of the asynchronous zone read, the Counter screen's picker and queue entry.
  Open the chosen counter's offers on sign-in and restore. Follow the saved table start or the
  current unsaved Floor default otherwise. A failed selection read shows Floor and its existing
  notice. Reuse the existing live queue refresh, leave guard and wrong-zone refusal.
- [ ] **Keep navigation in reach.** In `widgets/till-shell.ts` and `widgets/floor-bar.ts`, reuse
  the existing named chooser rows and ready marks for permitted counters. List each zone once.
  Keep Floor and More on Counter through the shared floor controls, with no handheld tab strip.
  Return from an order to the current Counter queue with the existing Keep or Discard behaviour.
  Preserve the table Floor path and device and staff permissions. Use the existing server APIs.
- [ ] **Verify.** Run the changed files, `widgets/till-shell.device-zones.test.ts`,
  `till-app-boot-and-counter.test.ts`, product-size and guide guards and Lane H's unchanged fiscal
  and menu checks. Update fixed device screens, EN/ES table-service guides and backlog. Capture
  the chooser and Counter at 390×844 and 844×390, plus upright and wide till controls, in both
  languages and themes beside `ag` 2 and `ad` 1. Lane P reads them before the owner decides.

Estimate 145–235 added product lines and 100–160 test lines. Keep the app and shell within their
current caps. Report adds and deletes and take 1.5 times either estimate to the watcher. Build
once the first PR lands and the watcher clears this plan.
