import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
import { DashboardApi } from "../api/client.js";
import type { GoLiveView } from "../api/servers-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { packApi } from "./go-live-pack.test-support.js";
import type { GoLiveEnded } from "./go-live-progress.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import {
  goLiveApi,
  goLiveChecking,
  goLiveIdle,
  goLivePage,
} from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

type Continuation = GoLiveScreen["permissionContinuation"];
const GENERAL = "Request unsuccessful, please try again.";
const FULL = "Going live failed because the box does not have enough free space.";
const LOST = { code: "connection.failed" };
const NO_RIGHT = { code: "authorization.not_permitted", params: {}, status: 403 };
const refused = (reason: string, params = {}) => ({
  code: "go_live.refused",
  params: { reason, ...params },
});
const agency = refused("fiscal_test", { status: "rejected", rejectionCodes: ["4112"] });
const saved: GoLiveView = { ...goLiveIdle, status: "saved" };
const failed = (error: GoLiveView["error"], closed = false): GoLiveView => ({
  status: "failed",
  error,
  shutdown: closed ? { phase: "paused", goLive: true } : { phase: "idle" },
});
const full = failed(refused("space_low", { freeable: 5e6 }), true);

beforeEach(() => {
  setLocale("en-GB");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  vi.restoreAllMocks();
  setLocale("es-ES");
});

/** What the box answers from now on; an answer that is an error's code is thrown. */
interface Box {
  run: GoLiveView | { code: string; status?: number };
  page: object;
  todo: string[] | typeof LOST;
}

async function mount(run: Box["run"], props: Partial<GoLiveScreen> = {}) {
  const box: Box = { run, page: goLivePage, todo: ["pack"] };
  const answer = async <T extends object>(now: T) => {
    if ("code" in now) throw now;
    return now as Exclude<T, { code: string }>;
  };
  const api = {
    ...packApi(),
    getGoLive: vi.fn(() => answer(box.run)),
    getGoLivePage: vi.fn(() => answer(box.page)),
    getRecoveryStatus: vi.fn(async (): Promise<unknown> => undefined),
    goLive: vi.fn(async (): Promise<GoLiveView> => goLiveChecking),
    cancelBoxShutdown: vi.fn(async () => ({ phase: "idle" })),
    getStillToDo: vi.fn(() => answer(box.todo)),
  };
  const back = vi.fn();
  const done = vi.fn();
  const { el, host } = await mountWidget<GoLiveScreen>("dashboard-go-live", {
    api: goLiveApi(api),
    venueName: "Casa Delgado",
    ...props,
  });
  host.addEventListener("go-live-cancelled", back);
  host.addEventListener("go-live-done", done);
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    el.shadowRoot!.querySelector<T>(selector)!;
  const row = () => find<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions");
  const progress = () => find("dashboard-go-live-progress");
  const pack = () =>
    find<HTMLElementTagNameMap["dashboard-go-live-pack"]>("dashboard-go-live-pack");
  return {
    ...{ el, box, api, back, done, find, progress, pack },
    line: () => row()?.error,
    /** The buttons, the outlined one first where there is one. */
    buttons: () =>
      [...(row()?.querySelectorAll<WtButton>("wt-button") ?? [])].map(
        (each) => `${each.variant} ${each.textContent!.trim()}`,
      ),
    back_: () => find<WtButton>("[data-test=back]"),
    main: () => find<WtButton>("wt-form-actions > [variant=primary]"),
    async headed() {
      expect(find("h1").textContent).toBe("Going live");
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(find("h1")));
    },
    /** The run that is drawn ends so. */
    async end(detail: GoLiveEnded) {
      await vi.waitFor(() => expect(progress()).not.toBeNull());
      progress().dispatchEvent(new CustomEvent("go-live-ended", { detail }));
      await vi.waitFor(() => expect(progress()).toBeNull());
    },
  };
}

describe("a run that failed, with Preparation open", () => {
  it("says why, leads back to Preparation, and Start again reads the page afresh", async () => {
    const m = await mount(goLiveChecking);
    await m.end({ failed: refused("details_changed", { field: "address" }), stopped: false });
    await m.headed();
    expect(m.line()).toBe("Going live failed because somebody changed the restaurant's address.");
    expect(m.buttons()).toEqual(["secondary Go back to Preparation", "primary Start again"]);
    expect(m.back_().href).toBe("/overview");
    m.box.run = goLiveIdle;
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.find("[data-test=go-live]")).not.toBeNull());
    expect(m.api.cancelBoxShutdown).not.toHaveBeenCalled();
    expect(m.find("vf-go-live-certificate").shadowRoot!.querySelector(".another")).toBeNull();
  });

  it.each([
    ["ended", "1", "Cannot be used for tax ID B12345674"],
    ["opened again", "1", "Cannot be used for tax ID B12345674"],
    ["opened again", "2", undefined],
  ])(
    "names the tax ID of a run it did not start, and after the tax agency's 4112 asks for another than certificate 1: %s, %s",
    async (how, revision, bad) => {
      const m = await mount(how === "ended" ? goLiveChecking : failed(agency));
      if (how === "ended") await m.end({ failed: agency, stopped: false });
      await vi.waitFor(() =>
        expect(m.line()).toMatch(/failed because this certificate .* for tax ID B12345674\.$/),
      );
      m.box.run = failed(agency);
      m.box.page = { ...goLivePage, certificate: { ...goLivePage.certificate, revision } };
      await userEvent.click(m.main());
      await vi.waitFor(() => expect(m.find("vf-go-live-certificate")).not.toBeNull());
      const part = m.find("vf-go-live-certificate").shadowRoot!;
      expect(part.querySelector("wt-file-input") !== null).toBe(bad !== undefined);
      expect(part.querySelector(".bad")?.textContent).toBe(bad);
    },
  );

  it("names no empty tax ID when the page cannot say which it is", async () => {
    const m = await mount(goLiveChecking);
    m.box.page = LOST;
    await m.end({ failed: agency, stopped: false });
    expect(m.line()).toBe(GENERAL);
    expect(m.buttons()).toEqual(["secondary Go back to Preparation", "primary Start again"]);
  });
});

describe("a run that failed, with Preparation still closed", () => {
  it.each(["ended", "opened again"])(
    "never shows the form, and leads back or to space: %s",
    async (how) => {
      const m = await mount(how === "ended" ? goLiveChecking : full);
      if (how === "ended") await m.end({ failed: full.error!, stopped: true });
      await vi.waitFor(() => expect(m.line()).toBe(FULL));
      await m.headed();
      expect(m.buttons()).toEqual(["secondary Go back to Preparation", "primary Free up space"]);
      expect(m.main().href).toBe("/box-status");
      expect(m.api.getGoLivePage).not.toHaveBeenCalled();
      expect(m.api.cancelBoxShutdown).not.toHaveBeenCalled();
      expect(m.back_().href).toBeFalsy();
    },
  );

  it("offers only the way back for another cause, and one press goes back", async () => {
    const m = await mount(failed({ code: "server.internal", params: {} }, true));
    await vi.waitFor(() => expect(m.buttons()).toEqual(["primary Go back to Preparation"]));
    expect(m.line()).toBe(GENERAL);
    m.back_().click();
    m.back_().click();
    await vi.waitFor(() => expect(m.back).toHaveBeenCalledTimes(1));
    expect(m.api.cancelBoxShutdown).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ code: "server.internal", status: 500 }, GENERAL],
    [NO_RIGHT, "You don't have permission to do that."],
  ])("says that the way back was refused, and keeps its button: %o", async (error, line) => {
    const m = await mount(full);
    m.api.cancelBoxShutdown.mockRejectedValueOnce(error);
    await vi.waitFor(() => expect(m.line()).toBe(FULL));
    await userEvent.click(m.back_());
    await vi.waitFor(() => expect(m.line()).toBe(line));
    expect(m.back).not.toHaveBeenCalled();
    await userEvent.click(m.back_());
    await vi.waitFor(() => expect(m.back).toHaveBeenCalledTimes(1));
  });

  it.each([
    ["goes on once, with no second press, after a sign-in", "signed-in", false, 1],
    ["goes on once when the sign-in starts the page afresh", "signed-in", true, 1],
    ["stays when the sign-in is cancelled", "stopped", false, 0],
  ] as const)("without the right, %s", async (_does, outcome, afresh, left) => {
    let given: { key: string; value: unknown } | undefined;
    const signIn = vi.fn(async ({ handOver }: { handOver?: typeof given }) => {
      if (outcome === "signed-in") given = handOver;
      if (afresh) m.el.sessionKey = "another person";
      return outcome;
    });
    const takeHandOver = (key: string) => {
      const value = given?.key === key ? given.value : undefined;
      given = undefined;
      return value;
    };
    const permissionContinuation = { signIn, takeHandOver } as unknown as Continuation;
    const m = await mount(full, { permissionContinuation });
    m.api.cancelBoxShutdown.mockRejectedValueOnce(NO_RIGHT);
    await vi.waitFor(() => expect(m.back_()).not.toBeNull());
    await userEvent.click(m.back_());
    await vi.waitFor(() => expect(m.back).toHaveBeenCalledTimes(left));
    await vi.waitFor(() => expect(m.api.getGoLive).toHaveBeenCalledTimes(afresh ? 2 : 1));
    if (!left) await vi.waitFor(() => expect(m.back_().loading).toBe(false));
    expect(m.line()).toBe(FULL);
    expect(m.api.cancelBoxShutdown).toHaveBeenCalledTimes(1 + left);
    expect(signIn.mock.calls).toEqual([[expect.objectContaining({ permission: "node.manage" })]]);
  });
});

describe("a press whose answer is lost", () => {
  const answered = (body: BodyInit, status: number) => () =>
    new DashboardApi("", async () => new Response(body, { status })).goLive({ shown: goLivePage });
  const cut = new ReadableStream({ start: (body) => body.error(new TypeError()) });
  const running = JSON.stringify({ error: refused("running") });
  const dropped = (): Promise<GoLiveView> => Promise.reject(LOST);
  const cancelled = failed(refused("cancelled"));
  const another = failed(refused("another_box"));
  const other = "Going live failed because this restaurant has another box.";
  async function lost(before: GoLiveView, after: Box["run"], page: object, press = dropped) {
    const m = await mount(before);
    if (before.status === "failed") await vi.waitFor(() => m.main().click());
    await vi.waitFor(() => expect(m.find("[data-test=go-live]")).not.toBeNull());
    await userEvent.click(m.find("input[name=understand]"));
    m.api.goLive.mockImplementation(async () => {
      Object.assign(m.box, { run: after, page });
      return press();
    });
    await userEvent.click(m.find("[data-test=go-live]"));
    await vi.waitFor(() => expect(m.api.getGoLive.mock.calls.length).toBeGreaterThan(1));
    return m;
  }

  it.each([
    ["the connection drops", goLiveIdle, goLiveChecking, dropped, "steps"],
    ["it drops within the answer", goLiveIdle, goLiveChecking, answered(cut, 202), "steps"],
    ["the answer is cut short", goLiveIdle, goLiveChecking, answered('{"status":', 202), "steps"],
    ["a gateway answers", goLiveIdle, goLiveChecking, answered("Bad gateway", 502), "steps"],
    ["somebody else had pressed", goLiveIdle, goLiveChecking, answered(running, 409), "steps"],
    ["the run has failed already", goLiveIdle, another, dropped, other],
    ["it has failed, as had an earlier one", cancelled, another, dropped, other],
    ["the restaurant is live by then", goLiveIdle, goLiveIdle, dropped, "live"],
  ])("asks the box and says so when %s", async (_what, before, after, press, shown) => {
    const m = await lost(before, after, shown === "live" ? { live: true } : goLivePage, press);
    const drawn = () => (m.progress() ? "steps" : (m.pack()?.opened ?? m.line()));
    await vi.waitFor(() => expect(drawn()).toBe(shown));
    if (shown !== "steps") expect(m.api.getGoLivePage).toHaveBeenLastCalledWith(true);
    expect(m.api.goLive).toHaveBeenCalledTimes(1);
  });

  it.each([goLiveIdle, cancelled])(
    "keeps the form when none began, and says that the press did not work: %o",
    async (view) => {
      const m = await lost(view, view, goLivePage);
      await vi.waitFor(() => expect(m.line()).toBe(GENERAL));
      const button = m.find<WtButton>("[data-test=go-live]");
      expect([button.loading, button.disabled]).toEqual([false, false]);
      expect(m.find<HTMLInputElement>("input[name=understand]").checked).toBe(true);
      expect(m.api.goLive).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["the box answers", goLiveChecking, undefined],
    ["it opens the page of a failed start", { code: "server.internal", status: 404 }, "/"],
  ])("asks until %s, and never presses again", async (_what, run, opened) => {
    const m = await lost(goLiveIdle, LOST, goLivePage);
    await vi.waitFor(() => expect(m.line()).toBe("Can't reach the box."));
    expect(m.find<WtButton>("[data-test=go-live]").loading).toBe(true);
    const page = (m.el.page = { assign: vi.fn() });
    m.api.getRecoveryStatus.mockResolvedValue({ failures: 3, level: "recovery" });
    m.box.run = run;
    await vi.waitFor(() => expect(page.assign.mock.lastCall?.[0]).toBe(opened), 5_000);
    if (!opened) await vi.waitFor(() => expect(m.progress()).not.toBeNull(), 5_000);
    expect(m.api.goLive).toHaveBeenCalledTimes(1);
  });
});

describe("the restaurant is live", () => {
  it("says so at the end of the run, in place of the steps", async () => {
    const m = await mount(saved);
    await m.end({ live: true });
    expect([m.pack().opened, m.pack().name]).toEqual(["live", "Casa Delgado"]);
    expect(m.find("h1")).toBeNull();
    const inside = m.pack().shadowRoot!;
    await vi.waitFor(() => expect(inside.activeElement).toBe(inside.querySelector("h1")));
  });

  it.each([
    ["offers a new pack while nobody saved one", ["pack"], 0],
    ["goes to the Dashboard once somebody saved the pack", ["tills"], 1],
    ["goes to the Dashboard for a person who may not see what is still to do", NO_RIGHT, 1],
    ["goes to the Dashboard when the box cannot say", LOST, 1],
  ])("%s, when it is opened again", async (_does, todo, left) => {
    const m = await mount(goLiveIdle);
    Object.assign(m.box, { page: { live: true }, todo });
    m.el.sessionKey = "again";
    await vi.waitFor(() => expect(m.done).toHaveBeenCalledTimes(left));
    await vi.waitFor(() => expect(m.pack()?.opened).toBe(left ? undefined : "again"));
    expect(m.el.shadowRoot!.textContent).not.toContain("administrator");
  });
});

it("tells somebody who lost the right during the run only that, for the run may go on", async () => {
  const signIn = vi.fn(async () => "signed-in");
  const m = await mount(goLiveChecking, {
    permissionContinuation: { signIn } as unknown as Continuation,
  });
  await m.end({ refused: true });
  expect(m.line()).toBe("Only an administrator can go live.");
  expect(m.buttons()).toEqual([
    "secondary Cancel",
    "primary Sign in as an administrator to go live",
  ]);
  await m.headed();
  await userEvent.click(m.main());
  await vi.waitFor(() => expect(m.progress()).not.toBeNull());
});
