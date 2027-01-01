/**
 * An ESC/POS command builder for `print_jobs.payload`; the rest of the package treats the payload as
 * opaque. The sequences follow the Epson ESC/POS reference; a physical printer is checked by hand.
 */

import { textGrid, type PaperWidth, type Resolution, type TextGrid } from "./layout.js";
import { assertPictureSize, type MonoRaster } from "./dither.js";
import {
  TEXT_BAND_HEIGHT,
  drawRuleBand,
  drawTextBand,
  textBandHeight,
  type Alignment,
  type TextStyle,
} from "./raster-text.js";

const ESC = 0x1b;
const GS = 0x1d;

/**
 * Blank lines fed before the cut. The cutter sits above the print head: three lines left the Epson
 * TM-T88III's cut on the last printed line (test print, 2026-09-11); five has not been measured on
 * paper yet.
 */
export const FEED_BEFORE_CUT = 5;

const QR_DEFAULT_MODULE_SIZE = 6;

/** The printer setting a job's text is drawn to. */
export interface EscSetting {
  paperWidth: PaperWidth;
  resolution: Resolution;
}

/**
 * Text is never sent as text: each line is drawn to a `GS v 0` image {@link textBandHeight} dots
 * tall and as wide as the setting's dot width, so no printer character table is involved.
 */
export class EscBuilder {
  private readonly parts: number[] = [];
  private alignment: Alignment = "left";
  private drawn = 0;
  /** Undefined for a builder made without a setting, which can send anything but text and rules. */
  readonly grid: TextGrid | undefined;

  constructor(setting?: EscSetting) {
    this.grid =
      setting === undefined ? undefined : textGrid(setting.paperWidth, setting.resolution);
  }

  private push(...bytes: number[]): void {
    for (const b of bytes) this.parts.push(b);
  }

  /** `ESC @`, which also returns the printer's alignment to left, so text lines follow suit. */
  init(): this {
    this.push(ESC, 0x40);
    this.alignment = "left";
    return this;
  }

  /** Draws `s` as one band on the setting's grid; no text draws a blank band. */
  line(s = "", style: TextStyle = {}): this {
    if (this.grid === undefined) {
      throw new Error(
        "esc() was made without a paper width and resolution, so it cannot draw text",
      );
    }
    this.pushRaster(
      Math.ceil(this.grid.widthDots / 8),
      textBandHeight(style),
      drawTextBand(s, this.grid, this.alignment, style),
    );
    return this;
  }

  /** A solid line across the text grid, one band tall: one picture, which reads back as dashes. */
  rule(): this {
    if (this.grid === undefined) {
      throw new Error(
        "esc() was made without a paper width and resolution, so it cannot draw a rule",
      );
    }
    this.pushRaster(Math.ceil(this.grid.widthDots / 8), TEXT_BAND_HEIGHT, drawRuleBand(this.grid));
    return this;
  }

  /**
   * `ESC a n`, which positions images (a QR code) on the printer; text lines are drawn full width, so
   * for them the alignment picks the grid cells their text starts in.
   */
  align(alignment: Alignment): this {
    this.push(ESC, 0x61, { left: 0, center: 1, right: 2 }[alignment]);
    this.alignment = alignment;
    return this;
  }

  /** A 1-bit picture `widthDots` × `heightDots`, `dot(x, y)` true where it prints. */
  raster(widthDots: number, heightDots: number, dot: (x: number, y: number) => boolean): this {
    assertPictureSize("raster", { widthDots, heightDots });
    this.pushRaster(Math.ceil(widthDots / 8), heightDots, packRows(widthDots, heightDots, dot));
    return this;
  }

  /** A picture already packed as {@link MonoRaster} describes, such as `ditherToRaster`'s. */
  bitmap(raster: MonoRaster): this {
    const { widthDots, heightDots, bits } = raster;
    assertPictureSize("bitmap", { widthDots, heightDots });
    const widthBytes = Math.ceil(widthDots / 8);
    if (bits.length !== widthBytes * heightDots) {
      throw new RangeError(
        `bitmap of ${widthDots} × ${heightDots} dots needs ${widthBytes * heightDots} bytes, got ${bits.length}`,
      );
    }
    this.pushRaster(widthBytes, heightDots, bits);
    return this;
  }

  /**
   * `GS v 0 m xL xH yL yH d1…dk`: x is bytes per row, y is dots high, rows are packed MSB-first with a
   * set bit printing, and a row's last byte is zero-padded.
   */
  private pushRaster(widthBytes: number, heightDots: number, data: Uint8Array): void {
    if (widthBytes > 0xffff || heightDots > 0xffff) {
      throw new RangeError(
        `GS v 0's 16-bit size fields hold at most ${0xffff} bytes across and ${0xffff} dots down, got ${widthBytes} × ${heightDots}`,
      );
    }
    this.parts.push(
      GS,
      0x76,
      0x30,
      0x00,
      widthBytes & 0xff,
      (widthBytes >> 8) & 0xff,
      heightDots & 0xff,
      (heightDots >> 8) & 0xff,
    );
    for (const b of data) this.parts.push(b);
    this.drawn++;
  }

  /** `GS L nL nH` followed by `GS W nL nH`, in dots. */
  printArea(widthDots: number): this {
    this.push(GS, 0x4c, 0x00, 0x00);
    this.push(GS, 0x57, widthDots & 0xff, (widthDots >> 8) & 0xff);
    return this;
  }

  /** `ESC d n`. */
  feed(n = 1): this {
    this.push(ESC, 0x64, n & 0xff);
    return this;
  }

  /** Cut wherever the paper is: a ticket ends with {@link feedAndCut} instead. */
  cut(mode: "full" | "partial" = "full"): this {
    this.push(GS, 0x56, mode === "partial" ? 1 : 0);
    return this;
  }

  feedAndCut(mode: "full" | "partial" = "full"): this {
    return this.feed(FEED_BEFORE_CUT).cut(mode);
  }

  /** Pulse the cash drawer: `ESC p 0 25 250` — connector pin 2, 50ms on, 500ms off (units of 2ms). */
  kick(): this {
    this.push(ESC, 0x70, 0x00, 0x19, 0xfa);
    return this;
  }

  /**
   * Packs an already-computed square module matrix (`true` = dark) into a `GS v 0` raster image; the
   * caller does the QR encoding.
   */
  qrRaster(modules: boolean[][], opts: { moduleSize?: number } = {}): this {
    const { moduleSize = QR_DEFAULT_MODULE_SIZE } = opts;
    if (!Number.isInteger(moduleSize) || moduleSize < 1) {
      throw new RangeError(`qrRaster moduleSize must be an integer >= 1, got ${moduleSize}`);
    }
    const side = modules.length;
    if (side === 0 || modules.some((row) => row.length !== side)) {
      throw new RangeError(
        `qrRaster modules must be a non-empty square matrix (every row length === row count ${side})`,
      );
    }
    const pixelSide = side * moduleSize;
    this.pushRaster(
      Math.ceil(pixelSide / 8),
      pixelSide,
      packRows(
        pixelSide,
        pixelSide,
        (x, y) => modules[Math.floor(y / moduleSize)]![Math.floor(x / moduleSize)]!,
      ),
    );
    return this;
  }

  bytes(): Uint8Array {
    return Uint8Array.from(this.parts);
  }

  /** The `GS v 0` pictures sent so far: each `line`, `rule`, `raster`, `bitmap` and `qrRaster` is one. */
  get pictures(): number {
    return this.drawn;
  }
}

/** Rows of `dot`, MSB first, each padded with zero bits to a whole byte. */
function packRows(
  widthDots: number,
  heightDots: number,
  dot: (x: number, y: number) => boolean,
): Uint8Array {
  const stride = Math.ceil(widthDots / 8);
  const data = new Uint8Array(stride * heightDots);
  for (let y = 0; y < heightDots; y++) {
    for (let x = 0; x < widthDots; x++) {
      if (dot(x, y)) data[y * stride + (x >> 3)]! |= 0x80 >> (x & 7);
    }
  }
  return data;
}

/** Without a setting the builder sends everything but text: a drawer pulse needs no paper width. */
export function esc(setting: EscSetting): EscBuilder & { readonly grid: TextGrid };
export function esc(): EscBuilder;
export function esc(setting?: EscSetting): EscBuilder {
  return new EscBuilder(setting);
}
