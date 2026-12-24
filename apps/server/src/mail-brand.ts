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
  const content = await sharp(framed)
    .resize(224, 36, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "white" })
    .png()
    .toBuffer();
  return { content, contentType: "image/png", cid: "logo@waitron" };
}
