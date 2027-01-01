import type { CalendarColour } from "@waitron/shared";
import { chooseMenuColour } from "./test-helpers.js";
import { mediaTestReference, useMediaPresentations } from "@waitron/ui/src/test-helpers.js";
import { afterEach, expect, it, vi } from "vitest";
import { LitElement, html } from "lit";
import { page, userEvent } from "vitest/browser";
import { LeaveController, registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { setLocale, t } from "../i18n/t.js";
import type { SectionDetails, SectionInput } from "../api/client.js";
import {
  cleanupWidgets,
  closeReportsDelivered,
  mountWidget,
  reattachAfterDetachedUpdate,
} from "./test-helpers.js";
import "./section-details-form.js";
import "@waitron/dashboard-modules";

registerIcons(DASHBOARD_ICONS);
useMediaPresentations();
const section: SectionDetails = {
  id: "starters",
  internalName: "Starters",
  names: { en: "To begin", es: "Start here", fr: "First courses" },
  image: null,
  color: null,
  members: [],
};
class SectionLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  open = true;
  value: SectionDetails | null = section;
  startColor: CalendarColour | null = null;
  cancelled = 0;
  submissions: SectionInput[] = [];
  override render() {
    return html`<dashboard-section-details-form
        .open=${this.open}
        .value=${this.value}
        .startColor=${this.startColor}
        .languages=${{ defaultLanguage: "en", languages: ["en", "es"] }}
        heading="Edit Starters"
        @wt-cancel=${() => {
          this.cancelled++;
          this.open = false;
          this.requestUpdate();
        }}
        @wt-submit=${(event: CustomEvent<SectionInput>) => this.submissions.push(event.detail)}
      ></dashboard-section-details-form
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("section-leave-test-app", SectionLeaveApp);
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
async function mount(
  value: SectionDetails | null = section,
  startColor: CalendarColour | null = null,
) {
  const { el: app } = await mountWidget<SectionLeaveApp>("section-leave-test-app", {
    value,
    startColor,
  });
  const form = app.shadowRoot!.querySelector("dashboard-section-details-form")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return { app, form };
}
async function edit(
  form: HTMLElementTagNameMap["dashboard-section-details-form"],
  name: string,
  value: string,
) {
  const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `[name="${name}"]`,
  )!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
  await form.updateComplete;
}
async function question(app: SectionLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
function cancel(form: HTMLElement) {
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
}

for (const route of ["escape"] as const) {
  it(`Section ${route} retains translated values through Keep and emits cancellation once after Discard`, async () => {
    setLocale("en-GB");
    const { app, form } = await mount();
    await page.getByRole("button", { name: t("content_languages.edit_translations") }).click();
    const fields = form
      .shadowRoot!.querySelector("dashboard-form-translations")!
      .shadowRoot!.querySelector("dashboard-content-translation-window")!.shadowRoot!;
    await userEvent.fill(
      fields.querySelectorAll("wt-input")[1]!.shadowRoot!.querySelector("input")!,
      "First dishes",
    );
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect.element(page.getByText("First dishes")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    const q = await question(app);
    expect(app.cancelled).toBe(0);
    expect(q.open).toBe(true);
    expect(
      form.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("dialog")!.open,
    ).toBe(true);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => q.open).toBe(false);
    await closeReportsDelivered();
    expect(form.shadowRoot!.querySelector("dl.names dd")!.textContent?.trim()).toBe("First dishes");
    await userEvent.keyboard("{Escape}");
    await question(app);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => app.cancelled).toBe(1);
    await closeReportsDelivered();
    expect(app.cancelled).toBe(1);
    expect(app.leave.coordinator.isDirty()).toBe(false);
  });
}
it("Section revert compares the trimmed request including hidden translations", async () => {
  const { app, form } = await mount();
  await edit(form, "internalName", "Changed");
  const dirty = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(dirty);
  expect(dirty.defaultPrevented).toBe(true);
  await edit(form, "internalName", " Starters ");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  cancel(form);
  await expect.poll(() => app.cancelled).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("Section Add starts clean and a refused save retains the authored draft", async () => {
  const { app, form } = await mount(null);
  expect(app.leave.coordinator.isDirty()).toBe(false);
  await edit(form, "internalName", " Specials ");
  await edit(form, "names-en", " Dinner specials ");
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  expect(app.submissions).toEqual([
    { internalName: "Specials", names: { en: "Dinner specials" }, image: null, color: null },
  ]);
  form.fieldErrors = { _form: "Refused" };
  await form.updateComplete;
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  expect(app.cancelled).toBe(0);
});
it("Section Add opened on a start colour and left untouched closes without asking", async () => {
  const { app, form } = await mount(null, "blue");
  expect(form.shadowRoot!.querySelector("wt-colour-chooser")!.value).toBe("blue");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(unload()).toBe(false);
  cancel(form);
  await expect.poll(() => app.cancelled).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("a replacement Section invalidates its pending answer and uses the new baseline", async () => {
  const { app, form } = await mount();
  await edit(form, "internalName", "Old draft");
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  app.value = { ...section, id: "desserts", internalName: "Desserts" };
  app.requestUpdate();
  await app.updateComplete;
  await form.updateComplete;
  await expect.poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(app.cancelled).toBe(0);
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=internalName]")!.value,
  ).toBe("Desserts");
});
it("Section color and image changes participate in the same draft and revert cleanly", async () => {
  const { app, form } = await mount();
  chooseMenuColour(form, "blue");
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(true);
  chooseMenuColour(form, "");
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(false);
  const upload = form.shadowRoot!.querySelector("dashboard-image-upload")!;
  upload.dispatchEvent(
    new CustomEvent("image-changed", {
      detail: { image: "stored-photo" },
      bubbles: true,
      composed: true,
    }),
  );
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(true);
  upload.dispatchEvent(
    new CustomEvent("image-changed", { detail: { image: null }, bubbles: true, composed: true }),
  );
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(false);
});
it("Section success commits only submitted values and preserves later edits", async () => {
  const { app, form } = await mount();
  await edit(form, "internalName", " Saved starters ");
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  expect(app.submissions).toEqual([
    {
      internalName: "Saved starters",
      names: { en: "To begin", es: "Start here", fr: "First courses" },
      image: null,
      color: null,
    },
  ]);
  await edit(form, "internalName", "Newer edit");
  form.commitSaved(app.submissions[0]!);
  expect(app.leave.coordinator.isDirty()).toBe(true);
  await edit(form, "internalName", "Saved starters");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  cancel(form);
  await expect.poll(() => app.cancelled).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("Section busy and open image picker retain direct-close blocking", async () => {
  const { app, form } = await mount();
  await edit(form, "internalName", "Edited");
  form.busy = true;
  await form.updateComplete;
  cancel(form);
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(false);
  expect(app.cancelled).toBe(0);
  form.busy = false;
  await form.updateComplete;
  form.shadowRoot!.querySelector("dashboard-image-upload")!.dispatchEvent(
    new CustomEvent("image-picker-state", {
      detail: { open: true },
      bubbles: true,
      composed: true,
    }),
  );
  await form.updateComplete;
  cancel(form);
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(false);
  expect(app.cancelled).toBe(0);
});

it("a Section leave sees edited image names through its enclosing picker ancestry", async () => {
  const { app, form } = await mount();
  const image = {
    id: "photo",
    filename: mediaTestReference("photo.jpg"),
    names: { en: "Bread", es: "Loaf" },
    createdAt: "2026-09-12T12:00:00Z",
    updatedAt: "2026-09-12T12:00:00Z",
    usageCount: 0,
    framing: { x: 5000, y: 5000, zoom: 100 },
    revision: 1,
    sourceFilename: mediaTestReference("photo.jpg"),
    originalFilename: null,
    width: 1200,
    height: 900,
  };
  form.api = {
    imageLibraryRequest: async <T>(path: string, method: string): Promise<T> => {
      if (method === "GET" && path === "/management-api/images/photo") {
        return { image, uses: [] } as T;
      }
      if (method === "GET" && path.startsWith("/management-api/images?")) {
        return { images: [image], total: 1, unusedTotal: 1 } as T;
      }
      throw new Error(`Unexpected image request ${method} ${path}`);
    },
  };
  await form.updateComplete;
  const upload = form.shadowRoot!.querySelector("dashboard-image-upload")!;
  await upload.updateComplete;
  upload.shadowRoot!.querySelector<HTMLElement>("[data-test=choose-image]")!.click();
  await upload.updateComplete;
  const picker = upload.shadowRoot!.querySelector("media-image-picker")!;
  await (picker as LitElement).updateComplete;
  const library = picker.shadowRoot!.querySelector("dashboard-image-library")!;
  await vi.waitFor(() =>
    expect(library.shadowRoot!.querySelector("[data-test=edit-photo]")).not.toBeNull(),
  );
  library.shadowRoot!.querySelector<HTMLElement>("[data-test=edit-photo]")!.click();
  await library.updateComplete;
  const field =
    library.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name-es]")!;
  await field.updateComplete;
  await userEvent.fill(
    page.elementLocator(field.shadowRoot!.querySelector("input")!),
    "Edited loaf",
  );
  await library.updateComplete;
  expect(app.leave.coordinator.isDirty([form])).toBe(true);
  let left = false;
  const pending = app.leave.coordinator.request({
    scopes: [form],
    reason: "navigation",
    proceed() {
      left = true;
    },
  });
  const q = await question(app);
  expect(q.open).toBe(true);
  expect(left).toBe(false);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  expect(await pending).toBe("kept");
  expect(field.value).toBe("Edited loaf");
  expect(upload.shadowRoot!.querySelector("media-image-picker")).not.toBeNull();
});
it("a Section taken out of the page and put back asks before discarding an edit made afterwards", async () => {
  const { app, form } = await mount();
  const parent = form.parentNode!;
  form.remove();
  await form.updateComplete;
  parent.appendChild(form);
  await form.updateComplete;
  await edit(form, "internalName", "Changed");
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=internalName]")!.value,
  ).toBe("Changed");
  expect(unload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  expect(app.cancelled).toBe(0);
});
async function saveState(form: HTMLElementTagNameMap["dashboard-section-details-form"]) {
  await form.updateComplete;
  const save = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-button[data-test=save]",
  )!;
  await save.updateComplete;
  return {
    variant: save.variant,
    disabled: save.disabled,
    innerDisabled: save.shadowRoot!.querySelector("button")!.disabled,
  };
}
const quietSave = { variant: "secondary", disabled: true, innerDisabled: true };
function internalName(form: HTMLElement) {
  return form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=internalName]")!
    .value;
}
it("a Section keeps an edit made before it was taken out and put back, and still asks", async () => {
  const { app, form } = await mount();
  await edit(form, "internalName", "Changed");
  await reattachAfterDetachedUpdate(form);
  expect(internalName(form)).toBe("Changed");
  expect(app.leave.coordinator.isDirty()).toBe(true);
  expect(await saveState(form)).toEqual({
    variant: "primary",
    disabled: false,
    innerDisabled: false,
  });
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  expect(app.cancelled).toBe(0);
});
it("a Section reopened on another section after a put-back save opens quiet with that section", async () => {
  const { app, form } = await mount();
  await edit(form, "internalName", "Changed");
  await reattachAfterDetachedUpdate(form);
  form.closeSaved({ internalName: "Changed", names: section.names, image: null, color: null });
  expect(form.open).toBe(false);
  await closeReportsDelivered();
  form.value = { ...section, id: "desserts", internalName: "Desserts" };
  form.open = true;
  await form.updateComplete;
  expect(internalName(form)).toBe("Desserts");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(await saveState(form)).toEqual(quietSave);
  await edit(form, "internalName", "Puddings");
  expect(app.leave.coordinator.isDirty()).toBe(true);
  await edit(form, "internalName", "Desserts");
  expect(app.leave.coordinator.isDirty()).toBe(false);
});
it("a Section put back keeps its last saved values as the ones an edit is compared with", async () => {
  const { app, form } = await mount();
  await edit(form, "internalName", "Saved starters");
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await edit(form, "internalName", "Newer starters");
  form.commitSaved(app.submissions[0]!);
  await reattachAfterDetachedUpdate(form);
  expect(internalName(form)).toBe("Newer starters");
  expect(app.leave.coordinator.isDirty()).toBe(true);
  expect(await saveState(form)).toEqual({
    variant: "primary",
    disabled: false,
    innerDisabled: false,
  });
  await edit(form, "internalName", "Saved starters");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(await saveState(form)).toEqual(quietSave);
});
