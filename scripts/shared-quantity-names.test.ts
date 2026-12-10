import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
const formatter = "packages/shared/src/quantity.ts";

// A1913 keeps these direct joins as a baseline for later cuts. A second join in a file fails.
const otherSurfaces = {
  "apps/customer-menu/src/customer-menu-dish.ts": 1,
  "apps/customer-menu/src/customer-menu-page.ts": 1,
  "apps/dashboard/src/widgets/order-detail-dialog.ts": 1,
  "apps/server/src/kitchen-ticket-items.ts": 1,
  "apps/server/src/order-group-reads.ts": 1,
  "apps/till/src/screens/till-table-order-screen.ts": 5,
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

// Weaker than its name: checks a literal × or x between two expressions in one template.
// This misses escaped or computed separators, translation placeholders, concatenation and
// joins split across helpers or markup, such as receipt suffixes and the Counter preview.
const literalJoin = /\$\{([^{}\r\n]+)\}[ \t]*[×x][ \t]*\$\{([^{}\r\n]+)\}/g;
const endsWithWidth = /(?:\b(?:w|cols|columns|width(?:Dots|Bytes)?)|Width(?:Dots|Bytes)?)$/;
const endsWithHeight = /(?:\b(?:h|rows|height(?:Dots)?)|Height(?:Dots)?)$/;

it("uses the shared formatter for new quantity and name joins", () => {
  const actual = Object.fromEntries(
    ["apps", "packages"]
      .flatMap((directory) => sourceFilesIn(root, directory))
      .filter((file) => /^(apps|packages)\/[^/]+\/src\/.+\.ts$/.test(file))
      .filter(
        (file) => file !== formatter && !/(\.test[-.]|\.spec\.|\.d\.ts$|\/testing\/)/.test(file),
      )
      .flatMap((file) => {
        const source = readFileSync(join(root, file), "utf8");
        const joins = [...source.matchAll(literalJoin)].filter(
          ([, first, second]) => !(endsWithWidth.test(first) && endsWithHeight.test(second)),
        );
        return joins.length === 0 ? [] : [[file, joins.length]];
      }),
  );
  expect(actual).toEqual(otherSurfaces);
});
