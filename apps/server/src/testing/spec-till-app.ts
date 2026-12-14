import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { persons } from "@waitron/db";
import { loginWithPin } from "@waitron/identity";
import { mountTillApi } from "../till-api.js";
import { inTx } from "./party-venue.js";
import { sessionCookieForTest } from "./session-device.js";
import { specDeps, type SpecVenue } from "./set-menu-spec-fixture.js";

/** The till API mounted for the set-menu venue, with the owner's session cookie and id. */
export async function specTillApp(spec: SpecVenue) {
  const { venue } = spec;
  const { token, personId } = await inTx(venue, async (tx) => {
    const [owner] = await tx
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    const login = await loginWithPin(tx, {
      deviceId: venue.cfg.origin.deviceId,
      personId: owner!.id,
      pin: "1234",
    });
    return { token: login.token, personId: owner!.id };
  });
  const app = new Hono();
  mountTillApi(
    app,
    { ...specDeps(spec), cfg: venue.cfg, venueLocale: "es-ES", secureCookies: false },
    () => {},
  );
  return { app, cookie: await sessionCookieForTest(venue.db, token), personId };
}
