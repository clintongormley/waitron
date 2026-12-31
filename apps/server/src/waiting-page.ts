import { BOX_PAGE_DISCLOSURE_STYLE } from "./box-page-disclosure-style.js";
import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { FALLBACK_LOCALE, guideLanguage, isAppError, isDashboardPath } from "@waitron/shared";
import {
  BUCKET_WAIT_WORDS,
  LIVE_BOX_WORDS,
  REPLACED_PAGE_WORDS,
  SHUTDOWN_WAIT_WORDS,
  WAITING_PAGE_WORDS,
  type WaitingUiLocale,
} from "./i18n/waiting-page.js";
import { codeOf } from "@waitron/server-kit";
import { errnoOf } from "./errno.js";
import { resolveLoginLocale } from "./login-locale.js";
import type { Logger } from "./logger.js";
import { escapeHtml } from "./html-page.js";
import { formLine, BOX_FORM_STYLE, pageLanguage, renderLogoBoxPage } from "./guide-pages.js";

/** A failure's log fields: an app error's log-only `reason` when it carries one, else its errno. */
export function failureFields(error: unknown): Record<string, string | null> {
  if (isAppError(error) && error.reason !== undefined)
    return { errorCode: codeOf(error), reason: error.reason };
  return { errorCode: codeOf(error), errno: errnoOf(error) ?? null };
}

export function otherBoxPhrase(names: readonly (string | null)[], locale: WaitingUiLocale): string {
  const text = WAITING_PAGE_WORDS[locale];
  const shown = [...new Set(names.map((name) => name ?? text.otherBox))];
  return shown.length === 0
    ? text.otherBox
    : new Intl.ListFormat(locale, { type: "conjunction" }).format(shown);
}

export const WAITING_HEADER = "X-Waitron-Waiting";

export function pageReturnPath(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  )
    return "/";
  const url = new URL(value, "http://local");
  if (
    url.origin !== "http://local" ||
    !(isDashboardPath(value) || /^\/app(?:\/|$)/.test(url.pathname))
  )
    return "/";
  return url.pathname + url.search;
}

export function leaveWhenDone(destination: string, state = "1"): string {
  return `<script>${leaveWhenDoneScript(destination, state)}</script>\n`;
}

export function leaveWhenDoneScript(destination: string, state: string): string {
  return `
(() => {
  const destination = ${JSON.stringify(destination).replaceAll("<", "\\u003c")};
  document.addEventListener("formdata", ({target}) => {
    if (target.getAttribute("action") !== "/old-box-data") return;
    const form = document.getElementById("old-box-data-email").form;
    for (const input of form.querySelectorAll('input:not([type="hidden"])'))
      input.value = "";
  });
  const ask = async () => {
    try {
      const response = await fetch(destination, { cache: "no-store", headers: { accept: "text/html" }, signal: AbortSignal.timeout(5000) });
      const waiting = response.headers.get("${WAITING_HEADER.toLowerCase()}");
      const changed = waiting && waiting !== ${JSON.stringify(state)};
      const editing = changed && waiting !== "replaced" && [...document.querySelectorAll('form input:not([type="hidden"], details:not([open]) *)')].some(input =>
        input.type === "checkbox" ? input.checked : input.value !== "");
      if (response.ok && (!waiting || (changed && !editing))) {
        if (destination === "/" && location.pathname === "/" && location.hash === "#box-guides")
          return location.reload();
        return location.replace(destination);
      }
    } catch {}
    setTimeout(ask, 5000);
  };
  setTimeout(ask, 5000);
})();
`;
}

export function renderBucketWaitingPage(locale: WaitingUiLocale, destination: string): string {
  const { title, body } = BUCKET_WAIT_WORDS[locale];
  return renderLogoBoxPage(
    locale,
    title,
    `<h1>${escapeHtml(title)}</h1>\n<p>${escapeHtml(body)}</p>\n${leaveWhenDone(destination)}`,
  );
}

const WAITING_FORM_STYLE = `${BOX_FORM_STYLE}
section:has(> .form-message:only-child) { margin: 0; padding: 0; }
main > .form-message:last-of-type, section > .form-message:only-child { margin-block-end: 0; }`;

export function renderShutdownWaitingPage(
  locale: WaitingUiLocale,
  form: string,
  destination: string,
): string {
  const { title, body } = SHUTDOWN_WAIT_WORDS[locale];
  return renderLogoBoxPage(
    locale,
    title,
    `<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(body)}</p>
${form}${leaveWhenDone(pageReturnPath(destination))}`,
    WAITING_FORM_STYLE,
  );
}

export function withBoxAddress(message: string, address: string, locale: WaitingUiLocale): string {
  if (address === WAITING_PAGE_WORDS[locale].otherBox)
    return escapeHtml(message.replace(" ({a})", ""));
  return escapeHtml(message).replace(
    "({a})",
    () => `<span class="box-name">(<strong>${escapeHtml(address)}</strong>)</span>`,
  );
}

export function openBoxButton(url: string, label: string): string {
  return `<p><a class="box-button" href="${escapeHtml(url)}">${escapeHtml(label)}</a></p>`;
}

export function foldedDownload(heading: string, content: string, open: boolean): string {
  return `<details class="others"${open ? " open" : ""}><summary>${escapeHtml(heading)}</summary>
${content}</details>\n`;
}

/** The waiting page, with `section` (escaped HTML, such as the carry-on form) below its body. */
export function renderWaitingPage(
  other: string,
  locale: WaitingUiLocale,
  section = "",
  destination = "/",
  peer?:
    | "spare"
    | {
        urls: readonly string[];
        main?: "automatic" | "manual";
        lastSale: string;
        refused: boolean;
        secure: boolean;
      },
  sale = "",
  blocked = false,
): string {
  const text = WAITING_PAGE_WORDS[locale];
  const words = LIVE_BOX_WORDS[locale];
  const live = peer === "spare" ? undefined : peer;
  const title =
    peer === "spare"
      ? text.carryOn.spareTitle
      : live
        ? live.main
          ? words.onTitle
          : text.carryOn.peerAnsweredTitle
        : text.title;
  const messageBody = peer === "spare" ? text.carryOn.spareBody : text.body;
  let body = `<p>${withBoxAddress(messageBody, other, locale)}</p>`;
  if (live) {
    const names = new Intl.ListFormat(locale).format(live.urls.map((url) => new URL(url).host));
    if (!live.main) {
      body = `<p>${withBoxAddress(text.body, names, locale)}</p>`;
    } else {
      const message = escapeHtml(words.onBody)
        .replace(
          /\[(.*?)\]/,
          `<a href="/help/${guideLanguage(locale)}/servers#remove-a-spare">$1</a>`,
        )
        .replace(
          "({a})",
          () => `<span class="box-name">(<strong>${escapeHtml(names)}</strong>)</span>`,
        );
      body = `<p>${message}</p>
${live.lastSale}${live.refused ? formLine(words.refused) : ""}`;
      section = `<h2>${escapeHtml(words.there)}</h2>
${live.urls.map((url) => openBoxButton(url, text.carryOn.openMain)).join("\n")}
<h2>${escapeHtml(words.here)}</h2>
<p>${escapeHtml(live.main === "automatic" ? words.automatic : live.secure ? words.how : text.carryOn.insecure)}</p>
${section}`;
    }
  }
  return renderLogoBoxPage(
    locale,
    title,
    `<h1>${escapeHtml(title)}</h1>
${blocked ? "" : body}
${sale}${section === "" ? "" : `<section>\n${section}</section>\n`}${leaveWhenDone(pageReturnPath(destination), live ? (live.main ?? "answered") : "1")}`,
    `${WAITING_FORM_STYLE}
${BOX_PAGE_DISCLOSURE_STYLE}
.box-name { display: inline-block; max-width: 100%; }
section > p:has(> .box-button) { margin: var(--wt-space-3) 0 0; }
details.others:not(:first-child) { margin-top: var(--wt-space-6); }
details.others > form:last-of-type { margin-block-end: var(--wt-space-4); }
summary:focus-visible { outline: var(--wt-focus-ring); outline-offset: var(--wt-focus-offset); }
h1, h2 { overflow-wrap: anywhere; }\nsection > h2:not(:first-child) { margin-top: var(--wt-space-6); }`,
  );
}

/**
 * Draws what the page shows below its body for this request (the carry-on form or why not, and the
 * download form), or a whole `page` in place of the waiting page.
 */
export type WaitingPageSection = (
  c: Context,
  other: string,
  locale: WaitingUiLocale,
  destination: string,
) => Promise<string | { page: string }>;

/** The page a person opening a box that waits for its peers sees; the addresses are read per request. */
export function waitingPageRoute(
  names: () => Promise<readonly (string | null)[]>,
  log: Logger,
  section?: WaitingPageSection,
): (app: Hono) => void {
  return (app) => {
    app.get("*", async (c, next) => {
      const path = c.req.path;
      if (
        path !== "/" &&
        (!(isDashboardPath(path) || /^\/app(?:\/|$)/.test(path)) ||
          !(c.req.header("Accept") ?? "").includes("text/html"))
      )
        return next();
      return waitingPageAnswer(c, names, log, section);
    });
  };
}

export function mountReplacementPage(app: Hono, log: Logger): void {
  waitingPageRoute(
    async () => [],
    log,
    async (_c, _other, locale) => {
      const text = REPLACED_PAGE_WORDS[locale];
      return {
        page: renderLogoBoxPage(
          locale,
          text.title,
          `<h1>${escapeHtml(text.title)}</h1>
<p>${escapeHtml(text.body)}</p>
<p>${escapeHtml(text.recovery)}</p>
<p><a href="/help/${guideLanguage(locale)}/backup-recovery#replaced-box">${escapeHtml(text.guide)}</a></p>`,
        ),
      };
    },
  )(app);
}

/** The waiting page as `waitingPageRoute` answers it, with `status` and the page's `returnTo`. */
export async function waitingPageAnswer(
  c: Context,
  names: () => Promise<readonly (string | null)[]>,
  log: Logger,
  section?: WaitingPageSection,
  status: ContentfulStatusCode = 200,
  returnTo: unknown = new URL(c.req.url).pathname + new URL(c.req.url).search,
): Promise<Response> {
  const locale = pageLanguage(
    WAITING_PAGE_WORDS,
    resolveLoginLocale(c.req.header("Accept-Language"), FALLBACK_LOCALE),
    "en-GB",
  );
  const destination = pageReturnPath(returnTo);
  c.header("Cache-Control", "no-store");
  c.header("Vary", "Accept-Language");
  c.header(WAITING_HEADER, "1");
  let shown: readonly (string | null)[] = [];
  try {
    shown = await names();
  } catch (error) {
    log("warn", "waiting_page.names_failed", { errorCode: codeOf(error) });
  }
  const other = otherBoxPhrase(shown, locale);
  let below: string | { page: string } = "";
  if (section !== undefined) {
    try {
      below = await section(c, other, locale, destination);
    } catch (error) {
      log("warn", "waiting_page.section_failed", failureFields(error));
      below = `<p>${escapeHtml(WAITING_PAGE_WORDS[locale].carryOn.unavailable)}</p>\n`;
    }
  }
  return c.html(
    typeof below === "string" ? renderWaitingPage(other, locale, below, destination) : below.page,
    status,
  );
}
