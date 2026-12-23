import { FALLBACK_LOCALE, matchLocale } from "@waitron/shared";
import { expect, it } from "vitest";
import { commands } from "vitest/browser";
import type { WaitPage } from "../test/offline-navigation.js";
import { offlineBasque } from "./i18n/offline-strings.js";
import { es } from "./i18n/strings.js";
import { buildOfflineWorker, buildRetiredOfflineWorker } from "./offline-worker.js";

const staged = ["en-GB", "es-ES"];
const worker = buildOfflineWorker("", { offered: staged, fallback: FALLBACK_LOCALE, matchLocale });
const retired = buildRetiredOfflineWorker();

declare module "vitest/browser" {
  interface BrowserCommands {
    probeOfflineNavigation(
      worker: string,
      retired: string,
      path: string,
      scenario: "reconnect" | "retire" | "locale" | WaitPage,
      locale?: string,
      displayedLocale?: string,
    ): Promise<unknown>;
  }
}

it.each([
  {
    path: "/app/",
    locale: "en-GB",
    heading: "This device could not reach the box.",
    paragraphs: [
      "This device uses the venue's network to reach the box.",
      "If this device is already connected, the box may be switched off or its certificate may need installing again.",
      "Show me how",
      "Waitron opens by itself when the box answers.",
    ],
  },
  {
    path: "/app/tabs/counter/menu/lunch?view=saved#order",
    locale: "es-ES",
    heading: es["offline.title"],
    paragraphs: [
      es["offline.network"],
      es["offline.already_connected"],
      es["trust.open_setup"],
      "Waitron se abre solo cuando responde el servidor.",
    ],
  },
])(
  "reopens $path after a connection loss, recovery and upgrade",
  async ({ path, locale, heading, paragraphs }) => {
    expect(
      await commands.probeOfflineNavigation(worker, retired, path, "reconnect", locale),
    ).toEqual({
      heading,
      decorativeLogos: 1,
      paragraphs,
      instructions: "http://127.0.0.1/setup/trust?app=app",
      target: "_blank",
      rel: "noopener",
      caches: [],
      duringUpgrade: heading,
      recovered: true,
      history: "new build",
      refused: 503,
      redirect: "/primary",
    });
  },
  140_000,
);

it("retires the worker without reloading the open till", async () => {
  expect(await commands.probeOfflineNavigation(worker, retired, "/app/", "retire")).toEqual({
    controlled: true,
    sameDocument: true,
    registrations: 0,
  });
}, 60_000);

it.each([
  ["clock confirmation", "/app/", "127.0.0.1"],
  ["standing down", "/app/", "127.0.0.1"],
  ["Primary", "/primary", "localhost"],
] as const)(
  "opens %s from the reconnect page",
  async (scenario, path, hostname) => {
    expect(await commands.probeOfflineNavigation(worker, retired, "/app/", scenario)).toEqual({
      path,
      hostname,
    });
  },
  60_000,
);

const releaseWorker = buildOfflineWorker("", {
  offered: [...staged, "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"],
  fallback: FALLBACK_LOCALE,
  matchLocale,
});

it.each([
  ["saved language", releaseWorker, "es-ES", "ca-ES-valencia", "ca-ES-valencia"],
  ["saved Basque with a Spanish browser", releaseWorker, "es-ES", "eu-ES", "eu-ES"],
  ["unavailable Basque", worker, "es-ES", "eu-ES", "es-ES"],
  ["saved Galician with a Spanish browser", releaseWorker, "es-ES", "gl-ES", "gl-ES"],
  ["Galician browser alias", releaseWorker, "gl", undefined, "gl-ES"],
  ["Galician still staged", worker, "es-MX", "gl-ES", "es-ES"],
  ["browser alias", releaseWorker, "ca-valencia", undefined, "ca-ES-valencia"],
  ["staged browser fallback", worker, "ca-valencia", undefined, "en-GB"],
  ["withdrawn saved language", worker, "es-MX", "ca-ES-valencia", "es-ES"],
] as const)(
  "opens a cold offline navigation with the %s",
  async (_, script, browser, saved, lang) => {
    expect(
      await commands.probeOfflineNavigation(script, retired, "/app/", "locale", browser, saved),
    ).toEqual({
      lang,
      heading: {
        "en-GB": "This device could not reach the box.",
        "es-ES": es["offline.title"],
        "ca-ES-valencia": "Este dispositiu no s’ha pogut connectar al servidor.",
        "eu-ES": offlineBasque["offline.title"],
        "gl-ES": "Este dispositivo non se puido conectar ao servidor.",
      }[lang],
    });
  },
);
