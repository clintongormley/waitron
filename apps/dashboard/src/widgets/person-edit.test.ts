import { EMPTY_REQUIRED } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { invalidFieldsMessage } from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { SUPPORTED_LOCALES } from "@waitron/shared";
import { useLocale } from "../testing/locale-setup.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { DashboardApi } from "../api/client.js";
import { type PersonSummary } from "../api/staff-api.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { chooseOptions, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale, t } from "../i18n/t.js";
import { PersonEdit } from "./person-edit.js";

useLocale("es-ES");

beforeEach(() => {
  vi.spyOn(DashboardApi.prototype, "getLocales").mockResolvedValue({
    locales: [
      { code: "en-GB", label: "English" },
      { code: "es-ES", label: SUPPORTED_LOCALES[0].label },
    ],
    venueDefault: "en-GB",
    loginDefault: "en-GB",
    venueName: "Venue",
  });
});
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
});

it("retries all three failed reads together for one outage", async () => {
  const down = { code: "connection.failed" };
  const api = new DashboardApi();
  const languages = vi.mocked(DashboardApi.prototype.getLocales).mockRejectedValueOnce(down);
  const jobs = vi.spyOn(api, "listJobRoles").mockRejectedValueOnce(down).mockResolvedValue([]);
  const access = vi.spyOn(api, "listAccessRoles").mockRejectedValueOnce(down).mockResolvedValue([]);
  vi.spyOn(api, "listStaff").mockResolvedValue([person]);
  const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
    open: true,
    person,
    canManageSchedule: true,
    canAdminister: true,
    api,
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelectorAll("[data-first-read-retry]").length).toBe(1);
  expect(root.querySelector('[name="accessRoles"]')!.getAttribute("placeholder")).toBe("");
  root.querySelector<HTMLElement>("[data-stage=unreachable] [data-first-read-retry]")!.click();
  await expect.poll(() => root.querySelector("[data-first-read-failed]")).toBeNull();
  for (const read of [languages, jobs, access]) expect(read).toHaveBeenCalledTimes(2);
});

const person: PersonSummary = {
  personId: "p1",
  displayName: "Ada",
  firstNames: "Ada Augusta",
  lastNames: "Lovelace",
  telephone: "+44 20",
  roleIds: ["manager"],
  status: "active",
  locale: null,
  hasPassword: true,
  hasTotp: false,
  email: "ada@example.com",
};

function change(el: PersonEdit, testId: string, value: string): void {
  el.shadowRoot!.querySelector(`[data-test=${testId}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value } }),
  );
}

async function edited(el: PersonEdit): Promise<void> {
  change(el, "edit-first-names", "Augusta");
  await el.updateComplete;
}

async function bottomOf(el: PersonEdit): Promise<string> {
  const actions = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
    'wt-form-actions[slot="footer"]',
  )!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

const saveOf = (el: PersonEdit): HTMLElement =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!;

async function saveDisabled(el: PersonEdit): Promise<boolean> {
  const button = saveOf(el) as HTMLElement & { updateComplete: Promise<unknown> };
  await button.updateComplete;
  return button.shadowRoot!.querySelector("button")!.disabled;
}

describe("person-edit", () => {
  it.each(["suspended", "pending"] as const)(
    "omits the old %s status on a phone edit",
    async (status) => {
      const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
        canAdminister: true,
        person: { ...person, status },
        open: true,
      });
      expect(el.shadowRoot!.querySelector("[name=status]")).toBeNull();
      change(el, "edit-telephone", "+44 20 7946 0958");
      await el.updateComplete;
      const saved = new Promise<CustomEvent>((resolve) =>
        el.addEventListener("save-person", (event) => resolve(event as CustomEvent), {
          once: true,
        }),
      );
      saveOf(el).click();
      expect((await saved).detail).not.toHaveProperty("status");
    },
  );

  it("keeps status out of the signed-in user’s editor", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      currentPersonId: person.personId,
      open: true,
    });
    expect(el.shadowRoot!.querySelector("[name=status]")).toBeNull();
  });

  it("uses the shared modal with one field per row, the same field-list shape as the profile screen's own edit form", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    const modal = el.shadowRoot!.querySelector("wt-modal");
    expect(modal).not.toBeNull();
    await modal!.updateComplete;
    const rows = [...el.shadowRoot!.querySelector(".fields")!.children] as HTMLElement[];
    expect(rows.length).toBeGreaterThan(0);
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i]!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        rows[i - 1]!.getBoundingClientRect().bottom,
      );
    }
    expect(el.shadowRoot!.querySelector("hr")).toBeNull();
  });

  it("presents one populated form and emits the full edit through one Save", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-first-names", "Ada Augusta Byron");
    change(el, "edit-telephone", "+44 20 7946 0958");
    await el.updateComplete;
    const saved = new Promise<CustomEvent>((resolve) =>
      el.addEventListener("save-person", (event) => resolve(event as CustomEvent), { once: true }),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    expect((await saved).detail).toEqual({
      displayName: "Ada",
      firstNames: "Ada Augusta Byron",
      lastNames: "Lovelace",
      telephone: "+44 20 7946 0958",
      email: "ada@example.com",
      locale: null,
    });
  });

  it("regenerates the display name from the names, keeps a customised one, and resumes once cleared", async () => {
    // A person whose display name still equals first+last, so editing a name regenerates it.
    const generated: PersonSummary = {
      ...person,
      displayName: "Ada Lovelace",
      firstNames: "Ada",
      lastNames: "Lovelace",
    };
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person: generated,
      open: true,
    });
    const displayValue = (): string =>
      el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
        "[data-test=edit-display-name]",
      )!.value;
    change(el, "edit-last-names", "Byron");
    await el.updateComplete;
    expect(displayValue()).toBe("Ada Byron");
    // Customise it: a later name change must leave the customised value alone.
    change(el, "edit-display-name", "Chef Ada");
    change(el, "edit-first-names", "Augusta");
    await el.updateComplete;
    expect(displayValue()).toBe("Chef Ada");
    // Clear it: generation resumes.
    change(el, "edit-display-name", "");
    change(el, "edit-last-names", "Lovelace");
    await el.updateComplete;
    expect(displayValue()).toBe("Augusta Lovelace");
  });

  it.each(["12345", "512 345 678"])("blocks telephone %s and allows clearing it", async (phone) => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    el.venueCountry = "ES";
    change(el, "edit-telephone", phone);
    let saved = false;
    el.addEventListener("save-person", () => {
      saved = true;
    });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await el.updateComplete;
    expect(saved).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-test=edit-telephone]")!.getAttribute("error")).toBe(
      codeMessage("person.telephone_invalid"),
    );

    change(el, "edit-telephone", ""); // blank is allowed — telephone is optional
    const savedEvent = await new Promise<CustomEvent>((resolve) => {
      el.addEventListener("save-person", (event) => resolve(event as CustomEvent), { once: true });
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    });
    expect(savedEvent.detail.telephone).toBeNull();
  });

  it("edits staff details with an unchanged old telephone", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      person: { ...person, telephone: "12345" },
      open: true,
    });
    el.venueCountry = "ES";
    const save = vi.fn();
    el.addEventListener("save-person", save);
    await edited(el);
    saveOf(el).click();
    expect(save.mock.calls[0]?.[0].detail.telephone).toBe("12345");
  });

  it("resends a pending invitation without a confirmation step — it isn't destructive", async () => {
    const pending = { ...person, status: "pending" as const };
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person: pending,
      open: true,
    });
    const events: Event[] = [];
    el.addEventListener("resend-invitation", (event) => events.push(event), { once: true });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=resend-invitation]")!.click();
    expect(events).toHaveLength(1);
    expect(events[0]!.bubbles).toBe(true);
    expect(events[0]!.composed).toBe(true);
  });

  it("hides Resend invitation once the account is no longer pending", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    expect(el.shadowRoot!.querySelector("[data-test=resend-invitation]")).toBeNull();
  });

  it("no longer offers reset login/PIN or deactivate/reactivate from the form — those live on the row's kebab menu now", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    for (const testId of ["reset-login", "reset-pin", "mark-inactive", "reactivate"]) {
      expect(el.shadowRoot!.querySelector(`[data-test=${testId}]`)).toBeNull();
    }
  });

  it("keeps status out of a disabled user’s editor", async () => {
    const inactive = { ...person, status: "suspended" as const };
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person: inactive,
      open: true,
    });
    expect(el.shadowRoot!.querySelector("[name=status]")).toBeNull();
  });

  it("Cancel discards edits and secret actions never retain an entered credential", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-display-name", "Unsaved");
    let closed = false;
    el.addEventListener("wt-close", () => {
      closed = true;
    });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    await el.updateComplete;
    expect(closed).toBe(true);
    el.open = false;
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
        "[data-test=edit-display-name]",
      )!.value,
    ).toBe("Ada");
  });
});

describe("person-edit server refusals", () => {
  const fieldError = (el: PersonEdit, testId: string): string | null =>
    el.shadowRoot!.querySelector(`[data-test=${testId}]`)!.getAttribute("error");

  it("puts a taken display name beside its field, leaving Save working, until it is edited", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    await edited(el);
    el.error = "person.display_name_taken";
    await el.updateComplete;
    const message = codeMessage("person.display_name_taken");
    expect(fieldError(el, "edit-display-name")).toBe(message);
    expect(await bottomOf(el)).toBe(invalidFieldsMessage(1, "es-ES"));
    expect(await saveDisabled(el)).toBe(false);

    change(el, "edit-display-name", "Ada L");
    await el.updateComplete;
    expect(fieldError(el, "edit-display-name")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).hasAttribute("disabled")).toBe(false);
  });

  it("keeps any other server refusal in the bottom message alone, leaving Save working", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    await edited(el);
    el.error = "connection.failed";
    await el.updateComplete;
    expect(fieldError(el, "edit-display-name")).toBe("");
    expect(await bottomOf(el)).toBe(codeMessage("connection.failed"));
    expect(saveOf(el).hasAttribute("disabled")).toBe(false);
  });

  it.each([
    ["person.email_taken", "edit-email", "ada.l@example.com"],
    ["person.email_invalid", "edit-email", "ada.l@example.com"],
    ["person.telephone_invalid", "edit-telephone", ""],
  ])("puts %s under %s, leaving Save working, until it is edited", async (code, testId, fixed) => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    await edited(el);
    el.error = code;
    await el.updateComplete;
    expect(fieldError(el, testId)).toBe(codeMessage(code));
    expect(await bottomOf(el)).toBe(invalidFieldsMessage(1, "es-ES"));
    expect(await saveDisabled(el)).toBe(false);

    change(el, testId, fixed);
    await el.updateComplete;
    expect(fieldError(el, testId)).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(await saveDisabled(el)).toBe(false);
  });

  it("puts a refusal whose params name a shown field under that field, leaving Save working", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    await edited(el);
    el.errorField = "email";
    el.error = "management.request_invalid";
    await el.updateComplete;
    expect(fieldError(el, "edit-email")).toBe(codeMessage("management.request_invalid"));
    expect(await bottomOf(el)).toBe(invalidFieldsMessage(1, "es-ES"));
    expect(await saveDisabled(el)).toBe(false);
  });

  it("keeps a refusal whose params name a field the form does not show in the bottom message", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    await edited(el);
    el.errorField = "role";
    el.error = "management.request_invalid";
    await el.updateComplete;
    expect(await bottomOf(el)).toBe(codeMessage("management.request_invalid"));
    expect(await saveDisabled(el)).toBe(false);
  });

  it("focuses the email field when a refusal naming it arrives", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    el.error = "person.email_taken";
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));

    const field = el.shadowRoot!.querySelector("[data-test=edit-email]")!;
    expect(field.shadowRoot!.activeElement).toBe(field.shadowRoot!.querySelector("input"));
  });

  const displayName = (el: PersonEdit): string =>
    (
      el.shadowRoot!.querySelector("[data-test=edit-display-name]") as HTMLElement & {
        value: string;
      }
    ).value;

  it("keeps a taken display name beside its field when another field fails its check", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    el.error = "person.display_name_taken";
    await el.updateComplete;
    let saved = false;
    el.addEventListener("save-person", () => {
      saved = true;
    });
    change(el, "edit-telephone", "+44 20 7946 0958");
    change(el, "edit-last-names", "");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await el.updateComplete;
    const message = codeMessage("person.display_name_taken");
    expect(saved).toBe(false);
    expect(fieldError(el, "edit-display-name")).toBe(message);
    expect(fieldError(el, "edit-last-names")).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el)).toBe(invalidFieldsMessage(2, "es-ES"));
  });

  it("still sends a Save whose own checks pass, for the server to judge the name again", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-telephone", "+44 20 7946 0958");
    el.error = "person.display_name_taken";
    await el.updateComplete;
    const saved = new Promise<CustomEvent>((resolve) =>
      el.addEventListener("save-person", (event) => resolve(event as CustomEvent), { once: true }),
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    expect((await saved).detail.displayName).toBe("Ada");
  });

  it("clears a taken display name when a name change regenerates it", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person: { ...person, displayName: "Ada Lovelace" },
      open: true,
    });
    el.error = "person.display_name_taken";
    await el.updateComplete;
    change(el, "edit-last-names", "Byron");
    await el.updateComplete;
    expect(displayName(el)).toBe("Ada Byron");
    expect(fieldError(el, "edit-display-name")).toBe("");
    expect(await bottomOf(el)).toBe("");
  });

  it("keeps a taken display name when a name change leaves a customised one alone", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    el.error = "person.display_name_taken";
    await el.updateComplete;
    change(el, "edit-last-names", "Byron");
    await el.updateComplete;
    const message = codeMessage("person.display_name_taken");
    expect(displayName(el)).toBe("Ada");
    expect(fieldError(el, "edit-display-name")).toBe(message);
    expect(await bottomOf(el)).toBe(invalidFieldsMessage(1, "es-ES"));
  });
});

describe("person-edit validation and keyboard submit", () => {
  const fieldError = (el: PersonEdit, testId: string): string | null =>
    el.shadowRoot!.querySelector(`[data-test=${testId}]`)!.getAttribute("error");

  it("says nothing about errors before the first submission, and Save works", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-first-names", "");
    await el.updateComplete;

    expect(fieldError(el, "edit-first-names")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).hasAttribute("disabled")).toBe(false);
  });

  it("on an invalid submission shows one message at the bottom of the form, disables Save and focuses the first invalid field", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-last-names", "");
    change(el, "edit-email", "ada@");
    await el.updateComplete;
    saveOf(el).click();
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));

    expect(await bottomOf(el)).toBe(invalidFieldsMessage(2, "es-ES"));
    expect(saveOf(el).hasAttribute("disabled")).toBe(true);
    const lastNames = el.shadowRoot!.querySelector("[data-test=edit-last-names]")!;
    expect(lastNames.shadowRoot!.activeElement).toBe(lastNames.shadowRoot!.querySelector("input"));
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { value: string }>("[data-test=edit-email]")!
        .value,
    ).toBe("ada@");
  });

  it("re-checks every change after a failed submission, and Save works again once all are fixed", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-telephone", "+44 20 7946 0958");
    change(el, "edit-email", "");
    await el.updateComplete;
    saveOf(el).click();
    await el.updateComplete;

    change(el, "edit-email", "ada@example");
    await el.updateComplete;
    expect(fieldError(el, "edit-email")).toBe(codeMessage("person.email_invalid"));
    expect(saveOf(el).hasAttribute("disabled")).toBe(true);

    change(el, "edit-email", "ada@example.com");
    await el.updateComplete;
    expect(fieldError(el, "edit-email")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).hasAttribute("disabled")).toBe(false);

    change(el, "edit-email", " ");
    await el.updateComplete;
    expect(fieldError(el, "edit-email")).toBe(EMPTY_REQUIRED);
    expect(saveOf(el).hasAttribute("disabled")).toBe(true);
  });

  it("focuses the display name when a refusal naming it arrives", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    el.error = "person.display_name_taken";
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));

    const field = el.shadowRoot!.querySelector("[data-test=edit-display-name]")!;
    expect(field.shadowRoot!.activeElement).toBe(field.shadowRoot!.querySelector("input"));
  });

  it("drops a refusal that names no field when the form is submitted again", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
      error: "connection.failed",
    });
    expect(await bottomOf(el)).toBe(codeMessage("connection.failed"));

    change(el, "edit-first-names", "");
    await el.updateComplete;
    saveOf(el).click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe(invalidFieldsMessage(1, "es-ES"));
  });

  it("keeps a request refusal visible as the marked-field count clears", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-first-names", "");
    await el.updateComplete;
    saveOf(el).click();
    await el.updateComplete;
    el.error = "server.internal";
    await el.updateComplete;
    expect(await bottomOf(el)).toBe(
      `${codeMessage("server.internal")} ${invalidFieldsMessage(1, "es-ES")}`,
    );
    change(el, "edit-first-names", "Ada");
    await el.updateComplete;
    expect(await bottomOf(el)).toBe(codeMessage("server.internal"));
  });

  it("counts a marked refusal alongside a local error and removes each fixed field", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-first-names", "");
    await el.updateComplete;
    saveOf(el).click();
    await el.updateComplete;
    el.error = "person.display_name_taken";
    await el.updateComplete;

    expect(fieldError(el, "edit-display-name")).toBe(codeMessage("person.display_name_taken"));
    expect(await bottomOf(el)).toBe(invalidFieldsMessage(2, "es-ES"));

    change(el, "edit-display-name", "Ada Augusta");
    await el.updateComplete;
    expect(fieldError(el, "edit-display-name")).toBe("");
    expect(await bottomOf(el)).toBe(invalidFieldsMessage(1, "es-ES"));

    change(el, "edit-first-names", "Ada");
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
    expect(await saveDisabled(el)).toBe(false);
  });

  it("starts again when reopened: no messages, Save quiet until an edit and then working", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-first-names", "");
    await el.updateComplete;
    saveOf(el).click();
    await el.updateComplete;
    el.open = false;
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;

    expect(fieldError(el, "edit-first-names")).toBe("");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).hasAttribute("disabled")).toBe(true);
    change(el, "edit-first-names", "Ada");
    await el.updateComplete;
    expect(saveOf(el).hasAttribute("disabled")).toBe(false);
  });

  it("marks every blank required field and does not save", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-first-names", " ");
    change(el, "edit-last-names", "");
    change(el, "edit-display-name", "");
    change(el, "edit-email", "  ");
    await el.updateComplete;
    let saved = false;
    el.addEventListener("save-person", () => {
      saved = true;
    });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await el.updateComplete;
    expect(saved).toBe(false);
    const error = (testId: string) =>
      el.shadowRoot!.querySelector(`[data-test=${testId}]`)!.getAttribute("error");
    expect(error("edit-first-names")).toBe(EMPTY_REQUIRED);
    expect(error("edit-last-names")).toBe(EMPTY_REQUIRED);
    expect(error("edit-display-name")).toBe(EMPTY_REQUIRED);
    expect(error("edit-email")).toBe(EMPTY_REQUIRED);
  });

  it("rejects a malformed email beside the field and does not save", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-email", "ada at example.com");
    await el.updateComplete;
    let saved = false;
    el.addEventListener("save-person", () => {
      saved = true;
    });
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await el.updateComplete;
    expect(saved).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-test=edit-email]")!.getAttribute("error")).toBe(
      codeMessage("person.email_invalid"),
    );
  });

  it("saves on Enter in a field", async () => {
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      canAdminister: true,
      canChangeEmail: true,
      person,
      open: true,
    });
    change(el, "edit-telephone", "+34 600 000 000");
    await el.updateComplete;
    const events: CustomEvent[] = [];
    el.addEventListener("save-person", (event) => events.push(event as CustomEvent));
    const field = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "[data-test=edit-email]",
    )!;
    await field.updateComplete;
    field.shadowRoot!.querySelector("input")!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    expect(events.map((event) => event.detail)).toEqual([
      {
        displayName: "Ada",
        firstNames: "Ada Augusta",
        lastNames: "Lovelace",
        telephone: "+34 600 000 000",
        email: "ada@example.com",
        locale: null,
      },
    ]);
  });
});

describe("job roles on the person editor", () => {
  it.each(["en", "es"] as const)("calls them by the Staff roles page's name (%s)", (locale) => {
    setLocale(locale === "en" ? "en-GB" : "es-ES");
    const pageName = DASHBOARD_MODULES.flatMap(({ strings }) =>
      Object.entries(strings[locale]),
    ).find(([key]) => key === "nav.staff_roles")![1];
    expect(t("person.job_roles")).toBe(pageName);
    expect(t("device_profiles.roles")).toBe(pageName);
    const inSentence = pageName.toLowerCase();
    expect(codeMessage("person.job_roles_changed")).toContain(inSentence);
    expect(t("device_profiles.err_roles")).toContain(
      locale === "en" ? "staff role" : "rol de personal",
    );
  });
  const roles = [
    {
      id: "waiter",
      name: "Waiter",
      colour: "blue",
      position: 0,
      holderIds: ["p1"],
      holderNames: ["Ada"],
    },
    { id: "chef", name: "Chef", colour: "red", position: 1, holderIds: [], holderNames: [] },
  ];
  it("never displays or saves the previous person's roles when the next reads fail", async () => {
    const api = new DashboardApi();
    const down = { code: "connection.failed" };
    vi.spyOn(api, "listJobRoles").mockResolvedValueOnce(roles).mockRejectedValue(down);
    vi.spyOn(api, "listAccessRoles").mockResolvedValueOnce([]).mockRejectedValue(down);
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      open: true,
      person,
      api,
      canManageSchedule: true,
      canAdminister: true,
    });
    const root = el.shadowRoot!;
    const field = (name: string) =>
      root.querySelector<HTMLElementTagNameMap["wt-combobox"]>('[name="' + name + '"]')!;
    await expect.poll(() => field("jobRoles").values).toEqual(["waiter"]);
    expect(field("accessRoles").values).toEqual(["manager"]);
    expect(field("locale").options.length).toBeGreaterThan(0);
    el.open = false;
    await el.updateComplete;
    vi.mocked(api.getLocales).mockRejectedValueOnce(down);
    el.person = { ...person, personId: "p2", displayName: "Grace", roleIds: [] };
    el.open = true;
    await el.updateComplete;
    await expect.poll(() => root.querySelector("[data-first-read-retry]")).not.toBeNull();
    for (const name of ["access", "job"]) {
      expect(field(name + "Roles").disabled).toBe(true);
      expect(field(name + "Roles").values).toEqual([]);
    }
    const saved = vi.fn();
    el.addEventListener("save-person", saved);
    root
      .querySelector("[data-test=edit-first-names]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Grace" } }));
    await el.updateComplete;
    root.querySelector<HTMLElement>("[data-test=save]")!.click();
    expect(saved).toHaveBeenCalledOnce();
    const detail = (saved.mock.calls[0]![0] as CustomEvent).detail;
    expect(detail).not.toHaveProperty("staffRoles");
    expect(detail).not.toHaveProperty("accessRoles");
    expect(field("locale").options).toEqual([]);
  });
  it("saves only changed staff roles even when the stored email is missing", async () => {
    const api = new DashboardApi();
    vi.spyOn(api, "listJobRoles").mockResolvedValue(roles);
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      person: { ...person, email: null },
      open: true,
      api,
      canManageSchedule: true,
    });
    const field = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
        'wt-combobox[name="jobRoles"]',
      )!;
    await vi.waitFor(() => expect(field()).not.toBeNull());
    await vi.waitFor(() => expect(field().values).toEqual(["waiter"]));
    await chooseOptions(field(), ["chef"]);
    await el.updateComplete;
    const saveDetails = vi.fn();
    el.addEventListener("save-person", saveDetails);
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
    expect(saveDetails).toHaveBeenCalledOnce();
    const submitted = (saveDetails.mock.calls[0]![0] as CustomEvent).detail;
    expect(submitted).toEqual({
      staffRoles: { staffRoleIds: ["chef"], expectedStaffRoleIds: ["waiter"] },
    });
    expect(el.closeSaved(submitted)).toBe(true);
    expect(el.open).toBe(false);
  });

  it("puts Reload after Cancel for a deleted staff role and returns focus to the heading", async () => {
    const api = new DashboardApi();
    vi.spyOn(api, "listJobRoles").mockResolvedValue(roles);
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      person,
      open: true,
      api,
      canManageSchedule: true,
    });
    const root = el.shadowRoot!;
    const heading = vi.spyOn(root.querySelector("wt-modal")!, "focusHeading");
    el.error = "staff_role.not_found";
    await el.updateComplete;
    expect(
      [...root.querySelectorAll("[slot=cancel]")].map((button) => button.getAttribute("data-test")),
    ).toEqual(["cancel", "reload-job-roles"]);
    await userEvent.click(page.elementLocator(root.querySelector("[data-test=reload-job-roles]")!));
    await expect.poll(() => heading.mock.calls.length).toBe(1);
  });

  it("keeps the draft after a stale save until Reload is pressed", async () => {
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(390, 700);
    setLocale("en-GB");
    let reads = 0;
    const api = new DashboardApi("", async () => {
      reads++;
      return new Response(
        JSON.stringify({
          staffRoles: roles.map((r) => ({ ...r, holderIds: reads === 1 ? r.holderIds : [] })),
        }),
        { headers: { "content-type": "application/json" } },
      );
    });
    const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
      person,
      open: true,
      api,
      canManageSchedule: true,
    });
    const field = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
        'wt-combobox[name="jobRoles"]',
      )!;
    await vi.waitFor(() => expect(field()?.values).toEqual(["waiter"]));
    await chooseOptions(field(), ["chef"]);
    await el.updateComplete;
    const first = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[data-test=edit-first-names]",
    )!;
    first.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Alex" } }));
    const saved = vi.fn();
    el.addEventListener("save-person", saved);
    await el.updateComplete;
    const save = el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!;
    save.click();
    expect(saved).toHaveBeenCalledOnce();
    el.error = "person.job_roles_changed";
    const actions = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
        "wt-form-actions[slot=footer]",
      )!;
    await vi.waitFor(() =>
      expect(actions().error).toContain("Someone changed this person's staff roles"),
    );
    expect(field().values).toEqual(["chef"]);
    expect(reads).toBe(1);
    vi.spyOn(el.api!, "listJobRoles")
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockRejectedValueOnce({ code: "server.internal" });
    await userEvent.click(
      page.elementLocator(el.shadowRoot!.querySelector('[data-test="reload-job-roles"]')!),
    );
    const offline = el.shadowRoot!.querySelector<HTMLElement>(
      "[data-stage=unreachable] [data-first-read-retry]",
    )!;
    await expect.poll(() => offline.getBoundingClientRect().top).toBeGreaterThan(0);
    expect(el.shadowRoot!.activeElement).toBe(offline);
    offline.click();
    const retry = () =>
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="job-roles"] [data-first-read-retry]');
    await expect.poll(retry).not.toBeNull();
    expect(retry()!.parentElement!.textContent).toContain(t("device_profiles.roles_load_failed"));
    expect(field().disabled).toBe(true);
    retry()!.click();
    await vi.waitFor(() => expect(field().values).toEqual([]));
    expect(actions().error).toBe("");
    expect(first.value).toBe("Alex");
    save.click();
    expect(saved).toHaveBeenCalledTimes(2);
    expect((saved.mock.calls[1]![0] as CustomEvent).detail).not.toHaveProperty("staffRoles");
  });
});

it("keeps all three shapes while the box is slow", async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const pending = () => new Promise<never>(() => {});
  vi.mocked(DashboardApi.prototype.getLocales).mockImplementation(pending);
  const api = new DashboardApi();
  vi.spyOn(api, "listJobRoles").mockImplementation(pending);
  vi.spyOn(api, "listAccessRoles").mockImplementation(pending);
  const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
    open: true,
    person,
    api,
    canManageSchedule: true,
    canAdminister: true,
  });
  await vi.advanceTimersByTimeAsync(5100);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-stage=waiting]")).not.toBeNull();
  expect(el.shadowRoot!.querySelectorAll("wt-placeholder")).toHaveLength(3);
});
