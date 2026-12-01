import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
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

it("keeps the language chosen in setup for the confirmation and the restart answer", async () => {
  const app = new Hono();
  const stage = vi.fn(async () => true);
  mountRemovedSparePage(app, { removed: () => true, stage, restart: () => {}, log: () => {} });
  const origin = "https://spare.waitron.local";
  const url = `${origin}/join-ended/start-again?lang=es-ES`;
  const socket = new TLSSocket(new Socket());
  const env = { incoming: { socket } };
  const headers = { "Accept-Language": "en-GB", Origin: origin };
  try {
    const confirm = await app.request(url, { headers }, env);
    expect(confirm.status).toBe(200);
    const body = await confirm.text();
    expect(body).toContain('<html lang="es">');
    expect(body).toContain('action="/join-ended/start-again?lang=es-ES"');
    expect(body).toContain('name="lang" value="es-ES"');
    expect(body).toMatch(
      /<button[^>]+formmethod="get"[^>]*>[^<]+<\/button>\s*<button[^>]+value="move"/,
    );
    expect(stage).not.toHaveBeenCalled();
    const answer = await app.request(
      url,
      { method: "POST", headers, body: new URLSearchParams({ choice: "move" }) },
      env,
    );
    expect(answer.status).toBe(200);
    expect(await answer.text()).toContain('<html lang="es">');
    expect(stage).toHaveBeenCalledOnce();
  } finally {
    socket.destroy();
  }
});

it.each([
  ["the box holds files", async () => false, 409, "This box has kept its files."],
  [
    "the request cannot be saved",
    async () => {
      throw new Error("request could not be saved");
    },
    503,
    "This box could not save the restart request.",
  ],
])("shows a way to stop when %s", async (_condition, stage, status, message) => {
  const app = new Hono();
  const restart = vi.fn();
  mountRemovedSparePage(app, { removed: () => true, stage, restart, log: () => {} });
  const origin = "https://spare.waitron.local";
  const socket = new TLSSocket(new Socket());
  try {
    const page = await app.request(
      `${origin}/join-ended/start-again`,
      {
        method: "POST",
        headers: { Origin: origin },
        body: new URLSearchParams({ choice: "move" }),
      },
      { incoming: { socket } },
    );
    expect(page.status).toBe(status);
    const body = await page.text();
    expect(body).toContain(message);
    expect(body).toContain('<a href="/?lang=en-GB">Stop</a>');
    expect(restart).not.toHaveBeenCalled();
  } finally {
    socket.destroy();
  }
});
