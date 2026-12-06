import { html, nothing, type TemplateResult } from "lit";
import { formMessage } from "@waitron/ui";
import type { TableState } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { countText, fill, t } from "../i18n/t.js";
import type { SplitPicks, SplitSource } from "../state/split-selection.js";
import { guestsStepper } from "../widgets/guest-count.js";
import type { SplitTakeOverDetail } from "../widgets/split-picker.js";
import { tableChoice } from "../widgets/table-targets.js";
import { tableActionStep } from "./table-action-panel.js";

export function splitTableStep(
  tableIds: readonly string[],
  tables: readonly TableState[],
  context: string,
  busy: boolean,
  onPick: (id: string, event: Event) => void,
): TemplateResult {
  const targets = tableIds.flatMap((id) => {
    const row = tables.find((candidate) => candidate.id === id);
    if (row === undefined) return [];
    const seats = row.today?.seats;
    const hint =
      seats == null ? t("floor.seats_not_set") : countText(seats, "floor.seats", "floor.seats_one");
    return [tableChoice(row, hint, (event) => onPick(id, event))];
  });
  return tableActionStep(
    "split-table",
    {
      title: t("table.action_split_table"),
      subtitle: context,
      label: fill(t("table.split_table_heading"), { party: context }),
    },
    html`<div class="action-options">${targets}</div>`,
    busy,
  );
}

export function splitGuestsField(
  side: "staying" | "leaving",
  table: string,
  text: string,
  busy: boolean,
  error: string,
  onChange: (event: Event, text: string) => void,
) {
  return guestsStepper({
    name: `${side}Guests`,
    label: fill(t("table.split_guests_at"), { table }),
    text,
    disabled: busy,
    error: error,
    onChange,
  });
}

interface SplitPickStep {
  heading: Parameters<typeof tableActionStep>[1];
  leaving: string;
  kept: string;
  sources: readonly SplitSource[] | undefined;
  picks: SplitPicks;
  holding: boolean;
  countsBad: boolean;
  readFailed: boolean;
  message: string | TemplateResult | null;
  takeOverMessage: string | TemplateResult | null;
  relocationRefusal: string;
  attempted: boolean;
  countRefused: boolean;
  asking: boolean;
  hasTable: boolean;
  busy: boolean;
  nameOf: (line: TabLine) => string;
  markOf: (line: TabLine) => string;
  money: (amount: string) => string;
  summary: (sources: readonly SplitSource[]) => TemplateResult;
  stayingField: () => TemplateResult;
  leavingField: () => TemplateResult;
  question: (sources: readonly SplitSource[]) => TemplateResult;
  onPicks: (event: CustomEvent<{ split: SplitPicks }>) => void;
  onBillsGone: (event: Event) => void;
  onTakeOver: (event: CustomEvent<SplitTakeOverDetail>) => void;
  onCountKey: (event: KeyboardEvent) => void;
  onRefund: (event: CustomEvent<{ billId?: string; bill?: string }>) => void;
  onConfirmAnyway: (event: Event) => void;
  onConfirm: (event: Event) => void;
  onMoveGuests: (event: Event) => void;
}

export function splitPickStep({
  heading,
  leaving,
  kept,
  sources,
  picks,
  holding,
  countsBad,
  readFailed,
  message,
  takeOverMessage,
  relocationRefusal,
  attempted,
  countRefused,
  asking,
  hasTable,
  busy,
  nameOf,
  markOf,
  money,
  summary,
  stayingField,
  leavingField,
  question,
  onPicks,
  onBillsGone,
  onTakeOver,
  onCountKey,
  onRefund,
  onConfirmAnyway,
  onConfirm,
  onMoveGuests,
}: SplitPickStep): TemplateResult {
  const body = html` ${
      sources?.length === 0 || readFailed
        ? nothing
        : html`<p class="split-note" data-split-hint>
            ${fill(t("table.split_pick_hint"), { table: leaving, kept })}
          </p>`
    }
    ${
      sources === undefined
        ? nothing
        : html`<till-split-picker
              .sources=${sources}
              .split=${picks}
              .nameOf=${nameOf}
              .markOf=${markOf}
              .money=${money}
              @split-picks=${onPicks}
              @split-bills-gone=${onBillsGone}
              @split-take-over=${onTakeOver}
            ></till-split-picker>
            ${summary(sources)}`
    }
    <div class="split-counts" @keydown=${onCountKey}>${stayingField()} ${leavingField()}</div>
    ${asking && sources !== undefined ? question(sources) : nothing}`;
  const messages = html`<div class="table-action-message">
    ${
      message === null
        ? nothing
        : html`<p class="form-message" role="alert" data-split-refusal @refund-excess=${onRefund}>
            ${message}
          </p>`
    }
    ${
      takeOverMessage === null
        ? nothing
        : html`<p class="form-message" role="alert" data-split-take-over-refusal>
            ${takeOverMessage}
          </p>`
    }
    ${formMessage(relocationRefusal)}
    <wt-form-actions
      .error=${
        readFailed
          ? t("table.split_read_failed")
          : (attempted && countsBad) || countRefused
            ? t("form.fix_fields")
            : ""
      }
    ></wt-form-actions>
  </div>`;
  const actions = html`<wt-foot-button-bar>
    ${
      asking
        ? html`<wt-button
              data-split-anyway
              variant="secondary"
              ?disabled=${countsBad}
              @click=${onConfirmAnyway}
            >
              ${t("table.split_anyway")}
            </wt-button>
            <wt-button data-split-move-guests variant="primary" @click=${onMoveGuests}>
              ${t("table.action_move_guests")}
            </wt-button>`
        : html`<wt-button
            data-split-confirm
            variant=${sources === undefined || holding ? "secondary" : "primary"}
            ?disabled=${sources === undefined || holding || (attempted && countsBad)}
            @click=${onConfirm}
          >
            ${!hasTable ? heading.title : fill(t("table.split_confirm"), { table: heading.subtitle })}
          </wt-button>`
    }
  </wt-foot-button-bar>`;
  return tableActionStep("split-pick", heading, body, busy, html`${messages}${actions}`);
}
