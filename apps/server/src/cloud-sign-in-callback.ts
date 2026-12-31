import { createHash } from "node:crypto";
import type { Context, Hono } from "hono";
import { CLOUD_SIGN_IN_CALLBACK } from "./cloud-sign-in.js";
import { resolveLoginLocale } from "./login-locale.js";
import { cloudSignInCallbackCopy } from "./i18n/cloud-sign-in-callback.js";
import { isRemoteStaffRequest } from "./request-from-box.js";
import { BOX_PAGE_STYLE, boxLanguage, pageLanguage, renderBoxPage } from "./guide-pages.js";
import { escapeHtml } from "./html-page.js";
import { TRUST_PAGE_LOGO_STYLE } from "./trust-page-logo.js";

const hashSource = (value: string) =>
  `'sha256-${createHash("sha256").update(value).digest("base64")}'`;
const styleSources = [BOX_PAGE_STYLE, TRUST_PAGE_LOGO_STYLE].map(hashSource).join(" ");

function callbackScript(setup: boolean) {
  const tabKey = setup ? "waitron-setup-cloud-tab" : "waitron-cloud-sign-in-tab";
  const resultKey = setup ? "waitron-setup-cloud-result" : "waitron-cloud-sign-in-result";
  const scope = setup ? "setup-api" : "management-api";
  return `(async () => {
  const query = new URLSearchParams(location.search);
  history.replaceState(null, "", location.pathname);
  let outcome = "retry";
  try {
    const tab = sessionStorage.getItem("${tabKey}");
    const requestId = query.get("request_id");
    const state = query.get("state");
    const code = query.get("code");
    const error = query.get("error");
    if (tab && requestId && state && query.size === 3 && Boolean(code) !== Boolean(error)) {
      const response = await fetch("/${scope}/cloud/sign-in/return", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tab, requestId, state, ...(code ? { code } : { error }) }),
      });
      if (response.ok) outcome = "${setup ? "signed-in" : ""}";
      else if (error === "access_denied") outcome = "cancelled";
      else if (${setup} && error === "expired") outcome = "expired";
      else if (!${setup} && response.status === 409) {
        const refusal = (await response.json().catch(() => null))?.error;
        if (refusal?.code === "cloud.binding_conflict" && refusal.params?.reason === "transfer_pending")
          outcome = "transfer_pending:" + refusal.params.accountUrl;
      }
    }
  } finally {
    try {
      if (outcome) sessionStorage.setItem("${resultKey}", outcome);
    } finally {
      location.replace("${setup ? "/" : "/cloud"}");
    }
  }
})();`;
}

export function mountCloudSignInCallback(
  app: Hono,
  isAvailable: (c: Context) => boolean,
  setup = false,
) {
  const script = callbackScript(setup);
  const scriptSource = hashSource(script);
  app.get(CLOUD_SIGN_IN_CALLBACK, (c) => {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Content-Security-Policy",
      `default-src 'none'; script-src ${scriptSource}; style-src ${styleSources}; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`,
    );
    if (isRemoteStaffRequest(c) || !isAvailable(c)) return c.notFound();
    const lang = pageLanguage(
      cloudSignInCallbackCopy,
      boxLanguage(resolveLoginLocale(c.req.header("accept-language"), "en-GB")),
      "en",
    );
    const message = cloudSignInCallbackCopy[lang][setup ? "setup" : "installed"];
    return c.html(
      renderBoxPage(lang, message, `<p>${escapeHtml(message)}</p>`, "", {
        documentTitle: message,
        savedTheme: false,
        bodyEnd: `<script>${script}</script>`,
      }),
    );
  });
}
