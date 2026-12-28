import { EMPTY_REQUIRED } from "@waitron/ui";
import {
  departmentSave,
  departmentActions,
  cleanupDepartmentEditors,
  mountDepartmentEditor,
  editDepartmentField,
} from "../testing/department-edit-fixture.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { invalidFieldsMessage, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupDepartmentEditors();
  setLocale("en");
});
async function mount(request?: DashboardRequest) {
  const fixture = await mountDepartmentEditor(request);
  return {
    ...fixture,
    owner: fixture.form,
    opened: () => fixture.form.isConnected,
    leave: () => fixture.el.leave("navigation"),
    guard: () => fixture.form.requestLeave("cancel"),
    change: (value: string) => editDepartmentField(fixture.form, "name", value),
    save: () => departmentSave(fixture.form),
  };
}
function read(path: string) {
  if (path.endsWith("/profiles")) return [];
  if (path.endsWith("/transfers"))
    return { receivingProfileId: null, destinationDepartmentIds: [], profiles: [] };
  return { tables: [] };
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("department", () => {
  it("retains newer input when a save cancels its pending discard question", async () => {
    let finish!: () => void;
    const writes: unknown[][] = [];
    const { el, owner, app, leave, opened, change, save } = await mount((async (
      path,
      method = "GET",
      body,
    ) => {
      if (method === "GET") return read(path);
      writes.push([path, method, body]);
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    }) as DashboardRequest);
    const saved = vi.fn();
    el.addEventListener("saved", saved);
    const written: unknown[] = [];
    el.addEventListener("written", (event) => written.push((event as CustomEvent).detail));
    await change(" Accepted name ");
    const closing = leave();
    const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    save().click();
    await expect.poll(() => writes.length).toBe(1);
    owner.shadowRoot!.querySelector("[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Newer protected name" },
        bubbles: true,
        composed: true,
      }),
    );
    await owner.updateComplete;
    finish();
    expect(await closing).toBe(false);
    await expect.poll(() => question.open).toBe(false);
    await expect.poll(() => save().disabled).toBe(false);
    question.dispatchEvent(
      new CustomEvent("wt-unsaved-choice", {
        detail: { decision: "discard" },
        bubbles: true,
        composed: true,
      }),
    );
    await owner.updateComplete;
    const name = owner.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    expect(opened()).toBe(true);
    expect(name.value).toBe("Newer protected name");
    expect(unload()).toBe(true);
    expect(saved).not.toHaveBeenCalled();
    expect(written).toEqual([{ departmentId: "d1" }]);
    expect((writes[0]![2] as { name: string }).name).toBe("Accepted name");
    expect(writes).toHaveLength(1);
    await change("Accepted name");
    await save().updateComplete;
    expect({
      variant: save().variant,
      disabled: save().disabled,
      nativeDisabled: save().shadowRoot!.querySelector("button")!.disabled,
    }).toEqual({ variant: "secondary", disabled: true, nativeDisabled: true });
    expect(unload()).toBe(false);
  });

  it("ignores a save completed after disconnect and reconnect", async () => {
    let finish!: () => void;
    const writes: unknown[][] = [];
    const { el, owner, app, change, save } = await mount((async (path, method = "GET", body) => {
      if (method === "GET") return read(path);
      writes.push([path, method, body]);
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    }) as DashboardRequest);
    const saved = vi.fn();
    el.addEventListener("saved", saved);
    await change("Retained draft");
    save().click();
    await expect.poll(() => writes.length).toBe(1);
    el.remove();
    expect(unload()).toBe(false);
    app.shadowRoot!.append(el);
    await el.updateComplete;
    await owner.updateComplete;
    finish();
    await expect.poll(() => save().disabled).toBe(false);
    await owner.updateComplete;
    expect(
      owner.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.value,
    ).toBe("Retained draft");
    expect(unload()).toBe(true);
    expect(saved).not.toHaveBeenCalled();
    expect(owner.isConnected).toBe(true);
    expect(writes).toHaveLength(1);
  });

  it("keeps or discards without writing", async () => {
    const { el, owner, app, opened, change, writes } = await mount();
    await change("Protected draft");
    const name = owner.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    await name.updateComplete;
    const input = name.shadowRoot!.querySelector("input")!;
    const dismiss = async () => {
      await userEvent.click(page.elementLocator(input));
      el.shadowRoot!.querySelector("a")!.click();
      await expect.poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(true);
    };
    const choose = async (decision: "keep" | "discard") => {
      const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
      await question.updateComplete;
      question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
      await expect.poll(() => question.open).toBe(false);
    };
    await dismiss();
    await choose("keep");
    expect(opened()).toBe(true);
    expect(input.value).toBe("Protected draft");
    expect(unload()).toBe(true);
    expect(writes).toEqual([]);
    await dismiss();
    await choose("discard");
    await expect.poll(opened).toBe(false);
    expect(unload()).toBe(false);
    expect(writes).toEqual([]);
  });

  it.each(["en", "es"] as const)(
    "native validation remains strict after correction in %s",
    async (locale) => {
      setLocale(locale);
      const { owner, opened, change, save, writes } = await mount();
      const field =
        owner.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
      await field.updateComplete;
      const input = field.shadowRoot!.querySelector("input")!;
      await change("");
      expect(field.error).toBe("");
      expect(input.getAttribute("aria-invalid")).toBe("false");
      save().click();
      await expect.poll(() => field.error).toBe(EMPTY_REQUIRED);
      await field.updateComplete;
      expect(input.getAttribute("aria-invalid")).toBe("true");
      await expect.poll(() => field.shadowRoot!.activeElement).toBe(input);
      expect(departmentActions(owner).error).toBe(invalidFieldsMessage(1));
      expect(save().disabled).toBe(true);
      await change("Corrected");
      await field.updateComplete;
      expect(field.error).toBe("");
      expect(input.getAttribute("aria-invalid")).toBe("false");
      expect(departmentActions(owner).error).toBe("");
      expect(save().disabled).toBe(false);
      await change("");
      await field.updateComplete;
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(save().disabled).toBe(true);
      expect(opened()).toBe(true);
      expect(writes).toEqual([]);
    },
  );

  it.each(["en", "es"] as const)(
    "keeps a matching name refusal, then clears it on native input in %s",
    async (locale) => {
      setLocale(locale);
      const writes: unknown[][] = [];
      const { owner, opened, change, save } = await mount((async (path, method = "GET", body) => {
        if (method === "GET") return read(path);
        writes.push([path, method, body]);
        throw { code: "department.name_taken", params: { name: 1 } };
      }) as DashboardRequest);
      await change("Reserved");
      save().click();
      const name =
        owner.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
      await expect
        .poll(() => name.error)
        .toBe(
          locale === "es"
            ? "Ya existe un departamento con este nombre."
            : "A department with this name already exists.",
        );
      await name.updateComplete;
      expect(name.shadowRoot!.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
      expect(departmentActions(owner).error).toBe(invalidFieldsMessage(1));
      expect(save().disabled).toBe(false);
      expect(opened()).toBe(true);
      expect(owner.shadowRoot!.querySelector("[data-test=enable-name-clash]")).toBeNull();
      await change("Available");
      await name.updateComplete;
      expect(name.error).toBe("");
      expect(name.shadowRoot!.querySelector("input")!.getAttribute("aria-invalid")).toBe("false");
      expect(departmentActions(owner).error).toBe("");
      expect(writes).toHaveLength(1);
    },
  );

  it("Enter submits a trimmed name exactly once and commits before saved observers", async () => {
    const { el, owner, app, opened, change, writes } = await mount();
    const observed: unknown[] = [];
    el.addEventListener("saved", (event) =>
      observed.push({
        detail: (event as CustomEvent).detail,
        open: opened(),
        dirty: app.leave.coordinator.isDirty(),
      }),
    );
    await change("  Renamed  ");
    const name = owner.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    await name.updateComplete;
    await userEvent.click(page.elementLocator(name.shadowRoot!.querySelector("input")!));
    await userEvent.keyboard("{Enter}");
    await expect
      .poll(() => observed)
      .toEqual([
        {
          detail: { departmentId: "d1" },
          open: false,
          dirty: false,
        },
      ]);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.slice(0, 2)).toEqual([
      "/management-api/venue-service/departments/d1/settings",
      "PUT",
    ]);
    expect((writes[0]![2] as { name: string }).name).toBe("Renamed");
  });

  it("cancels its leave question when its subject is replaced and ignores old controls", async () => {
    const { el, owner, app, leave, change, save, writes } = await mount();
    await change("Departed draft");
    const closing = leave();
    const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    const oldName = owner.shadowRoot!.querySelector("[name=name]")!;
    const oldSave = save();
    el.departmentId = "d2";
    await el.updateComplete;
    const replacement = el.shadowRoot!.querySelector("department-settings")!;
    await replacement.updateComplete;
    expect(await closing).toBe(false);
    await expect.poll(() => question.open).toBe(false);
    replacement.shadowRoot!.querySelector("[name=name]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Replacement draft" },
        bubbles: true,
        composed: true,
      }),
    );
    await replacement.updateComplete;
    question.dispatchEvent(
      new CustomEvent("wt-unsaved-choice", {
        detail: { decision: "discard" },
        bubbles: true,
        composed: true,
      }),
    );
    oldName.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "Old input" },
        bubbles: true,
        composed: true,
      }),
    );
    oldSave.click();
    owner.dispatchEvent(
      new CustomEvent("cancelled", {
        detail: { departmentId: "d1" },
        bubbles: true,
        composed: true,
      }),
    );
    await replacement.updateComplete;
    expect(
      replacement.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!
        .value,
    ).toBe("Replacement draft");
    expect(replacement.isConnected).toBe(true);
    expect(unload()).toBe(true);
    expect(writes).toEqual([]);
  });

  it("ignores a departed refusal and keeps the replacement action quiet", async () => {
    let reject!: (error: unknown) => void;
    const writes: unknown[][] = [];
    const { el, change, save } = await mount((async (path, method = "GET", body) => {
      if (method === "GET") return read(path);
      writes.push([path, method, body]);
      await new Promise<void>((_resolve, refuse) => {
        reject = refuse;
      });
    }) as DashboardRequest);
    await change("Departed draft");
    save().click();
    await expect.poll(() => writes.length).toBe(1);
    el.departmentId = "d2";
    await el.updateComplete;
    reject({ code: "management.request_invalid", params: { field: "name" } });
    await Promise.resolve();
    const owner = el.shadowRoot!.querySelector("department-settings")!;
    await owner.updateComplete;
    const name = owner.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    expect(name.value).toBe("Deli");
    expect(name.error).toBe("");
    expect(departmentActions(owner).error).toBe("");
    const button = departmentSave(owner);
    expect({ variant: button.variant, disabled: button.disabled }).toEqual({
      variant: "secondary",
      disabled: true,
    });
    expect(writes).toHaveLength(1);
  });

  it("retains a close guard that refuses its pending and disconnected form", async () => {
    let finish!: () => void;
    const { el, guard, change, save } = await mount((async (path, method = "GET") => {
      if (method === "GET") return read(path);
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    }) as DashboardRequest);

    await change("Submitted");
    save().click();
    await expect.poll(() => !!finish).toBe(true);
    expect(await guard()).toBe(false);
    el.remove();
    expect(await guard()).toBe(false);
    finish();
  });
});
