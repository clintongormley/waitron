import { html, nothing } from "lit";
import { codeMessage, codeOf, currentLocale } from "@waitron/dashboard-kit";
import { conjunctionList, formatDateRange } from "@waitron/shared";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import { format } from "@waitron/venue-service/dashboard/hours-view";
import { namedDeleteCopy } from "@waitron/venue-service/dashboard/service-delete-copy";
import { t, tf } from "../strings.js";

type Painted = { name: string; seasons: string[]; dates: string[] };

function paintedMessage({ name, seasons, dates }: Painted) {
  const locale = currentLocale();
  const date = (day: string) =>
    formatDateRange(day, day, locale, Number(day.slice(0, 4)) !== new Date().getFullYear());
  const places = [];
  if (seasons.length)
    places.push(tf("booking.in_seasons", { seasons: conjunctionList(seasons, locale) }));
  if (dates.length && locale.startsWith("es"))
    places.push(
      conjunctionList(
        dates.map((day) => tf("booking.on_dates", { dates: date(day) })),
        locale,
      ),
    );
  else if (dates.length)
    places.push(
      tf("booking.on_dates", {
        dates: conjunctionList(dates.map(date), locale),
      }),
    );
  return tf("booking.painted", { name, where: conjunctionList(places, locale).replace(/\.$/, "") });
}

export function profileDeleteDialog(
  target: { id: string; name: string },
  busy: boolean,
  error: unknown,
  close: () => void,
  remove: () => void,
) {
  const copy = namedDeleteCopy(format("season.delete_heading", { name: target.name }));
  const painted =
    codeOf(error) === "booking_profile.painted" && (error as { params: Painted }).params;
  if (painted) copy.cancel = t("action.close");
  return html`<wt-delete-dialog
    open
    .impact=${{ target, refusals: [], ends: [], removes: [] }}
    .copy=${copy}
    .closeOnly=${!!painted}
    .submitting=${busy}
    .actionError=${error && !painted ? codeMessage(codeOf(error)) : ""}
    @wt-close=${close}
    @wt-delete-confirm=${remove}
  >
    ${painted ? html`<p slot="blocked-detail">${paintedMessage(painted)}</p>` : nothing}
  </wt-delete-dialog>`;
}
