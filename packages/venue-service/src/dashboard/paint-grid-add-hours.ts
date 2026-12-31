import { css, html, nothing } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { clockAt, stepSpan } from "../day-paint.js";
import { stepMinuteAt, type Paint } from "../paint-model.js";
import type { PaintColumn, PaintGrid } from "./paint-grid.js";
import { popupSurfaceStyles } from "@waitron/ui";
import { showAnchoredPopup } from "@waitron/ui/src/popup-helpers.js";
import { t } from "./strings.js";

const DAY = 1440;
const QUARTER = 15;
const CLOSED_BRUSH = "";

export function quarterSteps(cutover: string, quartersOnly = false): number[] {
  const first = stepMinuteAt(0, QUARTER, cutover, false);
  const steps = [0];
  for (let step = first || QUARTER; step < DAY; step += QUARTER) steps.push(step);
  steps.push(DAY);
  return quartersOnly && first ? steps.slice(1, -1) : steps;
}

export const addHoursStyles = css`
  .add-hours {
    position: fixed;
    box-sizing: border-box;
    margin: 0;
    padding: var(--wt-space-3);
    inline-size: min(calc(var(--wt-space-6) * 9.5), calc(100% - var(--wt-space-4)));
    max-block-size: calc(100% - var(--wt-space-4));
    overflow: auto;
    ${popupSurfaceStyles}
    --wt-form-actions-surface: var(--wt-color-surface);
  }
  .add-hours h3 {
    margin: 0 0 var(--wt-space-2);
    font-size: var(--wt-font-size-md);
  }
  .times-pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2);
    margin-block: var(--wt-space-2);
  }
`;

type AddDraft = {
  column: PaintColumn;
  cutover: string;
  trigger: HTMLElement;
  brush: string | null;
  startsAt: string;
  endsAt: string;
};

export class AddHours {
  #draft: AddDraft | undefined;
  #stopWatching?: () => void;

  constructor(
    private host: PaintGrid,
    private brushes: () => readonly (string | null)[],
    private name: (brush: string | null) => string,
    private apply: (key: string, paint: Paint) => void,
  ) {}

  get key(): string | undefined {
    return this.#draft?.column.key;
  }

  get #popup(): HTMLElement | null {
    return this.host.renderRoot.querySelector<HTMLElement>(".add-hours");
  }

  async open(
    column: PaintColumn,
    cutover: string,
    trigger: HTMLElement,
    minute = 0,
  ): Promise<void> {
    const brushes = this.brushes();
    if (brushes.length === 0) return;
    const chosen = this.host.chosen;
    const steps = quarterSteps(cutover);
    const end = steps.findIndex((step) => step > minute);
    const index = end < 0 ? steps.length - 1 : end;
    const draft = {
      column,
      cutover,
      trigger,
      brush: chosen !== undefined && brushes.includes(chosen) ? chosen : brushes[0]!,
      startsAt: clockAt(steps[index - 1]!, cutover),
      endsAt: clockAt(steps[index]!, cutover),
    };
    if (this.host.changeHours) {
      const { startsAt, endsAt, brush: periodId } = draft;
      return this.host.changeHours(column.key, startsAt, { startsAt, endsAt, periodId });
    }
    this.#draft = draft;
    this.host.requestUpdate();
    await this.host.updateComplete;
    if (this.#draft !== draft) return;
    const popup = this.#popup!;
    this.#stopWatching?.();
    this.#stopWatching = showAnchoredPopup(popup, trigger, "above", () => ({
      point: { x: trigger.offsetWidth, y: 0 },
      topBoundary: this.host.renderRoot
        .querySelector(`.heading[data-column="${column.key}"]`)
        ?.getBoundingClientRect().bottom,
    }));
    popup.querySelector<HTMLElement>("wt-combobox")?.focus({ preventScroll: true });
  }

  close(refocus: boolean): void {
    const draft = this.#draft;
    if (!draft) return;
    this.#draft = undefined;
    this.#stopWatching?.();
    this.#stopWatching = undefined;
    if (this.#popup?.matches(":popover-open")) this.#popup.hidePopover();
    this.host.requestUpdate();
    if (refocus) draft.trigger.focus({ preventScroll: true });
  }

  keepFor(cutover: string | undefined): void {
    const draft = this.#draft;
    if (draft && (draft.cutover !== cutover || !this.brushes().includes(draft.brush)))
      this.close(false);
  }

  #error(draft: AddDraft): string {
    const [start, end] = stepSpan(draft, draft.cutover);
    return start >= end ? t("paint.add_range_error") : "";
  }

  #submit(draft: AddDraft): void {
    if (this.#error(draft) || !this.brushes().includes(draft.brush)) return;
    this.close(true);
    this.apply(draft.column.key, {
      periodId: draft.brush,
      startsAt: draft.startsAt,
      endsAt: draft.endsAt,
    });
  }

  render() {
    const draft = this.#draft;
    if (!draft) return nothing;
    const heading = t("paint.add_on_day").replace("{day}", hoursDay(draft.column.label));
    const brushes = this.brushes().map((brush) => ({
      value: brush ?? CLOSED_BRUSH,
      label: this.name(brush),
    }));
    const error = this.#error(draft);
    return html`<div
      class="add-hours"
      popover
      role="dialog"
      aria-label=${heading}
      @toggle=${(event: ToggleEvent) => {
        if (event.newState === "closed" && event.currentTarget === this.#popup) this.close(false);
      }}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        this.close(true);
      }}
    >
      <h3>${heading}</h3>
      <wt-combobox
        name="period"
        label=${t("paint.add_period")}
        .options=${brushes}
        .value=${draft.brush ?? CLOSED_BRUSH}
        search="never"
        show-empty-option
        preserve-order
        required
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          draft.brush = event.detail.value || null;
          this.host.requestUpdate();
        }}
      ></wt-combobox>
      ${hoursFields(draft, draft.cutover, error, (edge, value) => {
        draft[edge] = value;
        this.host.requestUpdate();
      })}
      <wt-form-actions>
        <wt-button slot="cancel" variant="secondary" @click=${() => this.close(true)}
          >${t("hours.cancel")}</wt-button
        >
        <wt-button
          variant=${error ? "secondary" : "primary"}
          ?disabled=${Boolean(error)}
          @click=${() => this.#submit(draft)}
          >${t("paint.add")}</wt-button
        >
      </wt-form-actions>
    </div>`;
  }
}

export function hoursDay(label: string) {
  const locale = currentLocale();
  const day =
    locale.startsWith("es") || locale.startsWith("ca") || locale === "gl-ES" || locale === "eu-ES"
      ? label.toLocaleLowerCase(locale)
      : label;
  return day;
}

export function hoursFields(
  draft: Pick<Paint, "startsAt" | "endsAt">,
  cutover: string,
  error: string,
  change: (edge: "startsAt" | "endsAt", value: string) => void,
  { quartersOnly = false, startError = "" } = {},
) {
  const choices = quarterSteps(cutover, quartersOnly).map((step) => clockAt(step, cutover));
  const options = (times: string[]) => times.map((time) => ({ value: time, label: time }));
  const timeField = (edge: "startsAt" | "endsAt", times: string[]) =>
    html`<wt-combobox
      name=${edge === "startsAt" ? "from" : "to"}
      label=${t(edge === "startsAt" ? "paint.add_from" : "paint.add_to")}
      .value=${draft[edge]}
      .options=${options(times)}
      .error=${edge === "endsAt" ? error : startError}
      .searchPlaceholder=${t("paint.search_time")}
      .noResultsLabel=${t("paint.no_time_matches")}
      preserve-order
      required
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        change(edge, event.detail.value);
      }}
    ></wt-combobox>`;
  return html`<div class="times-pair">
    ${timeField("startsAt", choices.slice(0, -1))} ${timeField("endsAt", choices.slice(1))}
  </div>`;
}
