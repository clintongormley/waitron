# A1851 Equipment and profile links in the wide Devices list

On the wide Devices list you can see which equipment comes from a profile, tell an empty
assignment from an unsupported role, and open the device's profile if you may view it. The
Edit fields (m6) and Devices guide (Part 5) are later cuts.

- **Current design.** Use m1 and Part 4 m1 of the [Devices spec][spec] (owner, 4 Dec, decisions
  9–10). For the phone keep m7 with the later List rows rules in DESIGN.md (7 and 10 Dec).
  Lane D's questions.md at 21:03 on 10 Dec records the owner's “Land, keep printer dots” for
  #5726, which also approved the Devices phone rows. The 7 Dec Tables and their filters rule
  keeps the toolbar at every list size. List the difference from m1 beside the retakes.
- **Pieces used.** Keep `wt-data-table` for the toolbar, state panels, columns and phone rows,
  `widgets/title-row.ts` and `wt-button` for Add, `widgets/row-actions.ts` for ⋮, and
  `widgets/relative-time.ts` and `screens/devices-list-presentation.ts` for time and battery.
  Use `widgets/inherited-mark.ts` for the arrow and note and `i18n/domain.ts` for invoice paper.
  Use a real anchor, styled as DESIGN.md's “An item named inside text” (teal, underlined, normal
  weight, text height). The search `git grep -nE '::part\(.*link|export .*LinkStyles' -- apps/dashboard/src packages/ui/src packages/ui-core/src`
  finds the Device profiles table's local styles. Share its colour and focus styles in
  `widgets/table-text-link.ts` and use them in both tables, keeping the existing larger used-by
  touch target in `device-profiles-list.ts`. Devices supplies its own underline. Describe the
  shared style in the two developer catalogues. Design rule change: none.

- [ ] In `devices-screen.test.ts`, replace both assertions that keep inherited equipment blank
  (“shows each device's resolved…” and “leaves inherited equipment blank…”). Check the same
  printer marked for an inherited value and plain for an override, with the same sort value.
  Check muted localized None for an unassigned supported role and a dash for an unsupported
  till or kitchen profile. While the profile list is still loading or refused, an existing
  printer name stays visible. Extend the reader-permission case so that a hidden reader alone
  cannot produce the note. In `devices-screen.a11y.test.ts`, test the wide profile link's
  encoded address and keyboard activation apart from the row's Edit link, including plain text
  when profile access is missing and the existing retired label. Run these cases before editing.
- [ ] In `devices-list-presentation.ts`, render wide equipment from the existing summaries and
  put each role's capability in one map for the later Edit cut. Receipt, slip and invoice use
  `print-receipt`, drawer `open-cash-drawer`, reader `integrated-card-payment`. Replace the
  kind check. Use a muted dash with an empty sort value for a known unsupported role and
  `noneFor` for a supported role without a resolved name. When the profile is unknown, keep
  resolved names and leave unresolved cells empty. A hardware manager who cannot read the profiles
  sees blank cells where they used to see None. Exercise that case. Use the shared mark for resolved defaults,
  including named equipment that is switched off. Reuse the name for sorting.
- [ ] In `devices-screen.ts`, keep the reader column behind its current permission. Draw the
  translated inherit note when an allowed equipment column has at least one marked assignment.
  Hide it with the table's `phone-rows` attribute. Like Card readers, it explains the whole
  list, including assignments under filters or user-hidden columns. Add its copy in
  `i18n/strings.ts` and `i18n/strings/devices.ts`. Use a wide-only profile cell and the shell's
  existing `canChangeProfiles` check in `dashboard-app.ts`. Link only known, named, live
  profiles. Define the address with `encodePathSegment` in `navigation.ts` and use it in
  Devices, the Device profiles list and editor addresses, Settings search and Printers' profile
  links. Keep the existing phone cell.
- [ ] Run those two suites, `devices-screen.search.test.ts`, and the focused Device profiles and
  Printers link cases with `pnpm --filter @waitron/dashboard exec vitest run <files>`, then typecheck
  Dashboard. Compare 1440 and 390 px, light and dark, English and Spanish, with m1 and m7.
  Show an inherited assignment, an override and an unsupported role in the comparison. Update
  `docs/backlog.md` for the wide list and keep Edit and the guide. Run the normal branch review.

Estimate +110/−45 product and copy lines and +105/−25 test lines.

[spec]: ../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-4--the-list-the-edit-dialog-and-delete-frames-m1-m6-m7
