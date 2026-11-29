# A1671 slice 2 · Appearance wording, help and guides

Implement [the Appearance design](../specs/2026-11-29-appearance-design.md), §§4b, 4d (Hard to read), 4f, 4h, 4i and 6, after #4696.
The owner answered “y” after seeing f1–f10 in waitron-39 at about 16:52 CET on 29 November, as relayed in
`desk/approvals/a1671-appearance-owner-words.md`. The watcher confirmed the toolbar row below the
heading at 17:06 and assigned this plan at 20:20. Build after Claude's read and watcher clearance.

On Appearance, you can see where the look shows, follow the guide or Menus, and read what switching
a theme or fixing a shade will do. Add theme sits beside Customise columns and a theme's row menu
opens within the card's sides. Allow 100–150 product lines and 80–120 test lines, plus guides and
design text. Slice 3 owns swatches, mistyped-code feedback, slider marks and their guide copy.
The backlog has no A1671 entry.

## Copy that follows the product

- `apps/server/src/till-setup.ts` supplies the hash that `apps/till/src/till-app.ts` passes to
  `followVenueTheme`. The 15-second check in `apps/till/src/state/menu-state-poll.ts` starts a refresh
  that can still await another read. Say the initiating dashboard updates now and connected tills,
  handhelds and station screens follow on refresh. In f1 say “Choose Light, Dark or Device on each
  screen.” In `apps/till/src/widgets/till-shell.ts`, station mode puts the chooser in a corner.
- `apps/server/src/receipt-print.ts` and `apps/server/src/invoice-document.ts` use
  `resolvePrintedLogo` in `apps/server/src/receipt-venue-logo.ts`. In f6 and f8, make clear that the
  theme logo applies to freshly rendered documents, including copies, when the department has no
  logo of its own. Keep the guide's distinction for unreadable receipt settings.

## Build and check

- [ ] **Look and help.** In `apps/dashboard/src/screens/look-card.test.ts`, first expect f1/f10’s four
  pills, the conditional Colours set by hand and Text set by hand rows, and the localized guide
  URLs `/help/en/appearance#look` and `/help/es/appearance#look`. In `look-card.ts` reuse the
  existing `settingsRows` with `handRow` and `textRow`. Add a visible link like Backups, using
  `appearance.look` in `apps/dashboard/src/help-guide.ts`, `help.guide_link` and the shared help icon.
  Pass `#canOpenScreen("menus")` through `apps/dashboard/src/screens/appearance-screen.ts` within
  `dashboard-app.ts`’s existing cap. In `dashboard-app.test.ts` check the Menus link with access
  and its absence without access. The Style directions lead through Menus → open a menu → Customer
  menu → Style. Put the approved editor and preview words and their Spanish twins in
  `apps/dashboard/src/i18n/strings.ts`. Check them in the Look and `theme-preview.test.ts` cases.
- [ ] **Dialogs.** In `apps/dashboard/src/widgets/theme-switch-dialog.test.ts`, first expect f6’s
  three effect lines, mid-service note and separate warning list. Render them in
  `theme-switch-dialog.ts`. In `look-card.themes.test.ts` show that f7’s pale-yellow warning names
  `#8e8d4f` and that Fix and save uses it. In `look-card.ts` and `widgets/theme-words.ts` append
  the shade or text size from the actual `fixAll` result only in the save prompt when Fix and save
  is offered. Check that a prompt without that action makes no promise about it.
- [ ] **Themes.** In `themes-card.test.ts` pin “Built in” and Add theme beside Customise columns
  under the heading. Move Add theme to `toolbar-end` in `themes-card.ts`. At 1440 open a custom
  row’s menu in the signed-in `dashboard-app.test.ts` fixture and measure the filled popup against
  the card edges. If it overflows, try the shared `wt-row-actions` `align="end"`. Change shared
  placement only if the bounds still fail and the reproducer identifies the responsible component.
- [ ] **Guides and verification.** Update `apps/server/src/guide/{en,es}/appearance.md` under the
  existing `look`, `edit`, `hard-to-read`, `save`, `themes` and `switch` anchors and update
  `docs/developers/design-system.md`’s Appearance entry. Run the changed dashboard tests red then
  green, the Appearance and switch-dialog accessibility suites, and dashboard typecheck. Reuse
  `till-app-setup-refresh.test.ts`, `receipt-print.test.ts` and `invoice-document.test.ts` for the
  refresh and logo claims. Run `apps/server/src/guide-content.test.ts` and `scripts/guide-links.test.ts`.
  Compare f1/f10, f2/f3/f8 and f6/f7 in both themes at 1440 and 390 px. Note the toolbar below the heading
  and show the open row menu. Send the comparisons to Lane P and then the owner for the visual decision.
