import { expect, it } from "vitest";
import { createSetupApp } from "../setup-page.js";

const app = createSetupApp({
  snapshot: async () => ({
    status: { phase: "unconfigured", serverUrl: null, current: null },
    config: null,
    joined: false,
    outOfTouch: false,
  }),
  configure: async () => true,
  beginNetworkReset: async () => true,
  cancelNetworkReset: async () => true,
  envLocked: false,
  defaultName: "Kitchen",
  now: () => 0,
});

it.each([
  ["en-GB,es;q=0.5", "en", "Box address"],
  ["es-ES", "es", "Dirección del servidor"],
  ["ca-ES,ca;q=0.9,es;q=0.8", "es", "Dirección del servidor"],
  ["ca-ES-valencia,ca-ES;q=0.9", "en", "Box address"],
  ["es;q=0,fr", "en", "Box address"],
])("shows the box address label for %s", async (preferences, language, label) => {
  const response = await app.request("/", { headers: { "Accept-Language": preferences } });
  expect(response.status).toBe(200);
  expect(await response.text()).toContain(
    `<label for="serverUrl" lang="${language}">${label}</label>`,
  );
});

it("keeps the language of the address label when the form rejects an address", async () => {
  const response = await app.request("/setup", {
    method: "POST",
    headers: { "Accept-Language": "es-ES" },
    body: new URLSearchParams({ serverUrl: "invalid" }),
  });
  expect(response.status).toBe(400);
  expect(await response.text()).toContain(
    '<label for="serverUrl" lang="es">Dirección del servidor</label>',
  );
});
