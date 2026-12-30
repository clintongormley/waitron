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

/** The 1 to 6 capitals or digits all four codes share in front of their defaults; `""` for any other set. */
export function prefixOf(codes: SeriesCodes): string {
  const prefix = /^([A-Z0-9]{1,6})-S$/.exec(codes.seriesCode)?.[1] ?? "";
  const expected = seriesCodesFor(prefix);
  return codes.fullSeriesCode === expected.fullSeriesCode &&
    codes.correctiveSeriesCode === expected.correctiveSeriesCode &&
    codes.fullCorrectiveSeriesCode === expected.fullCorrectiveSeriesCode
    ? prefix
    : "";
}
