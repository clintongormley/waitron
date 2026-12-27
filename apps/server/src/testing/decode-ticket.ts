import jsQR from "jsqr";
import { expect } from "vitest";
import { readRasterText } from "@waitron/printing";
import { escPosCommands } from "@waitron/printing/src/testing/escpos-commands.js";
import { kitchenTicketWords } from "../i18n/kitchen-ticket.js";
import { previewPrintJob } from "../print-job-preview.js";

/** A full-width kitchen heading when the fixture leaves the clock running. */
export function timedHeading(title: string) {
  const literal = title.padEnd(37).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return expect.stringMatching(new RegExp(`^${literal}\\d\\d:\\d\\d$`));
}

export function movedSlip(
  station: string,
  orderLine: string,
  from: string,
  to: string,
  dishes: string[],
) {
  const words = kitchenTicketWords("es");
  const origin = `${words.fromPlace}${from}`;
  const places = `${origin} · ${words.toPlace.trimEnd()} ${to}`;
  return [
    `*** ${words.moved} ***`,
    timedHeading(`${orderLine} · ${station}`),
    ...(places.length <= 42 ? [places] : [origin, `${words.toPlace}${to}`]),
    ...dishes,
    "",
  ];
}

/** True iff `needle` occurs as a contiguous subsequence of `haystack`; an empty `needle` is present. */
export function bytesInclude(haystack: Uint8Array, needle: Uint8Array): boolean {
  if (needle.length === 0) return true;
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * The lines a payload prints, read back from the images its lines were drawn as, with every command
 * skipped. Asserts the preview decoded the whole payload, so a stop part-way (an unsupported command
 * or byte) fails the calling test instead of hiding the rest of the ticket.
 */
export function printedLines(bytes: Uint8Array | null): string[] {
  if (bytes === null) throw new Error("expected thermal print payload");
  const preview = previewPrintJob(bytes);
  expect(preview.unsupported, "preview stopped at an unsupported command").toBe(false);
  expect(preview.truncated, "preview was truncated").toBe(false);
  return preview.text.split("\n");
}

/** `lines` without its blank lines and dashed rule lines. */
export function withoutRules(lines: string[]): string[] {
  return lines.filter((line) => line !== "" && !/^-+$/.test(line));
}

/** {@link printedLines} as one string, for a search through the whole printed ticket. */
export function decodeTicket(bytes: Uint8Array | null): string {
  return printedLines(bytes).join("\n");
}

/**
 * The names of a payload's commands in order (`ESC p`, `GS v 0`, …), stepping over image and QR
 * data, so a check for a drawer pulse is not fooled by the same bytes inside a picture.
 */
export function commandNames(bytes: Uint8Array | null): string[] {
  if (bytes === null) throw new Error("expected thermal print payload");
  return escPosCommands(bytes).map((command) => command.name);
}

/** True when a payload carries a drawer pulse: `ESC p`, or the real-time `DLE DC4`. */
export function opensDrawer(bytes: Uint8Array | null): boolean {
  return commandNames(bytes).some((name) => name === "ESC p" || name === "DLE DC4");
}

export interface PrintedCommand {
  name: string;
  bytes: Uint8Array;
  /** An image's size, from its `GS v 0` header. */
  widthDots?: number;
  heightDots?: number;
  /** For an image that is a drawn line of text, what it reads as. */
  text?: string;
}

/** A payload's commands with their bytes, each drawn line of text carrying what it reads as. */
export function printedCommands(payload: Uint8Array | null): PrintedCommand[] {
  if (payload === null) throw new Error("expected thermal print payload");
  return escPosCommands(payload).map(({ name, offset, length, widthDots, heightDots }) => {
    const bytes = payload.subarray(offset, offset + length);
    if (widthDots === undefined || heightDots === undefined) return { name, bytes };
    const image = { name, bytes, widthDots, heightDots };
    const text = readRasterText(widthDots, heightDots, bytes.subarray(8));
    return text === undefined ? image : { ...image, text };
  });
}

/** What an image's QR code reads as. */
export function readQr({ bytes, widthDots, heightDots }: PrintedCommand): string | undefined {
  const rgba = new Uint8ClampedArray(widthDots! * heightDots! * 4).fill(255);
  for (let i = 0; i < widthDots! * heightDots!; i++)
    if (bytes[8 + (i >> 3)]! & (0x80 >> (i & 7))) rgba.fill(0, i * 4, i * 4 + 3);
  return jsQR(rgba, widthDots!, heightDots!)?.data;
}
