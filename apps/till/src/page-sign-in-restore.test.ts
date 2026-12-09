import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PageSignInRestore, type PageSignInHost, type SignInRead } from "./page-sign-in-restore.js";
import type { SessionPerson } from "./api/client.js";
import type { ResumedSession } from "./api/device-session-api.js";
import type { FirstReadView } from "./state/first-read.js";
import * as pageSignIn from "./state/page-sign-in.js";
import { loadedAs } from "../test/page-load.js";

const ANA = { personId: "p1", displayName: "Ana" };

function fakeHost(resume: () => Promise<ResumedSession>) {
  let moment = 0;
  let person: SessionPerson | null = null;
  const shown: { view: FirstReadView | undefined; read?: SignInRead }[] = [];
  const host = {
    api: () => ({ resume: vi.fn(resume), logout: vi.fn(async () => {}) }),
    moment: () => [moment],
    person: vi.fn((to?: SessionPerson | null) => (to === undefined ? person : (person = to))),
    show: (view: FirstReadView | undefined, read?: SignInRead) => void shown.push({ view, read }),
    refused: () => false,
    answered: () => true,
    reboot: vi.fn(),
    signIn: vi.fn(),
    idleBy: () => undefined,
    timeoutSeconds: () => null,
  } satisfies PageSignInHost;
  return { host, shown, moveOn: () => moment++, named: () => person };
}

beforeEach(() => {
  loadedAs("reload");
  pageSignIn.save({ ...ANA, idleBy: null });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

it("offers Try again once the box has been silent long enough, and only then boots again", async () => {
  const { host, shown } = fakeHost(() => new Promise(() => {}));
  const restore = new PageSignInRestore(host);
  void restore.finish(restore.decide(true)!);
  await vi.advanceTimersByTimeAsync(0);

  shown.at(-1)!.read!.retry();
  expect(host.reboot).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(shown.at(-1)!.view).toBe("unreachable");
  shown.at(-1)!.read!.retry();
  expect(host.reboot).toHaveBeenCalledOnce();
});

it("a boot overtaken while the box is asked signs nobody in and stops naming the person", async () => {
  let answer!: (value: ResumedSession) => void;
  const { host, moveOn, named } = fakeHost(() => new Promise((resolve) => (answer = resolve)));
  const restore = new PageSignInRestore(host);
  void restore.finish(restore.decide(true)!);
  await vi.advanceTimersByTimeAsync(0);
  expect(named()).toEqual({ personId: "p1" });

  moveOn();
  answer({ ...ANA, permissions: [], locale: null });
  await vi.advanceTimersByTimeAsync(0);
  expect(host.signIn).not.toHaveBeenCalled();
  expect(named()).toBeNull();
});

it("a boot overtaken before it finishes asks the box nothing", async () => {
  const resume = vi.fn(async (): Promise<ResumedSession> => ({
    ...ANA,
    permissions: [],
    locale: null,
  }));
  const { host, moveOn } = fakeHost(resume);
  const restore = new PageSignInRestore(host);
  const decision = restore.decide(true)!;
  moveOn();
  await restore.finish(decision);

  expect(resume).not.toHaveBeenCalled();
  expect(host.person).not.toHaveBeenCalled();
});

it("decides nothing and draws nothing while someone is signed in", () => {
  const { host, shown } = fakeHost(() => new Promise(() => {}));
  expect(new PageSignInRestore(host).decide(false)).toBeUndefined();
  expect(shown).toEqual([]);
});
