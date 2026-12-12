# A1851 Devices Edit and guide

When you edit a device, the fields follow the selected profile. Help mode links to a Devices
guide while you add a device or match its number.

- **Current design.** Use m6 and [A1851 decision 10 and Part 4][spec], approved on 4 December.
  The same day's m2 and m3 supply the Part 5 Help locations. Use the latest landed m2 layout
  (#5761) and the owner's 6 December wording correction for m3. The older `today/` Edit capture
  and the list frames cover other states. A1849's regrouping (#5247, #5525) and A1848's
  no-sign-in rule (#5192) are on main.
- **Pieces used.** Keep `wt-modal`, `wt-input`, `wt-combobox`, `wt-form-actions` and `wt-button`
  from `packages/ui/src/components/`, and Edit's `FormFeedback` and draft protection. Reuse
  `packages/ui/src/tick-list.ts` with `tick-list-full-size` as in `equipment-profile-picker.ts`,
  the combobox inheritance mark, and the localized profile kind shared with `device-pairing-fields.ts`.
  Use `wt-help-tooltip` with the dialog's help slot and `guideHref`, as in Printers, and the
  existing guide renderer. Design rule change: Devices Edit groups equipment once, shows only
  supported roles, and uses unboxed full-size checkboxes for profiles staff can switch to.

- [ ] **Edit.** First fail browser tests in `devices-screen.search.test.ts` for equipment-free,
  printer-only and drawer/reader-only tills, and a kitchen profile with another kitchen
  profile. Check search against the mounted form. In `devices-screen.save-state.test.ts`, check
  an equipment-free profile's name-only save and a round trip back to it with a hidden stored
  choice. The round trip stays quiet and keeps the choice. Keep supported equipment save and
  refusal tests. Rewrite the equipment expectations in `device-setting-search.test.ts` to
  exercise each capability once. Give fixtures the capabilities their existing assertions rely on.
- [ ] In `devices-screen.ts`, export and reuse `EQUIPMENT_CAPABILITIES` from
  `devices-list-presentation.ts` for Edit and search. Receipt, slip and invoice use `print-receipt`, drawer `open-cash-drawer`, reader
  `integrated-card-payment` plus its permission and read checks. While the profile is unknown,
  offer Name and Device profile. Use m6's bare identity fields with profile name and kind,
  the full-size switch group only for a till, phone or tablet profile with another of
  the same kind, and “Is this till at a prep station?”
  with “No” and the existing station choices and eligibility. Use “Printers and card reader”
  when both show, “Printers” for printer fields without a reader, and “Equipment” for a
  reader or drawer without printers. Clear the bordered group styling and localize the changed
  copy in `strings.ts` and `strings/devices.ts`. Search names the setting “Prep station”.
- [ ] Keep the existing reset on a move to a different profile. For the stored profile, keep
  hidden choices at their stored values in both drafts and the save. The till save requires
  receipt and slip values, drawer and invoice can be omitted, and a hidden reader gets no
  separate write. Map refusals for visible fields inline and for hidden fields to the footer.
- [ ] **Guide.** Start with failing checks in `devices-screen.test.ts` for the two Help links and
  `apps/server/src/guide-content.test.ts` for all four sections in English and Spanish. Add
  `guide/{en,es}/devices.md`, `guide-catalogue.ts` and `i18n/guide-pages.ts` entries. Add badges
  via `devices-screen.ts` and `help-guide.ts`: Add a device links to `#add-a-device` and explains
  when a request appears. The number step links to `#no-matching-number` and explains where the
  number appears. Keep the approved prompt. Cover revisiting a verified request, deleted devices
  and what a profile decides, including prep. Replace the pairing walkthrough in both `table-service.md` files with a link to Add a device.
  Rewrite both `kitchen-service.md` prep-station sections using m6's wording and keep `#device-station`. Remove A1851 from the backlog.
- [ ] Run the changed suites plus `devices-screen.a11y.test.ts`, `device-edit.unsaved.test.ts`,
  `dashboard-app.search-device-settings.test.ts` and `device-setting-search.test.ts` with focused
  Vitest runs. Run the guide links and size guards and both package typechecks. Capture m6 and
  Help at 390 and 1440 px, English and Spanish, light and dark, plus m6 at its original 1280 px.
  Open both rendered guides. Lane P reviews the comparison before the owner's picture decision.

Estimate +190/−75 product and copy lines, +140/−45 test lines, and +60/−25 guide lines in one PR.

**12 December follow-up.** The watcher wrote in Lane D’s `questions.md` at 05:01, “The two
optional points (a Spanish hint 5 px past its field; Help on the number step repeating the prompt)
are yours to fix meanwhile.” The profile-switching hint now wraps within the field width. The
number step’s Help explains when to choose Deny, matching the Devices guide section it links to.

[spec]: ../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-4--the-list-the-edit-dialog-and-delete-frames-m1-m6-m7
