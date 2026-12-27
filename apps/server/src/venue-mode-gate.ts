import type { MiddlewareHandler } from "hono";
import { AppError, PERSON_HEADER, VENUE_MODE_HEADER } from "@waitron/shared";
import type { OnboardingIntent } from "./trading-config.js";
import "./errors.js"; // makes `session.venue_changed` reachable (the code is constructed below)

/** Refuses a request from a till page opened for another kind of venue than this box now is. A live
 * box also refuses a till's request naming none: what it holds could come from practice. */
export function venueModeGate(mode: OnboardingIntent | undefined): MiddlewareHandler {
  return async (c, next) => {
    const named = c.req.header(VENUE_MODE_HEADER);
    const unnamed = mode === "live" && c.req.header(PERSON_HEADER) !== undefined;
    if (mode === undefined || (named === undefined ? !unnamed : named === mode)) return next();
    const { code, params } = new AppError("session.venue_changed", {});
    return c.json({ error: { code, params } }, 409);
  };
}
