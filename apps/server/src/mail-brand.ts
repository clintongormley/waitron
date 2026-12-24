import { readThemeInUse } from "@waitron/layouts";
import type { Transaction } from "@waitron/db";
import type { PrintedReceiptTrim } from "@waitron/shared";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import { readCurrentImage, renderRendition, type ImageFraming } from "@waitron/media";

export async function readThemeLogo(tx: Transaction) {
  const light = (await readThemeInUse(tx))?.choices?.logo?.light;
  return light ? readCurrentImage(tx, light) : null;
}

export interface MailLogo {
  bytes: Uint8Array;
  framing: ImageFraming;
}

export async function readMailLogo(
  tx: Transaction,
  document: ReceiptDocumentInput,
): Promise<MailLogo | null> {
  const name = document.logo && (document.receipt as PrintedReceiptTrim).logo;
  return name ? readCurrentImage(tx, name) : null;
}

export async function mailLogo(source: MailLogo) {
  const framed = await renderRendition(source.bytes, "display", source.framing);
  const { default: sharp } = await import("sharp");
  const image = sharp(framed);
  const { width, height } = await image.metadata();
  const { data: content, info } = await image
    .resize(Math.min(width * 2, 432), Math.min(height * 2, 56), { fit: "inside" })
    .flatten({ background: "white" })
    .extend({ top: 8, bottom: 8, left: 8, right: 8, background: "white" })
    .png()
    .toBuffer({ resolveWithObject: true });
  return {
    attachment: { filename: "logo.png", content, contentType: "image/png", cid: "logo@waitron" },
    size: { width: Math.floor(info.width / 2), height: Math.floor(info.height / 2) },
  };
}
