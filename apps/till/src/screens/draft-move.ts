import { type ReactiveControllerHost, type TemplateResult, html } from "lit";
import type { TillApi } from "../api/client.js";
import type { OrderGroup } from "../api/kitchen-api.js";
import { t } from "../i18n/t.js";
import type { OrderSelection } from "../state/order-selection.js";
import type { LayoutGroup } from "../state/draft-layout.js";
import type { Place } from "../state/draft-place.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { groupNumberText } from "../widgets/group-name.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { placeInGap } from "./draft-drag.js";

/** What the Move window reads from the order screen. */
export interface DraftMoveScreen {
  canDrag(store: WorkingOrderStore): boolean;
  scope(): string;
  groups(): string;
  api(): TillApi | undefined;
  epoch(): number;
  layout(store: WorkingOrderStore): LayoutGroup[];
  names(
    store: WorkingOrderStore,
    layout: readonly LayoutGroup[],
  ): ReadonlyMap<string, { name: string; markLabel: string }>;
  heldGroupIds(): ReadonlySet<string> | undefined;
  heldInOrder(): readonly OrderGroup[];
  endSelecting(): void;
}

interface Opening {
  scope: string;
  groups: string;
  api: TillApi | undefined;
  epoch: number;
  selected: readonly OrderLine[];
}

/** The draft's "Move to…" window: where the ticked new dishes go. */
export class DraftMove {
  #store: WorkingOrderStore | null = null;
  #opening?: Opening;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly screen: DraftMoveScreen,
    private readonly selected: OrderSelection,
  ) {}

  close(): void {
    if (this.#store !== null) {
      this.#store = null;
      this.host.requestUpdate();
    }
    this.#opening = undefined;
  }

  /** Closes the window when the arrangement it was opened over has changed. */
  closeIfStale(): void {
    const move = this.#opening;
    if (
      move !== undefined &&
      (move.scope !== this.screen.scope() ||
        move.groups !== this.screen.groups() ||
        move.api !== this.screen.api() ||
        move.epoch !== this.screen.epoch())
    )
      this.close();
  }

  open(store: WorkingOrderStore): void {
    if (!this.screen.canDrag(store)) return;
    this.#opening = {
      scope: this.screen.scope(),
      groups: this.screen.groups(),
      api: this.screen.api(),
      epoch: this.screen.epoch(),
      selected: store.lines.filter((line) => this.selected.has(line)),
    };
    if (this.#store !== store) {
      this.#store = store;
      this.host.requestUpdate();
    }
  }

  button(store: WorkingOrderStore): TemplateResult {
    const disabled =
      !this.screen.canDrag(store) || !store.lines.some((line) => this.selected.has(line));
    return html`<wt-button
      data-draft-move
      variant=${disabled ? "secondary" : "primary"}
      ?disabled=${disabled}
      @click=${() => {
        if (!disabled) this.open(store);
      }}
      >${t("table.move_selected")}</wt-button
    >`;
  }

  #move(store: WorkingOrderStore, target: Place | "new", opening: Opening | undefined): void {
    if (
      opening === undefined ||
      opening !== this.#opening ||
      !this.screen.canDrag(store) ||
      store !== this.#store ||
      opening.scope !== this.screen.scope() ||
      opening.groups !== this.screen.groups() ||
      opening.api !== this.screen.api() ||
      opening.epoch !== this.screen.epoch()
    )
      return;
    const indexes = store.lines.flatMap((line, index) => (this.selected.has(line) ? [index] : []));
    if (
      indexes.length === 0 ||
      indexes.length !== opening.selected.length ||
      indexes.some((index, at) => store.lines[index] !== opening.selected[at])
    )
      return;
    if (target === "new") {
      const layout = this.screen.layout(store);
      placeInGap(store, layout, layout.length, indexes);
    } else {
      if (target.kind === "join" && !this.screen.heldGroupIds()?.has(target.groupId)) return;
      if (
        target.kind === "new" &&
        !store.lines.some(
          ({ place }) =>
            place?.kind === "new" &&
            place.slot === target.slot &&
            place.afterGroupId === target.afterGroupId &&
            place.beforeGroupId === target.beforeGroupId,
        )
      )
        return;
      store.setLinePlaces(indexes, target);
    }
    this.close();
    this.screen.endSelecting();
  }

  dialog(store: WorkingOrderStore): TemplateResult {
    const opening = this.#opening;
    const layout = this.screen.layout(store);
    const names = this.screen.names(store, layout);
    const named = (key: string, fallback: string) => {
      const name = names.get(key);
      return name === undefined ? fallback : `${name.name} · ${name.markLabel}`;
    };
    const option = (key: string, label: string, place: Place | "new") =>
      html`<wt-button
        variant="secondary"
        data-draft-move-to=${key}
        @click=${() => this.#move(store, place, opening)}
        >${label}</wt-button
      >`;
    return html`<wt-dialog
      ${trackDialog()}
      data-draft-move-dialog
      .heading=${t("table.move_line")}
      .open=${this.#store === store && !store.editsLocked && !store.sending}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) this.close();
      }}
    >
      <div class="action-options">
        ${option("fire", named("fire", t("table.destination_fire_now")), { kind: "fire" })}
        ${layout
          .filter((group) => group.kind === "new")
          .map((group) => {
            const place = store.lines[group.sections[0]!.indexes[0]!]!.place!;
            return option(group.key, named(group.key, ""), place);
          })}
        ${this.screen
          .heldInOrder()
          .map((group) =>
            option(
              `join:${group.id}`,
              named(
                `join:${group.id}`,
                t("table.draft_joins_group").replace("{n}", groupNumberText(group)),
              ),
              { kind: "join", groupId: group.id },
            ),
          )}
        ${option("new", `+ ${t("table.new_course")}`, "new")}
      </div>
      <wt-button slot="footer" variant="secondary" @click=${() => this.close()}
        >${t("action.back")}</wt-button
      >
    </wt-dialog>`;
  }
}
