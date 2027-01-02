import { weekContract } from "@waitron/workforce/roster-validation";
import "@waitron/workforce/dashboard/rota-add-rule";
import type { StaffingApi } from "./client.js";
import { currentLocale } from "@waitron/dashboard-kit";
import {
  businessDayAt,
  cutoverForBusinessDay,
  type BusinessDayClock,
  conjunctionListParts,
} from "@waitron/shared";
import type { RotaByPerson } from "./rota-by-person.js";
import type { RotaDay } from "./rota-day.js";
import { rotaWeekTitle } from "./rota-date-title.js";
import "./rota-popup.js";
import { leftToBrowser } from "@waitron/ui";
import { rotaPath } from "./rota-path.js";
import { bookingDates, hoursText } from "@waitron/workforce/hours-strings";
import { weeklyExtra } from "./rota-cards.js";
import { money } from "./rota-cost.js";
import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-row-actions.js";
import { contractHref, contractsHref } from "@waitron/workforce/dashboard/contracts-address";
import type { RotaWeek } from "../staffing-types.js";
import { peopleShown, type Show } from "./rota-model.js";
import { t, tf } from "./strings.js";

type Person = RotaWeek["people"][number];

type Grid = RotaByPerson | RotaDay;

export async function openPersonWeek(
  grid: Pick<Grid, "weeklyPerson" | "updateComplete" | "shadowRoot">,
  person: Person,
  anchor: HTMLElement,
) {
  grid.weeklyPerson = person.personId;
  await grid.updateComplete;
  grid.shadowRoot
    ?.querySelector<HTMLElementTagNameMap["rota-popup"]>("rota-popup:not([data-picker])")
    ?.show(anchor);
}

export function personPopup(
  grid: Pick<
    Grid,
    | "week"
    | "rules"
    | "today"
    | "timeOff"
    | "breaches"
    | "canManage"
    | "canSeePay"
    | "peopleCosts"
    | "costFailed"
    | "weeklyPerson"
  >,
  close = () => {
    grid.weeklyPerson = undefined;
  },
) {
  if (!grid.canManage) return nothing;
  const person = grid.week.people.find((p) => p.personId === grid.weeklyPerson);
  const contract =
    person && grid.rules && weekContract(grid.rules, person.personId, grid.week.week);
  return html`<rota-popup .heading=${person?.name ?? ""} @rota-popup-close=${close}>
    ${
      person
        ? html`<strong>${person.name}</strong>
            <div class="cost-context">${rotaWeekTitle(grid.week.week)}</div>
            <rota-cost
              .people=${grid.week.people}
              .today=${grid.today || grid.week.week}
              .monday=${grid.week.week}
              .yearExtra=${grid.rules?.yearExtra?.[person.personId]}
              .timeOff=${grid.rules?.draftTimeOff?.[person.personId] ?? grid.timeOff?.get(person.personId)}
              .contractExtra=${contract && !contract.rules.fullTime ? contract.extra : undefined}
              .extra=${weeklyExtra(grid.breaches, person)}
              .person=${person}
              .cost=${grid.canSeePay ? grid.peopleCosts?.[person.personId] : undefined}
            ></rota-cost>
            ${grid.canSeePay && grid.costFailed ? html`<span class="cost-failed" role="status">${t("staffing.cost.failed")}</span>` : nothing}`
        : nothing
    }
  </rota-popup>`;
}

export function personCost(person: Person, grid: RotaByPerson) {
  const cost = grid.peopleCosts?.[person.personId];
  if (!grid.canSeePay || !grid.canManage || !cost?.totalCents) return nothing;
  const amount = money(cost.totalCents);
  return html`<button
    class="cost grid"
    aria-label=${tf("staffing.cost.person", { name: person.name, amount })}
    @click=${(event: Event) => openPersonWeek(grid, person, event.currentTarget as HTMLElement)}
  >
    ${amount}
  </button>`;
}

export function personMenu(person: Person, grid: Grid, align: "start" | "end" = "end") {
  const leaves = grid.week.absences.filter((item) => item.personId === person.personId);
  const area = grid.show.kind === "area" ? grid.show.key : "everyone";
  return html`<wt-row-actions
    align=${align}
    label=${tf("staffing.rota.person_actions", { name: person.name })}
  >
    <button
      @click=${(event: Event) => {
        const menu = (event.currentTarget as HTMLElement).closest("wt-row-actions")!;
        void openPersonWeek(
          grid,
          person,
          menu.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!,
        );
      }}
    >
      <wt-icon name="menu-hours" size="lg"></wt-icon
      >${t(grid.canSeePay ? "staffing.cost.week_both" : "staffing.cost.week_hours")}
    </button>
    <a href=${contractHref(person.personId)}
      ><wt-icon name="menu-contract" size="lg"></wt-icon>${t("staffing.rota.open_contract")}</a
    >
    <button
      type="button"
      @click=${(event: Event) => (event.currentTarget as HTMLElement).dispatchEvent(new CustomEvent("add-week-rule", { detail: person, bubbles: true, composed: true }))}
    >
      <wt-icon name="menu-add" size="lg"></wt-icon>${t("staffing.rota.add_rule")}
    </button>
    ${leaves.map(({ id, kind, startsOn, endsOn }) => {
      const title = hoursText(
        currentLocale(),
        kind === "holiday" ? "hours.leave_title" : `hours.change_${kind}_title`,
      );
      const dates = leaves.length > 1 ? ", " + bookingDates(startsOn, endsOn, currentLocale()) : "";
      return html`<a
        data-own-click
        @click=${(event: MouseEvent) => {
          if (leftToBrowser(event)) return;
          event.preventDefault();
          grid.dispatchEvent(
            new CustomEvent("open-leave", { bubbles: true, composed: true, detail: id }),
          );
        }}
        href=${rotaPath("week", { area, week: grid.week.week, by: "person", leave: id })}
        ><wt-icon name="menu-edit" size="lg"></wt-icon>${title}${dates}…</a
      >`;
    })}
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

export function missingContracts(read: RotaWeek, show: Show, pay = false) {
  const people = peopleShown(read, show).filter((p) => p.plannedMinutes > 0 && missingContract(p));
  if (!people.length) return nothing;
  const message =
    people.length === 1
      ? t(pay ? "staffing.cost.excluded_one" : "staffing.rota.missing_one")
      : people.length === 2
        ? t(pay ? "staffing.cost.excluded_two" : "staffing.rota.missing_two")
        : t(pay ? "staffing.cost.excluded_many" : "staffing.rota.missing_many");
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
