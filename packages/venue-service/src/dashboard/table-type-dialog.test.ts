import { page } from "vitest/browser";
import "./table-type-dialog.js";
import { afterEach, expect, it, vi } from "vitest";
import { applyTokens } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import type { TableType } from "./client.js";

const bench = { id: "b", name: "Bench", seats: 4, lostPerSide: 1, tables: 10 };
afterEach(() => {
  document.querySelectorAll("wt-table-type-dialog").forEach((el) => el.remove());
  setLocale("en");
});

async function mount(type?: TableType, locale: "en" | "es" | "eu-ES" = "en") {
  setLocale(locale);
  const el = document.createElement("wt-table-type-dialog");
  const request = vi.fn().mockResolvedValue({ id: "new" });
  const saved = vi.fn();
  el.addEventListener("wt-table-type-saved", (event) => saved((event as CustomEvent).detail));
  Object.assign(el, { request, departmentId: "d", type });
  applyTokens(el);
  document.body.append(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  const field = (name: string) =>
    root.querySelector(
      "wt-input[name=" + name + "],wt-number-stepper[name=" + name + "]",
    ) as HTMLInputElement;
  const change = async (name: string, value: string) => {
    const input = field(name).shadowRoot!.querySelector("input")!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
  };
  const save = () => root.querySelector<HTMLElement>("wt-button:not([slot])")!.click();
  return { el, root, field, change, save, saved, request };
}

it("starts with no loss for two, follows seats until a manual choice and returns the created type", async () => {
  const { root, field, change, save, saved, request } = await mount();
  expect(root?.querySelector("wt-modal")?.heading).toBe("Add table type");
  expect(root.querySelector("[data-save]")?.textContent?.trim()).toBe("Save");
  await change("name", " Booth ");
  await change("seats", "2");
  expect(field("lostPerSide").value).toBe("0");
  await change("seats", "3");
  expect(field("lostPerSide").value).toBe("1");
  await change("seats", "4");
  expect(root.textContent).toContain("2 joined seat 6. 3 joined seat 8.");
  expect(root.querySelectorAll("circle")).toHaveLength(8);
  await change("lostPerSide", "0");
  await change("seats", "5");
  expect(root.textContent).toContain("2 joined seat 10. 3 joined seat 15.");
  save();
  const input = { name: "Booth", seats: 5, lostPerSide: 0 };
  await vi.waitFor(() => expect(saved).toHaveBeenCalledWith({ ...input, id: "new", tables: 0 }));
  expect(request).toHaveBeenCalledWith("/management-api/departments/d/table-types", "POST", input);
});

it("keeps a saved loss when seats change and saves only the editable fields", async () => {
  const { root, change, save, saved, request } = await mount(bench);
  expect(root?.querySelector("wt-modal")?.heading).toBe("Edit table type");
  save();
  expect(request).not.toHaveBeenCalled();
  await change("seats", "2");
  expect(root.textContent).toContain("2 joined seat 2. 3 joined seat 2.");
  save();
  await vi.waitFor(() => expect(saved).toHaveBeenCalledWith({ ...bench, seats: 2 }));
  expect(request).toHaveBeenCalledWith("/management-api/table-types/b", "PATCH", {
    name: "Bench",
    seats: 2,
    lostPerSide: 1,
  });
});

it("holds an invalid draft and keeps the name after a duplicate refusal", async () => {
  const { root, field, change, save, request, saved } = await mount(bench);
  await change("seats", "1000");
  save();
  await vi.waitFor(() =>
    expect(field("seats")).toHaveProperty("error", expect.stringMatching(/999/)),
  );
  expect(request).not.toHaveBeenCalled();
  await change("seats", "5");
  request.mockRejectedValueOnce({ code: "table_type.name_taken" });
  save();
  await vi.waitFor(() =>
    expect(field("name")).toHaveProperty("error", expect.stringMatching(/name/)),
  );
  expect(field("name").value).toBe("Bench");
  expect(saved).not.toHaveBeenCalled();
  expect(root.querySelector("[data-save]")).toHaveProperty("disabled", false);
});

it("reports Cancel to the editor without creating a type", async () => {
  const { el, root, request } = await mount();
  const closed = vi.fn();
  el.addEventListener("wt-close", closed);
  root.querySelector<HTMLElement>('wt-button[slot="cancel"]')!.click();
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect(request).not.toHaveBeenCalled();
});

it("gives both steppers the width of the name field on a phone", async () => {
  await page.viewport(390, 844);
  const { field } = await mount(bench);
  await document.fonts.ready;
  const width = field("name").getBoundingClientRect().width;
  expect(width).toBeGreaterThan(200);
  for (const key of ["seats", "lostPerSide"]) {
    const box = field(key).shadowRoot!.querySelector(".field")!;
    expect(box.getBoundingClientRect().width).toBeCloseTo(width, 0);
  }
});

it("shows the chairs for three twelve-seat tables", async () => {
  const { root } = await mount({ ...bench, seats: 12 });
  expect(root.textContent).toContain("2 joined seat 22. 3 joined seat 32.");
  expect(root.querySelectorAll("circle")).toHaveLength(32);
});

it("places seats and loss side by side on desktop", async () => {
  await page.viewport(1280, 900);
  const { field } = await mount(bench);
  await document.fonts.ready;
  const seats = field("seats").getBoundingClientRect();
  const loss = field("lostPerSide").getBoundingClientRect();
  expect(loss.top).toBe(seats.top);
  expect(loss.left).toBeGreaterThan(seats.right);
});

it("keeps the caption in place while retyping the seat count", async () => {
  const { root, change } = await mount(bench);
  const caption = root.querySelector("figcaption")!;
  const top = caption.getBoundingClientRect().top;
  await change("seats", "");
  expect(root.querySelector("figcaption")).toBe(caption);
  expect(caption.textContent).toBe("");
  expect(caption.getBoundingClientRect().top).toBeCloseTo(top, 0);
  await change("seats", "6");
  expect(caption.getAttribute("aria-live")).toBe("polite");
  expect(caption.textContent).toContain("3 joined seat 14.");
});

it.each(["es", "eu-ES"] as const)("keeps the joined side label readable in %s", async (locale) => {
  await page.viewport(1280, 900);
  const { field } = await mount(bench, locale);
  await document.fonts.ready;
  const label = field("lostPerSide").shadowRoot!.querySelector(".field-label-text")!;
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
});
