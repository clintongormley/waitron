import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const banned =
  /\b(?:same as|igual que|use default|usar el predeterminado|profile default|predeterminado del perfil)\b|\((?:default|predeterminad[oa]|from the product|del producto)\)/i;

const copiesAddress = "Same as the venue's address";
const copiesAddressInSpanish = "Igual que la dirección del local";

type Exception = readonly [key: string, language: string, text: string];
const allowed = new Map<string, readonly Exception[]>([
  [
    "apps/dashboard/src/i18n/codes.ts",
    [
      [
        "menu_publication.unchanged",
        "en",
        "Nothing to schedule: this menu is the same as the version it would follow.",
      ],
      [
        "menu_publication.unchanged",
        "es",
        "No hay nada que programar: esta carta es igual que la versión a la que seguiría.",
      ],
    ],
  ],
  [
    "apps/dashboard/src/i18n/strings.ts",
    [
      ["venue_details.registered_same", "en", copiesAddress],
      ["venue_details.registered_same", "es", copiesAddressInSpanish],
      [
        "venue_details.registered_same_unusable",
        "en",
        "The venue's address could not be used as the registered business address. Check the venue's address, or turn off “Same as the venue's address” and enter the registered address.",
      ],
      [
        "venue_details.registered_same_unusable",
        "es",
        "La dirección del local no se pudo usar como domicilio fiscal del negocio. Revisa la dirección del local o desactiva «Igual que la dirección del local» e introduce el domicilio fiscal.",
      ],
      [
        "customer_menu.style.default_colour",
        "es",
        "Deja un color en blanco para usar el predeterminado.",
      ],
    ],
  ],
  [
    "apps/setup/src/i18n/strings/venue.ts",
    [
      ["venue.label.registered_same", "en", copiesAddress],
      ["venue.label.registered_same", "es", copiesAddressInSpanish],
      [
        "venue.error.registered_same_refused",
        "en",
        "The venue's address was not accepted as the registered business address. Check the venue's address below, or turn off “Same as the venue's address” and enter the registered address.",
      ],
      [
        "venue.error.registered_same_refused",
        "es",
        "La dirección del local no se aceptó como domicilio fiscal del negocio. Revisa la dirección del local más abajo o desactiva «Igual que la dirección del local» e introduce el domicilio fiscal.",
      ],
    ],
  ],
  [
    "apps/till/src/i18n/strings.ts",
    [
      ["station_today.default_choice", "en", "{station} (default)"],
      ["station_today.default_choice", "es", "{station} (predeterminada)"],
      ["drawer_close.same_as_last", "en", "Same as the last close."],
    ],
  ],
]);

function locationOf(literal: ts.StringLiteralLike): { key: string; language: string } {
  let key = "";
  let language = "";
  for (let node: ts.Node | undefined = literal.parent; node; node = node.parent) {
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
    ) {
      const name = node.name.text;
      if (name === "en" || name === "es") language ||= name;
      else key ||= name;
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      language ||= /(?:^(en|es)$|(En|Es)$)/.exec(node.name.text)?.[0].toLowerCase() ?? "";
      key ||= node.name.text;
      break;
    }
  }
  return { key, language };
}

it("keeps inherited-value wording out of app and package translation literals", () => {
  const files = globSync(
    ["{apps,packages}/**/i18n/**/*.ts", "{apps,packages}/**/{*strings,codes,alert-messages}.ts"],
    {
      cwd: root,
      exclude: ["**/{node_modules,dist,build,coverage,test-results}/**", "**/*.test.ts"],
      withFileTypes: true,
    },
  );
  const identity = (file: string, key: string, language: string, text: string) =>
    JSON.stringify([file, key, language, text]);
  const remaining = new Set(
    [...allowed].flatMap(([file, texts]) =>
      texts.map(([key, language, text]) => identity(file, key, language, text)),
    ),
  );
  const offenders: string[] = [];
  for (const entry of files) {
    if (!entry.isFile()) continue;
    const absolute = join(entry.parentPath, entry.name);
    const file = relative(root, absolute);
    const source = readFileSync(absolute, "utf8");
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (
        ts.isStringLiteralLike(node) &&
        !(ts.isPropertyAssignment(node.parent) && node.parent.name === node) &&
        banned.test(node.text)
      ) {
        const { key, language } = locationOf(node);
        if (!remaining.delete(identity(file, key, language, node.text))) {
          const { line } = tree.getLineAndCharacterOfPosition(node.getStart());
          offenders.push(`${file}:${line + 1} ${key} ${language} — ${node.text}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  expect(offenders.sort()).toEqual([]);
  expect([...remaining].sort(), "Remove unused wording exceptions").toEqual([]);
});
