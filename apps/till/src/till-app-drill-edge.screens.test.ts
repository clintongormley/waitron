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
import { asPage, expectAtEdges } from "../test/page-layout.js";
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
    smallScreen: Math.min(width, height) < 600,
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
      expect(contentStart(box)).toBe(24 + 16);
    },
  );

  it.each([
    [844, 390],
    [1280, 800],
    [800, 1280],
  ])(
    "at %i × %i, My schedule draws no card under its bar: no side lines, no white of its own",
    async (width, height) => {
      const box = await opened(width, height, "show-schedule", "till-schedule-screen");
      await expectAtEdges(box.querySelector("wt-top-bar")!, "the schedule's bar");
      const style = getComputedStyle(box);
      expect([style.borderLeftWidth, style.borderRightWidth]).toEqual(["0px", "0px"]);
      expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect(contentStart(box)).toBe(24 + 16);
    },
  );

  it("keeps My schedule's Back at the window's top when the schedule is scrolled", async () => {
    const box = await opened(390, 300, "show-schedule", "till-schedule-screen");
    const shell = (box.getRootNode() as ShadowRoot).host.closest("till-shell")!;
    const list = shell.shadowRoot!.querySelector(".drill")!;
    list.scrollTop = list.scrollHeight;
    expect(list.scrollTop).toBeGreaterThan(100);
    await expectAtEdges(box.querySelector("wt-top-bar")!, "the schedule's bar");
  });

  it.each(screens)(
    "on a 390 × 844 phone, %s's bar moves and its content keeps its place",
    async (event, tag) => {
      const box = await opened(390, 844, event, tag);
      await expectAtEdges(box.querySelector("wt-top-bar")!, `${tag}'s bar`);
      expect(contentStart(box)).toBe(tag === "till-schedule-screen" ? 8 + 16 : 16);
    },
  );
});
