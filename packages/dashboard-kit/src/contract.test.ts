import { html } from "lit";
import { expect, it, vi } from "vitest";
import {
  contributedScreens,
  signInInPlace,
  type DashboardContribution,
  type DashboardPermissionContinuation,
} from "./contract.js";

const strings = { en: {}, es: {} };
const placement = (id: string) => ({
  id,
  navLabelKey: `nav.${id}`,
  group: "reports",
  order: 0,
  requiresPermission: "test.use",
});
const create = () => ({ render: () => html`` });

it("lists a contribution's own screen first, then its further screens", () => {
  const report = { screen: placement("report"), create };
  const audit = { screen: placement("audit"), create };
  const c: DashboardContribution = {
    module: "widgets",
    strings,
    screen: placement("widgets"),
    create,
    moreScreens: [report, audit],
  };
  expect(contributedScreens(c)).toEqual([c, report, audit]);
});

it("lists only the own screen when there are no further screens", () => {
  const c: DashboardContribution = { module: "widgets", strings, screen: placement("w"), create };
  expect(contributedScreens(c)).toEqual([c]);
});

it("lists no screen for a contribution that brings only settings panels", () => {
  const c: DashboardContribution = {
    module: "certs",
    strings,
    settingsPanels: [{ id: "certs", tab: "venue-details", requiresPermission: "test.use", create }],
  };
  expect(contributedScreens(c)).toEqual([]);
});

it("lists only the further screens for a contribution with no own screen", () => {
  const report = { screen: placement("report"), create };
  const c: DashboardContribution = { module: "certs", strings, moreScreens: [report] };
  expect(contributedScreens(c)).toEqual([report]);
});

it("signs in in place for the permission with a signal nothing aborts, answering the outcome", async () => {
  const signIn = vi.fn<DashboardPermissionContinuation["signIn"]>(async () => "stopped");
  const continuation = { signIn } as unknown as DashboardPermissionContinuation;

  await expect(
    signInInPlace(continuation, "sale.refund", "permission_sign_in.refund"),
  ).resolves.toBe("stopped");
  expect(signIn).toHaveBeenCalledExactlyOnceWith({
    permission: "sale.refund",
    title: "permission_sign_in.refund",
    signal: expect.any(AbortSignal),
  });
  expect(signIn.mock.calls[0]![0].signal.aborted).toBe(false);
});
