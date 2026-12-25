import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import type { CloudConnectionStatus } from "./cloud-client.js";
import { mountSetupCloudResult } from "./setup-cloud-result.js";

const twoMinutes = 120_000;

function box(overrides: Partial<Parameters<typeof mountSetupCloudResult>[1]> = {}) {
  const state = {
    status: async (): Promise<CloudConnectionStatus> => ({ state: "not_connected", code: "" }),
    waiting: false,
    now: 1_000_000,
  };
  const app = new Hono();
  mountSetupCloudResult(app, {
    practice: true,
    connection: { status: () => state.status() },
    clockUnconfirmed: () => state.waiting,
    monotonic: () => state.now,
    ...overrides,
  });
  const ask = (remoteStaff = false, method = "GET") =>
    app.request("/setup-api/cloud/result", { method }, remoteStaff ? { remoteStaff } : {});
  const connected = async () => (await ask()).json();
  return { state, ask, connected };
}

it("says nothing is known until two minutes after the box may trade, then that it could not", async () => {
  const { state, connected } = box();
  expect(await connected()).toEqual({ connected: "not_yet" });
  state.now += twoMinutes - 1;
  expect(await connected()).toEqual({ connected: "not_yet" });
  state.now += 1;
  expect(await connected()).toEqual({ connected: "no" });
});

it("counts the two minutes from when the box's time is confirmed, not from its start", async () => {
  const { state, connected } = box();
  state.waiting = true;
  state.now += twoMinutes * 5;
  expect(await connected()).toEqual({ connected: "not_yet" });
  state.waiting = false;
  state.now += twoMinutes - 1;
  expect(await connected()).toEqual({ connected: "not_yet" });
  state.now += 1;
  expect(await connected()).toEqual({ connected: "no" });
});

it("says connected as soon as it is, also after it could not, and tells nothing more", async () => {
  const { state, connected } = box();
  state.now += twoMinutes;
  expect(await connected()).toEqual({ connected: "no" });
  state.status = async () => ({
    state: "complete",
    code: "",
    venueId: "venue",
    organisationId: "organisation",
    accountUrl: "https://cloud.example.test/account",
  });
  expect(await connected()).toEqual({ connected: "yes" });
});

it("counts a connection the box cannot read as not connected", async () => {
  const { state, connected } = box();
  state.status = async () => {
    throw new Error("unreadable");
  };
  expect(await connected()).toEqual({ connected: "not_yet" });
  state.now += twoMinutes;
  expect(await connected()).toEqual({ connected: "no" });
});

it("only reads, and is never kept by a browser", async () => {
  const { ask } = box();
  expect((await ask()).headers.get("cache-control")).toBe("no-store");
  expect((await ask(false, "POST")).status).toBe(404);
});

it("answers nothing to a request from outside the venue's network", async () => {
  const status = vi.fn();
  const { ask } = box({ connection: { status } });
  const answer = await ask(true);
  expect(answer.status).toBe(404);
  expect(await answer.text()).not.toContain("connected");
  expect(status).not.toHaveBeenCalled();
});

it.each([
  ["a box that is not in practice", { practice: false }],
  ["a box with no Cloud", { connection: undefined }],
])("answers nothing on %s", async (_name, overrides) => {
  expect((await box(overrides).ask()).status).toBe(404);
});
