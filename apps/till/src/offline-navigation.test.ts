import { expect, it } from "vitest";
import { commands } from "vitest/browser";
import type { WaitPage } from "../test/offline-navigation.js";
import { es } from "./i18n/strings.js";
import { buildOfflineWorker, buildRetiredOfflineWorker } from "./offline-worker.js";

const worker = buildOfflineWorker("");
const retired = buildRetiredOfflineWorker();

declare module "vitest/browser" {
  interface BrowserCommands {
    probeOfflineNavigation(
      worker: string,
      retired: string,
      path: string,
      scenario: "reconnect" | "retire" | WaitPage,
      locale?: string,
    ): Promise<unknown>;
  }
}

it.each([
  {
    path: "/pos/",
    locale: "en-GB",
    heading: "This device could not reach the box.",
    paragraphs: [
      "This device uses the venue's network to reach the box.",
      "If this device is already connected, the box may be switched off or its certificate may need installing again.",
      "Show me how",
      "Point of Sale opens by itself when the box answers.",
    ],
  },
  {
    path: "/pos/tabs/counter/menu/lunch?view=saved#order",
    locale: "es-ES",
    heading: es["offline.title"],
    paragraphs: [
      es["offline.network"],
      es["offline.already_connected"],
      es["trust.open_setup"],
      es["offline.opens_itself"],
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
      instructions: "http://127.0.0.1/setup/trust?app=pos",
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
  expect(await commands.probeOfflineNavigation(worker, retired, "/pos/", "retire")).toEqual({
    controlled: true,
    sameDocument: true,
    registrations: 0,
  });
}, 60_000);

it.each([
  ["clock confirmation", "/pos/", "127.0.0.1"],
  ["standing down", "/pos/", "127.0.0.1"],
  ["Primary", "/primary", "localhost"],
] as const)(
  "opens %s from the reconnect page",
  async (scenario, path, hostname) => {
    expect(await commands.probeOfflineNavigation(worker, retired, "/pos/", scenario)).toEqual({
      path,
      hostname,
    });
  },
  60_000,
);
