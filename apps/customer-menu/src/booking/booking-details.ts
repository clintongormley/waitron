import { done, type Confirmation } from "./booking-done.js";
import { formatBusinessDate, isValidEmail } from "@waitron/shared";
import "@waitron/ui/src/components/wt-input.js";
import { allergenGridStyles } from "@waitron/ui/src/allergen-choices.js";
import { togglePillStyles } from "@waitron/ui/src/toggle-pill.js";
import { html, nothing } from "lit";
import { GuestAllergies } from "../guest-tiles.js";
import type { Time, Place } from "./booking-api.js";

export class BookingDetails {
  contact = { name: "", phone: "", email: "", note: "" };
  allergies = new GuestAllergies();
  #sent?: Confirmation;
  #busy = false;
  #retry = "";
  #error = "";
  #full?: { times: Time[]; zones: Place["zones"] };
  async send(body: string, draw: () => void) {
    if (this.#busy) return;
    this.#busy = true;
    this.#error = "";
    draw();
    try {
      const response = await fetch("/_book/api/bookings", {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (response.ok) {
        this.#sent = (await response.json()) as Confirmation;
      } else {
        const { error } = (await response.json()) as {
          error: { code: string; params: { field?: string; times: Time[]; zones: Place["zones"] } };
        };
        if (error.code === "booking.full") this.#full = error.params;
        else if (error.code === "request.invalid")
          this.#error =
            error.params.field === "phone"
              ? "bookBadPhone"
              : error.params.field === "email"
                ? "invalidEmail"
                : "checkFailed";
        else this.#error = error.code;
      }
      this.#retry = "";
    } catch {
      this.#retry = body;
    }
    this.#busy = false;
    draw();
  }
  form(
    address: string,
    choose: (slot: Time, zone: string) => void,
    language: string,
    t: Record<string, string>,
    place: Place,
    slot: Time,
    party: number,
    zone: string,
    change: () => void,
    draw: () => void,
  ) {
    if (this.#sent)
      return done(this.#sent, language, t, this.contact.email.trim(), this.allergies.values!);
    const area = place.zones.find((a) => a.id === zone);
    const guests = party === 1 ? t.guestOne : t.guestCount!.replace("{n}", String(party));
    const refusal =
      this.#error === "booking.too_many"
        ? t
            .dayLimit!.replace("{guests}", guests!)
            .replace("{date}", formatBusinessDate(slot.date, language))
        : this.#error === "booking.paused"
          ? t.bookPaused
          : ["booking.off", "booking.not_offered", "venue.unavailable"].includes(this.#error)
            ? t.bookOff
            : (t[this.#error] ?? t.checkFailed);
    const back = () => {
      this.#error = "";
      this.#full = undefined;
      change();
    };
    if (this.#full) {
      const pick = (time: Time, id: string) => {
        this.#full = undefined;
        choose(time, id);
      };
      return html`<h2 tabindex="-1">${t.nowFull!.replace("{time}", slot.time)}</h2>
        <p>
          ${t.otherTimes!.replace("{guests}", guests!).replace("{date}", formatBusinessDate(slot.date, language))}
        </p>
        <h3>${area?.name}</h3>
        <div class="book-times">
          ${this.#full.times.map((time) => html`<wt-choice-tile centered check-position="hidden" label=${time.time} @click=${() => pick(time, zone)}></wt-choice-tile>`)}
        </div>
        <div class="book-areas">
          ${this.#full.zones.map((a) => html`<wt-choice-tile centered check-position="hidden" label=${a.name} @click=${() => pick(slot, a.id)}></wt-choice-tile>`)}
        </div>
        <footer>
          <wt-foot-button-bar
            ><wt-button variant="secondary" @click=${back}
              >${t.anotherDay}</wt-button
            ></wt-foot-button-bar
          >
        </footer>`;
    }
    const field = (name: keyof typeof this.contact, label: string, type = "text") =>
      html` <wt-input
        name=${name}
        label=${label}
        type=${type}
        ?required=${name !== "note"}
        autocomplete=${name === "note" ? "off" : name === "phone" ? "tel" : name}
        .maxlength=${name === "note" ? 500 : name === "name" ? 100 : 320}
        .value=${this.contact[name]}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          this.#error = "";
          this.contact[name] = e.detail.value;
          draw();
        }}
      ></wt-input>`;
    const reason = (
      slot.asks === "notice" ? t.askNotice : slot.asks === "partySize" ? t.askParty : t.askAlways
    )!.replace("{n}", String(slot.asksLimit));
    const { name, phone, email } = this.contact;
    const valid =
      name.trim() && phone.trim() && isValidEmail(email.trim()) && this.allergies.values;
    const submit = () => {
      if (!valid || this.#busy) return;
      void this.send(
        this.#retry ||
          JSON.stringify({
            submissionId: crypto.randomUUID(),
            address,
            party,
            zone: zone || undefined,
            date: slot.date,
            time: slot.time,
            name: name.trim(),
            email: email.trim(),
            phone: phone.trim(),
            allergens: valid,
            note: this.contact.note.trim() || undefined,
            language,
          }),
        draw,
      );
    };
    return html` <h2 tabindex="-1">${t.yourDetails}</h2>
      <style>
        ${togglePillStyles.cssText}${allergenGridStyles.cssText} .booking .allergen-grid {
          --wt-color-allergen-off: color-mix(
            in srgb,
            var(--wt-color-text) 8%,
            var(--wt-color-surface)
          );
        }
        .booking .allergen-grid button.toggle-pill {
          border-radius: var(--wt-radius-full);
          font-weight: var(--wt-font-weight-normal);
        }
        .booking .book-privacy {
          color: var(--wt-color-primary-text);
        }
        .booking .answers {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: var(--wt-space-2);
        }
        .book-summary {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: var(--wt-color-surface);
          border: 1px solid var(--wt-color-border);
          border-radius: var(--wt-radius-md);
          padding: var(--wt-space-3);
        }
        .booking wt-input,
        .booking .book-privacy {
          display: block;
          margin-top: var(--wt-space-3);
        }
      </style>
      <div ?inert=${this.#busy || !!this.#retry}>
        <div class="book-summary">
          <div>
            <strong>${formatBusinessDate(slot.date, language)} ${slot.time}</strong
            ><br />${guests}${area ? " · " + area.name : ""}
          </div>
          <wt-button variant="secondary" @click=${back}>${t.change}</wt-button>
        </div>
        ${field("name", t.collectionName!)}${field("phone", t.bookPhone!, "tel")}${field("email", t.bookEmail!, "email")}
        ${this.allergies.questions(t, draw)} ${field("note", t.bookNote!)}
        ${place.privacyNoticeUrl ? html`<a class="book-privacy" target="_blank" rel="noreferrer" href=${place.privacyNoticeUrl}>${t.privacyNotice}</a>` : nothing}
      </div>
      <footer>
        <wt-foot-button-bar>
          ${this.#retry || this.#error ? html`<span slot="message" role="alert">${this.#retry ? t.bookOffline : refusal}</span>` : slot.asks ? html`<span slot="message">${t.askStaff!.replace("{bookings}", reason)}</span>` : nothing}
          <wt-button variant="primary" ?disabled=${!valid || this.#busy} @click=${submit}
            >${this.#retry ? t.tryAgain : slot.asks ? t.sendRequest : t.bookNow}</wt-button
          >
        </wt-foot-button-bar>
      </footer>`;
  }
}
