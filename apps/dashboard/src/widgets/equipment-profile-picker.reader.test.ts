import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { EquipmentProfilePicker } from "./equipment-profile-picker.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./equipment-profile-picker.js";

const choices = [
  { id: "deli", name: "Deli till", eligible: true },
  { id: "kitchen", name: "Kitchen", eligible: false },
  { id: "waiter", name: "Waiter", eligible: true },
];

class PairedReaderApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly save = vi.fn().mockResolvedValue(undefined);
  readonly assignment = {
    kind: "reader" as const,
    name: "Terrace Solo",
    selectEligible: true,
    load: async () => choices,
    save: this.save,
  };

  override render() {
    return html`<dashboard-equipment-profile-picker .assignment=${this.assignment}>
      </dashboard-equipment-profile-picker>
      ${this.leave.render({
        heading: "Unsaved changes",
        message: "Discard your changes?",
        keepLabel: "Keep editing",
        discardLabel: "Discard changes",
      })}`;
  }
}
customElements.define("test-paired-reader-app", PairedReaderApp);
afterEach(cleanupWidgets);

async function mountPaired() {
  const { el } = await mountWidget<PairedReaderApp>("test-paired-reader-app", {});
  const picker = el.shadowRoot!.querySelector<EquipmentProfilePicker>(
    "dashboard-equipment-profile-picker",
  )!;
  const root = () => picker.shadowRoot!;
  const tick = (id: string) => root().querySelector<HTMLInputElement>(`#equipment-profile-${id}`)!;
  await expect.poll(() => tick("waiter")?.checked).toBe(true);
  const events: string[] = [];
  for (const name of ["equipment-profiles-closed", "equipment-profiles-add-another"])
    picker.addEventListener(name, () => events.push(name));
  const closed = new Promise((resolve) =>
    picker.addEventListener("equipment-profiles-closed", resolve, { once: true }),
  );
  return { el, picker, root, tick, events, closed };
}

it("names the step after the paired reader, with a tick, and asks which profiles take card payments", async () => {
  const { root, tick } = await mountPaired();
  const dialog = root().querySelector("wt-dialog")!;
  expect(dialog.heading).toBe(fill("equipment_profiles.reader_paired", { name: "Terrace Solo" }));
  const icon = root().querySelector('[slot="heading-icon"]')!;
  expect(icon.getAttribute("aria-hidden")).toBe("true");
  expect(icon.getAttribute("name")).toBe("check");
  const paragraphs = [...root().querySelectorAll("wt-dialog > p")].map((p) =>
    p.textContent?.trim(),
  );
  expect(paragraphs).toEqual([
    t("equipment_profiles.reader_heading"),
    t("equipment_profiles.reader_later"),
  ]);
  expect(tick("deli").checked).toBe(true);
  expect(tick("kitchen").disabled).toBe(true);
  expect(root().querySelector("#equipment-profile-kitchen-description")?.textContent).toBe(
    t("equipment_profiles.reader_unavailable"),
  );
  await expect.element(tick("kitchen")).toHaveAccessibleName("Kitchen");
  await expect
    .element(tick("kitchen"))
    .toHaveAccessibleDescription(t("equipment_profiles.reader_unavailable"));
  await expect.element(tick("deli")).toHaveAccessibleName("Deli till");
  const buttons = [...root().querySelectorAll("wt-form-actions wt-button")];
  expect(buttons.map((button) => button.textContent?.trim())).toEqual([
    t("equipment_profiles.add_another_reader"),
    t("action.done"),
  ]);
  expect(buttons[1]!.getAttribute("variant")).toBe("primary");
  expect(root().querySelector("[data-test=leave-equipment-unassigned]")).toBeNull();
});

it("shows full-size checkboxes on undivided touch rows after pairing", async () => {
  const { tick } = await mountPaired();
  for (const id of ["deli", "kitchen"]) {
    const checkbox = tick(id);
    const row = checkbox.closest("li")!;
    expect(checkbox.getBoundingClientRect().width).toBe(20);
    expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(getComputedStyle(row).minBlockSize).toBe("44px");
    expect(getComputedStyle(row).borderBlockEndWidth).toBe("0px");
  }
});

it.each(["es-ES", "ca-ES", "ca-ES-valencia"])(
  "confirms pairing without guessing the reader name’s gender in %s",
  async (locale) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const { root } = await mountPaired();
      expect(root().querySelector("wt-dialog")!.heading).toBe(
        locale === "es-ES" ? "Se ha emparejado Terrace Solo" : "S’ha aparellat Terrace Solo",
      );
    } finally {
      setLocale(previous);
    }
  },
);

it("Done saves the ticked profiles and closes", async () => {
  const { el, root, tick, events, closed } = await mountPaired();
  await userEvent.click(tick("deli"));
  await userEvent.click(root().querySelector("[data-test=save-equipment-profiles]")!);
  await closed;
  expect(el.save).toHaveBeenCalledExactlyOnceWith(["waiter"]);
  expect(events).toEqual(["equipment-profiles-closed"]);
});

it("Done with nothing ticked makes no request, asks nothing and closes", async () => {
  const { el, root, tick, events, closed } = await mountPaired();
  await userEvent.click(tick("deli"));
  await userEvent.click(tick("waiter"));
  const done = root().querySelector<HTMLElement>("[data-test=save-equipment-profiles]")!;
  expect(done.getAttribute("variant")).toBe("primary");
  expect(done.hasAttribute("disabled")).toBe(false);
  await userEvent.click(done);
  await closed;
  expect(el.save).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(events).toEqual(["equipment-profiles-closed"]);
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
});

it("keeps the step open with the refusal when Done's save is refused", async () => {
  const { el, root, tick, events } = await mountPaired();
  el.save.mockRejectedValueOnce({ code: "management.request_invalid" });
  await userEvent.click(root().querySelector("[data-test=save-equipment-profiles]")!);
  await expect
    .poll(() => root().querySelector("wt-form-actions")!.error)
    .toBe(codeMessage("management.request_invalid"));
  expect(el.save).toHaveBeenCalledExactlyOnceWith(["deli", "waiter"]);
  expect(root().querySelector("wt-dialog")!.open).toBe(true);
  expect(tick("waiter").checked).toBe(true);
  expect(events).toEqual([]);
});

it("Add another reader saves the ticks, then asks for another reader and closes", async () => {
  const { el, root, events, closed } = await mountPaired();
  await userEvent.click(root().querySelector("[data-test=add-another-reader]")!);
  await closed;
  expect(el.save).toHaveBeenCalledExactlyOnceWith(["deli", "waiter"]);
  expect(events).toEqual(["equipment-profiles-add-another", "equipment-profiles-closed"]);
});

it("Add another reader with nothing ticked makes no request and asks nothing", async () => {
  const { el, root, tick, events, closed } = await mountPaired();
  await userEvent.click(tick("deli"));
  await userEvent.click(tick("waiter"));
  await userEvent.click(root().querySelector("[data-test=add-another-reader]")!);
  await closed;
  expect(el.save).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(events).toEqual(["equipment-profiles-add-another", "equipment-profiles-closed"]);
});

it("keeps Add another reader available with Try again when the profiles fail to load", async () => {
  const save = vi.fn();
  const { el } = await mountWidget<EquipmentProfilePicker>("dashboard-equipment-profile-picker", {
    assignment: {
      kind: "reader",
      name: "Terrace Solo",
      load: () => Promise.reject({ code: "management.request_invalid" }),
      save,
    },
  });
  const actions = () => el.shadowRoot!.querySelector("wt-form-actions")!;
  await expect
    .poll(() =>
      el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim(),
    )
    .toBe(`${t("device_profiles.load_failed")} ${codeMessage("management.request_invalid")}`);
  expect(actions().error).toBe("");
  expect(
    [...actions().querySelectorAll("wt-button")].map((button) => button.textContent?.trim()),
  ).toEqual([t("equipment_profiles.add_another_reader")]);
  expect(el.shadowRoot!.querySelector("[data-first-read-retry]")?.textContent?.trim()).toBe(
    readStateCopy(currentLocale()).retry,
  );
  const addAnother = actions().querySelector<HTMLElement & { disabled: boolean }>(
    "[data-test=add-another-reader]",
  )!;
  expect(addAnother.disabled).toBe(false);
});

it("keeps a box refusal distinct from a lost connection on profile reads", async () => {
  const { el } = await mountWidget<EquipmentProfilePicker>("dashboard-equipment-profile-picker", {
    assignment: {
      kind: "reader",
      name: "Terrace Solo",
      load: () => Promise.reject({ code: "connection.failed", status: 503 }),
      save: vi.fn(),
    },
  });
  await expect
    .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent)
    .toContain(t("device_profiles.load_failed"));
});

it("keeps Done and Add another reader quiet and disabled while the profiles load", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  let release!: (value: typeof choices) => void;
  const { el } = await mountWidget<EquipmentProfilePicker>("dashboard-equipment-profile-picker", {
    assignment: {
      kind: "reader",
      name: "Terrace Solo",
      selectEligible: true,
      load: () => new Promise<typeof choices>((resolve) => (release = resolve)),
      save,
    },
  });
  const events: string[] = [];
  for (const name of ["equipment-profiles-closed", "equipment-profiles-add-another"])
    el.addEventListener(name, () => events.push(name));
  const button = (test: string) =>
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(`[data-test=${test}]`)!;
  await expect
    .poll(() => el.shadowRoot!.querySelector("wt-placeholder")?.checkVisibility())
    .toBe(true);
  expect(button("save-equipment-profiles").disabled).toBe(true);
  expect(button("save-equipment-profiles").getAttribute("variant")).toBe("secondary");
  expect(button("add-another-reader").disabled).toBe(true);
  button("save-equipment-profiles").click();
  button("add-another-reader").click();
  await el.updateComplete;
  expect(save).not.toHaveBeenCalled();
  expect(events).toEqual([]);
  expect(el.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);

  release(choices);
  await expect.poll(() => button("save-equipment-profiles").disabled).toBe(false);
  expect(button("save-equipment-profiles").getAttribute("variant")).toBe("primary");
  expect(button("add-another-reader").disabled).toBe(false);
});
