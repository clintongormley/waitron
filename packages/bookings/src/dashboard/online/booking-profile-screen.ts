import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  invalidFieldsMessage,
  calendarColourName,
  codeMessage,
  codeOf,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import {
  EMPTY_REQUIRED,
  FormFeedback,
  baseStyles,
  draftScopeFor,
  saveActionState,
  submitOnEnter,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-colour-chooser.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import {
  rememberedColourChoices,
  NO_COLOUR_USERS,
  firstUnusedCalendarColour,
  type ColourUser,
} from "@waitron/venue-service/dashboard/calendar-colours";
import { format } from "@waitron/venue-service/dashboard/hours-view";
import type { BookingProfile } from "../../online/profile.js";
import { t, tf } from "../strings.js";
import { acceptSection, type Editable, type Change } from "./accept-section.js";
import { anyTime, arrivalTimesSection } from "./arrival-times-section.js";
import { zoneSection, type ProfileZone } from "./zone-section.js";
import { profileDeleteDialog } from "./profile-delete-dialog.js";

type Draft = Editable<Omit<BookingProfile, "id" | "departmentId">>;
function initial(p: BookingProfile | null, users = NO_COLOUR_USERS): Draft {
  if (!p)
    return {
      name: "",
      colour: firstUnusedCalendarColour(users),
      arrivals: anyTime,
      largestParty: null,
      zones: null,
      accept: { kind: "never" },
    };
  const { name, colour, arrivals, largestParty, zones, accept } = p;
  return { name, colour, arrivals, largestParty, zones, accept };
}

@customElement("booking-profile-screen")
export class BookingProfileScreen extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        gap: var(--wt-space-4);
        max-width: var(--wt-form-max-width);
        grid-template-columns: minmax(0, 1fr);
      }
      wt-button[variant="link"]::part(button) {
        border-inline-width: 0;
      }
      h2,
      h3 {
        margin: 0;
      }
      h2 {
        margin-block-start: calc(-1 * var(--wt-space-3));
      }
      h3,
      small {
        color: var(--wt-color-text-muted);
      }
      h3 {
        margin-top: var(--wt-space-3);
        font-size: var(--wt-font-size-sm);
        text-transform: uppercase;
      }
      .pair,
      .identity {
        display: grid;
        gap: var(--wt-space-3);
      }
      .pair {
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
      }
      wt-number-stepper {
        --wt-stepper-field-width: 100%;
      }
      .pair:has(> wt-number-stepper:first-child):not(.wide) {
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 165px), 1fr));
      }
      .sittings {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .sitting {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
      }
      .sitting wt-button {
        --wt-button-padding-inline: var(--wt-space-3);
        min-inline-size: 44px;
      }
      wt-number-stepper[data-default]:not(:focus-within)::part(unit) {
        transform: translateX(calc(-2ch - var(--wt-space-1) / 2));
        pointer-events: none;
      }
      .sitting wt-input {
        flex: 1;
        min-width: 0;
      }
      wt-button,
      wt-segmented-control {
        justify-self: start;
        max-width: 100%;
      }
      wt-form-actions {
        margin-top: var(--wt-space-5);
      }
    `,
  ];
  @property({ attribute: false }) profile:
    | (BookingProfile & {
        painted?: { seasons: readonly string[]; dates: readonly string[] } | null;
      })
    | null = null;
  @property() departmentId = "";
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) zones: readonly ProfileZone[] = [];
  @property({ attribute: false }) capacity: number | null = null;
  @property({ type: Boolean }) disabled = false;
  @property({ attribute: false }) colourUsers: readonly ColourUser[] = NO_COLOUR_USERS;
  private remembered = new Map<string, NonNullable<Draft["zones"]>[number]>();
  private previous?: Draft["arrivals"];
  private sometimes?: Extract<Draft["accept"], { kind: "sometimes" }>;
  @state() private value = initial(null);
  @state() private busy = false;
  @state() private deleting = false;
  @state() private refusal: unknown;
  private draft?: ReturnType<typeof draftScopeFor<Draft>>;
  private readonly feedback = new FormFeedback(this);
  private readonly choices = rememberedColourChoices(calendarColourName);

  protected override firstUpdated() {
    focusAsHeading(this.renderRoot.querySelector("h2")!, { preventScroll: true });
  }
  override willUpdate(changed: PropertyValues) {
    if (
      !this.draft ||
      changed.has("departmentId") ||
      (changed.has("profile") && changed.get("profile")?.id !== this.profile?.id)
    ) {
      this.draft?.scope.dispose();
      this.value = initial(this.profile, this.colourUsers);
      this.remembered.clear();
      this.previous = undefined;
      this.sometimes = undefined;
      this.feedback.reset();
      this.refusal = undefined;
      this.deleting = false;
      this.draft = draftScopeFor<Draft>(this, {
        id: this,
        current: () => this.value,
        snapshot: (v) => v,
        equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
        restore: (v) => {
          this.value = v;
        },
      });
    }
  }
  override disconnectedCallback() {
    this.draft?.scope.dispose();
    this.draft = undefined;
    super.disconnectedCallback();
  }
  private edit(change: Partial<Draft>) {
    const { arrivals, accept } = this.value;
    if (change.arrivals && change.arrivals.kind !== arrivals.kind) {
      change.arrivals = this.previous ?? change.arrivals;
      this.previous = arrivals;
    }
    if (change.accept && change.accept.kind !== accept.kind) {
      if (accept.kind === "sometimes") this.sometimes = accept;
      if (change.accept.kind === "sometimes" && this.sometimes) change.accept = this.sometimes;
    }
    if (
      !this.profile?.zones &&
      change.largestParty === this.value.largestParty &&
      change.zones?.length &&
      change.zones.length === this.zones.length &&
      change.zones.every((z) => z.walkInTables === 0 && z.sizes.every((n) => n === null))
    )
      change.zones = null;
    this.value = { ...this.value, ...change };
    this.refusal = undefined;
    this.draft!.scope.changed();
  }
  private close(reload: boolean) {
    this.dispatchEvent(
      new CustomEvent("profile-close", { detail: reload, bubbles: true, composed: true }),
    );
  }
  private leave(reason: "navigation" | "cancel") {
    const coordinator = this.draft!.coordinator;
    if (coordinator)
      void coordinator.request({ reason, scopes: [this], proceed: () => this.close(false) });
    else this.close(false);
  }
  private errors() {
    const { name, arrivals, zones } = this.value;
    const errors: Record<string, string> = {};
    const check = (key: string, n: number | string | null, max: number, min = 1) => {
      if (n !== null && (typeof n !== "number" || n < min || n > max))
        errors[key] =
          n === ""
            ? EMPTY_REQUIRED
            : tf("booking.count_error", { min: String(min), max: String(max) });
    };
    check("largest", this.value.largestParty, 20);
    if (arrivals.kind === "any") check("most", arrivals.guestsPerTime, 999);
    const { accept } = this.value;
    if (accept.kind === "sometimes") {
      check("over", accept.partiesOver, 999);
      check("notice", accept.lessThanHours, 720);
    }
    for (const z of zones ?? []) check("walk-" + z.zoneId, z.walkInTables, 99, 0);
    if (!name.trim()) errors.name = EMPTY_REQUIRED;
    if (zones?.length === 0 && this.profile?.zones?.length !== 0) errors.zones = EMPTY_REQUIRED;
    if (arrivals.kind === "sittings")
      arrivals.times.forEach((time, i) => {
        if (!time) errors[i] = EMPTY_REQUIRED;
        else if (
          !/^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/.test(time) ||
          arrivals.times.indexOf(time) !== i
        )
          errors[i] = t("booking.sitting_error");
      });
    return errors;
  }
  private async write(remove: boolean) {
    const draft = this.draft!;
    if (
      this.disabled ||
      this.busy ||
      (remove ? !this.profile : saveActionState(draft.scope).unchanged)
    )
      return;
    if (!remove) {
      this.feedback.press();
      if (Object.keys(this.errors()).length) {
        void this.feedback.focus(this.shadowRoot!);
        return;
      }
    }
    const path = `/management-api/bookings/departments/${this.departmentId}/profiles`;
    this.busy = true;
    this.refusal = undefined;
    try {
      if (remove) await this.request(path + "/" + this.profile!.id, "DELETE");
      else if (this.profile) await this.request(path + "/" + this.profile.id, "PUT", this.value);
      else await this.request(path, "POST", this.value);
      if (this.draft === draft) {
        draft.scope.commit(this.value);
        this.close(true);
      }
    } catch (error) {
      if (this.draft === draft) this.refusal = error;
    } finally {
      this.busy = false;
    }
  }
  override render() {
    const v = this.value;
    const locked = this.disabled || this.busy;
    const save = saveActionState(this.draft?.scope);
    const errors = this.feedback.validation(this.errors());
    const feedback = {
      errors,
      leave: (key: string) => {
        if (
          key === "largest" &&
          typeof v.largestParty === "number" &&
          v.largestParty >= 1 &&
          v.largestParty <= 20 &&
          this.profile?.largestParty !== null
        )
          for (const zone of v.zones ?? []) this.remembered.set(zone.zoneId, zone);
        this.feedback.editNumber(key);
        this.feedback.leaveNumber(key);
      },
    };
    const fields = new Set(Object.keys(errors));
    const choices = this.choices(this.colourUsers);
    const error =
      codeOf(this.refusal) === "booking_profile.name_taken"
        ? ""
        : this.refusal
          ? codeMessage(codeOf(this.refusal))
          : "";
    return html` <wt-button
        variant="link"
        ?disabled=${this.busy}
        @click=${() => this.leave("navigation")}
        >${t("booking.online")}</wt-button
      >
      <h2>${this.profile?.name ?? t("booking.new_profile")}</h2>
      <div class="identity">
        <wt-colour-chooser
          .label=${format("hours.colour")}
          .choices=${choices}
          .value=${v.colour}
          required
          ?disabled=${locked}
          @wt-change=${(e: Change) => this.edit({ colour: e.detail.value })}
        ></wt-colour-chooser>
        <wt-input
          required
          maxlength="60"
          .error=${errors.name ?? (codeOf(this.refusal) === "booking_profile.name_taken" ? format("prep.name_taken") : "")}
          .label=${format("hours.name")}
          .value=${v.name}
          ?disabled=${locked}
          @wt-change=${(e: Change) => this.edit({ name: e.detail.value })}
          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>("[data-save]"))}
        ></wt-input>
      </div>
      ${arrivalTimesSection(v.arrivals, locked, (arrivals) => this.edit({ arrivals }), feedback)}
      ${zoneSection(v, this.zones, this.capacity, locked, (limits) => this.edit(limits), feedback, this.remembered)}
      ${acceptSection(v.accept, locked, (accept) => this.edit({ accept }), feedback)}
      ${
        this.disabled
          ? nothing
          : html`<wt-form-actions
              .error=${this.deleting ? "" : this.feedback.message({ request: error }, fields, invalidFieldsMessage)}
            >
              <wt-button slot="cancel" ?disabled=${this.busy} @click=${() => this.leave("cancel")}
                >${t("action.cancel")}</wt-button
              >
              ${
                this.profile
                  ? html`<wt-button
                      slot="cancel"
                      ?disabled=${this.busy}
                      @click=${() => {
                        this.deleting = true;
                        const profile = this.profile!;
                        this.refusal = profile.painted
                          ? {
                              code: "booking_profile.painted",
                              params: { name: profile.name, ...profile.painted },
                            }
                          : undefined;
                      }}
                      >${format("venue.delete_dialog")}</wt-button
                    >`
                  : nothing
              }
              <wt-button
                data-save
                ?loading=${this.busy && !this.deleting}
                variant=${save.variant}
                ?disabled=${locked || save.unchanged || fields.size > 0}
                @click=${() => this.write(false)}
                >${t("action.save")}</wt-button
              >
            </wt-form-actions>`
      }
      ${
        this.deleting && this.profile
          ? profileDeleteDialog(
              this.profile,
              this.busy,
              this.refusal,
              () => {
                this.deleting = false;
                this.refusal = undefined;
              },
              () => void this.write(true),
            )
          : nothing
      }`;
  }
}
