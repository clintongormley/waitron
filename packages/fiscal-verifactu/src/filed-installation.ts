import { prefixOf } from "@waitron/shared";

export type KeptCodes = readonly { readonly code: string; readonly purpose: string }[];

/**
 * The installation number as records file it: behind the prefix `prefixOf` finds in the codes
 * kept with THAT installation, or alone when it finds none.
 */
export function filedInstallation(sif: {
  readonly numeroInstalacion: string;
  readonly bases: KeptCodes | null;
}): string {
  const codes = new Map(sif.bases?.map(({ code, purpose }) => [purpose, code]));
  const prefix =
    sif.bases?.length === 4
      ? prefixOf({
          seriesCode: codes.get("standard") ?? "",
          fullSeriesCode: codes.get("full") ?? "",
          correctiveSeriesCode: codes.get("corrective") ?? "",
          fullCorrectiveSeriesCode: codes.get("full_corrective") ?? "",
        })
      : "";
  return prefix === "" ? sif.numeroInstalacion : `${prefix}-${sif.numeroInstalacion}`;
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
 * `filedInstallation` of a stored row, for a person to read: the stored number alone when its
 * codes cannot be read. Never for filing, which must not guess a number.
 */
export function filedInstallationOfRow(numeroInstalacion: string, bases: string | null): string {
  return filedInstallation({ numeroInstalacion, bases: keptCodes(bases) });
}

/** `filedInstallation` of an installation not opened yet, whose codes already end in its number. */
export function filedInstallationOfAllocation(allocation: {
  readonly installationIdentity: string;
  readonly series: KeptCodes;
}): string {
  const { installationIdentity: number, series } = allocation;
  return filedInstallation({
    numeroInstalacion: number,
    bases: series.map(({ code, purpose }) => ({
      code: code.slice(0, -`-${number}`.length),
      purpose,
    })),
  });
}
