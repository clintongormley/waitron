import { userEvent } from "vitest/browser";
import { afterEach, expect, it } from "vitest";
import { LeaveDraft } from "./change-leave.js";
import { hoursText } from "../hours-ui/strings.js";
import { render } from "lit";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
afterEach(cleanup);

const dates = { startsOn: "2027-08-01", endsOn: "2027-08-10" };
const released = {
  year: 2027,
  from: "2027-08-09",
  through: dates.endsOn,
  days: 2,
  before: 10,
  after: 12,
};

it("keeps the shortened holiday and its retry id behind the cancellation question", async () => {
  const draft = new LeaveDraft(dates, async (day) => ({
    ...dates,
    preview:
      day === null ? [{ ...released, from: dates.startsOn, days: 10, after: 20 }] : [released],
  }));
  expect(draft.edit).toBeUndefined();
  await draft.select("2027-08-08");
  const shortened = draft.edit;
  expect(shortened).toEqual({ ...dates, lastDay: "2027-08-08", changeId: expect.any(String) });
  await draft.select(null);
  expect(draft.edit?.lastDay).toBeNull();
  expect(draft.edit?.changeId).not.toBe(shortened?.changeId);
  expect(draft.preview?.[0]?.after).toBe(20);
  draft.back();
  expect(draft.preview).toEqual([released]);
  expect(draft.edit).toEqual(shortened);
});

it("drops a late preview when the last day has moved outside the booking", async () => {
  const draft = new LeaveDraft(dates, async () => ({ ...dates, preview: [released] }));
  const earlier = draft.select("2027-08-08");
  await draft.select("2027-08-11");
  await earlier;
  expect(draft.invalid).toBe(true);
  expect(draft.preview).toBeUndefined();
  expect(draft.edit).toBeUndefined();
});

it("keeps a proposed end but never shows a balance calculated for a different booking range", async () => {
  const draft = new LeaveDraft(dates, async () => ({
    ...dates,
    endsOn: "2027-08-09",
    preview: [released],
  }));
  await draft.select("2027-08-08");
  expect(draft.conflict).toBe(true);
  expect(draft.preview).toBeUndefined();
  expect(draft.edit).toMatchObject({ ...dates, lastDay: "2027-08-08" });
});

it("offers only cancellation for a single day, even with no holiday balance", async () => {
  const one = { ...dates, endsOn: dates.startsOn };
  const draft = new LeaveDraft(one, async () => one);
  await draft.select(one.startsOn);
  expect(draft.edit).toBeUndefined();
  await draft.select(null);
  expect(draft.edit).toMatchObject({ ...one, lastDay: null });
  draft.back();
  expect(draft.edit).toBeUndefined();
});

it("previews the days released by Last day and clears the sum for an invalid day", async () => {
  const draft = new LeaveDraft(dates, async () => ({ ...dates, preview: [released] }));
  const root = await mount("<div></div>");
  let pending: Promise<void>;
  const draw = () =>
    render(
      draft.fields("en-GB", 2027, "Holidays left today", (day) => {
        pending = draft.select(day).then(() => {
          draw();
        });
      }),
      root,
    );
  draw();
  const field = root.querySelector("wt-input")!;
  expect(field).toBeTruthy();
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  expect(input.value).toBe(dates.endsOn);
  expect(root.querySelector("wt-sum-lines")).toBeNull();
  const enter = (value: string) => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return pending;
  };
  await enter("2027-08-08");
  expect(draft.edit?.lastDay).toBe("2027-08-08");
  const sum = root.querySelector("wt-sum-lines")!;
  await sum.updateComplete;
  expect(Array.from(sum.shadowRoot!.querySelectorAll("dd"), (n) => n.textContent.trim())).toEqual([
    "10 days",
    "+2 days",
    "12 days",
  ]);
  draft.attempted = true;
  await enter("2027-08-11");
  expect(root.querySelector("wt-sum-lines")).toBeNull();
  expect(field.error.replace(/\s/g, " ")).toBe("Outside 1 – 10 Aug 2027.");
  render(
    draft.fields("es-ES", 2027, "", () => {}),
    root,
  );
  expect(field.error.replace(/\s/g, " ")).toBe(
    hoursText("es-ES", "hours.leave_outside", { dates: "1–10 ago 2027" }),
  );
  draw();
  await enter("");
  expect(field.error).toBe("Enter a valid date.");
});

it("asks once about the whole holiday, then returns to the edited date on Back", async () => {
  const edits: unknown[] = [];
  const { root, input, field } = await openEditor({
    save: async (edit) => {
      edits.push(edit);
    },
    read: async (day) => ({
      ...dates,
      preview:
        day === null ? [{ ...released, from: dates.startsOn, days: 10, after: 20 }] : [released],
    }),
  });
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[data-save]")?.disabled,
  ).toBe(true);
  input.value = "2027-08-08";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await expect.poll(() => root.querySelector("wt-sum-lines")?.total).toBe("12 days");
  expect(root.querySelector("[data-save]")?.getAttribute("variant")).toBe("primary");
  expect(root.querySelector("wt-sum-lines")!.getBoundingClientRect().top).toBeGreaterThan(
    field.getBoundingClientRect().bottom,
  );
  const cancel = root.querySelector<HTMLElement>("[variant=danger]");
  expect(cancel?.textContent.trim()).toBe("Cancel all 10 days…");
  cancel!.click();
  await expect.poll(() => root.querySelectorAll("wt-modal").length).toBe(2);
  const question = root.querySelectorAll("wt-modal")[1]!;
  expect(question.heading).toBe("Cancel Ana's holiday?");
  expect(question.querySelector("wt-sum-lines")?.total).toBe("20 days");
  expect(question.querySelector("[variant=danger]")?.textContent.trim()).toBe("Cancel all 10 days");
  question.querySelector<HTMLElement>("[slot=cancel]")!.click();
  await expect.poll(() => root.querySelectorAll("wt-modal").length).toBe(1);
  expect(input.value).toBe("2027-08-08");
  expect(edits).toEqual([]);
  expect(root.querySelector("wt-sum-lines")?.total).toBe("12 days");
  root.querySelector<HTMLElement>("[data-save]")!.click();
  await expect
    .poll(() => edits)
    .toEqual([{ ...dates, lastDay: "2027-08-08", changeId: expect.any(String) }]);
});

it("submits a single day only after confirmation, without a second Save", async () => {
  const parent = await mount("<div></div>");
  const editor = document.createElement("wt-change-leave");
  const one = { ...dates, endsOn: dates.startsOn };
  const edits: unknown[] = [];
  Object.assign(editor, {
    booking: { ...one, displayName: "Ana Vega" },
    locale: "en-GB",
    cardYear: 2027,
    todayLabel: "Holidays left today",
    read: async () => ({
      ...one,
      preview: [{ ...released, from: one.startsOn, through: one.endsOn, days: 1, after: 11 }],
    }),
    save: async (edit: unknown) => {
      edits.push(edit);
    },
  });
  parent.append(editor);
  await editor.updateComplete;
  const root = editor.shadowRoot!;
  expect(root.querySelector("wt-input")).toBeNull();
  expect(root.textContent).not.toContain("Save");
  const button = root.querySelector<HTMLElement>("[variant=danger]");
  expect(button?.textContent.trim()).toBe("Cancel the day…");
  button!.click();
  await expect.poll(() => root.querySelectorAll("wt-modal").length).toBe(2);
  expect(edits).toEqual([]);
  root.querySelectorAll<HTMLElement>("[variant=danger]")[1]!.click();
  await expect.poll(() => edits).toEqual([{ ...one, lastDay: null, changeId: expect.any(String) }]);
});

type Editor = HTMLElementTagNameMap["wt-change-leave"];
async function openEditor(
  actions: Pick<Editor, "read"> & Partial<Pick<Editor, "save" | "booking">>,
) {
  const parent = await mount("<div></div>");
  const editor = document.createElement("wt-change-leave");
  Object.assign(editor, {
    booking: { ...dates, displayName: "Ana Vega" },
    locale: "en-GB",
    cardYear: 2027,
    todayLabel: "Holidays left today",
    ...actions,
  });
  parent.append(editor);
  await editor.updateComplete;
  const root = editor.shadowRoot!;
  const field = root.querySelector("wt-input")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  return { editor, root, input, field };
}

it("keeps a refused edit until Reload and closes if the booking has since gone", async () => {
  const latest = { ...dates, endsOn: "2027-08-09" };
  let gone = false;
  const { editor, root, input } = await openEditor({
    read: async (day?: string | null) => {
      if (gone) throw Object.assign(new Error(), { code: "absence.not_found" });
      return day === undefined ? latest : { ...dates, preview: [released] };
    },
    save: async () => {
      throw Object.assign(new Error(), { code: "absence.changed" });
    },
  });
  input.value = "2027-08-08";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  await expect.poll(() => save.disabled).toBe(false);
  save.click();
  const footer = root.querySelector("wt-form-actions")!;
  await expect.poll(() => footer.error).toContain("Someone changed these dates");
  expect(input.value).toBe("2027-08-08");
  expect(save.disabled).toBe(false);
  footer.querySelector<HTMLElement>("[data-reload]")!.focus();
  footer.querySelector<HTMLElement>("[data-reload]")!.click();
  await expect.poll(() => input.value).toBe("2027-08-09");
  expect(root.querySelector("wt-modal")!.shadowRoot!.activeElement?.localName).toBe("h2");
  expect(save.disabled).toBe(true);
  expect(footer.error).toBe("");
  expect(root.querySelector("wt-sum-lines")).toBeNull();
  gone = true;
  root.querySelector<HTMLElement>("[variant=danger]")!.click();
  await expect.poll(() => root.querySelectorAll("wt-modal").length).toBe(2);
  const question = root.querySelectorAll("wt-form-actions")[1]!;
  expect(question.error).toContain("Someone changed these dates");
  let closed = false;
  editor.addEventListener("wt-close", () => {
    closed = true;
  });
  question.querySelector<HTMLElement>("[data-reload]")!.click();
  await expect.poll(() => closed).toBe(true);
});

it("keeps the edited date and says so when the box refuses Cancel holiday or Reload", async () => {
  let refuseRead = true;
  const { root, input } = await openEditor({
    read: async (day?: string | null) => {
      if (refuseRead && typeof day !== "string") throw new Error();
      return { ...dates, preview: [released] };
    },
    save: async () => {
      throw Object.assign(new Error(), { code: "absence.changed" });
    },
  });
  input.value = "2027-08-08";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  await expect.poll(() => save.disabled).toBe(false);
  const footer = root.querySelector("wt-form-actions")!;
  const refused = "Request unsuccessful, please try again.";

  root.querySelector<HTMLElement>("[variant=danger]")!.click();
  await expect.poll(() => footer.error).toBe(refused);
  expect(root.querySelectorAll("wt-modal")).toHaveLength(1);
  save.click();
  await expect.poll(() => footer.error).toContain("Someone changed these dates");
  footer.querySelector<HTMLElement>("[data-reload]")!.click();
  await expect.poll(() => footer.error).toContain(refused);
  expect(input.value).toBe("2027-08-08");

  refuseRead = false;
  footer.querySelector<HTMLElement>("[data-reload]")!.click();
  await expect.poll(() => input.value).toBe(dates.endsOn);
  expect(footer.error).toBe("");
});

it("keeps Save available with the original dates when the preview finds a cancellation", async () => {
  const draft = new LeaveDraft(dates, async () => {
    throw Object.assign(new Error(), { code: "absence.not_found" });
  });
  await draft.select("2027-08-08");
  expect(draft.conflict).toBe(true);
  expect(draft.edit).toMatchObject({ ...dates, lastDay: "2027-08-08" });
});

it("recognises a conflict when the proposed last day is already past the new end", async () => {
  const draft = new LeaveDraft(dates, async (day) => {
    if (day) throw Object.assign(new Error(), { code: "management.request_invalid" });
    return { ...dates, endsOn: "2027-08-07" };
  });
  await draft.select("2027-08-08");
  expect(draft.conflict).toBe(true);
  expect(draft.edit).toMatchObject({ ...dates, lastDay: "2027-08-08" });
  expect(draft.preview).toBeUndefined();
});

it("does not blame another editor for an invalid preview with unchanged dates", async () => {
  const refusal = Object.assign(new Error(), { code: "management.request_invalid" });
  const draft = new LeaveDraft(dates, async (day) => {
    if (day) throw refusal;
    return dates;
  });
  await expect(draft.select("2027-08-08")).rejects.toBe(refusal);
  expect(draft.conflict).toBe(false);
  expect(draft.edit).toBeUndefined();
});

it("retries the same last day after a failed preview", async () => {
  let rejectRead!: (error: Error) => void;
  const current = new Promise<never>((_, reject) => {
    rejectRead = reject;
  });
  let attempt = 0;
  const { editor, root, input } = await openEditor({
    read: async (day) => {
      if (day !== "2027-08-08" || !attempt++) return current;
      if (attempt === 2) throw { code: "connection.failed" };
      return { ...dates, preview: [released] };
    },
  });
  input.value = "2027-08-08";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await editor.updateComplete;
  const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  const footer = root.querySelector("wt-form-actions")!;
  const waiting = save.loading;
  rejectRead(new Error());
  const panel = () => root.querySelector("[data-first-read-failed]");
  const reason = () => panel()?.querySelector('[role="alert"]')?.textContent?.trim();
  await expect.poll(reason).toBe("The holiday figures could not be loaded.");
  panel()!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(reason).toBe("Can't reach the box.");
  expect(input.value).toBe("2027-08-08");
  expect(save.disabled).toBe(true);
  panel()!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(() => save.disabled).toBe(false);
  expect(panel()).toBeNull();
  expect(footer.error).toBe("");
  expect(waiting).toBe(true);
  expect(root.querySelector("wt-sum-lines")?.total).toBe("12 days");
});

it("does not report a failed read for a superseded date", async () => {
  const draft = new LeaveDraft(dates, async (day) => {
    if (day === "2027-08-07") throw new Error("obsolete");
    return { ...dates, preview: [released] };
  });
  const first = draft.select("2027-08-07");
  await draft.select("2027-08-08");
  await expect(first).resolves.toBeUndefined();
  expect(draft.edit?.lastDay).toBe("2027-08-08");
});

it("keeps the other date segments while replacing one part of Last day", async () => {
  const { root, input } = await openEditor({ read: async () => dates });
  input.focus();
  await userEvent.keyboard("{Backspace}");
  expect(input.validity.badInput).toBe(true);
  const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  expect(save.disabled).toBe(false);
  expect(save.variant).toBe("primary");
  expect(root.querySelector("wt-input")?.error).toBe("");
  save.click();
  await expect.poll(() => save.disabled).toBe(true);
  expect(root.querySelector("wt-input")?.error).toBe("Enter a valid date.");
  expect(input.matches(":focus")).toBe(true);
});

it("saves a valid shortening with Enter and shows the pending save", async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const edits: unknown[] = [];
  const { root, input } = await openEditor({
    read: async () => ({ ...dates, preview: [released] }),
    save: async (edit) => {
      edits.push(edit);
      await pending;
    },
  });
  const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  input.value = "2027-08-08";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await expect.poll(() => save.disabled).toBe(false);
  input.focus();
  await userEvent.keyboard("{Enter}");
  const loading = save.loading && !save.disabled;
  finish();
  expect(edits).toEqual([{ ...dates, lastDay: "2027-08-08", changeId: expect.any(String) }]);
  expect(loading).toBe(true);
});

it("keeps a visible gap above January in the cancellation question", async () => {
  const { root, editor } = await openEditor({
    read: async () => ({ ...dates, preview: [released, { ...released, year: 2028 }] }),
  });
  const cancel = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[variant=danger]")!;
  cancel.click();
  await editor.updateComplete;
  expect.soft(cancel.loading && !cancel.disabled).toBe(true);
  await expect.poll(() => root.querySelectorAll("wt-sum-lines").length).toBe(2);
  const [a, b] = Array.from(root.querySelectorAll("wt-sum-lines"), (x) =>
    x.getBoundingClientRect(),
  );
  expect(b!.top - a!.bottom).toBeGreaterThan(0);
});

it.each([
  ["sick_leave", "sick leave"],
  ["leave", "leave"],
  ["unpaid", "unpaid leave"],
] as const)("releases calendar days for %s without holiday balances", async (kind, label) => {
  const { root, input } = await openEditor({
    booking: { ...dates, kind, displayName: "Ana Vega" },
    read: async () => dates,
  });
  expect(root.querySelector("wt-modal")?.heading).toBe("Change " + label);
  input.value = "2027-08-09";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  const releasedLine = (scope: ParentNode) => {
    const sum = scope.querySelector("wt-sum-lines");
    return [sum?.lines.map(({ label, value }) => [label.replace(/\s/g, " "), value]), sum?.total];
  };
  await expect
    .poll(() => releasedLine(root))
    .toEqual([[["No longer on leave: 10 Aug 2027", "1 day"]], ""]);
  root.querySelector<HTMLElement>("[variant=danger]")!.click();
  await expect.poll(() => root.querySelectorAll("wt-modal").length).toBe(2);
  const question = root.querySelectorAll("wt-modal")[1]!;
  expect(question.heading).toBe("Cancel Ana's " + label + "?");
  expect(releasedLine(question)).toEqual([
    [["No longer on leave: 1 – 10 Aug 2027", "10 days"]],
    "",
  ]);
});

it("names the leave dates when a sick leave read fails", async () => {
  const { root, input } = await openEditor({
    booking: { ...dates, kind: "sick_leave", displayName: "Ana" },
    read: async () => {
      throw new Error();
    },
  });
  input.value = "2027-08-09";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await expect
    .poll(() => root.querySelector('[role="alert"]')?.textContent?.trim())
    .toBe("The leave dates could not be loaded.");
});
