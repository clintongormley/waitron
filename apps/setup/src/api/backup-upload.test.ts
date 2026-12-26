import { afterEach, describe, expect, it, vi } from "vitest";
import { assertBackupFile, sendBackupFile } from "./backup-upload.js";
import { SetupApi } from "./client.js";

const KEPT = { id: "u1", name: "copia (1).enc", size: 5 };
const fileOf = (...bytes: number[]) => new File([new Uint8Array(bytes)], "copia (1).enc");
const WBK = [0x57, 0x42, 0x4b, 0x31];

function sized(file: File, size: number): File {
  Object.defineProperty(file, "size", { value: size });
  return file;
}

class FakeXhr extends EventTarget {
  static last: FakeXhr;
  readonly upload = new EventTarget();
  readonly headers: Record<string, string> = {};
  readonly abort = vi.fn();
  status = 0;
  responseText = "";
  opened?: [string, string];
  body?: unknown;
  constructor() {
    super();
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.opened = [method, url];
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.body = body;
  }
  answer(status: number, responseText: string) {
    Object.assign(this, { status, responseText });
    this.dispatchEvent(new Event("load"));
  }
}

afterEach(() => vi.unstubAllGlobals());

const refusal = (code: string, status: number) =>
  new Response(JSON.stringify({ error: { code, params: {} } }), { status });

/** Sends `file` to a box that answers 204 when asked whether it takes one of that size. */
async function send(file = fileOf(...WBK, 2), signal = new AbortController().signal) {
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  const before = FakeXhr.last;
  const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const amounts: number[] = [];
  const answer = new SetupApi("https://box", fetchImpl).uploadBackup(
    file,
    (sent) => amounts.push(sent),
    signal,
  );
  answer.catch(() => {});
  await vi.waitFor(() => expect(FakeXhr.last).not.toBe(before));
  return { answer, amounts, xhr: FakeXhr.last, file, fetchImpl, signal };
}

describe("a backup file checked before it is sent", () => {
  it.each([
    ["a backup", fileOf(...WBK, 2, 9), undefined],
    ["exactly 4 GB", sized(fileOf(...WBK, 2), 4_000_000_000), undefined],
    ["one byte over", sized(fileOf(...WBK, 2), 4_000_000_001), "restore.upload_too_large"],
    ["a configuration export", fileOf(...WBK, 1, 9), "restore.upload_not_backup"],
    ["a file cut short", fileOf(...WBK), "restore.upload_not_backup"],
    ["an empty file", fileOf(), "restore.upload_not_backup"],
  ])("%s", async (_, file, code) => {
    const checked = assertBackupFile(file);
    if (code === undefined) await expect(checked).resolves.toBeUndefined();
    else await expect(checked).rejects.toEqual({ code });
  });
});

describe("sending a backup file", () => {
  it("posts the file itself with its name, says each amount, and gives the box's answer", async () => {
    const { answer, amounts, xhr, file, fetchImpl, signal } = await send();
    expect(fetchImpl.mock.calls).toEqual([
      [
        "https://box/setup-api/recovery/upload?size=5",
        { method: "POST", credentials: "include", signal },
      ],
    ]);
    expect(xhr.opened).toEqual([
      "POST",
      "https://box/setup-api/recovery/upload?name=copia%20(1).enc",
    ]);
    expect(xhr.headers).toEqual({ "Content-Type": "application/octet-stream" });
    expect(xhr.body).toBe(file);
    for (const loaded of [2, 5])
      xhr.upload.dispatchEvent(new ProgressEvent("progress", { loaded, total: 5 }));
    xhr.answer(200, JSON.stringify(KEPT));
    expect(await answer).toEqual(KEPT);
    expect(amounts).toEqual([2, 5]);
  });

  it.each([
    [
      "the box's refusal",
      409,
      '{"error":{"code":"restore.upload_in_progress","params":{}}}',
      { code: "restore.upload_in_progress", params: {}, status: 409 },
    ],
    ["an answer that is not the box's", 502, "<html>", { code: "server.internal", status: 502 }],
    ["a time-out", 408, "", { code: "restore.connection_interrupted", status: 408 }],
  ])("%s", async (_, status, body, error) => {
    const { answer, xhr } = await send();
    xhr.answer(status, body);
    await expect(answer).rejects.toMatchObject(error);
  });

  it("a dropped connection has its own code", async () => {
    const { answer, xhr } = await send();
    xhr.dispatchEvent(new Event("error"));
    await expect(answer).rejects.toEqual({ code: "restore.connection_interrupted" });
  });

  it("stops sending when its signal aborts, and sends nothing once it has", async () => {
    const cancel = new AbortController();
    const { xhr } = await send(undefined, cancel.signal);
    expect(xhr.abort).not.toHaveBeenCalled();
    cancel.abort();
    expect(xhr.abort).toHaveBeenCalledOnce();
    void sendBackupFile("/late", fileOf(), () => {}, cancel.signal);
    expect(FakeXhr.last).toBe(xhr);
  });

  it.each([
    [
      "refuses the size",
      async () => refusal("restore.upload_no_space", 507),
      { code: "restore.upload_no_space", params: {}, status: 507 },
    ],
    [
      "does not answer",
      () => Promise.reject(new TypeError("offline")),
      { code: "restore.connection_interrupted" },
    ],
  ])("sends nothing to a box that %s", async (_, asked, error) => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    const before = FakeXhr.last;
    const box = new SetupApi("", asked);
    const sent = box.uploadBackup(fileOf(...WBK, 2), () => {}, new AbortController().signal);
    await expect(sent).rejects.toEqual(error);
    expect(FakeXhr.last).toBe(before);
  });

  it("asks the box which file it holds", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(null)));
    expect(await new SetupApi("", fetchImpl).uploadedBackup()).toBeNull();
    expect(fetchImpl).toHaveBeenCalledWith("/setup-api/recovery/upload", {
      method: "GET",
      credentials: "include",
    });
  });
});
