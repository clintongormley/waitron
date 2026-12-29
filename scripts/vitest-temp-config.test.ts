import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { PACKAGES_WITHOUT_TESTS } from "./changed-scope.mjs";
import { workspaceMembers } from "./workspace-members.mjs";

it("imports temporary storage first in each default Vitest config", () => {
  const members = workspaceMembers().filter(({ name }) => !PACKAGES_WITHOUT_TESTS.includes(name));
  const missing = ["", ...members.map(({ dir }) => dir)].filter((dir) => {
    const config = readFileSync(join(import.meta.dirname, "..", dir, "vitest.config.ts"), "utf8");
    const prefix = dir ? "../../" : "./";
    return (
      !config.startsWith(`import "${prefix}vitest-temp.mjs";`) &&
      !config.startsWith(
        'await import(import.meta.dirname.split("/.stryker-tmp/")[0] + "/../../vitest-temp.mjs");',
      )
    );
  });
  expect(missing).toEqual([]);
}, 60_000);
