import { expect, it, vi, onTestFinished } from "vitest";
import { markPackUsed, replacementPack } from "./replacement-pack.js";

const credentials = { email: "owner@example.test", password: "typed now" };
const origin = "https://box.test";
const session = "/management-api/session";
const pack = "/api/backup/recovery-pack";
function response() {
  return new Response("%PDF-1.4\n%%EOF", {
    headers: {
      "Content-Type": "application/pdf",
      "X-Waitron-Recovery-Pack": "2",
      "X-Waitron-Recovery-Pack-Made-At": "2026-12-22T08:30:00.000Z",
      "X-Waitron-Master-Key": "private key",
      "X-Waitron-Master-Key-Name": "Key%202",
    },
  });
}

it("never submits the administrator password over HTTP", async () => {
  const send = vi.fn();
  await expect(replacementPack(credentials, "en", "http://box.test", send)).rejects.toMatchObject({
    code: "recovery.pack_connection_insecure",
  });
  expect(send).not.toHaveBeenCalled();
});

it("does not use an existing session after a password refusal", async () => {
  const send = vi
    .fn()
    .mockResolvedValue(Response.json({ error: { code: "password.invalid" } }, { status: 401 }));
  await expect(replacementPack(credentials, "en", origin, send)).rejects.toMatchObject({
    code: "password.invalid",
  });
  expect(send).toHaveBeenCalledTimes(1);
});

it.each(["confirmed", "lost", "different"] as const)(
  "returns only a confirmed key and ends the session (%s)",
  async (outcome) => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ personId: "admin", offerPasskey: false }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(response());
    if (outcome === "confirmed") send.mockResolvedValueOnce(new Response(null, { status: 204 }));
    else
      send
        .mockRejectedValueOnce(new TypeError("disconnected"))
        .mockResolvedValueOnce(
          Response.json({ masterKey: { name: "Key 2", pack: outcome === "lost" ? 2 : 1 } }),
        );
    send.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const made = replacementPack(credentials, "es", origin, send);
    if (outcome === "different") await expect(made).rejects.toBeDefined();
    else {
      const result = await made;
      await result.signOut();
      expect(result.masterKey).toEqual({ key: "private key", name: "Key 2" });
      expect(await result.pdf.text()).toBe("%PDF-1.4\n%%EOF");
    }
    expect(
      send.mock.calls.map(([url, init]) => [url, init.method, init.body && JSON.parse(init.body)]),
    ).toEqual([
      [session, "POST", credentials],
      [
        session + "/me/fresh-sign-in",
        "POST",
        { method: "password", password: credentials.password },
      ],
      [pack, "POST", { locale: "es", newMasterKey: true }],
      [pack + "/2/received", "POST", { masterKey: "private key" }],
      ...(outcome === "confirmed" ? [] : [[pack, "GET", undefined]]),
      [session, "DELETE", undefined],
    ]);
  },
);

it("leaves other sessions alone when a temporary password opens no session", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ changeRequired: "invitation" }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(replacementPack(credentials, "en", origin, send)).rejects.toMatchObject({
    code: "password.invalid",
  });
  expect(send).toHaveBeenCalledTimes(1);
});

it("ends the session without requesting a pack when fresh sign-in fails", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ personId: "admin", offerPasskey: false }))
    .mockResolvedValueOnce(Response.json({ error: { code: "password.invalid" } }, { status: 401 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(replacementPack(credentials, "en", origin, send)).rejects.toMatchObject({
    code: "password.invalid",
  });
  expect(send.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
    [session, "POST"],
    [session + "/me/fresh-sign-in", "POST"],
    [session, "DELETE"],
  ]);
});

it("hands over the confirmed key before sign-out and retries just the failed DELETE", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ personId: "admin" }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockRejectedValueOnce(new TypeError("disconnected"))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const result = await replacementPack(credentials, "en", origin, send);
  expect(result.masterKey.key).toBe("private key");
  expect(send).toHaveBeenCalledTimes(4);
  await expect(result.signOut()).rejects.toMatchObject({ code: "connection.failed" });
  await result.signOut();
  expect(send.mock.calls.slice(4).map(([url, init]) => [url, init.method])).toEqual([
    [session, "DELETE"],
    [session, "DELETE"],
  ]);
});

it("reports use only over HTTPS, even when the person immediately leaves Setup", async () => {
  const send = vi.fn().mockRejectedValue(new TypeError("disconnected"));
  await markPackUsed("private key", "http://box.test", send);
  expect(send).not.toHaveBeenCalled();
  expect(await markPackUsed("private key", origin, send)).toBe(false);
  send.mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect(await markPackUsed("private key", origin, send)).toBe(false);
  send.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await markPackUsed("private key", origin, send)).toBe(true);
  expect(send).toHaveBeenCalledWith(
    pack + "/used",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ masterKey: "private key" }),
      keepalive: true,
      redirect: "error",
    }),
  );
});

it("gives up on reporting a pack's use after 120 seconds", async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const limit = new AbortController();
    setTimeout(() => limit.abort(), ms);
    return limit.signal;
  });
  const answers: boolean[] = [];
  void markPackUsed(
    "private key",
    origin,
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  ).then((answer) => answers.push(answer));

  await vi.advanceTimersByTimeAsync(119_000);
  expect(answers).toEqual([]);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(answers).toEqual([false]);
});
