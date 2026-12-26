import { afterEach, expect, it, vi } from "vitest";
import { assertBackupFile, sendBackupFile } from "./backup-upload.js";
import { SetupApi } from "./client.js";

const WBK = [0x57, 0x42, 0x4b, 0x31];
const URL = "https://box/setup-api/recovery/upload";

function fileOf(bytes: number[], size = bytes.length): File {
  const file = new File([new Uint8Array(bytes)], "copia (1).enc");
  Object.defineProperty(file, "size", { value: size });
  return file;
}

class FakeXhr extends EventTarget {
  static last?: FakeXhr;
  readonly upload = new EventTarget();
  readonly open = vi.fn();
  readonly setRequestHeader = vi.fn();
  readonly send = vi.fn();
  readonly abort = vi.fn();
  status = 0;
  responseText = "";
  constructor() {
    super();
    FakeXhr.last = this;
  }
  answer(status: number, responseText: string) {
    Object.assign(this, { status, responseText });
    this.dispatchEvent(new Event("load"));
  }
}

afterEach(() => vi.unstubAllGlobals());

const refusal = (code: string) => JSON.stringify({ error: { code, params: {} } });
const welcome = async () => new Response(null, { status: 204 });

/** Sends a backup to a box that answers `asked` when asked whether it takes one of that size. */
function send(asked: () => Promise<Response> = welcome) {
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  FakeXhr.last = undefined;
  const file = fileOf([...WBK, 2]);
  const fetchImpl = vi.fn<typeof fetch>(asked);
  const onSent = vi.fn();
  const cancel = new AbortController();
  const answer = new SetupApi("https://box", fetchImpl).uploadBackup(file, onSent, cancel.signal);
  answer.catch(() => {});
  return { answer, file, fetchImpl, onSent, cancel, xhr: () => vi.waitUntil(() => FakeXhr.last) };
}

it.each([
  ["a backup", fileOf([...WBK, 2, 9]), undefined],
  ["exactly 4 GB", fileOf([...WBK, 2], 4_000_000_000), undefined],
  ["one byte over", fileOf([...WBK, 2], 4_000_000_001), "restore.upload_too_large"],
  ["a configuration export", fileOf([...WBK, 1, 9]), "restore.upload_not_backup"],
  ["a file cut short", fileOf(WBK), "restore.upload_not_backup"],
  ["an empty file", fileOf([]), "restore.upload_not_backup"],
])("checks a file before it is sent: %s", async (_, file, code) => {
  const refused = await assertBackupFile(file).catch((error: unknown) => error);
  expect(refused).toEqual(code && { code });
});

it("asks with the size, posts the file with its name, says each amount, and gives the box's answer", async () => {
  const { answer, file, fetchImpl, onSent, cancel, xhr: sent } = send();
  const xhr = await sent();
  const question = { method: "POST", credentials: "include", signal: cancel.signal };
  expect(fetchImpl.mock.calls).toEqual([[`${URL}?size=5`, question]]);
  expect(xhr.open).toHaveBeenCalledExactlyOnceWith("POST", `${URL}?name=copia%20(1).enc`);
  expect(xhr.setRequestHeader.mock.calls).toEqual([["Content-Type", "application/octet-stream"]]);
  expect(xhr.send.mock.calls[0]![0]).toBe(file);
  xhr.upload.dispatchEvent(new ProgressEvent("progress", { loaded: 2, total: 5 }));
  expect(onSent.mock.calls).toEqual([[2]]);
  const kept = { id: "u1", name: "copia (1).enc", size: 5 };
  xhr.answer(200, JSON.stringify(kept));
  expect(await answer).toEqual(kept);
});

const DROPPED = "restore.connection_interrupted";
const NO_SPACE = "restore.upload_no_space";
const BUSY = "restore.upload_in_progress";
it.each<[string, typeof welcome, ((xhr: FakeXhr) => void) | undefined, object]>([
  [
    "refuses its size",
    async () => new Response(refusal(NO_SPACE), { status: 507 }),
    undefined,
    { code: NO_SPACE, status: 507 },
  ],
  ["is not there when asked", () => Promise.reject(new TypeError()), undefined, { code: DROPPED }],
  ["refuses it", welcome, (x) => x.answer(409, refusal(BUSY)), { code: BUSY, status: 409 }],
  ["is not Waitron", welcome, (x) => x.answer(502, "<html>"), { code: "server.internal" }],
  ["stops waiting", welcome, (x) => x.answer(408, ""), { code: DROPPED, status: 408 }],
  ["goes away", welcome, (x) => x.dispatchEvent(new Event("error")), { code: DROPPED }],
])("a file for a box that %s", async (_, asked, happens, error) => {
  const { answer, xhr } = send(asked);
  if (happens !== undefined) happens(await xhr());
  await expect(answer).rejects.toMatchObject(error);
  expect(FakeXhr.last !== undefined).toBe(happens !== undefined);
});

it("stops sending when its signal aborts, and sends nothing once it has", async () => {
  const { cancel, xhr: sent } = send();
  const xhr = await sent();
  expect(xhr.abort).not.toHaveBeenCalled();
  cancel.abort();
  expect(xhr.abort).toHaveBeenCalledOnce();
  void sendBackupFile("/late", fileOf([]), () => {}, cancel.signal);
  expect(FakeXhr.last).toBe(xhr);
});

it("asks the box which file it holds", async () => {
  const fetchImpl = vi.fn(async () => new Response("null"));
  expect(await new SetupApi("https://box", fetchImpl).uploadedBackup()).toBeNull();
  expect(fetchImpl).toHaveBeenCalledWith(URL, { method: "GET", credentials: "include" });
});
