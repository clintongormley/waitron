import { Hono } from "hono";
import { expect, it } from "vitest";
import { mountRemovedSparePage } from "./removed-spare-page.js";

it("links the whole Servers instruction when the main box has an HTTPS address", async () => {
  const app = new Hono();
  mountRemovedSparePage(app, {
    removed: () => true,
    mainOrigin: "https://waitron.local/",
    stage: async () => false,
    restart: () => {},
    log: () => {},
  });
  const page = await app.request("/");
  expect(page.status).toBe(200);
  expect(page.headers.get("Cache-Control")).toBe("no-store");
  expect(page.headers.get("Vary")).toBe("Accept-Language");
  expect(await page.text()).toContain(
    '<p><a href="https://waitron.local/servers" target="_blank" rel="noopener noreferrer">Open the Servers page on the main box.</a></p>',
  );
});
