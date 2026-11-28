# A1657 Box notices and Backups

Staff can distinguish notice tones at a glance. Managers see the Recovery pack card after Live
setup, count a printed pack as received once its links are offered, and can choose **Turn on backups**
again with the same settings after a failed reload leaves backups off.

Use the two [Box backlog bundles](../../backlog/box.md#bundle-full-disk-the-till-read-that-fails-and-the-words),
[picture 2](../specs/2026-10-19-a798-degraded-trading-design.md#42-the-strip-on-every-device-that-sells-picture-2)
and the [Backups pictures](../specs/2026-10-29-a1187-one-recovery-pack-design.md#mock-ups).
Recover the pictures from `2a19b2647cb547efd7a95e9e5155fb379eba1824` under `docs/backlog/mockups/`.

1. **Till notice strip.** In `apps/till/src/widgets/notice-strip.ts`, use the strip's existing
   error, warning and notice tones for the red, amber and blue backgrounds from picture 2. Use a
   red heading for errors and normal text for the other headings. Apply this to the plain line,
   collapsed button and opened list in the strip. The PIN lines use the separate shared styles.
   Name the tints in `packages/ui-core/src/tokens/colors.css` and follow the tab tint pattern in
   `tokens/colors.test.ts` for text, hint and icon contrast, including explicit and system themes.
   Use `notice-strip.test.ts` to pin the painted tokens and `notice-strip.a11y.test.ts` for both
   themes. Capture the full-disk strip on attendance, where staff can see it during the stop.
2. **Recovery pack receipt.** In `apps/dashboard/src/widgets/recovery-pack-dialog.ts`, hand an
   ordinary PDF to the card with `received: false`. The dialog keeps confirming a new master key
   and hands its already-acknowledged pack over with `received: true`. In
   `screens/recovery-pack-card.ts`, send the existing receipt request after the ordinary pack's
   links render. Before each of the two attempts check that the card is attached, permission and
   API still match, and the same links are still offered. Refresh status through the existing query.
   Update `recovery-pack-dialog.test.ts` and `recovery-pack-card.test.ts` for link-before-receipt,
   removal or loss of access, an older PDF that was never offered, and one retry. Keep the separate
   new-master-key tests for activation.
3. **Turn on again.** In `apps/dashboard/src/screens/backup-screen.ts`, use the existing reload
   error in `#applyAction` while backups are off and there is no settings load error. Retire the
   retry on recovery or leaving the screen. Keep the normal in-flight and validation checks. Treat
   the custom bucket from the committed request as held when the status omits its destinations.
   Match its location and access key using `keepsHeldSecret` and clear the typed secret after save.
   In `backup-screen.save-state.test.ts`, assert two unchanged submissions for a custom bucket,
   with the second request omitting the secret. Exercise the same save path from the editor.
   Keep `backup-screen.archive-destination.test.ts`'s cases where the stored settings are invalid.
4. **Live setup pictures.** Seed the setup-created recovery pack status into the dashboard
   browser capture. Run the isolated owned-Live fixture with synthetic authority replies in
   `apps/server/src/first-fiscal-setup.e2e.test.ts` to verify the setup path separately. Capture
   Backups and the notice strip at 390 px and desktop in both themes and languages. At 390 px
   stack the card's rows and all three full-width actions, with **Print the recovery pack** last.
   Keep the current master-key controls. Send the side-by-side pictures to Lane P before landing.

Run the named tests test-first. Add “If your saved settings could not be loaded and **Turn on
backups** is available, select it again to retry.” to the English and Spanish backups guides.
Record the strip tones and the 24 November watcher decision to use Forms' existing `savableAtOpen`
for the retry in `docs/developers/design-system.md`. Remove both completed bundles, their index
rows and the resolved receipt detail. Keep the pictures in
the lane receipts. Estimate 150 product, 280 test and 45 guide or backlog lines. The existing server
routes, storage and fiscal work are outside this change.
