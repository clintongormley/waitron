await import(import.meta.dirname.split("/.stryker-tmp/")[0] + "/../../scripts/vitest-temp.ts");
import { configDefaults, coverageConfigDefaults, defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

// A mutation at module load can rerun every suite importing the barrel. Give the
// matching suite the first chance to catch it before running indirect consumers.
class DirectTestsFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    const ordered = await super.sort(files);
    const related = this.ctx.config.related;
    if (related?.length !== 1) return ordered;
    const direct = related[0]!.replace(/\.ts$/, ".test.ts");
    return ordered.sort((a, b) => Number(b.moduleId === direct) - Number(a.moduleId === direct));
  }
}

export default defineConfig({
  test: {
    ...(process.env.STRYKER_MUTATOR_WORKER === undefined
      ? {}
      : { sequence: { sequencer: DirectTestsFirst } }),
    globals: true,
    clearMocks: false,
    // A crashed Stryker run leaves mutated copies of the source, tests included, in .stryker-tmp,
    // and Vitest would collect them.
    exclude: [
      ...configDefaults.exclude,
      "**/.stryker-tmp/**",
      // Under Stryker `src` holds instrumented copies, which conventions.test.ts would read as this
      // package's source text and fail on.
      // set-menu-fit.bound.test.ts measures wall-clock times that instrumentation distorts.
      ...(process.env.STRYKER_MUTATOR_WORKER === undefined
        ? []
        : ["src/conventions.test.ts", "src/set-menu-fit.bound.test.ts"]),
    ],
    // One file at a time in one worker: @vitest/coverage-v8's merge across workers has
    // intermittently under-counted this package's branches, flipping the gate on unchanged code.
    fileParallelism: false,
    maxWorkers: 1,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "json-summary"],
      // src/index.ts is a re-export barrel, excluded here rather than in-file (see its header).
      exclude: [...coverageConfigDefaults.exclude, "src/index.ts"],
      thresholds: { statements: 98, lines: 98, functions: 98, branches: 95 },
    },
  },
});
