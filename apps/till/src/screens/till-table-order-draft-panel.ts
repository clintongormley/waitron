import { html, nothing, type LitElement, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import type { DeadEndAnswer } from "../api/drafts-api.js";
import { t } from "../i18n/t.js";
import type { LayoutGroup } from "../state/draft-layout.js";
import type { RetainedDraftCandidate } from "../state/draft-sync.js";
import type { FireGroupName } from "../state/fire-group-name.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import type { TillBasket } from "../widgets/basket.js";
import { draftSplitArrow } from "../widgets/draft-portions.js";
import { draftGrip } from "../widgets/draft-row.js";
import "../widgets/order-kitchen-note.js";
import type { SaveKitchenNoteDetail } from "../widgets/order-kitchen-note.js";
import { draftNewCourse } from "./draft-lift.js";
import { draftTitle } from "./draft-title.js";
import { heldAsItLeaves } from "../widgets/leaving-sheet.js";
import type { tableDraftPortionRows } from "./table-draft-portions.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

export function kitchenNoteEditor(
  screen: TillTableOrderScreen,
  draft: WorkingOrderStore | null,
  visit: number,
  focusMenu: () => void,
): TemplateResult {
  const party = screen.party;
  return html`<till-order-kitchen-note
    .readPanelInset=${() => screen.orderPaneInset}
    .tableLabel=${screen.tableHeading}
    .scopeKey=${party === null ? `order:${screen.orderId ?? draft?.id ?? ""}` : `party:${party.id}`}
    .note=${party === null ? (draft?.kitchenNote ?? null) : screen.kitchenNote}
    .revision=${party === null ? (draft?.kitchenNoteRevision ?? 0) : screen.kitchenNoteRevision}
    .visit=${visit}
    .busy=${screen.busy}
    .focusMenu=${focusMenu}
    @save-kitchen-note=${(event: CustomEvent<SaveKitchenNoteDetail>) => {
      if (screen.party !== null || draft === null) return;
      event.stopPropagation();
      draft.kitchenNote = event.detail.note;
    }}
  ></till-order-kitchen-note>`;
}

interface DraftRoundOptions {
  orderId: string | undefined;
  sendPending: boolean;
  takingOver: boolean;
  revealAdded: boolean;
  sendingWords(): string;
  onRevealAdded(): void;
  draftSections(): TemplateResult;
  moveDialog(): TemplateResult;
}

export function draftRoundControl(
  draft: WorkingOrderStore,
  options: DraftRoundOptions,
): TemplateResult {
  return html`${
      draft.sending && !options.sendPending
        ? html`<p class="round-sending" role="status" data-round-sending>
            ${options.takingOver ? t("table.taking_over") : options.sendingWords()}
          </p>`
        : nothing
    }
    <div data-round-controls ?inert=${draft.sending}>
      <div class="round-bar">
        ${keyed(
          options.orderId,
          draft.lineCount === 0
            ? html`<till-basket
                .hideKitchenNote=${true}
                .store=${draft}
                .revealAdded=${options.revealAdded}
                @reveal-added=${options.onRevealAdded}
              ></till-basket>`
            : options.draftSections(),
        )}
        ${options.moveDialog()}
      </div>
    </div>`;
}

export function retainedDraftPanel(
  screen: Pick<
    TillTableOrderScreen,
    "retainedDraft" | "candidateReviewBusy" | "candidateReviewAllowed"
  >,
  lineSummary: (line: OrderLine) => TemplateResult,
  resolveCandidate: (candidate: RetainedDraftCandidate, apply: boolean) => void,
): TemplateResult | typeof nothing {
  const candidate = screen.retainedDraft;
  if (candidate === null) return nothing;
  return html`<section
    class="other-draft"
    data-draft-candidate
    aria-labelledby="draft-candidate-title"
  >
    <h3 class="other-draft-title" id="draft-candidate-title">${t("unsaved.message")}</h3>
    <ul class="other-draft-lines">
      ${candidate.lines.map((line) => html`<li class="other-draft-line" data-candidate-line>${lineSummary(line)}</li>`)}
    </ul>
    <wt-button
      variant="secondary"
      data-candidate-discard
      ?disabled=${screen.candidateReviewBusy}
      @click=${() => resolveCandidate(candidate, false)}
      >${t("unsaved.discard")}</wt-button
    >
    <wt-button
      variant=${screen.candidateReviewAllowed ? "primary" : "secondary"}
      data-candidate-apply
      ?disabled=${!screen.candidateReviewAllowed || screen.candidateReviewBusy}
      @click=${() => resolveCandidate(candidate, true)}
      >${t("basket_refresh.confirm")}</wt-button
    >
  </section>`;
}

interface DraftSections {
  choosingSent: boolean;
  layout: readonly LayoutGroup[];
  names: ReadonlyMap<string, FireGroupName>;
  payFirst: boolean;
  showNewCourse: boolean;
  drawHeading: (group: LayoutGroup, heading: FireGroupName) => TemplateResult | typeof nothing;
  drawSection: (group: LayoutGroup, section: LayoutGroup["sections"][number]) => TemplateResult;
}

export function draftSections({
  choosingSent,
  layout,
  names,
  payFirst,
  showNewCourse,
  drawHeading,
  drawSection,
}: DraftSections): TemplateResult {
  return html`<div
    class="draft-sections"
    data-draft-sections
    ?data-choosing-sent=${choosingSent}
    ?data-ruled=${payFirst}
  >
    ${payFirst ? nothing : draftTitle("order")}
    ${repeat(
      layout,
      (group) => group.key,
      (group) => {
        const heading = names.get(group.key)!;
        return html`<section
          class="draft-group"
          data-draft-group=${group.key}
          aria-label=${heading.name}
        >
          ${drawHeading(group, heading)}
          <div class="draft-group-rows">
            ${repeat(
              group.sections,
              (section) => section.course?.id ?? "",
              (section) => drawSection(group, section),
            )}
          </div>
        </section>`;
      },
    )}
    ${showNewCourse ? draftNewCourse() : nothing}
  </div>`;
}

interface DraftSection {
  courseId: string;
  readOrderSheetInsets: TillBasket["readOrderSheetInsets"];
  draftParent: LitElement & Pick<TillTableOrderScreen, "menus" | "products">;
  orderInFlight: boolean;
  openedLine: OrderLine | undefined;
  draftRemoval: NonNullable<TillBasket["draftRemoval"]>;
  draggedLines: readonly OrderLine[] | undefined;
  selectingLines: readonly OrderLine[] | undefined;
  payFirst: boolean;
  store: WorkingOrderStore;
  revealAdded: boolean;
  onRevealAdded: () => void;
  rows: ReturnType<typeof tableDraftPortionRows>;
  coursePrices: TillBasket["coursePrices"];
}

export function draftSection({
  courseId,
  readOrderSheetInsets,
  draftParent,
  orderInFlight,
  openedLine,
  draftRemoval,
  draggedLines,
  selectingLines,
  payFirst,
  store,
  revealAdded,
  onRevealAdded,
  rows,
  coursePrices,
}: DraftSection): TemplateResult {
  return html`<section class="draft-section" data-draft-section=${courseId}>
    <till-basket
      .hideKitchenNote=${true}
      .readOrderSheetInsets=${readOrderSheetInsets}
      .zone=${draftParent}
      .lineDetails=${true}
      .compactRows=${true}
      .draftParent=${draftParent}
      .orderInFlight=${orderInFlight}
      .openedLine=${openedLine}
      .draggedLines=${draggedLines}
      .selectingLines=${selectingLines}
      .gripBoxes=${true}
      .draftDishSheets=${true}
      .draftRemoval=${draftRemoval}
      ?data-wide-tap=${payFirst}
      stacked
      .store=${store}
      .revealAdded=${revealAdded}
      @reveal-added=${onRevealAdded}
      .lineIndexes=${rows.indexes}
      .draftPortionRows=${rows.portions}
      .coursePrices=${coursePrices}
    >
      ${rows.controls}
    </till-basket>
  </section>`;
}

interface DraftLine {
  line: OrderLine;
  index: number;
  mark: TemplateResult | typeof nothing;
  editsLocked: boolean;
  selecting: boolean;
  payFirst: boolean;
  tools: readonly TemplateResult[];
  isFlagged: boolean;
  current: () => boolean;
  tick: () => TemplateResult;
  onSplit: () => void;
  controls: () => TemplateResult | typeof nothing;
  warning: () => TemplateResult | typeof nothing;
}

export function draftLine({
  line,
  index,
  mark,
  editsLocked,
  selecting,
  payFirst,
  tools,
  isFlagged,
  current,
  tick,
  onSplit,
  controls,
  warning,
}: DraftLine): TemplateResult {
  const marked = mark === nothing ? nothing : html`<span slot=${`mark-${index}`}>${mark}</span>`;
  // One template whether or not edits are locked, so that locking keeps the hold on the controls.
  return html`${
    editsLocked
      ? marked
      : html`${payFirst || selecting ? nothing : draftGrip(index)} ${tick()} ${marked}
        ${selecting ? nothing : draftSplitArrow(line, index, current, onSplit)}
        ${
          tools.length === 0
            ? nothing
            : html`<div slot=${`detail-${index}`} class="draft-line-tools" data-draft-line-details>
                ${tools}
              </div>`
        }
        ${isFlagged ? html`<span slot=${`after-${index}`} data-flag-warning aria-hidden="true">⚠</span>` : nothing}
        ${warning()}`
  }${heldAsItLeaves(editsLocked ? nothing : controls(), true)}`;
}

export function draftRoutingWarning(
  row: DeadEndAnswer["deadEnds"][number],
  index: number,
): TemplateResult {
  return html`<div
    slot=${`after-${index}`}
    class="draft-routing-warning"
    data-draft-routing-warning
  >
    <span aria-hidden="true">⚠</span>
    ${t(row.why === "closed" ? "dead_end.closed" : "dead_end.disabled").replace("{station}", () => row.stationName)}
  </div>`;
}

interface DraftRoutingDetail {
  row: DeadEndAnswer["deadEnds"][number];
  stations: DeadEndAnswer["stations"];
  index: number;
  quantity: OrderLine["quantity"];
  inert: boolean;
  onMakeAt: (event: CustomEvent<{ key: string; stationId: string }>) => void;
  onRemove: (event: Event) => void;
}

export function draftRoutingDetail({
  row,
  stations,
  index,
  quantity,
  inert,
  onMakeAt,
  onRemove,
}: DraftRoutingDetail): TemplateResult {
  return html`<div class="draft-routing-detail" data-draft-routing-detail>
    <span aria-hidden="true">⚠</span>
    <till-dead-ends-section
      .answer=${{ sends: true, deadEnds: [{ ...row, key: String(index), quantity }], stations }}
      .allowRemove=${true}
      ?inert=${inert}
      @make-at=${onMakeAt}
      @remove=${onRemove}
    ></till-dead-ends-section>
  </div>`;
}
