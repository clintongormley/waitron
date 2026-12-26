import { expect, it } from "vitest";
import { SETTING_WIDTHS } from "@waitron/printing";
import { formatEquipmentCode } from "@waitron/shared";
import { formatEquipmentLabel } from "./equipment-label.js";
import { printedCommands, opensDrawer, commandNames, readQr } from "./testing/decode-ticket.js";
const ID = "0b3f6c1e-2a4d-4e8f-9a1b-7c6d5e4f3a2b";
it.each(SETTING_WIDTHS)("keeps the name and QR readable within $widthDots dots", (printer) => {
  const name = "Café Portable With A Long Name";
  const payload = formatEquipmentLabel(printer, { kind: "printer", id: ID, name });
  const commands = printedCommands(payload);
  const bands = commands.filter((c) => c.name === "GS v 0" && c.heightDots === 60);
  expect(bands.length).toBeGreaterThan(0);
  const decoded = bands
    .map((band) => {
      expect(band.widthDots).toBe(printer.widthDots);
      expect(band.text).toBeDefined();
      return band.text!.trim();
    })
    .join(" ");
  expect(decoded).toBe(name);
  const qr = commands.find((c) => c.name === "GS v 0" && c.heightDots! > 60)!;
  expect(qr.widthDots).toBeLessThanOrEqual(printer.widthDots);
  expect(readQr(qr)).toBe(formatEquipmentCode("printer", ID));
  expect(opensDrawer(payload)).toBe(false);
  expect(commandNames(payload).slice(-2)).toEqual(["ESC d", "GS V"]);
});
