import { html, nothing } from "lit";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import type { OpeningHoursApi } from "./opening-hours-client.js";
import type { SeasonChip } from "./season-chips.js";
import "./season-delete-dialog.js";
import "./seasons-window.js";

export type SeasonDialog = { edit: string } | { delete: SeasonChip };

export function seasonDialogTemplate(
  dialog: SeasonDialog | undefined,
  model: OpeningHoursModel | undefined,
  api: OpeningHoursApi,
  close: (event: Event) => void,
) {
  if (!dialog || !model) return nothing;
  return "edit" in dialog
    ? html`<seasons-window
        .seasons=${model.seasons}
        .clockRevision=${model.clockRevision}
        .seasonId=${dialog.edit}
        .api=${api}
        @season-cancel=${close}
        @seasons-saved=${close}
      ></seasons-window>`
    : html`<season-delete-dialog
        .season=${dialog.delete}
        .seasons=${model.seasons}
        .clockRevision=${model.clockRevision}
        .api=${api}
        @season-cancel=${close}
        @season-deleted=${close}
        @season-delete-missing=${close}
      ></season-delete-dialog>`;
}
