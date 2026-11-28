# A1657 Box notices and Backups

**Finish line**  Staff see the full-disk strip with a red tint and red heading. Managers see a
usable Recovery pack card after Live setup, can rely on receipts for packs the card actually offered,
and can press **Turn on backups** again when the settings saved but failed to load.

**References**  The two bundles in [Box backlog](../../backlog/box.md), picture 2 of
[degraded trading](../specs/2026-10-19-a798-degraded-trading-design.md) and the A1187
[Backups pictures](../specs/2026-10-29-a1187-one-recovery-pack-design.md#mock-ups).
Read the removed pictures from `2a19b2647cb547efd7a95e9e5155fb379eba1824` under
`docs/backlog/mockups/`. Use the current master-key words and controls in the comparison.

1. **Full-disk strip.** In `apps/till/src/widgets/notice-strip.ts`, paint the `storage.disk_full`
   line with a named tint and use the danger colour for the heading, keeping the hint legible.
   Scope the styling to the strip, including its collapsed button and list rows. Keep other
   notices, the shared PIN line, and the stop behaviour as they are. Define light and dark
   values in `packages/ui-core/src/tokens/colors.css`. Check the actual text, hint and icon
   pairs in `tokens/colors.test.ts`. In `notice-strip.test.ts`, check which tokens the single
   row and collapsed button draw. Extend `notice-strip.a11y.test.ts` for both themes.
2. **Recovery pack receipt.** In `apps/dashboard/src/widgets/recovery-pack-dialog.ts`, hand off
   an ordinary pack before acknowledging it. In `screens/recovery-pack-card.ts`, use the existing
   receipt call and retry once after the card renders that pack's links. Check that the card is
   connected, still has permission, is still using the same API, and still offers that pack before
   sending either attempt. Refresh status through the existing query. Keep the special confirmation
   that activates a newly made master key in its dialog, and use the existing routes and records.
   `recovery-pack-card.test.ts` checks link-before-receipt, removal or lost permission before the
   PDF arrives, and an older pack that never gets offered. Update the ordinary handoff assertions
   in `recovery-pack-dialog.test.ts` and keep its new-master-key checks.
3. **Turn on again.** In `apps/dashboard/src/screens/backup-screen.ts`, record a retry option when
   an Apply answer reports `reloadErrorCode` and the archive still reads off. Use it in
   `#applyAction` alongside the existing saved-off option. Keep the draft baseline, validation,
   in-flight guard and the box's saved credentials. Retire the retry when a later answer reports
   backups on or the screen leaves. In `backup-screen.save-state.test.ts`, observe two submissions
   with the same settings after the first save returns a reload failure. Check the action while
   sending and after recovery.
4. **See the card after Live setup.** Use the owned Live setup path in an isolated test venue with
   the existing synthetic authority responses. Capture the signed-in Backups page at 390 px and
   desktop, in English and Spanish and both themes. Check that status words, rows, and all action
   labels fit. Fix any differences in wrapping or action placement in the existing card styles.
   Compare the full-disk strip beside picture 2 at the same widths and send the captures to Lane P.

Run the named tests test-first, then the affected dashboard and till guide checks. Update the
English and Spanish Backups and Till notices guides, and record the retry exception in the design
system. Remove the two completed bundles, their index rows and the resolved A1187 detail in the same
PR. Allow about 125 changed product lines, 175 test lines and 40 guide/backlog lines. Finish and land
after current-head CI and the picture review. Fiscal and restore code stay outside this PR.
