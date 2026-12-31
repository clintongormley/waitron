import type { DashboardRequest } from "@waitron/dashboard-kit";
import type { CountryWorkRules, RuleFigures } from "@waitron/country";
import type { ContractDraft } from "../contract-draft.js";
import type { LimitDraft } from "./limit-fields.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { pageText } from "./i18n/strings/contracts-page.js";

export interface ContractData {
  firstClockIns?: import("../contract-hours.js").FirstClockIns;
  correctedHolidayYears?: Record<string, number[]>;
  countryCode?: string;
  country?: CountryWorkRules;
  socialSecurityBasisPoints?: number;
  today: string;
  dayCutover: string;
  person: { personId: string; name: string };
  revision: number;
  limits: LimitDraft[];
  contracts: ContractDraft[];
  profiles: {
    id: string;
    name: string;
    versions: { id: string; startsOn: string; figures: RuleFigures }[];
  }[];
}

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
