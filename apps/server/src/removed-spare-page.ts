import type { Hono } from "hono";
import { escapeHtml, httpsLinkLine, renderDocument } from "./html-page.js";
import { resolveLoginLocale } from "./login-locale.js";
import { REMOVED_SPARE_WORDS } from "./i18n/removed-spare.js";

export function mountRemovedSparePage(
  app: Hono,
  deps: { removed: () => boolean; serversUrl?: string },
): void {
  app.get("/", (c) => {
    if (!deps.removed()) return c.notFound();
    const locale = resolveLoginLocale(c.req.header("Accept-Language"), "en-GB");
    const words = REMOVED_SPARE_WORDS[locale];
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Accept-Language");
    const body = `<main><p>${escapeHtml(words.notice)}</p><p>${escapeHtml(words.clear)}</p>
      ${httpsLinkLine(deps.serversUrl, words.servers)}</main>`;
    return c.html(renderDocument(locale, words.title, body));
  });
}
