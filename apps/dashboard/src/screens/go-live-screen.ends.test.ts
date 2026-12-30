import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
import { DashboardApi } from "../api/client.js";
import type { GoLiveView } from "../api/servers-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { LOST, packApi } from "./go-live-pack.test-support.js";
import { UNKNOWN, type GoLiveEnded } from "./go-live-progress.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import {
  goLiveApi,
  goLiveCertificate,
  goLiveChecking,
  goLiveIdle,
  goLivePage,
} from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

type Continuation = GoLiveScreen["permissionContinuation"];
const GENERAL = "Request unsuccessful, please try again.";
const FULL = "Going live failed because the box does not have enough free space.";
const NO_RIGHT = { code: "authorization.not_permitted", params: {}, status: 403 };
const refused = (reason: string, params = {}) => ({
  code: "go_live.refused",
  params: { reason, ...params },
});
const agency = refused("fiscal_test", { status: "rejected", rejectionCodes: ["4112"] });
const saved: GoLiveView = { ...goLiveIdle, status: "saved" };
const pressed = { legalName: "Casa Delgado", taxId: "B12345674", certificateRevision: "1" };
const failed = (error: GoLiveView["error"], closed = false): GoLiveView => ({
  ...{ status: "failed", error, pressed },
  shutdown: closed ? { phase: "paused", goLive: true } : { phase: "idle" },
});
const full = failed(refused("space_low", { freeable: 5e6 }), true);

beforeEach(() => {
  setLocale("en-GB");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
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

type Props = Partial<GoLiveScreen>;
async function mount(run: Box["run"], props: Props = {}, page: object = goLivePage) {
  const box: Box = { run, page, todo: ["pack"] };
  const answer = async <T extends object>(now: T) => {
    if ("code" in now) throw now;
    return now as Exclude<T, { code: string }>;
  };
  const api = {
    ...packApi(),
    getBoxHealth: async () => ({ clock: {} }),
    getGoLive: vi.fn(() => answer(box.run)),
    getGoLivePage: vi.fn(() => answer(box.page)),
    getRecoveryStatus: vi.fn(async (): Promise<unknown> => undefined),
    goLive: vi.fn(async (): Promise<GoLiveView> => goLiveChecking),
    cancelBoxShutdown: vi.fn(async () => ({ phase: "idle" })),
    getStillToDo: vi.fn(() => answer(box.todo)),
  };
  const [back, done] = [vi.fn(), vi.fn()];
  const { el, host } = await mountWidget<GoLiveScreen>("dashboard-go-live", {
    api: goLiveApi(api),
    certificate: goLiveCertificate(),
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

describe("a run that failed", () => {
  const address = refused("details_changed", { field: "address" });
  const changed = "Going live failed because somebody changed the restaurant’s address.";
  const noRoom = refused("space_low", { freeable: null });
  const counted = { refusal: refused("space_low", { freeable: 5e6 }) };
  const ADMIN = "Going live failed because only an administrator can go live.";
  const [AGAIN, SEE] = ["Start again", "See what takes up space"];
  const BAD = "Cannot be used for tax ID B12345674";
  const TAX_ID = "Going live failed because this certificate cannot be used for tax ID B12345674.";
  const NAME =
    "Going live failed because the tax agency does not know the tax ID B12345674 with the name Casa Delgado.";
  const misspelt = refused("fiscal_test", { status: "rejected", rejectionCodes: ["4104"] });
  const corrected = { ...goLivePage, taxId: "11111111H" };
  const renewed = { ...goLivePage, certificate: { ...goLivePage.certificate, revision: "2" } };
  it.each([
    ["ended", address, goLivePage, changed, AGAIN],
    // The page did not start the run, and still names its tax ID.
    ["ended", agency, goLivePage, TAX_ID, AGAIN, BAD],
    ["opened again", agency, goLivePage, TAX_ID, AGAIN, BAD],
    ["opened again", agency, goLivePage, TAX_ID, AGAIN, undefined, renewed],
    ["opened again", agency, renewed, TAX_ID, AGAIN, undefined, renewed],
    ["ended", agency, LOST, TAX_ID, AGAIN, BAD],
    // The line says what was refused, not what somebody saved since, which has not failed.
    ["ended", agency, corrected, TAX_ID, AGAIN, undefined, corrected],
    ["opened again", misspelt, corrected, NAME, AGAIN, undefined, corrected],
    ["ended", noRoom, goLivePage, FULL, SEE],
    ["opened again", noRoom, counted, FULL, "Free up space"],
    ["opened again", refused("person_not_allowed"), goLivePage, ADMIN, AGAIN],
    ["opened again", noRoom, LOST, FULL, SEE],
    ["opened again", noRoom, goLivePage, FULL, AGAIN],
    ["opened again", noRoom, { refusal: refused("another_box") }, FULL, AGAIN],
    ["ended closed", full.error!, goLivePage, FULL, "Free up space"],
    ["opened again closed", full.error!, goLivePage, FULL, "Free up space"],
    ["opened again closed", UNKNOWN, goLivePage, GENERAL, undefined],
  ])(
    "says why, and leads back and to what stops it, or to the form: %s, %o, %o",
    async (how, error, page, line, way, bad?: string, then: object = goLivePage) => {
      const closed = how.endsWith("closed");
      const ended = how.startsWith("ended");
      const m = await mount(ended ? goLiveChecking : failed(error, closed), {}, page);
      if (ended) await m.end({ failed: error, stopped: closed, pressed });
      await vi.waitFor(() => expect(m.line()).toBe(line));
      await m.headed();
      const back = "Go back to Preparation";
      expect(m.buttons()).toEqual(
        way ? [`secondary ${back}`, `primary ${way}`] : [`primary ${back}`],
      );
      expect(m.back_().href || undefined).toBe(closed ? undefined : "/overview");
      if (closed) expect(m.api.getGoLivePage).not.toHaveBeenCalled();
      expect(m.api.cancelBoxShutdown).not.toHaveBeenCalled();
      if (way !== AGAIN)
        return expect(m.main().href || undefined).toBe(way && "/box-status/view/box/row/disk");
      // The box counts what can be freed only after it says that the run failed.
      const counted = refused("space_low", { freeable: 5e6 });
      Object.assign(m.box, { run: failed(error === noRoom ? counted : error), page: then });
      await userEvent.click(m.main());
      await vi.waitFor(() => expect(m.find("vf-go-live-certificate-row")).not.toBeNull());
      const row = m.find("vf-go-live-certificate-row").shadowRoot!;
      expect(row.querySelector(".bad")?.textContent).toBe(bad);
      expect(m.buttons()).toEqual([
        "secondary Cancel",
        `primary ${bad === undefined ? "Go live" : "Replace certificate"}`,
      ]);
      expect(m.find("input[name=understand]") === null).toBe(bad !== undefined);
      if (error !== noRoom) return;
      m.el.sessionKey = "another person";
      await vi.waitFor(() => expect(m.line()).toBe(FULL));
    },
  );

  const safeMode = refused("safe_mode");
  it.each([
    ["ended", { refusal: safeMode }, []],
    ["opened again", { refusal: safeMode }, []],
    ["opened again", goLivePage, [`primary ${AGAIN}`]],
  ])("offers only the way back until safe mode has ended: %s, %o", async (how, page, start) => {
    const m = await mount(how === "ended" ? goLiveChecking : failed(safeMode), {}, page);
    if (how === "ended") await m.end({ failed: safeMode, stopped: false, pressed });
    await vi.waitFor(() =>
      expect(m.line()).toBe("Going live failed because Waitron is in safe mode."),
    );
    expect(m.buttons()).toEqual(["secondary Go back to Preparation", ...start]);
  });

  it("no longer blames a certificate that the agency has accepted since", async () => {
    const m = await mount(failed(agency));
    await vi.waitFor(() => expect(m.line()).toBe(TAX_ID));
    m.box.run = { ...failed(agency), pressed: { ...pressed, certificateAccepted: true as const } };
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.find("vf-go-live-certificate-row")).not.toBeNull());
    expect(m.find("vf-go-live-certificate-row").shadowRoot!.querySelector(".bad")).toBeNull();
    expect(m.buttons()).toEqual(["secondary Cancel", "primary Go live"]);
  });

  const same = { ...goLivePage, legalName: "Casa Delgado" };
  const CHANGE = "Change in Venue settings";
  it.each([
    ["ended", same, CHANGE],
    ["opened again", same, CHANGE],
    ["opened again", { ...same, legalName: "Casa Delgado S.L." }, AGAIN],
    ["opened again", { ...same, taxId: "11111111H" }, AGAIN],
  ])(
    "leads to the details the tax agency does not know until they change: %s, %o",
    async (how, page, way) => {
      const m = await mount(how === "ended" ? goLiveChecking : failed(misspelt), {}, page);
      if (how === "ended") await m.end({ failed: misspelt, stopped: false, pressed });
      await vi.waitFor(() => expect(m.line()).toBe(NAME));
      expect(m.buttons()).toEqual(["secondary Go back to Preparation", `primary ${way}`]);
      if (way === CHANGE) expect(m.main().href).toBe("/venue-settings/view/business");
    },
  );

  const accountUrl = "https://cloud.test/account";
  const cloud = (reason?: string, params = {}) => ({
    code: "cloud.binding_conflict",
    params: { ...(reason && { reason }), ...params },
  });
  const OWNER = "this Waitron Cloud account has no active owner.";
  it.each([
    [cloud("permission_denied", { accountUrl }), OWNER, "Open Waitron Cloud", accountUrl],
    [cloud("permission_denied"), OWNER, "Cloud services", "/cloud"],
    [cloud(), "Waitron Cloud refused the change.", AGAIN, undefined],
  ])(
    "leads to the Cloud account in a new tab, else to Cloud services or the form: %o",
    async (error, cause, way, href) => {
      const m = await mount(goLiveChecking);
      await m.end({ failed: error, stopped: false, pressed });
      await vi.waitFor(() => expect(m.line()).toBe(`Going live failed because ${cause}`));
      expect(m.buttons()).toEqual(["secondary Go back to Preparation", `primary ${way}`]);
      expect(m.main().href).toBe(href);
      expect(m.main().target).toBe(href === accountUrl ? "_blank" : undefined);
    },
  );

  const ways = (way: string) => ["secondary Go back to Preparation", `primary ${way}`];
  const denied = cloud("permission_denied", { accountUrl });
  async function cloudFailure() {
    // The test's browser opens no tab.
    const stay = (event: Event) => event.preventDefault();
    document.addEventListener("click", stay);
    onTestFinished(() => document.removeEventListener("click", stay));
    const seen = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const m = await mount(goLiveChecking);
    await m.end({ failed: denied, stopped: false, pressed });
    await vi.waitFor(() => expect(m.buttons()).toEqual(ways("Open Waitron Cloud")));
    const turn = async (state: DocumentVisibilityState) => {
      seen.mockReturnValue(state);
      document.dispatchEvent(new Event("visibilitychange"));
      await m.el.updateComplete;
    };
    return { ...m, turn };
  }
  type CloudFailure = Awaited<ReturnType<typeof cloudFailure>>;
  const click = (m: CloudFailure) => userEvent.click(m.main());
  const middleClick = async (m: CloudFailure) => {
    m.main().focus();
    const init = { button: 1, bubbles: true, composed: true, cancelable: true };
    m.main().dispatchEvent(new MouseEvent("auxclick", init));
  };
  const fromTab = async (m: CloudFailure) => {
    await m.turn("hidden");
    expect(m.buttons()).toEqual(ways("Open Waitron Cloud"));
    await m.turn("visible");
  };
  const fromWindow = async (m: CloudFailure) => {
    window.dispatchEvent(new Event("focus"));
    await m.el.updateComplete;
  };

  it.each([
    ["a click, back from the new tab", true, click, fromTab],
    ["a click, the keyboard moved to the other button", false, click, fromTab],
    ["a click, back from a window beside this one", true, click, fromWindow],
    ["a middle click, back from the new tab", true, middleClick, fromTab],
  ])(
    "offers Start again once the person is back from the Cloud account: %s",
    async (_how, onButton, press, comeBack) => {
      const m = await cloudFailure();
      await m.turn("visible");
      expect(m.buttons()).toEqual(ways("Open Waitron Cloud"));

      await press(m);
      if (!onButton) m.back_().focus();
      await m.el.updateComplete;
      expect(m.buttons()).toEqual(ways("Open Waitron Cloud"));
      await comeBack(m);
      expect(m.buttons()).toEqual(ways(AGAIN));
      expect(m.line()).toBe(`Going live failed because ${OWNER}`);
      const focused = onButton ? m.main() : m.back_();
      await vi.waitFor(() => expect(m.el.shadowRoot!.activeElement).toBe(focused));

      m.box.run = failed(denied);
      await userEvent.click(m.main());
      await vi.waitFor(() => expect(m.find("[data-test=go-live]")).not.toBeNull());
    },
  );

  it("coming back from the Cloud account leaves the button of a later failure", async () => {
    const m = await cloudFailure();
    await click(m);
    m.box.run = goLiveChecking;
    m.el.sessionKey = "another person";
    await m.end({ failed: noRoom, stopped: false, pressed });
    await vi.waitFor(() => expect(m.buttons()).toEqual(ways(SEE)));
    await fromWindow(m);
    expect(m.buttons()).toEqual(ways(SEE));
  });

  it("coming back from the Cloud account changes nothing on a page that was left", async () => {
    const m = await cloudFailure();
    await click(m);
    m.el.remove();
    await fromWindow(m);
    expect(m.buttons()).toEqual(ways("Open Waitron Cloud"));
  });

  const accepted = { ...pressed, certificateAccepted: true as const };
  const unanswered = refused("fiscal_test", { status: "uncertain", rejectionCodes: [] });
  it.each([
    ["the certificate", agency],
    ["the name", misspelt],
    ["no answer", unanswered],
  ])("opens on the form once a later Valid ended the refusal: %s", async (_what, error) => {
    const m = await mount({ ...failed(error), pressed: accepted });
    await vi.waitFor(() => expect(m.find("vf-go-live-certificate-row")).not.toBeNull());
    expect(m.find("vf-go-live-certificate-row").shadowRoot!.querySelector(".bad")).toBeNull();
    expect(m.line()).toBe("");
    expect(m.buttons()).toEqual(["secondary Cancel", "primary Go live"]);
  });

  it.each([
    ["for another reason", false, FULL],
    ["with Preparation closed", true, TAX_ID],
  ])("still opens on a failure %s after a later Valid", async (_what, closed, line) => {
    const m = await mount({ ...failed(closed ? agency : noRoom, closed), pressed: accepted });
    await vi.waitFor(() => expect(m.line()).toBe(line));
    await m.headed();
  });

  it.each([
    [{ code: "server.internal", status: 500 }, GENERAL],
    [NO_RIGHT, "You don't have permission to do that."],
  ])("says that the way back was refused, and then goes back once: %o", async (error, line) => {
    const m = await mount(full);
    m.api.cancelBoxShutdown.mockRejectedValueOnce(error);
    await vi.waitFor(() => expect(m.line()).toBe(FULL));
    await userEvent.click(m.back_());
    await vi.waitFor(() => expect(m.line()).toBe(line));
    expect(m.back).not.toHaveBeenCalled();
    m.back_().click();
    m.back_().click();
    await vi.waitFor(() => expect(m.back).toHaveBeenCalledTimes(1));
    expect(m.api.cancelBoxShutdown).toHaveBeenCalledTimes(2);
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
    const asked = { permission: "node.manage", title: "permission_sign_in.go_back" };
    expect(signIn.mock.calls).toEqual([[expect.objectContaining(asked)]]);
  });

  it("keeps the failure behind the sign-in to go back, until the box says otherwise", async () => {
    let stop!: () => void;
    const signIn = vi.fn(async () => {
      // Opening the window starts the page afresh, for somebody whose right is gone.
      m.box.run = NO_RIGHT;
      m.el.sessionKey = "the window is open";
      await new Promise<void>((closed) => (stop = closed));
      m.el.sessionKey = "the window is closed";
      return "stopped";
    });
    const permissionContinuation = { signIn, takeHandOver: () => undefined };
    const m = await mount(full, {
      permissionContinuation: permissionContinuation as unknown as Continuation,
    });
    m.api.cancelBoxShutdown.mockRejectedValueOnce(NO_RIGHT);
    await vi.waitFor(() => expect(m.line()).toBe(FULL));
    await userEvent.click(m.back_());
    for (const reads of [2, 3]) {
      await vi.waitFor(() => expect(m.api.getGoLive).toHaveBeenCalledTimes(reads));
      await new Promise((done) => setTimeout(done));
      await m.el.updateComplete;
      expect(m.line()).toBe(FULL);
      expect(m.buttons()).toEqual(["secondary Go back to Preparation", "primary Free up space"]);
      expect(m.find("h1").textContent).toBe("Going live");
      stop();
    }
    m.box.run = goLiveIdle;
    m.el.sessionKey = "somebody with the right";
    await vi.waitFor(() => expect(m.find("[data-test=go-live]")).not.toBeNull());
    expect(m.find("h1").textContent).toBe("Go live");
  });
});

it("offers to ask the tax agency again after its refusal of a run, until it accepts", async () => {
  const m = await mount(failed(agency));
  await vi.waitFor(() => expect(m.main()?.textContent!.trim()).toBe("Start again"));
  await userEvent.click(m.main());
  const row = () => m.find("vf-go-live-certificate-row")?.shadowRoot;
  const ask = () => row()?.querySelector<WtButton>("[data-test=certificate-validate]");
  await vi.waitFor(() => expect(ask()).toBeTruthy());
  await userEvent.click(ask()!);
  const check = () => row()!.querySelector("dashboard-aeat-certificate-validate");
  await vi.waitFor(() => expect(check()).not.toBeNull());
  m.box.run = { ...failed(agency), pressed: { ...pressed, certificateAccepted: true as const } };
  check()!.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(m.find("[data-test=go-live]")).not.toBeNull());
  expect(ask()).toBeNull();
  expect(m.api.getGoLivePage).toHaveBeenLastCalledWith(false, true);
});

describe("a press whose answer is lost", () => {
  const sent = { shown: goLivePage, letters: "" };
  const answered = (body: BodyInit, status: number) => () =>
    new DashboardApi("", async () => new Response(body, { status })).goLive(sent);
  const cut = new ReadableStream({ start: (body) => body.error(new TypeError()) });
  const running = JSON.stringify({ error: refused("running") });
  const dropped = (): Promise<GoLiveView> => Promise.reject(LOST);
  const cancelled = failed(refused("cancelled"));
  const another = failed(refused("another_box"));
  const other = "Going live failed because this restaurant has another box.";
  const validSince = {
    ...failed(agency),
    pressed: { ...pressed, certificateAccepted: true as const },
  };
  const CERTIFICATE =
    "Going live failed because this certificate cannot be used for tax ID B12345674.";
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
    ["the answer is empty", goLiveIdle, goLiveChecking, answered("", 202), "steps"],
    ["the answer is null", goLiveIdle, goLiveChecking, answered("null", 202), "steps"],
    ["a gateway answers", goLiveIdle, goLiveChecking, answered("Bad gateway", 502), "steps"],
    ["somebody else had pressed", goLiveIdle, goLiveChecking, answered(running, 409), "steps"],
    ["the run has failed already", goLiveIdle, another, dropped, other],
    ["it has failed, as had an earlier one", cancelled, another, dropped, other],
    ["it has failed, though a Valid came since", goLiveIdle, validSince, dropped, CERTIFICATE],
    ["the restaurant is live by then", goLiveIdle, goLiveIdle, dropped, "live"],
  ])("asks the box and says so when %s", async (_what, before, after, press, shown) => {
    const m = await lost(before, after, shown === "live" ? { live: true } : goLivePage, press);
    const drawn = () => (m.progress() ? "steps" : (m.pack()?.opened ?? m.line()));
    await vi.waitFor(() => expect(drawn()).toBe(shown));
    if (shown === "live") expect(m.api.getGoLivePage).toHaveBeenLastCalledWith(true, true);
    else if (shown !== "steps") expect(m.api.getGoLivePage).toHaveBeenLastCalledWith(true);
    if (shown === other) expect(m.main().href).toBe("/servers");
    expect(m.api.goLive).toHaveBeenCalledTimes(1);
  });

  it.each([goLiveIdle, cancelled])(
    "keeps the form when none began, and says that the press did not work: %o",
    async (view) => {
      const m = await lost(view, LOST, goLivePage);
      await vi.waitFor(() => expect(m.line()).toBe("Can't reach the box."));
      m.box.run = view;
      await vi.waitFor(() => expect(m.line()).toBe(GENERAL), 5_000);
      const button = m.find<WtButton>("[data-test=go-live]");
      expect([button.loading, button.disabled]).toEqual([false, false]);
      expect(m.find<HTMLInputElement>("input[name=understand]").checked).toBe(true);
      expect(m.api.goLive).toHaveBeenCalledTimes(1);
    },
  );

  it("does not make the next press wait for an invoice code from the start", async () => {
    const m = await lost(goLiveIdle, goLiveIdle, goLivePage);
    await vi.waitFor(() => expect(m.line()).toBe(GENERAL));
    // The box counts the wait from an opening, which the reading after the press is not.
    expect(m.api.getGoLivePage.mock.calls).toEqual([[false], [true, true]]);
  });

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
    else {
      await new Promise((done) => setTimeout(done, 2_500));
      expect(page.assign).toHaveBeenCalledTimes(1);
      expect(m.find<WtButton>("[data-test=go-live]").loading).toBe(true);
    }
    expect(m.api.goLive).toHaveBeenCalledTimes(1);
  });
});

describe("the restaurant is live", () => {
  it("shows a failed clock read after a failed run", async () => {
    const refusal = refused("time_not_synchronised");
    const m = await mount(failed(refusal), {}, { refusal });
    m.el.api.goLiveClockChallenge = vi.fn().mockRejectedValue(LOST);
    await vi.waitFor(() => expect(m.main()?.textContent?.trim()).toBe("Check the time"));
    await userEvent.click(m.main());
    expect(m.line()).toBe(GENERAL);
  });

  it.each(["waiting", "signed out", "rights", "agrees"])(
    "checks Live again after a jump: %s",
    async (outcome) => {
      const signIn = vi.fn(async () => "stopped");
      const m = await mount(saved, {
        permissionContinuation: { signIn } as unknown as Continuation,
      });
      let offset = 3600000;
      Object.assign(m.el.api, {
        getBoxHealth: async () => ({ clock: { waiting: { cause: "clock_jumped" } } }),
        clockChallenge: async () => ({
          challengeId: "new",
          boxAt: new Date(Date.now() - offset).toISOString(),
        }),
        clockSet: async () => {
          offset = 0;
          if (outcome === "rights") throw NO_RIGHT;
          if (outcome === "agrees")
            throw { code: "clock.set_refused", params: { reason: "agrees" } };
          return { stepMs: outcome === "signed out" ? 3600000 : 120000 };
        },
      });
      await m.end({ live: true });
      expect(m.pack()).toBeNull();
      expect(m.el.shadowRoot!.textContent).toContain("The two times do not match.");
      await userEvent.click(m.find("[data-test=set-clock]"));
      expect(m.pack()).toBeNull();
      if (outcome === "rights") {
        expect(m.el.shadowRoot!.activeElement).toBe(m.find("h2"));
        await userEvent.click(m.main());
        expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ permission: "node.manage" }));
      } else if (outcome === "signed out") {
        expect(m.find("h2 + p")?.textContent).toContain("Sign in again");
        expect(m.line()).toBeFalsy();
      } else expect(m.buttons()).toEqual(["primary Confirm the time"]);
    },
  );

  it("asks again on Live and confirms only a fresh reading before offering the pack", async () => {
    const m = await mount(saved);
    const clockConfirm = vi.fn(async () => ({}));
    let offset = 0;
    let count = 0;
    Object.assign(m.el.api, {
      getBoxHealth: async () => ({ clock: { waiting: { cause: "start" } } }),
      clockChallenge: async () => ({
        challengeId: String(++count),
        boxAt: new Date(Date.now() - offset).toISOString(),
      }),
      clockConfirm,
    });
    await m.end({ live: true });
    expect(m.pack()).toBeNull();
    expect(m.find("h2").textContent).toBe("Check the time");
    expect(m.el.shadowRoot!.activeElement).toBe(m.find("h2"));
    expect(m.buttons()).toEqual(["primary Confirm the time"]);
    expect(clockConfirm).not.toHaveBeenCalled();
    offset = 120_000;
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.find("[data-test=set-clock]")).not.toBeNull());
    expect(clockConfirm).not.toHaveBeenCalled();
    offset = 0;
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.main().textContent!.trim()).toBe("Confirm the time"));
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.pack()?.opened).toBe("live"));
    expect(clockConfirm.mock.calls).toEqual([[{ challengeId: "4", asShown: true }]]);
  });

  it("sets a waiting Live box from a new device reading on an explicit press", async () => {
    const m = await mount(saved);
    const clockSet = vi
      .fn<(input: { challengeId: string; deviceAt: number }) => Promise<{ stepMs: number }>>()
      .mockResolvedValue({ stepMs: 120_000 });
    let count = 0;
    Object.assign(m.el.api, {
      getBoxHealth: async () => ({
        clock: clockSet.mock.calls.length ? {} : { waiting: { cause: "start" } },
      }),
      clockChallenge: async () => ({
        challengeId: String(++count),
        boxAt: new Date(Date.now() - 120_000).toISOString(),
      }),
      clockSet,
    });
    await m.end({ live: true });
    expect(m.el.shadowRoot!.textContent).not.toContain("Nothing has changed");
    const before = Date.now();
    expect(m.find("[data-test=set-clock]")).not.toBeNull();
    await userEvent.click(m.find("[data-test=set-clock]"));
    await vi.waitFor(() => expect(m.pack()?.opened).toBe("live"));
    expect(clockSet.mock.calls).toEqual([[{ challengeId: "2", deviceAt: expect.any(Number) }]]);
    expect(clockSet.mock.calls[0]![0].deviceAt).toBeGreaterThanOrEqual(before);
  });

  it("keeps the reopened pack when internet time returns during the check", async () => {
    const m = await mount(goLiveIdle);
    Object.assign(m.el.api, {
      getBoxHealth: vi
        .fn()
        .mockResolvedValueOnce({ clock: { waiting: { cause: "start" } } })
        .mockResolvedValue({ clock: {} }),
      clockChallenge: async () => ({ challengeId: "fresh", boxAt: new Date().toISOString() }),
    });
    m.box.page = { live: true };
    m.el.sessionKey = "reopened";
    await vi.waitFor(() => expect(m.buttons()).toEqual(["primary Confirm the time"]));
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.pack()?.opened).toBe("again"));
  });

  it("retries a lost Live clock read without starting over", async () => {
    const m = await mount(saved);
    Object.assign(m.el.api, {
      getBoxHealth: vi.fn().mockRejectedValueOnce(LOST).mockResolvedValue({ clock: {} }),
    });
    await m.end({ live: true });
    expect(m.pack()).toBeNull();
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.pack()?.opened).toBe("live"));
    expect(m.api.goLive).not.toHaveBeenCalled();
  });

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

describe("safe mode ends while the page is open", () => {
  const never = () => new Promise<never>(() => {});
  /** From here the box, which is restarting, answers nothing. */
  async function ends(m: Awaited<ReturnType<typeof mount>>) {
    m.api.getGoLive.mockImplementation(never);
    m.api.getGoLivePage.mockImplementation(never);
    m.el.safeMode = false;
    await m.el.updateComplete;
  }

  it("keeps the form and its tick", async () => {
    const m = await mount(goLiveIdle, { safeMode: true });
    const tick = () => m.find<HTMLInputElement>("input[name=understand]");
    await vi.waitFor(() => expect(tick()).not.toBeNull());
    await userEvent.click(tick());
    await ends(m);
    expect(tick()?.checked).toBe(true);
  });

  it("keeps the run on the page", async () => {
    const m = await mount(goLiveChecking, { safeMode: true });
    await vi.waitFor(() => expect(m.progress()).not.toBeNull());
    const shown = m.progress();
    await ends(m);
    expect(m.progress()).toBe(shown);
  });

  it("keeps the live restaurant's time on the page", async () => {
    const api = goLiveApi({
      getGoLivePage: async () => ({ live: true }),
      getStillToDo: async () => ["pack"],
      getBoxHealth: async () => ({ clock: { waiting: { cause: "start" } } }),
      clockChallenge: async () => ({ challengeId: "1", boxAt: new Date().toISOString() }),
    });
    const m = await mount(goLiveIdle, { safeMode: true, api });
    await vi.waitFor(() => expect(m.find("strong")).not.toBeNull());
    await ends(m);
    expect(m.find("h2").textContent).toBe("Check the time");
    expect(m.find("strong")).not.toBeNull();
  });

  it("keeps a failure with another cause, and offers Start again", async () => {
    const m = await mount(
      failed(refused("details_changed", { field: "address" })),
      { safeMode: true },
      { refusal: refused("safe_mode") },
    );
    const line = "Going live failed because somebody changed the restaurant’s address.";
    await vi.waitFor(() => expect(m.line()).toBe(line));
    m.box.run = goLiveIdle;
    m.box.page = goLivePage;
    m.el.safeMode = false;
    await vi.waitFor(() => expect(m.api.getGoLivePage).toHaveBeenCalledTimes(2));
    await m.el.updateComplete;
    expect(m.line()).toBe(line);
    expect(m.buttons()).toEqual(["secondary Go back to Preparation", "primary Start again"]);
  });

  const tick = (m: Awaited<ReturnType<typeof mount>>) =>
    m.find<HTMLInputElement>("input[name=understand]");
  /** Go live is pressed, and the box takes it up. */
  async function press() {
    const m = await mount(goLiveIdle, { safeMode: true });
    await vi.waitFor(() => expect(tick(m)).not.toBeNull());
    m.box.run = goLiveChecking;
    await userEvent.click(tick(m));
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.progress()).not.toBeNull());
    return m;
  }
  /** The pressed run fails at the box, which is in safe mode until its restart forgets the run. */
  async function pressFails(error: GoLiveView["error"], line: string) {
    const m = await press();
    m.box.run = failed(error);
    m.box.page = { refusal: refused("safe_mode") };
    await vi.waitFor(() => expect(m.line()).toBe(line), { timeout: 5000 });
    m.box.run = goLiveIdle;
    m.box.page = goLivePage;
    return m;
  }

  it("shows the plain form after a pressed run that safe mode refused", async () => {
    const m = await pressFails(
      refused("safe_mode"),
      "Going live failed because Waitron is in safe mode.",
    );
    expect(m.buttons()).toEqual(["secondary Go back to Preparation"]);
    m.el.safeMode = false;
    await vi.waitFor(() => expect(m.buttons()).toEqual(["secondary Cancel", "primary Go live"]));
    expect(tick(m).checked).toBe(false);
    expect(m.line()).toBeFalsy();
  });

  it("keeps a pressed run's failure with another cause, and Start again works", async () => {
    const line = "Going live failed because a card reader is being tested.";
    const m = await pressFails(refused("reader_test"), line);
    expect(m.buttons()).not.toContain("primary Start again");
    m.el.safeMode = false;
    await vi.waitFor(() =>
      expect(m.buttons()).toEqual(["secondary Go back to Preparation", "primary Start again"]),
    );
    expect(m.line()).toBe(line);
    await userEvent.click(m.main());
    await vi.waitFor(() => expect(m.buttons()).toEqual(["secondary Cancel", "primary Go live"]));
    expect(tick(m).checked).toBe(false);
  });

  it("keeps the steps of a pressed run that still goes", async () => {
    const m = await press();
    const shown = m.progress();
    await ends(m);
    expect(m.progress()).toBe(shown);
  });

  it("asks the box again while Preparation stays closed", async () => {
    const m = await mount(full, { safeMode: true });
    await vi.waitFor(() => expect(m.line()).toBe(FULL));
    m.box.run = goLiveIdle;
    m.el.safeMode = false;
    await vi.waitFor(() => expect(m.buttons()).toEqual(["secondary Cancel", "primary Go live"]));
  });
});

it.each([
  [{ ...goLivePage, legalName: pressed.legalName }, "Bar A uses this same tax ID."],
  [{ ...goLivePage, legalName: pressed.legalName, taxId: "11111111H" }, "11111111H"],
  [{ refusal: refused("another_box") }, "This restaurant has another box."],
] as const)("reopens a refused switch with current details %s", async (page, line) => {
  const clash = refused("letters_taken", { displayName: "Bar A", letters: "" });
  const m = await mount(failed(clash), {}, page);
  await vi.waitFor(() =>
    expect("taxId" in page ? m.el.shadowRoot!.textContent : m.line()).toContain(line),
  );
  expect(m.line()).not.toContain(GENERAL);
  if ("taxId" in page) {
    expect(m.find<HTMLInputElement>("[name=understand]").checked).toBe(false);
    if (page.taxId === pressed.taxId)
      await vi.waitFor(() =>
        expect(m.el.shadowRoot!.activeElement).toBe(m.find("[name=sharedTaxId]")),
      );
    else expect(m.el.shadowRoot!.textContent).not.toContain("Bar A uses this same tax ID.");
  }
});
