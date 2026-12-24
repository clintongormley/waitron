export type PrintedDocument = "receipt" | "invoice";
type PrinterPreference = PrintedDocument | "drawer";
const prefix = "waitron-dashboard-document-printer:";
const session: Partial<Record<PrinterPreference, string>> = {};

export function readDocumentPrinter(document: PrinterPreference): string | null {
  try {
    return session[document] ?? (window.localStorage.getItem(`${prefix}${document}`) || null);
  } catch {
    return session[document] ?? null;
  }
}

export function rememberDocumentPrinter(document: PrinterPreference, printerId: string): void {
  if (document === "drawer" && printerId === "none") return;
  try {
    window.localStorage.setItem(`${prefix}${document}`, printerId);
    delete session[document];
  } catch {
    session[document] = printerId;
  }
}

export function readRefundDrawer(drawers: readonly { id: string; name: string }[]) {
  const remembered = readDocumentPrinter("drawer");
  return drawers.some(({ id }) => id === remembered) ? remembered : null;
}
