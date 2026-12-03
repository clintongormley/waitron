import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
const beforeTrust = new Set([
  "apps/server/src/connection-bootstrap-page.ts",
  "apps/server/src/trust-page.ts",
]);

it("keeps literal native disclosures out of app and package TypeScript", () => {
  const offenders = ["apps", "packages"]
    .flatMap((dir) => sourceFilesIn(root, dir))
    .filter((file) => /^(apps|packages)\/[^/]+\/src\/.*\.ts$/.test(file))
    .filter((file) => !/\.test\.ts$|\/testing\//.test(file) && !beforeTrust.has(file))
    .filter((file) => /<details[\s>]/i.test(readFileSync(join(root, file), "utf8")));
  expect(offenders, "Use wt-disclosure for expandable sections").toEqual([]);
});
