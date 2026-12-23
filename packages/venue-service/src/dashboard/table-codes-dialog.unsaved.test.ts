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

it("protects edits, prints the chosen area and retries only the unsaved area", async ({
  onTestFinished,
}) => {
  setLocale("en");
  const host = new CodesHost();
  const opener = document.createElement("button");
  document.body.append(opener);
  onTestFinished(() => opener.remove());
  opener.focus();
  let printed!: (response: Response) => void;
  let saved!: (response: Response) => void;
  const fetchImpl = host.fetchImpl
    .mockResolvedValueOnce(
      Response.json([
        { id: "bar", name: "Bar", mode: "off", tablePayFirst: true },
        { id: "room", name: "Room", mode: "off", tablePayFirst: false },
        { id: "deck", name: "Deck", mode: "off", tablePayFirst: false },
      ]),
    )
    .mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        printed = resolve;
      }),
    )
    .mockResolvedValueOnce(Response.json({ origin: "https://garden.example", tables: [] }))
    .mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        saved = resolve;
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  applyTokens(host);
  document.body.append(host);
  await host.updateComplete;
  const root = () => host.shadowRoot!.querySelector("dashboard-table-codes")!.shadowRoot;
  await vi.waitFor(() => expect(root()?.querySelectorAll("wt-card wt-button").length).toBe(3));
  expect(root()!.textContent).toContain("Someone misusing a code?");
  expect(root()!.textContent).toContain("Table changes appear after the floor resets.");
  const print = root()!.querySelectorAll<HTMLElement>("wt-card wt-button")[1]!;
  print.click();
  await expect.poll(() => print.hasAttribute("loading")).toBe(true);
  printed(Response.json({ origin: null, tables: [] }));
  const [room, deck, extra] = root()!.querySelectorAll("wt-segmented-control");
  expect(extra).toBeUndefined();
  const bar = root()!.querySelector(".area")!;
  expect(bar.textContent).toContain("Pay before sending");
  expect(bar.textContent).toContain("Off");
  expect(bar.querySelector("wt-button")!.ariaLabel).toContain("Bar");
  expect(room!.value).toBe("off");
  expect(room!.options.map((o) => o.label)).toEqual(["Off", "Once seated"]);
  const save = root()!.querySelector<HTMLElement>("wt-form-actions wt-button:not([slot])")!;
  expect(save.hasAttribute("disabled")).toBe(true);

  await vi.waitFor(() =>
    expect(root()!.querySelector("wt-form-actions")!.error).toBe(
      "The public address is not ready.",
    ),
  );
  root()!.querySelectorAll<HTMLElement>("wt-card wt-button")[1]!.click();
  await vi.waitFor(() =>
    expect(root()!.querySelector("wt-form-actions")!.error).toBe(
      "There are no tables in this area.",
    ),
  );
  expect(fetchImpl.mock.calls[1]![0]).toBe("/management-api/zones/room/table-codes");
  room!.shadowRoot!.querySelectorAll("button")[1]!.click();
  await vi.waitFor(() => expect(save.hasAttribute("disabled")).toBe(false));
  deck!.shadowRoot!.querySelectorAll("button")[1]!.click();
  const close = root()!.querySelector("wt-modal")!.requestClose("escape");
  const prompt = host.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(prompt.open).toBe(true));
  prompt.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  expect(await close).toBe(false);
  save.click();
  await expect.poll(() => save.hasAttribute("loading")).toBe(true);
  saved(new Response(null, { status: 204 }));
  await expect.poll(() => root()!.querySelector("wt-form-actions")!.error).toBeTruthy();
  save.click();
  await vi.waitFor(() => expect(root()!.querySelector("wt-modal")).toBeNull());
  expect(document.activeElement).toBe(opener);
  const write = (area: string) => [
    "/management-api/venue-service/table-ordering/" + area,
    expect.objectContaining({ method: "PUT", body: '{"mode":"once_seated"}' }),
  ];
  expect(fetchImpl.mock.calls.slice(3)).toEqual([write("room"), write("deck"), write("deck")]);
});

it("shows loading shapes, retries a failed read and shows an empty area list", async () => {
  setLocale("en");
  const host = new CodesHost();
  let finish!: (response: Response) => void;
  host.fetchImpl
    .mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(Response.json([]));
  applyTokens(host);
  document.body.append(host);
  await host.updateComplete;
  const root = host.shadowRoot!.querySelector("dashboard-table-codes")!.shadowRoot!;
  await expect.poll(() => root.querySelector("wt-placeholder")).toBeTruthy();
  finish(new Response(null, { status: 500 }));
  const retry = () => root.querySelector<HTMLElement>(".first-read-notice wt-button");
  await expect.poll(() => retry()?.textContent?.trim()).toBe("Try again");
  retry()!.click();
  await expect
    .poll(() => root.querySelector(".empty-read-message")?.textContent)
    .toBe("No seating areas.");
  expect(retry()).toBeNull();
});
