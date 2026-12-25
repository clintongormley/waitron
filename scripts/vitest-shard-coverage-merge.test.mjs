import v8 from "@vitest/coverage-v8";
import { describe, expect, it, vi } from "vitest";
import coverageModule, { keepLoadedEntries } from "./vitest-shard-coverage-merge.mjs";

const v8Provider = await v8.getProvider();

function coverageMap(...entries) {
  const map = v8Provider.createCoverageMap();
  for (const entry of entries) map.merge(entry);
  return map;
}

const FILE = "/src/screen.ts";

function fileData({ hits, endColumn, path = FILE }) {
  return {
    path,
    statementMap: {
      0: {
        start: { line: 120, column: 4 },
        end: { line: endColumn === null ? 134 : 135, column: null },
      },
    },
    fnMap: {
      0: {
        name: "render",
        decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 6 } },
        loc: { start: { line: 1, column: 0 }, end: { line: 3, column: endColumn } },
        line: 1,
      },
    },
    branchMap: {
      0: {
        type: "if",
        line: 2,
        loc: { start: { line: 2, column: 0 }, end: { line: 2, column: 5 } },
        locations: [
          { start: { line: 2, column: 0 }, end: { line: 2, column: 5 } },
          { start: { line: 2, column: 0 }, end: { line: 2, column: 5 } },
        ],
      },
    },
    s: { 0: hits },
    f: { 0: hits },
    b: { 0: [hits, 0] },
  };
}

const typeOnly = (path) => ({
  path,
  statementMap: {},
  fnMap: {},
  branchMap: {},
  s: {},
  f: {},
  b: {},
});

const merged = (maps) => coverageMap(...keepLoadedEntries(maps));

describe("keepLoadedEntries", () => {
  it("counts a loaded statement and its conditional once across different shard positions", async () => {
    const untested = fileData({ hits: 0, endColumn: null });
    const loaded = fileData({ hits: 3, endColumn: 91 });
    for (const file of [untested, loaded]) {
      const end = file === loaded ? 75 : null;
      const span = (start, column) => ({
        start: { line: 121, column: start },
        end: { line: 121, column },
      });
      file.branchMap[0] = {
        type: "cond-expr",
        line: 121,
        loc: span(8, end),
        locations: [span(21, file === loaded ? 28 : 31), span(31, end)],
      };
    }
    const shards = [{ [FILE]: untested }, { [FILE]: loaded }];
    const provider = await coverageModule.getProvider();
    provider.generateReports = vi.fn();
    await provider.mergeReports(shards);
    const [map] = provider.generateReports.mock.calls[0];
    expect(map.fileCoverageFor(FILE).toSummary()).toMatchObject({
      functions: { total: 1, covered: 1 },
      statements: { total: 1, covered: 1 },
      branches: { total: 2, covered: 1 },
    });
    expect(
      coverageMap(...shards)
        .fileCoverageFor(FILE)
        .toSummary(),
    ).toMatchObject({
      statements: { total: 2 },
      branches: { total: 4 },
    });
  });

  it("keeps and sums every shard that loaded a file", () => {
    const shards = [1, 2].map((hits) => ({ [FILE]: fileData({ hits, endColumn: 91 }) }));

    const coverage = merged(shards).fileCoverageFor(FILE);

    expect(coverage.s[0]).toBe(3);
    expect(coverage.f[0]).toBe(3);
    expect(coverage.b[0]).toEqual([3, 0]);
  });

  it("keeps one untested copy of a file no shard loaded, so it reports at zero", () => {
    const shards = [1, 2].map(() => ({ [FILE]: fileData({ hits: 0, endColumn: null }) }));

    const kept = keepLoadedEntries(shards);

    expect(kept).toEqual([{ [FILE]: fileData({ hits: 0, endColumn: null }) }]);
    const summary = merged(shards).fileCoverageFor(FILE).toSummary();
    expect(summary.statements.total).toBe(1);
    expect(summary.statements.pct).toBe(0);
    expect(summary.functions.pct).toBe(0);
  });

  it("keeps one copy of a file with no counters at all", () => {
    const path = "/src/types.ts";

    expect(keepLoadedEntries([{ [path]: typeOnly(path) }, { [path]: typeOnly(path) }])).toEqual([
      { [path]: typeOnly(path) },
    ]);
  });

  it("decides file by file, and reads a coverage map object as well as plain data", () => {
    const other = "/src/other.ts";
    const first = coverageMap({
      [FILE]: fileData({ hits: 0, endColumn: null }),
      [other]: fileData({ hits: 2, endColumn: 91, path: other }),
    });
    const second = {
      [FILE]: fileData({ hits: 1, endColumn: 91 }),
      [other]: fileData({ hits: 0, endColumn: null, path: other }),
    };

    const map = merged([first, second]);

    expect(map.fileCoverageFor(FILE).toSummary().functions.total).toBe(1);
    expect(map.fileCoverageFor(FILE).toSummary().statements.total).toBe(1);
    expect(map.fileCoverageFor(other).toSummary().functions.total).toBe(1);
    expect(map.fileCoverageFor(other).toSummary().statements.total).toBe(1);
    expect(map.fileCoverageFor(other).f[0]).toBe(2);
  });
});

describe("the provider module", () => {
  it("hands back the v8 provider with its merge replaced", async () => {
    const provider = await coverageModule.getProvider();
    const generateReports = vi.fn();
    provider.generateReports = generateReports;
    const untested = { [FILE]: fileData({ hits: 0, endColumn: null }) };
    const loaded = { [FILE]: fileData({ hits: 3, endColumn: 91 }) };

    await provider.mergeReports([untested, loaded]);

    expect(provider.name).toBe("v8");
    expect(generateReports).toHaveBeenCalledTimes(1);
    const [map, allTestsRun] = generateReports.mock.calls[0];
    expect(allTestsRun).toBe(true);
    expect(map.fileCoverageFor(FILE).toSummary().functions).toMatchObject({ total: 1, covered: 1 });
    expect(map.fileCoverageFor(FILE).toSummary().statements).toMatchObject({
      total: 1,
      covered: 1,
    });
  });

  it("passes the runtime hooks through to v8's own module", async () => {
    expect(coverageModule.startCoverage).toBe(v8.startCoverage);
    expect(coverageModule.takeCoverage).toBe(v8.takeCoverage);
    expect(coverageModule.stopCoverage).toBe(v8.stopCoverage);
  });
});
