import { expect, it, vi } from "vitest";
import { createRequest } from "@waitron/dashboard-kit";
import { PermissionContinuation } from "./permission-continuation.js";
import { createSessionEpoch, createSessionSignals } from "./session-signals.js";

function held<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
type Identity = { authenticated: boolean; permissions: string[] };
function fixture(afterRead: () => void = () => {}) {
  const epoch = createSessionEpoch();
  let identity: Identity = { authenticated: true, permissions: ["fiscal.view"] };
  const session = held<Identity>();
  const continuation = new PermissionContinuation({
    epoch: () => epoch,
    identity: () => identity,
    prepare: async () => true,
    open() {},
    close() {},
    suspend() {},
    changed() {},
    reconcile: async () => {
      identity = await session.promise;
      afterRead();
    },
  });
  return {
    epoch,
    session,
    continuation,
    setIdentity: (next: Identity) => {
      identity = next;
    },
  };
}

it("a request sent during sign-in cannot count as activity after the new cookie completes", async () => {
  const { epoch, session, continuation } = fixture();
  const outcome = continuation.signIn({
    title: "permission_sign_in.cloud",
    permission: "system.manage",
    signal: new AbortController().signal,
  });
  await vi.waitFor(() => expect(continuation.open).toBe(true));
  const target = new EventTarget();
  const activities: unknown[] = [];
  target.addEventListener("waitron-session-active", (event) =>
    activities.push((event as CustomEvent).detail),
  );
  const signals = createSessionSignals({ target, sessionGeneration: () => epoch.current() });
  const reply = held<Response>();
  const request = createRequest({
    sessionGeneration: () => epoch.current(),
    fetchImpl: () => reply.promise,
    onSuccess: signals.reportActivity,
  });
  const pending = request("/during-sign-in", "GET");
  continuation.complete();
  session.resolve({ authenticated: true, permissions: ["system.manage"] });
  await expect(outcome).resolves.toBe("signed-in");
  reply.resolve(
    new Response('{"value":"old-account-read"}', {
      headers: { "content-type": "application/json" },
    }),
  );
  await expect(pending).resolves.toEqual({ value: "old-account-read" });
  expect(activities).toEqual([]);
  continuation.disconnect();
});

it.each([false, true])(
  "completion reports the fresh authenticated state rather than the old signed-in state (%s)",
  async (authenticated) => {
    const { session, continuation } = fixture();
    const outcome = continuation.signIn({
      title: "permission_sign_in.cloud",
      permission: "system.manage",
      signal: new AbortController().signal,
    });
    await vi.waitFor(() => expect(continuation.open).toBe(true));
    continuation.complete();
    let settled = false;
    void outcome.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    session.resolve({ authenticated, permissions: authenticated ? ["system.manage"] : [] });
    await expect(outcome).resolves.toBe(authenticated ? "signed-in" : "stopped");
    expect(continuation.snapshot().authenticated).toBe(authenticated);
    continuation.disconnect();
  },
);

it("a sign-in whose preparation fails answers stopped, never rejecting", async () => {
  const continuation = new PermissionContinuation({
    epoch: () => createSessionEpoch(),
    identity: () => ({ authenticated: true, permissions: [] }),
    prepare: async () => {
      throw new Error("leave coordinator failed");
    },
    open() {},
    close() {},
    suspend() {},
    changed() {},
    reconcile: async () => {},
  });

  await expect(
    continuation.signIn({
      title: "permission_sign_in.cloud",
      permission: "fiscal.remedy",
      signal: new AbortController().signal,
    }),
  ).resolves.toBe("stopped");
});

it("a completed sign-in whose session read fails answers rather than rejecting", async () => {
  const epoch = createSessionEpoch();
  const continuation = new PermissionContinuation({
    epoch: () => epoch,
    identity: () => ({ authenticated: false, permissions: [] }),
    prepare: async () => true,
    open() {},
    close() {},
    suspend() {},
    changed() {},
    reconcile: async () => {
      throw new Error("session read failed");
    },
  });
  const outcome = continuation.signIn({
    title: "permission_sign_in.cloud",
    permission: "fiscal.remedy",
    signal: new AbortController().signal,
  });
  await vi.waitFor(() => expect(continuation.open).toBe(true));
  continuation.complete();

  await expect(outcome).resolves.toBe("stopped");
});

const HAND_OVER = { key: "screen.case", value: { caseId: "rec-1", text: "typed" } };

it("hands over its value once, once the session holds the permission, to the matching key only", async () => {
  const { session, continuation } = fixture();
  const outcome = continuation.signIn({
    title: "permission_sign_in.cloud",
    permission: "fiscal.remedy",
    signal: new AbortController().signal,
    handOver: HAND_OVER,
  });
  await vi.waitFor(() => expect(continuation.open).toBe(true));
  expect(continuation.takeHandOver("screen.case")).toBeUndefined();
  continuation.complete();
  expect(continuation.takeHandOver("screen.case")).toBeUndefined();
  session.resolve({ authenticated: true, permissions: ["fiscal.remedy"] });
  await expect(outcome).resolves.toBe("signed-in");
  expect(continuation.takeHandOver("another.case")).toBeUndefined();
  expect(continuation.takeHandOver("screen.case")).toEqual(HAND_OVER.value);
  expect(continuation.takeHandOver("screen.case")).toBeUndefined();
  continuation.disconnect();
});

it("gives nothing when the sign-in ends on an account without the permission it asked for", async () => {
  let takenOnRead: unknown = "not taken";
  const { session, continuation, setIdentity } = fixture(() => {
    takenOnRead = continuation.takeHandOver("screen.case");
  });
  const outcome = continuation.signIn({
    title: "permission_sign_in.cloud",
    permission: "fiscal.remedy",
    signal: new AbortController().signal,
    handOver: HAND_OVER,
  });
  await vi.waitFor(() => expect(continuation.open).toBe(true));
  continuation.complete();
  session.resolve({ authenticated: true, permissions: ["fiscal.view", "report.export"] });
  await expect(outcome).resolves.toBe("signed-in");
  expect(takenOnRead).toBeUndefined();
  setIdentity({ authenticated: true, permissions: ["fiscal.remedy"] });
  expect(continuation.takeHandOver("screen.case")).toBeUndefined();
  continuation.disconnect();
});

it.each([
  ["Stop", (continuation: PermissionContinuation) => continuation.stop()],
  [
    "a reset after completion",
    (continuation: PermissionContinuation) => {
      continuation.complete();
      continuation.reset();
    },
  ],
])("forgets the hand-over after %s", async (_, end) => {
  const { continuation } = fixture();
  const outcome = continuation.signIn({
    title: "permission_sign_in.cloud",
    permission: "fiscal.remedy",
    signal: new AbortController().signal,
    handOver: HAND_OVER,
  });
  await vi.waitFor(() => expect(continuation.open).toBe(true));
  end(continuation);
  await expect(outcome).resolves.toBe("stopped");
  expect(continuation.takeHandOver("screen.case")).toBeUndefined();
  continuation.disconnect();
});

it("forgets the hand-over when the completed sign-in ends unauthenticated", async () => {
  const { session, continuation } = fixture();
  const outcome = continuation.signIn({
    title: "permission_sign_in.cloud",
    permission: "fiscal.remedy",
    signal: new AbortController().signal,
    handOver: HAND_OVER,
  });
  await vi.waitFor(() => expect(continuation.open).toBe(true));
  continuation.complete();
  session.resolve({ authenticated: false, permissions: [] });
  await expect(outcome).resolves.toBe("stopped");
  expect(continuation.takeHandOver("screen.case")).toBeUndefined();
  continuation.disconnect();
});

const elsewhere = new URL("https://box.test/alerts");
it.each([
  [
    "while its sign-in is open",
    (continuation: PermissionContinuation) => continuation.follow(elsewhere),
  ],
  [
    "after its sign-in completes",
    (continuation: PermissionContinuation) => {
      continuation.complete();
      continuation.follow(elsewhere);
    },
  ],
])("drops the hand-over on a move %s, though the sign-in still ends signed in", async (_, drop) => {
  const { session, continuation } = fixture();
  continuation.follow(new URL("https://box.test/reporting/fiscal-filing"));
  const outcome = continuation.signIn({
    title: "permission_sign_in.cloud",
    permission: "fiscal.remedy",
    signal: new AbortController().signal,
    handOver: HAND_OVER,
  });
  await vi.waitFor(() => expect(continuation.open).toBe(true));
  drop(continuation);
  continuation.complete();
  session.resolve({ authenticated: true, permissions: ["fiscal.remedy"] });
  await expect(outcome).resolves.toBe("signed-in");
  expect(continuation.takeHandOver("screen.case")).toBeUndefined();
  continuation.disconnect();
});

it("keeps the hand-over while the address keeps its path", async () => {
  const { session, continuation } = fixture();
  continuation.follow(new URL("https://box.test/reporting/fiscal-filing"));
  const outcome = continuation.signIn({
    title: "permission_sign_in.cloud",
    permission: "fiscal.remedy",
    signal: new AbortController().signal,
    handOver: HAND_OVER,
  });
  await vi.waitFor(() => expect(continuation.open).toBe(true));
  continuation.complete();
  continuation.follow(new URL("https://box.test/reporting/fiscal-filing?page=2"));
  session.resolve({ authenticated: true, permissions: ["fiscal.remedy"] });
  await expect(outcome).resolves.toBe("signed-in");
  expect(continuation.takeHandOver("screen.case")).toEqual(HAND_OVER.value);
  continuation.disconnect();
});
