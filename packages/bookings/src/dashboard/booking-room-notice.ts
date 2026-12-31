import { conjunctionList } from "@waitron/shared";
import { currentLocale } from "@waitron/dashboard-kit";
import { css, html, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-banner.js";
import { tf } from "./strings.js";
import type { NamedTable, RoomProblem } from "./client.js";

export const roomNoticeStyles = css`
  wt-banner,
  .first-read-notice {
    max-width: var(--wt-field-max-width);
  }
  wt-banner {
    border-radius: var(--wt-radius-md);
  }
  wt-banner [slot="message"] {
    font-weight: var(--wt-font-weight-normal);
    overflow-wrap: anywhere;
  }
`;

function sentence(problem: RoomProblem): string {
  if (problem.kind === "none")
    return tf(problem.zones?.length ? "booking.none_free_in" : "booking.none_free", {
      party: String(problem.party),
      time: problem.time,
      zone: conjunctionList(problem.zones ?? [], currentLocale()),
    });
  const { tableName: table, from, until, guestName: name } = problem;
  if (name === null) return tf("booking.table_occupied", { table });
  return until === null
    ? tf("booking.table_taken_from", { table, from, name })
    : tf("booking.table_taken", { table, from, until, name });
}

/** The amber box under Table. `use` takes the free tables its button names. */
export function roomNotice(
  problem: RoomProblem,
  use: (tables: readonly NamedTable[]) => void,
): TemplateResult {
  const free = problem.kind === "taken" ? problem.free : [];
  const tables = conjunctionList(
    free.map(({ name }) => name),
    currentLocale(),
  );
  const offer = free.length
    ? ` ${tf(free.length === 1 ? "booking.table_free" : "booking.tables_free", { tables })}`
    : "";
  return html`<wt-banner
    tone="warning"
    action-variant="secondary"
    action-label=${free.length ? tf("booking.use_tables", { tables }) : ""}
    @wt-banner-action=${(event: Event) => {
      event.stopPropagation();
      use(free);
    }}
    ><span slot="message">${sentence(problem)}${offer}</span></wt-banner
  >`;
}
