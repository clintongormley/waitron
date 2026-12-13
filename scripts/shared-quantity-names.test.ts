import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
const formatter = "packages/shared/src/quantity.ts";

// Keep the count of existing matches per file so any change in a file's count fails.
const otherSurfaces = {
  "apps/customer-menu/src/customer-menu-dish.ts": 1,
  "apps/customer-menu/src/customer-menu-page.ts": 1,
  "apps/dashboard/src/widgets/order-detail-dialog.ts": 1,
  "apps/server/src/kitchen-ticket-items.ts": 1,
  "apps/server/src/order-group-reads.ts": 1,
  "apps/till/src/screens/till-table-order-screen.ts": 1,
  "apps/till/src/screens/till-table-order-service-dialogs.ts": 3,
  "apps/till/src/widgets/cancel-sheet.ts": 1,
  "apps/till/src/widgets/dead-ends-section.ts": 1,
  "apps/till/src/widgets/department-transfers.ts": 4,
  "apps/till/src/widgets/dish-format.ts": 1, // countedExtraText
  "apps/till/src/widgets/dish-options-recorded.ts": 1,
  "apps/till/src/widgets/finish-table-dialog.ts": 1,
  "apps/till/src/widgets/items-pay.ts": 1,
  "apps/till/src/widgets/party-allergy-dialog.ts": 2,
  "apps/till/src/widgets/portion-picker.ts": 1,
};

const suffixSurfaces = {
  "apps/till/src/screens/till-table-order-sent-view.ts": 1,
  "apps/till/src/widgets/last-added.ts": 1,
};

// Weaker than its name: checks literal template joins and suffixes.
// Expressions with braces, computed separators and joins split across helpers or markup
// are outside the check. Receipt suffixes and the Counter preview fall into those gaps.
const literalJoin = /\$\{([^{}\r\n]+)\}[ \t]*[×x][ \t]*\$\{([^{}\r\n]+)\}/g;
const literalSuffix = /\x60[ \t]+[×x]\$\{/g;
const endsWithWidth = /(?:\bwidth(?:Dots|Bytes)?|Width(?:Dots|Bytes)?)$/;
const endsWithHeight = /(?:\bheight(?:Dots)?|Height(?:Dots)?)$/;

it("uses the shared formatter for new quantity and name joins", () => {
  const joinsByFile: [string, number][] = [];
  const suffixesByFile: [string, number][] = [];
  for (const file of ["apps", "packages"]
    .flatMap((directory) => sourceFilesIn(root, directory))
    .filter((file) => /^(apps|packages)\/[^/]+\/src\/.+\.ts$/.test(file))
    .filter(
      (file) => file !== formatter && !/(\.test[-.]|\.spec\.|\.d\.ts$|\/testing\/)/.test(file),
    )) {
    const source = readFileSync(join(root, file), "utf8");
    const joins = [...source.matchAll(literalJoin)].filter(
      ([, first, second]) => !(endsWithWidth.test(first) && endsWithHeight.test(second)),
    );
    const suffixes = [...source.matchAll(literalSuffix)];
    if (joins.length) joinsByFile.push([file, joins.length]);
    if (suffixes.length) suffixesByFile.push([file, suffixes.length]);
  }
  expect(Object.fromEntries(joinsByFile)).toEqual(otherSurfaces);
  expect(Object.fromEntries(suffixesByFile)).toEqual(suffixSurfaces);
});
