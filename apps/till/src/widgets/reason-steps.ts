import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import type { FailedReadView } from "../state/first-read.js";
import { firstReadNotice } from "./first-read-notice.js";
import { EMPTY_REQUIRED, formMessage, formMessageStyles, submitOnEnter } from "@waitron/ui";
import { css, html, nothing, type TemplateResult } from "lit";
import { ignoreEarlyPress } from "@waitron/ui";
export { ignoreEarlyPress, EARLY_PRESS_MS } from "@waitron/ui";
import { live } from "lit/directives/live.js";
import { html as staticHtml, type StaticValue } from "lit/static-html.js";
import type { AdjustmentReason } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-input.js";

export const NOTE_MAX_LENGTH = 500;

export interface ReasonStepView {
  /** The reasons the action allows, already filtered by the caller; null until they have loaded. */
  reasons: readonly AdjustmentReason[] | null;
  loading: boolean;
  placeholders?: TemplateResult;
  failure?: FailedReadView;
  /** An optional reason ends with No reason, which can be tapped before the reasons have loaded. */
  need: "required" | "optional";
  currentId?: string;
  /** The row being sent: a reason's id, or null for No reason. */
  sending: { reasonId: string | null } | null;
  /** A reason, or null for No reason. */
  pick: (reason: AdjustmentReason | null) => void;
  retry: () => void;
  /** The line under each reason. */
  describe?: (reason: AdjustmentReason) => string;
  /** Whether a tap on the reason opens a further step, drawn with a chevron; absent, a reason
   * needing a note does. */
  opensStep?: (reason: AdjustmentReason) => boolean;
}

/** The heading's words for the reason step. */
export function reasonStepHeading(need: ReasonStepView["need"]): string {
  return t(need === "required" ? "cancel.why" : "cancel.why_optional");
}

/** The reason step's rows, drawn inside a `wt-step-sheet`: one row per reason, then No reason when
 * the reason is optional. */
export function reasonStep(view: ReasonStepView): TemplateResult {
  const sending = (reasonId: string | null) => view.sending?.reasonId === reasonId;
  return html`${
    view.need === "required" && view.reasons?.length === 0
      ? html`<div data-no-reasons>${emptyReadMessage(t("adjust.no_reasons"))}</div>`
      : nothing
  }${(view.reasons ?? []).map(
    (reason) =>
      html`<wt-answer-row
        data-reason=${reason.id}
        ?current=${view.currentId === reason.id}
        label=${reason.name}
        description=${view.describe?.(reason) ?? ""}
        ?chevron=${view.opensStep?.(reason) ?? reason.noteRequired}
        ?busy=${sending(reason.id)}
        @click=${() => view.pick(reason)}
      ></wt-answer-row>`,
  )}${
    view.failure !== undefined
      ? html`<div data-sheet-message>
          ${firstReadNotice(view.failure, view.retry, true, view.loading)}
        </div>`
      : view.reasons === null
        ? view.loading
          ? view.placeholders
          : html`<wt-answer-row
              data-reasons-retry
              label=${t("find_page.retry")}
              @click=${() => view.retry()}
            ></wt-answer-row>`
        : nothing
  }${
    view.need === "optional"
      ? html`<wt-answer-row
          data-no-reason
          label=${t("cancel.no_reason")}
          ?busy=${sending(null)}
          @click=${() => view.pick(null)}
        ></wt-answer-row>`
      : nothing
  }`;
}

export interface FewWordsStepView {
  refusal: string;
  note: string;
  attempted: boolean;
  missing: () => void;
  /** The button's words. */
  confirm: string;
  busy: boolean;
  /** The box's refusal of the note. */
  error: string;
  input: (note: string) => void;
  /** Gets the note trimmed. */
  send: (note: string) => void;
  /** The button's colour: danger for a cancel, primary for a discount. */
  variant?: "danger" | "primary";
}

export function noteField(
  view: Pick<FewWordsStepView, "note" | "busy" | "error" | "input"> & { placeholder?: string },
) {
  return html`<wt-input
    name="note"
    .placeholder=${view.placeholder ?? ""}
    required
    autocomplete="off"
    .label=${t("adjust.note")}
    .maxlength=${NOTE_MAX_LENGTH}
    .value=${live(view.note)}
    .disabled=${view.busy}
    .error=${view.error}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      view.input(event.detail.value);
    }}
  ></wt-input>`;
}

/** The few-words step, drawn inside a `wt-step-sheet`: the note and one button. */
export function fewWordsStep(view: FewWordsStepView): TemplateResult {
  const note = view.note.trim();
  const missing = note === "" && (view.attempted || view.error !== "");
  return html`<div
    class="few-words"
    @keydown=${(event: KeyboardEvent) =>
      submitOnEnter(event, (event.currentTarget as HTMLElement).querySelector("wt-button"))}
  >
    ${noteField({ ...view, error: view.error || (missing ? EMPTY_REQUIRED : "") })}
    ${formMessage(view.refusal)}
    <wt-button
      data-few-words-confirm
      variant=${view.variant ?? "danger"}
      size="lg"
      .disabled=${missing}
      .loading=${view.busy}
      @click=${(event: Event) => {
        if (view.busy) return;
        if (note !== "") return view.send(note);
        view.missing();
        (event.currentTarget as HTMLElement).parentElement!.querySelector("wt-input")!.focus();
      }}
      >${view.confirm}</wt-button
    >
  </div>`;
}

export const fewWordsStyles = css`
  .few-words {
    --wt-form-message-margin: var(--wt-space-1) 0 0;
    display: grid;
    gap: var(--wt-space-3);
    padding: var(--wt-space-2) var(--wt-menu-row-padding-start);
  }
`;

export interface GoStepView {
  refusal: string;
  /** The muted lines above the button. */
  facts: readonly string[];
  /** The attribute each fact line carries, as a `literal`. */
  mark: StaticValue;
  button: TemplateResult;
}

/** A sheet's last rows, drawn inside a `wt-step-sheet`: the facts, then the one button, its row
 * marked `data-sheet-keep`. */
export function goStep({ facts, mark, button, refusal }: GoStepView): TemplateResult {
  return staticHtml`${facts.map(
    (line) => staticHtml`<p data-sheet-message class="fact" ${mark}>${line}</p>`,
  )}<div class="go" data-sheet-keep ${ignoreEarlyPress()}>
    ${formMessage(refusal)}${button}
  </div>`;
}

export const goStyles = css`
  ${formMessageStyles}
  wt-step-sheet > .form-message {
    padding-inline: var(--wt-menu-row-padding-start);
    margin-block-end: 0;
  }
  .go:has(.form-message) {
    padding-block-start: 0;
  }
  .fact {
    color: var(--wt-color-text-muted);
  }
  .go {
    padding: var(--wt-space-1) var(--wt-menu-row-padding-start) 0;
  }
  .go wt-button {
    display: block;
  }
`;
