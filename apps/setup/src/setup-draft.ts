import type { ProvisionBody } from "./api/client.js";
import type { DeepPartial } from "./setup-app.js";
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** An omitted field or explicit undefined keeps the existing draft value. */
export function deepMerge(base: unknown, patch: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    out[key] = deepMerge(out[key], value);
  }
  return out;
}

export function sameDraftValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, index) => sameDraftValue(value, b[index]))
    );
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = (value: Record<string, unknown>) =>
    Object.keys(value).filter((key) => value[key] !== undefined);
  const aKeys = keys(a);
  const bKeys = keys(b);
  return (
    aKeys.length === bKeys.length &&
    aKeys.every((key) => Object.hasOwn(b, key) && sameDraftValue(a[key], b[key]))
  );
}

export function switchMode(
  draft: DeepPartial<ProvisionBody>,
  mode: ProvisionBody["mode"] | undefined,
): DeepPartial<ProvisionBody> {
  if (
    mode === undefined ||
    draft.mode === undefined ||
    mode === draft.mode ||
    (mode !== "demo" && draft.mode !== "demo")
  )
    return draft;
  const venue = { ...draft.venue };
  if (draft.mode === "demo" && draft.demoVenueNameSource === "automatic") delete venue.name;
  delete venue.taxId;
  delete venue.legalName;
  delete venue.seriesCode;
  delete venue.fullSeriesCode;
  delete venue.correctiveSeriesCode;
  delete venue.fullCorrectiveSeriesCode;
  delete venue.dayCutover;
  delete venue.invoiceLocales;
  const switched = { ...draft, venue };
  delete switched.demoVenueNameSource;
  delete switched.registeredAddress;
  delete switched.configurationImport;
  delete switched.newTaxpayer;
  delete switched.errorReportsEnabled;
  return switched;
}

/** Only an acceptance can survive edits outside the readiness key. */
export function fiscalTestInputs(
  draft: DeepPartial<ProvisionBody>,
  status: "accepted" | "rejected" | "uncertain" | undefined,
) {
  const venue = draft.venue;
  return {
    mode: draft.mode,
    aeatCert: draft.aeatCert,
    venue:
      status === "accepted"
        ? {
            country: venue?.country,
            taxId: venue?.taxId,
            legalName: venue?.legalName,
            fiscalTerritory: venue?.fiscalTerritory,
          }
        : venue,
  };
}
