import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
import type { GoLiveView } from "../api/servers-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { button as packButton, packApi, press as pressPack } from "./go-live-pack.test-support.js";
import type { GoLiveEnded } from "./go-live-progress.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import {
  goLiveApi,
  goLiveChecking,
  goLiveIdle,
  goLivePage,
  noCertificate,
} from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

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

/** A box whose answers are `box.run` and `box.page`; an answer that is an error's code is thrown. */
async function mount(run: GoLiveView | typeof LOST, props: Partial<GoLiveScreen> = {}) {
  const box = { run, page: goLivePage as object, todo: ["pack"] };
  const answer = async <T extends object>(now: T) => {
    if ("code" in now) throw now;
    return now as Exclude<T, { code: string }>;
  };
  const api = {
    ...packApi(),
    getGoLive: vi.fn(() => answer(box.run)),
    getGoLivePage: vi.fn(() => answer(box.page)),
    goLive: vi.fn(async (): Promise<GoLiveView> => goLiveChecking),
    cancelBoxShutdown: vi.fn(async () => ({ phase: "idle" })),
    getStillToDo: vi.fn(async () => box.todo),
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
  return {
    ...{ el, box, api, back, done, find },
    line: () => row()?.error,
    /** The buttons, the outlined one first where there is one. */
    buttons: () =>
      [...(row()?.querySelectorAll<WtButton>("wt-button") ?? [])].map(
        (each) => `${each.variant} ${each.textContent!.trim()}`,
      ),
    back_: () => find<WtButton>("[data-test=back]"),
    main: () => find<WtButton>("wt-form-actions > [variant=primary]"),
    pack: () => find<HTMLElementTagNameMap["dashboard-go-live-pack"]>("dashboard-go-live-pack"),
    focused: () => el.shadowRoot!.activeElement,
    /** The run that is drawn ends so. */
    async end(detail: GoLiveEnded) {
      const progress = () => find("dashboard-go-live-progress");
      await vi.waitFor(() => expect(progress()).not.toBeNull());
      progress().dispatchEvent(new CustomEvent("go-live-ended", { detail }));
      await vi.waitFor(() => expect(progress()).toBeNull());
    },
  };
}
type Mounted = Awaited<ReturnType<typeof mount>>;

describe("a run that failed, with Preparation open", () => {
  it("says why, leads back to Preparation, and Start again reads the page afresh", async () => {
    const m = await mount(goLiveChecking);
    await vi.waitFor(() => expect(m.find("dashboard-go-live-progress")).not.toBeNull());
    m.box.run = goLiveIdle;
    await m.end({ failed: refused("details_changed", { field: "address" }), stopped: false });
    expect(m.find("h1").textContent).toBe("Going live");
    await vi.waitFor(() => expect(m.focused()).toBe(m.find("h1")));
    expect(m.line()).toBe("Going live failed because somebody changed the restaurant's address.");
    expect(m.buttons()).toEqual(["secondary Go back to Preparation", "primary Start again"]);
    expect(m.back_().href).toBe("/overview");
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.find("[data-test=go-live]")).not.toBeNull());
    expect(m.api.cancelBoxShutdown).not.toHaveBeenCalled();
    expect(m.find("vf-go-live-certificate").shadowRoot!.querySelector(".another")).toBeNull();
  });

  it("asks for another certificate after the tax agency's 4112, naming the tax ID of a run it did not start", async () => {
    const m = await mount(goLiveChecking);
    await vi.waitFor(() => expect(m.find("dashboard-go-live-progress")).not.toBeNull());
    m.box.run = failed(agency);
    await m.end({ failed: agency, stopped: false });
    expect(m.line()).toBe(
      "Going live failed because this certificate cannot be used for tax ID B12345674.",
    );
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.find("vf-go-live-certificate")).not.toBeNull());
    const part = m.find("vf-go-live-certificate").shadowRoot!;
    expect(part.querySelector("wt-file-input")).not.toBeNull();
    expect(part.querySelector(".bad")!.textContent).toBe("Cannot be used for tax ID B12345674");
  });

  it("names no empty tax ID when the page cannot say which it is", async () => {
    const m = await mount(goLiveChecking);
    m.box.page = LOST;
    await m.end({ failed: agency, stopped: false });
    expect(m.line()).toBe(GENERAL);
    expect(m.buttons()).toEqual(["secondary Go back to Preparation", "primary Start again"]);
  });

  it("leads to the card payments when one has not finished", async () => {
    const m = await mount(goLiveChecking);
    const error = refused("money_open", { kind: "payment", count: 1, amount: "18.40", place: 4 });
    await m.end({ failed: error, stopped: false });
    expect(m.buttons()).toEqual([
      "secondary Go back to Preparation",
      "primary Check card payments",
    ]);
    expect(m.main().href).toBe("/check-card-payments");
  });
});

describe("a run that failed, with Preparation still closed", () => {
  it.each(["ended", "opened again"])(
    "never shows the form, and leads back or to space: %s",
    async (how) => {
      const m = await mount(how === "ended" ? goLiveChecking : full);
      if (how === "ended") await m.end({ failed: full.error!, stopped: true });
      await vi.waitFor(() => expect(m.line()).toBe(FULL));
      expect(m.find("h1").textContent).toBe("Going live");
      await vi.waitFor(() => expect(m.focused()).toBe(m.find("h1")));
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

  it("says that the way back was refused, and keeps its button", async () => {
    const m = await mount(full);
    m.api.cancelBoxShutdown.mockRejectedValueOnce({ code: "server.internal", status: 500 });
    await vi.waitFor(() => expect(m.line()).toBe(FULL));
    await userEvent.click(m.back_());
    await vi.waitFor(() => expect(m.line()).toBe(GENERAL));
    expect(m.back).not.toHaveBeenCalled();
    await userEvent.click(m.back_());
    await vi.waitFor(() => expect(m.back).toHaveBeenCalledTimes(1));
  });
});

describe("the way back without the right", () => {
  /** A sign-in that ends as `outcome`, and gives its hand-over once. */
  function signingIn(outcome: "signed-in" | "stopped", before = () => {}) {
    let given: { key: string; value: unknown } | undefined;
    const signIn = vi.fn(async (asked: { handOver?: typeof given }) => {
      if (outcome === "signed-in") given = asked.handOver;
      before();
      return outcome;
    });
    const takeHandOver = (key: string) => {
      const value = given?.key === key ? given.value : undefined;
      if (value !== undefined) given = undefined;
      return value;
    };
    const continuation = { signIn, takeHandOver };
    return {
      signIn,
      permissionContinuation: continuation as unknown as GoLiveScreen["permissionContinuation"],
    };
  }
  async function pressed(sign: ReturnType<typeof signingIn>) {
    const m = await mount(full, { permissionContinuation: sign.permissionContinuation });
    m.api.cancelBoxShutdown.mockRejectedValueOnce(NO_RIGHT);
    await vi.waitFor(() => expect(m.back_()).not.toBeNull());
    await userEvent.click(m.back_());
    await vi.waitFor(() => expect(sign.signIn).toHaveBeenCalledTimes(1));
    expect(sign.signIn).toHaveBeenCalledWith(
      expect.objectContaining({ permission: "node.manage" }),
    );
    return m;
  }

  it("goes on after the sign-in, with no second press", async () => {
    const m = await pressed(signingIn("signed-in"));
    await vi.waitFor(() => expect(m.back).toHaveBeenCalledTimes(1));
    expect(m.api.cancelBoxShutdown).toHaveBeenCalledTimes(2);
  });

  it("goes on once when the sign-in starts the page afresh", async () => {
    const page: { el?: GoLiveScreen } = {};
    const sign = signingIn("signed-in", () => (page.el!.sessionKey = "another person"));
    const m = await mount(full, { permissionContinuation: sign.permissionContinuation });
    page.el = m.el;
    m.api.cancelBoxShutdown.mockRejectedValueOnce(NO_RIGHT);
    await vi.waitFor(() => expect(m.back_()).not.toBeNull());
    await userEvent.click(m.back_());
    await vi.waitFor(() => expect(m.back).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(m.api.getGoLive).toHaveBeenCalledTimes(2));
    expect(m.api.cancelBoxShutdown).toHaveBeenCalledTimes(2);
  });

  it("stays when the sign-in is cancelled", async () => {
    const m = await pressed(signingIn("stopped"));
    await vi.waitFor(() => expect(m.back_().disabled || m.back_().loading).toBe(false));
    expect(m.line()).toBe(FULL);
    expect(m.api.cancelBoxShutdown).toHaveBeenCalledTimes(1);
    expect(m.back).not.toHaveBeenCalled();
  });

  it("says so where the page was given no way to sign in", async () => {
    const m = await mount(full);
    m.api.cancelBoxShutdown.mockRejectedValueOnce(NO_RIGHT);
    await vi.waitFor(() => expect(m.back_()).not.toBeNull());
    await userEvent.click(m.back_());
    await vi.waitFor(() => expect(m.line()).toBe("You don't have permission to do that."));
  });
});

describe("a press whose answer is lost", () => {
  async function lost(before: GoLiveView, after: Mounted["box"]["run"], page: object = goLivePage) {
    const m = await mount(before);
    await vi.waitFor(() => expect(m.find("[data-test=go-live]")).not.toBeNull());
    await userEvent.click(m.find("input[name=understand]"));
    m.api.goLive.mockImplementation(async () => {
      m.box.run = after;
      m.box.page = page;
      throw LOST;
    });
    await userEvent.click(m.find("[data-test=go-live]"));
    await vi.waitFor(() => expect(m.api.getGoLive.mock.calls.length).toBeGreaterThan(1));
    return m;
  }

  it("follows a run that began", async () => {
    const m = await lost(goLiveIdle, goLiveChecking);
    await vi.waitFor(() => expect(m.find("dashboard-go-live-progress")).not.toBeNull());
    expect(m.find("h1").textContent).toBe("Going live");
    expect(m.api.goLive).toHaveBeenCalledTimes(1);
  });

  it("shows the end of one that began and has failed already", async () => {
    const m = await lost(goLiveIdle, failed(refused("another_box")));
    await vi.waitFor(() =>
      expect(m.line()).toBe("Going live failed because this restaurant has another box."),
    );
    expect(m.api.goLive).toHaveBeenCalledTimes(1);
  });

  it("says that the restaurant is live when the run has ended by then", async () => {
    const m = await lost(goLiveIdle, goLiveIdle, { live: true });
    await vi.waitFor(() => expect(m.pack()?.opened).toBe("live"));
  });

  it.each([goLiveIdle, failed(refused("cancelled"))])(
    "keeps the form when none began, and says that the press did not work: %o",
    async (view) => {
      const m = await lost(view, view);
      await vi.waitFor(() => expect(m.line()).toBe(GENERAL));
      const button = m.find<WtButton>("[data-test=go-live]");
      expect([button.loading, button.disabled]).toEqual([false, false]);
      expect(m.find<HTMLInputElement>("input[name=understand]").checked).toBe(true);
      expect(m.api.goLive).toHaveBeenCalledTimes(1);
    },
  );

  it("asks until the box answers, and never presses again", async () => {
    const m = await lost(goLiveIdle, LOST);
    expect(m.find<WtButton>("[data-test=go-live]").loading).toBe(true);
    m.box.run = goLiveChecking;
    await vi.waitFor(() => expect(m.find("dashboard-go-live-progress")).not.toBeNull(), 5_000);
    expect(m.api.goLive).toHaveBeenCalledTimes(1);
  });
});

describe("the restaurant is live", () => {
  it("says so at the end of the run, in place of the steps", async () => {
    const m = await mount(saved);
    await m.end({ live: true });
    expect(m.pack().opened).toBe("live");
    expect(m.pack().name).toBe("Casa Delgado");
    expect(m.find("h1")).toBeNull();
    await vi.waitFor(() =>
      expect(m.pack().shadowRoot!.activeElement).toBe(m.pack().shadowRoot!.querySelector("h1")),
    );
  });

  it("offers a new pack when it is opened again while nobody saved one", async () => {
    const m = await mount(goLiveIdle, {});
    m.box.page = { live: true };
    m.el.sessionKey = "again";
    await vi.waitFor(() => expect(m.pack()?.opened).toBe("again"));
    expect(m.done).not.toHaveBeenCalled();
  });

  it("goes to the Dashboard when it is opened again and somebody saved the pack", async () => {
    const m = await mount(goLiveIdle);
    m.box.page = { live: true };
    m.box.todo = ["tills"];
    m.el.sessionKey = "again";
    await vi.waitFor(() => expect(m.done).toHaveBeenCalledTimes(1));
    expect(m.pack()).toBeNull();
  });

  async function used(report: Promise<boolean>) {
    const m = await mount(saved);
    m.api.reportSetupPackUse.mockReturnValue(report);
    await m.end({ live: true });
    await pressPack(m.pack(), "make-pack");
    await vi.waitFor(() => expect(packButton(m.pack(), "download")).not.toBeNull());
    await pressPack(m.pack(), "download");
    await vi.waitFor(() => expect(packButton(m.pack(), "to-dashboard")).not.toBeNull());
    return m;
  }

  it("waits for the report of the pack's use before it leaves, once", async () => {
    let reported!: (accepted: boolean) => void;
    const m = await used(new Promise((done) => (reported = done)));
    await pressPack(m.pack(), "to-dashboard");
    await pressPack(m.pack(), "to-dashboard");
    expect(m.done).not.toHaveBeenCalled();
    reported(true);
    await vi.waitFor(() => expect(m.done).toHaveBeenCalled());
    await m.el.updateComplete;
    expect(m.done).toHaveBeenCalledTimes(1);
  });

  it("does not wait for ever for a report nobody answers", async () => {
    const m = await used(new Promise(() => {}));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    packButton(m.pack(), "to-dashboard")!.click();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(m.done).toHaveBeenCalledTimes(1);
  });
});

it("shows somebody who lost the right during the run what it shows anybody without it", async () => {
  const signIn = vi.fn();
  const m = await mount(goLiveChecking, {
    permissionContinuation: { signIn } as unknown as GoLiveScreen["permissionContinuation"],
  });
  await m.end({ refused: { code: NO_RIGHT.code, params: {} } });
  expect(m.line()).toContain("Only an administrator can go live.");
  expect(m.buttons()).toContain("primary Sign in as an administrator to go live");
  await vi.waitFor(() => expect(m.focused()).toBe(m.find("h1")));
});

it("asks for a certificate where the one the box holds failed", async () => {
  const error = { code: "setup.certificate_refused", params: { reason: "unusable" } };
  const m = await mount(goLiveChecking);
  await m.end({ failed: error, stopped: false });
  m.box.run = goLiveIdle;
  m.box.page = { ...noCertificate, certificate: { ...goLivePage.certificate } };
  await userEvent.click(m.main());
  const part = () => m.find("vf-go-live-certificate")?.shadowRoot;
  await vi.waitFor(() => expect(part()?.querySelector("wt-file-input")).toBeTruthy());
  expect(part()!.querySelector(".bad")!.textContent).toBe("This certificate cannot be used");
});
