import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { getMimeType } from "hono/utils/mime";
import {
  AppError,
  CUSTOMER_MENU_FONT_HASH,
  findGuestDish,
  guestMenuWords,
  isCustomerMenuAddress,
  isUuid,
  reportContentUrl,
} from "@waitron/shared";
import { codeOf } from "@waitron/server-kit";
import { startCloudTlsListener } from "./cloud-remote.js";
import {
  CUSTOMER_FONTS,
  CUSTOMER_PHOTOS,
  type createPublicMenuView,
} from "./customer-menu-public-view.js";
import { renderBoxPage } from "./guide-pages.js";
import { escapeHtml } from "./html-page.js";
import type { Logger } from "./logger.js";

const PREFIX = "/_customer-menu/";
const SLOT = '<script type="application/json" id="customer-menu-data">';
const ICONS = new Set(["favicon.ico", "favicon.svg", "apple-touch-icon.png"]);
const SHORT_CACHE = "public, max-age=60";
const LONG_CACHE = "public, max-age=31536000, immutable";
const MAX_REPLY_BYTES = 2 * 1024 * 1024;
const MAX_ACTIVE = 8;
const MAX_PER_SECOND = 120;
const REQUEST_MS = 4000;
const PREVIEW_CHOICE_MIN_WIDTH = 300;
const REPORT_LINK_STYLE = `
.report-link { display: flex; align-items: center; inline-size: fit-content; min-block-size: var(--wt-tap-min); margin-block-start: var(--wt-space-5); color: var(--wt-color-text-muted); font-size: var(--wt-font-size-sm); }
`;
type PublicView = Pick<
  ReturnType<typeof createPublicMenuView>,
  "read" | "readPhoto" | "readFont"
> & {
  ordering?: {
    zoneId: string;
    visitor?: { code: string; label: string } | undefined;
    read: () => Promise<object>;
    check?: ((body: unknown) => Promise<object>) | undefined;
    menu?: NonNullable<ReturnType<typeof createPublicMenuView>["ordering"]>["menu"];
  };
};

function previewTags(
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

function reportLink(cloudOrigin: string, address: string | undefined, requested: string) {
  const { language, text } = guestMenuWords(requested, "en");
  const href = escapeHtml(reportContentUrl(cloudOrigin, address, language));
  return `<a class="report-link" lang="${language}" href="${href}" target="_top">${escapeHtml(text.reportContent!)}</a>`;
}

export function createCustomerMenuApp(
  root: string,
  view: PublicView,
  allowed: (request: Request) => Promise<boolean>,
  log: Logger,
  serving = () => true,
  publicOrigin?: () => Promise<string | undefined>,
  cloudOrigin?: string,
) {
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
  const app = new Hono();
  const browsing = { active: 0, count: 0, windowUntil: 0 };
  const ordering = { ...browsing };
  const scripts = { ...browsing };
  const pass = view.ordering?.visitor && view.ordering.check ? crypto.randomUUID() : undefined;
  const checks = { ...browsing };
  let pending: Promise<object> | undefined;
  app.all("*", async (c) => {
    const { method, url } = c.req.raw;
    const { pathname } = new URL(url);
    c.header("Cache-Control", "no-store");
    const check = pass && pathname === "/_order/api/check" ? view.ordering?.check : undefined;
    if (check && method !== "POST")
      return c.json({ error: { code: "request.method", params: {} } }, 405);
    if (!check && method !== "GET" && method !== "HEAD") return c.notFound();
    const live =
      method === "GET" && view.ordering && pathname === "/_order/api/live/" + view.ordering.zoneId
        ? view.ordering
        : undefined;
    const orderMenu =
      method === "GET" && view.ordering?.menu
        ? /^\/_order\/api\/menu\/([a-f0-9-]{36})\/([a-zA-Z0-9-]{2,35})$/.exec(pathname)
        : null;
    const table =
      view.ordering?.visitor && pathname === "/_order/t/" + view.ordering.visitor.code
        ? view.ordering
        : undefined;
    const asset = assets.get(pathname);
    const photo = pathname.startsWith(CUSTOMER_PHOTOS);
    const fontHash = pathname.slice(CUSTOMER_FONTS.length, -6);
    const font =
      pathname.startsWith(CUSTOMER_FONTS) &&
      pathname.endsWith(".woff2") &&
      CUSTOMER_MENU_FONT_HASH.test(fontHash);
    const [empty, address, language, detail, dishId, extra] = pathname.split("/");
    const dishPath =
      language !== undefined &&
      detail === "dish" &&
      dishId !== undefined &&
      dishId === dishId.toLowerCase() &&
      isUuid(dishId) &&
      extra === undefined;
    const page =
      pathname === "/" ||
      (empty === "" &&
        (detail === undefined || dishPath) &&
        address !== undefined &&
        isCustomerMenuAddress(address) &&
        (language === undefined || /^[a-z0-9-]+$/i.test(language)));
    if (!check && !live && !orderMenu && !table && !page && asset === undefined && !photo && !font)
      return c.notFound();
    const query = url.includes("?");
    if (query && !check && !page && !table && !live && !orderMenu) return c.notFound();

    const limits = check
      ? checks
      : live || orderMenu || table
        ? ordering
        : view.ordering && asset?.endsWith(".js")
          ? scripts
          : browsing;
    const now = performance.now();
    if (now >= limits.windowUntil) {
      limits.windowUntil = now + (check ? 60000 : 1000);
      limits.count = 0;
    }
    const busy = () =>
      c.json({ error: { code: "limit.reached", params: {} } }, 429, { "Retry-After": "1" });
    if (check && checks.active) return busy();
    if (limits.active >= MAX_ACTIVE || limits.count >= MAX_PER_SECOND)
      return c.body(null, 429, { "Retry-After": "1" });
    if (!check) limits.count++;
    limits.active++;

    const redirect = (path: string) =>
      c.body(null, 302, {
        Location: path,
        "Cache-Control": SHORT_CACHE,
      });
    const reply = (data: string | Uint8Array, contentType: string, cache: string) => {
      if (!serving()) return c.body(null, 503);
      if (Buffer.byteLength(data) > MAX_REPLY_BYTES) return c.body(null, 503);
      return new Response(typeof data === "string" ? data : new Uint8Array(data), {
        headers: {
          "Content-Type": contentType,
          "Cache-Control": cache,
          "X-Content-Type-Options": "nosniff",
          ...(table && {
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy":
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
          }),
        },
      });
    };
    const send = async () => {
      if (!(await allowed(c.req.raw))) return c.notFound();
      if (!serving()) return c.body(null, 503);
      if (check) {
        const origin = c.req.header("Origin");
        if (!origin || origin !== (await publicOrigin?.()))
          return c.json({ error: { code: "request.foreign", params: {} } }, 403);
        if (c.req.header("Authorization") !== "Bearer " + pass)
          return c.json({ error: { code: "pass.invalid", params: {} } }, 401);
        const invalid = (field: string) =>
          c.json({ error: { code: "request.invalid", params: { field } } }, 400);
        if (c.req.header("Content-Type") !== "application/json") return invalid("body");
        if (checks.count >= 20) return busy();
        checks.count++;
        const reader = c.req.raw.body?.getReader();
        if (!reader) return invalid("body");
        const chunks: Uint8Array[] = [];
        let size = 0;
        cancelRead = () => {
          void reader.cancel().catch(() => {});
        };
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 65536) {
            cancelRead();
            return c.json({ error: { code: "request.too_large", params: {} } }, 413);
          }
          chunks.push(value);
        }
        cancelRead = undefined;
        let body: unknown;
        try {
          body = JSON.parse(Buffer.concat(chunks).toString());
        } catch {
          return invalid("body");
        }
        try {
          return reply(JSON.stringify(await check(body)), "application/json", "no-store");
        } catch (error) {
          if (
            error instanceof AppError &&
            (error.code === "management.request_invalid" ||
              error.code === "options.invalid" ||
              error.code === "extras.invalid")
          )
            return invalid(error.params.field);
          throw error;
        }
      }
      if (live || orderMenu || table) {
        const origin = c.req.header("Origin");
        if (origin !== undefined && origin !== (await publicOrigin?.()))
          return c.json({ error: { code: "request.foreign", params: {} } }, 403);
        if (table) {
          const snapshot = await table.menu?.();
          if (!snapshot) return c.notFound();
          const order = { place: table.zoneId, label: table.visitor!.label, pass };
          return reply(
            renderMenu(snapshot.menu.language, snapshot.menu.name, "", { ...snapshot, order }),
            "text/html; charset=UTF-8",
            "no-store",
          );
        }
        if (orderMenu) {
          const snapshot = await view.ordering!.menu!(orderMenu[1]!, orderMenu[2]!);
          return snapshot
            ? reply(JSON.stringify(snapshot), "application/json", SHORT_CACHE)
            : c.json({ error: { code: "menu.not_current", params: {} } }, 404);
        }
        pending ??= live!.read().finally(() => {
          pending = undefined;
        });
        return reply(JSON.stringify(await pending), "application/json", "public, max-age=5");
      }
      if (asset !== undefined) {
        const bytes = await readFile(join(root, asset));
        return reply(
          bytes,
          getMimeType(asset) ?? "application/octet-stream",
          asset.startsWith("assets/") ? LONG_CACHE : SHORT_CACHE,
        );
      }
      if (font) {
        const bytes = await view.readFont(fontHash);
        return bytes === null ? c.notFound() : reply(bytes, "font/woff2", LONG_CACHE);
      }
      if (photo) {
        const bytes = await view.readPhoto(pathname);
        return bytes === null ? c.notFound() : reply(bytes, "image/webp", LONG_CACHE);
      }
      const { menus, previews, venueName } = await view.read();
      if (!serving()) return c.body(null, 503);
      if (pathname === "/") {
        const entries = [...menus.values()].map((snapshots) => snapshots.values().next().value!);
        const first = entries[0];
        if (!first) return c.notFound();
        if (query) return redirect(pathname);
        if (entries.length === 1) return redirect(`/${first.address}/${first.defaultLanguage}`);
        const links = entries
          .map(
            (s) =>
              `<li><a href="/${s.address}/${s.defaultLanguage}">${escapeHtml(s.menu.name)}</a></li>`,
          )
          .join("");
        let report = "";
        if (cloudOrigin) {
          // Never the request's own host: Cloud calls the box by its private staff name.
          const origin = await publicOrigin?.().catch(() => undefined);
          report = reportLink(cloudOrigin, origin && `${origin}/`, first.defaultLanguage);
        }
        return reply(
          renderBoxPage(
            first.defaultLanguage,
            "Menus",
            `<ul>${links}</ul>${report}`,
            report && REPORT_LINK_STYLE,
            { documentTitle: "Menus" },
          ),
          "text/html; charset=UTF-8",
          SHORT_CACHE,
        );
      }
      const snapshots = menus.get(address!);
      if (language === undefined) {
        const first = snapshots?.values().next().value;
        return first
          ? redirect(query ? pathname : `/${first.address}/${first.defaultLanguage}`)
          : c.notFound();
      }
      const snapshot = snapshots?.get(language);
      if (!snapshot) return c.notFound();
      if (query) return redirect(pathname);
      const { menu, photoUrls, logoUrl, appearance } = snapshot;
      const dish = dishPath
        ? findGuestDish(menu.members, (item) => item.dishId === dishId)
        : undefined;
      const origin = await publicOrigin?.().catch(() => undefined);
      const logo =
        logoUrl && appearance?.logoImage ? previews.get(appearance.logoImage) : undefined;
      const previewOf = (item: { image: string | null }) =>
        item.image && photoUrls[item.image] ? previews.get(item.image) : undefined;
      const firstDish = (minWidth: number) => {
        const found = findGuestDish(menu.members, (item) => {
          const preview = previewOf(item);
          return preview !== undefined && preview.width >= minWidth;
        });
        return found && previewOf(found);
      };
      const previewPhoto = dish
        ? (previewOf(dish) ?? logo)
        : logo && logo.width >= PREVIEW_CHOICE_MIN_WIDTH
          ? logo
          : (firstDish(PREVIEW_CHOICE_MIN_WIDTH) ?? logo ?? firstDish(0));
      const title = dish?.name ?? menu.name;
      const tags = previewTags(
        title,
        dish ? menu.name : venueName,
        venueName,
        origin && origin + (dish ? pathname : `/${address}/${language}`),
        origin && previewPhoto ? origin + previewPhoto.path : undefined,
      );
      const html = renderMenu(language, title, tags, { ...snapshot, cloudOrigin });
      return reply(html, "text/html; charset=UTF-8", SHORT_CACHE);
    };

    let cancelRead: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const work = send()
      .catch((error) => {
        if (codeOf(error) === "image.busy") return c.body(null, 429, { "Retry-After": "1" });
        log("warn", "server.customer_menu_read_failed", { errorCode: codeOf(error) });
        return c.body(null, 503);
      })
      .finally(() => {
        limits.active--;
      });
    try {
      return await Promise.race([
        work,
        new Promise<Response>((resolve) => {
          timer = setTimeout(() => {
            cancelRead?.();
            resolve(c.body(null, 503));
          }, REQUEST_MS);
          timer.unref();
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  });
  return app;
}

export function startCustomerMenuListener(
  config: { root: string; socketPath: string; stateDir: string; cloudOrigin?: string },
  view: PublicView,
  log: Logger,
  admitted: () => Promise<boolean>,
  serving?: () => boolean,
  publicOrigin?: () => Promise<string | undefined>,
) {
  return startCloudTlsListener(
    config.stateDir,
    { socketPath: config.socketPath },
    "customer-menu",
    log,
    (hostname) => {
      const app = createCustomerMenuApp(
        config.root,
        view,
        async (request) => request.headers.get("host") === hostname() && (await admitted()),
        log,
        serving,
        publicOrigin,
        config.cloudOrigin,
      );
      return (request, { incoming }) => {
        const socket = incoming.socket;
        const name = hostname();
        if (
          !(socket instanceof TLSSocket) ||
          name === undefined ||
          Reflect.get(socket, "servername") !== name
        )
          return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
        return app.fetch(request);
      };
    },
  );
}
