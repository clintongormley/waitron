import type { Hono } from "hono";
import { escapeHtml, renderDocument } from "./html-page.js";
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
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Accept-Language");
    const servers = escapeHtml(words.servers);
    const url = deps.mainOrigin && URL.parse("/servers", deps.mainOrigin);
    const action =
      url && url.protocol === "https:"
        ? `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">${servers}</a>`
        : servers;
    const body = `<main><p>${escapeHtml(words.notice)}</p><p>${action} ${escapeHtml(words.help)}</p></main>`;
    return c.html(renderDocument(locale, words.title, body));
  });
}
