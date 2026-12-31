import "@waitron/workforce/dashboard/rota-add-rule";
import type { StaffingApi } from "./client.js";
import { currentLocale } from "@waitron/dashboard-kit";
import {
  businessDayAt,
  cutoverForBusinessDay,
  type BusinessDayClock,
  conjunctionListParts,
} from "@waitron/shared";
import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-row-actions.js";
import { contractHref, contractsHref } from "@waitron/workforce/dashboard/contracts-address";
import type { RotaWeek } from "../staffing-types.js";
import { peopleShown, type Show } from "./rota-model.js";
import { t, tf } from "./strings.js";

type Person = RotaWeek["people"][number];

export function personMenu(person: Person, align: "start" | "end" = "end") {
  return html`<wt-row-actions
    align=${align}
    label=${tf("staffing.rota.person_actions", { name: person.name })}
  >
    <a href=${contractHref(person.personId)}
      ><wt-icon name="menu-contract" size="lg"></wt-icon>${t("staffing.rota.open_contract")}</a
    >
    <button
      type="button"
      @click=${(event: Event) => (event.currentTarget as HTMLElement).dispatchEvent(new CustomEvent("add-week-rule", { detail: person, bubbles: true, composed: true }))}
    >
      <wt-icon name="menu-add" size="lg"></wt-icon>${t("staffing.rota.add_rule")}
    </button>
  </wt-row-actions>`;
}

export function missingContract(person: Person) {
  return person.contractedMinutes === null && !person.contractOutsideWeek;
}

export function contractHours(person: Person, label: string, canManage: boolean) {
  return canManage && missingContract(person)
    ? html`${label} · <span style="display: inline-block">${t("staffing.rota.no_contract")}</span>`
    : label;
}

export const missingStyles = css`
  [data-test="missing-contracts"] a {
    color: var(--wt-color-primary-text);
  }
`;

export function missingContracts(read: RotaWeek, show: Show) {
  const people = peopleShown(read, show).filter((p) => p.plannedMinutes > 0 && missingContract(p));
  if (!people.length) return nothing;
  const message =
    people.length === 1
      ? t("staffing.rota.missing_one")
      : people.length === 2
        ? t("staffing.rota.missing_two")
        : t("staffing.rota.missing_many");
  const [before, after] = message.split(people.length > 2 ? "{count}" : "{names}");
  let index = 0;
  return html`<p data-test="missing-contracts">
    ${before}${
      people.length > 2
        ? html`<a href=${contractsHref}>${people.length}</a>`
        : conjunctionListParts(
            people.map((p) => p.name),
            currentLocale(),
          ).map((part) =>
            part.type === "literal"
              ? part.value
              : html`<a href=${contractHref(people[index++]!.personId)}>${part.value}</a>`,
          )
    }${after}
  </p>`;
}

export function weeklyRule(
  host: { canWrite: boolean; api: StaffingApi; week: string },
  person: Person | undefined,
  close: () => void,
  clock: BusinessDayClock | undefined,
) {
  return host.canWrite && person
    ? html`<rota-add-rule
        .person=${person}
        .week=${host.week}
        .dayCutover=${clock && cutoverForBusinessDay(clock, businessDayAt(clock, new Date()))}
        .api=${host.api}
        @rule-close=${close}
      ></rota-add-rule>`
    : nothing;
}
