import { prefixOf } from "@waitron/shared";

export type KeptCodes = readonly { readonly code: string; readonly purpose: string }[];

/** `number` behind the prefix `prefixOf` finds in `codes`, or alone when it finds none. */
export function behindPrefix(number: string, codes: KeptCodes | null): string {
  if (codes?.length !== 4) return number;
  const byPurpose = new Map(codes.map(({ code, purpose }) => [purpose, code]));
  const prefix = prefixOf({
    seriesCode: byPurpose.get("standard") ?? "",
    fullSeriesCode: byPurpose.get("full") ?? "",
    correctiveSeriesCode: byPurpose.get("corrective") ?? "",
    fullCorrectiveSeriesCode: byPurpose.get("full_corrective") ?? "",
  });
  return prefix === "" ? number : `${prefix}-${number}`;
}

/** The codes in the stored JSON `text`, or null when it is not a list of codes and purposes. */
export function keptCodes(text: unknown): KeptCodes | null {
  if (typeof text !== "string") return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return Array.isArray(value) &&
    value.every((row) => typeof row?.code === "string" && typeof row.purpose === "string")
    ? value
    : null;
}

/**
 * The number a record files for an installation, worked out from the codes kept with THAT
 * installation (`bases`, as stored). Throws when they cannot be read: filing never guesses a number.
 */
export function filedInstallation(sif: {
  readonly numeroInstalacion: string;
  readonly bases: string | null;
}): string {
  const codes = keptCodes(sif.bases);
  if (codes === null && sif.bases !== null) {
    throw new TypeError("kept series codes cannot be read");
  }
  return behindPrefix(sif.numeroInstalacion, codes);
}

/**
 * The same number for a person to read: the stored number alone when the codes cannot be read.
 * Never for filing.
 */
export function filedInstallationOfRow(numeroInstalacion: string, bases: string | null): string {
  return behindPrefix(numeroInstalacion, keptCodes(bases));
}

/** The number an installation not opened yet will file; its codes already end in its number. */
export function filedInstallationOfAllocation(allocation: {
  readonly installationIdentity: string;
  readonly series: KeptCodes;
}): string {
  const { installationIdentity: number, series } = allocation;
  return behindPrefix(
    number,
    series.map(({ code, purpose }) => ({ code: code.slice(0, -`-${number}`.length), purpose })),
  );
}
