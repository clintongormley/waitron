import { formatAbsoluteDate } from "@waitron/shared/src/date-time.js";
import { qrModules } from "@waitron/shared/src/qr.js";
import { QR_QUIET_ZONE } from "@waitron/shared/src/qr-quiet-zone.js";
import PDFDocument from "pdfkit";
import { create, type Font } from "fontkit";
import { PACK_WORDS, type PackCoverLocale, type PackLocale } from "./i18n/pack-words.js";
import {
  buildRecoveryPackFile,
  MAX_PACK_PDF,
  PACK_ATTACHMENT,
  RecoveryPackFileError,
  type RecoveryPackFile,
} from "./pack-file.js";
import type { PackPart, RecoveryPackPage } from "./page.js";

export type { PackPart, RecoveryPackPage } from "./page.js";

/** Where a copy is kept. It has no access key or password, so the pack cannot print one. */
export type CopyLocation = { address?: string; bucket: string; region?: string; folder?: string };

export type PackCopies = {
  continuous?: CopyLocation;
  /** Scheduled backups in the owner's off-box storage. */
  scheduled?: CopyLocation;
  /** Scheduled backups in Waitron Cloud. */
  cloud?: true;
  /** Scheduled backups in the box's own folder. */
  boxFolder?: true;
};

export type RenderPackInput = {
  locale: PackCoverLocale;
  timeZone: string;
  loadFonts: () => Promise<{ regular: Uint8Array; mono: Uint8Array }>;
  pack: { venueName: string; madeAt: string; number: number };
  /** In the order their pages are printed. */
  parts: PackPart[];
  file: RecoveryPackFile;
  /** The venue's Cloud start address, `https://<host>/`, drawn as a QR code beside the key's. */
  cloudAddress?: string;
  /** Absent or empty when no copy was set up; `"unreadable"` when the settings could not be read. */
  copies?: PackCopies | "unreadable";
  /** Defaults to {@link MAX_PACK_PDF}. */
  maxBytes?: number;
};

function refuse(what: string): never {
  throw new Error(`Recovery pack refused: ${what}`);
}

const LEFT = 48;
const TOP = 80;
const BOTTOM = 72;
const QR_SIZE = 160;
const GREY = "#555555";
const LINE = "#bbbbbb";
const FILL = "#eeeeee";
/** The text sizes a page is tried at, largest first; a part's secret is always drawn full size. */
const SCALES = [1, 0.9, 0.8, 0.7];
/** Page 1 has no header or footer, so its top and bottom margins are the side ones. */
const COVER_MARGINS = { top: LEFT, bottom: LEFT, left: LEFT, right: LEFT };
const COVER_SCALES = [1, 0.95, 0.9, 0.85, 0.8, 0.7];
/** Page 1's text is never smaller, however small its scale. */
const COVER_SMALLEST = 8;
/** The tallest a name or table cell is drawn; past it, the text is cut and marked. */
const TALLEST_CELL = 96;
const ELLIPSIS = "\u2026";

/**
 * The page each printed part is on: the master key's page is page 1, then one page per included or
 * failed part.
 */
export function packPageNumbers(parts: readonly PackPart[]): Map<PackPart, number> {
  const pageOf = new Map<PackPart, number>();
  for (const part of parts)
    if (part.state === "included" || part.state === "failed") pageOf.set(part, pageOf.size + 2);
  return pageOf;
}

/** How the pack prints instants (in `timeZone`). */
export function packDates(locale: PackLocale, timeZone: string) {
  const language = locale === "en" ? "en-GB" : "es-ES";
  let long: Intl.DateTimeFormat;
  let short: Intl.DateTimeFormat;
  let time: Intl.DateTimeFormat;
  try {
    long = new Intl.DateTimeFormat(language, { timeZone, dateStyle: "long" });
    short = new Intl.DateTimeFormat(language, {
      timeZone,
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    time = new Intl.DateTimeFormat(language, { timeZone, timeStyle: "short", hourCycle: "h23" });
  } catch {
    refuse("timeZone");
  }
  return {
    longAt: (instant: string) => long.format(new Date(instant)),
    shortAt: (instant: string) => short.format(new Date(instant)),
    timeAt: (instant: string) => time.format(new Date(instant)),
  };
}

function codePoint(c: string): string {
  return `[U+${c.codePointAt(0)!.toString(16).toUpperCase()}]`;
}

/** Combining, invisible and odd-space characters: a reader would type something else for them. */
const MISREAD = /[\p{M}\p{C}]|(?! )\p{Z}/u;

/** Thrown to abandon a trial drawing that ran onto another sheet. */
const SECOND_SHEET = Symbol("second sheet");

function hostOf(address: string): string {
  const host = URL.canParse(address) ? new URL(address).hostname : "";
  if (host === "" || address !== `https://${host}/`) refuse("cloudAddress");
  return host;
}

async function digestOf(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
  return "sha256-v1:" + Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join("");
}

/** Draws the pack, for a caller with no use for whether its places were printed. */
export async function renderRecoveryPack(input: RenderPackInput): Promise<Uint8Array<ArrayBuffer>> {
  return (await renderPlacedRecoveryPack(input)).pdf;
}

/**
 * Draws the pack: the master key's page, then one A4 page for each part that is included or
 * failed. The attached file is the only embedded file, and the Info key `WaitronRecoveryDigest` is
 * its SHA-256. `placesPrinted` is false when page 1 names no copy: none was set up, the settings
 * could not be read, or a place is too long to print whole or cannot be shown letter for letter.
 */
export async function renderPlacedRecoveryPack(
  input: RenderPackInput,
): Promise<{ pdf: Uint8Array<ArrayBuffer>; placesPrinted: boolean }> {
  const { locale, pack, parts } = input;
  if (!Object.hasOwn(PACK_WORDS, locale)) refuse("locale");
  const { masterKey, masterKeyName } = input.file;
  if (masterKey === null || masterKeyName === null) refuse("masterKey");
  const words = PACK_WORDS[locale];
  const when = packDates(locale === "es" ? "es" : "en", input.timeZone);
  for (const part of parts) {
    if (!Object.hasOwn(words.part, part.kind)) refuse("parts");
    if (part.state === "included" && !part.page) refuse("parts");
    if (part.state === "failed" && !part.failure) refuse("parts");
  }
  const cloudHost = input.cloudAddress === undefined ? undefined : hostOf(input.cloudAddress);
  const fileBytes = buildRecoveryPackFile(input.file);
  const fontBytes = await input.loadFonts();
  const fonts = {
    regular: create(fontBytes.regular as never) as Font,
    mono: create(fontBytes.mono as never) as Font,
  };
  let selected: "regular" | "mono" = "regular";
  const safe = (text: string) =>
    Array.from(text, (c) =>
      fonts[selected].hasGlyphForCodePoint(c.codePointAt(0)!) ? c : codePoint(c),
    ).join("");

  const pageOf = packPageNumbers(parts);
  const pageCount = pageOf.size + 1;

  const layout = {
    size: "A4",
    autoFirstPage: false,
    margins: { top: TOP, bottom: BOTTOM, left: LEFT, right: LEFT },
    font: fontBytes.regular as unknown as string,
  };
  const real = new PDFDocument({
    ...layout,
    lang: locale,
    info: { Title: words.title, WaitronRecoveryDigest: await digestOf(fileBytes) } as never,
  });
  // Each page is drawn here first, to find the largest text size at which it fits on one sheet.
  const scratch = new PDFDocument(layout);
  let trialPages = 0;
  scratch.on("pageAdded", () => {
    if (++trialPages > 1) throw SECOND_SHEET;
  });
  let realPages = 0;
  real.on("pageAdded", () => realPages++);
  for (const document of [real, scratch]) {
    document.registerFont("regular", fontBytes.regular as never);
    document.registerFont("mono", fontBytes.mono as never);
  }
  let pdf = real;
  const face = (mono = false) => {
    selected = mono ? "mono" : "regular";
    pdf.font(selected);
  };
  const limit = input.maxBytes ?? MAX_PACK_PDF;
  const chunks: Uint8Array[] = [];
  let length = 0;
  const result = new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    real.on("data", (data: Uint8Array) => {
      length += data.length;
      if (length > limit) reject(new RecoveryPackFileError("size"));
      else chunks.push(data);
    });
    real.on("end", () => {
      const bytes = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      resolve(bytes);
    });
  });
  // Drawing below can refuse before `result` is returned; a size refusal from output already
  // written must not then go unobserved.
  result.catch(() => undefined);

  const width = () => pdf.page.width - 2 * LEFT;
  let scale = 1;
  let smallest = 0;
  let cut = false;
  /** `text` as drawn, or the most of it that `fits`, ended with a mark. */
  const cutToFit = (text: string, fits: (drawn: string) => boolean) => {
    const whole = safe(text);
    if (fits(whole)) return whole;
    const chars = Array.from(text);
    const cutAt = (n: number) => safe(chars.slice(0, n).join("")) + ELLIPSIS;
    let low = 0;
    let high = 1;
    while (high < chars.length && fits(cutAt(high))) {
      low = high;
      high *= 2;
    }
    high = Math.min(high, chars.length) - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(cutAt(middle))) low = middle;
      else high = middle - 1;
    }
    return cutAt(low);
  };
  /** At the current font size; cutting marks the page to be tried again smaller. */
  const tallest = (text: string, width: number) => {
    // Wrapping only adds lines, so text wider than this many full lines cannot fit; ruling it out
    // by width first keeps the slow wrapped measure to short text.
    const widest = width * (TALLEST_CELL / pdf.currentLineHeight(true) + 1);
    const shown = cutToFit(
      text,
      (t) => pdf.widthOfString(t) <= widest && pdf.heightOfString(t, { width }) <= TALLEST_CELL,
    );
    if (shown !== safe(text)) cut = true;
    return shown;
  };
  const write = (text: string, size = 10, colour = "black", gap = 6, bold = false) => {
    face();
    pdf
      .fillColor(colour)
      .fontSize(Math.max(size * scale, smallest))
      .strokeColor(colour)
      .lineWidth(0.35)
      .text(safe(text), LEFT, pdf.y, {
        width: width(),
        fill: true,
        stroke: bold,
      });
    pdf.y += gap * scale;
  };
  let header: string | undefined;
  const chrome = (n: number) => {
    face();
    const bottom = pdf.page.margins.bottom;
    pdf.page.margins.bottom = 0;
    const right = { width: width(), align: "right" as const, lineBreak: false };
    const footerY = pdf.page.height - 44;
    pdf.fillColor("black").fontSize(9);
    const room = width() - pdf.widthOfString(safe(words.page(pageCount, pageCount))) - 12;
    const day = when.shortAt(pack.madeAt);
    header ??= cutToFit(
      pack.venueName,
      (venue) => pdf.widthOfString(safe(words.header(venue, pack.number, day))) <= room,
    );
    const line = safe(words.header(header, pack.number, day));
    pdf.text(line, LEFT, 40, { lineBreak: false });
    pdf.text(safe(words.page(n, pageCount)), LEFT, 40, right);
    pdf
      .moveTo(LEFT, 56)
      .lineTo(pdf.page.width - LEFT, 56)
      .lineWidth(1)
      .stroke("black");
    pdf.fillColor(GREY).fontSize(8);
    pdf.text(line, LEFT, footerY, { lineBreak: false });
    pdf.text(safe(words.page(n, pageCount)), LEFT, footerY, right);
    pdf
      .moveTo(LEFT, footerY - 8)
      .lineTo(pdf.page.width - LEFT, footerY - 8)
      .lineWidth(0.5)
      .stroke(LINE);
    pdf.page.margins.bottom = bottom;
    pdf.x = LEFT;
    pdf.y = TOP;
  };
  let drawn = 0;
  const coverLayout = { ...layout, margins: COVER_MARGINS };
  /**
   * Draws a page at the largest size at which it fits one sheet with nothing cut; else smallest.
   * False, with nothing drawn, when it fits at none.
   */
  const drawIfFits = (draw: () => void, chromed: boolean) => {
    const page = chromed ? layout : coverLayout;
    const scales = chromed ? SCALES : COVER_SCALES;
    smallest = chromed ? 0 : COVER_SMALLEST;
    const fitting = scales.find((size, index) => {
      pdf = scratch;
      scale = size;
      cut = false;
      trialPages = 0;
      try {
        scratch.addPage(page);
        if (chromed) chrome(drawn + 1);
        draw();
      } catch (error) {
        if (error !== SECOND_SHEET) throw error;
        return false;
      } finally {
        pdf = real;
      }
      return !cut || index === scales.length - 1;
    });
    if (fitting === undefined) return false;
    scale = fitting;
    pdf.addPage(page);
    drawn++;
    if (chromed) chrome(drawn);
    draw();
    return true;
  };
  const table = (
    columns: number[],
    rows: string[][],
    options: { head?: boolean; mono?: (row: number, column: number) => boolean } = {},
  ) => {
    pdf.fontSize(9.5 * scale);
    const total = width();
    rows.forEach((cells, index) => {
      const head = options.head === true && index === 0;
      const widths = cells.map((_, i) =>
        i === cells.length - 1
          ? total - columns.slice(0, i).reduce((a, b) => a + b, 0) - 16 * i
          : columns[i]!,
      );
      const shown = cells.map((cell, i) => {
        face(options.mono?.(index, i));
        return tallest(cell, widths[i]! - 12);
      });
      const height =
        Math.max(
          ...shown.map((cell, i) => {
            face(options.mono?.(index, i));
            return pdf.heightOfString(cell, { width: widths[i]! - 12 });
          }),
        ) +
        14 * scale;
      const y = pdf.y;
      if (head) pdf.rect(LEFT, y, total, height).fill(FILL);
      let x = LEFT;
      shown.forEach((cell, i) => {
        face(options.mono?.(index, i));
        pdf
          .fillColor(head ? "black" : i === 0 ? GREY : "black")
          .strokeColor("black")
          .lineWidth(0.35);
        pdf.text(cell, x + 6, y + 7 * scale, { width: widths[i]! - 12, fill: true, stroke: head });
        x += widths[i]! + 16;
      });
      pdf
        .moveTo(LEFT, y + height)
        .lineTo(LEFT + total, y + height)
        .lineWidth(0.5)
        .stroke(LINE);
      pdf.y = y + height;
    });
    pdf.y += 12 * scale;
    face();
  };
  const qr = (text: string, x: number, y: number, size: number) => {
    const modules = qrModules(text);
    const cell = size / (modules.length + 2 * QR_QUIET_ZONE);
    pdf.save();
    modules.forEach((row, r) =>
      row.forEach((dark, c) => {
        if (dark)
          pdf.rect(x + (c + QR_QUIET_ZONE) * cell, y + (r + QR_QUIET_ZONE) * cell, cell, cell);
      }),
    );
    pdf.fill("black");
    pdf.restore();
    pdf.rect(x, y, size, size).lineWidth(0.5).stroke(LINE);
  };
  const secret = (value: NonNullable<RecoveryPackPage["secret"]>, size = QR_SIZE) => {
    face();
    const top = pdf.y;
    const textWidth = width() - 24 - size - 16;
    pdf
      .fillColor(GREY)
      .fontSize(8)
      .text(safe(value.label), LEFT + 12, top + 12, { width: textWidth });
    pdf.y += 4;
    face(true);
    pdf
      .fillColor("black")
      .fontSize(10)
      .text(safe(value.text), LEFT + 12, pdf.y, {
        width: textWidth,
        lineGap: 3,
      });
    face();
    qr(value.text, LEFT + width() - 12 - size, top + 12, size);
    const bottom = Math.max(pdf.y, top + 12 + size) + 12;
    pdf
      .rect(LEFT, top, width(), bottom - top)
      .lineWidth(1.2)
      .stroke("black");
    pdf.y = bottom + 16;
  };
  const recovery = words.recovery;
  const copies = input.copies === "unreadable" ? {} : (input.copies ?? {});
  const rows = (["continuous", "scheduled", "cloud", "boxFolder"] as const).filter(
    (kind) => copies[kind] !== undefined,
  );
  const unprintable = rows.some((kind) => {
    const at = copies[kind];
    return (
      typeof at === "object" &&
      Array.from(`${at.address ?? ""}${at.bucket}${at.region ?? ""}${at.folder ?? ""}`).some(
        (c) => MISREAD.test(c) || !fonts.mono.hasGlyphForCodePoint(c.codePointAt(0)!),
      )
    );
  });
  let placesPrinted = rows.length > 0 && !unprintable;
  /** A stored value, whole, starting `indent` into its first line. */
  const typed = (value: string, x: number, width: number, indent: number) => {
    face(true);
    const chars = Array.from(value);
    let start = 0;
    let left = indent;
    while (start < chars.length) {
      const room = width - left;
      // The equal-width face has no kerning, so a line is as wide as its characters together.
      let used = pdf.widthOfString(chars[start]!);
      let most = start + 1;
      while (most < chars.length && (used += pdf.widthOfString(chars[most]!)) <= room) most++;
      // A hyphen or space where a line breaks would not read as part of the value.
      let end = most;
      while (
        end > start &&
        end < chars.length &&
        (/[- ]/.test(chars[end - 1]!) || chars[end] === " ")
      )
        end--;
      if (end === start) end = most;
      pdf.text(chars.slice(start, end).join(""), x + left, pdf.y, { width: room + 1 });
      start = end;
      left = 0;
    }
    face();
  };
  /** Nothing here is cut: what does not fit runs onto a second sheet, which `drawIfFits` refuses. */
  const place = (kind: (typeof rows)[number]) => {
    const { label, say } = recovery[kind];
    const pad = 7 * scale;
    const top = pdf.y + pad;
    const x = LEFT + 146;
    const cell = LEFT + width() - 6 - x;
    face();
    pdf.fontSize(Math.max(9.5 * scale, smallest)).fillColor(GREY);
    pdf.text(safe(label), LEFT + 6, top, { width: 130 });
    const labelBottom = pdf.y;
    pdf.fillColor("black").text(safe(say), x, top, { width: cell });
    const at = copies[kind];
    if (typeof at === "object") {
      const { fields } = recovery;
      const line = (name: string) => {
        const y = pdf.y + scale;
        pdf.text(`${name}: `, x, y, { width: cell });
        pdf.y = y;
        return pdf.widthOfString(`${name}: `);
      };
      if (at.address) typed(at.address, x, cell, line(fields.address));
      else typed("Amazon S3", x, cell, line(fields.storage));
      for (const field of ["bucket", "region", "folder"] as const) {
        const value = at[field];
        if (value) typed(value, x, cell, line(fields[field]));
      }
    }
    const bottom = Math.max(labelBottom, pdf.y) + pad;
    pdf
      .moveTo(LEFT, bottom)
      .lineTo(LEFT + width(), bottom)
      .lineWidth(0.5)
      .stroke(LINE);
    pdf.y = bottom;
  };
  const drawCover = () => {
    face();
    pdf.fontSize(13 * scale);
    write(words.heading(tallest(pack.venueName, width())), 13, "black", 12, true);
    const top = pdf.y;
    pdf
      .fillColor(GREY)
      .fontSize(9)
      .text(safe(words.masterKeyLabel(masterKeyName)), LEFT + 12, top + 12, {
        width: width() - 24,
      });
    face(true);
    pdf
      .fillColor("black")
      .fontSize(14)
      .text(masterKey, LEFT + 12, pdf.y + 4, { width: width() - 24 });
    face();
    const bottom = pdf.y + 12;
    pdf
      .rect(LEFT, top, width(), bottom - top)
      .lineWidth(1.2)
      .stroke("black");
    pdf.y = bottom + 16;
    const qrTop = pdf.y;
    let captionsBottom = 0;
    const captioned = (text: string, caption: string, x: number) => {
      qr(text, x, qrTop, QR_SIZE);
      pdf
        .fillColor("black")
        .fontSize(10)
        .text(safe(caption), x, qrTop + QR_SIZE + 6, { width: QR_SIZE, align: "center" });
      captionsBottom = Math.max(captionsBottom, pdf.y);
    };
    captioned(masterKey, words.masterKeyQr, LEFT);
    if (cloudHost !== undefined)
      captioned(input.cloudAddress!, words.cloudQr(cloudHost), LEFT + width() - QR_SIZE);
    pdf.y = captionsBottom + 18 * scale;
    write(recovery.heading, 13, "black", 6, true);
    write(recovery.spare, 10.5, "black", 4);
    if (cloudHost !== undefined) write(recovery.cloudStart, 10.5, "black", 4);
    recovery.steps.forEach((step, index) => write(`${index + 1}. ${step}`, 10.5, "black", 4));
    pdf.y += 10 * scale;
    const day = formatAbsoluteDate(pack.madeAt, locale, input.timeZone);
    write(recovery.places(day), 13, "black", 4, true);
    if (!placesPrinted) {
      const why =
        input.copies === "unreadable"
          ? "unreadable"
          : rows.length === 0
            ? "none"
            : unprintable
              ? "unprintable"
              : "tooLong";
      write(recovery[why], 10.5, "black", 0);
      return;
    }
    if (rows.every((kind) => kind === "boxFolder")) write(recovery.boxFolderOnly, 10.5, "black", 2);
    rows.forEach(place);
  };
  if (!drawIfFits(drawCover, false)) {
    placesPrinted = false;
    if (!drawIfFits(drawCover, false)) refuse("overflow");
  }

  for (const [part] of pageOf) {
    const fits = drawIfFits(() => {
      if (part.state === "failed") {
        write(words.failedTitle(words.part[part.kind]), 18, "black", 10, true);
        write(part.failure!.what, 11);
        write(part.failure!.todo, 11, "black", 12);
        return;
      }
      const page = part.page!;
      write(page.title, 18, "black", 8, true);
      if (page.intro) write(page.intro, 10, "black", 12);
      if (page.address) secret(page.address, 96);
      if (page.secret) secret(page.secret);
      if (page.rows.length > 0)
        table(
          [180],
          page.rows.map((row) => [row.label, row.value]),
          { mono: (row, column) => column === 1 && page.rows[row]!.mono === true },
        );
      for (const note of page.notes) write(note, 10, "black", 3);
    }, true);
    if (!fits) refuse("overflow");
  }
  if (realPages !== pageCount) refuse("overflow");
  pdf.file(fileBytes.buffer, { name: PACK_ATTACHMENT, type: "application/json" });
  pdf.end();
  return { pdf: await result, placesPrinted };
}
