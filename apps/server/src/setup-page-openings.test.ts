import { Hono } from "hono";
import { expect, it } from "vitest";
import { createNameWait } from "@waitron/provisioning";
import { mountSetupPageOpenings } from "./setup-page-openings.js";

it.each([
  ["GET", "/", 0],
  ["GET", "/setup-api/discovery", 0],
  ["HEAD", "/", 70_000],
  ["HEAD", "/setup-api/discovery", 70_000],
])("after %s %s the wait has run %i ms, and the answer is not kept", async (method, path, ran) => {
  let now = 5_000;
  const wait = createNameWait(() => now);
  wait.restart();
  const app = new Hono();
  mountSetupPageOpenings(app, wait);
  app.get(path, (c) => c.text("page"));
  now += 70_000;

  const answer = await app.request(path, { method });

  expect(answer.status).toBe(200);
  expect(answer.headers.get("Cache-Control")).toBe("no-store");
  expect(wait.waitedMs()).toBe(ran);
});
