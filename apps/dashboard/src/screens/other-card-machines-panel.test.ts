import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import type { OtherCardMachinesView } from "../api/payments-api.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { OtherCardMachinesPanel } from "./other-card-machines-panel.js";
import "./other-card-machines-panel.js";

const stored: OtherCardMachinesView = {
  otherCardMachines: [
    { id: "m1", name: "Bar terminal", paysInto: "other" },
    { id: "m2", name: "Terrace", paysInto: "connected_account" },
  ],
  revision: 3,
};

function rig(view: OtherCardMachinesView = stored) {
  const liveData = new LiveData();
  const state = { view: structuredClone(view) };
  const api = {
    liveData,
    getOtherCardMachines: vi.fn(async () => structuredClone(state.view)),
    saveOtherCardMachines: vi.fn(
      async (edit: {
        otherCardMachines: { id?: string; name: string; paysInto: string }[];
        revision: number;
      }) => {
        state.view = {
          otherCardMachines: edit.otherCardMachines.map((machine, index) => ({
            ...machine,
            id: machine.id ?? `new-${index}`,
          })) as OtherCardMachinesView["otherCardMachines"],
          revision: edit.revision + 1,
        };
        return structuredClone(state.view);
      },
    ),
  };
  return { api, liveData, state };
}

async function mount(r = rig(), sumUpConnected = true) {
  setLocale("en");
  const { el } = await mountWidget<OtherCardMachinesPanel>("dashboard-other-card-machines", {
    api: r.api as unknown as DashboardApi,
    sumUpConnected,
  });
  await expect.element(page.getByRole("heading", { name: "Other card machines" })).toBeVisible();
  return { el, ...r };
}

const save = () => page.getByRole("button", { name: "Save", exact: true });
const row = (name: string) => page.getByRole("group", { name, exact: true });
const nameField = (group: ReturnType<typeof row>) => group.getByRole("textbox", { name: "Name" });

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

it("lists the stored machines and keeps Save quiet until the list changes", async () => {
  await mount();
  await expect.element(nameField(row("Bar terminal"))).toHaveValue("Bar terminal");
  await expect.element(nameField(row("Terrace"))).toHaveValue("Terrace");
  await expect.element(save()).toBeDisabled();
  await nameField(row("Terrace")).fill("Terrace 2");
  await expect.element(save()).toBeEnabled();
  await nameField(row("Terrace 2")).fill("Terrace");
  await expect.element(save()).toBeDisabled();
});

it("says so when there are no machines yet", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const answer = gate<OtherCardMachinesView>();
  const r = rig();
  r.api.getOtherCardMachines.mockReturnValue(answer.promise);
  const { el } = await mount(r);
  expect(el.shadowRoot!.querySelector(".empty-read-message")).toBeNull();
  await vi.advanceTimersByTimeAsync(350);
  expect(el.shadowRoot!.querySelector("wt-placeholder")).not.toBeNull();
  const shapes = el.shadowRoot!.querySelector(".settings-card .read-list-shapes")!;
  expect(getComputedStyle(shapes).borderTopWidth).toBe("0px");
  await vi.advanceTimersByTimeAsync(4_750);
  const shape = el.shadowRoot!.querySelector("wt-placeholder")!.getBoundingClientRect();
  const notice = el.shadowRoot!.querySelector('[data-stage="waiting"]')!.getBoundingClientRect();
  expect(notice.top).toBeCloseTo(shape.top);
  answer.resolve({ otherCardMachines: [], revision: 0 });
  await expect.element(page.getByText("No other card machines yet.")).toBeVisible();
  await expect.element(save()).toBeDisabled();
});

it("saves an added, a renamed and a removed machine in one body", async () => {
  const { api } = await mount();
  await nameField(row("Bar terminal")).fill("Bar");
  await row("Terrace").getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Add a machine" }).click();
  const added = row("New machine");
  await nameField(added).fill("Spare");
  await save().click();
  await vi.waitFor(() => expect(api.saveOtherCardMachines).toHaveBeenCalledTimes(1));
  expect(api.saveOtherCardMachines).toHaveBeenCalledWith({
    otherCardMachines: [
      { id: "m1", name: "Bar", paysInto: "other" },
      { name: "Spare", paysInto: "other" },
    ],
    revision: 3,
  });
  await expect.element(save()).toBeDisabled();
  await expect.element(nameField(row("Spare"))).toHaveValue("Spare");
});

it("sends where a machine's payments go", async () => {
  const { api, el } = await mount();
  const combobox = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
    "wt-combobox[name='paysInto-0']",
  )!;
  expect(combobox.value).toBe("other");
  combobox.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "connected_account" },
      bubbles: true,
      composed: true,
    }),
  );
  await save().click();
  await vi.waitFor(() => expect(api.saveOtherCardMachines).toHaveBeenCalledTimes(1));
  expect(api.saveOtherCardMachines.mock.calls[0]![0].otherCardMachines[0]).toEqual({
    id: "m1",
    name: "Bar terminal",
    paysInto: "connected_account",
  });
});

it("notes a SumUp-account machine while SumUp is not connected", async () => {
  await mount(rig(), false);
  const note = "SumUp is not connected, so its payments are recorded as another bank's.";
  await expect.element(row("Terrace").getByText(note)).toBeVisible();
  await expect.element(row("Bar terminal").getByText(note)).not.toBeInTheDocument();
});

it("shows no note while SumUp is connected", async () => {
  await mount(rig(), true);
  await expect
    .element(page.getByText("SumUp is not connected", { exact: false }))
    .not.toBeInTheDocument();
});

it("checks blank and repeated names on Save and sends nothing", async () => {
  const { api } = await mount();
  await page.getByRole("button", { name: "Add a machine" }).click();
  await nameField(row("Terrace")).fill(" bar TERMINAL ");
  await save().click();
  const blank = nameField(row("New machine"));
  await expect.element(blank).toHaveAttribute("aria-invalid", "true");
  expect((blank.element().getRootNode() as ShadowRoot).querySelector("[data-error]")).toBeNull();
  await expect.element(page.getByText("Another machine already has this name.")).toBeVisible();
  await expect.element(page.getByText("2 fields are not valid.")).toBeVisible();
  await expect.element(save()).toBeDisabled();
  expect(api.saveOtherCardMachines).not.toHaveBeenCalled();
  await nameField(row("bar TERMINAL")).fill("Terrace");
  await expect.element(save()).toBeDisabled();
  await nameField(row("New machine")).fill("Spare");
  await expect.element(save()).toBeEnabled();
  await expect.element(page.getByText(/fields? (?:is|are) not valid\./)).not.toBeInTheDocument();
});

it("puts a name refusal under that row's name", async () => {
  const r = rig();
  r.api.saveOtherCardMachines.mockRejectedValueOnce({
    code: "management.request_invalid",
    params: { field: "otherCardMachines.1.name" },
  });
  await mount(r);
  await nameField(row("Terrace")).fill("Terrace 2");
  await save().click();
  const refusal = "This name wasn’t accepted.";
  await expect.element(row("Terrace 2").getByText(refusal)).toBeVisible();
  await expect.element(row("Bar terminal").getByText(refusal)).not.toBeInTheDocument();
  await expect.element(page.getByText("1 field is not valid.")).toBeVisible();
  await expect.element(save()).toBeEnabled();
  await nameField(row("Terrace 2")).fill("Terrace 3");
  await expect.element(page.getByText(refusal)).not.toBeInTheDocument();
});

it("puts any other refusal at the bottom and keeps the draft", async () => {
  const r = rig();
  r.api.saveOtherCardMachines.mockRejectedValueOnce({
    code: "management.request_invalid",
    params: { field: "otherCardMachines.0.id" },
  });
  await mount(r);
  await nameField(row("Terrace")).fill("Terrace 2");
  await save().click();
  await expect.element(page.getByText("The request contains invalid information.")).toBeVisible();
  await expect.element(nameField(row("Terrace 2"))).toHaveValue("Terrace 2");
  await expect.element(save()).toBeEnabled();
});

it("takes a new revision from a live update without losing an edit in progress", async () => {
  const r = rig();
  const { api, liveData, state } = await mount(r);
  await nameField(row("Terrace")).fill("Terrace 2");
  state.view = { ...state.view, revision: 4 };
  liveData.invalidate([{ type: "settings.payments" }]);
  await vi.waitFor(() => expect(api.getOtherCardMachines).toHaveBeenCalledTimes(2));
  await expect.element(nameField(row("Terrace 2"))).toHaveValue("Terrace 2");
  await save().click();
  await vi.waitFor(() => expect(api.saveOtherCardMachines).toHaveBeenCalledTimes(1));
  expect(api.saveOtherCardMachines.mock.calls[0]![0].revision).toBe(4);
});

it("follows a live update while nothing is being edited", async () => {
  const { api, liveData, state } = await mount();
  state.view = {
    otherCardMachines: [{ id: "m1", name: "Bar", paysInto: "other" }],
    revision: 4,
  };
  liveData.invalidate([{ type: "settings.payments" }]);
  await vi.waitFor(() => expect(api.getOtherCardMachines).toHaveBeenCalledTimes(2));
  await expect.element(nameField(row("Bar"))).toHaveValue("Bar");
  await expect.element(page.getByRole("group", { name: "Terrace" })).not.toBeInTheDocument();
  await expect.element(save()).toBeDisabled();
});

it("keeps the edit and asks for a check when someone else changed the list", async () => {
  const r = rig();
  r.api.saveOtherCardMachines.mockImplementationOnce(async () => {
    r.state.view = {
      otherCardMachines: [
        { id: "m1", name: "Bar", paysInto: "other" },
        { id: "m3", name: "Patio", paysInto: "other" },
      ],
      revision: 5,
    };
    throw { code: "settings.out_of_date", params: { revision: 5 } };
  });
  const { api } = await mount(r);
  await page.getByRole("button", { name: "Add a machine" }).click();
  await nameField(row("New machine")).fill("Spare");
  await save().click();
  await expect.element(page.getByText("The list changed while you were editing.")).toBeVisible();
  await expect.element(page.getByRole("group", { name: "Terrace" })).not.toBeInTheDocument();
  await expect.element(nameField(row("Spare"))).toHaveValue("Spare");
  await expect.element(nameField(row("Bar"))).toHaveValue("Bar");
  await save().click();
  await vi.waitFor(() => expect(api.saveOtherCardMachines).toHaveBeenCalledTimes(2));
  expect(api.saveOtherCardMachines.mock.calls[1]![0]).toEqual({
    otherCardMachines: [
      { id: "m1", name: "Bar", paysInto: "other" },
      { name: "Spare", paysInto: "other" },
      { id: "m3", name: "Patio", paysInto: "other" },
    ],
    revision: 5,
  });
});

function refuseAsOutOfDate(r: ReturnType<typeof rig>, latest: OtherCardMachinesView) {
  r.api.saveOtherCardMachines.mockImplementationOnce(async () => {
    r.state.view = latest;
    throw { code: "settings.out_of_date", params: { revision: latest.revision } };
  });
}
const refreshed = () => page.getByText("The list changed while you were editing.");

it("keeps another manager's change to a field of a machine this manager renamed", async () => {
  const r = rig();
  refuseAsOutOfDate(r, {
    otherCardMachines: [
      { id: "m1", name: "Bar terminal", paysInto: "connected_account" },
      { id: "m2", name: "Terrace", paysInto: "other" },
    ],
    revision: 5,
  });
  const { api } = await mount(r);
  await nameField(row("Bar terminal")).fill("Bar");
  await save().click();
  await expect.element(refreshed()).toBeVisible();
  await save().click();
  await vi.waitFor(() => expect(api.saveOtherCardMachines).toHaveBeenCalledTimes(2));
  expect(api.saveOtherCardMachines.mock.calls[1]![0]).toEqual({
    otherCardMachines: [
      { id: "m1", name: "Bar", paysInto: "connected_account" },
      { id: "m2", name: "Terrace", paysInto: "other" },
    ],
    revision: 5,
  });
});

it("keeps a machine renamed here that someone else removed, as a new machine", async () => {
  const r = rig();
  refuseAsOutOfDate(r, {
    otherCardMachines: [{ id: "m1", name: "Bar terminal", paysInto: "other" }],
    revision: 5,
  });
  const { api } = await mount(r);
  await row("Bar terminal").getByRole("button", { name: "Remove" }).click();
  await nameField(row("Terrace")).fill("Terrace 2");
  await save().click();
  await expect.element(refreshed()).toBeVisible();
  await expect.element(nameField(row("Terrace 2"))).toHaveValue("Terrace 2");
  await expect.element(page.getByRole("group", { name: "Bar terminal" })).not.toBeInTheDocument();
  await save().click();
  await vi.waitFor(() => expect(api.saveOtherCardMachines).toHaveBeenCalledTimes(2));
  expect(api.saveOtherCardMachines.mock.calls[1]![0]).toEqual({
    otherCardMachines: [{ name: "Terrace 2", paysInto: "connected_account" }],
    revision: 5,
  });
});

it("shows the newest list once the manager undoes their edit", async () => {
  const { api, liveData, state } = await mount();
  await nameField(row("Terrace")).fill("Terrace 2");
  state.view = { otherCardMachines: [{ id: "m1", name: "Bar", paysInto: "other" }], revision: 4 };
  liveData.invalidate([{ type: "settings.payments" }]);
  await vi.waitFor(() => expect(api.getOtherCardMachines).toHaveBeenCalledTimes(2));
  await expect.element(nameField(row("Terrace 2"))).toHaveValue("Terrace 2");
  await nameField(row("Terrace 2")).fill("Terrace");
  await expect.element(nameField(row("Bar"))).toHaveValue("Bar");
  await expect.element(page.getByRole("group", { name: "Terrace" })).not.toBeInTheDocument();
  await expect.element(save()).toBeDisabled();
});

it("keeps the newest revision when a reload after a refused save answers an older one", async () => {
  const r = rig();
  const { api, liveData, state } = await mount(r);
  await nameField(row("Terrace")).fill("Terrace 2");
  state.view = {
    otherCardMachines: [
      ...stored.otherCardMachines,
      { id: "m3", name: "Patio", paysInto: "other" },
    ],
    revision: 5,
  };
  liveData.invalidate([{ type: "settings.payments" }]);
  await vi.waitFor(() => expect(api.getOtherCardMachines).toHaveBeenCalledTimes(2));
  api.getOtherCardMachines.mockResolvedValueOnce({ ...structuredClone(stored), revision: 4 });
  api.saveOtherCardMachines.mockRejectedValueOnce({
    code: "settings.out_of_date",
    params: { revision: 5 },
  });
  await save().click();
  await expect.element(refreshed()).toBeVisible();
  await expect.element(nameField(row("Patio"))).toHaveValue("Patio");
  await save().click();
  await vi.waitFor(() => expect(api.saveOtherCardMachines).toHaveBeenCalledTimes(2));
  expect(api.saveOtherCardMachines.mock.calls[1]![0]).toEqual({
    otherCardMachines: [
      { id: "m1", name: "Bar terminal", paysInto: "other" },
      { id: "m2", name: "Terrace 2", paysInto: "connected_account" },
      { id: "m3", name: "Patio", paysInto: "other" },
    ],
    revision: 5,
  });
});

it("keeps keyboard focus in a name field when only the revision moves", async () => {
  const { el, api, liveData, state } = await mount();
  await nameField(row("Terrace")).click();
  const focused = el.shadowRoot!.activeElement;
  expect(focused?.getAttribute("name")).toBe("name-1");
  state.view = { ...state.view, revision: 4 };
  liveData.invalidate([{ type: "settings.payments" }]);
  await vi.waitFor(() => expect(api.getOtherCardMachines).toHaveBeenCalledTimes(2));
  await el.updateComplete;
  expect(el.shadowRoot!.activeElement).toBe(focused);
  await nameField(row("Terrace")).fill("Terrace 2");
  await save().click();
  await vi.waitFor(() => expect(api.saveOtherCardMachines).toHaveBeenCalledTimes(1));
  expect(api.saveOtherCardMachines.mock.calls[0]![0].revision).toBe(4);
});

function refuseSecondName(r: ReturnType<typeof rig>) {
  r.api.saveOtherCardMachines.mockRejectedValueOnce({
    code: "management.request_invalid",
    params: { field: "otherCardMachines.1.name" },
  });
}
const nameRefusal = "This name wasn’t accepted.";
const fixFields = () => page.getByText(/fields? (?:is|are) not valid\./);

it("clears a refused name's correction message when its machine is removed", async () => {
  const r = rig();
  refuseSecondName(r);
  await mount(r);
  await nameField(row("Terrace")).fill("Terrace 2");
  await save().click();
  await expect.element(fixFields()).toBeVisible();
  await row("Terrace 2").getByRole("button", { name: "Remove" }).click();
  await expect.element(fixFields()).not.toBeInTheDocument();
  await expect.element(page.getByText(nameRefusal)).not.toBeInTheDocument();
});

it("keeps a refused name marked while only where its payments go changes", async () => {
  const r = rig();
  refuseSecondName(r);
  const { el } = await mount(r);
  await nameField(row("Terrace")).fill("Terrace 2");
  await save().click();
  await expect.element(row("Terrace 2").getByText(nameRefusal)).toBeVisible();
  el.shadowRoot!.querySelector("wt-combobox[name='paysInto-1']")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "other" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  await expect.element(row("Terrace 2").getByText(nameRefusal)).toBeVisible();
  await expect.element(fixFields()).toBeVisible();
});

it("shows Spanish wording", async () => {
  const r = rig();
  setLocale("es");
  await mountWidget<OtherCardMachinesPanel>("dashboard-other-card-machines", {
    api: r.api as unknown as DashboardApi,
    sumUpConnected: false,
  });
  await expect
    .element(page.getByRole("heading", { name: es["other_card_machines.heading"] }))
    .toBeVisible();
  await expect
    .element(page.getByRole("button", { name: es["other_card_machines.add"] }))
    .toBeVisible();
});

async function atWidth(width: number, check: () => Promise<void>) {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, 800);
  try {
    await check();
  } finally {
    await page.viewport(before.width, before.height);
  }
}

function rowParts(el: OtherCardMachinesPanel, index: number) {
  const group = el.shadowRoot!.querySelectorAll<HTMLElement>(".row")[index]!;
  const box = (selector: string) => group.querySelector(selector)?.getBoundingClientRect();
  return {
    row: group.getBoundingClientRect(),
    name: box("wt-input")!,
    paysInto: box("wt-combobox")!,
    remove: box("wt-button")!,
    nameField: group
      .querySelector("wt-input")!
      .shadowRoot!.querySelector(".field")!
      .getBoundingClientRect(),
    note: box(".muted"),
  };
}

it("starts the name, the dropdown and Remove on one line while the name shows an error", async () => {
  await atWidth(1280, async () => {
    const { el } = await mount(rig(), false);
    await nameField(row("Bar terminal")).fill(" ");
    await save().click();
    const blank = nameField(row("New machine"));
    const native = blank.element() as HTMLInputElement;
    expect(native.required).toBe(true);
    const root = native.getRootNode() as ShadowRoot;
    await expect.poll(() => root.activeElement).toBe(native);
    expect(root.querySelector("[data-error]")).toBeNull();
    const parts = rowParts(el, 0);
    expect(parts.paysInto.top).toBe(parts.name.top);
    expect(parts.remove.top - parts.nameField.top).toBeGreaterThan(0);
    expect(parts.remove.top - parts.nameField.top).toBe(
      parts.nameField.bottom - parts.remove.bottom,
    );
    const noted = rowParts(el, 1);
    expect(noted.remove.top - noted.nameField.top).toBe(parts.remove.top - parts.nameField.top);
    expect(noted.note!.top).toBeGreaterThan(noted.remove.bottom);
  });
});

it("puts the note under its dropdown and keeps machines apart on a phone", async () => {
  await atWidth(390, async () => {
    const { el } = await mount(rig(), false);
    const first = rowParts(el, 0);
    const noted = rowParts(el, 1);
    expect(noted.note!.top).toBeGreaterThan(noted.paysInto.bottom);
    expect(noted.remove.top).toBeGreaterThan(noted.note!.bottom);
    expect(noted.remove.width).toBeLessThan(noted.row.width);
    expect(noted.row.top - first.row.bottom).toBeGreaterThan(
      first.paysInto.top - first.name.bottom,
    );
  });
});

it("sets Add a machine apart from the last machine on a phone as the machines are set apart", async () => {
  await atWidth(390, async () => {
    const { el } = await mount();
    const first = rowParts(el, 0);
    const second = rowParts(el, 1);
    const footer = el.shadowRoot!.querySelector<HTMLElement>("wt-form-actions")!;
    const add = footer.querySelector("wt-button")!.getBoundingClientRect();
    expect(getComputedStyle(footer).borderTopStyle).toBe("solid");
    expect(getComputedStyle(footer).borderTopColor).toBe(
      getComputedStyle(el.shadowRoot!.querySelectorAll<HTMLElement>(".row")[1]!).borderTopColor,
    );
    expect(add.top - second.row.bottom).toBe(second.name.top - first.row.bottom);
  });
});

it("keeps Add a machine without a line above it on a wide page", async () => {
  await atWidth(1280, async () => {
    const { el } = await mount();
    const footer = el.shadowRoot!.querySelector<HTMLElement>("wt-form-actions")!;
    expect(getComputedStyle(footer).borderTopStyle).toBe("none");
  });
});

it("keeps Add a machine and Save inside the bordered box, on one line, Add on the left", async () => {
  await atWidth(1280, async () => {
    const { el } = await mount();
    const root = el.shadowRoot!;
    const box = root.querySelector<HTMLElement>(".settings-card")!;
    expect(getComputedStyle(box).borderTopStyle).toBe("solid");
    expect(box.querySelector("h2")).toBeNull();
    const actions = box.querySelector<HTMLElement>("wt-form-actions")!;
    expect(getComputedStyle(actions).position).not.toBe("sticky");
    box.style.setProperty("--wt-form-actions-in-place", "false");
    expect(getComputedStyle(actions).position).toBe("static");
    box.style.removeProperty("--wt-form-actions-in-place");
    const buttons = [...actions.querySelectorAll("wt-button")];
    const add = buttons.find((b) => b.textContent?.trim() === "Add a machine")!;
    const saveButton = buttons.find((b) => b.textContent?.trim() === "Save")!;
    const outer = box.getBoundingClientRect();
    const a = add.getBoundingClientRect();
    const s = saveButton.getBoundingClientRect();
    for (const r of [a, s]) {
      expect(r.left).toBeGreaterThanOrEqual(outer.left);
      expect(r.right).toBeLessThanOrEqual(outer.right);
      expect(r.top).toBeGreaterThanOrEqual(outer.top);
      expect(r.bottom).toBeLessThanOrEqual(outer.bottom);
    }
    expect(a.left).toBeLessThan(s.left);
    expect(a.top).toBe(s.top);
  });
});

it("draws the empty-list line inside the box, above its buttons", async () => {
  const { el } = await mount(rig({ otherCardMachines: [], revision: 0 }));
  await expect.element(page.getByText("No other card machines yet.")).toBeVisible();
  const box = el.shadowRoot!.querySelector<HTMLElement>(".settings-card")!;
  const empty = [...box.querySelectorAll("p")].find(
    (p) => p.textContent === "No other card machines yet.",
  )!;
  expect(empty).toBeDefined();
  expect(empty.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    box.querySelector("wt-form-actions")!.getBoundingClientRect().top,
  );
});

it("draws the empty-list line in muted text without an introduction", async () => {
  const { el } = await mount(rig({ otherCardMachines: [], revision: 0 }));
  await expect.element(page.getByText("No other card machines yet.")).toBeVisible();
  const root = el.shadowRoot!;
  const empty = [...root.querySelectorAll("p")].find(
    (p) => p.textContent === "No other card machines yet.",
  )!;
  expect(root.querySelector("h2 + p")).toBeNull();
  const probe = document.createElement("span");
  probe.style.color = "var(--wt-color-text-muted)";
  empty.append(probe);
  expect(getComputedStyle(empty).color).toBe(getComputedStyle(probe).color);
  expect(getComputedStyle(empty).color).not.toBe(getComputedStyle(root.querySelector("h2")!).color);
});

it("names each Remove after its machine, and a machine not yet named as new", async () => {
  await mount();
  await expect
    .element(page.getByRole("button", { name: "Remove Bar terminal", exact: true }))
    .toBeVisible();
  await expect.element(row("Bar terminal").getByText("Remove", { exact: true })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Remove Terrace", exact: true }))
    .toBeVisible();
  await page.getByRole("button", { name: "Add a machine" }).click();
  await expect
    .element(page.getByRole("button", { name: "Remove new machine", exact: true }))
    .toBeVisible();
});

it("names each Remove in Spanish", async () => {
  const r = rig();
  setLocale("es");
  await mountWidget<OtherCardMachinesPanel>("dashboard-other-card-machines", {
    api: r.api as unknown as DashboardApi,
    sumUpConnected: true,
  });
  await expect
    .element(
      page.getByRole("button", {
        name: es["other_card_machines.remove"].replace("{name}", "Bar terminal"),
        exact: true,
      }),
    )
    .toBeVisible();
  await page.getByRole("button", { name: es["other_card_machines.add"] }).click();
  await expect
    .element(page.getByRole("button", { name: es["other_card_machines.remove_new"], exact: true }))
    .toBeVisible();
});

function gate<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ready, fail) => {
    resolve = ready;
    reject = fail;
  });
  return { promise, resolve, reject };
}
const notConnected = () =>
  page.getByText("This browser could not connect to Waitron.", { exact: false });
const loading = (el: OtherCardMachinesPanel) => el.shadowRoot!.querySelector("wt-placeholder");

it("retries the list from its failed-load panel in place of the loading shapes", async () => {
  const r = rig();
  r.api.getOtherCardMachines.mockRejectedValueOnce({ code: "connection.failed" });
  const { el } = await mount(r);
  await expect.element(page.getByText("Can't reach the box.", { exact: true })).toBeVisible();
  expect(loading(el)).toBeNull();
  await expect.element(page.getByRole("textbox", { name: "Name" })).not.toBeInTheDocument();
  await expect.element(save()).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.element(nameField(row("Bar terminal"))).toHaveValue("Bar terminal");
  await expect.element(save()).toBeVisible();
  expect(r.api.getOtherCardMachines).toHaveBeenCalledTimes(2);
});

it("keeps the newer list when a live update answers with an older revision", async () => {
  const { api, liveData } = await mount();
  api.getOtherCardMachines.mockResolvedValueOnce({
    otherCardMachines: [{ id: "m1", name: "Old name", paysInto: "other" }],
    revision: 2,
  });
  liveData.invalidate([{ type: "settings.payments" }]);
  await vi.waitFor(() => expect(api.getOtherCardMachines).toHaveBeenCalledTimes(2));
  await api.getOtherCardMachines.mock.results[1]!.value;
  await new Promise(requestAnimationFrame);
  await expect.element(nameField(row("Bar terminal"))).toHaveValue("Bar terminal");
  await expect.element(page.getByRole("group", { name: "Old name" })).not.toBeInTheDocument();
});

it("says so when the list cannot be read again after someone else changed it", async () => {
  const r = rig();
  r.api.saveOtherCardMachines.mockRejectedValueOnce({
    code: "settings.out_of_date",
    params: { revision: 4 },
  });
  const { api } = await mount(r);
  api.getOtherCardMachines.mockRejectedValueOnce({ code: "connection.failed" });
  await nameField(row("Terrace")).fill("Terrace 2");
  await save().click();
  await expect.element(notConnected()).toBeVisible();
  await expect.element(refreshed()).not.toBeInTheDocument();
  await expect.element(nameField(row("Terrace 2"))).toHaveValue("Terrace 2");
});

it("keeps where a moved machine's payments go when someone else renamed it", async () => {
  const r = rig();
  refuseAsOutOfDate(r, {
    otherCardMachines: [
      { id: "m1", name: "Bar", paysInto: "other" },
      { id: "m2", name: "Terrace", paysInto: "connected_account" },
    ],
    revision: 5,
  });
  const { api, el } = await mount(r);
  el.shadowRoot!.querySelector("wt-combobox[name='paysInto-0']")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "connected_account" } }),
  );
  await save().click();
  await expect.element(refreshed()).toBeVisible();
  await save().click();
  await vi.waitFor(() => expect(api.saveOtherCardMachines).toHaveBeenCalledTimes(2));
  expect(api.saveOtherCardMachines.mock.calls[1]![0].otherCardMachines[0]).toEqual({
    id: "m1",
    name: "Bar",
    paysInto: "connected_account",
  });
});

it("sends one save when Save is pressed twice before the panel redraws", async () => {
  const r = rig();
  const written = gate<OtherCardMachinesView>();
  r.api.saveOtherCardMachines.mockReturnValueOnce(written.promise);
  const { api } = await mount(r);
  await nameField(row("Terrace")).fill("Terrace 2");
  const button = save().element() as HTMLElement;
  button.click();
  button.click();
  expect(api.saveOtherCardMachines).toHaveBeenCalledOnce();
  written.resolve({ ...structuredClone(stored), revision: 4 });
  await expect.element(save()).toBeDisabled();
});

it("takes no change into the list while a save is being sent", async () => {
  const r = rig();
  const written = gate<OtherCardMachinesView>();
  r.api.saveOtherCardMachines.mockReturnValueOnce(written.promise);
  const { el } = await mount(r);
  await nameField(row("Terrace")).fill("Terrace 2");
  await save().click();
  const name = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
    "wt-input[name='name-0']",
  )!;
  name.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Changed" } }));
  await el.updateComplete;
  expect(name.value).toBe("Bar terminal");
  written.resolve({
    otherCardMachines: [
      stored.otherCardMachines[0]!,
      { id: "m2", name: "Terrace 2", paysInto: "connected_account" },
    ],
    revision: 4,
  });
  await expect.element(nameField(row("Terrace 2"))).toHaveValue("Terrace 2");
  await expect.element(nameField(row("Bar terminal"))).toHaveValue("Bar terminal");
  await expect.element(save()).toBeDisabled();
});

async function leaveDuringSave(written: Promise<OtherCardMachinesView>) {
  const r = rig();
  r.api.saveOtherCardMachines.mockReturnValueOnce(written);
  const { el, api } = await mount(r);
  const host = el.parentElement!;
  await nameField(row("Terrace")).fill("Terrace 2");
  await save().click();
  el.remove();
  const reread = gate<OtherCardMachinesView>();
  api.getOtherCardMachines.mockReturnValueOnce(reread.promise);
  host.appendChild(el);
  await vi.waitFor(() => expect(loading(el)?.checkVisibility()).toBe(true));
  return { el, reread };
}

it("does not show a save that finishes after the panel was left and opened again", async () => {
  const written = gate<OtherCardMachinesView>();
  const { el, reread } = await leaveDuringSave(written.promise);
  written.resolve({ ...structuredClone(stored), revision: 4 });
  await new Promise(requestAnimationFrame);
  expect(loading(el)?.checkVisibility()).toBe(true);
  reread.resolve(structuredClone(stored));
  await expect.element(nameField(row("Terrace"))).toHaveValue("Terrace");
  await expect.element(save()).toBeDisabled();
});

it("does not show a refusal for a save that ends after the panel was left and opened again", async () => {
  const written = gate<OtherCardMachinesView>();
  const { reread } = await leaveDuringSave(written.promise);
  written.reject({ code: "connection.failed" });
  await new Promise(requestAnimationFrame);
  await expect.element(notConnected()).not.toBeInTheDocument();
  reread.resolve(structuredClone(stored));
  await expect.element(nameField(row("Terrace"))).toHaveValue("Terrace");
  await expect.element(notConnected()).not.toBeInTheDocument();
});
