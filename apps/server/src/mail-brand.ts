import type { Transaction } from "@waitron/db";
import { readThemeInUse } from "@waitron/layouts";
import { readCurrentImage, renderRendition, type ImageFraming } from "@waitron/media";

export interface MailLogo {
  bytes: Uint8Array;
  framing: ImageFraming;
}

export async function readMailLogo(tx: Transaction): Promise<MailLogo | null> {
  const name = (await readThemeInUse(tx))?.choices?.logo?.light;
  return name ? readCurrentImage(tx, name) : null;
}

export async function mailLogo(source: MailLogo) {
  const framed = await renderRendition(source.bytes, "display", source.framing);
  const { default: sharp } = await import("sharp");
  const { data: content, info } = await sharp(framed)
    .resize(432, 56, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "white" })
    .extend({ top: 8, bottom: 8, left: 8, right: 8, background: "white" })
    .png()
    .toBuffer({ resolveWithObject: true });
  return {
    attachment: { filename: "logo.png", content, contentType: "image/png", cid: "logo@waitron" },
    size: { width: Math.floor(info.width / 2), height: Math.floor(info.height / 2) },
  };
}
