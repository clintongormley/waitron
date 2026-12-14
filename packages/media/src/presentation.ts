import { inArray } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { AppError, MEDIA_FILENAME } from "@waitron/shared";
import { IMAGE_LIST_COLUMNS } from "./image-page-query.js";
import { mediaImages } from "@waitron/db";
import { validateFraming, type ImageFraming } from "./framing.js";
import { STORED_LONG_EDGE } from "./prepare.js";
import type { RenditionShape } from "./renditions.js";
import "./errors.js";

function renditionVersion(shape: RenditionShape): "v1" | "v2" {
  return shape === "till" ? "v2" : "v1";
}

export function renditionUrl(
  sourceFilename: string,
  shape: RenditionShape,
  framing: ImageFraming,
): string {
  return `/media/renditions/${renditionVersion(shape)}/${sourceFilename}/${shape}/${framing.x}-${framing.y}-${framing.zoom}.webp`;
}
export function parseRendition(
  version: string,
  source: string,
  shape: string,
  frame: string,
): { source: string; shape: RenditionShape; framing: ImageFraming } | null {
  if (shape !== "square" && shape !== "till" && shape !== "display" && shape !== "preview")
    return null;
  if (version !== renditionVersion(shape) || !MEDIA_FILENAME.test(source)) return null;
  const match = /^(0|[1-9]\d*)-(0|[1-9]\d*)-(0|[1-9]\d*)\.webp$/.exec(frame);
  if (!match) return null;
  try {
    const framing = validateFraming({
      x: Number(match[1]),
      y: Number(match[2]),
      zoom: Number(match[3]),
    });
    return { source, shape, framing };
  } catch {
    return null;
  }
}
export function parsePresentationQuery(query: Record<string, string[] | undefined>): string[] {
  if (Object.keys(query).length !== 1 || query.references?.length !== 1)
    throw new AppError("image.invalid_query", {});
  const references = query.references[0]!.split(",");
  if (
    references.length > 100 ||
    new Set(references).size !== references.length ||
    references.some((ref) => !MEDIA_FILENAME.test(ref))
  )
    throw new AppError("image.invalid_query", {});
  return references;
}
async function presentationRows(tx: Transaction, references: string[]) {
  const rows = await tx
    .select(IMAGE_LIST_COLUMNS)
    .from(mediaImages)
    .where(inArray(mediaImages.filename, references));
  return rows.map((row) => ({
    row,
    presentation: {
      id: row.id,
      revision: row.revision,
      source: `/media/${row.sourceFilename}`,
      square: renditionUrl(row.sourceFilename, "square", row.framing),
      till: renditionUrl(row.sourceFilename, "till", row.framing),
      display: renditionUrl(row.sourceFilename, "display", row.framing),
    },
  }));
}
export async function readPresentations(tx: Transaction, references: string[]) {
  const found = await presentationRows(tx, references);
  return Object.fromEntries(found.map(({ row, presentation }) => [row.filename, presentation]));
}
export async function readPresentationsWithPreview(tx: Transaction, references: string[]) {
  const found = await presentationRows(tx, references);
  return Object.fromEntries(
    found.map(({ row, presentation }) => [
      row.filename,
      {
        ...presentation,
        preview: renditionUrl(row.sourceFilename, "preview", row.framing),
        storedWidth: Math.round(
          row.width * Math.min(1, STORED_LONG_EDGE / Math.max(row.width, row.height)),
        ),
      },
    ]),
  );
}
