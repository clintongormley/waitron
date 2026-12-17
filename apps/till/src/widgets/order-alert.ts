import { t } from "../i18n/t.js";
import { html, nothing } from "lit";
import { latenessJob } from "../state/floor-look.js";
import { orderAlert, type OrderAlert } from "../state/order-alerts.js";
import type { SentSection } from "../state/sent-sections.js";
import { sentStateWords } from "./sent-row.js";

export function alertWords(wait: OrderAlert, now: number) {
  const job = latenessJob(wait.band, Date.parse(wait.waitingSince), now);
  return html`<span data-course-alert=${wait.band}>${job.text} ${job.time}</span>`;
}

export function courseTitle(
  name: string,
  section: SentSection,
  waits: OrderAlert[] | undefined,
  now: number | undefined,
  waiting: boolean,
) {
  const wait = orderAlert(waits, section);
  const { state, firedAt } = section.title;
  const separator = !wait && !waiting && state === "fired" ? " ·\u00a0" : "\u00a0· ";
  const label = name ? html`<span class="course-name">${name}</span>${separator}` : nothing;
  const alert = wait ? alertWords(wait, now ?? Date.now()) : nothing;
  if (waiting)
    return html`${label}${alert}${wait ? "\u00a0· " : nothing}${t("table.awaiting_payment")}`;
  return html`${label}${wait ? alert : sentStateWords(state, firedAt, now)}`;
}
