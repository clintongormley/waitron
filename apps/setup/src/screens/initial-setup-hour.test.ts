import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import type { InitialSetupActions } from "@waitron/module/src/setup-contract.js";
import { FirstSetupSession, FIRST_SETUP_SESSION_KEY } from "../first-setup-session.js";
import { wizardApi, venue, initial } from "../../test/first-setup-browser.js";
import "./initial-setup-screen.js";

const hosts: HTMLElement[] = [];
const sessions: FirstSetupSession[] = [];
beforeEach(() => sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY));
afterEach(async () => {
  hosts.splice(0).forEach((host) => host.remove());
  for (const session of sessions.splice(0)) await session.dispose();
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
});
async function mount(waiting = false, intercept?: (path: string) => Promise<Response> | undefined) {
  const fixture = wizardApi({
    intercept(path) {
      const extra = intercept?.(path);
      if (extra) return extra;
      if (path.endsWith("/preparation"))
        return Response.json({ state: initial, preparation: { id: "comparison" } });
      if (path.endsWith("/reconfirm")) return Response.json({ reconfirmation: "proof" });
      if (path.endsWith("/candidates"))
        return Response.json({
          state: initial,
          ...(waiting
            ? { preparation: { status: "waiting", targetMs: 1792332000000, remainingMs: 120000 } }
            : {}),
        });
      if (path.endsWith("/request"))
        return Response.json({
          attemptId: initial.attemptId,
          modules: [
            { module: "fiscal-verifactu", request: { status: "selected", identity: "0CRHE" } },
          ],
        });
      return undefined;
    },
  });
  const session = new FirstSetupSession(fixture.api);
  sessions.push(session);
  await session.open();
  await session.claim(venue);
  const host = document.createElement("main");
  document.body.append(host);
  hosts.push(host);
  applyTokens(host);
  const el = document.createElement("setup-initial-setup-screen");
  let actions!: InitialSetupActions & { preparation?: (proposal: unknown) => Promise<unknown> };
  el.session = session;
  el.offerings = initial.modules;
  el.contributions = [
    {
      module: "fiscal-verifactu",
      create(context) {
        actions = context.api;
        return document.createElement("div");
      },
    },
  ];
  host.append(el);
  await el.updateComplete;
  return { el, actions, ...fixture };
}
it("projects owned clock preparation without password or activation and removes the offline tool", async () => {
  const { el, actions, requests } = await mount();
  for (const action of [
    "stageNodeKey",
    "reissueNodeKey",
    "registerRecoveryDocument",
    "confirmRecoveryDocument",
  ])
    expect(actions).not.toHaveProperty(action);
  expect(actions.preparation, "clock preparation is projected to the selected module").toBeTypeOf(
    "function",
  );
  expect(await actions.preparation!({ action: "clock-challenge" })).toEqual({ id: "comparison" });
  expect(requests.find((r) => r.path.endsWith("/preparation"))!.body).toEqual({
    module: "fiscal-verifactu",
    proposal: { action: "clock-challenge" },
  });
  expect(
    requests.find((r) => r.path.endsWith("/preparation"))!.headers.get("X-Waitron-Setup-Owner"),
  ).toBe("A".repeat(43));
  expect(
    requests.some((r) => r.path.endsWith("/reconfirm") || r.path.endsWith("/candidates")),
  ).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-test=download-tool]")).toBeNull();
});
it("returns a server wait without fetching an unfrozen request or enabling Review", async () => {
  const { el, actions, requests } = await mount(true);
  const pending = actions.candidates({ comparisonId: "comparison" });
  await el.updateComplete;
  el.shadowRoot!.querySelector("[data-test=owner-password]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: venue.admin.password } }),
  );
  await el.updateComplete;
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=reconfirm]")!);
  expect(await pending).toEqual({
    status: "waiting",
    targetMs: 1792332000000,
    remainingMs: 120000,
  });
  expect(requests.some((r) => r.path.endsWith("/request"))).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-test=next]")!.hasAttribute("disabled")).toBe(true);
});
it("uses the owned tab across a press, its waits and the name", async () => {
  const answers = [
    { status: "waiting", targetMs: 1792332000000, remainingMs: 84000 },
    { status: "waiting", targetMs: 1792332030000, remainingMs: 30000 },
    { kind: "waitron-hour-setup", status: "selected", identity: "0CRHE" },
  ];
  const { el, actions, requests } = await mount(false, (path) =>
    path.endsWith("/candidates")
      ? Promise.resolve(Response.json({ state: initial, preparation: answers.shift() }))
      : undefined,
  );
  const dialogs = () => el.shadowRoot!.querySelectorAll("[data-test=owner-password]").length;
  const first = actions.candidates({ comparisonId: "comparison-1" }, "browser-owner");
  await el.updateComplete;
  expect(dialogs()).toBe(0);
  expect(await first).toMatchObject({ status: "waiting", remainingMs: 84000 });
  await expect.poll(dialogs).toBe(0);
  expect(await actions.candidates({ comparisonId: "comparison-2" }, "browser-owner")).toMatchObject(
    {
      status: "waiting",
      remainingMs: 30000,
    },
  );
  await el.updateComplete;
  expect(dialogs()).toBe(0);
  expect(await actions.candidates({ comparisonId: "comparison-3" }, "browser-owner")).toMatchObject(
    {
      status: "selected",
    },
  );
  await el.updateComplete;
  expect(dialogs()).toBe(0);
  expect(requests.filter((r) => r.path.endsWith("/reconfirm"))).toHaveLength(0);
  for (const request of requests.filter((r) => r.path.endsWith("/candidates")))
    expect(request.headers.get("X-Waitron-Setup-Owner")).toBe("A".repeat(43));
  expect(requests.filter((r) => r.path.endsWith("/candidates")).map((r) => r.body)).toEqual(
    ["comparison-1", "comparison-2", "comparison-3"].map((comparisonId) => ({
      module: "fiscal-verifactu",
      proposal: { comparisonId },
    })),
  );
});
