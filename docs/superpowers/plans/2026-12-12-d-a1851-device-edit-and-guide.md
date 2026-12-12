# A1851 Devices Edit and guide

When you edit a device, the fields follow the selected profile. You can also open a Devices
guide from Help mode while adding a device or matching its number.

- **Current design.** Use m6 and [A1851 decision 10 and Part 4][spec], approved on 4 December.
  The same day's m2 and m3 supply the two Part 5 Help locations. Use the latest landed m2 layout
  (#5761) and the owner's 6 December wording correction for m3. The older `today/` Edit capture
  and list frames do not govern Edit. The A1849 till and kitchen capability regrouping (#5247,
  #5525) and A1848's no-sign-in rule (#5192) are on main.
- **Pieces used.** Keep `wt-modal`, `wt-input`, `wt-combobox`, `wt-form-actions` and `wt-button`
  from `packages/ui/src/components/`, and Edit's existing `FormFeedback` and draft protection.
  Use `packages/ui/src/tick-list.ts` with `tick-list-full-size` as in
  `widgets/equipment-profile-picker.ts`, the shared combobox inheritance mark, and the localized
  profile kinds that `widgets/device-pairing-fields.ts` uses. Use `wt-help-tooltip` with the
  dialog's help slot and `guideHref`, as in Printers, and the server's existing guide renderer.
  Design rule change: Devices Edit groups equipment once, shows only supported roles, and uses
  unboxed full-size checkboxes for profiles staff can switch to.

- [ ] **Edit.** Start with failing browser assertions in `devices-screen.search.test.ts` for a
  till with no equipment, printer-only and drawer/reader-only tills, and a kitchen profile
  with another kitchen profile available. Check Settings search against the mounted form. In
  `devices-screen.save-state.test.ts`, show a live profile selection updating the fields and a
  name-only save preserving a hidden stored choice. Keep the existing supported equipment
  save and refusal assertions. Give fixtures the capabilities needed to exercise their fields.
- [ ] In `devices-screen.ts`, share the role map already in `devices-list-presentation.ts` with
  Edit and Settings search. Receipt, slip and invoice use `print-receipt`, drawer uses
  `open-cash-drawer`, reader uses `integrated-card-payment` plus its existing permission/read
  checks. Unknown profiles offer Name and Device profile while the manager chooses a profile
  or the read finishes. Use m6's bare identity fields, one equipment section when any role
  shows, full-size switch choices only where staff can sign in, and “Is this till at a prep
  station?” with “No” and the existing station choices. Localize in `strings.ts` and
  `strings/devices.ts`. Preserve the existing profile-switch reset. The server requires
  receipt and slip values on a till save, so an unchanged profile sends stored values for
  hidden roles. Keep hidden fields out of inline refusal focus and independent reader edits.
- [ ] **Guide.** Start with failing checks in `devices-screen.test.ts` for both Help links and
  `apps/server/src/guide-content.test.ts` for the four sections in English and Spanish. Add
  `guide/{en,es}/devices.md`, register it in `guide-catalogue.ts` and `i18n/guide-pages.ts`,
  and link Add a device and the number step from `devices-screen.ts` and `help-guide.ts`.
  Document adding, no matching number, a deleted device and what a profile decides. Update
  both `kitchen-service.md` guides to use the new prep station label. Remove the finished
  A1851 backlog entry when both cuts are complete. Pairing, role permissions and the device
  save API keep their existing contracts.
- [ ] Run the changed Dashboard suites with `pnpm --filter @waitron/dashboard exec vitest run`
  and Server's `guide-content.test.ts` and `i18n/guide-pages.test.ts` with its equivalent.
  Run `scripts/guide-links.test.ts`, the size guard and both package typechecks. Compare m6
  and Help at 390 and 1440 px, English and Spanish, light and dark. Open both rendered
  guides and record differences from the frames for Lane P and the owner's picture decision.

Estimate +180/−65 product and copy lines, +95/−25 test lines, and +60 guide lines in one PR.

[spec]: ../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-4--the-list-the-edit-dialog-and-delete-frames-m1-m6-m7
