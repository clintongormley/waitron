import type { Hono } from "hono";
import type { NameWait } from "@waitron/provisioning";

/**
 * What a browser asks for whenever the setup page opens. Not `/setup-api/status`, which the
 * container's health check asks every ten seconds, nor `/setup-api/first-setup/status`, which
 * Provision asks.
 */
const SETUP_PAGE_OPENINGS = ["/", "/setup-api/discovery"];

/**
 * Restarts the wait for invoice numbers at each opening of the setup page. Both answers need
 * `no-store`: without it on either one, Back can show the page again and ask the box nothing.
 */
export function mountSetupPageOpenings(app: Hono, nameWait: NameWait): void {
  app.on("GET", SETUP_PAGE_OPENINGS, async (c, next) => {
    // A HEAD request runs this handler too, and opens no page.
    if (c.req.method === "GET") nameWait.restart();
    await next();
    c.header("Cache-Control", "no-store");
  });
}
