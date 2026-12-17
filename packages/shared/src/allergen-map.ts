import type { ProductAllergens } from "./menu-document/allergens.js";

export type AllergenMap = ProductAllergens;

export function allergyClashes(served: AllergenMap | null, avoids: AllergenMap): AllergenMap {
  return Object.fromEntries(
    Object.keys(served ?? {})
      .sort()
      .filter((code) => Object.hasOwn(avoids, code))
      .map((code) => [code, served![code]!]),
  );
}

export function canonicalAllergens(maps: readonly (AllergenMap | null | undefined)[]): AllergenMap {
  const byCode = new Map<string, Set<NonNullable<AllergenMap[string]["kinds"]>[number]>>();
  for (const map of maps) {
    for (const [code, entry] of Object.entries(map ?? {})) {
      const kinds = byCode.get(code) ?? new Set();
      for (const kind of entry.kinds ?? []) kinds.add(kind);
      byCode.set(code, kinds);
    }
  }
  return Object.fromEntries(
    [...byCode]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, kinds]) => [code, kinds.size === 0 ? {} : { kinds: [...kinds].sort() }]),
  );
}
