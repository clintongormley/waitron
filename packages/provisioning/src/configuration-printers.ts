export const DEMO_PRINTER_KEY = "WAITRON-DEMO-PRINTER";

type PrinterRow = Record<string, unknown>;

/** A missing value means the column's default, on. */
function printerIsOn({ active }: PrinterRow): boolean {
  return active === undefined || Number(active) === 1;
}

export function isReceiptPrinterRow({ kind = "receipt" }: PrinterRow): boolean {
  return kind === "receipt";
}

/** Office printers lose their print agent in a file, and cloud printers their token. */
export function printerArrivesWorking(row: PrinterRow): boolean {
  const { transport, local_key } = row;
  return (
    printerIsOn(row) &&
    isReceiptPrinterRow(row) &&
    (transport === "usb" || transport === "bluetooth" || transport === "network_tcp") &&
    local_key !== DEMO_PRINTER_KEY
  );
}

/** A Bluetooth printer's pairing stays on the machine it was paired with. */
export function printerNeedsReconnecting(row: PrinterRow): boolean {
  return printerIsOn(row) && (!isReceiptPrinterRow(row) || row.transport === "bluetooth");
}
