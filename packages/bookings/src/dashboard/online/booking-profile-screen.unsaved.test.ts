import { chooseOption, chooseOptions } from "@waitron/ui/src/test-helpers.js";
import { userEvent } from "vitest/browser";
import "./booking-profile-screen.js";
import { afterEach, expect, it } from "vitest";
import { LitElement, html } from "lit";
import { EMPTY_REQUIRED, LeaveController } from "@waitron/ui";
import {
  codeMessage,
  currentLocale,
  setLocale,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import type { BookingProfile } from "../../online/profile.js";

const original = currentLocale();
const url = "/management-api/bookings/departments/d1/profiles";
const fields = {
  name: "Quiet",
  colour: "teal",
  largestParty: null,
  zones: null,
  arrivals: { kind: "any", everyMinutes: 15, keptMinutes: 120, guestsPerTime: 12 },
  accept: { kind: "never" },
} as const;
const saved = { ...fields, id: "p1", departmentId: "d1" };
class Host extends LitElement {
  readonly leave = new LeaveController(this);
  profile: BookingProfile | null = saved;
  zones = [{ id: "z", name: "Terrace" }];
  writes: unknown[] = [];
  closed: boolean[] = [];
  refusal?: unknown;
  send: DashboardRequest = async <T>(path: string, method: string, body?: unknown) => {
    this.writes.push({ path, method, body });
    if (this.refusal) throw this.refusal;
    return undefined as T;
  };
  override render() {
    return html`<booking-profile-screen
        .departmentId=${"d1"}
        .profile=${this.profile}
        .request=${this.send}
        .capacity=${8}
        .zones=${this.zones}
        @profile-close=${(e: CustomEvent<boolean>) => this.closed.push(e.detail)}
      ></booking-profile-screen>
      ${this.leave.render({ heading: "Unsaved changes", message: "Discard unsaved changes?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("profile-test-host", Host);
let host: Host;
afterEach(() => {
  host?.remove();
  setLocale(original);
});
async function open(profile: BookingProfile | null = saved) {
  setLocale("en");
  host = new Host();
  host.profile = profile;
  document.body.append(host);
  await host.updateComplete;
  const editor = host.shadowRoot!.querySelector<LitElement>("booking-profile-screen")!;
  await editor.updateComplete;
  expect(editor.shadowRoot, "profile editor").toBeTruthy();
  return editor.shadowRoot!;
}
function action(root: ShadowRoot, text: string) {
  return [...root.querySelectorAll("wt-button")].find((b) => b.textContent?.trim() === text)!;
}
function rename(root: ShadowRoot, value: string) {
  root
    .querySelector("wt-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
}
it("saves only editable fields to the existing profile and asks the tab to reload", async () => {
  const root = await open();
  expect(action(root, "Save").disabled).toBe(true);
  rename(root, "Lunch");
  await Promise.resolve();
  action(root, "Save").click();
  await expect.poll(() => host.closed).toEqual([true]);
  expect(host.writes).toEqual([
    { path: url + "/p1", method: "PUT", body: { ...fields, name: "Lunch" } },
  ]);
});
it("keeps a painted profile open and names the season returned by DELETE", async () => {
  const root = await open();
  host.refusal = {
    code: "booking_profile.painted",
    params: { name: "Quiet", seasons: ["Winter"], dates: [] },
  };
  action(root, "Delete…").click();
  await Promise.resolve();
  root.querySelector("wt-delete-dialog")!.dispatchEvent(new CustomEvent("wt-delete-confirm"));
  await expect.poll(() => root.querySelector("wt-delete-dialog")?.textContent).toContain("Winter");
  expect(host.closed).toEqual([]);
  expect(host.writes).toEqual([{ path: url + "/p1", method: "DELETE", body: undefined }]);
});
it("creates a profile with first unused colour and standard arrival times", async () => {
  const root = await open(null);
  expect(action(root, "Delete…")).toBeUndefined();
  rename(root, "Dinner");
  await Promise.resolve();
  action(root, "Save").click();
  await expect.poll(() => host.closed).toEqual([true]);
  expect(host.writes).toEqual([
    {
      path: url,
      method: "POST",
      body: {
        name: "Dinner",
        colour: "blue",
        arrivals: { kind: "any", everyMinutes: 30, keptMinutes: 120, guestsPerTime: null },
        zones: null,
        largestParty: null,
        accept: { kind: "never" },
      },
    },
  ]);
});
it("offers to discard a changed name on Back and keeps the edit on Keep editing", async () => {
  const root = await open();
  rename(root, "Lunch");
  await Promise.resolve();
  action(root, "Online booking").click();
  const question = () => host.shadowRoot!.querySelector("wt-unsaved-changes");
  await expect.poll(() => question()?.open).toBe(true);
  question()!.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "keep" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => question()?.open ?? false).toBe(false);
  expect(host.closed).toEqual([]);
  expect(root.querySelector("wt-input")!.value).toBe("Lunch");
  action(root, "Cancel").click();
  await expect.poll(() => host.closed).toEqual([false]);
  expect(host.writes).toEqual([]);
});
it("starts with the first unused colour", async () => {
  const root = await open(null);
  expect(root.querySelector("wt-colour-chooser")!.value).toBe("blue");
});
it("marks an empty name on Save without sending it, then allows a correction", async () => {
  const root = await open();
  rename(root, " ");
  await Promise.resolve();
  action(root, "Save").click();
  await Promise.resolve();
  expect(root.querySelector("wt-input")!.error).toBeTruthy();
  expect(action(root, "Save").disabled).toBe(true);
  expect(host.writes).toEqual([]);
  rename(root, "Lunch");
  await Promise.resolve();
  expect(action(root, "Save").disabled).toBe(false);
});
it("requires a time for a sitting and a profile name even with both conditions off", async () => {
  const root = await open();
  const choose = (value: string) =>
    [...root.querySelectorAll("wt-segmented-control")]
      .map((s) => s.shadowRoot!.querySelector<HTMLButtonElement>(`button[value="${value}"]`))
      .find(Boolean)!
      .click();
  rename(root, "");
  choose("sittings");
  await Promise.resolve();
  choose("sometimes");
  await Promise.resolve();
  action(root, "Save").click();
  await Promise.resolve();
  expect(root.querySelector("wt-form-actions")!.error).toBe("2 fields are not valid.");
  expect(root.querySelectorAll("wt-input")[1]!.error).toBe(EMPTY_REQUIRED);
  expect(root.querySelectorAll("wt-input")[1]!.badInputMessage).toBe("Enter a valid time.");
  expect(host.writes).toEqual([]);
});
it("keeps both Sometimes conditions off when the manager leaves both boxes empty", async () => {
  const root = await open();
  root
    .querySelectorAll("wt-segmented-control")[2]!
    .shadowRoot!.querySelector<HTMLButtonElement>('button[value="sometimes"]')!
    .click();
  await Promise.resolve();
  action(root, "Save").click();
  expect(host.writes).toMatchObject([
    { body: { accept: { kind: "sometimes", partiesOver: null, lessThanHours: null } } },
  ]);
});
it("can rename a profile whose last zone has gone without opening the replacement", async () => {
  const root = await open({ ...saved, zones: [] });
  rename(root, "Dinner");
  await Promise.resolve();
  action(root, "Save").click();
  expect(host.writes).toMatchObject([{ body: { name: "Dinner", zones: [] } }]);
});
async function typeIn(box: HTMLElement, keys: string) {
  const input = box.shadowRoot!.querySelector("input")!;
  input.focus();
  input.select();
  await userEvent.keyboard(keys);
  input.blur();
  await Promise.resolve();
}
const limited = {
  ...saved,
  largestParty: 8,
  zones: [{ zoneId: "z", walkInTables: 0, sizes: [0, 3, 2, 2, 1, 1, 0, 0] }],
};
it("keeps the second digit in an empty field and accepts a cleared guest cap", async () => {
  const root = await open();
  const [cap, largest] = root.querySelectorAll("wt-number-stepper");
  await typeIn(cap!, "{Backspace}");
  await typeIn(largest!, "12");
  action(root, "Save").click();
  expect(host.writes).toMatchObject([
    { body: { largestParty: 12, arrivals: { guestsPerTime: null } } },
  ]);
});
it("keeps earlier size limits when typing 12 over 8", async () => {
  const root = await open(limited);
  await typeIn(root.querySelectorAll("wt-number-stepper")[1]!, "12");
  action(root, "Save").click();
  expect(host.writes).toMatchObject([
    { body: { largestParty: 12, zones: [{ sizes: [0, 3, 2, 2, 1, 1, 0, 0, 0, 0, 0, 0] }] } },
  ]);
});
it.each(["x", "2.5", "25", "0"])(
  "marks %s on leaving Largest party and blocks saving",
  async (keys) => {
    const root = await open();
    const box = root.querySelectorAll("wt-number-stepper")[1]!;
    await typeIn(box, keys);
    expect(box.error).toBeTruthy();
    expect(box.value).toBe(keys);
    action(root, "Save").click();
    expect(host.writes).toEqual([]);
  },
);
it("requires a walk-in count and keeps limits above the current capacity", async () => {
  const zones = [{ ...limited.zones[0]!, sizes: [...limited.zones[0]!.sizes, 3] }];
  const root = await open({ ...saved, zones });
  const box = root
    .querySelector("booking-size-limits")!
    .shadowRoot!.querySelector("wt-number-stepper")!;
  await typeIn(box, "{Backspace}");
  expect(box.error).toBeTruthy();
  await typeIn(box, "4");
  action(root, "Save").click();
  expect(host.writes).toMatchObject([{ body: { zones: [{ ...zones[0], walkInTables: 4 }] } }]);
});
it("shows a duplicate beside Name", async () => {
  const root = await open();
  host.refusal = { code: "booking_profile.name_taken" };
  rename(root, "Dinner");
  await Promise.resolve();
  action(root, "Save").click();
  await expect
    .poll(() => root.querySelector("wt-input")!.error)
    .toBe("This name is already in use.");
  expect(action(root, "Save").disabled).toBe(false);
});
it("remembers both modes and the staff approval conditions", async () => {
  const root = await open({
    ...saved,
    accept: { kind: "sometimes", partiesOver: 4, lessThanHours: 2 },
  });
  for (const value of ["sittings", "any", "always", "sometimes"]) {
    root
      .querySelectorAll("wt-segmented-control")
      [
        value === "always" || value === "sometimes" ? 2 : 0
      ]!.shadowRoot!.querySelector<HTMLButtonElement>(`button[value="${value}"]`)!
      .click();
    await Promise.resolve();
  }
  expect([...root.querySelectorAll("wt-number-stepper")].map((b) => b.value)).toEqual([
    "12",
    "",
    "4",
    "2",
  ]);
});
it("explains painted dates before offering any destructive choice", async () => {
  const painted = { seasons: [], dates: ["2098-12-24", "2099-12-24"] };
  const profile = { ...saved, painted };
  const root = await open(profile);
  action(root, "Delete…").click();
  await Promise.resolve();
  const dialog = root.querySelector("wt-delete-dialog")!;
  expect(dialog.closeOnly).toBe(true);
  expect(dialog.textContent).toMatch(/2098.*2099/);
  expect(host.writes).toEqual([]);
});
it("moves focus into the added sitting and back to the remaining one", async () => {
  const root = await open({ ...saved, arrivals: { kind: "sittings", times: ["12:00"] } });
  root.querySelector<HTMLElement>("[data-add]")!.click();
  await expect.poll(() => root.activeElement === root.querySelectorAll("wt-input")[2]).toBe(true);
  root.querySelectorAll<HTMLElement>("[data-remove]")[1]!.click();
  await expect.poll(() => root.activeElement === root.querySelectorAll("wt-input")[1]).toBe(true);
});
it("shows a singular unit and gives the limits table a name", async () => {
  const root = await open();
  const box = root.querySelectorAll("wt-number-stepper")[1]!;
  await typeIn(box, "1");
  expect(box.unit).toBe("guest");
  expect(
    root
      .querySelector("booking-size-limits")!
      .shadowRoot!.querySelector("table")!
      .getAttribute("aria-label"),
  ).toBe("Zones and party sizes");
});
it("shows the full default instead of clipping it to the four-character number space", async () => {
  const root = await open(null);
  const [most, largest] = root.querySelectorAll("wt-number-stepper");
  expect(most!.shadowRoot!.querySelector("[part=unit]")!.textContent).toBe("No limit");
  expect(largest!.shadowRoot!.querySelector("[part=unit]")!.textContent).toBe("8 guests");
});
it("marks repeated sitting times without sending a change", async () => {
  const root = await open({ ...saved, arrivals: { kind: "sittings", times: ["12:00", "12:00"] } });
  rename(root, "Dinner");
  await Promise.resolve();
  action(root, "Save").click();
  await Promise.resolve();
  expect(root.querySelectorAll("wt-input")[2]!.error).toContain("different time");
  expect(host.writes).toEqual([]);
});
it("remembers a zone when it is ticked again and keeps all zones automatic", async () => {
  const root = await open();
  const editor = root.host as import("./booking-profile-screen.js").BookingProfileScreen;
  editor.zones = [
    { id: "z", name: "Terrace" },
    { id: "b", name: "Bar" },
  ];
  await editor.updateComplete;
  const picker = [...root.querySelectorAll("wt-combobox")].find((b) => b.multiple)!;
  await chooseOptions(picker, ["b"]);
  await chooseOptions(picker, ["b", "z"]);
  rename(root, "Dinner");
  await editor.updateComplete;
  action(root, "Save").click();
  expect(host.writes).toMatchObject([{ body: { zones: null } }]);
});
it.each([8, 12])("keeps a removed limit off and a new one on at %i guests", async (count) => {
  const root = await open();
  const table = root.querySelector("booking-size-limits")!.shadowRoot!;
  table.querySelector("button")!.click();
  await Promise.resolve();
  const lists = table.querySelectorAll("wt-combobox");
  await chooseOption(lists[0]!, "0");
  await chooseOption(lists[0]!, "all");
  expect(lists[0]!.value).toBe("all");
  await chooseOption(lists[1]!, "3");
  if (count === 12) await typeIn(root.querySelectorAll("wt-number-stepper")[1]!, "12");
  action(root, "Save").click();
  expect(host.writes).toMatchObject([
    { body: { zones: [{ sizes: [null, 3, ...Array(count - 2).fill(null)] }] } },
  ]);
});
it("extends the current last answer after a reduction and an edit", async () => {
  const root = await open({
    ...saved,
    largestParty: 4,
    zones: [{ zoneId: "z", walkInTables: 0, sizes: [2, 2, 2, 0] }],
  });
  const box = root.querySelectorAll("wt-number-stepper")[1]!;
  await typeIn(box, "6");
  await typeIn(box, "4");
  const table = root.querySelector("booking-size-limits")!.shadowRoot!;
  await chooseOption(table.querySelectorAll("wt-combobox")[3]!, "all");
  await typeIn(box, "6");
  action(root, "Save").click();
  expect(host.writes).toMatchObject([
    { body: { zones: [{ sizes: [2, 2, 2, null, null, null] }] } },
  ]);
});
it("keeps saved limits above capacity when a temporary maximum is cleared", async () => {
  const sizes = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const root = await open({ ...saved, zones: [{ zoneId: "z", walkInTables: 0, sizes }] });
  const box = root.querySelectorAll("wt-number-stepper")[1]!;
  await typeIn(box, "6");
  await typeIn(box, "{Backspace}");
  rename(root, "Dinner");
  await Promise.resolve();
  action(root, "Save").click();
  expect(host.writes).toMatchObject([{ body: { zones: [{ sizes }] } }]);
});
it("shows zero again when the last walk-in reserve is taken off", async () => {
  const root = await open();
  const box = root
    .querySelector("booking-size-limits")!
    .shadowRoot!.querySelector("wt-number-stepper")!;
  await typeIn(box, "1");
  await typeIn(box, "0");
  expect(box.value).toBe("0");
  expect(action(root, "Save").disabled).toBe(true);
});

it("offers only the parent link in place of editing actions for a viewer", async () => {
  const root = await open();
  const screen = root.host as import("./booking-profile-screen.js").BookingProfileScreen;
  screen.disabled = true;
  await screen.updateComplete;
  expect(root.querySelector("wt-input")!.disabled).toBe(true);
  expect(root.querySelector("wt-form-actions")).toBeNull();
  action(root, "Online booking").click();
  expect(host.closed).toEqual([false]);
});

it("saves a new colour when Enter is pressed in the name", async () => {
  const root = await open();
  root
    .querySelector("wt-colour-chooser")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "blue" } }));
  await expect
    .poll(() => root.querySelector<HTMLButtonElement>("[data-save]")!.disabled)
    .toBe(false);
  root
    .querySelector("wt-input")!
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
  await expect.poll(() => host.writes).toMatchObject([{ method: "PUT", body: { colour: "blue" } }]);
});

it("requires a zone once every zone is taken off", async () => {
  const root = await open();
  host.zones = [...host.zones, { id: "y", name: "Room" }];
  host.requestUpdate();
  const zones = () =>
    root.querySelector("wt-combobox[multiple]") as HTMLElementTagNameMap["wt-combobox"];
  await expect.poll(zones).toBeTruthy();
  zones().dispatchEvent(new CustomEvent("wt-change", { detail: { values: [] } }));
  await expect
    .poll(() => root.querySelector<HTMLButtonElement>("[data-save]")!.disabled)
    .toBe(false);
  action(root, "Save").click();
  await expect.poll(() => zones().error).toBe(EMPTY_REQUIRED);
  expect(host.writes).toEqual([]);
});

it("sends one Delete however often it is confirmed, and forgets its refusal on Cancel", async () => {
  const root = await open();
  const dialog = () => root.querySelector("wt-delete-dialog");
  host.refusal = { code: "connection.failed" };
  action(root, "Delete…").click();
  await expect.poll(dialog).toBeTruthy();
  for (let n = 0; n < 2; n++) dialog()!.dispatchEvent(new CustomEvent("wt-delete-confirm"));
  await expect.poll(() => dialog()!.actionError).toBe(codeMessage("connection.failed"));
  expect(host.writes).toEqual([{ path: url + "/p1", method: "DELETE", body: undefined }]);
  dialog()!.dispatchEvent(new CustomEvent("wt-close"));
  await expect.poll(dialog).toBeNull();
  expect(root.querySelector("wt-form-actions")!.error).toBe("");
});
