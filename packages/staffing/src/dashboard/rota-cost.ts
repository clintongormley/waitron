import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { centsToDecimal, formatDayLength, formatMoney, formatPercent } from "@waitron/shared";
import { baseStyles } from "@waitron/ui";
import type { Cost } from "@waitron/workforce";
import { hours } from "./rota-format.js";
import { t, tf } from "./strings.js";

export const money = (cents: number) => formatMoney(centsToDecimal(cents), currentLocale());

function label(line: Cost["lines"][number]): string {
  const time = "minutes" in line ? formatDayLength(line.minutes) : "";
  switch (line.kind) {
    case "normal":
    case "extra_paid":
      if (line.hourCents === null)
        return tf(line.kind === "normal" ? "staffing.cost.work" : "staffing.cost.paid", { time });
      return tf(line.kind === "normal" ? "staffing.cost.normal" : "staffing.cost.extra", {
        time,
        price: money(line.hourCents),
      });
    case "holidays":
      return t("staffing.cost.holidays");
    case "extra_time_off":
      return tf("staffing.cost.off", { time });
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
        padding: 0;
        margin: var(--wt-space-3) 0 0;
        color: var(--wt-color-text-muted);
      }
      .hours {
        display: flex;
        justify-content: space-between;
        gap: var(--wt-space-2);
      }
      .hours + wt-sum-lines {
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
  @property({ attribute: false }) cost?: Cost;

  private hours() {
    if (!this.person) return nothing;
    return html`<div class="hours">
      <span
        >${t(this.person.contractedMinutes === null ? "staffing.cost.hours" : "staffing.cost.planned")}</span
      >
      <span>${hours(this.person)}</span>
    </div>`;
  }

  override render() {
    return html`${this.hours()}${
      this.cost
        ? html`${
            this.cost.totalCents
              ? html`<wt-sum-lines
                  .lines=${this.cost.lines.map((line) => ({ label: label(line), value: money(line.cents) }))}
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
