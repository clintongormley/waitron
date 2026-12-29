// Weaker than its name: it reads source as text, so it misses indirect imports, and it neither builds
// the image nor runs the program inside it.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const regimeImport =
  /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["']@waitron\/(?:fiscal-verifactu|verifactu)(?:[/'"])/;
function files(directory: string): string[] {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const file = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : files(file);
    return entry.isFile() ? [file] : [];
  });
}

it("generic fiscal, dashboard support and server source import no regime", () => {
  const source = ["packages/fiscal/src", "packages/dashboard-kit/src", "apps/server/src"]
    .flatMap(files)
    .filter(
      (file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.includes("/testing/"),
    );
  expect(source.length).toBeGreaterThan(0);
  expect(source.filter((file) => regimeImport.test(read(file)))).toEqual([]);
});

it.each([
  'import { x } from "@waitron/fiscal-verifactu";',
  'await import("@waitron/verifactu/client");',
  'require("@waitron/verifactu");',
  'import "@waitron/fiscal-verifactu";',
])("detects the forbidden import form %s", (source) => {
  expect(regimeImport.test(source)).toBe(true);
});
it("accepts the optional generic seat and unrelated module imports", () => {
  expect(regimeImport.test('import type { FiscalCertificateSeat } from "@waitron/fiscal";')).toBe(
    false,
  );
  expect(regimeImport.test('import { x } from "@waitron/identity";')).toBe(false);
});

function shipping(build: string, image: string): string[] {
  const problems: string[] = [];
  if (!build.includes("/certificate-open-entry.ts=dist/certificate-open.js"))
    problems.push("missing child build");
  const runtime = image
    .split(/^(?=FROM )/m)
    .findLast((stage) => /^FROM \S+ AS runtime\n/.test(stage));
  const copies = runtime?.match(/^COPY\b(?:[^\n]*\\\n)*[^\n]*/gm) ?? [];
  const copied = (file: string, to: string) =>
    copies.some((copy) => copy.includes(`/src/apps/server/dist/${file} `) && copy.endsWith(to));
  if (!copied("certificate-open.js", " /app/")) problems.push("missing image child");
  if (!copied("certificate-open.js.NOTICES.txt", " /app/third-party/npm/server/"))
    problems.push("missing child notices");
  return problems;
}
it("builds and copies the program that opens a certificate, and its generated notices", () => {
  const build = JSON.parse(read("apps/server/package.json")).scripts.build;
  const image = read("deploy/Dockerfile");
  expect(shipping(build, image)).toEqual([]);
  expect(shipping("", image)).toEqual(["missing child build"]);
  const without = (file: string) => image.replaceAll(`/dist/${file} `, "/dist/other ");
  expect(shipping(build, without("certificate-open.js"))).toEqual(["missing image child"]);
  const oneLine = "COPY --from=build /src/apps/server/dist/certificate-open.js /app/";
  expect(shipping(build, `${without("certificate-open.js")}\n${oneLine}\n`)).toEqual([]);
  expect(shipping(build, without("certificate-open.js.NOTICES.txt"))).toEqual([
    "missing child notices",
  ]);
  expect(shipping(build, image.replace(" AS runtime\n", " AS another\n"))).toEqual([
    "missing image child",
    "missing child notices",
  ]);
});
