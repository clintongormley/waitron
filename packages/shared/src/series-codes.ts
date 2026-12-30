export interface SeriesCodes {
  readonly seriesCode: string;
  readonly fullSeriesCode: string;
  readonly correctiveSeriesCode: string;
  readonly fullCorrectiveSeriesCode: string;
}

export const DEFAULT_SERIES_CODES = {
  seriesCode: "S",
  fullSeriesCode: "F",
  correctiveSeriesCode: "SR",
  fullCorrectiveSeriesCode: "FR",
} as const satisfies SeriesCodes;

/** The default codes behind `prefix` and a dash; `""` gives the defaults. Does not check the prefix. */
export function seriesCodesFor(prefix: string): SeriesCodes {
  const before = prefix === "" ? "" : `${prefix}-`;
  return {
    seriesCode: before + DEFAULT_SERIES_CODES.seriesCode,
    fullSeriesCode: before + DEFAULT_SERIES_CODES.fullSeriesCode,
    correctiveSeriesCode: before + DEFAULT_SERIES_CODES.correctiveSeriesCode,
    fullCorrectiveSeriesCode: before + DEFAULT_SERIES_CODES.fullCorrectiveSeriesCode,
  };
}

export type HeldCodes = Partial<SeriesCodes> | undefined;

const allCodes = (held: HeldCodes): SeriesCodes => ({
  seriesCode: held?.seriesCode ?? DEFAULT_SERIES_CODES.seriesCode,
  fullSeriesCode: held?.fullSeriesCode ?? DEFAULT_SERIES_CODES.fullSeriesCode,
  correctiveSeriesCode: held?.correctiveSeriesCode ?? DEFAULT_SERIES_CODES.correctiveSeriesCode,
  fullCorrectiveSeriesCode:
    held?.fullCorrectiveSeriesCode ?? DEFAULT_SERIES_CODES.fullCorrectiveSeriesCode,
});

/** Takes the spaces out and makes capitals, but not of a letter such as "ß", whose capital is
 * made of others. */
export const tidyLetters = (letters: string): string =>
  letters
    .replace(/\s+/g, "")
    .replace(/[a-z\u00e0-\u00f6\u00f8-\u00ff]/g, (letter) => letter.toUpperCase());

/** Why `letters` cannot be what invoice numbers start with, which is 1 to 6 capitals or digits;
 * undefined when they can. */
export function lettersFault(
  letters: string,
): "empty" | "long" | { character: string } | undefined {
  if (letters === "") return "empty";
  const character = /[A-Z0-9]\p{M}+|[^A-Z0-9]\p{M}*/u.exec(letters)?.[0];
  if (character !== undefined) return { character };
  return letters.length > 6 ? "long" : undefined;
}

/** The letters all four codes share in front of their defaults; `""` for any other set. */
export function prefixOf(held: HeldCodes): string {
  const codes = allCodes(held);
  const prefix = codes.seriesCode.replace(/-S$/, "");
  const expected = seriesCodesFor(prefix);
  return lettersFault(prefix) === undefined &&
    codes.seriesCode === expected.seriesCode &&
    codes.fullSeriesCode === expected.fullSeriesCode &&
    codes.correctiveSeriesCode === expected.correctiveSeriesCode &&
    codes.fullCorrectiveSeriesCode === expected.fullCorrectiveSeriesCode
    ? prefix
    : "";
}

/** A venue's codes once the letters are chosen. With none, codes that never had any stay as they
 * are, such as an import's own. */
export function seriesCodesWith(held: HeldCodes, letters: string): SeriesCodes {
  if (letters !== "") return seriesCodesFor(letters);
  return prefixOf(held) === "" ? allCodes(held) : DEFAULT_SERIES_CODES;
}
