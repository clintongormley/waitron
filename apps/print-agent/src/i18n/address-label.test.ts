import { expect, it } from "vitest";
import { createSetupApp, type SetupDeps } from "../setup-page.js";

const setup: SetupDeps = {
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
};
const app = createSetupApp(setup);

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

it("renders the Spanish setup page without English interface text", async () => {
  const spanishApp = createSetupApp({
    ...setup,
    bluetooth: () => ({ available: false, reason: "no_controller", detail: "" }),
  });
  const response = await spanishApp.request("/", { headers: { "Accept-Language": "es-ES" } });
  expect(response.status).toBe(200);
  expect(response.headers.get("Vary")).toBe("Accept-Language");
  const html = await response.text();
  expect(html).not.toMatch(
    /Waitron print agent|Enter the address|>Name<|>Save<|Bluetooth printers can't be found/,
  );
  expect(html).toContain('<html lang="es">');
  expect(html).toContain("<title>Agente de impresión de Waitron</title>");
  expect(html).toContain("<h1>Agente de impresión de Waitron</h1>");
  expect(html).toContain("Introduce la dirección del servidor del local");
  expect(html).toContain(">Nombre</label>");
  expect(html).toContain(">Guardar</button>");
  expect(html).toContain("No se pueden encontrar impresoras Bluetooth");
  expect(html).toContain("adaptador Bluetooth");
});

it("explains the container-set address in Spanish", async () => {
  const response = await createSetupApp({ ...setup, envLocked: true }).request("/", {
    headers: { "Accept-Language": "es-ES" },
  });
  const html = await response.text();
  expect(html).toContain("La dirección del servidor está configurada en el contenedor");
  expect(html).not.toContain("set by its container");
  expect(html).not.toContain('action="/setup"');
});

it("returns a plain Spanish instruction beneath an invalid address", async () => {
  const response = await app.request("/setup", {
    method: "POST",
    headers: { "Accept-Language": "es-ES" },
    body: new URLSearchParams({ serverUrl: "ftp://box.test" }),
  });
  expect(response.status).toBe(400);
  const html = await response.text();
  expect(html).toContain('<html lang="es">');
  expect(html).toMatch(
    /<input id="serverUrl"[^>]* aria-invalid="true" aria-describedby="([^"]+)"[^>]*>\s*<p id="\1">Introduce la dirección del servidor, empezando por https:\/\/<\/p>/,
  );
  expect(html).toContain('value="ftp://box.test"');
  expect(html).not.toContain("not a valid http");
});
