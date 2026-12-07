# A1844 links for attached Extra and Option lists

Open an attached Extra or Option list from its row or **Edit** menu action in the product editor.
A new tab opens its editor in Extras or Options. A regular click opens the existing form over the
product. The watcher cleared this approach on 7 December at 09:11 after Claude’s review. The lists
save independently, so the existing list address works from both Products and Menu Structure.
[Owner’s design](../specs/2026-12-04-items-open-as-links-design.md)

- [ ] In `product-editor.test.ts`, check that the row and its Edit action use the same exact list
  address for each kind and leave Ctrl, Cmd and middle clicks to the browser. Check a click with
  slight pointer movement and retain the existing grip, Edit, Remove, disabled and draft checks.
  Run the Chromium cases and see the link assertions fail before changing production code.
- [ ] Move `modifierListPath` from `modifiers-screen.ts` to `navigation.ts` and reuse it in
  `product-editor.ts`. Render the row with `rowActivate` and the Edit action with the existing
  `structureEditLink`. Turn native drag off for both links. Keep opening the nested form on an
  ordinary click and use native link keyboard behavior. Keep the existing disabled Edit control.
- [ ] Rerun the widget and existing Products and Modifiers screen tests. They already cover opening
  in place, focus return and copied list addresses. Check a real new tab and capture pictures in
  the demo. Explain the new-tab destination in the Products guides and design system. Record the
  Back decision in the spec and update `docs/backlog.md`. Expect 20–45 production lines and
  35–75 test lines. Option rows inside a list form, other tables and item mentions follow later.
