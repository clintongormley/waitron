import type { Context, Hono } from "hono";
import { codeOf } from "@waitron/server-kit";
import { isSupportedLocale } from "@waitron/shared";
import { isSecure } from "./encrypted-connection.js";
import { BOX_FORM_STYLE, boxPageAnswer, renderLogoBoxPage } from "./guide-pages.js";
import { escapeHtml, httpsLinkLine } from "./html-page.js";
import { resolveLoginLocale } from "./login-locale.js";
import { REMOVED_SPARE_WORDS } from "./i18n/removed-spare.js";
import type { Logger } from "./logger.js";
import { sentFromThisOrigin } from "./own-page.js";
import { formBody } from "./recovery-start-again.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";

const START_AGAIN = "/join-ended/start-again";
const CHOICE_STYLE = `
.recovery-actions { display: flex; flex-wrap: wrap; gap: var(--wt-space-3); margin-block-start: var(--wt-space-4); }
.recovery-actions button { margin-top: 0; }
`;

export function mountRemovedSparePage(
  app: Hono,
  deps: {
    removed: () => boolean;
    mainOrigin?: string;
    ownOrigin?: string;
    stage: () => Promise<boolean>;
    restart: () => void;
    log: Logger;
  },
): void {
  function draw(
    c: Context,
    step: "notice" | "confirm" | "connectionRefused" | "unavailable" | "saveFailed" | "restarting",
    status: 200 | 400 | 403 | 409 | 503 = 200,
  ) {
    if (!deps.removed()) return c.notFound();
    const chosen = c.req.query("lang");
    const locale = isSupportedLocale(chosen)
      ? chosen
      : resolveLoginLocale(c.req.header("Accept-Language"), "en-GB");
    const words = REMOVED_SPARE_WORDS[locale];
    const retryUrl = `${START_AGAIN}?lang=${locale}`;
    c.header("Vary", "Accept-Language");
    const servers = escapeHtml(words.servers);
    const url = deps.mainOrigin && URL.parse("/servers", deps.mainOrigin);
    const action =
      url && url.protocol === "https:"
        ? `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">${servers}</a>`
        : servers;
    const stop = `<a href="/?lang=${locale}">${escapeHtml(words.stop)}</a>`;
    const startAgain = `<p><a href="${retryUrl}">${escapeHtml(words.startAgain)}</a></p>`;
    let detail: string;
    if (step === "notice")
      detail = `<p>${escapeHtml(words.notice)}</p>\n<p>${action}</p>\n${startAgain}`;
    else if (step === "confirm")
      detail = `<p>${escapeHtml(words.confirm)}</p>\n<p>${escapeHtml(words.stopHelp)}</p>
<form class="box-form recovery-actions" action="${retryUrl}" method="post">
  <input type="hidden" name="lang" value="${locale}">
  <button class="secondary" type="submit" formaction="/" formmethod="get">${escapeHtml(words.stop)}</button>
  <button class="danger" type="submit" name="choice" value="reset">${escapeHtml(words.startAgain)}</button>
</form>`;
    else if (step === "saveFailed")
      detail = `<p>${escapeHtml(words.saveFailed)}</p>${startAgain}<p>${stop}</p>`;
    else {
      const secure = deps.ownOrigin && URL.parse(`/?lang=${locale}`, deps.ownOrigin);
      detail = `<p>${escapeHtml(words[step])}</p>${
        step === "connectionRefused"
          ? httpsLinkLine(secure ? secure.href : null, words.openSecure)
          : ""
      }${step === "restarting" ? "" : `<p>${stop}</p>`}`;
    }
    const heading = step === "confirm" ? words.confirmHeading : words.title;
    const page = renderLogoBoxPage(
      locale,
      heading,
      `<h1>${escapeHtml(heading)}</h1>\n${detail}`,
      step === "confirm" ? `${BOX_FORM_STYLE}${CHOICE_STYLE}` : "",
      '<meta name="color-scheme" content="light dark">\n',
    );
    return boxPageAnswer(c, page, status, "no-store", {
      inline: [],
      connectSelf: false,
      formSelf: step === "confirm",
    });
  }

  app.get("/", (c) => draw(c, "notice"));
  app.get(START_AGAIN, (c) =>
    isSecure(c) ? draw(c, "confirm") : draw(c, "connectionRefused", 403),
  );
  app.post(START_AGAIN, async (c) => {
    if (!deps.removed()) return c.notFound();
    if (!isSecure(c) || c.req.header("Origin") === undefined || !sentFromThisOrigin(c))
      return draw(c, "connectionRefused", 403);
    const form = await formBody(c).catch(() => "");
    if (new URLSearchParams(form).get("choice") !== "reset") return draw(c, "confirm", 400);
    try {
      if (!(await deps.stage())) return draw(c, "unavailable", 409);
    } catch (error) {
      deps.log("warn", "setup.reset_stage_failed", { errorCode: codeOf(error) });
      return draw(c, "saveFailed", 503);
    }
    restartAfterResponse(outgoingOf(c), deps.restart, deps.log);
    return draw(c, "restarting");
  });
}
