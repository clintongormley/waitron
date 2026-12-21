import { afterEach, expect, it } from "vitest";
import { SetupApi } from "./api/client.js";
import { FirstSetupSession } from "./first-setup-session.js";
import { initial, venue } from "../test/first-setup-browser.js";

const sessions: FirstSetupSession[] = [];
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose();
});
function fixture(
  reply: (path: string) => Response | Promise<Response>,
  saved: string | null = null,
) {
  const requests: string[] = [];
  let retained = saved;
  const session = new FirstSetupSession(
    new SetupApi("", async (input) => {
      const path = String(input);
      requests.push(path);
      return reply(path);
    }),
    {
      storage: {
        getItem: () => retained,
        setItem: (_key, value) => {
          retained = value;
        },
      },
    },
  );
  sessions.push(session);
  return { session, requests, retained: () => retained };
}
const claimed = () =>
  Response.json({ state: initial, ownerGeneration: 1, capability: "A".repeat(43) });

it.each([
  "{broken-json",
  JSON.stringify({
    version: 1,
    tabLockId: "B".repeat(43),
    claimPending: false,
    owner: { attemptId: initial.attemptId, revision: 1, ownerGeneration: 1, capability: "invalid" },
  }),
])("refuses clock preparation with damaged saved ownership: %s", async (saved) => {
  const { session, requests, retained } = fixture(claimed, saved);
  await expect(session.open()).rejects.toMatchObject({ code: "setup.attempt_invalid" });
  await expect(
    session.preparation("fiscal-verifactu", { action: "clock-challenge" }),
  ).rejects.toMatchObject({ code: "setup.attempt_conflict" });
  expect(requests).toEqual([]);
  expect(retained()).toBe(saved);
});
it.each([
  { capability: "invalid", ownerGeneration: 1 },
  { capability: "A".repeat(43), ownerGeneration: 2 },
])("rejects an unusable claim grant before permitting clock preparation: %j", async (grant) => {
  const { session, requests } = fixture(() => Response.json({ state: initial, ...grant }));
  await session.open();
  await expect(session.claim(venue)).rejects.toMatchObject({ code: "setup.attempt_conflict" });
  await expect(
    session.preparation("fiscal-verifactu", { action: "clock-challenge" }),
  ).rejects.toMatchObject({ code: "setup.attempt_conflict" });
  expect(requests).toEqual(["/setup-api/first-setup/claim"]);
  expect(session.state).toBeUndefined();
});
it("rejects a malformed public ownership read without authorizing clock preparation", async () => {
  const { session, requests } = fixture(() => Response.json({ claimed: "false" }));
  await session.open();
  await expect(session.refresh()).rejects.toMatchObject({ code: "setup.attempt_conflict" });
  await expect(
    session.preparation("fiscal-verifactu", { action: "clock-challenge" }),
  ).rejects.toMatchObject({ code: "setup.attempt_conflict" });
  expect(requests).toEqual(["/setup-api/first-setup/status"]);
});
it("requires a fresh ownership read before clock preparation after a lost candidate reply", async () => {
  const { session, requests } = fixture((path) => {
    if (path.endsWith("/claim")) return claimed();
    if (path.endsWith("/reconfirm")) return Response.json({ reconfirmation: "proof" });
    if (path.endsWith("/candidates")) throw new TypeError("lost candidate reply");
    if (path.endsWith("/status")) return Response.json({ claimed: true, state: initial });
    throw new Error("No preparation before reconciliation");
  });
  await session.open();
  await session.claim(venue);
  await expect(
    session.candidates(
      "fiscal-verifactu",
      { comparisonId: "comparison" },
      async () => venue.admin.password,
    ),
  ).rejects.toThrow("lost candidate reply");
  expect(session.recoveryRequired).toBe(true);
  await expect(
    session.preparation("fiscal-verifactu", { action: "clock-challenge" }),
  ).rejects.toMatchObject({ code: "setup.owner_required" });
  expect(requests.some((path) => path.endsWith("/preparation"))).toBe(false);
  await session.refresh();
  expect(session.recoveryRequired).toBe(false);
  expect(session.state?.nodeId).toBe(initial.nodeId);
});
