import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { PACKAGES_WITHOUT_TESTS } from "./changed-scope.mjs";
import { workspaceMembers } from "./workspace-members.mjs";

it("registers temporary storage in the root and every tested workspace", () => {
  const members = workspaceMembers().filter(({ name }) => !PACKAGES_WITHOUT_TESTS.includes(name));
  const missing = ["", ...members.map(({ dir }) => dir)].filter((dir) => {
    const config = readFileSync(join(import.meta.dirname, "..", dir, "vitest.config.ts"), "utf8");
    return !/^((await import\(.*)|(import "))[^"]*scripts\/vitest-temp\.[jt]s"/m.test(config);
  });
  expect(missing).toEqual([]);
}, 60_000);
