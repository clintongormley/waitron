import { html } from "lit";
import { latenessJob } from "../state/floor-look.js";
import { orderAlert, type OrderAlert } from "../state/order-alerts.js";
import type { SentSection } from "../state/sent-sections.js";
import { sentStateWords } from "./sent-row.js";

export function alertWords(wait: OrderAlert, now: number) {
  const job = latenessJob(wait.band, Date.parse(wait.waitingSince), now);
  return html`<span data-course-alert=${wait.band}>${job.text} ${job.time}</span>`;
}

export function courseState(
  section: SentSection,
  waits: OrderAlert[] | undefined,
  now: number | undefined,
) {
  const wait = orderAlert(waits, section);
  return wait
    ? alertWords(wait, now ?? Date.now())
    : sentStateWords(section.title.state, section.title.firedAt, now);
}
