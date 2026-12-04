import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const ROOT = join(import.meta.dirname, "..");
const SHARED = "packages/ui/src/gestures.ts";
const CALENDAR = "packages/venue-service/src/dashboard/day-picking.ts";
// The dish tile suppresses the native menu for mouse and keyboard as well as touch.
const DISH_TILE = "apps/till/src/widgets/menu-tiles.ts";

// Weaker than its name: misses renamed classes, hold or distance checks outside the Calendar,
// and context-menu suppression outside the Till, bound separately, or after a closing brace.
it("keeps the shared gesture code in one place", () => {
  const copies = [...sourceFilesIn(ROOT, "apps"), ...sourceFilesIn(ROOT, "packages")]
    .filter((file) => /^(apps|packages)\/[^/]+\/src\/.+\.ts$/.test(file))
    .filter((file) => !/(\.test[-.]|\.spec\.|\.d\.ts$|\/testing\/)/.test(file))
    .filter((file) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      return (
        (file !== SHARED && /\bclass\s+\w*Swipe\b/.test(source)) ||
        (file.startsWith("apps/till/") &&
          (source.match(/@contextmenu\s*=\s*\$\{[^}]*\.preventDefault\(\)/g)?.length ?? 0) >
            (file === DISH_TILE ? 1 : 0)) ||
        (file === CALENDAR &&
          /setTimeout\([^;]*\.#hold\(|Math\.hypot\([^;]*\)\s*>=\s*DRAG_THRESHOLD_PX/.test(source))
      );
    });
  expect(copies).toEqual([]);
});
