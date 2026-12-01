import type { Context, Hono } from "hono";
import { isSecure } from "./encrypted-connection.js";
import { BOX_FORM_STYLE, boxPageAnswer, renderLogoBoxPage } from "./guide-pages.js";
import { escapeHtml } from "./html-page.js";
import { resolveLoginLocale } from "./login-locale.js";
import { REMOVED_SPARE_WORDS } from "./i18n/removed-spare.js";
import type { Logger } from "./logger.js";
import { sentFromThisOrigin } from "./own-page.js";
import { formBody } from "./recovery-start-again.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";

const START_AGAIN = "/join-ended/start-again";

export function mountRemovedSparePage(
  app: Hono,
  deps: {
    removed: () => boolean;
    mainOrigin?: string;
    stage: () => Promise<boolean>;
    restart: () => void;
    log: Logger;
  },
): void {
  function draw(
    c: Context,
    step: "notice" | "confirm" | "refused" | "restarting",
    status: 200 | 400 | 403 | 409 = 200,
  ) {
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
    const stop = `<a href="/">${escapeHtml(words.stop)}</a>`;
    let detail: string;
    if (step === "notice")
      detail = `<p>${escapeHtml(words.notice)}</p>\n<p>${action}</p>\n<p><a href="${START_AGAIN}">${escapeHtml(words.startAgain)}</a></p>`;
    else if (step === "confirm")
      detail = `<p>${escapeHtml(words.confirm)}</p>
<form class="box-form" action="${START_AGAIN}" method="post"><button type="submit" name="choice" value="move">${escapeHtml(words.move)}</button> ${stop}</form>`;
    else detail = `<p>${escapeHtml(words[step])}</p>${step === "refused" ? `<p>${stop}</p>` : ""}`;
    const page = renderLogoBoxPage(
      locale,
      words.title,
      `<h1>${escapeHtml(words.title)}</h1>\n${detail}`,
      step === "confirm" ? BOX_FORM_STYLE : "",
      '<meta name="color-scheme" content="light dark">\n',
    );
    return boxPageAnswer(c, page, status, "no-store", {
      inline: [],
      connectSelf: false,
      formSelf: step === "confirm",
    });
  }

  app.get("/", (c) => draw(c, "notice"));
  app.get(START_AGAIN, (c) => (isSecure(c) ? draw(c, "confirm") : draw(c, "refused", 403)));
  app.post(START_AGAIN, async (c) => {
    if (!deps.removed()) return c.notFound();
    if (!isSecure(c) || c.req.header("Origin") === undefined || !sentFromThisOrigin(c))
      return draw(c, "refused", 403);
    const form = await formBody(c).catch(() => "");
    if (new URLSearchParams(form).get("choice") !== "move") return draw(c, "refused", 400);
    if (!(await deps.stage())) return draw(c, "refused", 409);
    restartAfterResponse(outgoingOf(c), deps.restart, deps.log);
    return draw(c, "restarting");
  });
}
