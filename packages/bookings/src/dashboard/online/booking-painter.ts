import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { codeMessage, codeOf } from "@waitron/dashboard-kit";
import {
  painterViewSwitch,
  type PainterAlternate,
} from "@waitron/venue-service/dashboard/painter-parts";
import { draftScopeFor } from "@waitron/ui";
import {
  paintRow,
  paintRowStyles,
  periodColourStyles,
  samePaint,
  type Paint,
} from "@waitron/venue-service/painter";
import {
  bookingDays,
  bookingGrid,
  type bookingHours,
  type BookingChanges,
} from "./booking-paint.js";
import { t } from "../strings.js";

type Hours = ReturnType<typeof bookingHours>;
type Source = Awaited<ReturnType<Hours["read"]>>;
type Model = Pick<
  Parameters<typeof bookingGrid>[0],
  "target" | "cutover" | "columns" | "profiles" | "periods" | "underlay"
> & {
  heading: string;
  views?: PainterAlternate;
  source: Source;
  hours: Hours;
};

@customElement("booking-painter")
export class BookingPainter extends LitElement {
  static override styles = [paintRowStyles, periodColourStyles];
  @property({ attribute: false }) model!: Model;
  @property({ type: Boolean }) readOnly = false;
  @state() private chosen?: string | null;
  @state() private changes: BookingChanges = new Map();
  @state() private busy = false;
  @state() private refusal = "";
  private source: Source = [];
  private leave?: ReturnType<typeof draftScopeFor<BookingChanges>>;

  override disconnectedCallback() {
    this.leave?.scope.dispose();
    this.leave = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate(properties: PropertyValues<this>) {
    const previous = properties.get("model") as Model | undefined;
    if (properties.has("model") && previous?.target !== this.model.target) {
      this.source = this.model.source;
      this.chosen = this.model.profiles[0]?.id ?? null;
      this.changes = new Map();
      this.busy = false;
      this.refusal = "";
    } else if (previous && previous.source !== this.model.source && !this.changes.size) {
      this.source = this.model.source;
    }
    if (!this.isConnected || this.leave) return;
    this.leave = draftScopeFor(this, {
      id: {},
      current: () => this.changes,
      snapshot: (value) => value,
      equal: (a, b) => a === b || (!a.size && !b.size),
      restore: (value) => {
        this.changes = value;
        this.refusal = "";
      },
    });
    this.leave.scope.commit(new Map());
    if (this.changes.size) this.leave.scope.changed();
  }

  private edit(key: string, day: readonly Paint[] | null) {
    if (this.readOnly || this.busy) return;
    const { days, following } = bookingDays(this.source);
    const next = new Map(this.changes);
    if (day === null ? following.has(key) : !following.has(key) && samePaint(days.get(key)!, day))
      next.delete(key);
    else next.set(key, day);
    this.changes = next;
    this.refusal = "";
    this.leave!.scope.changed();
  }

  private async save() {
    if (this.readOnly || this.busy || !this.changes.size) return;
    const { model, leave } = this;
    this.busy = true;
    this.refusal = "";
    try {
      const saved = await model.hours.save(this.source, this.changes);
      if (model.target !== this.model.target || leave !== this.leave) return;
      this.source = saved;
      this.changes = new Map();
      leave!.scope.commit(this.changes);
    } catch (error) {
      if (model.target === this.model.target && leave === this.leave)
        this.refusal = codeMessage(codeOf(error));
    } finally {
      if (model.target === this.model.target) this.busy = false;
    }
  }

  override render() {
    const { profiles, heading } = this.model;
    return html`<painter-frame
      open
      .heading=${heading}
      .scope=${this.leave?.scope}
      .coordinator=${this.leave?.coordinator}
      .dirty=${this.changes.size > 0}
      .readOnly=${this.readOnly}
      .busy=${this.busy}
      .refusal=${this.refusal}
      @painter-save=${this.save}
    >
      ${this.model.views ? painterViewSwitch(this.model.views, "online", this.busy) : nothing}
      ${
        this.readOnly
          ? nothing
          : paintRow({
              slot: "row",
              pots: [...profiles, { id: null, name: t("booking.paint.none") }],
              chosen: this.chosen ?? null,
              choose: (id) => {
                this.chosen = id;
              },
              disabled: this.busy,
            })
      }
      ${bookingGrid({
        ...this.model,
        ...bookingDays(this.source, this.changes),
        chosen: this.chosen,
        readOnly: this.readOnly || this.busy,
        edit: (key, day) => this.edit(key, day),
        follow:
          this.source[0] && "dateId" in this.source[0] ? (key) => this.edit(key, null) : undefined,
      })}
    </painter-frame>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "booking-painter": BookingPainter;
  }
}
