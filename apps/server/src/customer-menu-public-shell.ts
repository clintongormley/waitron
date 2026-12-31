import { join } from "node:path";
import { readdirSync, readFileSync } from "node:fs";
import { escapeHtml } from "./html-page.js";
const PREFIX = "/_customer-menu/";
const SLOT = '<script type="application/json" id="customer-menu-data">';
const ICONS = new Set(["favicon.ico", "favicon.svg", "apple-touch-icon.png"]);

export function previewTags(
  title: string,
  description: string,
  venueName: string,
  url: string | undefined,
  image: string | undefined,
) {
  const tags = [
    ["title", title],
    ["type", "website"],
    ["site_name", venueName],
    ["description", description],
    ["url", url],
    ["image", image],
  ];
  return tags
    .map(([property, value]) =>
      value ? `<meta property="og:${property}" content="${escapeHtml(value)}">` : "",
    )
    .join("");
}

export function menuShell(root: string) {
  const index = readFileSync(join(root, "index.html"), "utf8");
  if (!index.includes(SLOT)) throw new Error("Customer menu snapshot slot missing");
  const assets = new Map<string, string>();
  for (const entry of readdirSync(root, { withFileTypes: true }))
    if (entry.isFile() && ICONS.has(entry.name)) assets.set(PREFIX + entry.name, entry.name);
  for (const entry of readdirSync(join(root, "assets"), { withFileTypes: true }))
    if (entry.isFile()) assets.set(PREFIX + "assets/" + entry.name, "assets/" + entry.name);

  const renderMenu = (language: string, title: string, tags: string, data: object) =>
    index
      .replace('<html lang="en">', () => `<html lang="${language}">`)
      .replace("<title>Menu</title>", () => `<title>${escapeHtml(title)}</title>${tags}`)
      .replace(SLOT, () => SLOT + JSON.stringify(data).replaceAll("<", "\\u003c"));
  return { assets, renderMenu };
}
