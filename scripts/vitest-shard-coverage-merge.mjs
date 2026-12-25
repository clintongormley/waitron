/**
 * An untested copy can give a statement or branch different positions from the loaded
 * copy. Merging both can count an extra miss. Keep one untested copy only if no shard
 * recorded a hit for the file. See docs/developers/ci-and-gates.md.
 */
import v8 from "@vitest/coverage-v8";

function asData(map) {
  return typeof map.toJSON === "function" ? map.toJSON() : map;
}

function wasLoaded(file) {
  const counts = [
    ...Object.values(file.s),
    ...Object.values(file.f),
    ...Object.values(file.b).flat(),
  ];
  return counts.some((count) => count > 0);
}

/**
 * The coverage entries to merge: for each file, every shard's entry that has a count above zero,
 * or — when no shard has one — the first shard's entry alone.
 */
export function keepLoadedEntries(coverageMaps) {
  const byFile = new Map();
  for (const data of coverageMaps.map(asData)) {
    for (const [path, file] of Object.entries(data)) {
      const entries = byFile.get(path) ?? [];
      entries.push(file);
      byFile.set(path, entries);
    }
  }
  const kept = [];
  for (const [path, entries] of byFile) {
    const loaded = entries.filter(wasLoaded);
    for (const file of loaded.length > 0 ? loaded : entries.slice(0, 1))
      kept.push({ [path]: file });
  }
  return kept;
}

export default {
  ...v8,
  async getProvider() {
    const provider = await v8.getProvider();
    provider.mergeReports = async (coverageMaps) => {
      const coverageMap = provider.createCoverageMap();
      for (const entry of keepLoadedEntries(coverageMaps)) coverageMap.merge(entry);
      await provider.generateReports(coverageMap, true);
    };
    return provider;
  },
};
