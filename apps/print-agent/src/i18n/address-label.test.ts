import type { AgentSetupSnapshot, AgentStatus } from "@waitron/print-agent";
import { expect, it } from "vitest";
import { createSetupApp, type SetupDeps } from "../setup-page.js";
import { setupPageWords } from "./setup-page.js";

const box = "https://box.test";
const spanish = { "Accept-Language": "es-ES" };
const englishCopy = Object.entries(setupPageWords.en)
  .flatMap(([key, value]) => (key !== "lang" && typeof value === "string" ? [value] : []))
  .concat(Object.values(setupPageWords.en.bluetoothReason), "Can't reach", "Resetting in");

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
  ["ca-ES,ca;q=0.9,es;q=0.8", "ca-ES", setupPageWords["ca-ES"].addressLabel],
  ["ca-ES-valencia,ca-ES;q=0.9", "ca-ES-valencia", setupPageWords["ca-ES-valencia"].addressLabel],
  ["es;q=0,fr", "en", "Box address"],
])("shows the box address label for %s", async (preferences, language, label) => {
  const response = await app.request("/", { headers: { "Accept-Language": preferences } });
  expect(response.status).toBe(200);
  expect(await response.text()).toContain(
    `<label for="serverUrl" lang="${language}">${label} <span class="required" aria-hidden="true">*</span></label>`,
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
    '<label for="serverUrl" lang="es">Dirección del servidor <span class="required" aria-hidden="true">*</span></label>',
  );
});

it("renders the Spanish setup page without English interface text", async () => {
  const spanishApp = createSetupApp({
    ...setup,
    bluetooth: () => ({ available: false, reason: "no_controller", detail: "" }),
  });
  const response = await spanishApp.request("/", { headers: spanish });
  expect(response.status).toBe(200);
  expect(response.headers.get("Vary")).toBe("Accept-Language");
  const html = await response.text();
  for (const text of englishCopy) expect(html).not.toContain(text);
  expect(html).toContain('<html lang="es">');
  expect(html).toContain("<title>Agente de impresión de Waitron</title>");
  expect(html).toContain("<h1>Agente de impresión de Waitron</h1>");
  expect(html).toContain("Introduce la dirección del servidor del local");
  expect(html).toContain(">Nombre</label>");
  expect(html).toContain(">Guardar</button>");
  expect(html).toContain(
    "<p>No se pueden encontrar impresoras Bluetooth: el agente no detecta ningún adaptador Bluetooth.</p>",
  );
});

const connectionStates: {
  state: Pick<AgentStatus, "phase" | "verificationCode" | "lastError" | "lastJobAt">;
  words: string;
  snapshot?: Partial<Pick<AgentSetupSnapshot, "joined" | "outOfTouch" | "resetAt">>;
}[] = [
  {
    state: { phase: "unconfigured" },
    words: "Comprobando la conexión con el local.",
    snapshot: { joined: true },
  },
  { state: { phase: "pending" }, words: "Esperando el emparejamiento." },
  {
    state: { phase: "pending", verificationCode: "123456" },
    words: "Esperando el emparejamiento. Número:",
  },
  {
    state: { phase: "pending", verificationCode: "123456" },
    words: "En el panel de control, pulsa Emparejar junto a este agente y luego pulsa este número.",
  },
  {
    state: { phase: "pairing_closed" },
    words: "El agente de impresión no ha podido emparejarse. Seguirá intentándolo.",
  },
  {
    state: { phase: "running" },
    words: "Aún no se ha impreso ningún trabajo",
    snapshot: { joined: true },
  },
  {
    state: { phase: "running", lastJobAt: 0, lastError: "E42" },
    words: "<dt>Último error</dt><dd>E42</dd>",
    snapshot: { joined: true },
  },
  { state: { phase: "unauthorized" }, words: "Este agente de impresión ya no está emparejado." },
  {
    state: { phase: "unreachable" },
    words: "Conectar a otra red",
    snapshot: { joined: true, outOfTouch: true },
  },
  {
    state: { phase: "unreachable" },
    words: "Se restablecerá en 4:00.",
    snapshot: { joined: true, outOfTouch: true, resetAt: 240_000 },
  },
  {
    state: { phase: "spare_box" },
    words: "Este es el servidor de reserva del local",
    snapshot: { joined: true, outOfTouch: true },
  },
];

it.each(connectionStates)("uses Spanish copy for $words", async ({ state, words, snapshot }) => {
  const spanishApp = createSetupApp({
    ...setup,
    snapshot: async () => ({
      config: { serverUrl: box, name: "Kitchen" },
      joined: false,
      outOfTouch: false,
      ...snapshot,
      status: { serverUrl: box, current: box, ...state },
    }),
  });
  const env = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
  const response = await spanishApp.request("/", { headers: spanish }, env);
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain(words);
  for (const text of englishCopy) expect(html).not.toContain(text);
});

it.each([
  ["dbus_unreachable", "el bus de mensajes del sistema (D-Bus) ha rechazado el agente."],
  ["bluez_not_answering", "el servicio Bluetooth no responde."],
  ["failed", "se produjo un error al consultar el servicio Bluetooth del ordenador."],
] as const)("explains Bluetooth reason %s in Spanish", async (reason, words) => {
  const spanishApp = createSetupApp({
    ...setup,
    bluetooth: () => ({ available: false, reason, detail: "" }),
  });
  const response = await spanishApp.request("/", { headers: spanish });
  const html = await response.text();
  expect(html).toContain(`<p>No se pueden encontrar impresoras Bluetooth: ${words}</p>`);
  for (const text of englishCopy) expect(html).not.toContain(text);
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

it("contracts the Galician article only for the generic box label", () => {
  const words = setupPageWords["gl-ES"];
  expect(words.cannotReach(box)).toContain("con https://box.test ");
  expect(words.cannotReach(words.box)).toContain("co servidor ");
});
