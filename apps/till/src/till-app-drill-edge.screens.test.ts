import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import {
  emit,
  flush,
  mountApp,
  resetDraftServer,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import { asPage, expectAtEdges } from "../test/drill-edge-layout.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import "./till-app.js";

const screens = [
  ["show-station", "till-station-screen"],
  ["show-expo", "till-pass-screen"],
  ["show-schedule", "till-schedule-screen"],
] as const;

/** Opens `event`'s screen over the Counter on a window `width` × `height`. */
async function opened(width: number, height: number, event: string, tag: string) {
  await page.viewport(width, height);
  const { el, host } = await mountApp({
    smallScreen: width < 640,
    getTill: vi.fn().mockResolvedValue({ ...till, onboardingIntent: undefined }),
    ...(tag === "till-station-screen" && {
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
        kitchenScreens: [{ kind: "station", available: true, stations: [], zones: null }],
      }),
    }),
  });
  asPage(host, el);
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  emit(await toCounter(el, false), event);
  await flush(el);
  const box = () =>
    el.shadowRoot!.querySelector(tag)?.shadowRoot?.querySelector<HTMLElement>(".screen");
  await vi.waitFor(() => expect(box()?.querySelector(":scope > wt-top-bar"), tag).toBeTruthy());
  return box()!;
}

/** Where the screen's content starts, inside its own padding. */
const contentStart = (box: HTMLElement) =>
  box.getBoundingClientRect().left + parseFloat(getComputedStyle(box).paddingInlineStart);

describe("the kitchen screens and the rota opened over the till reach the window's top and sides", () => {
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  beforeEach(resetDraftServer);
  afterEach(async () => {
    cleanupWidgets();
    await page.viewport(oldWidth, oldHeight);
  });

  // The station shares the pass's layout (kitchen-screen-layout.ts).
  it.each(screens.filter(([event]) => event !== "show-station"))(
    "on a 1280 × 800 till, %s's bar moves and its content keeps its place",
    async (event, tag) => {
      const box = await opened(1280, 800, event, tag);
      await expectAtEdges(box.querySelector("wt-top-bar")!, `${tag}'s bar`);
      if (tag === "till-schedule-screen") expect(box.getBoundingClientRect().left).toBe(24);
      else expect(contentStart(box)).toBe(24 + 16);
    },
  );

  it.each(screens)(
    "on a 390 × 844 phone, %s's bar moves and its content keeps its place",
    async (event, tag) => {
      const box = await opened(390, 844, event, tag);
      await expectAtEdges(box.querySelector("wt-top-bar")!, `${tag}'s bar`);
      expect(contentStart(box)).toBe(tag === "till-schedule-screen" ? 8 + 16 : 16);
    },
  );
});
