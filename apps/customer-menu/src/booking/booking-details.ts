import { fillTemplate } from "@waitron/ui-core/email";
import { callRestaurant } from "../call-restaurant.js";
import { submitOnEnter } from "@waitron/ui-core/submit-on-enter";
import { formatInvalidFieldsMessage } from "@waitron/shared";
import { collectionValue, saveCollectionValue } from "../collection-send.js";
import type { AllergenCode } from "@waitron/shared";
import { done, type Confirmation } from "./booking-done.js";
import { EMPTY_REQUIRED, fieldFeedbackStyles } from "@waitron/ui-core/field-styles";
import { formMessage, formMessageStyles } from "@waitron/ui-core/components/wt-form-actions";
import "@waitron/ui-core/components/wt-textarea";
import { formatBusinessDate, isValidTelephone, isValidEmail } from "@waitron/shared";
import "@waitron/ui/src/components/wt-input.js";
import { allergenGridStyles } from "@waitron/ui/src/allergen-choices.js";
import { togglePillStyles } from "@waitron/ui/src/toggle-pill.js";
import { html, nothing } from "lit";
import { GuestAllergies } from "../guest-tiles.js";
import type { Time, Place } from "./booking-api.js";

export function bookingChoice(when: string, guests: string, area?: string) {
  return html`<strong>${when}</strong><span>${guests}${area ? " · " + area : ""}</span>`;
}

export function bookingRefusal(code: string, t: Record<string, string>, unavailable: string) {
  return code === "booking.too_many"
    ? unavailable
    : code === "booking.paused"
      ? t.bookPaused
      : ["booking.off", "booking.not_offered"].includes(code)
        ? t.bookOff
        : (t[code] ?? t.checkFailed);
}

export class BookingDetails {
  contact = { name: "", phone: "", email: "", note: "" };
  allergies = new GuestAllergies();
  #sent?: Confirmation;
  #eventId = crypto.randomUUID();
  #busy = false;
  #retry = "";
  #error = "";
  #validate = false;
  #field?: string;
  #full?: { times: Time[]; zones: Place["zones"] };
  #previous = "";
  #key: string;
  #language: string;
  constructor(address: string, language: string) {
    this.#key = "booking:" + address;
    this.#language = language;
  }
  resetErrors() {
    this.#error = "";
    this.#field = undefined;
    this.#full = undefined;
  }
  get #unavailable() {
    return ["booking.paused", "booking.off", "booking.not_offered"].includes(this.#error);
  }
  get canChange() {
    return !this.#sent && !this.#busy && !this.#retry;
  }
  draft(slot: Time, party: number, zone: string) {
    if (!this.canChange) return;
    this.#save(slot, party, zone, false);
  }
  #save(slot: Time, party: number, zone: string, locked: boolean) {
    return saveCollectionValue(
      this.#key,
      JSON.stringify({
        slot,
        party,
        zone,
        locked,
        contact: this.contact,
        answer: this.allergies.answer,
        allergens: this.allergies.values,
        body: this.#previous,
      }),
    );
  }
  get confirmed() {
    return !!this.#sent;
  }
  restore(place: Place) {
    const saved = collectionValue(this.#key);
    if (!saved) return;
    const data = JSON.parse(saved) as {
      body: string;
      slot: Time;
      locked: boolean;
      contact: BookingDetails["contact"];
      party: number;
      zone: string;
      answer?: "none" | "allergies";
      allergens: AllergenCode[] | null;
    };
    const { body, slot, locked } = data;
    this.#previous =
      body && !place.privacyNoticeUrl
        ? JSON.stringify({ ...JSON.parse(body), allergens: [] })
        : body;
    this.contact = data.contact;
    if (place.privacyNoticeUrl && data.answer)
      this.allergies.restore(data.allergens ?? [], data.answer);
    if (locked) this.#retry = this.#previous;
    return { slot, party: data.party, zone: data.zone };
  }
  async send(
    body: string,
    slot: Time,
    party: number,
    zone: string,
    draw: (focus?: boolean) => void,
  ) {
    if (this.#busy) return;
    this.#previous = body;
    const save = (locked: boolean) => this.#save(slot, party, zone, locked);
    if (!save(true)) {
      this.#error = "checkFailed";
      draw();
      return;
    }
    this.#busy = true;
    this.#error = "";
    draw();
    try {
      const response = await fetch("/_book/api/bookings", {
        method: "POST",
        signal: AbortSignal.timeout(10000),
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (response.ok) {
        const result = (await response.json()) as Confirmation;
        if (!result.key || !result.booking) throw new Error("Missing booking");
        this.#sent = result;
        sessionStorage.removeItem(this.#key);
        this.#retry = "";
      } else if (response.status === 503) this.#retry = body;
      else {
        const { error } = (await response.json()) as {
          error: {
            code: string;
            params: {
              asks: Time["asks"];
              asksLimit: number | null;
              field?: string;
              times: Time[];
              zones: Place["zones"];
            };
          };
        };
        if (error.code === "booking.full") this.#full = error.params;
        else if (error.code === "booking.asks_staff") {
          this.#previous = JSON.stringify({ ...JSON.parse(body), kind: "request" });
          slot.asks = error.params.asks;
          slot.asksLimit = error.params.asksLimit;
        } else if (error.code === "request.invalid") {
          const field = error.params?.field;
          this.#field = field && Object.hasOwn(this.contact, field) ? field : undefined;
          this.#error =
            field === "phone" ? "bookBadPhone" : field === "email" ? "invalidEmail" : "checkFailed";
        } else this.#error = error.code;
        if (
          [400, 409, 413].includes(response.status) ||
          (!this.#retry && [401, 403, 404].includes(response.status))
        ) {
          save(false);
          this.#retry = "";
        } else this.#retry = body;
      }
    } catch {
      this.#retry = body;
    }
    this.#busy = false;
    draw(!!this.#sent || !!this.#full || this.#unavailable);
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
    draw: (focus?: boolean) => void,
  ) {
    const allergens = place.privacyNoticeUrl ? this.allergies.values : [];
    if (this.#sent)
      return done(
        this.#sent,
        language,
        t,
        this.contact.email.trim(),
        allergens!,
        this.#eventId,
        this.#language,
      );
    const area = place.zones.find((a) => a.id === zone);
    const guests = party === 1 ? t.guestOne : t.guestCount!.replace("{n}", String(party));
    const evening = formatBusinessDate(slot.businessDay, language).replace(/\.$/, "");
    const unavailable = fillTemplate(area ? t.areaFull! + "." : t.dayLimit!, {
      guests: guests!,
      date: evening,
      area: area?.name ?? "",
    });
    const paused = this.#error === "booking.paused";
    if (this.#unavailable)
      return html`<h2 tabindex="-1">${t.bookTable}</h2>
        <p class="book-message" role="alert">${paused ? t.bookPaused : t.bookOff}</p>
        ${
          paused || place.venue.phone
            ? html`<footer>
                <wt-foot-button-bar>
                  ${callRestaurant(place.venue.phone, t.callRestaurant!)}
                  ${paused ? html`<wt-button variant="secondary" @click=${change}>${t.change}</wt-button>` : nothing}
                </wt-foot-button-bar>
              </footer>`
            : nothing
        }`;
    const offline = slot.asks ? t.requestOffline : t.bookOffline;
    const refusal = bookingRefusal(this.#error, t, unavailable);
    if (this.#full) {
      const pick = (time: Time, id: string) => {
        this.#full = undefined;
        choose(time, id);
      };
      const { times = [], zones = [] } = this.#full;
      const available = times.length || zones.length;
      const message = available
        ? t.otherTimes!.replace("{guests}", guests!).replace("{date}", evening)
        : t.noTableYet! + " " + unavailable;
      return html`<h2 tabindex="-1">${t.nowFull!.replace("{time}", slot.time)}</h2>
        <p class="book-message">${message}</p>
        ${
          times.length
            ? html`${area ? html`<h3>${area.name}</h3>` : nothing}
                <div class="book-times">
                  ${times.map((time) => html`<wt-choice-tile centered check-position="hidden" label=${time.time} @click=${() => pick(time, zone)}>${time.date !== time.businessDay ? html`<small slot="detail">${formatBusinessDate(time.date, language)}</small>` : nothing}</wt-choice-tile>`)}
                </div>`
            : nothing
        }
        ${zones.map((a) => html`<wt-menu-row action label=${a.name} value=${slot.date === slot.businessDay ? slot.time : formatBusinessDate(slot.date, language) + " " + slot.time} chevron @click=${() => pick(slot, a.id)}></wt-menu-row>`)}
        <footer>
          <wt-foot-button-bar
            ><wt-button variant="secondary" @click=${change}
              >${t.anotherDay}</wt-button
            ></wt-foot-button-bar
          >
        </footer>`;
    }
    const { name, phone, email } = this.contact;
    const errors = {
      name: name.trim() ? "" : EMPTY_REQUIRED,
      phone: !phone.trim() ? EMPTY_REQUIRED : isValidTelephone(phone.trim()) ? "" : t.bookBadPhone!,
      email: !email.trim() ? EMPTY_REQUIRED : isValidEmail(email.trim()) ? "" : t.invalidEmail!,
      note: "",
    };
    const edited = () => {
      this.draft(slot, party, zone);
      draw();
    };
    const update = (key: keyof typeof this.contact) => (e: CustomEvent<{ value: string }>) => {
      if (!this.#field || this.#field === key) {
        this.#field = undefined;
        this.#error = "";
      }
      this.contact[key] = e.detail.value;
      edited();
    };
    const field = (key: "name" | "phone" | "email", label: string, type = "text") =>
      html`<wt-input
        required
        name=${key}
        label=${label}
        type=${type}
        autocomplete=${key === "phone" ? "tel" : key}
        .maxlength=${key === "phone" ? 40 : key === "name" ? 100 : 320}
        .error=${this.#field === key ? refusal : this.#validate ? errors[key] : ""}
        .value=${this.contact[key]}
        @wt-change=${update(key)}
      ></wt-input>`;
    const reason = (
      slot.asks === "notice"
        ? slot.asksLimit === 1
          ? t.askHour
          : t.askNotice
        : slot.asks === "partySize"
          ? slot.asksLimit === 1
            ? t.askGuest
            : t.askParty
          : t.askAlways
    )!.replace("{n}", String(slot.asksLimit));
    const invalid = Object.entries(errors).find(([, error]) => error)?.[0];
    const valid = !invalid && allergens;
    const count =
      Object.entries(errors).filter(
        ([key, error]) => key === this.#field || (this.#validate && error),
      ).length + Number(this.#validate && !allergens);
    const submit = (event: Event) => {
      if (this.#busy) return;
      if (!valid || this.#field) {
        this.#validate = true;
        const target = invalid ?? this.#field;
        const form = (event.currentTarget as HTMLElement).closest(".booking")!;
        draw();
        form
          .querySelector<HTMLElement>(
            target ? `[name="${target}"]` : "[aria-invalid=true] :is(wt-choice-tile,button)",
          )
          ?.focus();
        return;
      }
      const previous = this.#previous && (JSON.parse(this.#previous) as { submissionId: string });
      const makeBody = (submissionId: string) =>
        JSON.stringify({
          submissionId,
          kind: slot.asks ? "request" : "booking",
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
          language: place.languages.includes(this.#language) ? this.#language : place.languages[0],
        });
      void this.send(
        this.#retry ||
          (previous && makeBody(previous.submissionId) === this.#previous
            ? this.#previous
            : makeBody(crypto.randomUUID())),
        slot,
        party,
        zone,
        draw,
      );
    };
    return html` <h2 tabindex="-1">${t.yourDetails}</h2>
      <style>
        ${formMessageStyles.cssText}
          ${fieldFeedbackStyles.cssText}
          .booking
          h3:has(+ [aria-invalid="true"]) {
          color: var(--wt-color-danger);
        }
        ${togglePillStyles.cssText}${allergenGridStyles.cssText} .booking a.book-privacy {
          min-block-size: var(--wt-tap-min);
          display: flex;
          align-items: center;
          width: fit-content;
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
        }
        .booking wt-textarea,
        .booking wt-input,
        .booking .book-privacy {
          display: block;
          margin-top: var(--wt-space-3);
        }
      </style>
      <div
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, (event.currentTarget as HTMLElement).nextElementSibling?.querySelector("wt-button") ?? null)}
        ?inert=${this.#busy || !!this.#retry}
      >
        <div class="book-summary">
          <div class="book-choice">
            ${bookingChoice(formatBusinessDate(slot.date, language) + " " + slot.time, guests!, area?.name)}
          </div>
          <wt-button variant="secondary" ?disabled=${!!this.#retry || this.#busy} @click=${change}
            >${t.change}</wt-button
          >
        </div>
        ${field("name", t.collectionName!)}${field("phone", t.bookPhone!, "tel")}${field("email", t.bookEmail!, "email")}
        ${place.privacyNoticeUrl ? this.allergies.questions(t, edited, this.#validate, true) : nothing}
        <wt-textarea
          name="note"
          label=${t.bookNote}
          maxlength="500"
          .value=${this.contact.note}
          .error=${this.#field === "note" ? refusal : ""}
          @wt-change=${update("note")}
        ></wt-textarea>
        ${place.privacyNoticeUrl ? html`<a class="book-privacy" target="_blank" rel="noreferrer" href=${place.privacyNoticeUrl}>${t.privacyNotice}</a>` : nothing}
      </div>
      <footer>
        <wt-foot-button-bar>
          ${slot.asks ? html`<span slot="message" role="alert">${t.askStaff!.replace("{bookings}", reason)}</span>` : nothing}
          ${count ? formMessage(formatInvalidFieldsMessage(count, language), "message") : this.#retry || this.#error ? formMessage((this.#error ? refusal : offline)!, "message") : nothing}
          <wt-button
            variant="primary"
            ?disabled=${this.#validate && !valid}
            ?loading=${this.#busy}
            @click=${submit}
            >${this.#retry ? t.tryAgain : slot.asks ? t.sendRequest : t.bookNow}</wt-button
          >
        </wt-foot-button-bar>
      </footer>`;
  }
}
