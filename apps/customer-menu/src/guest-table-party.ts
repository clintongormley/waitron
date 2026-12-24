import { awaitingChoice } from "./guest-first-order.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { MAX_GUEST_COUNT, type AllergenCode } from "@waitron/shared";
import { allergenChoices } from "@waitron/ui/src/allergen-choices.js";
import { guestAllergyQuestion } from "@waitron/ui/src/guest-allergy-question.js";
import { html, nothing, type TemplateResult } from "lit";
import { formMessage } from "@waitron/ui-core/components/wt-form-actions";
import { callButton, type GuestTable } from "./guest-table.js";

export class TableParty {
  sheet?: "questions" | "warning";

  remaining?: import("./customer-menu-page-basket.js").Quote["warnings"];

  checked(warnings: typeof this.remaining, send: boolean) {
    if (send && warnings?.length) this.sheet = "warning";
    this.remaining = undefined;
    if (this.sheet === "warning" && !warnings?.length) this.sheet = undefined;
  }

  renderSheet(
    table: GuestTable,
    text: Record<string, string>,
    content: TemplateResult | undefined,
    button: TemplateResult,
    message: string,
    refresh: (empty?: boolean, change?: string) => void,
    rows: { id: string; dish: { name: string }; description: string }[],
    warnings: { key: string; allergens: string[] }[] | undefined,
    remove?: (id: string) => void,
  ) {
    return html`<wt-step-sheet
      open
      modal
      focus-sheet
      .heading=${!content ? text.selectedAllergen : text.beforeSend}
      @wt-step-sheet-dismiss=${() => {
        this.sheet = undefined;
        refresh(false, "dismissSheet");
      }}
    >
      <div class="guest-order">
        ${
          !content
            ? rows.map(({ id, dish, description }, i) => {
                const match = warnings?.find((w) => w.key === (remove ? String(i) : id));
                return match
                  ? html`<div class="order-line dish-warning">
                      <div>
                        <strong>${dish.name}</strong> ${description}
                        ${formMessage(match.allergens.map((code) => text[code]).join(", "))}
                      </div>
                      <wt-button
                        ?hidden=${!remove}
                        aria-label=${text.removeDish!.replace("{dish}", dish.name)}
                        @click=${() => {
                          this.remaining = warnings?.flatMap(({ key, allergens }) => {
                            const n = Number(key);
                            if (n === i || !rows[n]) return [];
                            return [{ key: n < i ? key : String(n - 1), allergens }];
                          });
                          if (!this.remaining?.length) this.sheet = undefined;
                          remove?.(id);
                          refresh(false, "dismissSheet");
                        }}
                        >${text.remove}</wt-button
                      >
                    </div>`
                  : nothing;
              })
            : content
        }
      </div>
      <div class="guest-order" slot="footer">
        ${formMessage(message ?? "")} ${button}
        ${
          !content
            ? html`
                ${table.call === "none" ? callButton(table, "waiter", text.waiter!, false) : nothing}
                ${table.callFailed === "waiter" ? formMessage(text.checkFailed!) : nothing}
                ${table.call === "calling" || table.call === "coming" ? html`<span>${text[table.call]}</span>` : nothing}
              `
            : nothing
        }
      </div></wt-step-sheet
    >`;
  }

  #count?: number;
  #answer?: "none" | "allergies";
  #codes = new Set<AllergenCode>();

  #pass?: string;
  resume(pass: string) {
    if (this.#pass === pass) return;
    this.#pass = pass;
    const saved = awaitingChoice(pass);
    if (saved) this.restore(saved, "table.seated");
  }

  restore(body: string, refusal?: string) {
    if (!refusal) this.sheet = "warning";
    const { table } = JSON.parse(body) as { table: { party: ReturnType<TableParty["answers"]> } };
    if (!table.party) return;
    this.#count = table.party.guests;
    this.#answer = table.party.allergies.length ? "allergies" : "none";
    this.#codes = new Set(table.party.allergies);
  }

  answers(table?: GuestTable) {
    const guests = table?.guests ?? this.#count;
    if (!guests || !this.#answer || (this.#answer === "allergies" && !this.#codes.size))
      return null;
    return { guests, allergies: this.#answer === "none" ? [] : [...this.#codes] };
  }

  questions(
    table: GuestTable,
    text: Record<string, string>,
    refresh: () => void,
    stepper: (
      id: string,
      label: string,
      n: number,
      change: (n: number) => void,
      min: number,
      max: number,
    ) => TemplateResult,
  ) {
    const count = (n: number) => {
      this.#count = n;
      refresh();
    };
    const answer = (value: "none" | "allergies") => {
      this.#answer = value;
      refresh();
    };
    return html` ${
        table.guests
          ? nothing
          : html`<h3 class="section-title" id="party-count">${text.partyCount}</h3>
              <div class="party-count" role="group" aria-labelledby="party-count">
                ${Array.from(
                  { length: 10 },
                  (_, i) =>
                    html`<wt-choice-tile
                      centered
                      check-position="hidden"
                      variant="pill"
                      .label=${i === 9 ? "10+" : String(i + 1)}
                      .selected=${Math.min(this.#count ?? 0, 10) === i + 1}
                      @click=${() => count(i + 1)}
                    ></wt-choice-tile>`,
                )}
              </div>
              ${this.#count && this.#count >= 10 ? stepper("guests", text.partyGuests!, this.#count, count, 10, MAX_GUEST_COUNT) : nothing}`
      }
      <h3 class="section-title" id="party-allergies">${text.anyAllergies}</h3>
      <div role="group" aria-labelledby="party-allergies">
        ${guestAllergyQuestion({
          none: text.partyNo!,
          allergies: text.partyYes!,
          answer: this.#answer,
          no: () => answer("none"),
          yes: () => answer("allergies"),
        })}
      </div>
      ${
        this.#answer === "allergies"
          ? html`<h3 class="section-title" id="allergic-to">${text.allergicTo}</h3>
              <div class="allergen-grid" role="group" aria-labelledby="allergic-to">
                ${allergenChoices((code) => ({
                  label: text[code]!,
                  pressed: this.#codes.has(code),
                  onClick: () => {
                    if (!this.#codes.delete(code)) this.#codes.add(code);
                    refresh();
                  },
                }))}
              </div>`
          : nothing
      }`;
  }
}
