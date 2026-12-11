import { navigationGuardFor } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, pageAt, resetPage } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  emit,
  floor,
  flush,
  menu,
  mountApp,
  resetAllergyFixture,
  shell,
  signIn,
  tableOrder,
} from "../test/allergy-app-fixture.js";
import type { TillApp } from "./till-app.js";

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

function drawn(root: Document | ShadowRoot, selector: string): HTMLElement[] {
  const found = [...root.querySelectorAll<HTMLElement>(selector)];
  for (const each of root.querySelectorAll("*"))
    if (each.shadowRoot) found.push(...drawn(each.shadowRoot, selector));
  return found;
}
const openDialogs = () => drawn(document, "dialog[open]");
const openPopovers = () => drawn(document, ":popover-open");
const guard = () => navigationGuardFor(window)!;
const counter = (el: TillApp) => el.shadowRoot!.querySelector("till-counter-screen");

async function pressBack(el: TillApp): Promise<void> {
  const popped = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
  history.back();
  await popped;
  await flush(el, 6);
}

async function settled(): Promise<{ index: number; pathname: string }> {
  await expect.poll(() => guard().hasPendingNavigation).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { index: guard().position.index, pathname: location.pathname };
}

async function show(el: TillApp, screen: "floor" | "counter"): Promise<void> {
  if (screen === "floor") emit(shell(el), "screen-select", { screen });
  else emit(shell(el), "counter-zone-selected", { zoneId: "zone-counter", counterFloor: true });
  await expect.poll(() => (screen === "floor" ? floor(el) : counter(el))).not.toBeNull();
  await flush(el, 6);
}

/** A phone, or a till at `width`, showing `tab` after the other one, so Back from it has somewhere
 * to go: `before` is that other one's entry. */
async function onPhone(
  tab: "floor" | "counter",
  width = 390,
  height = 844,
): Promise<{ el: TillApp; before: { index: number; pathname: string } }> {
  await pageAt(width, height);
  onTestFinished(resetPage);
  const { el } = await mountApp(
    {
      listZoneOffers: vi.fn(async (zoneId: string) => ({
        ...menu("v1"),
        context: { ...menu("v1").context, zoneId },
      })),
    },
    undefined,
    "light",
    width < 600,
  );
  await flush(el);
  await signIn(el);
  await expect.poll(() => floor(el) ?? counter(el)).not.toBeNull();
  await show(el, tab === "floor" ? "counter" : "floor");
  const before = await settled();
  await show(el, tab);
  return { el, before };
}

async function openReport(el: TillApp): Promise<void> {
  emit(shell(el), "open-problem-report", { opener: shell(el) });
  await expect.poll(openDialogs).toHaveLength(1);
  await flush(el, 6);
}

/** Tracks the entries the till adds or rewrites from now on. */
function trackHistory(): { pushed: () => string[]; replaced: () => string[] } {
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => {
    push.mockRestore();
    replace.mockRestore();
  });
  const urls = (spy: typeof push) =>
    spy.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname);
  return { pushed: () => urls(push), replaced: () => urls(replace) };
}

describe.each(["floor", "counter"] as const)(
  "till-app: Back on a phone's %s with a window open",
  (tab) => {
    it("closes the window and stays on the screen at its own address; the next Back does what it did before", async () => {
      const { el, before } = await onPhone(tab);
      const shown = await settled();
      const history = trackHistory();
      await openReport(el);
      await expect.poll(() => location.pathname).toBe(`${shown.pathname}/window/1`);
      expect(history.pushed()).toEqual([`${shown.pathname}/window/1`]);

      await pressBack(el);

      await expect.poll(openDialogs).toEqual([]);
      expect(await settled()).toEqual(shown);
      expect(tab === "floor" ? floor(el) : counter(el)).not.toBeNull();

      await pressBack(el);
      expect(await settled()).toEqual(before);
    });

    it("closed by Escape, leaves history as it was before the window opened", async () => {
      const { el } = await onPhone(tab);
      const shown = await settled();
      await openReport(el);
      await expect.poll(() => location.pathname).toBe(`${shown.pathname}/window/1`);

      await userEvent.keyboard("{Escape}");
      await flush(el, 6);

      await expect.poll(openDialogs).toEqual([]);
      expect(await settled()).toEqual(shown);
    });
  },
);

describe("till-app: Back on a wide till's floor with a window open", () => {
  it("closes it and stays on the floor", async () => {
    const { el } = await onPhone("floor", 1280, 800);
    const shown = await settled();
    await openReport(el);
    await expect.poll(() => location.pathname).toBe(`${shown.pathname}/window/1`);

    await pressBack(el);

    await expect.poll(openDialogs).toEqual([]);
    expect(await settled()).toEqual(shown);
    expect(floor(el)).not.toBeNull();
    expect(tableOrder(el)).toBeNull();
    expect(openPopovers()).toEqual([]);
  });
});

describe("till-app: a phone's floor window step reached without its window", () => {
  it("Forward onto a closed window's step shows the floor, and Back then does what it did before", async () => {
    const { el, before } = await onPhone("floor");
    const shown = await settled();
    await openReport(el);
    await pressBack(el);
    expect(await settled()).toEqual(shown);

    history.forward();

    await expect.poll(() => location.pathname).toBe(shown.pathname);
    expect(await settled()).toEqual({ ...shown, index: shown.index + 1 });
    expect(openDialogs()).toEqual([]);
    await pressBack(el);
    expect(await settled()).toEqual(before);
  });

  it("Back from Find a bill onto a window step whose window was closed there shows the floor with no window", async () => {
    const { el, before } = await onPhone("floor");
    const shown = await settled();
    await openReport(el);
    emit(shell(el), "find-bill");
    await expect.poll(() => location.pathname).toContain("/find-bill");
    if (openDialogs().length > 0) {
      await userEvent.keyboard("{Escape}");
      await flush(el, 6);
    }
    await expect.poll(openDialogs).toEqual([]);

    await pressBack(el);

    await expect.poll(() => floor(el)).not.toBeNull();
    await expect.poll(() => location.pathname).toBe(shown.pathname);
    await settled();
    expect(openDialogs()).toEqual([]);
    await pressBack(el);
    expect(await settled()).toEqual(before);
  });

  it("a reload at a window's step shows the floor and replaces that entry", async () => {
    history.replaceState(null, "", "/pos/tabs/floor/window/1");
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { el } = await mountApp({}, undefined, "light", true);
    const tracked = trackHistory();
    await flush(el);
    await signIn(el);
    await expect.poll(() => floor(el)).not.toBeNull();

    expect(await settled()).toEqual({ index: 0, pathname: "/pos/tabs/floor" });
    expect(openDialogs()).toEqual([]);
    expect(tracked.pushed().filter((url) => url.includes("/window/"))).toEqual([]);
  });
});
