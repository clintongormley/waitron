import { FirstListRead } from "./first-list-read.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { holidayFigures } from "../screens/hours-totals.js";
import { dashboardPath } from "../navigation.js";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { QueryController } from "@waitron/dashboard-kit";
import type { HoursSelection, PersonHours, PersonHoursTotals } from "@waitron/dashboard-modules";
import { hoursText, totalsContent, totalsStyles } from "@waitron/dashboard-modules/hours-ui";
import { isCalendarDate, formatAbsoluteDate, formatDayLength } from "@waitron/shared";
import {
  DialogEntryHistory,
  encodePathSegment,
  leftToBrowser,
  pressLinkOnSpace,
  UrlStateController,
  baseStyles,
  settingsCard,
  settingsCardStyles,
  settingsRows,
} from "@waitron/ui";
import type { HoursApi } from "../api/hours.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { LocaleChangeController } from "../state/locale-controller.js";

export function watchPersonTotals(
  queries: QueryController,
  query: ReturnType<HoursApi["personTotalsQuery"]>,
  apply: (data: PersonHoursTotals) => void,
) {
  return queries.watch("person", query, apply).catch(() => undefined);
}

export function personTotalsFailure(queries: QueryController, retry: () => Promise<void>) {
  const failure = queries.failure("person");
  if (failure)
    return dashboardReadNotice(failure.error, retry, t("attendance.corrections_load_failed"));
}

@customElement("dashboard-hours-balance")
export class HoursBalance extends LitElement {
  static override styles = [
    FirstListRead.styles,
    totalsStyles,
    baseStyles,
    settingsCardStyles,
    dashboardReadNoticeStyles,
  ];
  @property({ attribute: false }) api!: HoursApi;
  @property({ attribute: false }) personId: string | null = null;
  @property() month = "";
  @property({ attribute: false }) pageFailed = false;
  @state() private data?: PersonHoursTotals;
  #url = new UrlStateController(this, () => this.requestUpdate(), dashboardPath);
  #entry = new DialogEntryHistory(this.#url, "ownTotals");
  #visible = false;
  #opener: HTMLElement | null = null;
  #queries = new QueryController(
    this,
    () => this.api.liveData,
    () => undefined,
  );

  #loading = new FirstListRead(this, () => !this.data && !this.#queries.failing("person"));

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override willUpdate(changed: PropertyValues) {
    const visible = this.personId === null && this.#url.read("ownTotals") === this.month;
    const switched = this.#visible !== visible;
    this.#visible = visible;
    if (changed.has("api") || changed.has("personId") || changed.has("month")) {
      this.data = undefined;
      void this.#read();
    } else if (
      switched ||
      (changed.has("pageFailed") && !this.pageFailed && this.#queries.failing("person"))
    )
      void this.#read();
  }

  #read() {
    return watchPersonTotals(
      this.#queries,
      this.api.personTotalsQuery(
        this.month,
        this.personId,
        this.#visible ? "hours-totals" : "hours-balance",
      ),
      (data) => {
        this.data = data;
      },
    );
  }

  override render() {
    const failure = personTotalsFailure(this.#queries, () => this.#read());
    const data = this.data;
    if (!this.#visible && failure) return this.pageFailed ? nothing : failure;
    if (!data && !this.#visible) return this.#loading.render();
    const card = data ? this.#card(data) : nothing;
    const { personId, month } = this;
    const locale = currentLocale();
    if (personId !== null) return card;
    const visible = this.#visible;
    return html`${card}${personTotalsModal(
      visible,
      this.#opener,
      hoursText(locale, "hours.my_totals"),
      () => {
        void this.#entry.close(month);
        this.requestUpdate();
      },
      visible
        ? data
          ? html`${failure}${totalsContent(data, locale, t("hours.total_difference"), true)}`
          : (failure ?? this.#loading.render())
        : nothing,
    )}`;
  }

  #card(data: PersonHoursTotals) {
    const locale = currentLocale();
    const words = hoursText.bind(null, locale);
    const length = (n: number) => formatDayLength(Math.abs(n), locale);
    const { personId, month } = this;
    const id = personId === null ? null : encodePathSegment(personId);
    const href =
      id === null
        ? "/my-hours/totals/" + month
        : `/hours/month/${month}/person/${id}/totals-person/${id}`;
    const open = (event: MouseEvent) => {
      if (leftToBrowser(event)) return;
      event.preventDefault();
      if (personId === null) {
        this.#opener = event.currentTarget as HTMLElement;
        void this.#entry.push(month).then(() => this.requestUpdate());
        return;
      }
      this.dispatchEvent(
        new CustomEvent("hours-open-totals", {
          bubbles: true,
          composed: true,
          detail: { personId, month, opener: event.currentTarget },
        }),
      );
    };
    const action = html`<wt-button
      variant="secondary"
      .href=${href}
      data-own-click
      @keydown=${pressLinkOnSpace}
      @click=${open}
      >${words("hours.open_totals")}</wt-button
    >`;
    return settingsCard({
      id: "balance",
      heading: words("hours.balance_title"),
      action,
      editing: false,
      body: html`${data.runs.length ? nothing : t("hours.no_contract")}${data.runs.map(
        ({ owed, holidays }) => {
          const { totalMinutes } = owed;
          const first = owed.owed[0];
          let time = length(totalMinutes);
          if (first?.by && totalMinutes > 0) {
            const date = formatAbsoluteDate(first.by, locale);
            const minutes = owed.owed.reduce(
              (sum, row) => (row.by === first.by ? sum + row.minutes : sum),
              0,
            );
            time +=
              ", " +
              (minutes === totalMinutes
                ? fill("hours.by_date", { date })
                : words("hours.of_which_due", { hours: length(minutes), date }));
          }
          const { forYear, unknown, year } = holidays;
          const { own, carry } = holidayFigures(data.today, holidays);
          const days = fill(forYear === 1 ? "hours.day" : "hours.days", {
            count: String(forYear),
          });
          const remaining = words("hours.days_remaining", { left: String(own), days });
          const note =
            unknown === null ? "" : fill("hours.days_unknown", { year: String(unknown) });
          return settingsRows([
            {
              label: totalMinutes < 0 ? words("hours.make_up_today") : t("hours.off_today"),
              dataTest: "off",
              value: time,
            },
            {
              label: t("hours.holidays_today"),
              dataTest: "holidays",
              value: html`${unknown === year ? note : [remaining, note].filter(Boolean).join(" · ")}
              ${carry}`,
            },
          ]);
        },
      )}`,
    });
  }
}

export function personTotalsModal(
  open: boolean,
  opener: HTMLElement | null,
  heading: string,
  close: () => void,
  body: unknown,
  action: unknown = nothing,
  error = "",
) {
  return html`<wt-modal
    size="standard"
    data-person-totals
    .open=${open}
    .opener=${opener}
    .heading=${heading}
    @wt-close=${close}
  >
    ${body}
    <wt-form-actions slot="footer" .error=${error}
      ><wt-button slot="cancel" variant="secondary" @click=${close}>${t("action.close")}</wt-button
      >${action}</wt-form-actions
    >
  </wt-modal>`;
}

export function ownHoursSelection(date: string | null, month: string | null): HoursSelection {
  if (!date && month && isCalendarDate(month + "-01"))
    return { kind: "month", date: month + "-01" };
  return { kind: "week", ...(date && isCalendarDate(date) && { date }) };
}

export function ownBalanceMonth({ businessDay, period: { start, end } }: PersonHours) {
  return (start <= businessDay && businessDay < end ? businessDay : start).slice(0, 7);
}
