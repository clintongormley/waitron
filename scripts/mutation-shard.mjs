import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, matchesGlob, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Splits a package's mutation targets across N CI shards so each fits its job's time limit.
 *
 * What is mutated comes from the package's own `stryker.config.json` `mutate` list, so a CI shard
 * and a local `pnpm --filter <package> mutation` measure the same files. The unit of a slice is
 * usually a whole file; HEAVY_FILES names the files cut into Stryker `file.ts:startLine-endLine`
 * ranges by `splitRanges`. The whole files are packed by `packages/<package>/mutation-costs.json`
 * where the package has one, and by bytes where it has none. Use `mutation-costs.mjs` for db.
 * Refresh shared, ui and ui-core by the recorded-duration recipes in docs/developers/ci-and-gates.md.
 */

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Per package, the files cut into that many line ranges, each range run in a shard of its own. A
 * file's bytes do not predict its cost: what costs is how many tests cover each mutant. A mutant
 * whose span crosses a range boundary is in neither range, so no shard mutates it and the merged
 * score leaves it out (instrumenter 10.0.0).
 *
 * ui, run 38233718266 (30-minute limit): wt-combobox.ts alone hit the limit at 716 of 780 mutants;
 * wt-data-table.ts in 4 ranges took 4.4, 28.7, 10.3 and 19.5min; wt-dialog.ts alone hit the
 * limit at 325 of 382, 21% of its mutants static and 42 timed out. Run 44021607120 (50-minute
 * limit) cancelled shards 23 and 30; shard 23 held wt-floor-plan-canvas.ts, whose tested mutants'
 * recorded durations sum to about 5,500 s a night (summed, not elapsed), about 2,900 and 2,600 s
 * per half.
 * ui-core: no file split. At 4 shards, timed locally on 2026-10-20 at `--concurrency 2`, shard 1
 * (derive.ts and colour.ts among its 544 mutants) took 643 s and shard 4 (contrast-rules.ts among
 * its 448) 468 s.
 * shared: the grouping file uses dedicated ranges because many of its mutations rerun the large
 * set-menu bills. See the Shared mutation section in docs/developers/ci-and-gates.md.
 *
 * @type {Record<string, Record<string, number>>}
 */
export const HEAVY_FILES = {
  db: {},
  ui: {
    "src/components/wt-combobox.ts": 7,
    "src/components/wt-data-table.ts": 16,
    "src/components/wt-dialog.ts": 6,
    "src/components/wt-floor-map.ts": 2,
    "src/components/wt-floor-plan-canvas.ts": 2,
    "src/components/wt-icon.ts": 7,
    "src/components/wt-row-actions.ts": 3,
    "src/components/wt-step-sheet.ts": 2,
    "src/floor-map-caption.ts": 2,
    "src/icon-button.ts": 2,
    "src/navigation-guard.ts": 2,
    "src/popup-helpers.ts": 2,
  },
  "ui-core": {},
  shared: { "src/set-menu-grouping.ts": 3 },
};

// Match source text so each boundary follows its marker when lines above it move.
const UI_RANGE_START_MARKERS = {
  "src/components/wt-combobox.ts": [
    [1, "  private get filteredOptions("],
    [3, "  private renderRows("],
    [3, "  private triggerLabelledBy("],
  ],
  "src/components/wt-data-table.ts": [
    [4, "  #refreshPhoneRows("],
    [5, "  protected override willUpdate("],
  ],
  "src/components/wt-floor-map.ts": [[0, "  protected override willUpdate("]],
  "src/components/wt-icon.ts": [
    [0, '  "menu-translations":'],
    [0, '  "menu-remove":'],
    [0, '  "menu-cancel-publication":'],
    [0, '  "menu-clock-in":'],
    [0, "registerIcons({\n  ...MENU_ICONS,"],
    [0, 'registerIcons({\n  "column-grip":'],
  ],
  "src/components/wt-row-actions.ts": [
    [0, "  private onToggle("],
    [0, "  override updated("],
  ],
  "src/components/wt-step-sheet.ts": [[0, "  #takeOver("]],
  "src/floor-map-caption.ts": [[0, "export type NameBeside ="]],
  "src/icon-button.ts": [[0, "function forget("]],
  "src/navigation-guard.ts": [[0, "  private read("]],
  "src/popup-helpers.ts": [[0, "export function setPopupPosition("]],
};

/**
 * The files under `packageDir/src` Stryker's `mutate` list selects, as `packageDir`-relative paths,
 * sorted. The patterns apply in order, as in Stryker's `ProjectReader`: a positive pattern adds the
 * files it matches and a `!` pattern removes them, so a later pattern overrides an earlier one.
 */
export function mutateFiles(packageDir, mutatePatterns) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const path = relative(packageDir, full).split(sep).join("/");
        let selected = false;
        for (const pattern of mutatePatterns) {
          const exclude = pattern.startsWith("!");
          if (matchesGlob(path, exclude ? pattern.slice(1) : pattern)) selected = !exclude;
        }
        if (selected) out.push(path);
      }
    }
  };
  walk(join(packageDir, "src"));
  return out.sort();
}

/** `packages/<pkg>` under `root`, and the files its `stryker.config.json` mutates there. */
export function packageSelection(pkg, root = REPO_ROOT) {
  const packageDir = join(root, "packages", pkg);
  const config = JSON.parse(readFileSync(join(packageDir, "stryker.config.json"), "utf8"));
  return { packageDir, paths: mutateFiles(packageDir, config.mutate) };
}

/** The HEAVY_FILES entries `files` does not hold, so a rename cannot silently un-split a file. */
export function missingHeavyFiles(heavy, files) {
  return Object.keys(heavy).filter((path) => !files.includes(path));
}

/**
 * The 1-based `shard` of `total` for package `pkg` under `root`, as `--mutate` entries. Throws
 * on bad input rather than returning an empty list, which would make `stryker run --mutate ""` a
 * confusing no-op.
 */
export function shardFiles(pkg, shard, total, root = REPO_ROOT) {
  const heavy = Object.hasOwn(HEAVY_FILES, pkg) ? HEAVY_FILES[pkg] : undefined;
  if (heavy === undefined)
    throw new Error(
      `unknown package "${pkg}" — expected one of ${Object.keys(HEAVY_FILES).join(", ")}`,
    );
  if (!Number.isInteger(total) || total < 1)
    throw new Error(`totalShards must be a positive integer, got "${total}"`);
  if (!Number.isInteger(shard) || shard < 1 || shard > total)
    throw new Error(`shard must be an integer in 1..${total}, got "${shard}"`);

  const { packageDir, paths } = packageSelection(pkg, root);

  const missing = missingHeavyFiles(heavy, paths);
  if (missing.length > 0)
    throw new Error(
      `HEAVY_FILES names "${missing[0]}" but no such mutate-eligible file exists — renamed or removed?`,
    );

  // Shards 1..ranges.length are the heavy files' ranges, files by path and ranges by line; the
  // other files are packed by weight into the shards after them.
  const ranges = Object.keys(heavy)
    .sort()
    .flatMap((path) => {
      const lines = readFileSync(join(packageDir, path), "utf8").split("\n");
      const markers = pkg === "ui" ? (UI_RANGE_START_MARKERS[path] ?? []) : [];
      const rangeStarts = new Map();
      for (const [range, marker] of markers)
        rangeStarts.set(range, [
          ...(rangeStarts.get(range) ?? []),
          markerLine(path, lines, marker),
        ]);
      return splitRanges(path, lines.length, heavy[path], rangeStarts);
    });
  const costsPath = join(packageDir, "mutation-costs.json");
  const costs = existsSync(costsPath) ? JSON.parse(readFileSync(costsPath, "utf8")) : undefined;
  const others = fileWeights(
    paths
      .filter((path) => !Object.hasOwn(heavy, path))
      .map((path) => ({ path, size: statSync(join(packageDir, path)).size })),
    costs,
    costsPath,
  );
  if (total < ranges.length || (total === ranges.length && others.length > 0))
    throw new Error(
      `${total} shards cannot hold the ${ranges.length} heavy ranges plus the other files — raise the shard count`,
    );

  const shards = [
    ...ranges.map((range) => [range]),
    ...assignShards(others, total - ranges.length),
  ];
  const selected = shards[shard - 1];
  if (selected.length === 0)
    throw new Error(
      `shard ${shard}/${total} selected no files — more shards than the ${ranges.length + others.length} mutate slices?`,
    );
  return selected;
}

/**
 * The 1-based line `marker` starts. A marker may hold newlines, naming one of several identical
 * lines by the lines after it. Throws unless exactly one line matches.
 */
function markerLine(path, lines, marker) {
  const span = marker.split("\n").length;
  const textFrom = (i) => lines.slice(i, i + span).join("\n");
  const found = lines.flatMap((_, i) => (textFrom(i).startsWith(marker) ? [i + 1] : []));
  if (found.length !== 1)
    throw new Error(
      `${path}: range marker ${JSON.stringify(marker)} matches ${found.length === 0 ? "no line" : `lines ${found.join(", ")}`}; it must match exactly one line`,
    );
  return found[0];
}

/**
 * Contiguous ranges covering lines 1..`lineCount` with no gaps or overlaps. `rangeStarts` maps an
 * even part's index to the lines, ascending, that start a further range inside it.
 */
export function splitRanges(path, lineCount, parts, rangeStarts = new Map()) {
  const evenParts = parts - [...rangeStarts.values()].reduce((sum, cuts) => sum + cuts.length, 0);
  const base = Math.floor(lineCount / evenParts);
  const extra = lineCount % evenParts;
  const ranges = [];
  let start = 1;
  for (let i = 0; i < evenParts; i++) {
    const end = start + base + (i < extra ? 1 : 0) - 1;
    let from = start;
    for (const cut of rangeStarts.get(i) ?? []) {
      if (cut <= from || cut > end)
        throw new Error(`${path}: expected line ${cut} to split range ${from}-${end}`);
      ranges.push(`${path}:${from}-${cut - 1}`);
      from = cut;
    }
    ranges.push(`${path}:${from}-${end}`);
    start = end + 1;
  }
  return ranges;
}

/**
 * Each `{ path, size }` as `{ path, weight }`: its seconds from `costs` where the table names it,
 * otherwise its bytes at the named files' seconds per byte, and its bytes alone when `costs` is
 * absent or names none of `files`. Bytes are only the fallback because they do not predict a file's
 * cost (docs/developers/ci-and-gates.md, "db's mutation shards are packed by estimated cost").
 * Throws, naming `costsPath`, on a cost it would use that is not a number of seconds above zero.
 */
export function fileWeights(files, costs, costsPath) {
  const named = costs === undefined ? [] : files.filter((file) => Object.hasOwn(costs, file.path));
  for (const { path } of named) {
    const seconds = costs[path];
    if (!(Number.isFinite(seconds) && seconds > 0))
      throw new Error(
        `${costsPath} gives "${path}" ${typeof seconds === "string" ? JSON.stringify(seconds) : String(seconds)} seconds; every cost must be a number of seconds above zero`,
      );
  }
  if (named.length === 0) return files.map(({ path, size }) => ({ path, weight: size }));
  const secondsPerByte =
    named.reduce((sum, file) => sum + costs[file.path], 0) /
    named.reduce((sum, file) => sum + file.size, 0);
  return files.map(({ path, size }) => ({
    path,
    weight: Object.hasOwn(costs, path) ? costs[path] : size * secondsPerByte,
  }));
}

/**
 * Greedy bin-packing by weight. Deterministic, because every CI shard computes the whole split
 * independently and takes only its own slice.
 */
export function assignShards(files, totalShards) {
  const shards = Array.from({ length: totalShards }, () => ({ paths: [], weight: 0 }));

  const ordered = [...files].sort((a, b) => b.weight - a.weight || a.path.localeCompare(b.path));
  for (const file of ordered) {
    const lightest = shards.reduce((min, s) => (s.weight < min.weight ? s : min));
    lightest.paths.push(file.path);
    lightest.weight += file.weight;
  }

  return shards.map((s) => s.paths.sort());
}

// CLI: `node scripts/mutation-shard.mjs <package> <shard> <totalShards>` prints the
// comma-separated `--mutate` list for that 1-based shard, as paths relative to `packages/<package>`.
// Ignored for coverage because its suite runs it in a CHILD process, which the v8 provider does not
// see.
/* v8 ignore start */
if (process.argv[1] && process.argv[1].endsWith("mutation-shard.mjs")) {
  try {
    const [pkg, shard, total] = process.argv.slice(2);
    console.log(shardFiles(pkg, Number(shard), Number(total)).join(","));
  } catch (error) {
    console.error(`mutation-shard: ${error.message}`);
    process.exit(1);
  }
}
/* v8 ignore stop */
