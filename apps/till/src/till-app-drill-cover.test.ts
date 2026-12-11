import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import {
  coffee,
  defaultMenu,
  emit,
  fixtureOffers,
  flush,
  mountApp,
  resetDraftServer,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import { asPage } from "../test/page-layout.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import "./till-app.js";

/** What a person's pointer would land on there, through every shadow root. */
function deepestAt(x: number, y: number): Element | null {
  let hit = document.elementFromPoint(x, y);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === hit) break;
    hit = inner;
  }
  return hit;
}

/** `node` and every element holding it, across shadow roots. */
function holders(node: Element | null): string[] {
  const names: string[] = [];
  for (let at: Node | null = node; at !== null;) {
    if (at instanceof Element) names.push(at.localName);
    at = at.parentNode ?? (at instanceof ShadowRoot ? at.host : null);
  }
  return names;
}

describe("the pass opened over the Counter covers the whole Counter, its order's bar included", () => {
  const oldWidth = innerWidth,
    oldHeight = innerHeight;
  beforeEach(resetDraftServer);
  afterEach(async () => {
    cleanupWidgets();
    await page.viewport(oldWidth, oldHeight);
  });

  it.each([
    [1280, 800],
    [1920, 1080],
  ])("at %i × %i", async (width, height) => {
    await page.viewport(width, height);
    const { el, host } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, onboardingIntent: undefined }),
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [coffee] })),
    });
    asPage(host, el);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
    const counter = await toCounter(el);
    counter.store.addProduct(coffee, "1");
    await flush(el);
    const counterBar = () =>
      counter.shadowRoot!.querySelector("till-basket")?.shadowRoot?.querySelector("wt-top-bar");
    await vi.waitFor(() => expect(counterBar()?.getBoundingClientRect().width).toBeGreaterThan(0));

    emit(counter, "show-expo");
    await flush(el);
    const passBar = () =>
      el
        .shadowRoot!.querySelector("till-pass-screen")
        ?.shadowRoot?.querySelector<HTMLElement>(".screen > wt-top-bar");
    await vi.waitFor(() => expect(passBar()?.getBoundingClientRect().width).toBeGreaterThan(0));

    const bar = passBar()!.getBoundingClientRect();
    const behind = counterBar()!.getBoundingClientRect();
    const x = Math.min(bar.right, behind.right) - 30;
    const y = (Math.max(bar.top, behind.top) + Math.min(bar.bottom, behind.bottom)) / 2;
    expect(x, "the Counter's bar lies under the pass's bar").toBeGreaterThan(behind.left);
    // `inert` keeps the Counter out of hit tests, which would hide what is painted on top.
    const body = el
      .shadowRoot!.querySelector("till-shell")!
      .shadowRoot!.querySelector("main.body")!;
    expect(body.hasAttribute("inert")).toBe(true);
    body.removeAttribute("inert");
    const hit = holders(deepestAt(x, y));
    body.setAttribute("inert", "");
    expect(hit, "what shows at the pass bar's end").toContain("till-pass-screen");
    expect(hit).not.toContain("till-counter-screen");
  });
});
