// Reads source TEXT, which makes it weaker than its name. It finds an array literal naming
// `postalCode` or `postal_code` and then `city` or `locality`, with no `]` between its `[` and the
// city, followed by `.filter(Boolean).join(`; and a template literal writing `${…postalCode…}` then
// `${…city…}` with only white space between. Test files and `test`/`testing` folders are not read.
// Any other copy passes: another name (`postcode`, `venuePostalCode`), another filter, a variable
// holding the parts, string concatenation, a loop.
// The second case finds a template literal whose `${…}` ends at `recipient.address`,
// `recipient?.address` or `customer.address`, and a `text(…)` call whose only argument is one of
// those, after any `name.` prefix. Any other drawing of a stored address passes: another variable
// name, an array or variable holding it, another drawing call, string concatenation.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const SHARED = "packages/country-packs/src/registered-address.ts";
const STORED_ADDRESS = [
  /\$\{[^}"'\n]*\b(?:recipient\??|customer)\.address\s*\}/g,
  /\btext\(\s*(?:[\w$]+\??\.)*(?:recipient\??|customer)\.address\s*\)/g,
];
const COPIES = [
  /\[[^[\]]*\bpostal_?[cC]ode\b[^\]]*\b(?:city|locality)\b[^\]]*\]\s*\.filter\(Boolean\)\s*\.join\(/g,
  /\$\{[^}"'\n]*\bpostal_?[cC]ode\b[^}"'\n]*\}\s*\$\{[^}"'\n]*\b(?:city|locality)\b/g,
];

function sourceFiles(): string[] {
  return execFileSync("git", ["ls-files", "-z", "--", "apps", "packages"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter((file) => file.endsWith(".ts") && !/\.test\.ts$|\/(?:test|testing)\//.test(file));
}

function matches(files: readonly string[], patterns: readonly RegExp[]): string[] {
  return files.flatMap((file) => {
    const source = readFileSync(join(root, file), "utf8");
    const lineOf = (offset: number) => source.slice(0, offset).split("\n").length;
    return patterns.flatMap((pattern) =>
      [...source.matchAll(pattern)].map((match) => `${file}:${lineOf(match.index)}`),
    );
  });
}

it("draws every address's postcode, city and province through the shared rule", () => {
  expect(
    matches(
      sourceFiles().filter((file) => file !== SHARED),
      COPIES,
    ),
    "join the postcode, city and province with addressPlaceParts or joinRegisteredAddress " +
      "(@waitron/country-packs), not by hand",
  ).toEqual([]);
});

it("draws a customer's stored address through shownRecipientAddress", () => {
  expect(
    matches(sourceFiles(), STORED_ADDRESS),
    "show a recipient's stored address with shownRecipientAddress (@waitron/country-packs)",
  ).toEqual([]);
});
