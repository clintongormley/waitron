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
} from "@waitron/venue-service/dashboard/calendar-colours";
import { format } from "@waitron/venue-service/dashboard/hours-view";
import type { BookingProfile } from "../../online/profile.js";
import { t } from "../strings.js";
import { acceptSection, type Change } from "./accept-section.js";
import { anyTime, arrivalTimesSection } from "./arrival-times-section.js";
import { zoneSection, type ProfileZone } from "./zone-section.js";
import { profileDeleteDialog } from "./profile-delete-dialog.js";

type Draft = Omit<BookingProfile, "id" | "departmentId" | "colour"> & { colour?: string };
function initial(p: BookingProfile | null): Draft {
  if (!p)
    return {
      name: "",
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
        gap: 16px;
        max-width: 720px;
        grid-template-columns: minmax(0, 1fr);
      }
      h2,
      h3 {
        margin: 0;
      }
      h3 {
        margin-top: 12px;
        font-size: var(--wt-font-size-sm);
        text-transform: uppercase;
      }
      .pair,
      .identity {
        display: grid;
        gap: 12px;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
      }
      wt-number-stepper {
        --wt-stepper-field-width: 100%;
      }
      .pair:has(> wt-number-stepper:first-child) {
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 165px), 1fr));
      }
      .sitting {
        display: flex;
        align-items: center;
        gap: 8px;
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
        margin-top: 20px;
      }
    `,
  ];
  @property({ attribute: false }) profile: BookingProfile | null = null;
  @property() departmentId = "";
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) zones: readonly ProfileZone[] = [];
  @property({ attribute: false }) capacity: number | null = null;
  @property({ type: Boolean }) disabled = false;
  @state() private value = initial(null);
  @state() private busy = false;
  @state() private deleting = false;
  @state() private refusal: unknown;
  private draft?: ReturnType<typeof draftScopeFor<Draft>>;
  private readonly feedback = new FormFeedback(this);
  private readonly choices = rememberedColourChoices(calendarColourName);

  override willUpdate(changed: PropertyValues) {
    if (
      !this.draft ||
      changed.has("departmentId") ||
      (changed.has("profile") && changed.get("profile")?.id !== this.profile?.id)
    ) {
      this.draft?.scope.dispose();
      this.value = initial(this.profile);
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
    const fields = new Set(Object.keys(errors));
    const choices = this.choices(NO_COLOUR_USERS);
    const error =
      codeOf(this.refusal) === "booking_profile.name_taken"
        ? format("prep.name_taken")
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
          .choices=${this.profile ? choices : [{ value: "", label: t("booking.automatic") }, ...choices]}
          .value=${v.colour ?? ""}
          required
          ?disabled=${locked}
          @wt-change=${(e: Change) => this.edit({ colour: e.detail.value || undefined })}
        ></wt-colour-chooser>
        <wt-input
          required
          maxlength="60"
          .error=${errors.name ?? ""}
          .label=${format("hours.name")}
          .value=${v.name}
          ?disabled=${locked}
          @wt-change=${(e: Change) => this.edit({ name: e.detail.value })}
          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>("[data-save]"))}
        ></wt-input>
      </div>
      ${arrivalTimesSection(v.arrivals, locked, (arrivals) => this.edit({ arrivals }), errors)}
      ${zoneSection(v, this.zones, this.capacity, locked, (limits) => this.edit(limits), errors.zones)}
      ${acceptSection(v.accept, locked, (accept) => this.edit({ accept }))}
      <wt-form-actions
        .error=${this.deleting ? "" : this.feedback.message({ request: error }, fields, invalidFieldsMessage)}
      >
        <wt-button slot="cancel" ?disabled=${this.busy} @click=${() => this.leave("cancel")}
          >${t("action.cancel")}</wt-button
        >
        ${
          this.profile && !this.disabled
            ? html`<wt-button
                slot="cancel"
                ?disabled=${this.busy}
                @click=${() => {
                  this.deleting = true;
                  this.refusal = undefined;
                }}
                >${format("venue.delete_dialog")}</wt-button
              >`
            : nothing
        }
        <wt-button
          data-save
          variant=${save.variant}
          ?disabled=${locked || save.unchanged || fields.size > 0}
          @click=${() => this.write(false)}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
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
