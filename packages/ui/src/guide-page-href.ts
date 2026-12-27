import { GUIDE_LANGUAGES, guideLanguage } from "@waitron/shared";

export function guidePageHref(target: { page: string; section?: string }, locale: string): string {
  const language = guideLanguage(locale);
  const section = target.section ? `#${target.section}` : "";
  return `/help/${language}/${target.page}${section}`;
}

export function localGuideHref(href: string): string | undefined {
  const url = URL.parse(href, document.baseURI);
  if (!url || url.origin !== location.origin) return undefined;
  const match = /^\/help\/([^/]+)\/[^/]+$/.exec(url.pathname);
  if (!match || !GUIDE_LANGUAGES.some((language) => language === match[1])) return undefined;
  return url.pathname + url.search + url.hash;
}

export function captureGuideLink(
  event: Event,
): { href: string; opener: HTMLElement | undefined } | undefined {
  if (event instanceof MouseEvent && event.type === "auxclick" && event.button !== 1) return;
  const path = event.composedPath();
  const badge = path.find(
    (node) => node instanceof HTMLElement && node.localName === "wt-help-tooltip",
  );
  const link = path.find((node) => node instanceof HTMLAnchorElement);
  if (!link) return;
  const guide = localGuideHref(link.href);
  if (!guide) return;
  event.preventDefault();
  const opener =
    badge instanceof HTMLElement ? (badge.shadowRoot?.querySelector("button") ?? undefined) : link;
  return { href: guide, opener };
}
