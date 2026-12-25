import { foldForSearch } from "./text-search.js";

const WORDS = /[\p{L}\p{N}]+/gu;
const PHONE_PIECE = /^[\d().+-]+$/;
const FEWEST_PHONE_DIGITS = 6;

/** What was typed between two spaces, or several number words in a row, which may be one phone. */
export interface SearchPart {
  /** As typed, for matching a whole order or invoice number or an amount. */
  readonly typed: readonly string[];
  readonly words: readonly string[];
  /** To be looked for first; when nothing holds it, `words` count instead. */
  readonly phone: string | undefined;
}

/** The letters and digits of a text, folded, in its order. */
export function searchWords(text: string): string[] {
  return foldForSearch(text).match(WORDS) ?? [];
}

/** A phone as its digits, without `callingCode`, the venue country's own, after + or 00. */
export function searchPhone(text: string, callingCode: string | undefined): string {
  const digits = text.replace(/\D/g, "");
  const doubleZero = digits.startsWith("00");
  const international = doubleZero ? digits.slice(2) : digits;
  const prefixed = doubleZero || text.includes("+");
  return prefixed && callingCode !== undefined && international.startsWith(callingCode)
    ? international.slice(callingCode.length)
    : international;
}

export function searchQuestion(text: string, callingCode: string | undefined): SearchPart[] {
  const parts: SearchPart[] = [];
  let run: string[] = [];
  const add = (pieces: readonly string[], phone?: string) => {
    const typed = pieces.filter((piece) => searchWords(piece).length > 0);
    if (typed.length > 0) parts.push({ typed, words: typed.flatMap(searchWords), phone });
  };
  const endRun = () => {
    const joined = run.join("");
    const long = joined.replace(/\D/g, "").length >= FEWEST_PHONE_DIGITS;
    add(run, long ? searchPhone(joined, callingCode) : undefined);
    run = [];
  };
  for (const piece of text.split(/\s+/)) {
    const mayBePhone = PHONE_PIECE.test(piece);
    if (!mayBePhone || piece.includes("+")) endRun();
    if (mayBePhone) run.push(piece);
    else add([piece]);
  }
  endRun();
  return parts;
}
