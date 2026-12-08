import { printerDetailWords } from "./i18n/printer-detail.js";

export type PrinterPaper = "58mm" | "80mm" | "a4" | "letter" | "receipt";
export type PrinterState = "busy" | "switched_off";

/** The muted text after a printer's name in a list: its paper, then its state, joined by " · ". */
export function printerDetail(
  locale: string,
  { paper, state }: { paper?: PrinterPaper; state?: PrinterState },
): string {
  const words = printerDetailWords(locale);
  const paperWords =
    paper === undefined
      ? undefined
      : {
          "58mm": "58 mm",
          "80mm": "80 mm",
          a4: "A4",
          letter: words.letter,
          receipt: words.receipt,
        }[paper];
  const stateWords =
    state === undefined ? undefined : state === "busy" ? words.busy : words.switchedOff;
  return [paperWords, stateWords].filter((part) => part !== undefined).join(" · ");
}
