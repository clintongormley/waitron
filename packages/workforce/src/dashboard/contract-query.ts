import type { DashboardRequest } from "@waitron/dashboard-kit";
import type { ContractData } from "./contract-window.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { pageText } from "./i18n/strings/contracts-page.js";

export function contractQuery(request: DashboardRequest, id: string) {
  return {
    key: "workforce:contract:" + id,
    dependencies: [],
    read: () =>
      request<ContractData>(
        "/management-api/contracts/" + encodeURIComponent(id),
        "GET",
        undefined,
        { passive: true },
      ),
  };
}

export const contractTitle = (name?: string) =>
  name ? contractText("title").replace("{name}", () => name) : contractText("contract");
export const contractUnavailable = () => pageText("unavailable");
