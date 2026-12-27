import { Hono } from "hono";
import { expect, it } from "vitest";
import type { OnboardingIntent } from "./trading-config.js";
import { corsForVenue } from "./cors.js";
import { venueModeGate } from "./venue-mode-gate.js";

const TILL = "https://till.deli.test";
const PERSON = { "x-waitron-person": "4f9b0c1e-1d6e-4b27-8d0c-6f1f6f0b7f10" };
const named = (mode: string) => ({ "x-waitron-venue-mode": mode });

function boxApp(box: OnboardingIntent | undefined): Hono {
  const app = new Hono();
  app.use(
    "/api/*",
    corsForVenue(async (origin) => origin === TILL),
  );
  app.use("/api/*", venueModeGate(box));
  app.post("/api/working-orders", (c) => c.json({}));
  return app;
}

function answerOf(box: OnboardingIntent | undefined, headers: Record<string, string>) {
  return boxApp(box).request("/api/working-orders", { method: "POST", headers });
}

it.each<[OnboardingIntent | undefined, string, Record<string, string>, number]>([
  ["live", "practice's mode", named("prepare"), 409],
  ["live", "a demo's mode", named("demo"), 409],
  ["live", "a person and no mode", PERSON, 409],
  ["live", "a person and its own mode", { ...PERSON, ...named("live") }, 200],
  ["live", "neither", {}, 200],
  ["prepare", "live's mode", { ...PERSON, ...named("live") }, 409],
  ["prepare", "a person and no mode", PERSON, 200],
  [undefined, "a person and no mode", PERSON, 200],
  [undefined, "practice's mode", { ...PERSON, ...named("prepare") }, 200],
])("a %s box answers a request naming %s", async (box, _naming, headers, status) => {
  expect((await answerOf(box, headers)).status).toBe(status);
});

it("refuses a till on another of the venue's addresses with an answer its browser lets it read", async () => {
  const answer = await answerOf("live", { ...PERSON, ...named("prepare"), origin: TILL });
  expect(answer.status).toBe(409);
  expect(answer.headers.get("access-control-allow-origin")).toBe(TILL);
  expect(await answer.json()).toEqual({ error: { code: "session.venue_changed", params: {} } });
});

it("lets that till send the mode's header", async () => {
  const preflight = await boxApp("live").request("/api/working-orders", {
    method: "OPTIONS",
    headers: { origin: TILL, "access-control-request-method": "POST" },
  });
  expect(preflight.headers.get("access-control-allow-headers")).toContain("x-waitron-venue-mode");
});
