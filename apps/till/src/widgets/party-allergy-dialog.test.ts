import { expectButtonEdges } from "./button-row.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  EMPTY_REQUIRED,
  type WtButton,
  type WtChoiceTile,
  type WtInput,
  type WtTextarea,
} from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import type { PartyAllergyRead, AllergyPatch } from "@waitron/module";
import {
  cleanupWidgets,
  measured,
  mountWidget,
  pageAt,
  resetPage,
  usePhoneFont,
  tokenColour,
} from "./test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { TillPartyAllergyDialog } from "./party-allergy-dialog.js";

const original = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(original);
});
function view(answer: "allergies" | "none" | null = null): PartyAllergyRead {
  return {
    partyId: "party-a",
    snapshot: {
      answer,
      revision: 7,
      changedBy: null,
      changedAt: null,
      guests:
        answer === "allergies"
          ? [
              {
                id: "guest-a",
                position: 0,
                who: "Seat 3",
                allergens: { gluten: { kinds: ["wheat"] }, milk: {} },
                note: "Severe",
              },
              {
                id: "guest-b",
                position: 1,
                who: "Blue shirt",
                allergens: { eggs: {} },
                note: null,
              },
            ]
          : [],
      ticks:
        answer === "allergies"
          ? [{ guestId: "guest-a", draftLineId: "new", workingLineId: null }]
          : [],
    },
    dishes: [
      {
        line: { kind: "draft", id: "new" },
        billId: "bill-a",
        name: "Pasta",
        quantity: "2.000",
        allergens: { gluten: { kinds: ["rye"] } },
        extras: [
          { name: "Egg sauce", quantity: "2.000", allergens: { eggs: {} } },
          { name: "Mystery garnish", quantity: "1.000", allergens: null },
        ],
        sentAt: null,
        offeredBefore: false,
      },
      {
        line: { kind: "working", id: "old" },
        billId: "bill-b",
        name: "Roast",
        quantity: "1.000",
        allergens: {},
        extras: [],
        sentAt: "2026-10-19T13:24:00Z",
        offeredBefore: true,
      },
      {
        line: { kind: "draft", id: "unknown" },
        billId: "bill-b",
        name: "Special",
        quantity: "1.000",
        allergens: null,
        extras: [],
        sentAt: null,
        offeredBefore: false,
      },
    ],
  };
}
async function mount(
  answer: "allergies" | "none" | null = null,
  mode: "send" | "edit" | "check" = "send",
  read: PartyAllergyRead = view(answer),
) {
  const { el } = await mountWidget<TillPartyAllergyDialog>("till-party-allergy-dialog", {
    view: read,
    mode,
    scopeKey: "opening-a",
  });
  return el;
}
async function click(el: TillPartyAllergyDialog, selector: string) {
  const target = el.shadowRoot!.querySelector<HTMLElement>(selector);
  expect(target, selector).not.toBeNull();
  await userEvent.click(page.elementLocator(target!));
  await el.updateComplete;
}
/** The red line in the sheet's foot. The sheet's window draws its footer row's message. */
const shownLine = (el: TillPartyAllergyDialog): HTMLElement | null =>
  el
    .shadowRoot!.querySelector("wt-step-sheet")!
    .shadowRoot!.querySelector("wt-dialog")!
    .shadowRoot!.querySelector<HTMLElement>(".footer > [role=alert][data-error]");
async function headingBack(el: TillPartyAllergyDialog) {
  const sheet = el.shadowRoot!.querySelector("wt-step-sheet")!;
  await sheet.updateComplete;
  await userEvent.click(
    page.elementLocator(sheet.shadowRoot!.querySelector<WtButton>("wt-button.back")!),
  );
  await el.updateComplete;
}
async function saveGuest(el: TillPartyAllergyDialog) {
  await click(el, "[data-primary]");
  await click(el, "[data-primary]");
}
async function clickGuestDeletion(el: TillPartyAllergyDialog, action: "cancel" | "confirm") {
  const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
  await dialog.updateComplete;
  const button = dialog.shadowRoot!.querySelector<HTMLElement>(`[data-test="delete-${action}"]`)!;
  await userEvent.click(page.elementLocator(button));
  await el.updateComplete;
}
async function fill(el: TillPartyAllergyDialog, name: string, value: string) {
  const field = el.shadowRoot!.querySelector(
    `wt-input[name="${name}"],wt-textarea[name="${name}"]`,
  )!;
  expect(field, name).not.toBeNull();
  await (field as unknown as { updateComplete: Promise<unknown> }).updateComplete;
  await userEvent.fill(
    page.elementLocator(field.shadowRoot!.querySelector("input,textarea")!),
    value,
  );
  await el.updateComplete;
}
function confirmations(el: TillPartyAllergyDialog) {
  const results: { scopeKey: string; expectedPartyRevision: number | null; patch: AllergyPatch }[] =
    [];
  el.addEventListener("allergy-confirm", (e) => results.push((e as CustomEvent).detail));
  return results;
}

describe("A669 refreshed editor recovery", () => {
  it("shows a phone guest in the till language and keeps the saved name on a note edit", async () => {
    setLocale("es-ES");
    const read = view("allergies");
    read.snapshot.guests[0]!.who = "Online 1";
    const el = await mount("allergies", "edit", read);
    const result = confirmations(el);
    const name = t("table.online") + " 1";
    expect(el.shadowRoot!.textContent).toContain(name);
    await click(el, '[data-edit="0"]');
    expect(el.shadowRoot!.querySelector<WtInput>('[name="guest-0-who"]')!.value).toBe(name);
    await fill(el, "guest-0-who", "Online 12");
    expect(el.shadowRoot!.querySelector<WtInput>('[name="guest-0-who"]')!.value).toBe("Online 12");
    await fill(el, "guest-0-who", name + "x");
    await fill(el, "guest-0-who", name);
    await fill(el, "guest-0-note", "Separate pan");
    await saveGuest(el);
    expect(result[0]!.patch.party!.guests[0]!.who).toBe("Online 1");
  });

  it("keeps local note, allergen and deletion edits beside a remotely renamed guest", async () => {
    const el = await mount("allergies", "edit");
    const result = confirmations(el);
    await click(el, '[data-delete="1"]');
    await clickGuestDeletion(el, "confirm");
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-note", "Local kitchen instruction");
    await click(el, '[data-guest="0"] [data-code="milk"]');
    await click(el, '[data-guest="0"] [data-code="eggs"]');
    const latest = view("allergies");
    latest.snapshot.revision = 8;
    latest.snapshot.guests[0]!.who = "Name corrected elsewhere";
    latest.snapshot.guests[0]!.note = "Remote instruction";
    latest.snapshot.guests[0]!.allergens = { fish: {} };
    el.reviewLatest("opening-a", latest);
    await el.updateComplete;
    await saveGuest(el);
    expect(result).toEqual([
      {
        scopeKey: "opening-a",
        expectedPartyRevision: 8,
        patch: {
          party: {
            answer: "allergies",
            guests: [
              {
                id: "guest-a",
                who: "Name corrected elsewhere",
                note: "Local kitchen instruction",
                allergens: { gluten: { kinds: ["wheat"] }, eggs: {} },
              },
            ],
          },
          ticks: [],
        },
      },
    ]);
  });

  it("does not recreate an unchanged guest deleted by another waiter", async () => {
    const el = await mount("allergies", "edit");
    const result = confirmations(el);
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-who", "Local correction");
    const latest = view("allergies");
    latest.snapshot.revision = 8;
    latest.snapshot.guests.splice(1, 1);
    el.reviewLatest("opening-a", latest);
    await el.updateComplete;
    await saveGuest(el);
    expect(result[0]!.patch.party!.guests).toEqual([
      {
        id: "guest-a",
        who: "Local correction",
        note: "Severe",
        allergens: { gluten: { kinds: ["wheat"] }, milk: {} },
      },
    ]);
  });

  it.each(["code", "kind"] as const)(
    "clears a guest's allergen refusal when its %s choice changes",
    async (choice) => {
      const el = await mount("allergies", "edit");
      await click(el, '[data-edit="0"]');
      el.fieldRefusal = {
        guestIndex: 0,
        field: "allergens",
        message: "Review the avoided ingredients",
      };
      await el.updateComplete;
      const selector = choice === "code" ? '[data-code="milk"]' : '[data-kind="wheat"]';
      await click(el, `[data-guest="0"] ${selector}`);
      expect(el.fieldRefusal).toBeNull();
      if (choice === "kind") {
        expect(el.shadowRoot!.querySelector(`[data-guest="0"] ${selector}`)!).toHaveAttribute(
          "aria-pressed",
          "false",
        );
        await click(el, `[data-guest="0"] ${selector}`);
      }
      await fill(el, "guest-0-who", "Confirmed guest");
      const result = confirmations(el);
      await saveGuest(el);
      expect(result[0]!.patch.party!.guests[0]!.allergens).toEqual(
        choice === "code"
          ? { gluten: { kinds: ["wheat"] } }
          : { gluten: { kinds: ["wheat"] }, milk: {} },
      );
    },
  );

  it("returns from dish ticking without losing guest edits or assignments", async () => {
    const el = await mount();
    await click(el, "[data-allergies]");
    await fill(el, "guest-0-who", "May");
    await click(el, '[data-code="milk"]');
    await click(el, "[data-primary]");
    await click(el, '[data-tick="0:0"]');
    await headingBack(el);
    expect(el.shadowRoot!.querySelector("wt-input")?.value).toBe("May");
    await click(el, "[data-primary]");
    expect(el.shadowRoot!.querySelector<WtChoiceTile>('[data-tick="0:0"]')!.selected).toBe(true);
  });

  it("goes back to the saved guest form from the first dish page of a later send", async () => {
    const el = await mount("allergies");
    const result = confirmations(el);
    await click(el, '[data-tick="0:1"]');

    await expect.element(page.getByRole("button", { name: "Back", exact: true })).toBeVisible();
    await headingBack(el);
    expect(el.shadowRoot!.querySelector<WtInput>("wt-input")?.value).toBe("Blue shirt");
    await click(el, "[data-primary]");

    expect(el.shadowRoot!.querySelector<WtChoiceTile>('[data-tick="0:1"]')?.selected).toBe(true);
    expect(result).toHaveLength(0);
  });

  it("closes a guest's deletion with the on-save line as a plain note", async () => {
    const el = await mount("allergies", "edit");
    await click(el, '[data-delete="0"]');
    const confirm = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    await confirm.updateComplete;
    expect(confirm.shadowRoot!.querySelector("[data-note]")?.textContent).toBe(
      t("allergy.delete_on_save"),
    );
    expect(confirm.shadowRoot!.querySelector("[data-irreversible]")).toBeNull();
  });

  it("Escape dismisses only deletion confirmation and retains the guest and their dish", async () => {
    const el = await mount("allergies", "edit");
    await click(el, '[data-delete="0"]');
    const confirm = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    await confirm.updateComplete;
    const closed = new Promise<void>((resolve) =>
      confirm.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-delete-dialog")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-step-sheet")!.open).toBe(true);
    expect(el.shadowRoot!.querySelector('[data-delete="0"]')).not.toBeNull();
    await click(el, '[data-edit="0"]');
    await click(el, "[data-primary]");
    expect(el.shadowRoot!.querySelector<WtChoiceTile>('[data-tick="0:0"]')!.selected).toBe(true);
  });

  it("retries an uncertain No allergies answer without changing its patch", async () => {
    const el = await mount();
    const result = confirmations(el);
    await click(el, "[data-none]");
    el.retryOnly = true;
    el.refusal = "The answer has not arrived";
    await el.updateComplete;
    await click(el, "[data-none]");
    expect(result).toHaveLength(2);
    expect(result[1]).toEqual(result[0]);
  });

  it("keeps an uncertain allergy send on the page that can retry it", async () => {
    const el = await mount();
    const result = confirmations(el);
    await click(el, "[data-allergies]");
    await fill(el, "guest-0-who", "May");
    await click(el, '[data-code="fish"]');
    await click(el, "[data-primary]");
    await click(el, '[data-tick="0:0"]');
    await click(el, "[data-primary]");
    el.retryOnly = true;
    await el.updateComplete;
    const sheet = el.shadowRoot!.querySelector("wt-step-sheet")!;
    await sheet.updateComplete;
    expect(sheet.shadowRoot!.querySelector<WtButton>(".heading-back")?.disabled).toBe(true);
    await click(el, "[data-primary]");
    expect(result).toHaveLength(2);
    expect(result[1]).toEqual(result[0]);
  });

  it("keeps Save quiet when a guest is opened without any dishes or edits", async () => {
    const read = view("allergies");
    read.dishes = [];
    const el = await mount("allergies", "edit", read);
    await click(el, '[data-edit="0"]');
    const save = el.shadowRoot!.querySelector<WtButton>("[data-primary]")!;
    expect(save.textContent).toContain("Save");
    expect(save.disabled).toBe(true);
  });

  it.each([
    [390, 844],
    [740, 360],
  ] as const)(
    "at %i×%i draws a refusal as the red line under both answers and above Cancel",
    async (width, height) => {
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount();
      el.refusal = "The answer has not arrived";
      await el.updateComplete;
      await expect.poll(() => shownLine(el)).not.toBeNull();
      const line = shownLine(el)!;
      expect(line.getAttribute("role")).toBe("alert");
      expect(line.textContent!.trim()).toBe("The answer has not arrived");
      for (const answer of ["[data-none]", "[data-allergies]"])
        expect(
          line.getBoundingClientRect().top -
            el.shadowRoot!.querySelector(answer)!.getBoundingClientRect().bottom,
          answer,
        ).toBeGreaterThanOrEqual(0);
      expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        el.shadowRoot!.querySelector("[data-cancel]")!.getBoundingClientRect().top,
      );
    },
  );

  it("keeps a long refusal under the heading on a small screen at the largest text", async () => {
    await pageAt(320, 568, 130);
    onTestFinished(resetPage);
    setLocale("es-ES");
    const el = await mount("allergies");
    await click(el, "[data-primary]");
    el.refusal = codeMessage("handover.stepping_down");
    await el.updateComplete;
    const sheet = el.shadowRoot!.querySelector("wt-step-sheet")!;
    await expect.poll(() => shownLine(el)).not.toBeNull();
    const line = shownLine(el)!;
    expect(line.textContent!.trim()).toBe(codeMessage("handover.stepping_down"));
    expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      sheet.shadowRoot!.querySelector('[part="heading"]')!.getBoundingClientRect().bottom,
    );
  });

  it("ignores a refreshed view from another dialog opening", async () => {
    const el = await mount("allergies", "edit");
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-who", "My pending edit");
    const latest = view("allergies");
    latest.snapshot.revision = 99;
    latest.snapshot.guests = [];
    el.reviewLatest("an-old-opening", latest);
    await el.updateComplete;
    const result = confirmations(el);
    await saveGuest(el);
    expect(result[0]!.expectedPartyRevision).toBe(7);
    expect(result[0]!.patch.party!.guests[0]!.who).toBe("My pending edit");
  });
});

describe("A669 allergy dialog", () => {
  it("returns to the first guest's dishes from the second guest", async () => {
    const el = await mount("allergies");
    await click(el, "[data-primary]");
    expect(el.shadowRoot!.querySelector('[data-tick="1:1"]')).not.toBeNull();
    await headingBack(el);
    expect(el.shadowRoot!.querySelector('[data-tick="0:0"]')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('[data-tick="1:1"]')).toBeNull();
  });

  it("restores the entered guest after going back to the allergy question", async () => {
    const el = await mount();
    await click(el, "[data-allergies]");
    await fill(el, "guest-0-who", "Red hat");
    await click(el, '[data-code="milk"]');
    await headingBack(el);
    await click(el, "[data-allergies]");
    expect(el.shadowRoot!.querySelector<WtInput>('[name="guest-0-who"]')!.value).toBe("Red hat");
    expect(el.shadowRoot!.querySelector('[data-code="milk"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(el.shadowRoot!.querySelector('[data-guest="1"]')).toBeNull();
  });

  it("cancels the Counter check without submitting an allergy answer", async () => {
    const { el } = await mountWidget<TillPartyAllergyDialog>("till-party-allergy-dialog", {
      mode: "check",
      scopeKey: "counter",
      view: { partyId: null, snapshot: null, dishes: [] },
    });
    const results = confirmations(el);
    const cancelled = vi.fn();
    const outerClose = vi.fn();
    el.addEventListener("wt-close", outerClose);
    el.addEventListener("allergy-cancel", cancelled);
    await click(el, "[data-cancel]");
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
    expect(outerClose).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
    expect(results).toEqual([]);
  });

  it("opens Add allergies from the Counter check directly and returns a fresh dish assignment", async () => {
    const line = { kind: "submitted", groupIndex: 0, lineIndex: 1 } as const;
    const { el } = await mountWidget<TillPartyAllergyDialog>("till-party-allergy-dialog", {
      mode: "check",
      scopeKey: "counter",
      view: { partyId: null, snapshot: null, dishes: [{ ...view().dishes[0]!, line }] },
    });
    const results = confirmations(el);
    await fill(el, "guest-0-who", "Red hat");
    await click(el, '[data-guest="0"] [data-code="eggs"]');
    await click(el, "[data-primary]");
    expect(results).toHaveLength(0);
    expect(el.shadowRoot!.querySelector("[data-primary]")!.textContent).toContain("Continue");
    await click(el, '[data-tick="0:0"]');
    await click(el, "[data-primary]");
    expect(el.shadowRoot!.querySelector("[data-primary]")!.textContent).toContain(
      "Continue anyway",
    );
    await click(el, "[data-primary]");
    expect(results).toEqual([
      {
        scopeKey: "counter",
        expectedPartyRevision: null,
        patch: {
          party: {
            answer: "allergies",
            guests: [{ who: "Red hat", allergens: { eggs: {} }, note: null }],
          },
          ticks: [{ line, guestIndex: 0, acceptedClashes: { eggs: {} } }],
        },
      },
    ]);
  });

  it("asks before sending and returns an explicit No allergies without mutating the view", async () => {
    const el = await mount();
    const results = confirmations(el);
    expect(el.shadowRoot!.querySelector("wt-step-sheet")!.heading).toBe(
      "Any allergies at this table?",
    );
    await click(el, "[data-none]");
    expect(results).toEqual([
      {
        scopeKey: "opening-a",
        expectedPartyRevision: 7,
        patch: { party: { answer: "none", guests: [] }, ticks: [] },
      },
    ]);
    expect(el.view.snapshot!.answer).toBeNull();
  });
  it("validates Who and allergens, requires cereal/nut kinds and sends multiple guests", async () => {
    await pageAt(480, 844);
    onTestFinished(resetPage);
    const el = await mount();
    const results = confirmations(el);
    await click(el, "[data-allergies]");
    const guest = el.shadowRoot!.querySelector('[data-guest="0"]')!;
    const allergenError = () => guest.querySelector("#guest-0-error");
    await click(el, "[data-primary]");
    expect(
      el
        .shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]')!
        .getAttribute("required"),
    ).not.toBeNull();
    expect((el.shadowRoot!.querySelector("[data-primary]") as HTMLButtonElement).disabled).toBe(
      true,
    );
    const who = guest.querySelector("wt-input")!;
    expect(who.error).toBe(EMPTY_REQUIRED);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(who);
    const danger = tokenColour(el.shadowRoot!, "--wt-color-danger");
    const legend = guest.querySelector("legend")!;
    expect(getComputedStyle(legend).color).toBe(danger);
    expect(allergenError()).toBeNull();
    await fill(el, "guest-0-who", "  Seat 4  ");
    const gluten = guest.querySelector('[data-code="gluten"]')!;
    expect(gluten.tagName).toBe("BUTTON");
    expect(legend.textContent?.trim()).toBe("Allergic to*");
    expect(getComputedStyle(legend.querySelector(".required")!).color).toBe(danger);
    expect(gluten).toHaveAttribute("aria-pressed", "false");
    await click(el, '[data-guest="0"] [data-code="gluten"]');
    expect(gluten).toHaveAttribute("aria-pressed", "true");
    expect(gluten.lastElementChild).toHaveClass("toggle-pill-tick");
    const kinds = el.shadowRoot!.querySelector(".allergen-kinds")!;
    expect(kinds.previousElementSibling).toHaveAttribute("data-code", "crustaceans");
    const kindWidth = kinds.getBoundingClientRect().width;
    expect(kindWidth).toBeGreaterThan(0);
    expect(kindWidth).toBe(kinds.parentElement!.getBoundingClientRect().width);
    expect(allergenError()).toBeNull();
    expect(getComputedStyle(legend).color).not.toBe(danger);
    for (const kind of kinds.querySelectorAll("button"))
      expect(getComputedStyle(kind).borderColor).toBe(danger);
    expect((el.shadowRoot!.querySelector("[data-primary]") as HTMLButtonElement).disabled).toBe(
      true,
    );
    await click(el, '[data-guest="0"] [data-kind="wheat"]');
    expect(getComputedStyle(kinds.querySelector("button")!).borderColor).not.toBe(danger);
    await fill(el, "guest-0-note", "Avoid cross contact");
    await click(el, "[data-add]");
    await fill(el, "guest-1-who", "Red hat");
    await click(el, '[data-guest="1"] [data-code="nuts"]');
    await click(el, '[data-guest="1"] [data-kind="almonds"]');
    await click(el, "[data-primary]");
    await click(el, '[data-tick="0:0"]');
    await click(el, "[data-primary]");
    await click(el, "[data-primary]");
    await click(el, "[data-primary]");
    expect(results[0]!.patch).toEqual({
      party: {
        answer: "allergies",
        guests: [
          {
            who: "Seat 4",
            allergens: { gluten: { kinds: ["wheat"] } },
            note: "Avoid cross contact",
          },
          { who: "Red hat", allergens: { nuts: { kinds: ["almonds"] } }, note: null },
        ],
      },
      ticks: [
        {
          line: { kind: "draft", id: "new" },
          guestIndex: 0,
          acceptedClashes: { gluten: { kinds: ["rye"] } },
        },
      ],
    });
  });
  it.each([
    [480, 100, "en", 2],
    [480, 100, "es", 2],
    [390, 100, "en", 2],
    [390, 100, "es", 2],
    [360, 100, "en", null],
    [360, 100, "es", null],
    [320, 130, "en", 1],
    [320, 130, "es", 1],
  ] as const)(
    "keeps allergen words and marks inside their pills at %i px, %i percent text, %s",
    async (width, scale, locale, columns) => {
      if (width === 390) await usePhoneFont();
      await pageAt(width, 844, scale);
      onTestFinished(resetPage);
      setLocale(locale);
      const el = await mount();
      await click(el, "[data-allergies]");
      const sheet = el.shadowRoot!.querySelector("wt-step-sheet");
      expect(sheet?.open).toBe(true);
      const grid = el.shadowRoot!.querySelector(".allergen-grid")!;
      const columnCount = () => getComputedStyle(grid).gridTemplateColumns.split(" ").length;
      await measured();
      const measure = el.shadowRoot!.querySelector(".allergen-measure")!.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(grid).columnGap);
      const expectedColumns = columns ?? (grid.clientWidth >= 2 * measure.width + gap ? 2 : 1);
      await expect.poll(columnCount).toBe(expectedColumns);
      const guest = grid.closest(".guest")!;
      const field = guest.querySelector("wt-input")!.getBoundingClientRect();
      const note = guest.querySelector("wt-textarea")!.getBoundingClientRect();
      const buttons = grid.getBoundingClientRect();
      const dialog = sheet!.shadowRoot!.querySelector('[part="sheet"]')!;
      expect(guest.getBoundingClientRect().left - dialog.getBoundingClientRect().left).toBeCloseTo(
        25,
      );
      expect(buttons.left).toBeCloseTo(field.left);
      expect(buttons.right).toBeCloseTo(field.right);
      expect(buttons.left).toBeCloseTo(note.left);
      expect(buttons.right).toBeCloseTo(note.right);
      const layoutProblems: string[] = [];
      const checkPills = () => {
        for (const button of grid.querySelectorAll("button")) {
          const label = [...button.querySelector("span")!.childNodes].find(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
          )!;
          const box = button.getBoundingClientRect();
          if (button.hasAttribute("data-code")) {
            for (const mark of button.querySelectorAll("wt-icon, .toggle-pill-tick")) {
              const { top, bottom } = mark.getBoundingClientRect();
              const path = (mark.shadowRoot ?? mark).querySelector("path")!;
              const matrix = path.getScreenCTM()!;
              const style = getComputedStyle(path);
              const stroke =
                style.stroke === "none" ? 0 : (parseFloat(style.strokeWidth) * matrix.a) / 2;
              const radius = Math.min(box.width, box.height) / 2;
              const length = path.getTotalLength();
              let clearance = Infinity;
              for (let i = 0; i <= 100; i++) {
                const { x, y } = path.getPointAtLength((length * i) / 100).matrixTransform(matrix);
                const endX = Math.max(box.left + radius, Math.min(box.right - radius, x));
                const endY = Math.max(box.top + radius, Math.min(box.bottom - radius, y));
                clearance = Math.min(clearance, radius - Math.hypot(x - endX, y - endY) - stroke);
              }
              if (clearance < 8) {
                layoutProblems.push(
                  `${button.getAttribute("data-code")}: ${mark.localName} is ${clearance.toFixed(1)} px from the rounded edge`,
                );
              }
              if (
                mark.matches(".toggle-pill-tick") &&
                (box.right - path.getBoundingClientRect().right - stroke < 15 ||
                  Math.abs((top + bottom) / 2 - (box.top + box.bottom) / 2) > 1)
              ) {
                layoutProblems.push(
                  `${button.getAttribute("data-code")}: tick is not centred at the end`,
                );
              }
            }
          }
          for (const word of label.textContent!.matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(label, word.index);
            range.setEnd(label, word.index + word[0].length);
            const rects = range.getClientRects();
            if (word.index === 0 && button.hasAttribute("data-code")) {
              const icon = button.querySelector("wt-icon")!.getBoundingClientRect();
              const firstWord = rects[0]!;
              if (firstWord.left < icon.right || firstWord.left - icon.right > 8) {
                layoutProblems.push(`${word[0]} does not start beside its icon`);
              }
            }
            if (rects.length !== 1 || rects[0]!.right > box.right || rects[0]!.left < box.left) {
              layoutProblems.push(
                `${button.getAttribute("aria-pressed")}: ${word[0]} (${rects[0]?.width}px in ${box.width}px)`,
              );
            }
          }
        }
      };
      checkPills();
      for (const button of [...grid.querySelectorAll<HTMLElement>("[data-code]")]) {
        button.click();
        await el.updateComplete;
      }
      await click(el, '[data-kind="macadamia"]');
      await click(el, '[data-kind="wheat"]');
      expect(columnCount()).toBe(expectedColumns);
      const gluten = grid.querySelector('[data-code="gluten"]')!;
      const afterGluten = expectedColumns === 1 ? gluten : gluten.nextElementSibling!;
      expect(afterGluten.nextElementSibling).toHaveClass("allergen-kinds");
      checkPills();
      expect(layoutProblems).toEqual([]);
    },
  );
  it("offers only new whole lines, shows extra nutrition separately and explains clashes by code", async () => {
    const el = await mount("allergies");
    const results = confirmations(el);
    expect(el.shadowRoot!.textContent).not.toContain("Roast");
    expect(el.shadowRoot!.textContent).toContain("Egg sauce");
    expect(el.shadowRoot!.textContent).toContain("Mystery garnish");
    expect(el.shadowRoot!.querySelectorAll("[data-extra] input")).toHaveLength(0);
    const facts = el.shadowRoot!.querySelector('[data-extra="0:0"]')!.querySelector("wt-icon")!;
    expect(facts).toBeVisible();
    await facts.updateComplete;
    expect(facts.name).toBe("allergen-eggs");
    expect(el.shadowRoot!.querySelector('[data-extra="0:1"]')!.textContent).toContain(
      "Not reviewed",
    );
    expect(
      el.shadowRoot!.querySelector('[data-dish="0"] wt-icon')!.getAttribute("aria-label"),
    ).toContain("Rye");
    await click(el, '[data-tick="0:0"]');
    expect(el.shadowRoot!.querySelector<WtChoiceTile>('[data-tick="0:0"]')!.selected).toBe(false);
    await click(el, "[data-primary]");
    await click(el, '[data-tick="1:0"]');
    expect(el.shadowRoot!.querySelector<WtChoiceTile>('[data-tick="1:0"]')!.selected).toBe(true);
    await click(el, "[data-primary]");
    expect(el.shadowRoot!.querySelector("[data-clash]")!.textContent).toContain("For Blue shirt");
    expect(el.shadowRoot!.querySelector("[data-primary]")!.textContent).toContain("Send anyway");
    await click(el, "[data-primary]");
    expect(results[0]!.patch.ticks).toEqual([
      { line: { kind: "draft", id: "new" }, guestIndex: 1, acceptedClashes: { eggs: {} } },
    ]);
    expect(results[0]!.patch.party).toBeUndefined();
  });
  it("lists all bills and drafts in Edit, and does not enable an unchanged Save", async () => {
    const el = await mount("allergies", "edit");
    expect(el.shadowRoot!.querySelector<WtButton>("[data-primary]")!.disabled).toBe(true);
    await click(el, '[data-edit="0"]');
    await click(el, "[data-primary]");
    expect(el.shadowRoot!.querySelector<WtChoiceTile>('[data-dish="1"]')!.label).toContain("Roast");
    expect(el.shadowRoot!.querySelectorAll("[data-dish]")).toHaveLength(3);
    const sentAt = new Date("2026-10-19T13:24:00Z");
    const twoDigits = (n: number) => String(n).padStart(2, "0");
    expect(el.shadowRoot!.querySelector("[data-sent]")!.textContent).toBe(
      `Sent ${twoDigits(sentAt.getHours())}:${twoDigits(sentAt.getMinutes())}`,
    );
    const save = el.shadowRoot!.querySelector("[data-primary]") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(save.getAttribute("variant")).toBe("secondary");
    await headingBack(el);
    await fill(el, "guest-0-who", "Seat 5");
    await click(el, "[data-primary]");
    expect(el.shadowRoot!.querySelector<WtButton>("[data-primary]")!.disabled).toBe(false);
  });
  it("keeps an unticked guest until Delete is confirmed and saves the removal with Save", async () => {
    const el = await mount("allergies", "edit");
    const result = confirmations(el);
    await click(el, '[data-delete="1"]');
    expect(el.shadowRoot!.textContent).toContain("Blue shirt");
    const confirm = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    await confirm.updateComplete;
    expect(confirm.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Delete Blue shirt?");
    const question = page.getByRole("dialog", { name: "Delete Blue shirt?" });
    await expect.element(question).toBeVisible();
    const timing = page.getByText("This guest will be deleted when you press Save.");
    await expect.element(timing).toBeVisible();
    await expect.element(page.getByText("This guest has no dishes assigned.")).toBeVisible();
    await clickGuestDeletion(el, "cancel");
    await expect.element(question).not.toBeInTheDocument();
    expect(el.shadowRoot!.textContent).toContain("Blue shirt");
    await click(el, '[data-delete="1"]');
    await clickGuestDeletion(el, "confirm");
    expect(el.shadowRoot!.textContent).not.toContain("Blue shirt");
    expect(result).toHaveLength(0);
    await click(el, "[data-primary]");
    expect(result[0]!.patch.party!.guests.map(({ id }) => id)).toEqual(["guest-a"]);
    expect(result[0]!.patch.ticks).toEqual([]);
  });
  it("explains when a guest with assigned dishes will be removed while sending an order", async () => {
    const el = await mount();
    const result = confirmations(el);
    await click(el, "[data-allergies]");
    await fill(el, "guest-0-who", "May");
    await click(el, '[data-code="milk"]');
    await click(el, "[data-add]");
    await fill(el, "guest-1-who", "Second guest");
    await click(el, '[data-code="fish"]');
    await click(el, "[data-primary]");
    await click(el, '[data-tick="0:0"]');
    await headingBack(el);
    await headingBack(el);
    await measured();
    const remove = el.shadowRoot!.querySelector('[data-delete="0"]')!.getBoundingClientRect();
    const note = el.shadowRoot!.querySelector("wt-textarea")!.getBoundingClientRect();
    expect(remove.left).toBeCloseTo(note.left);
    expect(remove.width).toBeLessThan(note.width / 2);
    expect(remove.top - note.bottom).toBeGreaterThanOrEqual(8);
    await click(el, '[data-delete="0"]');
    await expect.element(page.getByText("This clears the guest’s dish assignments.")).toBeVisible();
    await expect
      .element(page.getByText("This guest will be deleted when you send the order."))
      .toBeVisible();
    await clickGuestDeletion(el, "confirm");
    expect(result).toHaveLength(0);
    await click(el, "[data-primary]");
    await click(el, "[data-primary]");
    expect(result[0]!.patch.party!.guests.map(({ who }) => who)).toEqual(["Second guest"]);
    expect(result[0]!.patch.ticks).toEqual([]);
  });
  it("confirms deletion with ticks, preserves Cancel and leaves Allergies after the last deletion", async () => {
    const el = await mount("allergies", "edit");
    const results = confirmations(el);
    await click(el, '[data-delete="0"]');
    await expect
      .element(page.getByText("This guest will be deleted when you press Save."))
      .toBeVisible();
    await clickGuestDeletion(el, "cancel");
    expect(el.shadowRoot!.textContent).toContain("Seat 3");
    await click(el, '[data-delete="0"]');
    await clickGuestDeletion(el, "confirm");
    await click(el, '[data-delete="0"]');
    await clickGuestDeletion(el, "confirm");
    await click(el, "[data-primary]");
    expect(results[0]!.patch).toEqual({
      party: { answer: "allergies", guests: [] },
      ticks: [{ line: { kind: "draft", id: "new" }, guestIndex: null }],
    });
  });
  it("confirms No allergies before clearing every guest and tick", async () => {
    const el = await mount("allergies", "edit");
    const results = confirmations(el);
    await click(el, "[data-none]");
    expect((el.shadowRoot!.querySelector("[data-primary]") as HTMLButtonElement).disabled).toBe(
      true,
    );
    await click(el, "[data-confirm-cancel]");
    expect(el.shadowRoot!.textContent).toContain("Blue shirt");
    await click(el, "[data-none]");
    await click(el, "[data-confirm-delete]");
    expect(el.shadowRoot!.querySelector(".empty-read-message")?.textContent).toBe(
      t("allergy.empty"),
    );
    await click(el, "[data-primary]");
    expect(results[0]!.patch).toEqual({
      party: { answer: "none", guests: [] },
      ticks: [{ line: { kind: "draft", id: "new" }, guestIndex: null }],
    });
  });
  it("retains failed input for retry and commits only the confirmed opening", async () => {
    const el = await mount("allergies", "edit");
    const results = confirmations(el);
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-who", "Changed");
    await saveGuest(el);
    el.busy = true;
    await el.updateComplete;
    const bar = el.shadowRoot!.querySelector("wt-step-sheet")!;
    await bar.updateComplete;
    const back = bar.shadowRoot!.querySelector<WtButton>(".back")!;
    await back.updateComplete;
    expect(back.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    el.busy = false;
    el.refusal = "Connection lost";
    await el.updateComplete;
    await expect.poll(() => shownLine(el)?.textContent?.trim()).toBe("Connection lost");
    expect((el.shadowRoot!.querySelector("[data-primary]") as HTMLButtonElement).disabled).toBe(
      false,
    );
    await click(el, "[data-primary]");
    expect(results).toHaveLength(2);
    expect(results[1]).toEqual(results[0]);
    el.commitConfirmed("different-opening");
    await el.updateComplete;
    expect((el.shadowRoot!.querySelector("[data-primary]") as HTMLButtonElement).disabled).toBe(
      false,
    );
    el.commitConfirmed("opening-a");
    await el.updateComplete;
    expect((el.shadowRoot!.querySelector("[data-primary]") as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
  it("does not silently replace dirty input with a newer read", async () => {
    const el = await mount("allergies", "edit");
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-who", "My edit");
    const next = view("allergies");
    next.snapshot.revision = 8;
    el.view = next;
    await el.updateComplete;
    expect(
      el.shadowRoot!.querySelector<HTMLInputElement>('wt-input[name="guest-0-who"]')!.value,
    ).toBe("My edit");
    const results = confirmations(el);
    await saveGuest(el);
    expect(results[0]!.expectedPartyRevision).toBe(7);
  });
  it("shows a newer read in place when nothing was edited, and sends under its revision", async () => {
    const el = await mount("allergies", "edit");
    const next = view("allergies");
    next.snapshot.revision = 8;
    next.snapshot.guests[1]!.who = "Red scarf";
    el.view = next;
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).toContain("Red scarf");
    expect(el.shadowRoot!.textContent).not.toContain("Blue shirt");
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-who", "Seat 4");
    const results = confirmations(el);
    await saveGuest(el);
    expect(results[0]!.expectedPartyRevision).toBe(8);
  });

  it("Escape dismisses only the No allergies question and keeps every guest", async () => {
    const el = await mount("allergies", "edit");
    const results = confirmations(el);
    await click(el, "[data-none]");
    expect(el.shadowRoot!.querySelector("[data-confirm-delete]")).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-confirm-delete]")).toBeNull(),
    );
    expect(el.shadowRoot!.querySelector("wt-step-sheet")!.open).toBe(true);
    expect(el.shadowRoot!.textContent).toContain("Seat 3");
    expect(el.shadowRoot!.textContent).toContain("Blue shirt");
    expect(results).toEqual([]);
  });

  it("returns no revision for a preview of a free table", async () => {
    const el = await mount();
    const results = confirmations(el);
    el.view = { billId: "counter", tableId: "table-a", partyId: null, snapshot: null, dishes: [] };
    await el.updateComplete;
    await click(el, "[data-none]");
    expect(results[0]!.expectedPartyRevision).toBeNull();
  });
  it("opens the allergy overview without selecting Edit and keeps Edit in the tab order", async () => {
    const el = await mount("allergies", "edit");
    const root = el.shadowRoot!;
    const edit = root.querySelector<WtButton>('wt-button[data-edit="0"]')!;
    await edit.updateComplete;
    const button = edit.shadowRoot!.querySelector("button")!;
    await expect.poll(() => root.activeElement).toBe(root.querySelector(".content"));
    expectButtonEdges(edit);
    expectButtonEdges(root.querySelector("[data-none]")!);
    await userEvent.keyboard("{Tab}");
    expect(root.activeElement).toBe(root.querySelector('[data-delete="0"]'));
    await userEvent.keyboard("{Tab}");
    expect(edit.shadowRoot!.activeElement).toBe(button);
    expect(button.matches(":focus-visible")).toBe(true);
  });
  it("keeps focus while typing a new guest across consecutive native keys", async () => {
    const el = await mount();
    await click(el, "[data-allergies]");
    const field = el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]')!;
    await field.updateComplete;
    (field as HTMLElement).focus();
    await userEvent.keyboard("Alex");
    expect(
      el.shadowRoot!.querySelector<HTMLInputElement>('wt-input[name="guest-0-who"]')!.value,
    ).toBe("Alex");
  });
  it("rejects overlong printable names and notes and clears each error as it is fixed", async () => {
    const el = await mount("allergies", "edit");
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-who", "x".repeat(41));
    await fill(el, "guest-0-note", "n".repeat(2001));
    await click(el, "[data-primary]");
    expect(el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]')!.error).not.toBe(
      "",
    );
    expect(
      el.shadowRoot!.querySelector<WtTextarea>('wt-textarea[name="guest-0-note"]')!.error,
    ).not.toBe("");
    await fill(el, "guest-0-who", "x".repeat(40));
    await fill(el, "guest-0-note", "n".repeat(2000));
    expect(el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]')!.error).toBe("");
    expect(
      el.shadowRoot!.querySelector<WtTextarea>('wt-textarea[name="guest-0-note"]')!.error,
    ).toBe("");
    const results = confirmations(el);
    await saveGuest(el);
    expect(results).toHaveLength(1);
  });

  it("places a request refusal under its guest field without disabling retry", async () => {
    const el = await mount("allergies", "edit");
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-who", "Edited");
    await saveGuest(el);
    el.fieldRefusal = { guestIndex: 0, field: "who", message: "Check this guest" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]')!.error).toBe(
      "Check this guest",
    );
    expect(el.shadowRoot!.querySelector('[slot="footer"] [role="alert"]')).toBeNull();
    expect((el.shadowRoot!.querySelector("[data-primary]") as HTMLButtonElement).disabled).toBe(
      false,
    );
    await fill(el, "guest-0-who", "Fixed guest");
    expect(el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]')!.error).toBe("");
  });
  it("keeps a corrected field clear when its parent repeats the same refusal, but shows a new refusal", async () => {
    const el = await mount("allergies", "edit");
    const refusal = { guestIndex: 0, field: "who" as const, message: "Check this guest" };
    el.fieldRefusal = refusal;
    await el.updateComplete;
    el.requestUpdate();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]')!.error).toBe(
      "Check this guest",
    );
    await fill(el, "guest-0-who", "Corrected guest");
    el.fieldRefusal = refusal;
    await el.updateComplete;
    const who = el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]')!;
    expect(who.value).toBe("Corrected guest");
    expect(who.error).toBe("");
    expect(el.fieldRefusal).toBeNull();
    const nextRefusal = { ...refusal };
    el.fieldRefusal = nextRefusal;
    await el.updateComplete;
    expect(who.error).toBe("Check this guest");
    await fill(el, "guest-0-who", "Another correction");
    el.scopeKey = "opening-b";
    el.fieldRefusal = nextRefusal;
    await el.updateComplete;
    const reopened = el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]');
    expect(reopened).not.toBeNull();
    expect(reopened!.error).toBe("Check this guest");
  });
  it("focuses the first guest on the guest page and Enter advances only a valid form", async () => {
    const el = await mount();
    await click(el, "[data-allergies]");
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const field = el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-0-who"]')!;
    await field.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(field);
    await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), "Seat 1");
    await click(el, '[data-guest="0"] [data-code="milk"]');
    field.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-dish]")).not.toBeNull();
  });
  it.each(["", "nuts"])("focuses the first missing allergy choice for '%s'", async (code) => {
    const el = await mount();
    await click(el, "[data-allergies]");
    await fill(el, "guest-0-who", "Seat 1");
    if (code) await click(el, '[data-code="nuts"]');
    await click(el, "[data-primary]");
    const group = el.shadowRoot!.querySelector(code ? ".allergen-kinds" : ".allergen-fieldset")!;
    expect(group.getAttribute("aria-invalid")).toBe("true");
    const message = el.shadowRoot!.getElementById(group.getAttribute("aria-describedby")!)!;
    expect(message.textContent).toBe(t("form.required"));
    expect(message.checkVisibility()).toBe(false);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(group.querySelector("button"));
  });
  it("focuses the newly added guest without replacing the first guest", async () => {
    const el = await mount();
    await click(el, "[data-allergies]");
    await fill(el, "guest-0-who", "First guest");
    await click(el, '[data-code="milk"]');
    await click(el, "[data-add]");
    const field = el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-1-who"]')!;
    await field.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(field);
    await userEvent.keyboard("Second guest");
    expect(el.shadowRoot!.textContent).toContain("First guest: milk");
    expect(field.value).toBe("Second guest");
  });
  it("reopens a guest field when Send is refused from the ticking page", async () => {
    const el = await mount("allergies");
    await click(el, "[data-primary]");
    el.fieldRefusal = { guestIndex: 1, field: "who", message: "Check this guest" };
    await el.updateComplete;
    const field = el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-1-who"]');
    expect(field).not.toBeNull();
    expect(field!.error).toBe("Check this guest");
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  });
  it("keeps the edited guest's control and assignments when a refreshed review reorders guests", async () => {
    const el = await mount("allergies", "edit");
    const result = confirmations(el);
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-who", "Corrected guest");
    const latest = view("allergies");
    latest.snapshot.revision = 8;
    latest.snapshot.guests.reverse();
    latest.snapshot.guests[0]!.position = 0;
    latest.snapshot.guests[1]!.position = 1;
    latest.snapshot.guests[1]!.note = "New kitchen note";
    el.reviewLatest("opening-a", latest);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-1-who"]')?.value).toBe(
      "Corrected guest",
    );
    expect(
      el.shadowRoot!.querySelector<WtTextarea>('wt-textarea[name="guest-1-note"]')?.value,
    ).toBe("New kitchen note");
    await saveGuest(el);
    expect(result).toEqual([
      {
        scopeKey: "opening-a",
        expectedPartyRevision: 8,
        patch: {
          party: {
            answer: "allergies",
            guests: [
              { id: "guest-b", who: "Blue shirt", allergens: { eggs: {} }, note: null },
              {
                id: "guest-a",
                who: "Corrected guest",
                allergens: { gluten: { kinds: ["wheat"] }, milk: {} },
                note: "New kitchen note",
              },
            ],
          },
          ticks: [],
        },
      },
    ]);
  });
  it("reconciles ticks by guest identity and recreates an edited guest removed elsewhere", async () => {
    const el = await mount("allergies", "edit");
    const result = confirmations(el);
    await click(el, '[data-edit="1"]');
    await click(el, "[data-primary]");
    await click(el, '[data-tick="1:2"]');
    await headingBack(el);
    await headingBack(el);
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-who", "Corrected removed guest");
    const latest = view("allergies");
    latest.snapshot.revision = 8;
    latest.snapshot.guests = [
      { ...latest.snapshot.guests[1]!, position: 0 },
      { id: "guest-c", position: 1, who: "New guest", allergens: { peanuts: {} }, note: null },
    ];
    latest.snapshot.ticks = [
      { guestId: "guest-b", draftLineId: "new", workingLineId: null },
      { guestId: "guest-c", draftLineId: null, workingLineId: "old" },
    ];
    el.reviewLatest("opening-a", latest);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<WtInput>('wt-input[name="guest-2-who"]')?.value).toBe(
      "Corrected removed guest",
    );
    await click(el, "[data-primary]");
    expect(
      [...el.shadowRoot!.querySelectorAll<WtChoiceTile>("[data-tick]")].map((dish) => dish.hint),
    ).toEqual(["Blue shirt's", "New guest's", "Blue shirt's"]);
    await click(el, "[data-primary]");
    expect(result).toEqual([
      {
        scopeKey: "opening-a",
        expectedPartyRevision: 8,
        patch: {
          party: {
            answer: "allergies",
            guests: [
              { id: "guest-b", who: "Blue shirt", allergens: { eggs: {} }, note: null },
              { id: "guest-c", who: "New guest", allergens: { peanuts: {} }, note: null },
              {
                who: "Corrected removed guest",
                allergens: { gluten: { kinds: ["wheat"] }, milk: {} },
                note: "Severe",
              },
            ],
          },
          ticks: [{ line: { kind: "draft", id: "unknown" }, guestIndex: 0 }],
        },
      },
    ]);
  });
  it("keeps a concurrent allergen edit when the local allergen choices only changed key order", async () => {
    const el = await mount("allergies", "edit");
    const result = confirmations(el);
    await click(el, '[data-edit="0"]');
    await fill(el, "guest-0-who", "Corrected guest");
    await click(el, '[data-guest="0"] [data-code="gluten"]');
    await click(el, '[data-guest="0"] [data-code="gluten"]');
    await click(el, '[data-guest="0"] [data-kind="wheat"]');
    const latest = view("allergies");
    latest.snapshot.revision = 8;
    latest.snapshot.guests[0]!.allergens = { peanuts: {} };
    el.reviewLatest("opening-a", latest);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('[data-guest="0"] [data-code="peanuts"]')!).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(el.shadowRoot!.querySelector('[data-guest="0"] [data-code="gluten"]')!).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await saveGuest(el);
    expect(result[0]!.patch.party?.guests[0]).toEqual({
      id: "guest-a",
      who: "Corrected guest",
      allergens: { peanuts: {} },
      note: "Severe",
    });
  });
});

describe("A931 a clash carried by an extra", () => {
  type Dish = PartyAllergyRead["dishes"][number];
  async function mountDish(
    allergens: Dish["allergens"],
    extras: Dish["extras"],
  ): Promise<TillPartyAllergyDialog> {
    const read = view("allergies");
    read.dishes = [{ ...read.dishes[0]!, allergens, extras }];
    const el = await mount("allergies", "send", read);
    await click(el, "[data-primary]");
    await click(el, "[data-primary]");
    return el;
  }
  function clash(el: TillPartyAllergyDialog) {
    return {
      section: el.shadowRoot!.querySelector("[data-clash]") !== null,
      reason: el.shadowRoot!.querySelector("[data-clash] .contains")?.textContent ?? null,
      primary: el.shadowRoot!.querySelector("[data-primary]")!.textContent!.trim(),
    };
  }

  it("warns when only an extra carries an allergen the ticked guest avoids, labelled with the extra's kinds", async () => {
    const el = await mountDish({}, [
      { name: "Toast", quantity: "1.000", allergens: { gluten: { kinds: ["wheat"] } } },
    ]);
    const result = clash(el);
    expect(result.section).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-clash]")!.textContent).toContain("For Seat 3");
    expect(result.reason).toContain("cereals containing gluten (wheat)");
    expect(result.primary).toBe("Send anyway");
    const results = confirmations(el);
    await click(el, "[data-back]");
    expect(results).toHaveLength(0);
    await click(el, "[data-primary]");
    expect(results).toHaveLength(0);
    expect(clash(el)).toMatchObject({ section: true, primary: "Send anyway" });
    await click(el, "[data-primary]");
    expect(results[0]!.patch.ticks).toEqual([
      {
        line: { kind: "draft", id: "new" },
        guestIndex: 0,
        acceptedClashes: { gluten: { kinds: ["wheat"] } },
      },
    ]);
    el.retryOnly = true;
    await el.updateComplete;
    await click(el, "[data-primary]");
    expect(results).toHaveLength(2);
    expect(results[1]).toEqual(results[0]);
  });

  it("warns when the dish itself carries the allergen", async () => {
    const el = await mountDish({ milk: {} }, []);
    const result = clash(el);
    expect(result.section).toBe(true);
    expect(result.reason).toBe("Contains: milk");
    expect(result.primary).toBe("Send anyway");
  });

  it("does not warn when an extra carries only allergens the ticked guest does not avoid", async () => {
    const el = await mountDish({}, [
      { name: "Egg sauce", quantity: "1.000", allergens: { eggs: {} } },
    ]);
    expect(clash(el)).toEqual({ section: false, reason: null, primary: "Send" });
  });

  it("warns on an extra's allergen when the dish itself is not reviewed", async () => {
    const el = await mountDish(null, [
      { name: "Cream", quantity: "1.000", allergens: { milk: {} } },
    ]);
    const result = clash(el);
    expect(result.section).toBe(true);
    expect(result.reason).toBe("Contains: milk");
    expect(result.primary).toBe("Send anyway");
  });

  it("adds nothing for an extra that is not reviewed", async () => {
    const el = await mountDish({}, [{ name: "Garnish", quantity: "1.000", allergens: null }]);
    expect(clash(el)).toEqual({ section: false, reason: null, primary: "Send" });
  });
});

it("keeps the Spanish Counter alert on one line or stacks two full-width actions", async () => {
  await usePhoneFont();
  await pageAt(440, 844);
  onTestFinished(resetPage);
  setLocale("es-ES");
  const read = view("allergies");
  read.dishes = [{ ...read.dishes[0]!, allergens: { milk: {} }, extras: [] }];
  const el = await mount("allergies", "check", read);
  await click(el, "[data-primary]");
  await click(el, "[data-primary]");
  const rect = (selector: string) =>
    el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
  await measured();
  expect.soft(rect("[data-back]").top).toBe(rect("[data-primary]").top);
  expect.soft(rect("[data-back]").left).toBe(rect("[data-clash]").left);
  const required = rect("[data-back]").width + rect("[data-primary]").width + 8;
  await page.viewport(390, 844);
  await measured();
  expect(rect("[data-back]").top === rect("[data-primary]").top).toBe(
    required <= rect("[data-clash]").width,
  );
  expect(rect("[data-back]").left).toBe(rect("[data-clash]").left);
  await page.viewport(360, 844);
  await measured();
  expect(rect("[data-back]").bottom).toBeLessThan(rect("[data-primary]").top);
  for (const selector of ["[data-back]", "[data-primary]"]) {
    expect.soft(rect(selector).width).toBe(rect("[data-clash]").width);
  }
});

it.each(["send", "check"] as const)("%s waits for both table warnings", async (mode) => {
  const read = view("allergies");
  read.snapshot.ticks = [];
  const [pasta, roast, special] = read.dishes;
  read.dishes = [
    {
      ...pasta!,
      allergens: {},
      extras: [{ name: "Custard", quantity: "1.000", allergens: { milk: {}, eggs: {} } }],
    },
    { ...roast!, allergens: { eggs: {} } },
    special!,
  ];
  const el = await mount("allergies", mode, read);
  const result = confirmations(el);
  expect([...el.shadowRoot!.querySelectorAll("wt-choice-tile")].map((tile) => tile.label)).toEqual([
    "Pasta\u00a0×\u00a02",
    "Special",
  ]);

  await click(el, "[data-primary]");
  await click(el, '[data-tick="1:1"]');
  await click(el, "[data-primary]");

  expect(result).toHaveLength(0);
  const clashes = [...el.shadowRoot!.querySelectorAll("[data-clash]")];
  expect(clashes).toHaveLength(1);
  const heading = clashes[0]!.querySelector("header")!.textContent.trim();
  if (mode === "check") expect(heading).toBe("Pasta\u00a0×\u00a02");
  else expect(heading).toContain("For the table");
  expect(clashes[0]!.textContent).toContain("Seat 3: milk");
  expect(clashes[0]!.textContent).toContain("Blue shirt: eggs");

  await click(el, "[data-back]");
  expect(el.shadowRoot!.querySelector<WtChoiceTile>('[data-dish="0"]')?.selected).toBe(false);
  expect(el.shadowRoot!.querySelector<WtChoiceTile>('[data-tick="1:1"]')?.selected).toBe(true);
  await click(el, "[data-primary]");
  await click(el, "[data-primary]");
  expect(result).toHaveLength(1);
  expect(result[0]!.patch.ticks).toEqual([{ line: special!.line, guestIndex: 1 }]);
});

it("keeps another guest's dish assigned and checks only its owner", async () => {
  const read = view("allergies");
  read.dishes = [{ ...read.dishes[0]!, allergens: { eggs: {} }, extras: [] }];
  const el = await mount("allergies", "send", read);
  const result = confirmations(el);

  await click(el, "[data-primary]");
  const dish = el.shadowRoot!.querySelector<WtChoiceTile>('[data-dish="0"]');
  expect(dish?.disabled).toBe(true);
  expect(dish?.hint).toBe("Seat 3's");
  await click(el, "[data-primary]");
  expect(result).toHaveLength(1);
  expect(result[0]!.patch.ticks).toEqual([]);
});

it("shows the clash inline when editing an assignment for a sent dish and still saves", async () => {
  const read = view("allergies");
  const roast = read.dishes[1]!;
  roast.extras = [{ name: "Egg sauce", quantity: "1", allergens: { eggs: {} } }];
  const el = await mount("allergies", "edit", read);
  const result = confirmations(el);

  await click(el, '[data-edit="1"]');
  await click(el, "[data-primary]");
  const tile = el.shadowRoot!.querySelector<WtChoiceTile>('[data-tick="1:1"]')!;
  expect(tile.textContent).not.toContain("Contains:");
  await click(el, '[data-tick="1:1"]');
  expect(tile.textContent).toContain("Contains: eggs");
  await tile.updateComplete;
  const row = tile.getBoundingClientRect();
  const label = tile.shadowRoot!.querySelector('[part="label"]')!.getBoundingClientRect();
  const warning = tile.querySelector(".contains")!;
  expect(label.top - row.top).toBeGreaterThanOrEqual(12);
  expect(row.bottom - warning.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(12);
  expect(parseFloat(getComputedStyle(warning).fontSize)).toBeGreaterThanOrEqual(14);
  await click(el, "[data-primary]");
  expect(result).toHaveLength(1);
  expect(result[0]!.patch.ticks).toEqual([{ line: roast.line, guestIndex: 1 }]);
});

it.each([
  ["en-GB", "0.35", "0.165"],
  ["es-ES", "0,35", "0,165"],
])(
  "writes a weighed dish's and a measured extra's quantity with the %s till's decimal mark",
  async (locale, dish, extra) => {
    setLocale(locale);
    const read = view("allergies");
    const [first] = read.dishes;
    read.dishes = [
      { ...first!, name: "Octopus", quantity: "0.350", unitName: { en: "kg" }, extras: [] },
      {
        ...first!,
        line: { kind: "draft", id: "toast" },
        name: "Toast",
        quantity: "2.000",
        extras: [{ name: "Ham", quantity: "0.330", unitName: { en: "kg" }, allergens: {} }],
      },
    ];
    const el = await mount("allergies", "send", read);
    expect(el.shadowRoot!.querySelector<WtChoiceTile>('[data-dish="0"]')!.label).toBe(
      `Octopus\u00a0${dish}\u00a0kg`,
    );
    expect(el.shadowRoot!.querySelector<WtChoiceTile>('[data-dish="1"]')!.label).toBe(
      "Toast\u00a0×\u00a02",
    );
    expect(el.shadowRoot!.querySelector('[data-extra="1:0"]')!.textContent).toContain(
      `+ Ham\u00a0${extra}\u00a0kg`,
    );
  },
);
