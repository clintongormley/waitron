import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render } from "lit";
import type { ServerRouter } from "../api/server-router.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { renderShellServerNotice } from "./main-server-notice.js";
import type { TillMainServerStrip } from "./main-server-strip.js";
import type { WtBanner } from "@waitron/ui/src/components/wt-banner.js";

let originalLocale = currentLocale();
const hosts: HTMLElement[] = [];

beforeEach(() => {
  originalLocale = currentLocale();
  setLocale("en");
});

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale(originalLocale);
});

/** A router no box answers; its next check finds one answering when `answersNext` is set. */
function silentRouter(answersNext = false) {
  const state = { noBoxAnswering: true };
  const checkNow = vi.fn(async () => {
    if (answersNext) state.noBoxAnswering = false;
  });
  const router = {
    get waiting() {
      return true;
    },
    get noBoxAnswering() {
      return state.noBoxAnswering;
    },
    waitingFor: undefined,
    mainSilentSince: 1,
    mainLastAnsweredAt: null,
    checkNow,
  } as unknown as ServerRouter;
  return { router, checkNow };
}

async function draw(
  router: ServerRouter,
  strip: { spareAnswering: boolean } | undefined,
  options: { fullScreen: boolean; floorSaysUnreachable: boolean; floorReadAt?: number },
  retryLists: () => Promise<void> = vi.fn(async () => undefined),
) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  hosts.push(host);
  render(
    renderShellServerNotice(router, strip, {
      ...options,
      switchBusy: false,
      refused: false,
      showCloud: false,
      cloudBusy: false,
      cloudRefused: false,
      switchToSpare: () => undefined,
      startInCloud: () => undefined,
      retryLists,
    }),
    host,
  );
  const stripEl = host.querySelector<TillMainServerStrip>("till-main-server-strip");
  await stripEl?.updateComplete;
  return { host, stripEl };
}

const stripTryNow = (strip: TillMainServerStrip | null) =>
  strip?.shadowRoot!.querySelector("wt-button[data-try-now]") ?? null;

it("keeps the strip on a Floor that says the box cannot be reached", async () => {
  const { router } = silentRouter();
  const { stripEl } = await draw(
    router,
    { spareAnswering: false },
    { fullScreen: true, floorSaysUnreachable: true },
  );
  expect(stripEl).not.toBeNull();
});

it("leaves Try again to the Floor's own retry when the strip sits inline beside it", async () => {
  const { router } = silentRouter();
  const inline = await draw(
    router,
    { spareAnswering: false },
    { fullScreen: false, floorSaysUnreachable: true },
  );
  expect(inline.stripEl).not.toBeNull();
  expect(stripTryNow(inline.stripEl)).toBeNull();

  const panel = await draw(
    router,
    { spareAnswering: false },
    { fullScreen: true, floorSaysUnreachable: true },
  );
  expect(stripTryNow(panel.stripEl)).not.toBeNull();

  const counter = await draw(
    router,
    { spareAnswering: false },
    { fullScreen: false, floorSaysUnreachable: false },
  );
  expect(stripTryNow(counter.stripEl)).not.toBeNull();
});

it("draws no plain banner on a Floor that already says the box cannot be reached", async () => {
  const { router } = silentRouter();
  const floor = await draw(router, undefined, { fullScreen: true, floorSaysUnreachable: true });
  expect(floor.host.querySelector("wt-banner")).toBeNull();

  const counter = await draw(router, undefined, { fullScreen: true, floorSaysUnreachable: false });
  expect(counter.host.querySelector<WtBanner>("wt-banner[data-no-box]")!.message).toBe(
    t("server.none_answering"),
  );
});

it.each([
  ["reads the lists again once a box answers", true, 1],
  ["leaves the lists while still no box answers", false, 0],
] as const)("the strip's Try again asks the boxes again and %s", async (_case, answers, reads) => {
  const { router, checkNow } = silentRouter(answers);
  const retryLists = vi.fn(async () => undefined);
  const { stripEl } = await draw(
    router,
    { spareAnswering: false },
    { fullScreen: false, floorSaysUnreachable: false },
    retryLists,
  );
  stripTryNow(stripEl)!.dispatchEvent(new Event("click"));
  await vi.waitFor(() => expect(checkNow).toHaveBeenCalledTimes(1));
  await new Promise((settled) => setTimeout(settled, 0));
  expect(retryLists).toHaveBeenCalledTimes(reads);
});

it.each([
  ["no box answers", true, undefined, "error"],
  ["no box takes sales", false, undefined, "error"],
  ["the box checks its backup", false, "bucket", "info"],
] as const)("colours the notice while %s", async (_case, noBoxAnswering, waitingFor, tone) => {
  const router = { waiting: true, noBoxAnswering, waitingFor } as unknown as ServerRouter;
  const { host } = await draw(router, undefined, { fullScreen: true, floorSaysUnreachable: false });
  expect(host.querySelector<WtBanner>("wt-banner[data-server-notice]")!.tone).toBe(tone);
});

it.each([
  ["no box takes sales", undefined, "server.waiting_sales"],
  ["the box checks its backup", "bucket", "server.checking_backup"],
] as const)(
  "offers Try again, which asks the boxes again, while %s and Tables still show an old read",
  async (_case, waitingFor, message) => {
    const checkNow = vi.fn(async () => undefined);
    const router = {
      waiting: true,
      noBoxAnswering: false,
      waitingFor,
      checkNow,
    } as unknown as ServerRouter;
    const { host } = await draw(router, undefined, {
      fullScreen: true,
      floorSaysUnreachable: true,
      floorReadAt: new Date(2026, 11, 8, 21, 40).getTime(),
    });
    const banner = host.querySelector<WtBanner>("wt-banner[data-server-notice]")!;
    expect(banner.message).toBe(`${t(message)} Showing the tables as they were at 21:40.`);
    expect(banner.actionLabel).toBe(t("server.try_again"));

    banner.dispatchEvent(new CustomEvent("wt-banner-action"));
    await vi.waitFor(() => expect(checkNow).toHaveBeenCalledTimes(1));
  },
);

it.each([
  ["no box answers", true, undefined, "panel", "no-wifi"],
  ["no box takes sales", false, undefined, "panel", "warning"],
  ["the box checks its backup", false, "bucket", "strip", ""],
] as const)(
  "draws the notice while %s as the variant that case calls for",
  async (_case, noBoxAnswering, waitingFor, variant, icon) => {
    const router = { waiting: true, noBoxAnswering, waitingFor } as unknown as ServerRouter;
    const { host } = await draw(router, undefined, {
      fullScreen: true,
      floorSaysUnreachable: false,
    });
    const banner = host.querySelector<WtBanner>("wt-banner[data-server-notice]")!;
    expect(banner.variant).toBe(variant);
    expect(banner.dangerIcon).toBe(icon);
    expect(banner.actionVariant).toBe("secondary");
  },
);
