import { cors } from "hono/cors";
import type { MiddlewareHandler } from "hono";
import {
  BUILD_HEADER,
  PERSON_HEADER,
  REQUEST_ID_HEADER,
  LIVE_HEADER,
  VENUE_MODE_HEADER,
} from "@waitron/shared";
import type { OriginAllowlist } from "./allowed-origins.js";
import { DEVICE_CLOCK_HEADER, DEV_DEVICE_HEADER } from "./device-session.js";

/**
 * CORS for the venue's own origins only (#257). `origin` returning null makes
 * hono/cors emit no Allow-Origin header, so the browser blocks a stranger; an allowed origin is echoed
 * exactly (never `*` — credentials ride these requests).
 *
 * A same-origin request carries no `Origin` header: it is passed straight through, so the
 * allow-list is not read and no Vary / Allow-Credentials headers are added.
 */
export function corsForVenue(allow: OriginAllowlist): MiddlewareHandler {
  const deviceHeaders = [DEV_DEVICE_HEADER, DEVICE_CLOCK_HEADER, PERSON_HEADER, VENUE_MODE_HEADER];
  const middleware = cors({
    origin: async (origin) => ((await allow(origin)) ? origin : null),
    credentials: true,
    allowHeaders: ["content-type", ...deviceHeaders, REQUEST_ID_HEADER, LIVE_HEADER],
    exposeHeaders: [BUILD_HEADER],
    allowMethods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    maxAge: 600,
  });
  return (c, next) => (c.req.header("origin") === undefined ? next() : middleware(c, next));
}
