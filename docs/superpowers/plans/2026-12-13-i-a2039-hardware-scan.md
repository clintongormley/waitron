# A2039 · The till’s Hardware window

## Reuse search

- `rg -n 'NDEFReader|nfc_not_ours|equipment-change' apps/till/src` found `EquipmentNfc` with `requestScan()`, a second reader in `equipment-dialog.ts`, and the existing per-choice writes in `screens/till-device-equipment.ts`. Reuse the reader, QR scanner and existing write and answer paths.
- `rg -n 'formatEquipmentCode|recordType: "text"' apps/dashboard/src/widgets/equipment-nfc-sticker.ts packages/shared/src/equipment-code.ts` found Waitron text tags carrying a hardware kind and an ID. The [OnePlus probe](../../research/2026-10-12-nfc-probe-oneplus-13.md#results) received text and link records while scanning. Without a scan, Android opened its own viewer for text tags and handled links as navigation. Opening the camera stopped NFC polling on that phone. Chrome says “the web page must be visible” for a scan. [Chrome Web NFC](https://developer.chrome.com/docs/capabilities/nfc#security-and-permissions).
- The owner’s 13 December Prepare report is consistent with the separate Android viewer. Record the old tag’s type and the till’s permission and scan state on the phone before settling the NFC change. In particular, check the first use at a new box address, where permission can still need granting.

## Current design and pieces used

- `DESIGN.md`’s “Screens with no approved drawing” uses the Hardware window on main. The [Hardware wording plan](2026-12-07-h-a1761-3-hardware-wording.md) records the 6 December wording and [Handheld payments §2.1](../specs/2026-10-19-a796-handheld-payments-design.md#21-picking-up-a-reader-w100-1332-w102) describes pick-up. Use the owner’s 13 December 14:55 button order. Present a 390 px layout for approval before altering the look, then send Lane P the built light and dark views.
- Keep `equipment-dialog.ts`’s `wt-dialog`, `wt-combobox`, `wt-button`, `wt-form-actions`, takeover confirmation and footer refusal. Follow `device-zones-dialog.ts` for Save and Cancel. Use plain translated “or” between the two available methods. Dashboard sign-in’s horizontal rules belong to its own layout.

## Build and check

1. **Buttons first.** Scan QR code is teal. Scan Cancel and dismiss return to the list. List Cancel and dismiss discard unsaved dropdown picks. Show pending picks over polled values. Preserve claiming a free inherited reader as a choice. On Save, use the existing write and answer for each pending role in order. Ask the existing holder question before writing a held item. Stop on failure or a missing answer, retain unsaved choices, and close after all succeed. Keep QR and NFC pick-up immediate. A successful scan replaces a pending pick for the same role.
2. **Listen from Scan.** Use `EquipmentNfc.requestScan()` from the row press while permission is pending. Show the tap hint once listening. Pause with the QR camera open and resume on return. For delivered Waitron reader text tags outside the permitted choices, reuse the existing refusal with “This Waitron NFC tag is not recognised for this device.” Keep the wrong-kind and unreadable messages. Add the changed words to `i18n/strings.ts` and `strings/pay.ts` in English, Spanish, Catalan and Valencian.
3. **Verify.** Start red in `equipment-dialog.test.ts` for Cancel, a free-default claim, and Save stopping at a failed choice. In `equipment-dialog.nfc.test.ts` prove Scan requests permission, an old reader ID gets the refusal without a write, and a current reader still works. Run both files, their accessibility tests and `till-app.nfc.test.ts`. On Android repeat the current and old text-tag taps with the scan active. Keep open physical checks in `docs/backlog/payments.md`.

One PR. Estimate 135 product lines added and 105 removed, and 145 test lines added and 30 removed.
