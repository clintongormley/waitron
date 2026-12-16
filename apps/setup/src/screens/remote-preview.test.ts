import { LitElement } from "lit";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { afterEach, expect, it, vi } from "vitest";
import { SetupApi } from "../api/client.js";
import { localTime, setLocale } from "../i18n/t.js";
import {
  cleanupWidgets,
  enterBucket,
  mountWidget,
  REVIEWED_BUCKET,
  REVIEWED_CREDENTIALS,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import { SetupRestoreBucketScreen } from "./restore-bucket-screen.js";
import { SetupCloudRestoreScreen } from "./cloud-restore-screen.js";
import "./recovery-copy.js";

const saved = {
  sourceId: "copy-id",
  createdAt: "2026-10-01T08:00:00.000Z",
  environment: "preproduction",
  nodeId: "saved-node",
  nodeRecoveryKeyName: "Amber Hill",
  taxpayer: { legalName: "Saved venue", taxId: "89890001K" },
  venueName: "Saved venue",
};
const restorable = {
  ...saved,
  fiscalSelection: {
    module: "fiscal-verifactu",
    country: "ES",
    fiscalTerritory: "common",
    timeZone: "Europe/Madrid",
  },
};
const approved = {
  requestId: "current-request",
  code: "12345678",
  openCloudUrl: "https://cloud.example.test/recover",
  expiresAt: "2026-10-15T12:00:00Z",
  state: "approved" as const,
  point: {
    id: "selected-point",
    venueId: "selected-venue",
    capturedAt: saved.createdAt,
    modules: { core: 1 },
  },
};
type Screen = SetupRestoreBucketScreen | SetupCloudRestoreScreen;
const child = (screen: Screen) =>
  screen.shadowRoot!.querySelector<LitElement>("setup-recovery-copy")!;
/** Presses Review backup: the location page's own button, or the one in Cloud's copy. */
const click = (screen: Screen) =>
  (
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=review]") ??
    child(screen).shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!
  ).click();
const checkPage = (screen: Screen) =>
  child(screen).shadowRoot!.querySelector<LitElement>("setup-restore-check");
/** What the review drew: in Cloud's copy, or on the location's check page. */
const shown = (screen: Screen) =>
  `${child(screen).shadowRoot!.textContent} ${checkPage(screen)?.shadowRoot!.textContent ?? ""}`;
async function backFromCheckPage(screen: Screen) {
  checkPage(screen)!.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
  await vi.waitFor(() =>
    expect(screen.shadowRoot!.querySelector("[data-test=review]")).not.toBeNull(),
  );
}
async function folder(screen: Screen, text = "private-folder") {
  enterBucket(screen, { ...REVIEWED_BUCKET.bucket, prefix: text });
  await screen.updateComplete;
  await child(screen).updateComplete;
}
async function mount(kind: string, transport: typeof fetch) {
  const { el, host } =
    kind === "bucket"
      ? await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
          api: new SetupApi("", transport),
        })
      : await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
          api: new SetupApi("", transport),
          view: approved,
        });
  await el.updateComplete;
  expect(child(el)).not.toBeNull();
  if (kind === "bucket") await folder(el);
  else {
    await typeMasterKey(el, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await el.updateComplete;
  }
  await child(el).updateComplete;
  return { el, host };
}
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
it.each(["bucket", "cloud"])(
  "shows the %s copy's venue and key name before restore",
  async (kind) => {
    const transport = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
      void _url;
      void _init;
      return Response.json(restorable);
    });
    const { el } = await mount(kind, transport);
    click(el);
    await vi.waitFor(() => expect(shown(el)).toContain("Amber Hill"));
    // A location's copy has no date for the newest change it holds unless the box's answer gives
    // one, and the day its folder was started is never shown instead.
    if (kind === "cloud") expect(shown(el)).toContain(localTime(saved.createdAt, "absolute"));
    else {
      expect(shown(el)).toContain("Unknown");
      expect(shown(el)).not.toContain(localTime(saved.createdAt, "absolute"));
      expect(shown(el)).not.toContain("2026");
    }
    expect(shown(el)).toContain("Saved venue");
    expect(shown(el)).not.toContain(REVIEWED_BUCKET.bucket.secretAccessKey);
    expect(transport.mock.calls.map(([url]) => String(url))).toEqual([
      kind === "bucket" ? "/setup-api/restore-bucket/preview" : "/setup-api/cloud-recovery/preview",
    ]);
  },
);
it.each(["bucket", "cloud"])("refuses a %s copy that holds no master key", async (kind) => {
  const { el } = await mount(kind, async () =>
    Response.json({
      ...restorable,
      nodeRecoveryKeyName: null,
    }),
  );
  click(el);
  await vi.waitFor(() =>
    expect(shown(el)).toContain("This backup holds no master key, so it cannot be restored."),
  );
  expect(child(el).shadowRoot!.querySelector("[data-test=selected-copy]")).toBeNull();
  // A location's refusal takes the page's place; Cloud's stays beside its review button.
  expect(checkPage(el) !== null).toBe(kind === "bucket");
  expect(checkPage(el)?.shadowRoot!.querySelector("[data-test=restore]") ?? null).toBeNull();
  expect(checkPage(el)?.shadowRoot!.querySelector("input[type=checkbox]") ?? null).toBeNull();
});
it.each(["bucket-folder", "cloud-point", "cloud-request"])(
  "drops a late preview when %s changes",
  async (changed) => {
    let complete!: (response: Response) => void;
    const transport = vi.fn(
      () =>
        new Promise<Response>((done) => {
          complete = done;
        }),
    );
    const kind = changed.startsWith("bucket") ? "bucket" : "cloud";
    const { el } = await mount(kind, transport);
    click(el);
    await vi.waitFor(() => expect(transport).toHaveBeenCalledOnce());
    if (changed === "bucket-folder") await folder(el, "other-folder");
    else
      (el as SetupCloudRestoreScreen).view = {
        ...approved,
        requestId: changed === "cloud-request" ? "new-request" : approved.requestId,
        point: {
          ...approved.point,
          id: changed === "cloud-point" ? "new-point" : approved.point.id,
        },
      };
    await el.updateComplete;
    await child(el).updateComplete;
    const response = Response.json(kind === "bucket" ? restorable : saved);
    const read = vi.spyOn(response, "text");
    complete(response);
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    await read.mock.results[0]!.value;
    await child(el).updateComplete;
    expect(checkPage(el)).toBeNull();
    expect(shown(el)).not.toContain("Amber Hill");
  },
);
it("asks the bucket's old-box question after a live-source preview refusal, then reviews the confirmed source", async () => {
  const transport = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "restore.stream_source_live",
            params: { lastChangeAt: "2026-10-14T12:00:00Z" },
          },
        },
        { status: 409 },
      ),
    )
    .mockImplementation(async () => Response.json(restorable));
  const { el } = await mount("bucket", transport);
  click(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=old-box-gone]")).not.toBeNull(),
  );
  const checkbox = el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=old-box-gone]")!;
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event("change"));
  await el.updateComplete;
  await child(el).updateComplete;
  click(el);
  await vi.waitFor(() => expect(shown(el)).toContain("Amber Hill"));
  expect(JSON.parse(transport.mock.calls[1]![1].body)).toEqual({
    bucket: { ...REVIEWED_BUCKET.bucket, prefix: "private-folder" },
    masterKey: REVIEWED_BUCKET.masterKey,
    oldBoxGone: true,
  });
  await backFromCheckPage(el);
  await folder(el, "other-folder");
  expect(el.shadowRoot!.querySelector("[data-test=old-box-gone]")).toBeNull();
});
it("explains when review needs an exact folder and reviews a selected copy", async () => {
  const transport = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json(
        { error: { code: "restore.stream_folder_required", params: { folders: [] } } },
        { status: 409 },
      ),
    )
    .mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "restore.stream_folder_required",
            params: { folders: ["restaurant/old-box", "restaurant/other-box"] },
          },
        },
        { status: 409 },
      ),
    )
    .mockImplementation(async () => Response.json(restorable));
  const { el } = await mount("bucket", transport);
  click(el);
  const folderRefusal = () =>
    el.shadowRoot!.querySelector("[data-test=prefix]")?.shadowRoot?.querySelector("[data-error]")
      ?.textContent;
  await vi.waitFor(() =>
    expect(folderRefusal()).toBe("The box could not identify the backup without its exact folder."),
  );
  setLocale("es-ES");
  await vi.waitFor(() =>
    expect(folderRefusal()).toBe(
      "El servidor no pudo identificar la copia de seguridad sin su carpeta exacta.",
    ),
  );
  setLocale("en-GB");
  await folder(el, "restaurant");
  click(el);
  const choice = () => el.shadowRoot!.querySelector<HTMLElement>("[data-test=folder-choice]")!;
  const refusal = () => choice()?.shadowRoot?.querySelector("[data-error]")?.textContent;
  await vi.waitFor(() => expect(refusal()).toBe("This folder holds several copies."));
  setLocale("es-ES");
  await vi.waitFor(() => expect(refusal()).toBe("Esta carpeta contiene varias copias."));
  setLocale("en-GB");
  await el.updateComplete;
  expect(transport).toHaveBeenCalledTimes(2);
  expect(JSON.parse(transport.mock.calls[1]![1].body)).toMatchObject({
    bucket: { prefix: "restaurant" },
  });
  await chooseOption(choice(), "restaurant/old-box");
  await el.updateComplete;
  await child(el).updateComplete;
  click(el);
  await vi.waitFor(() => expect(shown(el)).toContain("Amber Hill"));
  expect(JSON.parse(transport.mock.calls[2]![1].body)).toMatchObject({
    bucket: { prefix: "restaurant/old-box" },
    masterKey: REVIEWED_BUCKET.masterKey,
  });
});

it.each(["bucket", "cloud"])("discards the %s preview after leaving", async (kind) => {
  let complete!: (response: Response) => void;
  const transport = vi.fn(
    () =>
      new Promise<Response>((done) => {
        complete = done;
      }),
  );
  const { el, host } = await mount(kind, transport);
  const panel = child(el);
  click(el);
  await vi.waitFor(() => expect(transport).toHaveBeenCalledOnce());
  host.remove();
  const response = Response.json(kind === "bucket" ? restorable : saved);
  const read = vi.spyOn(response, "text");
  complete(response);
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
  await read.mock.results[0]!.value;
  await panel.updateComplete;
  expect(checkPage(el)).toBeNull();
  expect(panel.shadowRoot!.textContent).not.toContain("Amber Hill");
});

it.each([
  [
    "setup.request_invalid",
    { field: "bucket" },
    "bucket",
    "The backup location details are incomplete or invalid.",
  ],
] as const)("puts %s beneath the bucket field it names", async (code, params, field, message) => {
  const { el } = await mount("bucket", async () =>
    Response.json({ error: { code, params } }, { status: 400 }),
  );
  click(el);
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { error: string }>(`[data-test=${field}]`)!.error,
    ).toBe(message),
  );
});
