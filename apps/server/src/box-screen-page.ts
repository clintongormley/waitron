import type { Context, Hono } from "hono";
import {
  assertOtherSetupAllowed,
  createSetupOperationStore,
  type FirstSetupStore,
} from "@waitron/provisioning";
import { qrSvg } from "@waitron/shared/src/qr.js";
import { BOX_HOSTNAME } from "./box-name.js";
import { buildReachInfo } from "./box-reach.js";
import type { ServerConfig } from "./config.js";
import { BOX_LANGUAGES, boxLanguageRow, boxPageAnswer, renderBoxPage } from "./guide-pages.js";
import { BOX_SCREEN } from "./i18n/box-screen-page.js";
import type { VenueNameState } from "./mdns.js";
import { WAITING_HEADER } from "./waiting-page.js";

const STYLE = `
body { min-height: 100vh; box-sizing: border-box; padding: 4vh 4vw; display: grid; }
main { inline-size: 100%; max-inline-size: none; padding: 5vh 5vw; display: grid; grid-template-rows: auto 1fr; }
.box-page-header { border: 0; margin: 0; padding: 0; }
.box-page-header svg { inline-size: 15vw; }
.screen { display: grid; grid-template-columns: 1fr auto; gap: 5vw; align-items: center; }
.box-languages { font-size: 1.25vw; gap: 1.6vw; align-items: center; }
.box-languages button { min-width: var(--wt-tap-min); min-height: var(--wt-tap-min); }
@media (max-width: 40rem) {
  .box-languages { font-size: .8125rem; flex-wrap: wrap; column-gap: 8px; row-gap: 0; }
}
.screen.alone { grid-template-columns: 1fr; }
h1 { margin: 0; text-wrap: balance; font-size: 2.8vw; line-height: 1.25; font-weight: var(--wt-font-weight-bold); }
.how { margin: 1.6vw 0 0; font-size: 1.7vw; line-height: 1.4; }
.screen span { display: none; }
${BOX_LANGUAGES.map(({ code }) => `html[lang="${code}"] .screen span[lang="${code}"] { display: inline; }`).join("\n")}
.address { margin: .8vw 0 0; font-size: 5vw; line-height: 1.15; font-weight: var(--wt-font-weight-bold); white-space: nowrap; }
.second { margin: .4vw 0 0; font-size: 2.6vw; line-height: 1.2; }
.code { background: #fff; border-radius: var(--wt-radius-lg); padding: .5vw; }
.code svg { display: block; inline-size: 24vw; block-size: auto; }
`;
const REFRESH = `
const nav = document.querySelector(".box-languages");
const buttons = [...nav.querySelectorAll("button")];
for (const button of buttons) button.addEventListener("click", () => {
  document.documentElement.lang = button.lang;
  nav.setAttribute("aria-label", button.dataset.navLabel);
  for (const choice of buttons) choice.setAttribute("aria-pressed", String(choice === button));
});
document.addEventListener("keydown", event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const current = buttons.findIndex(button => button.lang === document.documentElement.lang);
  const next = buttons[(current + step + buttons.length) % buttons.length];
  if (nav.contains(document.activeElement)) next.focus();
  next.click();
});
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

function translated(key: keyof (typeof BOX_SCREEN)["es-ES"]) {
  return BOX_LANGUAGES.map(
    ({ code }) => `<span lang="${code}">${BOX_SCREEN[code][key]}</span>`,
  ).join("");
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
    } catch {
      // Only invite a new setup when both records rule out one in progress.
      return true;
    }
  }

  async function content() {
    const { qrTarget } = buildReachInfo({
      hostname: BOX_HOSTNAME,
      secure: false,
      port: 80,
      listIpv4,
    });
    if (!qrTarget)
      return `<div class="screen alone"><div><h1>${translated("offline")}</h1></div></div>`;
    const ip = new URL(qrTarget).hostname;
    const address =
      name() !== "no-other-box"
        ? `<p class="address">${ip}</p>`
        : `<p class="address">${BOX_HOSTNAME}</p><p class="second">${ip}</p>`;
    const title = translated((await held()) ? "busy" : "invite");
    return `<div class="screen"><div><h1>${title}</h1><p class="how">${translated("how")}</p>${address}</div><div class="code">${qrSvg(qrTarget + "/setup/trust")}</div></div>`;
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
      renderBoxPage("es-ES", "Waitron", body, STYLE, {
        header: boxLanguageRow("es-ES"),
        savedTheme: false,
        bodyEnd: `<script>${REFRESH}</script>`,
      }),
      200,
      "no-store",
      { inline: [REFRESH], connectSelf: true },
    );
  });
}
