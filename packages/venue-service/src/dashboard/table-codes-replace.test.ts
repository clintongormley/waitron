import "./table-codes-replace.js";
import { afterEach, expect, it, vi } from "vitest";
import { createRequest, setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { VenueServiceApi } from "./client.js";

afterEach(() => {
  document.querySelector("dashboard-replace-table-codes")?.remove();
  setLocale("en");
});

it("keeps all codes on Stop and replaces them only after the warning is confirmed", async () => {
  setLocale("en");
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  const host = Object.assign(document.createElement("dashboard-replace-table-codes"), {
    api: new VenueServiceApi(createRequest({ fetchImpl })),
  });
  applyTokens(host);
  document.body.append(host);
  const button = (label: string) =>
    Array.from(host.shadowRoot?.querySelectorAll("wt-button") ?? []).find(
      (el) => el.textContent.trim() === label,
    );
  await vi.waitFor(() => expect(button("Make new codes…")).toBeDefined());
  button("Make new codes…")!.click();
  await vi.waitFor(() => expect(button("Stop")).toBeDefined());
  expect(host.shadowRoot!.querySelector("wt-dialog")!.textContent).toContain(
    "Printed codes for every table will stop working.",
  );
  expect(host.shadowRoot!.querySelector("wt-dialog")!.textContent).toContain(
    "This can't be undone.",
  );
  button("Stop")!.click();
  await vi.waitFor(() => expect(button("Stop")).toBeUndefined());
  expect(fetchImpl).not.toHaveBeenCalled();
  button("Make new codes…")!.shadowRoot!.querySelector("button")!.focus();
  button("Make new codes…")!.click();
  await vi.waitFor(() => expect(button("Make new codes")).toBeDefined());
  button("Make new codes")!.click();
  await vi.waitFor(() => expect(button("Stop")).toBeUndefined());
  expect(host.shadowRoot!.activeElement).toBe(button("Make new codes…"));
  expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
    "/management-api/table-codes/replace",
    expect.objectContaining({ method: "POST" }),
  );
});

it("leaves the warning open with a refusal and a working Stop when replacement fails", async () => {
  setLocale("en");
  const host = Object.assign(document.createElement("dashboard-replace-table-codes"), {
    api: new VenueServiceApi(
      createRequest({ fetchImpl: async () => new Response(null, { status: 500 }) }),
    ),
  });
  applyTokens(host);
  document.body.append(host);
  await vi.waitFor(() => expect(host.shadowRoot?.querySelector("wt-button")).toBeTruthy());
  host.shadowRoot!.querySelector("wt-button")!.click();
  await vi.waitFor(() => expect(host.shadowRoot!.querySelector("wt-dialog")).toBeTruthy());
  host.shadowRoot!.querySelector<HTMLElement>('wt-button[variant="danger"]')!.click();
  await vi.waitFor(() =>
    expect(host.shadowRoot!.querySelector("wt-form-actions")?.error).toBe(
      "Request unsuccessful, please try again.",
    ),
  );
  host.shadowRoot!.querySelector<HTMLElement>('[slot="cancel"]')!.click();
  await vi.waitFor(() => expect(host.shadowRoot!.querySelector("wt-dialog")).toBeNull());
});
