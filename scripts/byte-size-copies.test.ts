// Reads source TEXT, which makes it weaker than its name. It finds a translation placeholder
// followed by a size unit (`{size} MB`), a template-literal interpolation followed by kB, MB, GB,
// KiB, MiB or GiB (`${…} MB`, holding at most one level of `{…}` inside it), a quoted size unit on its own (`"MB"`,
// but not `"GB"` given to a name starting `country`, the United Kingdom's code), and an
// `Intl.NumberFormat` byte unit (`unit: "megabyte"`). Test files, `test`/`testing` folders and the A1751 and
// A1761 measurement scripts under `apps/server/scripts/` are not read. Any other copy passes: arithmetic such as
// `/ 1e6` or `/ (1024 * 1024)` feeding a sentence, `toLocaleString` on a byte count, a unit inside a
// longer string (`"3 MB"`), a unit joined on with `+`, an interpolation nesting braces two deep, a
// unit held in a variable, or a size written in another file type.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const SHARED = "packages/shared/src/bytes-format.ts";
const COPIES = [
  /(?<!\$)\{\w+\}\s*(?:B|kB|KB|MB|GB|bytes)\b/g,
  /(?<=\$\{[^{}`]*(?:\{[^{}`]*\}[^{}`]*)*)\}\s*(?:kB|KB|MB|GB|KiB|MiB|GiB)\b/g,
  /(?<![cC]ountry\w*\s*[:=]\s*)["'`](?:kB|KB|MB|GB|KiB|MiB|GiB)["'`]/g,
  /unit:\s*["'](?:kilo|mega|giga|tera)?byte["']/g,
];

it("writes every file size on screen through the shared formatBytes", () => {
  const files = execFileSync("git", ["ls-files", "-z", "--", "apps", "packages"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter(
      (file) =>
        file.endsWith(".ts") &&
        file !== SHARED &&
        !/\.test\.ts$|\/(?:test|testing)\/|^apps\/server\/scripts\/(?:a1751|a1761)\//.test(file),
    );
  const copies = files.flatMap((file) => {
    const source = readFileSync(join(root, file), "utf8");
    const lineOf = (offset: number) => source.slice(0, offset).split("\n").length;
    return COPIES.flatMap((copy) =>
      [...source.matchAll(copy)].map((match) => `${file}:${lineOf(match.index)}`),
    );
  });
  expect(copies, "write the size with formatBytes (@waitron/shared), not by hand").toEqual([]);
});
