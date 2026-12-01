import type { Hono } from "hono";
import { boxPageAnswer, renderLogoBoxPage } from "./guide-pages.js";
import { escapeHtml } from "./html-page.js";
import { resolveLoginLocale } from "./login-locale.js";
import { REMOVED_SPARE_WORDS } from "./i18n/removed-spare.js";

export function mountRemovedSparePage(
  app: Hono,
  deps: { removed: () => boolean; mainOrigin?: string },
): void {
  app.get("/", (c) => {
    if (!deps.removed()) return c.notFound();
    const locale = resolveLoginLocale(c.req.header("Accept-Language"), "en-GB");
    const words = REMOVED_SPARE_WORDS[locale];
    c.header("Vary", "Accept-Language");
    const servers = escapeHtml(words.servers);
    const url = deps.mainOrigin && URL.parse("/servers", deps.mainOrigin);
    const action =
      url && url.protocol === "https:"
        ? `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">${servers}</a>`
        : servers;
    const body = `<h1>${escapeHtml(words.title)}</h1>\n<p>${escapeHtml(words.notice)}</p>\n<p>${action}</p>`;
    const page = renderLogoBoxPage(
      locale,
      words.title,
      body,
      "",
      '<meta name="color-scheme" content="light dark">\n',
    );
    return boxPageAnswer(c, page, 200, "no-store");
  });
}
