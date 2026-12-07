# Call the till's equipment Hardware in English and Spanish

Staff see **Hardware** in **More → This device**, device settings and the contactless sheet on Pay.
The More row opens **This device's hardware** in English and **Hardware de este dispositivo** in
Spanish. The guide, warnings and scan instructions use the same word.

## Current design and shared pieces

- More follows `2026-12-01-floor-menu/floor-menu-two-layers.html` at `#phone` and `#wide` and the
  [two-layer design §1](../specs/2026-12-01-till-floor-menu-two-layers-design.md#1-two-layers-owner),
  approved 1 December. The one-layer `aj` 1 is set aside. Pay follows till redesign §7.1–7.11 and drawings `o`, `q` 1, 2, 4, `r`, `k` 2–4, `ah`,
  `ba`, `bb`, `bc` and `bd` (26 November, DESIGN.md). Device settings and its Hardware window
  use the existing controls on main with the owner’s later wording. The 6 December 23:15 “Both” in the watcher's
  `desk/done/20261206-2248-h-equipo-word.md` supplies the later English and Spanish word.
- Reuse the row and its Help badge in `apps/till/src/widgets/till-shell-menus.ts`, the device settings
  button in `apps/till/src/till-app.ts`, and the dialog, Pay sheet and scan prompts in
  `apps/till/src/widgets/{equipment-dialog,device-sheet,equipment-scanner}.ts`. The current design's
  patterns call for the same shared pieces at every width.

## Exact wording

Edit the English and Spanish values in `apps/till/src/i18n/strings.ts` and the last row in `codes.ts`.

| Message key | English | Spanish |
| --- | --- | --- |
| `equipment.open`, `device_sheet.label` | Hardware | Hardware |
| `equipment.title` | This device's hardware | Hardware de este dispositivo |
| `device_sheet.label_problem` | Hardware: a printer needs attention | Hardware: una impresora necesita atención |
| `device_sheet.caption` | Scan the QR sticker on the hardware · repeat as needed | Apunta al QR del hardware · escanea los que necesites |
| `equipment.nfc_hint` | Tap the NFC sticker on the hardware with your phone. | Acerca el teléfono a la pegatina NFC del hardware. |
| `equipment.nfc_not_ours` | That sticker could not be read as Waitron hardware. | No se ha reconocido como hardware de Waitron. |
| `equipment.scan_hint` | Point the camera at the hardware's label. | Apunta la cámara a la etiqueta del hardware. |
| `equipment.scan_not_ours` | That is not a Waitron hardware label | Esa no es una etiqueta de hardware de Waitron |
| `equipment.scan_not_available` | That hardware is not available to this device. | Este dispositivo no puede usar ese hardware. |
| `device.equipment_held` | Another device has that hardware now. | Otro dispositivo tiene ahora ese hardware. |

## Build and verify

- [ ] First pin the exact bilingual More row, dialog heading and Pay sheet name and printer warning in
  `apps/till/src/widgets/{till-shell.menu-help,equipment-dialog,device-sheet}.test.ts`. See those
  checks fail on Equipment and Equipo. Keep the existing Help badge copy, which names the actual
  printers, reader and drawer. Update pinned text in `equipment-dialog.nfc.test.ts`,
  `equipment-scanner.test.ts` and `apps/till/src/till-app.nfc.test.ts`. Keep the scan assertions.
  Pin the NFC refusal once in the language-choice case; other NFC tests use the catalogue.
- [ ] Change the wording above and update both `apps/server/src/guide/{en,es}/table-service.md` guides
  from their first till equipment reference through Pay. Name the till or dashboard where the
  guides refer to their respective Hardware controls. Keep the `#equipment` anchor, remove the
  obsolete table-service allow-list in `guide-box-word.test.ts`, and remove only the wording task
  from A1761 in `docs/backlog.md`. The change uses the current locale fallback and adds no Catalan
  or Valencian text. Dashboard, hardware behaviour, station collection and payment refresh are separate.
- [ ] Run all edited test files, the Server guide checks and the queue's fiscal and menu guards. Capture
  the More row, device settings, Hardware window and Pay in the running till at 390, 844 × 390
  and 1280 in light and dark, in English and Spanish, for Lane P and the owner. The PR's `Design rule change` hands the POS Hardware name to Lane P
  for the guide to shared pieces and design-system paragraphs that still call it Equipment.

Expect about 22 changed product text lines, 20 guide and backlog lines, and 50–65 test lines.

The watcher cleared this plan with the wording, guide, picture and test changes above on 7 December at 11:59.
