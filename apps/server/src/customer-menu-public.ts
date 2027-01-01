import * as landing from "./customer-menu-front.js";
import type { DishSelection } from "./guest-payment-items.js";
import { createHash } from "node:crypto";
import { MONEY } from "./bill-allocation.js";
import { splitPress } from "./guest-split.js";
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { getMimeType } from "hono/utils/mime";
import {
  CUSTOMER_MENU_FONT_HASH,
  findGuestDish,
  guestMenuWords,
  customerMenuPath,
  parseCustomerMenuPath,
  isUuid,
  isValidEmail,
  isValidGuestCount,
  reportContentUrl,
} from "@waitron/shared";
import { codeOf } from "@waitron/server-kit";
import { startCloudTlsListener } from "./cloud-remote.js";
import { collectionShape, type CollectionRefusal } from "./collection-send.js";
import {
  CUSTOMER_FONTS,
  CUSTOMER_PHOTOS,
  sharedRead,
  type createPublicMenuView,
} from "./customer-menu-public-view.js";
import { escapeHtml } from "./html-page.js";
import type { Logger } from "./logger.js";

const VISITS = "/_order/api/visits";
const TABLE_CODE = /^[A-Za-z0-9_-]{22,43}$/;
const BILL_LINK = /^[A-Za-z0-9_-]{88}\.[A-Za-z0-9_-]{43}$/;
const PREFIX = "/_customer-menu/";
const SLOT = '<script type="application/json" id="customer-menu-data">';
const ICONS = new Set(["favicon.ico", "favicon.svg", "apple-touch-icon.png"]);
const SHORT_CACHE = "public, max-age=60";
const LONG_CACHE = "public, max-age=31536000, immutable";
const MAX_REPLY_BYTES = 2 * 1024 * 1024;
const MAX_ACTIVE = 8;
const MAX_PER_SECOND = 120;
const REQUEST_MS = 4000;
const MAX_COLLECTION_ACTIVE = 2;
// Above the 240 POSTs a minute Cloud lets one address send.
const MAX_COLLECTION_PER_MINUTE = 300;
const PREVIEW_CHOICE_MIN_WIDTH = 300;
export type TablePress = {
  submissionId: string;
  /** Only asks what its dishes would cost. */
  asking?: true;
  table: {
    what: { kind: "everything" | "amount" } | { kind: "share"; people: number } | DishSelection;
    toBill: string;
    tip: string;
    receipt: { kind: "none" } | { kind: "email"; email: string; language: string };
  } & ({ billId: string; orderId?: never } | { orderId: string; billId?: never });
};

export type PaymentPress =
  | TablePress
  | { submissionId: string; expectedTotal: string }
  | { paymentId: string; leave?: true };
export type PaymentStatus = {
  state: "starting" | "waiting" | "paid" | "stopped" | "refunded";
  declined: boolean;
  /** Present when a table payment queued an email to the address its guest typed. */
  emailQueued?: true;
};
export type PaymentReply =
  | { toBill: string }
  | { busy: true }
  | {
      payment: PaymentStatus & {
        paymentId: string;
        payUrl: string | null;
        amount: string;
        toBill: string;
        tip: string;
        stopsAt: string | null;
      };
    }
  | {
      status: CollectionRefusal["status"];
      error: { code: string; params: object };
    };

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function paymentIdField(value: unknown): value is string {
  return typeof value === "string" && value === value.toLowerCase() && isUuid(value);
}

function paymentAmount(value: unknown): value is string {
  return typeof value === "string" && MONEY.test(value) && value.at(-3) === ".";
}

function paymentChoice(value: unknown): TablePress["table"]["what"] | undefined {
  if (!object(value)) return;
  if (value.kind === "everything" || value.kind === "amount")
    return Object.keys(value).length === 1 ? { kind: value.kind } : undefined;
  if (value.kind === "share")
    return Object.keys(value).length === 2 && isValidGuestCount(value.people)
      ? { kind: value.kind, people: value.people }
      : undefined;
  if (
    value.kind !== "dishes" ||
    Object.keys(value).length !== 2 ||
    !Array.isArray(value.lines) ||
    !value.lines.length
  )
    return;
  const seen = new Set<string>();
  const lines: DishSelection["lines"] = [];
  for (const line of value.lines) {
    if (!object(line) || Object.keys(line).length !== 2) return;
    const { lineId, quantity } = line;
    if (
      !paymentIdField(lineId) ||
      seen.has(lineId) ||
      typeof quantity !== "number" ||
      quantity <= 0 ||
      !Number.isSafeInteger(Math.round(quantity * 1000)) ||
      Math.round(quantity * 1000) / 1000 !== quantity
    )
      return;
    seen.add(lineId);
    lines.push({ lineId, quantity });
  }
  return { kind: "dishes", lines };
}

function paymentPress(
  body: unknown,
  stopId: string | undefined,
  cancel: boolean,
): PaymentPress | { cancelId: string; change: boolean } | undefined {
  if (!object(body)) return;
  if (stopId) {
    if (!Object.keys(body).length) return { paymentId: stopId };
    if (Object.keys(body).length === 1 && body.leave === true)
      return { paymentId: stopId, leave: true };
    return;
  }
  const { submissionId, collection, table } = body;
  if (cancel) {
    const change = body.change === true;
    if (Object.keys(body).length !== (change ? 2 : 1) || !paymentIdField(submissionId)) return;
    return { cancelId: submissionId, change };
  }
  if (Object.keys(body).length !== 2) return;
  const { billId: asked, lines } = body;
  if (paymentIdField(asked)) {
    const what = paymentChoice({ kind: "dishes", lines });
    if (!what) return;
    const unpaid = { toBill: "0.00", tip: "0.00", receipt: { kind: "none" } } as const;
    return {
      submissionId: crypto.randomUUID(),
      asking: true,
      table: { billId: asked, what, ...unpaid },
    };
  }
  if (!paymentIdField(submissionId)) return;
  if (
    object(collection) &&
    Object.keys(collection).length === 1 &&
    paymentAmount(collection.expectedTotal)
  )
    return { submissionId, expectedTotal: collection.expectedTotal };
  if (!object(table) || Object.keys(table).length !== 5) return;
  const { billId, orderId, toBill, tip, receipt } = table;
  const what = paymentChoice(table.what);
  const target = paymentIdField(billId)
    ? { billId }
    : paymentIdField(orderId) && what?.kind === "everything"
      ? { orderId }
      : undefined;
  if (!target || !paymentAmount(toBill) || !paymentAmount(tip) || !what || !object(receipt)) return;
  const payment = { ...target, what, toBill, tip } as const;
  if (receipt.kind === "none" && Object.keys(receipt).length === 1)
    return { submissionId, table: { ...payment, receipt: { kind: receipt.kind } } };
  if (receipt.kind !== "email" || Object.keys(receipt).length !== 3) return;
  const { email, language } = receipt;
  if (
    typeof email !== "string" ||
    email.length > 320 ||
    !isValidEmail(email) ||
    typeof language !== "string" ||
    !/^[a-zA-Z0-9-]{2,35}$/.test(language)
  )
    return;
  return {
    submissionId,
    table: {
      ...payment,
      receipt: { kind: "email", email, language },
    },
  };
}

type PublicView = Pick<
  ReturnType<typeof createPublicMenuView>,
  "read" | "readPhoto" | "readFont"
> & {
  returnPayment?: (paymentId: string) => Promise<PaymentStatus | null>;
  readPayment?: (paymentId: string) => Promise<PaymentStatus | null>;
  cancelOrder?: (
    pass: string,
    submissionId: string,
    language: string | undefined,
    change: boolean,
  ) => Promise<
    | { order: object }
    | { status: 401 | 409 | 410; error: { code: string; params: Record<string, string | null> } }
    | null
  >;
  writePayment?: (
    pass: string,
    press: PaymentPress,
    origin: string,
  ) => Promise<PaymentReply | null>;
  ordering?: {
    zoneId: string;
    environment?: NonNullable<ReturnType<typeof createPublicMenuView>["ordering"]>["environment"];
    signedVisit?: NonNullable<ReturnType<typeof createPublicMenuView>["ordering"]>["signedVisit"];
    visitOrder?: NonNullable<ReturnType<typeof createPublicMenuView>["ordering"]>["visitOrder"];
    tableOrder?: NonNullable<ReturnType<typeof createPublicMenuView>["ordering"]>["tableOrder"];
    call?: NonNullable<ReturnType<typeof createPublicMenuView>["ordering"]>["call"];
    split?: NonNullable<ReturnType<typeof createPublicMenuView>["ordering"]>["split"];
    table?: NonNullable<ReturnType<typeof createPublicMenuView>["ordering"]>["table"];
    visit?: (code: string) => Promise<{ pass: string; endsAt: string; table: object } | null>;
    openBill?: NonNullable<ReturnType<typeof createPublicMenuView>["ordering"]>["openBill"];
    visitor?: { code: string; label: string } | undefined;
    read: () => Promise<object>;
    menu?: NonNullable<ReturnType<typeof createPublicMenuView>["ordering"]>["menu"];
    collection?:
      | {
          order: (
            key: string,
            language?: string,
          ) => Promise<{ order: object } | { status: 401 | 410; error: string }>;
          live: () => Promise<object>;
          check: (body: unknown) => Promise<object | CollectionRefusal>;
          send: (
            body: unknown,
            serving: () => boolean,
            language: string | undefined,
          ) => Promise<object | CollectionRefusal>;
        }
      | undefined;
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

export function createCustomerMenuApp(
  root: string,
  view: PublicView,
  allowed: (request: Request) => Promise<boolean>,
  log: Logger,
  serving = () => true,
  publicOrigin?: (orderOrigin?: string) => Promise<string | undefined>,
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
  const presses = new Map<string, number>();
  let resetAt = 0;
  function waitForPass(token: string, kind: "post" | "read" | "question" = "post") {
    const at = performance.now();
    if (at >= resetAt) {
      presses.clear();
      resetAt = at + 60000;
    }
    const key = kind + createHash("sha256").update(token).digest("hex");
    const count = presses.get(key) ?? 0;
    if (count >= { post: 20, read: 30, question: 60 }[kind])
      return Math.ceil((resetAt - at) / 1000);
    presses.set(key, count + 1);
    return 0;
  }
  const browsing = { active: 0, count: 0, windowUntil: 0 };
  const ordering = { ...browsing };
  const scripts = { ...browsing };
  const collectionChecks = { ...browsing };
  const collectionOrders = { ...browsing };
  /** Takes a place, or says how many seconds until there may be one. */
  const takeCollectionPlace = (places: typeof browsing) => {
    const now = performance.now();
    if (now >= places.windowUntil) {
      places.windowUntil = now + 60000;
      places.count = 0;
    }
    if (places.count >= MAX_COLLECTION_PER_MINUTE)
      return Math.ceil((places.windowUntil - now) / 1000);
    if (places.active >= MAX_COLLECTION_ACTIVE) return 1;
    places.count++;
    places.active++;
    return 0;
  };
  const zoneLive = view.ordering && sharedRead(view.ordering.read);
  app.all("*", async (c) => {
    const { method, url } = c.req.raw;
    const { pathname } = new URL(url);
    c.header("Cache-Control", "no-store");
    const returning =
      method === "GET" &&
      view.returnPayment &&
      /^\/_order\/back\/([a-f0-9-]+)$/.exec(pathname)?.[1];
    if (returning && !isUuid(returning)) return c.notFound();
    const paymentId =
      view.readPayment && /^\/_order\/api\/payments\/([a-f0-9-]+)$/.exec(pathname)?.[1];
    if (paymentId && !isUuid(paymentId)) return c.notFound();
    const stopId =
      view.writePayment && /^\/_order\/api\/payments\/([a-f0-9-]+)\/stop$/.exec(pathname)?.[1];
    if (stopId && !isUuid(stopId)) return c.notFound();
    const cancel = pathname === "/_order/api/cancel" && view.cancelOrder !== undefined;
    const write = cancel || (view.writePayment && (stopId || pathname === "/_order/api/payments"));
    const paymentRoute = returning || paymentId || write;
    const collection = view.ordering?.collection;
    const tableOrder = view.ordering?.tableOrder;
    const token = /^Bearer (.+)$/i.exec(c.req.header("Authorization") ?? "")?.[1];
    const lineId = tableOrder && /^\/_order\/api\/dishes\/([a-f0-9-]+)$/.exec(pathname)?.[1];
    if (lineId && !isUuid(lineId)) return c.notFound();
    const visitOrder = view.ordering?.visitOrder;
    const order = visitOrder && /^\/_order\/api\/orders\/([a-f0-9-]+)(\/withdraw)?$/.exec(pathname);
    if (order && !isUuid(order[1]!)) return c.notFound();
    const withdraw = !!order?.[2];
    const orders = (collection || tableOrder) && pathname === "/_order/api/orders";
    const checking = (collection || tableOrder) && pathname === "/_order/api/check";
    const withoutPass = order || lineId || orders || checking;
    const unavailable = () => {
      if (!paymentRoute && !withoutPass) return c.body(null, 503);
      c.header("Retry-After", "1");
      return c.json({ error: { code: "venue.unavailable", params: {} } }, 503);
    };
    const visit = pathname === VISITS ? view.ordering?.visit : undefined;
    const call = pathname === "/_order/api/call" ? view.ordering?.call : undefined;
    const split = pathname === "/_order/api/split" ? view.ordering?.split : undefined;
    const tablePress = call || split;
    const post = lineId || checking || orders || visit || tablePress || withdraw;
    const tableRead = /^\/_order\/api\/table(?:\/([^/]+))?$/.exec(pathname);
    const refresh = tableRead ? view.ordering?.table : undefined;
    if ((refresh || (order && !withdraw)) && method !== "GET")
      return c.json({ error: { code: "request.method", params: {} } }, 405);
    if (post && method !== "POST")
      return c.json({ error: { code: "request.method", params: {} } }, 405);
    if (!paymentRoute && !post && method !== "GET" && method !== "HEAD") return c.notFound();
    const live =
      method === "GET" && view.ordering && pathname === "/_order/api/live/" + view.ordering.zoneId
        ? zoneLive
        : undefined;
    const readOrder =
      method === "GET" && pathname === "/_order/api/order" ? collection?.order : undefined;
    const collectionLive =
      method === "GET" && pathname === "/_order/api/live/collect" ? collection?.live : undefined;
    const orderMenu =
      method === "GET" && view.ordering?.menu
        ? /^\/_order\/api\/menu\/([a-f0-9-]{36})\/([a-zA-Z0-9-]{2,35})$/.exec(pathname)
        : null;
    const orderLink = /^\/_order\/o\/[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/.test(pathname);
    const page = parseCustomerMenuPath(pathname);
    const collect =
      !!page?.ordering || pathname === "/_order/collect" || (!!collection && orderLink);
    const table =
      view.ordering?.visitor &&
      (view.ordering.visit
        ? (pathname.startsWith("/_order/t/") &&
            TABLE_CODE.test(pathname.slice("/_order/t/".length))) ||
          (pathname.startsWith("/_order/o/") && BILL_LINK.test(pathname.slice("/_order/o/".length)))
        : pathname === "/_order/t/" + view.ordering.visitor.code)
        ? view.ordering
        : undefined;
    const asset = assets.get(pathname);
    const photo = pathname.startsWith(CUSTOMER_PHOTOS);
    const fontHash = pathname.slice(CUSTOMER_FONTS.length, -6);
    const font =
      pathname.startsWith(CUSTOMER_FONTS) &&
      pathname.endsWith(".woff2") &&
      CUSTOMER_MENU_FONT_HASH.test(fontHash);
    const front = page && !page.address && !page.list && !page.ordering;
    let signal = false;
    let availability: landing.CollectionLive | undefined;
    let departments: landing.CollectionLive[] = [];
    let selected: landing.CollectionLive | undefined;
    const orderRequest =
      paymentRoute ||
      order ||
      readOrder ||
      refresh ||
      post ||
      live ||
      collectionLive ||
      orderMenu ||
      collect ||
      table;
    if (!orderRequest && !page && asset === undefined && !photo && !font) return c.notFound();
    const query = url.includes("?");
    if (query && !orderRequest && !page) return c.notFound();

    const limits = orderRequest
      ? ordering
      : view.ordering && asset?.endsWith(".js")
        ? scripts
        : browsing;
    const now = performance.now();
    if (now >= limits.windowUntil) {
      limits.windowUntil = now + 1000;
      limits.count = 0;
    }
    const busy = (seconds = 1) =>
      c.json({ error: { code: "limit.reached", params: {} } }, 429, {
        "Retry-After": String(seconds),
      });
    // Leave room for new menu visits even when several guests scroll through photos together.
    const share = photo ? 0.75 : 1;
    if (limits.active >= MAX_ACTIVE * share || limits.count >= MAX_PER_SECOND * share)
      return paymentRoute || withoutPass ? busy() : c.body(null, 429, { "Retry-After": "1" });
    limits.count++;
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
          ...((table || collect || returning || orderLink || (front && availability)) && {
            ...((table || returning || orderLink) && { "X-Robots-Tag": "noindex" }),
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy":
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
          }),
        },
      });
    };
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let expired = false;
    const invalid = () =>
      c.json({ error: { code: "request.invalid", params: { field: "body" } } }, 400);
    const readOrderBody = async (maxBytes: number) => {
      if (c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return invalid();
      if (expired) return unavailable();
      const tooLarge = () => c.json({ error: { code: "request.too_large", params: {} } }, 413);
      if (Number(c.req.header("content-length")) > maxBytes) return tooLarge();
      reader = c.req.raw.body?.getReader();
      if (!reader) return invalid();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const part = await reader.read();
          if (expired) return unavailable();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > maxBytes) {
            void reader.cancel().catch(() => {});
            return tooLarge();
          }
          chunks.push(part.value);
        }
      } finally {
        reader.releaseLock();
        reader = undefined;
      }
      try {
        return { body: JSON.parse(Buffer.concat(chunks).toString()) as unknown };
      } catch {
        return invalid();
      }
    };
    const send = async () => {
      if (!(await allowed(c.req.raw))) return c.notFound();
      if (!serving()) return unavailable();
      signal = !!front || !!page?.ordering || pathname === "/_order/collect";
      if ((signal || orderLink) && collection) {
        const live = (await collection.live()) as typeof availability | landing.CollectionLive[];
        if (!serving()) return unavailable();
        if (Array.isArray(live)) {
          departments = live;
          availability = live[0];
        } else if (live?.ordering && live.ordering.state !== "off") availability = live;
      }
      if (collect && !collection) return c.notFound();
      if (page?.ordering) {
        const target = landing.collectionDestination(page, availability, departments);
        if (!target) return c.notFound();
        if (query || target.canonical !== pathname) return redirect(target.canonical);
        selected = target.selected;
      }
      if (write) {
        if (method !== "POST")
          return c.json({ error: { code: "request.method", params: {} } }, 405);
        const origin = c.req.header("Origin");
        if (!origin || origin !== (await publicOrigin?.(origin)))
          return c.json({ error: { code: "request.foreign", params: {} } }, 403);
        const pass = /^Bearer ([a-z0-9_.-]{16,512})$/i.exec(
          c.req.header("authorization") ?? "",
        )?.[1];
        if (!pass) return c.json({ error: { code: "pass.invalid", params: {} } }, 401);
        const resultBody = await readOrderBody(65536);
        if (resultBody instanceof Response) return resultBody;
        const press = paymentPress(resultBody.body, stopId, cancel);
        if (!press) return invalid();
        const question = "asking" in press;
        const wait = waitForPass(pass, question ? "question" : "post");
        if (wait) return busy(wait);
        if (!serving()) return unavailable();
        const result =
          "cancelId" in press
            ? await view.cancelOrder!(
                pass,
                press.cancelId,
                c.req.header("Accept-Language"),
                press.change,
              )
            : await view.writePayment!(pass, press, origin);
        if (!result || !serving()) return unavailable();
        if ("busy" in result) return busy();
        if ("error" in result) return c.json({ error: result.error }, result.status);
        return c.json("order" in result ? result.order : result);
      }
      if (returning && view.returnPayment) {
        const payment = await view.returnPayment(returning);
        if (!serving()) return unavailable();
        if (!payment) return c.notFound();
        const snapshot =
          collection &&
          (await view.ordering?.menu?.(undefined, undefined, true).catch(() => undefined));
        const replyLive = snapshot && (await collection?.live().catch(() => undefined));
        const live: unknown = Array.isArray(replyLive) ? replyLive[0] : replyLive;
        const name =
          object(live) && object(live.venue) && typeof live.venue.name === "string"
            ? live.venue.name
            : undefined;
        if (!serving()) return unavailable();
        return reply(
          renderMenu("en", name ?? "Waitron", "", {
            ...(snapshot &&
              name && {
                venue: {
                  ...snapshot,
                  photoUrls: {},
                  menu: {
                    name,
                    language: snapshot.menu.language,
                    languages: snapshot.menu.languages,
                    members: [],
                  },
                },
              }),
            payment: { paymentId: returning, state: payment.state, declined: payment.declined },
          }),
          "text/html; charset=UTF-8",
          "no-store",
        );
      }
      if (paymentId && view.readPayment) {
        if (method !== "GET") return c.json({ error: { code: "request.method", params: {} } }, 405);
        const payment = await view.readPayment(paymentId);
        if (!serving()) return unavailable();
        if (!payment) return c.json({ error: { code: "payment.unknown", params: {} } }, 404);
        const { state, declined, emailQueued } = payment;
        return c.json({ version: 1, state, declined, emailQueued });
      }
      const answered = (result: object | CollectionRefusal) => {
        if (!("error" in result))
          return reply(JSON.stringify(result), "application/json", "no-store");
        return result.status === 503
          ? unavailable()
          : c.json({ error: result.error }, result.status);
      };
      if (post && !tablePress && !withdraw) {
        const origin = c.req.header("Origin");
        if (!origin || origin !== (await publicOrigin?.(origin)))
          return c.json({ error: { code: "request.foreign", params: {} } }, 403);
        const invalid = (field: string) =>
          c.json({ error: { code: "request.invalid", params: { field } } }, 400);
        const type = c.req.header("Content-Type");
        const signed = !visit && tableOrder && token;
        if (signed && !(await view.ordering!.signedVisit!(token)))
          return c.json({ error: { code: "pass.invalid", params: {} } }, 401);
        if (visit && type?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
          return invalid("Content-Type");
        }
        const resultBody = await readOrderBody(65536);
        if (resultBody instanceof Response) return resultBody;
        const { body } = resultBody;
        if (visit) {
          const { tableCode: code, billLink: link } = object(body) ? body : {};
          if (link !== undefined) {
            const opened =
              typeof link === "string" && BILL_LINK.test(link)
                ? await view.ordering!.openBill?.(link, c.req.header("Accept-Language"))
                : undefined;
            return opened
              ? reply(JSON.stringify(opened), "application/json", "no-store")
              : c.json({ error: { code: "pass.invalid", params: {} } }, 401);
          }
          if (typeof code !== "string" || !TABLE_CODE.test(code)) return invalid("tableCode");
          const result = await visit(code);
          return result
            ? reply(JSON.stringify(result), "application/json", "no-store")
            : c.json({ error: { code: "table.code_unknown", params: {} } }, 404);
        }
        const named = object(body) ? body : {};
        if (!lineId && signed && (named.table === undefined || named.collection !== undefined))
          return invalid("table");
        const forTable =
          !collection ||
          (named.collection === undefined && (checking || named.table !== undefined));
        if (
          tableOrder &&
          (lineId || (named.table !== undefined && named.collection === undefined))
        ) {
          if (!signed) return c.json({ error: { code: "pass.invalid", params: {} } }, 401);
          const wait = waitForPass(token);
          if (wait) return busy(wait);
          const result = await tableOrder(
            token,
            body,
            orders || lineId ? serving : undefined,
            c.req.header("Accept-Language"),
            lineId,
          );
          return serving() ? answered(result) : unavailable();
        }
        if (forTable) return c.json({ error: { code: "pass.invalid", params: {} } }, 401);
        const malformed = await collectionShape(body, !checking);
        if (malformed) return answered(malformed);
        const places = checking ? collectionChecks : collectionOrders;
        const wait = takeCollectionPlace(places);
        if (wait) return busy(wait);
        try {
          const result = await (checking
            ? collection.check(body)
            : collection.send(body, serving, c.req.header("Accept-Language")));
          return serving() ? answered(result) : unavailable();
        } finally {
          places.active--;
        }
      }
      if (
        order ||
        tablePress ||
        refresh ||
        readOrder ||
        live ||
        collectionLive ||
        orderMenu ||
        collect ||
        table
      ) {
        const origin = c.req.header("Origin");
        if (
          ((tablePress || withdraw) && !origin) ||
          (origin !== undefined && origin !== (await publicOrigin?.(origin)))
        )
          return c.json({ error: { code: "request.foreign", params: {} } }, 403);
        if (order || refresh || tablePress || readOrder) {
          const pass = token;
          if (!pass) return c.json({ error: { code: "pass.invalid", params: {} } }, 401);
          const wait = waitForPass(pass, tablePress || withdraw ? "post" : "read");
          if (wait) return busy(wait);
          if (readOrder) {
            const result = await readOrder(pass, c.req.header("Accept-Language"));
            if ("error" in result)
              return c.json({ error: { code: result.error, params: {} } }, result.status);
            return reply(JSON.stringify(result.order), "application/json", "no-store");
          }
          if (order) {
            let approved = false;
            if (withdraw && c.req.raw.body) {
              const parsed = await readOrderBody(65536);
              if (parsed instanceof Response) return parsed;
              approved = (parsed.body as { approved?: unknown } | null)?.approved === true;
            }
            return answered(await visitOrder(pass, order[1]!, withdraw, approved));
          }
          const language = c.req.header("Accept-Language");
          let result;
          if (tablePress) {
            const invalid = (field: string) =>
              c.json({ error: { code: "request.invalid", params: { field } } }, 400);
            if (
              c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase() !==
              "application/json"
            )
              return invalid("Content-Type");
            const parsed = await readOrderBody(65536);
            if (parsed instanceof Response) return parsed;
            if (split) {
              const press = splitPress(parsed.body);
              if ("field" in press) return invalid(press.field);
              result = await split(pass, press, language);
            } else {
              const body = parsed.body as { what?: unknown; billId?: unknown } | null;
              if (body?.what !== "waiter" && body?.what !== "bill") return invalid("what");
              if (body.billId !== null && (typeof body.billId !== "string" || !body.billId))
                return invalid("billId");
              result = await call!(pass, body.what, body.billId ?? undefined, language);
            }
          } else result = await refresh!(pass, tableRead?.[1], language);
          if ("error" in result)
            return c.json(
              {
                error: {
                  code: result.error,
                  params:
                    result.status === 400
                      ? { field: result.field }
                      : result.status === 409
                        ? { billId: result.billId }
                        : {},
                },
              },
              result.status,
            );
          return reply(
            JSON.stringify(tablePress ? result : result.table),
            "application/json",
            "no-store",
          );
        }
        if ((collect && (!page?.ordering || selected)) || table) {
          const id = orderLink
            ? undefined
            : ((departments.length ? selected : availability)?.departmentId ?? undefined);
          const snapshot = await view.ordering!.menu?.(undefined, page?.language, collect, id);
          if (!snapshot) return c.notFound();
          const environment = await view.ordering!.environment?.();
          const venueName = table ? undefined : availability?.venue?.name;
          const order = !table
            ? { place: "collect", label: "Collection", departmentId: id, venueName }
            : {
                place: table.zoneId,
                label: table.visitor!.label,
                visit: table.visit && true,
                tablePay: table.visit && view.writePayment && view.readPayment && true,
              };
          return reply(
            renderMenu(snapshot.menu.language, venueName ?? snapshot.menu.name, "", {
              ...snapshot,
              order: { ...order, ...(environment && { environment }) },
            }),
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
        const read = collectionLive ?? live;
        if (read)
          return reply(JSON.stringify(await read()), "application/json", "public, max-age=5");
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
      const { menus, previews, venueName, venueAddress, frontStyle } = await view.read();
      if (!serving()) return c.body(null, 503);
      if (!page) return c.notFound();
      const { address, dishId } = page;
      const firstMenu = menus.values().next().value;
      const defaultLanguage =
        availability?.defaultLanguage ?? firstMenu?.values().next().value?.defaultLanguage;
      if (!defaultLanguage) return c.notFound();
      const language = page.language ?? defaultLanguage;
      if (address === undefined || page.ordering) {
        const entries = page.ordering
          ? []
          : [...menus.values()].flatMap((snapshots) => snapshots.get(language) ?? []);
        const first = entries[0];
        if (availability ? !availability.languages.includes(language) : !first) return c.notFound();
        if (query) return redirect(pathname);
        const list = customerMenuPath(defaultLanguage, undefined, page.language);
        if (page.list && list !== pathname) return redirect(list);
        if (!availability && entries.length === 1 && first)
          return redirect(customerMenuPath(defaultLanguage, first.address, language));
        const front = landing.frontSnapshot(
          availability,
          language,
          entries,
          venueName,
          venueAddress,
          availability ? cloudOrigin : undefined,
          departments,
          page.ordering,
        );
        // Cloud reaches the box by its private staff name.
        const origin =
          !availability && cloudOrigin ? await publicOrigin?.().catch(() => undefined) : undefined;
        const reportUrl =
          !availability && cloudOrigin
            ? reportContentUrl(
                cloudOrigin,
                origin && origin + pathname,
                guestMenuWords(language, defaultLanguage).language,
              )
            : undefined;
        return reply(
          renderMenu(language, front.name, "", { front: { ...front, ...frontStyle, reportUrl } }),
          "text/html; charset=UTF-8",
          availability ? "no-store" : SHORT_CACHE,
        );
      }
      const snapshot = menus.get(address)?.get(language);
      if (!snapshot) return c.notFound();
      if (query) return redirect(pathname);
      const canonical =
        customerMenuPath(defaultLanguage, address, page.language) +
        (dishId ? `/dish/${dishId}` : "");
      if (canonical !== pathname) return redirect(canonical);
      const menuPath = customerMenuPath(defaultLanguage, address, language);
      if (!page.language) return redirect(menuPath);
      const { menu, photoUrls, logoUrl, appearance } = snapshot;
      const dish = dishId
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
        origin && origin + (dish ? pathname : menuPath),
        origin && previewPhoto ? origin + previewPhoto.path : undefined,
      );
      const html = renderMenu(language, title, tags, { ...snapshot, cloudOrigin });
      return reply(html, "text/html; charset=UTF-8", SHORT_CACHE);
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const work = send()
      .then((response) => {
        if (signal && [200, 302, 404].includes(response.status)) {
          response.headers.set(
            "X-Waitron-Collection",
            availability || departments.length ? "1" : "0",
          );
          const phone =
            availability?.venue.phone?.trim() ||
            departments.map((item) => item.venue.phone?.trim()).find(Boolean);
          if (phone) response.headers.set("X-Waitron-Collection-Phone", phone);
        }
        return response;
      })
      .catch((error) => {
        if (codeOf(error) === "image.busy") return c.body(null, 429, { "Retry-After": "1" });
        log("warn", "server.customer_menu_read_failed", { errorCode: codeOf(error) });
        if (
          tableOrder &&
          token &&
          (orders || checking || lineId) &&
          ["station.no_default", "station.no_replacement"].includes(codeOf(error) ?? "")
        )
          return c.json(
            { error: { code: "ordering.not_open", params: { state: "off", opensAt: null } } },
            409,
          );
        return unavailable();
      })
      .finally(() => {
        if (!write && !returning) limits.active--;
      });
    try {
      return await Promise.race([
        work,
        new Promise<Response>((resolve) => {
          timer = setTimeout(() => {
            expired = true;
            void reader?.cancel().catch(() => {});
            resolve(unavailable());
          }, REQUEST_MS);
          timer.unref();
        }),
      ]);
    } finally {
      clearTimeout(timer);
      if (write || returning) limits.active--;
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
  publicOrigin?: (orderOrigin?: string) => Promise<string | undefined>,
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
