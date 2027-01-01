import type { WorkRulesData } from "@waitron/workforce/work-rules";
import { yearHours, yearTone } from "./rota-format.js";
import { weeklyBalance, type Balance } from "./rota-time-off.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { centsToDecimal, formatDayLength, formatMoney, formatPercent } from "@waitron/shared";
import { baseStyles, type SumLine } from "@waitron/ui";
import type { Cost } from "@waitron/workforce";
import { t, tf } from "./strings.js";

export const money = (cents: number) => formatMoney(centsToDecimal(cents), currentLocale());

function label(line: Cost["lines"][number], partTime: boolean): string {
  const time = "minutes" in line ? formatDayLength(line.minutes) : "";
  switch (line.kind) {
    case "normal":
      return line.hourCents === null
        ? tf("staffing.cost.work", { time })
        : tf("staffing.cost.normal", { time, price: money(line.hourCents) });
    case "extra_paid":
      if (partTime)
        return line.hourCents === null
          ? tf("staffing.cost.part_paid", { time })
          : tf("staffing.cost.part_price", { time, price: money(line.hourCents) });
      return line.hourCents === null
        ? tf(line.minutes === 60 ? "staffing.cost.paid_one" : "staffing.cost.paid", { time })
        : tf(line.minutes === 60 ? "staffing.cost.extra_one" : "staffing.cost.extra", {
            time,
            price: money(line.hourCents),
          });
    case "holidays":
      return t("staffing.cost.holidays");
    case "extra_time_off":
      return tf(line.minutes === 60 ? "staffing.cost.off_one" : "staffing.cost.off", { time });
    case "night":
    case "public_holiday":
    case "social_security": {
      const text = tf(`staffing.cost.${line.kind}`, { time });
      if (line.basisPoints === null) return text;
      return tf(line.kind === "social_security" ? "staffing.cost.rate" : "staffing.cost.more", {
        label: text,
        rate: formatPercent(line.basisPoints / 100, currentLocale()),
      });
    }
  }
}

export function exclusion(
  { personId, reason }: Cost["leftOut"][number],
  people: RotaCost["people"],
) {
  const person = people.find((p) => p.personId === personId);
  return person ? tf(`staffing.cost.${reason}`, { name: person.name }) : nothing;
}

@customElement("rota-cost")
export class RotaCost extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      ul {
        list-style: none;
        font-size: var(--wt-font-size-sm);
        padding: 0;
        margin: var(--wt-space-3) 0 0;
        color: var(--wt-color-text-muted);
      }
      .muted {
        margin-block-start: var(--wt-space-2);
        color: var(--wt-color-text-muted);
      }
      h3 {
        font: inherit;
        font-weight: var(--wt-font-weight-bold);
        margin: 0 0 var(--wt-space-2);
      }
      h3:not(:first-child) {
        margin-block-start: var(--wt-space-3);
        padding-block-start: var(--wt-space-3);
        border-block-start: 1px solid var(--wt-color-border);
      }
    `,
  ];
  @property({ attribute: false }) person?: {
    plannedMinutes: number;
    contractedMinutes: number | null;
  };
  @property({ attribute: false }) people: readonly { personId: string; name: string }[] = [];
  @property() monday = "";
  @property() today = "";
  @property({ attribute: false }) timeOff?: Balance;
  @property({ attribute: false }) cost?: Cost;

  @property({ attribute: false }) contractExtra?: number | null;
  @property({ attribute: false }) extra?: { over: boolean; time: string };

  @property({ attribute: false }) yearExtra?: NonNullable<WorkRulesData["yearExtra"]>[string];

  private year() {
    if (!this.yearExtra || !this.person) return nothing;
    const { limitMinutes, paid } = this.yearExtra;
    const minutes = this.yearExtra.usedMinutes;
    if (!minutes && !paid) return nothing;
    const label = t(
      this.contractExtra !== undefined ? "staffing.cost.part_year" : "staffing.cost.year",
    );
    const lines: SumLine[] = [];
    if (minutes)
      lines.push({
        label: t("staffing.cost.worked_planned"),
        value: yearHours(minutes, limitMinutes),
        tone: yearTone(minutes, limitMinutes),
      });
    if (paid)
      lines.push({
        label: t("staffing.cost.year_paid"),
        value: yearHours(paid.minutes, paid.limitMinutes),
        tone: yearTone(paid.minutes, paid.limitMinutes),
      });
    return html`<h3>${label}</h3>
      <wt-sum-lines label=${label} .lines=${lines}></wt-sum-lines>`;
  }

  private hours() {
    if (!this.person) return nothing;
    const { plannedMinutes, contractedMinutes } = this.person;
    const label = t("staffing.cost.this_week");
    const lines: SumLine[] = [
      { label: t("staffing.cost.planned"), value: formatDayLength(plannedMinutes) },
    ];
    if (contractedMinutes) {
      lines.push({ label: t("staffing.cost.contract"), value: formatDayLength(contractedMinutes) });
    }
    if (this.contractExtra != null) {
      lines.push({
        label: t("staffing.cost.contract_extra"),
        value: this.contractExtra
          ? tf("staffing.cost.up_to", { time: formatDayLength(this.contractExtra) })
          : t("staffing.cost.none"),
      });
    }
    if (this.extra) {
      lines.push({
        label:
          this.contractExtra !== undefined
            ? t(this.extra.over ? "staffing.cost.part_over" : "staffing.cost.part_extra")
            : t(this.extra.over ? "staffing.cost.over" : "staffing.cost.extra_hours"),
        value: this.extra.time,
        tone: this.extra.over ? "danger" : undefined,
      });
    }
    return html`<h3>${label}</h3>
      <wt-sum-lines label=${label} .lines=${lines}></wt-sum-lines>`;
  }

  override render() {
    return html`${this.hours()}${this.year()}${weeklyBalance(this.today, this.monday || this.today, this.timeOff)}${
      this.cost
        ? html`${
            this.cost.totalCents
              ? html`${this.person ? html`<h3>${t("staffing.cost.week_cost")}</h3>` : nothing}<wt-sum-lines
                    label=${t("staffing.cost.total")}
                    .lines=${this.cost.lines.map((line) => ({ label: label(line, this.contractExtra !== undefined), value: money(line.cents) }))}
                    total-label=${t(this.person ? "staffing.cost.total" : "staffing.cost.sum")}
                    total=${money(this.cost.totalCents)}
                  ></wt-sum-lines>`
              : nothing
          }
          ${
            this.cost.leftOut.length
              ? html`<ul>
                  ${this.cost.leftOut.map((item) => html`<li>${this.person ? t(`staffing.rota.${item.reason}`) : exclusion(item, this.people)}</li>`)}
                </ul>`
              : nothing
          }`
        : nothing
    }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "rota-cost": RotaCost;
  }
}
