# Open Counter on handhelds (A1709, 9b.2) · PLAN FOR APPROVAL

On a phone or tablet, choose a permitted counter by name, see its ready, open and parked orders,
and open the shared Counter ticket. **Floor** returns to the table floor. This follows
[9b.1](2026-11-30-h-a1709-counter-order.md). The owner's 26 November approval is recorded in the
[design Status](../specs/2026-11-26-till-handheld-redesign-design.md). The watcher assigned 9b at
18:55 on 30 November and cleared the two-PR split at 19:03. The design's §§3, 9.4 and 9.8 govern
navigation, the zone chooser and the Counter queue.

- [ ] **Start with the chooser.** In `state/device-zones.test.ts`, pin a selected counter as a
  Counter destination, including a saved Counter start. In `till-app-device-zones.test.ts`, choose
  a counter on a phone and tablet, see its queue, tap New order and return to that queue. Check a
  saved Counter start and a restored Counter route with no selected counter. After a profile change
  check the old counter can't reopen. Observe the red cases before editing navigation.
- [ ] **Route by selected zones.** In `state/device-zones.ts`, `built-in-screens.ts` and `till-app.ts`,
  resolve Counter only from counter modes in the active profile's selected zone list. Use that list
  for the chooser, first-load and restored destinations, scoped offer reads and queue entry. Check
  the chosen scope again after the read. A failed selection read keeps Floor and the existing
  notice. Follow a saved valid Counter start, a saved table start or the existing unsaved Floor
  default. Check the first queue load and live refresh when entering from a table start. Reuse the
  current leave guard for zone switches and display the existing failure on the open screen.
- [ ] **Keep seats and navigation reachable.** In `widgets/till-shell.ts` and the existing Floor
  chooser, show Counter rows alongside table zones. Keep a mixed zone's seated tables on Floor
  using the existing floor and table data. Only for a mixed zone, distinguish its Counter row
  with the localized Counter label. Test that choosing that Counter leaves its seats reachable
  on Floor. On the Counter queue reuse the existing Floor return and More actions with the shared
  floor controls, following `ad` 1 and §§9.4 and 9.8. No handheld tab strip. Returning from a ticket
  keeps the current Counter zone and its existing Keep or Discard behaviour. Preserve device and
  staff permissions. Keep the server and API unchanged.
- [ ] **Verify.** Run the changed files, `widgets/till-shell.device-zones.test.ts`,
  `till-app-boot-and-counter.test.ts`, product-size and guide guards, and the lane's unchanged
  fiscal and published-menu checks. Update fixed device screens, the EN/ES `table-service.md`
  guides and the redesign backlog. Capture the chooser and Counter at 390×844 and 844×390, plus
  upright and wide till controls, in both languages and themes beside `ag` 2 and `ad` 1. Lane P
  reads them before the owner decides on landing.

Estimate 160–260 added product lines and 100–165 added test lines. Report adds and deletes, and
return to the watcher if either grows past 1.5 times the estimate. Build after 9b.1 lands and the
watcher clears this plan.
