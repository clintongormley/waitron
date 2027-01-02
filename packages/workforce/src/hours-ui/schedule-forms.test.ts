import { cleanup } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import {
  EMPTY_REQUIRED,
  LeaveController,
  baseStyles,
  type WtCombobox,
  type WtFormActions,
  type WtInput,
} from "@waitron/ui";
import { LitElement, css, html } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { ScheduleForms, scheduleFormStyles } from "./schedule-forms.js";
import { hoursText } from "./strings.js";

const shift = (id: string) => ({
  id,
  startsAt: "2054-05-04T09:00:00Z",
  startsOffsetMinutes: 0,
  endsAt: "2054-05-04T17:00:00Z",
  endsOffsetMinutes: 0,
  description: null,
});

class ScheduleFormsFixture extends LitElement {
  static override styles = [
    baseStyles,
    scheduleFormStyles,
    css`
      h2 {
        color: var(--wt-color-text);
      }
    `,
  ];
  static override properties = { shifts: {}, staff: {}, busy: {} };
  declare shifts: ReturnType<typeof shift>[] | undefined;
  declare staff: { personId: string; displayName: string }[] | undefined;
  declare busy: boolean;
  requestSwap = vi.fn(async (): Promise<unknown> => ({}));
  requestAbsence = vi.fn(async (): Promise<unknown> => ({}));
  readonly forms = new ScheduleForms(this, {
    locale: () => "en",
    api: () => this,
    shifts: () => this.shifts,
    colleagues: () => this.staff,
    busy: () => this.busy,
    act: (write, refused) => void write().catch(refused),
    refusal: (error) => error as { field?: string; message: string },
  });
  constructor() {
    super();
    this.shifts = [shift("s1")];
    this.staff = [{ personId: "ana", displayName: "Ana" }];
    this.busy = false;
  }
  override render() {
    return html`${this.forms.cover()} ${this.forms.absence()}`;
  }
}
customElements.define("schedule-forms-fixture", ScheduleFormsFixture);

class ScheduleFormsPage extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot>${this.leave.render({
        heading: "Discard?",
        message: "Not sent.",
        keepLabel: "Keep",
        discardLabel: "Discard",
      })}`;
  }
}
customElements.define("schedule-forms-page", ScheduleFormsPage);

afterEach(cleanup);

async function mount() {
  const page = (await mountThemed(
    "<schedule-forms-page><schedule-forms-fixture></schedule-forms-fixture></schedule-forms-page>",
  )) as ScheduleFormsPage;
  const el = page.querySelector<ScheduleFormsFixture>("schedule-forms-fixture")!;
  await el.updateComplete;
  const field = (name: string) =>
    el.shadowRoot!.querySelector<WtCombobox | WtInput>(`[name=${name}]`)!;
  const change = async (name: string, value: string) => {
    field(name).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
  };
  const submit = async (name: string) => {
    el.shadowRoot!.querySelector<HTMLElement>(`.${name}`)!.click();
    await el.updateComplete;
  };
  const message = (section: string) =>
    el.shadowRoot!.querySelector<WtFormActions>(`.${section} wt-form-actions`)!.error;
  return { page, el, field, change, submit, message };
}

describe("the request forms of My schedule", () => {
  it("sends each form's own draft and empties it, keeping the kind of time off", async () => {
    const { el, field, change, submit } = await mount();
    await change("cover-shift", "s1");
    await change("cover-colleague", "ana");
    await submit("cover-submit");
    expect(el.requestSwap).toHaveBeenCalledExactlyOnceWith({
      fromShiftId: "s1",
      toPersonId: "ana",
      toShiftId: null,
    });
    await vi.waitFor(() => expect(field("cover-shift").value).toBe(""));
    expect(field("cover-colleague").value).toBe("");

    await change("abs-kind", "leave");
    await change("abs-from", "2054-06-01");
    await change("abs-to", "2054-06-02");
    await change("abs-note", "Wedding");
    await userEvent.click(field("abs-note").shadowRoot!.querySelector("input")!);
    await userEvent.keyboard("{Enter}");
    expect(el.requestAbsence).toHaveBeenCalledExactlyOnceWith({
      kind: "leave",
      startsOn: "2054-06-01",
      endsOn: "2054-06-02",
      note: "Wedding",
    });
    await vi.waitFor(() => expect(field("abs-note").value).toBe(""));
    expect([field("abs-from").value, field("abs-kind").value]).toEqual(["", "leave"]);
  });

  it("keeps what was changed while a request was being sent", async () => {
    const { el, field, change, submit } = await mount();
    let sent!: () => void;
    el.requestAbsence.mockReturnValueOnce(new Promise<void>((resolve) => (sent = resolve)));
    await change("abs-from", "2054-06-01");
    await change("abs-to", "2054-06-02");
    await submit("abs-submit");
    await change("abs-note", "Later");
    sent();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(field("abs-note").value).toBe("Later");
  });

  it("marks what is missing and sends nothing, and sends nothing untouched or busy", async () => {
    const { el, field, change, submit, message } = await mount();
    await submit("cover-submit");
    expect(field("cover-shift").error).toBe("");
    await change("cover-shift", "s1");
    await submit("cover-submit");
    expect(field("cover-colleague").error).toBe(EMPTY_REQUIRED);
    expect(message("cover")).toBe("");
    await change("cover-colleague", "ana");
    el.busy = true;
    await submit("cover-submit");
    expect(el.requestSwap).not.toHaveBeenCalled();
  });

  it("puts a refusal on the field it names, or below the form when the form has no such field", async () => {
    const { el, field, change, submit, message } = await mount();
    await change("cover-shift", "s1");
    await change("cover-colleague", "ana");
    el.requestSwap.mockRejectedValueOnce({ field: "toPersonId", message: "Not Ana" });
    await submit("cover-submit");
    await vi.waitFor(() => expect(field("cover-colleague").error).toBe("Not Ana"));
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(field("cover-colleague")));
    expect(message("cover")).toBe("");
    el.requestSwap.mockRejectedValueOnce({ field: "toShiftId", message: "Not now" });
    await submit("cover-submit");
    await vi.waitFor(() => expect(message("cover")).toBe("Not now"));
    expect(field("cover-colleague").error).toBe("");
  });

  it("clears a shift that has gone or started and a colleague who has left, once their lists are read", async () => {
    const { el, field, change } = await mount();
    await change("cover-shift", "s1");
    await change("cover-colleague", "ana");
    el.shifts = undefined;
    el.staff = undefined;
    await el.updateComplete;
    expect([field("cover-shift").value, field("cover-colleague").value]).toEqual(["s1", "ana"]);
    el.shifts = [{ ...shift("s1"), startsAt: "2024-05-04T09:00:00Z" }];
    el.staff = [];
    await el.updateComplete;
    expect([field("cover-shift").value, field("cover-colleague").value]).toEqual(["", ""]);
    el.shifts = [shift("s1")];
    await el.updateComplete;
    await change("cover-shift", "s1");
    el.shifts = [shift("s2")];
    await el.updateComplete;
    expect(field("cover-shift").value).toBe("");
  });

  it("drops the drafts when the screen leaves, and an answer that comes later changes nothing", async () => {
    const { el, field, change, submit } = await mount();
    let sent!: () => void;
    el.requestSwap.mockReturnValueOnce(new Promise<void>((resolve) => (sent = resolve)));
    await change("cover-shift", "s1");
    await change("cover-colleague", "ana");
    await submit("cover-submit");
    const parent = el.parentNode!;
    el.remove();
    await change("cover-shift", "s1");
    parent.append(el);
    await el.updateComplete;
    expect(field("cover-shift").value).toBe("");
    await change("cover-shift", "s1");
    await change("cover-colleague", "ana");
    sent();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(field("cover-shift").value).toBe("s1");
  });

  it("empties both forms when the person discards their changes at the page's question", async () => {
    const { page, el, field, change } = await mount();
    await change("cover-shift", "s1");
    await change("cover-colleague", "ana");
    await change("abs-kind", "leave");
    await change("abs-from", "2054-06-01");
    await change("abs-to", "2054-06-02");
    await change("abs-note", "Wedding");
    const proceed = vi.fn();
    const left = el.forms.leave!.request({ scopes: "all", reason: "navigation", proceed });
    await page.updateComplete;
    const question = page.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!.click();
    expect(await left).toBe("proceeded");
    expect(proceed).toHaveBeenCalledOnce();
    await el.updateComplete;
    expect(
      ["cover-shift", "cover-colleague", "abs-kind", "abs-from", "abs-to", "abs-note"].map(
        (name) => field(name).value,
      ),
    ).toEqual(["", "", "holiday", "", "", ""]);
  });

  it.each(["light", "dark"] as const)("names each form for a screen reader (%s)", async (theme) => {
    const el = (await mountThemed(
      "<schedule-forms-fixture></schedule-forms-fixture>",
      theme,
    )) as ScheduleFormsFixture;
    await el.updateComplete;
    for (const [section, title] of [
      ["cover", "schedule.cover_title"],
      ["request-absence", "schedule.absence_title"],
    ] as const) {
      const form = el.shadowRoot!.querySelector(`.${section}`)!;
      expect(
        el.shadowRoot!.getElementById(form.getAttribute("aria-labelledby")!)!.textContent,
      ).toBe(hoursText("en", title));
    }
    await expectNoA11yViolations(el);
  });
});
