import { qrModules } from "@waitron/shared/src/qr.js";
import {
  chooseQrDots,
  dpiValue,
  esc,
  prepareText,
  QR_QUIET_ZONE,
  safeWidthDots,
  withQuietZone,
  wrapText,
  type EscBuilder,
  type EscSetting,
} from "@waitron/printing";
import { formatEquipmentCode, type EquipmentKind } from "@waitron/shared";

export function formatEquipmentLabel(
  printer: EscSetting,
  label: { kind: EquipmentKind; id: string; name: string },
): Uint8Array {
  const b = esc(printer);
  const { columns, widthDots } = b.grid;
  b.init().printArea(widthDots).align("center");
  for (const line of wrapText(prepareText(label.name), Math.floor(columns / 2))) {
    b.line(line, { double: true });
  }
  const code = formatEquipmentCode(label.kind, label.id);
  printLabelQr(b, printer, code);
  for (const line of wrapText(code, columns)) b.line(line);
  return b.feedAndCut().bytes();
}

/** Draws `data` as a QR code as large as the receipt's rule allows, with its blank border. */
export function printLabelQr(b: EscBuilder, printer: EscSetting, data: string): void {
  const matrix = qrModules(data);
  b.qrRaster(withQuietZone(matrix, QR_QUIET_ZONE), {
    moduleSize: chooseQrDots(
      matrix.length,
      dpiValue(printer.resolution),
      safeWidthDots(printer.paperWidth),
    ),
  });
}
