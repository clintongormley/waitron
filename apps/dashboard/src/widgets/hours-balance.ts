import { FirstListRead } from "./first-list-read.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";

import { dashboardPath } from "../navigation.js";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { QueryController } from "@waitron/dashboard-kit";
import type { HoursSelection, PersonHoursTotals } from "@waitron/dashboard-modules";
import {
  balanceCard,
  totalsModal,
  hoursText,
  totalsContent,
  totalsStyles,
} from "@waitron/dashboard-modules/hours-ui";
import { isCalendarDate } from "@waitron/shared";
import {
  DialogEntryHistory,
  encodePathSegment,
  leftToBrowser,
  pressLinkOnSpace,
  UrlStateController,
  baseStyles,
  settingsCardStyles,
} from "@waitron/ui";
import type { HoursApi } from "../api/hours.js";
import { currentLocale, t } from "../i18n/t.js";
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

  #loading = new FirstListRead(
    this,
    () =>
      (!this.data || (this.#visible && this.data.tips === undefined)) &&
      !this.#queries.failing("person"),
  );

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
        ? data?.tips !== undefined
          ? html`${failure}${totalsContent(data, locale, t("hours.total_difference"), true)}`
          : (failure ?? this.#loading.render())
        : nothing,
    )}`;
  }

  #card(data: PersonHoursTotals) {
    const locale = currentLocale();
    const words = hoursText.bind(null, locale);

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
    return balanceCard(data, locale, action);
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
  return totalsModal(t("action.close"), open, opener, heading, close, body, action, error);
}

export function ownHoursSelection(date: string | null, month: string | null): HoursSelection {
  if (!date && month && isCalendarDate(month + "-01"))
    return { kind: "month", date: month + "-01" };
  return { kind: "week", ...(date && isCalendarDate(date) && { date }) };
}

export { ownBalanceMonth } from "@waitron/dashboard-modules/hours-ui";
