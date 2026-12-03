import QRCode, { type QRCodeSegment } from "qrcode";
import { QR_QUIET_ZONE } from "./qr-quiet-zone.js";

/** Dark modules are true. Receipt codes use level M (Orden HAC/1177/2024 art. 21.1). */
export function qrModules(
  text: string | Uint8Array,
  options: { version?: number; errorCorrectionLevel?: "L" | "M" | "Q" | "H" } = {},
): boolean[][] {
  const { version, errorCorrectionLevel = "M" } = options;
  const data: string | QRCodeSegment[] =
    typeof text === "string" ? text : [{ mode: "byte", data: text }];
  const { modules } = QRCode.create(data, { version, errorCorrectionLevel });
  return Array.from({ length: modules.size }, (_, row) =>
    Array.from({ length: modules.size }, (_, column) => modules.get(row, column) === 1),
  );
}

export function qrSvg(text: string): string {
  if (text === "") return "";
  const modules = qrModules(text);
  const side = modules.length + 2 * QR_QUIET_ZONE;
  const path = modules
    .flatMap((row, y) =>
      row.map((dark, x) => (dark ? `M${x + QR_QUIET_ZONE} ${y + QR_QUIET_ZONE}h1v1h-1z` : "")),
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="white"/><path d="${path}" fill="black"/></svg>`;
}

export function qrPngDataUrl(text: string, width: number): Promise<string> {
  return QRCode.toDataURL(text, { width, margin: QR_QUIET_ZONE, errorCorrectionLevel: "M" });
}
