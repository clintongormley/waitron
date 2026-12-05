import { QR_QUIET_ZONE } from "@waitron/shared/src/qr-quiet-zone.js";

export { QR_QUIET_ZONE };

/**
 * Text passed to the wrapping helpers must already be through `prepareText`, so one character is one
 * printed column.
 */
export type PaperWidth = "58mm" | "80mm";
export type Resolution = "180dpi" | "203dpi";

const COLUMNS: Readonly<Record<PaperWidth, number>> = { "58mm": 30, "80mm": 42 };

/** A 12-dot character: 42 × 12 = 504 fits the TM-T88III's 512-dot line; 30 × 12 = 360 its 58 mm line. */
export const DOTS_PER_COLUMN = 12;

export function columnsFor(width: PaperWidth): number {
  return COLUMNS[width];
}

/** The width the receipt's QR code must fit (see {@link chooseQrDots}): 360 dots on 58mm, 504 on 80mm. */
export function safeWidthDots(width: PaperWidth): number {
  return COLUMNS[width] * DOTS_PER_COLUMN;
}

/**
 * The dots across one line of each setting, which every text image is drawn to, narrowest first:
 * - 58mm/180dpi 360 and 80mm/180dpi 512: the Epson TM-T88III's specification.
 * - 58mm/203dpi 384: a 384-dot-wide image printed correctly on the owner's NETUM Bluetooth printer
 *   (queue item C106); not a measured printable width.
 * - 80mm/203dpi 576: unmeasured, the common value for 80 mm paper at 203 dpi. C106's photograph of a
 *   512-dot image printed hard left on the owner's 80 mm network NETUM is consistent with it.
 */
export const SETTING_WIDTHS: readonly {
  paperWidth: PaperWidth;
  resolution: Resolution;
  widthDots: number;
}[] = [
  { paperWidth: "58mm", resolution: "180dpi", widthDots: 360 },
  { paperWidth: "58mm", resolution: "203dpi", widthDots: 384 },
  { paperWidth: "80mm", resolution: "180dpi", widthDots: 512 },
  { paperWidth: "80mm", resolution: "203dpi", widthDots: 576 },
];

/** Where text sits in an image: `columns` cells of {@link DOTS_PER_COLUMN} dots from `offsetDots`. */
export interface TextGrid {
  widthDots: number;
  columns: number;
  offsetDots: number;
}

function centred(widthDots: number, columns: number): TextGrid {
  return {
    widthDots,
    columns,
    offsetDots: Math.floor((widthDots - columns * DOTS_PER_COLUMN) / 2),
  };
}

/** The column count is the paper width's whatever the resolution, so no layout depends on it. */
export function textGrid(width: PaperWidth, resolution: Resolution): TextGrid {
  const setting = SETTING_WIDTHS.find(
    (each) => each.paperWidth === width && each.resolution === resolution,
  )!;
  return centred(setting.widthDots, COLUMNS[width]);
}

/** The grid of the setting drawing `widthDots`; for any other width, every whole cell that fits. */
export function gridForWidth(widthDots: number): TextGrid {
  const setting = SETTING_WIDTHS.find((each) => each.widthDots === widthDots);
  if (setting !== undefined) return centred(widthDots, COLUMNS[setting.paperWidth]);
  return centred(widthDots, Math.floor(widthDots / DOTS_PER_COLUMN));
}

export function dpiValue(resolution: Resolution): 180 | 203 {
  return resolution === "203dpi" ? 203 : 180;
}

/**
 * Break `text` into lines of at most `columns` characters. Spaces at the start of `text` are kept as
 * the first line's indent; every later line starts with `indent` spaces. Lines break at spaces, runs
 * of spaces inside a line are kept, spaces at a break are dropped, and a word longer than the room
 * left on a line is split. A no-break space (U+00A0) is not a break, and a split falls at the latest
 * point within the room that is not just before or just after one; where every point within the room
 * is, the split falls at the room. Both indents are capped at `columns - 1` so a line always has room.
 */
export function wrapText(text: string, columns: number, indent = 0): string[] {
  const lead = /^ */.exec(text)![0].length;
  const firstPrefix = " ".repeat(Math.min(lead, columns - 1));
  const nextPrefix = " ".repeat(Math.min(indent, columns - 1));
  const lines: string[] = [];
  let prefix = firstPrefix;
  let line = "";
  const room = (): number => columns - prefix.length;
  const flush = (): void => {
    let end = line.length;
    while (end > 0 && line[end - 1] === " ") end--;
    lines.push(prefix + line.slice(0, end));
    prefix = nextPrefix;
    line = "";
  };
  for (let word of text.slice(lead).split(" ")) {
    if (line !== "") {
      if (line.length + 1 + word.length <= room()) {
        line += " " + word;
        continue;
      }
      flush();
    }
    if (word === "") continue;
    while (word.length > room()) {
      const take = splitPoint(word, room());
      line = word.slice(0, take);
      word = word.slice(take);
      flush();
    }
    line = word;
  }
  if (line !== "" || lines.length === 0) flush();
  return lines;
}

const NO_BREAK_SPACE = "\u00a0";

function splitPoint(word: string, room: number): number {
  for (let at = room; at > 0; at--) {
    if (word[at - 1] !== NO_BREAK_SPACE && word[at] !== NO_BREAK_SPACE) return at;
  }
  return room;
}

/**
 * A label with an amount at the right-hand edge. The label wraps as {@link wrapText} does, with
 * continuation lines indented by `indent`. The amount goes at the end of the label's last line when at
 * least `gap` spaces are left between them; otherwise an empty amount adds nothing, and any other
 * takes a line of its own, right-aligned with its trailing spaces kept, or, when it is wider than the
 * paper, lines of its own wrapped like any other text and right-aligned. No line is longer than
 * `columns`.
 */
export function labelAmountLines(
  label: string,
  amount: string,
  columns: number,
  indent = 0,
  gap = 1,
): string[] {
  const lines = wrapText(label, columns, indent);
  const last = lines[lines.length - 1]!;
  if (last.length + gap + amount.length <= columns) {
    lines[lines.length - 1] = last + " ".repeat(columns - last.length - amount.length) + amount;
    return lines;
  }
  if (amount === "") return lines;
  if (amount.length <= columns) {
    lines.push(amount.padStart(columns));
    return lines;
  }
  for (const part of wrapText(amount, columns)) lines.push(part.padStart(columns));
  return lines;
}

const QR_MAX_MM = 40;

/**
 * Dots per QR square for a code `squares` wide (without its border) on a `dpi` printer, the code
 * fitting `safeWidthDots`. Uses the largest whole-dot scale up to 40 mm, including the blank border
 * when checking the paper width. Falls back to 1 when nothing fits rather than blocking a sale.
 */
export function chooseQrDots(squares: number, dpi: number, safeWidthDots: number): number {
  let best = 1;
  for (let dots = 1; (squares + 2 * QR_QUIET_ZONE) * dots <= safeWidthDots; dots++) {
    const mm = (squares * dots * 25.4) / dpi;
    if (mm > QR_MAX_MM) break;
    best = dots;
  }
  return best;
}

/** A new square matrix with `quiet` light modules added on every side. */
export function withQuietZone(
  modules: readonly (readonly boolean[])[],
  quiet: number,
): boolean[][] {
  const side = modules.length + 2 * quiet;
  const blank = (): boolean[] => new Array<boolean>(side).fill(false);
  const margin = new Array<boolean>(quiet).fill(false);
  return [
    ...Array.from({ length: quiet }, blank),
    ...modules.map((row) => [...margin, ...row, ...margin]),
    ...Array.from({ length: quiet }, blank),
  ];
}
