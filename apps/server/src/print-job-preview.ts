import { gridForWidth, readRasterText } from "@waitron/printing";

export type PrintPreviewBlock =
  | { kind: "text"; text: string; align?: "center" | "right" }
  | { kind: "feed"; lines: number }
  | { kind: "cut" }
  | {
      kind: "image";
      width: number;
      height: number;
      data: string;
      /** What a drawn line of text reads as; absent for any other image and for a table's QR label. */
      text?: string;
      align?: "center" | "right";
    };

export interface PrintJobPreview {
  /**
   * The dots across the job's line, which the dashboard's paper stands for: the width its first drawn
   * line of text was drawn at, every line of a job sharing it; the printer's setting now when no
   * line reads as text. `columns` is that width's grid.
   */
  widthDots: number;
  columns: number;
  text: string;
  blocks: PrintPreviewBlock[];
  omittedGraphics: boolean;
  truncated: boolean;
  unsupported: boolean;
}

/**
 * At 576 dots across, each plain line takes 8 header bytes and 30 rows of 72 bytes.
 * The input limit fits 1,934 such lines. A deep category report can exceed it.
 */
const MAX_INPUT_BYTES = 4_194_304;
/** About 3,000 lines of 42 columns and a newline each (43 characters a line). */
const MAX_OUTPUT_CHARACTERS = 131_072;

/**
 * Decode the commands emitted by printing's EscBuilder. Unknown commands stop the preview:
 * skipping an unknown header could expose its binary body as invented receipt text.
 * Preserve printable command order within the input, text, bitmap, feed and block caps.
 * Only normal raster commands are rendered; drawer pulses have no paper representation.
 * The job's text is read back from the images its lines were drawn as; bytes sent as text are read as
 * ASCII, and a character-table command stops the preview, since no job selects one.
 */
export function previewPrintJob(
  payload: Uint8Array,
  printer: { widthDots: number } = { widthDots: 512 },
): PrintJobPreview {
  let lineWidth: number | undefined;
  const result: PrintJobPreview = {
    widthDots: 0,
    columns: 0,
    text: "",
    blocks: [],
    omittedGraphics: false,
    truncated: false,
    unsupported: false,
  };
  const limit = Math.min(payload.length, MAX_INPUT_BYTES);
  let offset = 0;
  let outputLength = 0;
  let feedLines = 0;
  let align: "center" | "right" | undefined;
  const appendBlock = (block: PrintPreviewBlock): boolean => {
    if (result.blocks.length >= 2048) {
      result.truncated = true;
      return false;
    }
    result.blocks.push(block);
    return true;
  };
  const appendImage = (width: number, height: number, bytes: Uint8Array): boolean => {
    if (width < 1 || height < 1 || width > 2048 || height > 2048) {
      result.omittedGraphics = true;
      return true;
    }
    const text = readRasterText(width, height, bytes);
    if (text !== undefined) {
      if (outputLength + text.length + 1 > MAX_OUTPUT_CHARACTERS) {
        result.truncated = true;
        return false;
      }
      result.text += `${text}\n`;
      outputLength += text.length + 1;
      lineWidth ??= width;
    }
    return appendBlock({
      kind: "image",
      width,
      height,
      data: Buffer.from(bytes).toString("base64"),
      ...(align === undefined ? {} : { align }),
      ...(text === undefined ? {} : { text }),
    });
  };
  const available = (length: number): boolean => {
    if (offset + length <= limit) return true;
    result.truncated = true;
    return false;
  };
  while (offset < limit) {
    const byte = payload[offset];
    if (byte === 0x0a || (byte >= 0x20 && byte <= 0x7e)) {
      if (outputLength === MAX_OUTPUT_CHARACTERS) {
        result.truncated = true;
        break;
      }
      const character = String.fromCharCode(byte);
      const last = result.blocks.at(-1);
      if (last?.kind === "text" && last.align === align) last.text += character;
      else if (
        !appendBlock({ kind: "text", text: character, ...(align === undefined ? {} : { align }) })
      )
        break;
      result.text += character;
      outputLength++;
      offset++;
      continue;
    }
    if (!available(2)) break;
    const command = payload[offset + 1];
    if (byte === 0x1b && command === 0x40) {
      align = undefined;
      offset += 2;
      continue;
    }
    if (byte === 0x1b && command === 0x61) {
      if (!available(3)) break;
      const value = payload[offset + 2];
      if (value !== 0 && value !== 1 && value !== 2) {
        result.unsupported = true;
        break;
      }
      align = value === 1 ? "center" : value === 2 ? "right" : undefined;
      offset += 3;
      continue;
    }
    if (byte === 0x1b && (command === 0x64 || command === 0x70)) {
      const length = command === 0x64 ? 3 : 5;
      if (!available(length)) break;
      if (command === 0x64) {
        const lines = payload[offset + 2];
        if (feedLines + lines > 4096) {
          result.truncated = true;
          break;
        }
        feedLines += lines;
        if (lines > 0 && !appendBlock({ kind: "feed", lines })) break;
      }
      offset += length;
      continue;
    }
    if (byte === 0x1d && (command === 0x4c || command === 0x57)) {
      if (!available(4)) break;
      offset += 4;
      continue;
    }
    if (byte === 0x1d && command === 0x56) {
      if (!available(3)) break;
      if (payload[offset + 2] !== 0 && payload[offset + 2] !== 1) {
        result.unsupported = true;
        break;
      }
      if (!appendBlock({ kind: "cut" })) break;
      offset += 3;
      continue;
    }
    if (byte === 0x1d && command === 0x76) {
      if (!available(8)) break;
      if (payload[offset + 2] !== 0x30 || payload[offset + 3] !== 0) {
        result.unsupported = true;
        break;
      }
      const width = payload[offset + 4] + 256 * payload[offset + 5];
      const height = payload[offset + 6] + 256 * payload[offset + 7];
      const length = 8 + width * height;
      if (!available(length)) break;
      if (!appendImage(width * 8, height, payload.subarray(offset + 8, offset + length))) break;
      offset += length;
      continue;
    }
    result.unsupported = true;
    break;
  }
  if (payload.length > MAX_INPUT_BYTES) result.truncated = true;
  result.widthDots = lineWidth ?? printer.widthDots;
  result.columns = gridForWidth(result.widthDots).columns;
  return result;
}
