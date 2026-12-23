import "./table-codes-dialog.js";
import { afterEach, expect, it, vi } from "vitest";
import { createRequest, setLocale } from "@waitron/dashboard-kit";
import { applyTokens, LeaveController } from "@waitron/ui";
import { LitElement, html } from "lit";
import { VenueServiceApi } from "./client.js";

class CodesHost extends LitElement {
  readonly leave = new LeaveController(this);
  readonly fetchImpl = vi.fn<typeof fetch>();
  override render() {
    return html`<dashboard-table-codes
        .api=${new VenueServiceApi(createRequest({ fetchImpl: this.fetchImpl }))}
      ></dashboard-table-codes>
      ${this.leave.render({ heading: "Unsaved changes", message: "Discard?", keepLabel: "Keep", discardLabel: "Discard" })}`;
  }
}
customElements.define("codes-test-host", CodesHost);
afterEach(() => document.querySelector("codes-test-host")?.remove());

it("protects edits, prints the chosen area and saves only the changed area", async () => {
  setLocale("en");
  const host = new CodesHost();
  const fetchImpl = host.fetchImpl
    .mockResolvedValueOnce(
      Response.json([
        { id: "bar", name: "Bar", mode: "off", tablePayFirst: true },
        { id: "room", name: "Room", mode: "off", tablePayFirst: false },
      ]),
    )
    .mockResolvedValueOnce(Response.json({ origin: null, tables: [] }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  applyTokens(host);
  document.body.append(host);
  await host.updateComplete;
  const root = () => host.shadowRoot!.querySelector("dashboard-table-codes")!.shadowRoot;
  await vi.waitFor(() => expect(root()?.querySelectorAll("wt-segmented-control").length).toBe(2));
  expect(root()!.textContent).toContain("Someone misusing a code?");
  const [bar, room] = root()!.querySelectorAll("wt-segmented-control");
  expect(bar!.disabled).toBe(true);
  expect(room!.value).toBe("off");
  expect(room!.options.map((o) => o.label)).toEqual(["Off", "Once seated"]);
  const save = root()!.querySelector<HTMLElement>("wt-form-actions wt-button:not([slot])")!;
  expect(save.hasAttribute("disabled")).toBe(true);
  root()!.querySelectorAll<HTMLElement>("wt-card wt-button")[1]!.click();
  await vi.waitFor(() =>
    expect(root()!.querySelector("wt-form-actions")!.error).toContain("print"),
  );
  expect(fetchImpl.mock.calls[1]![0]).toBe("/management-api/zones/room/table-codes");
  room!.shadowRoot!.querySelectorAll("button")[1]!.click();
  await vi.waitFor(() => expect(save.hasAttribute("disabled")).toBe(false));
  const close = root()!.querySelector("wt-modal")!.requestClose("escape");
  const prompt = host.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(prompt.open).toBe(true));
  prompt.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  expect(await close).toBe(false);
  save.click();
  await vi.waitFor(() => expect(root()!.querySelector("wt-modal")).toBeNull());
  expect(fetchImpl.mock.calls.slice(2)).toEqual([
    [
      "/management-api/venue-service/table-ordering/room",
      expect.objectContaining({ method: "PUT", body: '{"mode":"once_seated"}' }),
    ],
  ]);
});
