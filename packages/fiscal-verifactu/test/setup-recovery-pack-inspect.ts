import { expect } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import type { RecoveryDocument } from "../src/recovery-document.js";

export const setupPackDocument: RecoveryDocument = {
  kind: "waitron-recovery-document",
  version: 1,
  scope: { taxpayerNif: "B12345674", softwareId: "W1", environment: "production" },
  taxpayerName: "Olivo Restauración SL",
  venueName: "Olivo Centro",
  createdAt: "2026-10-17T12:30:00.000Z",
  nodeKey: { nodeId: "node-1", name: "Caja principal" },
};

/** Checks a setup recovery pack drawn for {@link setupPackDocument}. */
export async function inspectSetupRecoveryPack(bytes: Uint8Array, locale: "en" | "es") {
  const embedded = new Set(
    Array.from(
      Buffer.from(bytes)
        .toString("latin1")
        .matchAll(/\/BaseFont\s*\/[A-Z]{6}\+([\w-]+)/g),
      (match) => match[1],
    ),
  );
  expect([...embedded].sort(), "embedded fonts").toEqual([
    "NotoSans-Regular",
    "NotoSansMono-Regular",
  ]);
  const task = getDocument({
    data: bytes.slice(),
    useSystemFonts: false,
    disableFontFace: true,
    useWorkerFetch: false,
    useWasm: false,
  });
  try {
    const pdf = await task.promise;
    expect(pdf.numPages).toBe(1);
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++)
      pages.push(
        (await (await pdf.getPage(n)).getTextContent()).items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ")
          .replace(/\s+/g, " "),
      );
    const [keyPage] = pages as [string];
    expect(keyPage.trim()).toBe(
      locale === "en"
        ? "Waitron recovery pack · Olivo Centro Master key · 2026-11-23 · QZJV 88DP 74BA YPVB RRM5 XFV2 WPQY B5M5 Master key If the box has failed or is lost If you have a spare box, scan the QR code on it instead of following these steps. 1. Install Waitron on a new box and open its setup page. 2. Accept your browser's warning and choose Join or recover. 3. Open one of your copies. If there is a continuous copy, try it first. 4. When it asks for the master key, type the key above or scan its code. 5. Choose Review backup, check it, then choose Restore backup. Where your copies were on 17 Oct 2026 No copies were set up when this pack was made. Once they are, print a new pack from Backups."
        : "Paquete de recuperación de Waitron · Olivo Centro Clave maestra · 2026-11-23 · QZJV 88DP 74BA YPVB RRM5 XFV2 WPQY B5M5 Clave maestra Si el servidor ha fallado o se ha perdido Si tienes un servidor de reserva, escanea su código QR en lugar de seguir estos pasos. 1. Instala Waitron en un servidor nuevo y abre su página de instalación. 2. Acepta el aviso del navegador y elige Unirse o recuperar. 3. Abre una de tus copias. Si hay copia continua, prueba primero con ella. 4. Cuando te pida la clave maestra, escribe la de arriba o escanea su código. 5. Elige Revisar copia, compruébala y elige Restaurar la copia. Dónde estaban tus copias el 17 oct 2026 Cuando se hizo este paquete no había copias configuradas. Cuando las haya, imprime un paquete nuevo desde Copias de seguridad.",
    );
    expect(pages.join(" ")).not.toContain("TKR0 K07W");
  } finally {
    await task.destroy();
  }
  const file = await readRecoveryPackPdf(bytes);
  expect(file).not.toHaveProperty("serverKey");
  expect(file).not.toHaveProperty("serverKeyName");
  expect([file.masterKey, file.masterKeyName]).toEqual([
    "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
    "2026-11-23 · QZJV",
  ]);
}
