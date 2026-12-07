// Reads source TEXT, which makes it weaker than its name. It finds a template-literal interpolation
// followed by ` h ` and another interpolation (`${hours} h ${minutes}`) and a translation
// placeholder pair (`{hours} h {minutes}`), their spaces written as whitespace or `\u00a0` escapes.
// Test files, `test`/`testing` folders and the shared `duration-format.ts` are not read. Any other
// copy passes: hours and minutes joined with `+`, built from an array, held in variables, written
// with another unit word ("hrs", "hours"), a minutes-only copy (`${n} min`), arithmetic such as
// `/ 60` feeding a sentence, or a duration written in another file type.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const SHARED = "packages/shared/src/duration-format.ts";
const COPIES = [
  /\}(?:\s|\\u00a0)*h(?:\s|\\u00a0)*\$\{/g,
  /(?<!\$)\{\w+\}(?:\s|\\u00a0)*h(?:\s|\\u00a0)*\{\w+\}/g,
];

it("writes every hours-and-minutes length on screen through the shared formatDayLength", () => {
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
    "write the length with formatDayLength, or formatDuration in a sentence (@waitron/shared), not by hand",
  ).toEqual([]);
});
