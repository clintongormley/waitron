import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { WorkRulesData } from "@waitron/workforce/work-rules";

it("offers the real roster validator and rules through its public browser subpath", async () => {
  const subpath = "@waitron/workforce/roster-validation";
  const api: typeof import("./roster-validation.js") = await import(/* @vite-ignore */ subpath);
  const startsOn = "2026-01-01";
  const figures = { ...NEUTRAL_WORK_RULES.profileStart, minRestMinutes: 720 };
  const data: WorkRulesData = {
    profiles: [{ id: "bar", name: "Bar", versions: [{ startsOn, figures }] }],
    contracts: [
      {
        personId: "Ana",
        employmentId: "job",
        startDate: startsOn,
        endDate: null,
        terms: [
          {
            id: "terms",
            startsOn,
            fullTime: true,
            minutesPerWeek: 2400,
            profileId: "bar",
            differences: {},
          },
        ],
      },
    ],
    limits: [],
    breakRule: NEUTRAL_WORK_RULES.breakRule,
  };
  const breaches = api.validateRoster(
    [
      {
        shiftId: "sunday",
        personId: "Ana",
        businessDay: "2026-03-01",
        startsAt: "2026-03-01T20:00:00Z",
        endsAt: "2026-03-01T23:00:00Z",
        startsOffsetMinutes: 0,
        endsOffsetMinutes: 0,
      },
      {
        shiftId: "monday",
        personId: "Ana",
        businessDay: "2026-03-02",
        startsAt: "2026-03-02T07:00:00Z",
        endsAt: "2026-03-02T10:00:00Z",
        startsOffsetMinutes: 0,
        endsOffsetMinutes: 0,
      },
    ],
    {
      data,
      clock: { timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] },
      weeks: ["2026-03-02"],
    },
  );
  expect(breaches).toEqual([
    {
      kind: "rest_too_short",
      personId: "Ana",
      previousShiftId: "sunday",
      shiftId: "monday",
      businessDay: "2026-03-02",
      startsAt: "2026-03-02T07:00:00Z",
      startsOffsetMinutes: 0,
      restMinutes: 480,
      requiredMinutes: 720,
      source: { kind: "profile", name: "Bar" },
    },
  ]);
});

const RUNTIME_IMPORT =
  /^(?:import\s+(?!type\b|["'])[\s\S]*?|export\s*(?:\*\s*(?:as\s+[\w$]+\s+)?|\{[^}]*\}\s*))from\s+["']([^"']+)["']/gm;
const runtimeImports = (source: string) =>
  [...source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").matchAll(RUNTIME_IMPORT)].map(
    (statement) => statement[1],
  );

it.each<[string, string[]]>([
  ['export { readFileSync } from "node:fs";', ["node:fs"]],
  ['export * from "node:fs";', ["node:fs"]],
  ['export * as fs from "node:fs";', ["node:fs"]],
  [
    'import {\n  // File access; deliberately forbidden here.\n  readFileSync\n} from "node:fs";',
    ["node:fs"],
  ],
  ['import {\n  readFileSync,\n  statSync,\n} from "node:fs";', ["node:fs"]],
  ['export {\n  // see {@link x}\n  readFileSync,\n} from "node:fs";', ["node:fs"]],
  ['import {\n  // was: from "./ruleset.js"\n  readFileSync,\n} from "node:fs";', ["node:fs"]],
  ['export type { Stats } from "node:fs";', []],
  ['import type { Stats } from "node:fs";', []],
  ['const x = 1;\nexport { x };\nimport type { Stats } from "node:fs";', []],
])("reads the runtime imports of %j as %j", (source, expected) => {
  expect(runtimeImports(source)).toEqual(expected);
});

const PACKAGES = ["@waitron/shared", "@waitron/country", "@waitron/venue-service/service-range"];
/** `errors.ts` holds only this package's error types, and its own import is the shared package. */
const SIDE_EFFECT_IMPORTS: Record<string, string[]> = {
  "hours-rules.ts": ["./errors.js"],
  "person-limits.ts": ["./errors.js"],
  "work-rules.ts": ["./errors.js"],
  "errors.ts": ["@waitron/shared"],
};

it("keeps the browser files' runtime imports and re-exports inside the browser entries", () => {
  const files = [
    "contract-dates.ts",
    "long-stretch.ts",
    "night-minutes.ts",
    "days-off.ts",
    "days-in-row.ts",
    "limit-checks.ts",
    "person-limits.ts",
    "record-dates.ts",
    "roster-validation.ts",
    "work-rules.ts",
    "shown-rules.ts",
    "contract-hours.ts",
    "hours-owed.ts",
    "hours-year.ts",
    "work-cost.ts",
    "errors.ts",
  ];
  const hours = "@waitron/venue-service/hours-occurrences";
  const venueFiles: Record<string, string[]> = {
    "hours-occurrences.ts": ["hours-rules.ts", "service-range.ts"],
    "hours-rules.ts": ["@waitron/shared", "hours-types.ts"],
    "service-range.ts": [],
    "hours-types.ts": ["@waitron/shared", "service-day-context.ts"],
    "service-day-context.ts": ["@waitron/shared", "service-range.ts"],
    "errors.ts": [],
  };
  for (const [file, allowed] of Object.entries(venueFiles))
    check(file, new URL(file, import.meta.resolve(hours)), allowed);
  for (const file of files) {
    const allowed =
      file === "night-minutes.ts" ? [...files, ...PACKAGES, hours] : [...files, ...PACKAGES];
    check(file, new URL(file, import.meta.url), allowed);
  }

  function check(file: string, url: URL, allowed: string[]) {
    const source = readFileSync(url, "utf8");
    for (const specifier of runtimeImports(source))
      expect(allowed, `${file}: ${specifier}`).toContain(
        specifier!.replace("./", "").replace(/\.js$/, ".ts"),
      );
    expect(source).not.toMatch(/\b(?:require\s*\(|import\s*\()/);
    const sideEffects = [...source.matchAll(/^import\s*["']([^"']+)["']/gm)].map(
      ([, name]) => name,
    );
    expect(sideEffects, file).toEqual(SIDE_EFFECT_IMPORTS[file] ?? []);
  }
});
