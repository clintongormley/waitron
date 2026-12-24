export const DEMO_PRINTER_KEY = "WAITRON-DEMO-PRINTER";

type PrinterRow = Record<string, unknown>;

/** A missing value means the column's default, on. */
export function printerIsOn({ active }: PrinterRow): boolean {
  return active === undefined || Number(active) === 1;
}

/** Office printers lose their print agent in the transfer, and cloud printers their token. */
export function printerWorksAfterImport({
  kind = "receipt",
  transport,
  local_key,
}: PrinterRow): boolean {
  return (
    kind === "receipt" &&
    (transport === "usb" || transport === "bluetooth" || transport === "network_tcp") &&
    local_key !== DEMO_PRINTER_KEY
  );
}

/** A Bluetooth printer's pairing stays on the machine it was paired with. */
export function printerNeedsReconnecting(row: PrinterRow): boolean {
  return (
    printerIsOn(row) &&
    row.local_key !== DEMO_PRINTER_KEY &&
    (!printerWorksAfterImport(row) || row.transport === "bluetooth")
  );
}
