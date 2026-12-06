import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { GUIDE_LINKS } from "../apps/dashboard/src/help-guide.js";
import { GUIDE_LINKS as TILL_GUIDE_LINKS } from "../apps/till/src/help-guide.js";
import { GUIDE_LINKS as FISCAL_GUIDE_LINKS } from "../packages/fiscal-verifactu/src/dashboard/help-guide.js";
import { GUIDE_LINKS as VENUE_GUIDE_LINKS } from "../packages/venue-service/src/dashboard/help-guide.js";
import { GUIDE_LINKS as SUMUP_GUIDE_LINKS } from "../packages/payments-sumup/src/dashboard/help-guide.js";
import {
  GUIDE_LANGUAGES,
  GUIDE_PAGES,
  guideRoot,
  readGuide,
} from "../apps/server/src/guide-catalogue.js";
import { renderGuide } from "../apps/server/src/guide-markdown.js";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const ROOT = join(import.meta.dirname, "..");

describe.each([
  { app: "dashboard", links: GUIDE_LINKS },
  { app: "till", links: TILL_GUIDE_LINKS },
  { app: "fiscal-verifactu", links: FISCAL_GUIDE_LINKS },
  { app: "venue-service", links: VENUE_GUIDE_LINKS },
  { app: "payments-sumup", links: SUMUP_GUIDE_LINKS },
])("$app guide links", ({ links }) => {
  it.each(Object.entries(links))(
    "%s names a page and any section the server serves in every language",
    (key, target) => {
      const { page } = target;
      const section = "section" in target ? target.section : undefined;
      expect(GUIDE_PAGES, `${key}: page "${page}"`).toContain(page);
      for (const lang of GUIDE_LANGUAGES) {
        const markdown = readGuide(guideRoot(), lang, page) ?? readGuide(guideRoot(), "en", page);
        expect(markdown, `${key}: ${lang}/${page}.md`).toBeDefined();
        const ids = renderGuide(markdown!, GUIDE_PAGES).sections.map(({ id }) => id);
        if (section !== undefined) {
          expect(ids, `${key}: section "${section}" in ${lang}/${page}`).toContain(section);
        }
      }
    },
  );
});

// Weaker than its name: scans TypeScript text outside the Server. It misses paths assembled
// from parts and copied locale rules.
it("keeps literal browser guide paths in the shared builder", () => {
  const sources = [...sourceFilesIn(ROOT, "apps"), ...sourceFilesIn(ROOT, "packages")];
  const writers = sources
    .filter((file) => /^(apps|packages)\/[^/]+\/src\/.+\.ts$/.test(file))
    .filter((file) => !file.endsWith(".test.ts"))
    .filter((file) => !file.startsWith("apps/server/src/"))
    .filter((file) => file !== "packages/ui/src/guide-page-href.ts")
    .filter((file) => readFileSync(join(ROOT, file), "utf8").includes("/help/"));
  expect(writers).toEqual([]);
});
