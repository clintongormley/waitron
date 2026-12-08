import { type PrinterDetailWords, printerDetailWords } from "./i18n/printer-detail.js";

export type PrinterPaper = "58mm" | "80mm" | "a4" | "letter" | "receipt";
export type PrinterState = "busy" | "switched_off";

const PAPER_WORDS: Record<PrinterPaper, (words: PrinterDetailWords) => string> = {
  "58mm": () => "58 mm",
  "80mm": () => "80 mm",
  a4: () => "A4",
  letter: (words) => words.letter,
  receipt: (words) => words.receipt,
};

const STATE_WORDS: Record<PrinterState, keyof PrinterDetailWords> = {
  busy: "busy",
  switched_off: "switchedOff",
};

/** The muted text after a printer's name in a list: its paper, then its state, joined by " · ". */
export function printerDetail(
  locale: string,
  { paper, state }: { paper?: PrinterPaper; state?: PrinterState },
): string {
  const words = printerDetailWords(locale);
  const parts: string[] = [];
  if (paper !== undefined) parts.push(PAPER_WORDS[paper](words));
  if (state !== undefined) parts.push(words[STATE_WORDS[state]]);
  return parts.join(" · ");
}
