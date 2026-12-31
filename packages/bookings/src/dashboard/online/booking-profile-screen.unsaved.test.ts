import "./booking-profile-screen.js";
import { afterEach, expect, it } from "vitest";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { currentLocale, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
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
        .zones=${[{ id: "z", name: "Terrace" }]}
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
it("creates a profile with automatic colour and standard arrival times", async () => {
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
it("shows automatic colour until a colour is chosen for a new profile", async () => {
  const root = await open(null);
  expect(root.querySelector("wt-colour-chooser")!.shadowRoot!.textContent).toContain("Automatic");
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
  expect(root.querySelectorAll("wt-input")[1]!.error).toBeTruthy();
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
