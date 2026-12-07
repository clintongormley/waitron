// Reads source TEXT, which makes it weaker than its name. It finds an array literal naming
// `postalCode` or `postal_code` and then `city` or `locality`, with no `]` between its `[` and the
// city, followed by `.filter(Boolean).join(`; and a template literal writing `${…postalCode…}` then
// `${…city…}` with only white space between. Test files and `test`/`testing` folders are not read.
// Any other copy passes: another name (`postcode`, `venuePostalCode`), another filter, a variable
// holding the parts, string concatenation, a loop.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const SHARED = "packages/country-packs/src/registered-address.ts";
const COPIES = [
  /\[[^[\]]*\bpostal_?[cC]ode\b[^\]]*\b(?:city|locality)\b[^\]]*\]\s*\.filter\(Boolean\)\s*\.join\(/g,
  /\$\{[^}"'\n]*\bpostal_?[cC]ode\b[^}"'\n]*\}\s*\$\{[^}"'\n]*\b(?:city|locality)\b/g,
];

it("draws every address's postcode, city and province through the shared rule", () => {
  const files = execFileSync("git", ["ls-files", "-z", "--", "apps", "packages"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter(
      (file) =>
        file.endsWith(".ts") && file !== SHARED && !/\.test\.ts$|\/(?:test|testing)\//.test(file),
    );
  const copies = files.flatMap((file) => {
    const source = readFileSync(join(root, file), "utf8");
    const lineOf = (offset: number) => source.slice(0, offset).split("\n").length;
    return COPIES.flatMap((copy) =>
      [...source.matchAll(copy)].map((match) => `${file}:${lineOf(match.index)}`),
    );
  });
  expect(
    copies,
    "join the postcode, city and province with addressPlaceParts or joinRegisteredAddress " +
      "(@waitron/country-packs), not by hand",
  ).toEqual([]);
});
