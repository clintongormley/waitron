import { START_FAILURE_CAUSE_WORDS } from "./i18n/start-failure-page.js";
import { ENVIRONMENT_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { mountGuidePages } from "./guide-pages.js";
import { GUIDE_PAGES, guideRoot, readGuide } from "./guide-catalogue.js";
import { renderGuide } from "./guide-markdown.js";

const sections = [
  "disk-unlock",
  "replaced-box",
  "interrupted-setup",
  "source",
  "proof",
  "series",
  "resume",
  "after-recovery",
  "reconnect-devices",
  "invoice-conflict",
];

it.each(["en", "es"])(
  "serves the backup-repair procedure and its matching section links in %s",
  async (language) => {
    const app = new Hono();
    mountGuidePages(app, {}, vi.fn());
    const response = await app.request(`/help/${language}/backup-recovery`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    for (const section of sections) expect(html).toContain(`id="${section}"`);
    const markdown = readGuide(guideRoot(), language, "backup-recovery")!;
    expect(renderGuide(markdown, GUIDE_PAGES).sections.map((section) => section.id)).toEqual(
      sections,
    );
  },
);

it.each([
  ["en", "en-GB"],
  ["es", "es-ES"],
  ["ca", "ca-ES"],
  ["ca-ES-valencia", "ca-ES-valencia"],
  ["gl", "gl-ES"],
] as const)("names the same two choices for both interrupted setups in %s", (language, locale) => {
  const markdown = readGuide(guideRoot(), language, "backup-recovery")!;
  const [before, after] = markdown.split("**" + START_FAILURE_CAUSE_WORDS[locale].again + "**");
  const { recoverTitle, move } = ENVIRONMENT_RECOVERY_WORDS[locale];
  for (const label of [recoverTitle, move]) {
    expect(before).toContain("**" + label + "**");
    expect(after?.split("\n\n")[0]).toContain("**" + label + "**");
  }
});
