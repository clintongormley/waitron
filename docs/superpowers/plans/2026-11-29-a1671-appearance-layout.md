# A1671 slice 1 · Appearance layout and selected buttons

Implement [the Appearance design](../specs/2026-11-29-appearance-design.md), §§4a, 4e and 6. The owner answered “y” after seeing f1–f10 and being asked to confirm the dashboard-wide selected-colour change (`waitron-39`, about 16:52 CET, 29 November 2026, relayed in `desk/approvals/a1671-appearance-owner-words.md`). The watcher assigned this slice to Lane E at 18:33 CET.

When you edit Appearance, the full-width Save row stays in reach. The desktop preview stays beside the controls while you scroll. On a phone, you see the preview before Logo and can choose Light screens or Dark screens. Dashboard groups use the text colour for their selected option.

## Layout

- [ ] In `apps/dashboard/src/dashboard-app.test.ts`, use the signed-in `/appearance` fixture to measure the real main scroll area at 1440 and 390. At 1440, the held row spans the card’s inner edges and the preview stays at the top while Text size and expanded Advanced scroll. At 390, the preview comes before Logo in the natural reading and focus order and scrolls away. Observe the old geometry fail before editing.
- [ ] In `packages/ui-core/src/components/wt-form-actions.ts`, add a `start` slot for Use Waitron’s look. Keep Cancel and the Save actions in the existing trailing group in `apps/dashboard/src/screens/look-card.ts`. In `wt-form-actions.test.ts`, prove a leading action fills the start of a wide row, wraps above the trailing group at phone width, and counts as content on its own. Keep the shared sticky background, error and focus handling, plus the editor’s quiet Save until changed and its draft actions.
- [ ] In `look-card.ts`, put the preview first in the markup. On wide cards keep it sticky beside the controls through Advanced, with room for eight 44 px swatches in the controls column. Use the same form-width query in `apps/dashboard/src/widgets/theme-preview.ts` to show one panel and the shared segmented picker when narrow. Keep both themed panels mounted and hide the unchosen one. Use `ColorSchemeController` to start on the dashboard’s effective mode, including Follow device. Rename the labels in `apps/dashboard/src/i18n/strings.ts`. In `theme-preview.test.ts`, prove the initial mode and switching by keyboard, and check that switching leaves Save quiet in the editor.

## Selected colours

- [ ] Read selected fill and ink from two inherited properties in `packages/ui/src/components/wt-segmented-control.ts` and in the Calendar and Special day controls’ `packages/venue-service/src/dashboard/segmented-styles.ts`. Set the pair to text and surface on the `dashboard-app.ts` host. Keep the primary defaults and explicit `dark` variant. Apply text and surface to the Light | Dark sample in `theme-preview.ts` using its draft tokens, and to the In use tag in `apps/dashboard/src/screens/themes-card.ts`.
- [ ] Compare computed fill and ink against resolved tokens on the real dashboard Background group in `dashboard-app.test.ts`, Calendar in `packages/venue-service/src/dashboard/opening-hours-screen.test.ts`, and the preview sample and tag in `theme-preview.test.ts` and `themes-card.test.ts`. First see the old primary colours fail. In `apps/till/src/screens/till-hours-screen.test.ts`, pin My hours to primary colours before and after. Rerun the shared default and `dark` cases and the setup emergency-handover case.

## Verification and handoff

- [ ] Rerun changed tests and Look card layout, draft and accessibility cases with `pnpm --filter <package> exec vitest run <file>`. Update the action row, segmented control and Appearance entries in `docs/developers/design-system.md` and record remaining A1671 work in `docs/backlog.md`. Budget 120–170 product lines and 170–240 test lines changed.
- [ ] Picture Appearance beside f1/f10, f2/f3 and f8/f9 in both themes at 1440 and 390. Cover the changed groups in Products, Menus including customer menu Online and Print, Voids and comps, Calendar and Staffing in both themes. Put the pictures in the PR for Lane P, then the owner. Note the Themes toolbar row shown below the heading and the slider’s existing teal.

Slice 2 owns wording, guides, help and Themes table actions. Slice 3 owns swatch sizing and names, invalid colour feedback and slider labels. Start the product build after Claude’s plan read and watcher clearance. Sign each commit with `git commit -s`.
