import { html, nothing } from "lit";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import type { DashboardApi } from "./api/client.js";
import type { NavGroup } from "./dashboard-app.js";
import "./screens/approvals-screen.js";

export const teamNav: NavGroup = {
  id: "team",
  headerKey: "nav.group.team",
  icon: "section-team",
  items: [
    {
      screen: "approvals",
      labelKey: "nav.approvals",
      order: 10,
      requiresPermission: "schedule.manage",
    },
    { screen: "planned-actual", labelKey: "nav.planned_actual", order: 50 },
    { screen: "staff", labelKey: "nav.staff", order: 60 },
    {
      screen: "access-roles",
      labelKey: "nav.access_roles",
      order: 80,
      requiresPermission: "person.admin",
    },
  ],
};

export function mayApproveHours(modules: readonly string[], permissions: readonly string[]) {
  return modules.includes("workforce") && permissions.includes("workforce.correct");
}

export function renderApprovals(
  api: DashboardApi,
  request: DashboardRequest,
  modules: readonly string[],
  permissions: readonly string[],
) {
  const hours = mayApproveHours(modules, permissions);
  const schedule = permissions.includes("schedule.manage")
    ? html`<dashboard-approvals-screen .api=${api} .embedded=${hours}></dashboard-approvals-screen>`
    : nothing;
  return hours
    ? html`<dashboard-hours-approval-screen .request=${request} .liveData=${api.liveData}>
        ${schedule}
      </dashboard-hours-approval-screen>`
    : html`${schedule}`;
}
