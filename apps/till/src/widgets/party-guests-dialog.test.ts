import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./party-guests-dialog.js";
import {
  countButton,
  countShown,
  countStepper,
  offerCount,
  pressCount,
  stepCountTo,
} from "./count-row.test-helpers.js";
import type { PartyGuestsDetail, TillPartyGuestsDialog } from "./party-guests-dialog.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

async function mountDialog(
  props: Partial<TillPartyGuestsDialog> = {},
): Promise<TillPartyGuestsDialog> {
  const { el } = await mountWidget<TillPartyGuestsDialog>("till-party-guests-dialog", {
    tables: "Table 4, Table 5",
    ...props,
  });
  return el;
}

const field = (el: TillPartyGuestsDialog) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-count-row"]>(
    "wt-count-row[name=guestCount]",
  )!;
const save = (el: TillPartyGuestsDialog) =>
  el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-guests-save]")!;
const bottom = (el: TillPartyGuestsDialog) =>
  el.shadowRoot!.querySelector('[slot="footer"] [role="alert"]')?.textContent ?? "";

async function setCount(el: TillPartyGuestsDialog, value: number | null): Promise<void> {
  await stepCountTo(field(el), value);
  await el.updateComplete;
}
async function offer(el: TillPartyGuestsDialog, value: number): Promise<void> {
  await offerCount(field(el), value);
  await el.updateComplete;
}
async function pressEnter(el: TillPartyGuestsDialog): Promise<void> {
  countButton(field(el), 1).focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
}

function captured(el: TillPartyGuestsDialog) {
  const seen: { counted: PartyGuestsDetail[]; cancelled: number } = { counted: [], cancelled: 0 };
  el.addEventListener("party-guests-confirm", (event) =>
    seen.counted.push((event as CustomEvent<PartyGuestsDetail>).detail),
  );
  el.addEventListener("party-guests-cancel", () => (seen.cancelled += 1));
  return seen;
}

describe("till-party-guests-dialog", () => {
  it.each([
    ["en", "Guests at Table 4, Table 5", "Guests", "Save"],
    ["es", "Comensales en Table 4, Table 5", "Comensales", "Guardar"],
  ])(
    "names the tables in its heading, and its one optional field guestCount, in %s",
    async (locale, heading, label, saveLabel) => {
      const previousLocale = currentLocale();
      try {
        setLocale(locale);
        const el = await mountDialog();

        expect(el.shadowRoot!.querySelector("wt-dialog")!.ariaLabel).toBe(heading);
        expect(field(el).getAttribute("name")).toBe("guestCount");
        expect(field(el).label).toBe(label);
        expect(field(el).required).toBe(false);
        expect(field(el).error).toBe("");
        expect(bottom(el)).toBe("");
        expect(save(el).textContent!.trim()).toBe(saveLabel);
      } finally {
        setLocale(previousLocale);
      }
    },
  );

  it("names its Guests action in the order screen's menu", () => {
    setLocale("en");
    expect(t("table.action_guests")).toBe("Guests");
    setLocale("es");
    expect(t("table.action_guests")).toBe("Comensales");
  });

  it("puts focus on the guests row's + when it opens", async () => {
    const el = await mountDialog({ value: "2" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(el.shadowRoot!.activeElement).toBe(field(el));
    expect(countStepper(field(el)).shadowRoot!.activeElement).toBe(countButton(field(el), 1));
  });

  it("starts from the party's count, and sends the new count as a number", async () => {
    const el = await mountDialog({ value: "2", savedValue: "2" });
    const seen = captured(el);
    expect(countShown(field(el))).toBe("2");

    await setCount(el, 4);
    save(el).click();

    expect(seen.counted).toEqual([{ guestCount: 4 }]);
  });

  it("sends null for a blank field, which clears the count", async () => {
    const el = await mountDialog({ value: "2", savedValue: "2" });
    const seen = captured(el);

    await setCount(el, null);
    save(el).click();

    expect(seen.counted).toEqual([{ guestCount: null }]);
  });

  it("− at 1 clears the count to none, and Save sends null", async () => {
    const el = await mountDialog({ value: "1", savedValue: "1" });
    const seen = captured(el);
    await countStepper(field(el)).updateComplete;
    expect(countButton(field(el), -1).disabled).toBe(false);

    await pressCount(field(el), -1);
    await el.updateComplete;
    expect(countShown(field(el))).toBe("–");
    expect(save(el).disabled).toBe(false);
    save(el).click();

    expect(seen.counted).toEqual([{ guestCount: null }]);
  });

  it("opens empty on a party with no count", async () => {
    const el = await mountDialog();
    await countStepper(field(el)).updateComplete;
    expect(countShown(field(el))).toBe("–");
  });

  it.each([0, 1000, 2.5])(
    "refuses %s beside the field alone without sending it, and works again once fixed",
    async (bad) => {
      const el = await mountDialog({ value: "2", savedValue: "2" });
      const seen = captured(el);

      await offer(el, bad);
      save(el).click();
      await el.updateComplete;

      expect(seen.counted).toEqual([]);
      expect(field(el).error).toBe("Guests must be from 1 to 999");
      expect(bottom(el)).toBe("");
      expect(save(el).disabled).toBe(true);

      // Steps of one from a count that is not whole never land on a whole one.
      await (Number.isInteger(bad) ? setCount(el, 999) : offer(el, 999));

      expect(field(el).error).toBe("");
      expect(bottom(el)).toBe("");
      expect(save(el).disabled).toBe(false);
      save(el).click();
      expect(seen.counted).toEqual([{ guestCount: 999 }]);
    },
  );

  it("refuses a bad count sent with Enter and dispatches nothing", async () => {
    const el = await mountDialog({ value: "2", savedValue: "2" });
    const seen = captured(el);
    await offer(el, 0);

    await pressEnter(el);

    expect(seen.counted).toEqual([]);
    expect(field(el).error).toBe(t("seat.guest_count_invalid"));
  });

  it("shows the server's refusal beside the field, keeping Save available, until the field changes", async () => {
    const el = await mountDialog({
      value: "4",
      savedValue: "2",
      refusal: t("seat.guest_count_invalid"),
    });

    expect(field(el).error).toBe(t("seat.guest_count_invalid"));
    expect(bottom(el)).toBe("");
    expect(save(el).disabled).toBe(false);

    await setCount(el, 5);

    expect(field(el).error).toBe("");
    expect(bottom(el)).toBe("");
  });

  it("saves with Enter from the row's buttons, without stepping", async () => {
    const el = await mountDialog();
    const seen = captured(el);
    await setCount(el, 3);

    await pressEnter(el);

    expect(seen.counted).toEqual([{ guestCount: 3 }]);
    expect(countShown(field(el))).toBe("3");
  });

  it("sends its events across the shadow boundary", async () => {
    const el = await mountDialog();
    const seen: string[] = [];
    const listen = (event: Event) => {
      if (event.bubbles && event.composed) seen.push(event.type);
    };
    document.addEventListener("party-guests-confirm", listen);
    document.addEventListener("party-guests-cancel", listen);
    try {
      await setCount(el, 3);
      save(el).click();
      const closed = new Promise<void>((resolve) =>
        el.addEventListener("party-guests-cancel", () => resolve(), { once: true }),
      );
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await closed;
      await expect.poll(() => seen).toEqual(["party-guests-confirm", "party-guests-cancel"]);
    } finally {
      document.removeEventListener("party-guests-confirm", listen);
      document.removeEventListener("party-guests-cancel", listen);
    }
  });

  it("says in Spanish that the count is out of range", async () => {
    setLocale("es");
    const el = await mountDialog({ value: "2", savedValue: "2" });
    await offer(el, 0);
    save(el).click();
    await el.updateComplete;
    expect(field(el).error).toBe(t("seat.guest_count_invalid"));
  });

  it("starts the guests label at Save's edge and ends the box at Save's end, at 1024 wide", async () => {
    await page.viewport(1024, 768);
    try {
      const el = await mountDialog({ value: "2", savedValue: "2" });
      await field(el).updateComplete;
      const label = field(el).shadowRoot!.querySelector('[part="label"]')!.getBoundingClientRect();
      const box = countStepper(field(el)).getBoundingClientRect();
      const button = save(el).getBoundingClientRect();
      expect(Math.abs(label.left - button.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.right - button.right)).toBeLessThanOrEqual(1);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("reports Back without a count", async () => {
    const el = await mountDialog();
    const seen = captured(el);

    const closed = new Promise<void>((resolve) =>
      el.addEventListener("party-guests-cancel", () => resolve(), { once: true }),
    );
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await closed;

    expect(seen).toEqual({ counted: [], cancelled: 1 });
  });
});
