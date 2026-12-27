import type { Context, Hono } from "hono";
import {
  assertOtherSetupAllowed,
  createSetupOperationStore,
  type FirstSetupStore,
} from "@waitron/provisioning";
import { isAppError } from "@waitron/shared";
import { qrSvg } from "@waitron/shared/src/qr.js";
import { BOX_HOSTNAME } from "./box-name.js";
import { buildReachInfo } from "./box-reach.js";
import type { ServerConfig } from "./config.js";
import { boxPageAnswer, renderBoxPage } from "./guide-pages.js";
import { BOX_SCREEN } from "./i18n/box-screen-page.js";
import type { VenueNameState } from "./mdns.js";
import { ownAddressFor } from "./trust-page.js";
import { WAITING_HEADER } from "./waiting-page.js";

const STYLE = `
body { min-height: 100vh; box-sizing: border-box; padding: 4vh 4vw; display: grid; }
main { inline-size: 100%; max-inline-size: none; padding: 5vh 5vw; display: grid; grid-template-rows: auto 1fr; }
.box-page-header { border: 0; margin: 0; padding: 0; }
.box-page-header svg { inline-size: 15vw; }
.screen { display: grid; grid-template-columns: 1fr auto; gap: 5vw; align-items: center; }
.screen.alone { grid-template-columns: 1fr; text-align: center; }
h1, .other { margin: 0; text-wrap: balance; font-size: 2.6vw; line-height: 1.25; font-weight: var(--wt-font-weight-bold); }
.other { color: var(--wt-color-text-muted); font-weight: var(--wt-font-weight-medium, 500); margin-block-start: .6vw; }
.how { margin: 3vw 0 0; font-size: 1.5vw; line-height: 1.4; }
.how span { display: block; color: var(--wt-color-text-muted); }
.address { margin: .8vw 0 0; font-size: 5vw; line-height: 1.15; font-weight: var(--wt-font-weight-bold); white-space: nowrap; }
.second { margin: .4vw 0 0; font-size: 2.6vw; line-height: 1.2; }
.code { background: #fff; border-radius: var(--wt-radius-lg); padding: .5vw; }
.code svg { display: block; inline-size: 24vw; block-size: auto; }
`;
const REFRESH = `
let last;
async function update() {
  try {
    const response = await fetch("?refresh", { headers: { accept: "text/html" }, signal: AbortSignal.timeout(5000) });
    if (response.status === 204 || response.headers.has("${WAITING_HEADER}")) return location.replace("/");
    if (response.ok && response.headers.has("X-Waitron-Box-Screen")) {
      const body = await response.text();
      if (body !== last) {
        document.querySelector(".screen").outerHTML = body;
        last = body;
      }
    }
  } catch {
    // Keep the last screen while the server restarts.
  }
  setTimeout(update, 5000);
}
setTimeout(update, 5000);`;

function heading([es, en]: readonly [string, string]) {
  return `<h1>${es}</h1><p class="other" lang="en">${en}</p>`;
}

export function mountBoxScreen(
  app: Hono,
  config: Pick<ServerConfig, "stateDir" | "node">,
  fromBox: (c: Context) => boolean,
  listIpv4: () => string[],
  name: () => VenueNameState,
  store: Pick<FirstSetupStore, "read"> | "resolution",
) {
  const operations = createSetupOperationStore(config.stateDir);
  async function held() {
    try {
      if (store === "resolution" || (await operations.read())) return true;
      assertOtherSetupAllowed(await store.read());
      return false;
    } catch (error) {
      if (
        isAppError(error) &&
        (error.code === "setup.operation_conflict" ||
          error.code === "setup.attempt_invalid" ||
          error.code === "setup.attempt_conflict" ||
          error.code === "setup.attempt_uncertain")
      )
        return true;
      throw error;
    }
  }

  async function content() {
    const { qrTarget, ipUrls } = buildReachInfo({
      hostname: BOX_HOSTNAME,
      secure: false,
      port: 80,
      listIpv4,
    });
    if (!qrTarget)
      return `<div class="screen alone"><div>${heading(BOX_SCREEN.offline)}</div></div>`;
    const ip = new URL(qrTarget).hostname;
    const address = ownAddressFor(name(), ipUrls, ip)
      ? `<p class="address">${ip}</p>`
      : `<p class="address">${BOX_HOSTNAME}</p><p class="second">${ip}</p>`;
    const title = heading((await held()) ? BOX_SCREEN.busy : BOX_SCREEN.invite);
    const [es, en] = BOX_SCREEN.how;
    return `<div class="screen"><div>${title}<p class="how">${es}<span lang="en">${en}</span></p>${address}</div><div class="code">${qrSvg(qrTarget + "/setup/trust")}</div></div>`;
  }

  app.get("/box-screen", async (c) => {
    if (!fromBox(c)) return c.notFound();
    c.header("Cache-Control", "no-store");
    const refresh = c.req.query("refresh") !== undefined;
    if (config.node !== undefined) return refresh ? c.body(null, 204) : c.redirect("/");
    const body = await content();
    if (refresh) {
      c.header("X-Waitron-Box-Screen", "1");
      return c.html(body);
    }
    return boxPageAnswer(
      c,
      renderBoxPage("es", "Waitron", body, STYLE, {
        savedTheme: false,
        bodyEnd: `<script>${REFRESH}</script>`,
      }),
      200,
      "no-store",
      { inline: [REFRESH], connectSelf: true },
    );
  });
}
