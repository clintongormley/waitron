import { AppError } from "@waitron/shared";
import { rasterCrop, validateFraming, type ImageFraming } from "./framing.js";
import { DECODE_OPTIONS, loadSharp } from "./load-sharp.js";
import { STORED_LONG_EDGE, STORED_WEBP_QUALITY } from "./prepare.js";
import "./errors.js";

const PREVIEW_ENLARGE_TO_WIDTH = 600;

export type RenditionShape = "square" | "till" | "display" | "preview";

export async function renderRendition(
  bytes: Uint8Array,
  shape: RenditionShape,
  framing: ImageFraming,
): Promise<Uint8Array> {
  const frame = validateFraming(framing);
  const sharp = await loadSharp();
  try {
    const metadata = await sharp(bytes, DECODE_OPTIONS).metadata();
    const { width, height } = metadata.autoOrient;
    const ratio = shape === "square" ? 1 : shape === "till" ? 4 / 3 : width / height;
    const crop = rasterCrop(width, height, ratio, frame);
    const enlarge = shape === "preview" && crop.width < PREVIEW_ENLARGE_TO_WIDTH;
    const target = enlarge
      ? {
          width: Math.max(
            1,
            Math.min(PREVIEW_ENLARGE_TO_WIDTH, Math.round(STORED_LONG_EDGE * ratio)),
          ),
          height: Math.min(STORED_LONG_EDGE, Math.round(PREVIEW_ENLARGE_TO_WIDTH / ratio)),
        }
      : shape === "square"
        ? { width: 480, height: 480 }
        : shape === "till"
          ? { width: 1200, height: 900 }
          : {
              width: Math.max(1, Math.round(STORED_LONG_EDGE * Math.min(1, ratio))),
              height: Math.max(1, Math.round(STORED_LONG_EDGE * Math.min(1, 1 / ratio))),
            };
    const output = await sharp(bytes, DECODE_OPTIONS)
      .extract(crop)
      .resize(target.width, target.height, {
        fit: "cover",
        position: "centre",
        withoutEnlargement: !enlarge,
      })
      .webp({ quality: STORED_WEBP_QUALITY })
      .toBuffer();
    return new Uint8Array(output);
  } catch {
    throw new AppError("image.invalid_file", {});
  }
}
