import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SetupApi, type ProvisionBody } from "./api/client.js";
import type { FirstSetupState } from "./api/first-setup-types.js";
import {
  FirstSetupSession,
  FIRST_SETUP_SESSION_KEY,
  startAgainRefusalCause,
} from "./first-setup-session.js";

const venue: ProvisionBody["venue"] = {
  country: "ES",
  taxId: "B12345674",
  legalName: "Olivo SL",
  taxpayerDomicile: "Madrid",
  name: "Olivo",
  fiscalTerritory: "ES-common",
  invoiceLocales: ["es-ES"],
  addressLine1: "Mayor 1",
  addressLine2: null,
  postalCode: "28001",
  city: "Madrid",
  province: "Madrid",
  timeZone: "Europe/Madrid",
  dayCutover: "05:00",
  seriesCode: "A",
  fullSeriesCode: "FF",
  correctiveSeriesCode: "R",
  fullCorrectiveSeriesCode: "FR",
  admin: {
    firstNames: "Elena",
    lastNames: "García",
    displayName: "Elena",
    email: "elena@example.test",
    pin: "1357",
    password: "administrator password",
  },
};
const { password: _, pin: __, ...publicAdmin } = venue.admin;
void _;
void __;
const initial: FirstSetupState = {
  attemptId: "bd185bdc-b7dd-4abb-991a-a9c3d613d38e",
  nodeId: "75544019-26d4-4448-91b0-e803a12f7610",
  administratorId: "c67ebebf-632b-4481-9b83-f78cb7ece82f",
  revision: 1,
  ownerGeneration: 1,
  status: "claimed",
  consumptionIntent: false,
  environment: "production",
  venue: { ...venue, admin: publicAdmin },
  modules: [{ module: "example-module", version: "1" }],
};
const sessions: FirstSetupSession[] = [];
beforeEach(() => sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY));
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose();
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
});
function json(value: unknown) {
  return Response.json(value);
}
function create(
  handler: (path: string, body: unknown, headers: Headers) => Promise<Response> | Response,
) {
  const requests: { path: string; body: unknown; headers: Headers }[] = [];
  const api = new SetupApi("", async (input, init) => {
    const request = {
      path: String(input),
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
      headers: new Headers(init?.headers),
    };
    requests.push(request);
    return handler(request.path, request.body, request.headers);
  });
  const session = new FirstSetupSession(api);
  sessions.push(session);
  return { session, requests };
}
const claim = () => json({ state: initial, capability: "A".repeat(43), ownerGeneration: 1 });
const ends = (path: string, suffix: string) => path.endsWith(`/${suffix}`);
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("first setup tab ownership", () => {
  it("sends no competing claim after a public read discovers an already claimed venue", async () => {
    const { session, requests } = create(() => json({ claimed: true }));
    await session.open();
    await session.refresh();
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).claimPending).toBe(true);
    await expect(session.claim(venue)).rejects.toMatchObject({ code: "setup.owner_required" });
    expect(requests.map((r) => r.path)).toEqual(["/setup-api/first-setup/status"]);
  });

  it("allows correction of a refused claim only after a public read confirms that no attempt was created", async () => {
    let claims = 0;
    const { session, requests } = create((path) => {
      if (ends(path, "status")) return json({ claimed: false });
      if (++claims === 1)
        return Response.json(
          { error: { code: "setup.request_invalid", params: { field: "venue.legalName" } } },
          { status: 400 },
        );
      return claim();
    });
    await session.open();
    await expect(session.claim(venue)).rejects.toMatchObject({ code: "setup.request_invalid" });
    await expect(session.claim(venue)).rejects.toMatchObject({ code: "setup.owner_required" });
    await session.refresh();
    expect(session.recoveryRequired).toBe(false);
    await session.claim(venue);
    expect(requests.map((r) => r.path)).toEqual([
      "/setup-api/first-setup/claim",
      "/setup-api/first-setup/status",
      "/setup-api/first-setup/claim",
    ]);
    expect(requests[2]!.body).toEqual(requests[0]!.body);
    expect(session.state?.attemptId).toBe(initial.attemptId);
  });

  it("keeps a claim with a lost answer reserved when the public read finds an existing attempt", async () => {
    const { session, requests } = create((path) => {
      if (ends(path, "claim")) throw new TypeError("lost claim answer");
      return json({ claimed: true });
    });
    await session.open();
    await expect(session.claim(venue)).rejects.toThrow("lost claim answer");
    await session.refresh();
    expect(session.recoveryRequired).toBe(true);
    await expect(session.claim(venue)).rejects.toMatchObject({ code: "setup.owner_required" });
    expect(requests).toHaveLength(2);
  });

  it("drops a public-import answer after its screen is disposed without replacing retained state", async () => {
    const answer = deferred<Response>();
    const started = deferred<void>();
    const { session } = create((path) => {
      if (ends(path, "claim")) return claim();
      started.resolve();
      return answer.promise;
    });
    await session.open();
    await session.claim(venue);
    const pending = session.importInput("example-module", { allocation: "public" });
    await started.promise;
    await session.dispose();
    answer.resolve(json({ state: { ...initial, revision: 2 } }));
    await expect(pending).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    expect(session.state).toBeUndefined();
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner.revision).toBe(1);
  });

  it("also locks the frozen attempt when a second tab presents a different tab lock id", async () => {
    const { session } = create(claim);
    await session.open();
    await session.claim(venue);
    let retained = JSON.stringify({
      ...JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!),
      tabLockId: "D".repeat(43),
    });
    const storage = {
      getItem: () => retained,
      setItem: (_key: string, value: string) => {
        retained = value;
      },
    };
    let sent = false;
    const second = new FirstSetupSession(
      new SetupApi("", async () => {
        sent = true;
        return claim();
      }),
      { storage },
    );
    sessions.push(second);
    await expect(second.open()).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    expect(sent).toBe(false);
    await session.dispose();
    await second.open();
    expect(second.recoveryRequired).toBe(false);
  });

  it("keeps the newest valid revision when an older status answer arrives", async () => {
    const { session } = create((path) => {
      if (ends(path, "claim")) return claim();
      if (ends(path, "input"))
        return json({ state: { ...initial, revision: 3, status: "consumption-intent" } });
      return json({
        claimed: true,
        state: { ...initial, revision: 2, status: "consumption-intent" },
      });
    });
    await session.open();
    await session.claim(venue);
    await session.importInput("example-module", {});
    await expect(session.refresh()).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    expect(session.state?.revision).toBe(3);
  });

  it.each([
    { nodeId: undefined },
    { administratorId: undefined },
    { attemptId: undefined },
    { status: "unknown" },
    { environment: "dev" },
    { modules: null },
  ])("leaves the claim pending when the first claim reply is malformed: %j", async (change) => {
    const { session } = create(() =>
      json({ state: { ...initial, ...change }, capability: "A".repeat(43), ownerGeneration: 1 }),
    );
    await session.open();
    await expect(session.claim(venue)).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    const saved = JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!);
    expect(saved.claimPending).toBe(true);
    expect(saved.owner).toBeUndefined();
    expect(session.state).toBeUndefined();
  });

  it("keeps public download, independent enrolment and publication settings on distinct owner-bound routes", async () => {
    const request = {
      attemptId: initial.attemptId,
      modules: [{ module: "example-module", request: { public: "request" } }],
    };
    const { session, requests } = create((path) => {
      if (ends(path, "claim")) return claim();
      if (ends(path, "request")) return json(request);
      if (ends(path, "fiscal-test")) return json({ status: "accepted" });
      if (ends(path, "provision")) return json({ provisioned: true, restarting: true });
      return json({ state: initial });
    });
    await session.open();
    await session.claim(venue);
    await expect(session.request()).resolves.toEqual(request);
    await session.enrol(
      "example-module",
      { publicKey: "independent-key" },
      "compared-full-fingerprint",
    );
    const settings = {
      mode: "live" as const,
      aeatCert: {
        pfxBase64: "certificate",
        passphrase: "certificate password",
      },
      email: {
        server: "smtp.test",
        port: 465,
        encryption: "tls" as const,
        user: "user",
        password: "smtp password",
        from: "mail@example.test",
      },
    };
    await expect(session.runFiscalTest(settings)).resolves.toEqual({ status: "accepted" });
    await expect(session.provision(settings, "es")).resolves.toEqual({
      provisioned: true,
      restarting: true,
    });
    expect(requests[2]!.body).toEqual({
      module: "example-module",
      publicKey: { publicKey: "independent-key" },
      comparison: "compared-full-fingerprint",
    });
    expect(requests.slice(3).map((item) => item.body)).toEqual([
      { ...settings, firstSetup: { attemptId: initial.attemptId, revision: 1 } },
      { ...settings, firstSetup: { attemptId: initial.attemptId, revision: 1 } },
    ]);
    expect(requests[4]!.headers.get("accept-language")).toBe("es");
    const persisted = sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!;
    expect(persisted).not.toContain("certificate password");
    expect(persisted).not.toContain("smtp password");
    await expect(session.provision(settings)).rejects.toMatchObject({
      code: "setup.owner_required",
    });
    expect(requests.filter((item) => ends(item.path, "provision"))).toHaveLength(1);
  });

  it("allows explicit retirement of an uncertain assignment while preserving its consumed identity", async () => {
    const { session, requests } = create((path) => {
      if (ends(path, "claim")) return claim();
      if (ends(path, "status"))
        return json({ claimed: true, state: { ...initial, status: "uncertain", revision: 2 } });
      return json({ state: { ...initial, status: "abandoned", revision: 3 } });
    });
    await session.open();
    await session.claim(venue);
    await session.refresh();
    await session.abandon();
    expect(session.state?.status).toBe("abandoned");
    expect(requests[2]!.body).toEqual({});
    expect(requests[2]!.headers.get("x-waitron-setup-revision")).toBe("2");
  });

  it("projects an owned readiness request to publication settings even if its caller hands it a full wizard draft", async () => {
    const { session, requests } = create((path) =>
      ends(path, "claim") ? claim() : json({ status: "accepted" }),
    );
    await session.open();
    await session.claim(venue);
    await session.runFiscalTest({
      mode: "live",
      venue,
      initialOperations: { trust: "must stay outside" },
    } as Parameters<FirstSetupSession["runFiscalTest"]>[0]);
    expect(requests[1]!.body).toEqual({
      mode: "live",
      firstSetup: { attemptId: initial.attemptId, revision: 1 },
    });
  });

  it("persists the random tab lock id before sending a claim, with only owner credentials retained afterwards", async () => {
    let sent: Record<string, unknown> | undefined;
    let storedLockId: unknown;
    const { session, requests } = create((_path, body) => {
      sent = body as Record<string, unknown>;
      const stored = JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!);
      storedLockId = stored.tabLockId;
      expect(stored).toEqual({
        version: 1,
        tabLockId: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        claimPending: true,
      });
      return claim();
    });
    await session.open();
    await session.claim(venue, "es");
    expect(sent).toEqual({ venue });
    expect(requests[0]!.headers.get("accept-language")).toBe("es");
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!)).toEqual({
      version: 1,
      tabLockId: storedLockId,
      claimPending: false,
      owner: {
        attemptId: initial.attemptId,
        revision: 1,
        ownerGeneration: 1,
        capability: "A".repeat(43),
      },
    });
    expect(session.state).toEqual(initial);
  });

  it("a reload with a saved key carries on: the status read sends the saved key, and the next change is sent with no password", async () => {
    const first = create(claim);
    await first.session.open();
    await first.session.claim(venue);
    const stored = JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!);
    await first.session.dispose();
    const next = create((path) =>
      ends(path, "status")
        ? json({ claimed: true, state: { ...initial, revision: 2 } })
        : json({ state: { ...initial, revision: 3, status: "consumption-intent" } }),
    );
    await next.session.open();
    expect(next.requests).toEqual([]);
    expect(next.session.recoveryRequired).toBe(false);
    await next.session.refresh();
    expect(next.requests.map((r) => r.path)).toEqual(["/setup-api/first-setup/status"]);
    expect(next.requests[0]!.headers.get("X-Waitron-Setup-Owner")).toBe("A".repeat(43));
    expect(next.session.state).toEqual({ ...initial, revision: 2 });
    expect(next.session.recoveryRequired).toBe(false);
    await next.session.importInput("example-module", { allocation: "public" });
    expect(next.requests[1]!.path).toBe("/setup-api/first-setup/input");
    expect(next.requests[1]!.body).toEqual({
      module: "example-module",
      input: { allocation: "public" },
    });
    expect(next.requests[1]!.headers.get("X-Waitron-Setup-Owner")).toBe("A".repeat(43));
    expect(next.requests[1]!.headers.get("x-waitron-setup-revision")).toBe("2");
    const saved = JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!);
    expect(saved.tabLockId).toBe(stored.tabLockId);
    expect(saved.owner.capability).toBe("A".repeat(43));
    expect(saved.owner.revision).toBe(3);
  });

  it("a claim whose answer was lost: after a reload the tab holds no key, reports recoveryRequired, and refuses the changes that reach the key check setup.owner_required", async () => {
    const first = create(() => {
      throw new TypeError("network unavailable");
    });
    await first.session.open();
    await expect(first.session.claim(venue)).rejects.toThrow("network unavailable");
    const stored = sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!;
    await expect(first.session.claim(venue)).rejects.toMatchObject({
      code: "setup.owner_required",
    });
    expect(first.requests).toHaveLength(1);
    await first.session.dispose();
    const next = create(() => {
      throw new Error("must not send");
    });
    await next.session.open();
    expect(next.requests).toEqual([]);
    expect(next.session.recoveryRequired).toBe(true);
    expect(next.session.state).toBeUndefined();
    const saved = JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!);
    expect(saved).toEqual(JSON.parse(stored));
    expect(saved.owner).toBeUndefined();
    const email = {} as Parameters<FirstSetupSession["runEmailTest"]>[0];
    for (const change of [
      () => next.session.claim(venue),
      () => next.session.abandon(),
      () => next.session.request(),
      () => next.session.runEmailTest(email),
      () => next.session.runFiscalTest({ mode: "live" }),
      () => next.session.provision({ mode: "live" }),
    ])
      await expect(change()).rejects.toMatchObject({ code: "setup.owner_required" });
    expect(next.requests).toEqual([]);
  });

  it("refuses a duplicate tab's real Web Lock before any HTTP, and releases only its own hold", async () => {
    const first = create(claim);
    await first.session.open();
    const second = create(claim);
    await expect(second.session.open()).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    expect(second.requests).toEqual([]);
    await second.session.dispose();
    const locks = await navigator.locks.query();
    expect(locks.held?.some((lock) => lock.name?.startsWith("waitron:first-setup:"))).toBe(true);
    await first.session.dispose();
    const third = create(claim);
    await third.session.open();
    expect(third.requests).toEqual([]);
  });

  it("a duplicated tab holding the same saved key is refused before any HTTP while the first holds it", async () => {
    const first = create(claim);
    await first.session.open();
    await first.session.claim(venue);
    const stored = sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!;
    expect(JSON.parse(stored).owner.capability).toBe("A".repeat(43));
    const second = create(claim);
    await expect(second.session.open()).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    expect(second.requests).toEqual([]);
    expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).toBe(stored);
    await second.session.dispose();
    await first.session.dispose();
    const third = create(() => json({ claimed: true, state: initial }));
    await third.session.open();
    expect(third.session.recoveryRequired).toBe(false);
    await third.session.refresh();
    expect(third.session.state).toEqual(initial);
  });

  it("a saved key the box answers from its repair page is dropped, and the tab reads as holding none", async () => {
    const first = create(claim);
    await first.session.open();
    await first.session.claim(venue);
    await first.session.dispose();
    const next = create((path) => {
      if (ends(path, "status")) return json({ claimed: true, resolution: true });
      throw new Error("must not send");
    });
    await next.session.open();
    await next.session.refresh();
    expect(next.requests[0]!.headers.get("X-Waitron-Setup-Owner")).toBe("A".repeat(43));
    expect(next.session.state).toBeUndefined();
    expect(next.session.recoveryRequired).toBe(true);
    const saved = JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!);
    expect(saved).not.toHaveProperty("owner");
    expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).not.toContain("A".repeat(43));
    await expect(next.session.claim(venue)).rejects.toMatchObject({
      code: "setup.owner_required",
    });
    await expect(next.session.abandon()).rejects.toMatchObject({ code: "setup.owner_required" });
    expect(next.requests).toHaveLength(1);
    await next.session.dispose();
    const reloaded = create(() => {
      throw new Error("must not send");
    });
    await reloaded.session.open();
    expect(reloaded.session.recoveryRequired).toBe(true);
    await expect(reloaded.session.claim(venue)).rejects.toMatchObject({
      code: "setup.owner_required",
    });
    expect(reloaded.requests).toEqual([]);
  });

  it("a tab holding a live state that the box then answers from its repair page holds no state and no key", async () => {
    let repair = false;
    const { session } = create((path) => {
      if (!ends(path, "status")) return claim();
      return json(repair ? { claimed: true, resolution: true } : { claimed: true, state: initial });
    });
    await session.open();
    await session.claim(venue);
    expect(session.state).toEqual(initial);
    repair = true;
    await session.refresh();
    expect(session.state).toBeUndefined();
    expect(session.recoveryRequired).toBe(true);
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!)).not.toHaveProperty(
      "owner",
    );
  });

  it.each([
    [{ claimed: true, resolution: true, state: initial }, undefined],
    [{ claimed: false, resolution: true }, "setup.attempt_conflict"],
  ])("a saved key is kept unless the answer is the repair page's: %j", async (answer, refused) => {
    const first = create(claim);
    await first.session.open();
    await first.session.claim(venue);
    await first.session.dispose();
    const next = create(() => json(answer));
    await next.session.open();
    if (refused) await expect(next.session.refresh()).rejects.toMatchObject({ code: refused });
    else await next.session.refresh();
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner.capability).toBe(
      "A".repeat(43),
    );
  });

  it.each([
    [false, false],
    [true, true],
  ])(
    "a saved key the box refuses on the status read is dropped, and the tab reads again as holding none (claimed=%s)",
    async (claimed, recoveryRequired) => {
      const first = create(claim);
      await first.session.open();
      await first.session.claim(venue);
      await first.session.dispose();
      const next = create((_path, _body, headers) =>
        headers.has("X-Waitron-Setup-Owner")
          ? Response.json({ error: { code: "setup.owner_required", params: {} } }, { status: 403 })
          : json({ claimed }),
      );
      await next.session.open();
      await next.session.refresh();
      expect(next.requests.map((r) => r.headers.has("X-Waitron-Setup-Owner"))).toEqual([
        true,
        false,
      ]);
      expect(next.session.state).toBeUndefined();
      expect(next.session.recoveryRequired).toBe(recoveryRequired);
      expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).not.toContain("A".repeat(43));
    },
  );

  it("a status read refused for another reason keeps the saved key", async () => {
    const first = create(claim);
    await first.session.open();
    await first.session.claim(venue);
    await first.session.dispose();
    const next = create(() =>
      Response.json({ error: { code: "setup.attempt_invalid", params: {} } }, { status: 409 }),
    );
    await next.session.open();
    await expect(next.session.refresh()).rejects.toMatchObject({ code: "setup.attempt_invalid" });
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner.capability).toBe(
      "A".repeat(43),
    );
  });

  it("a tab that dropped its saved key can claim the new attempt once the box reports none", async () => {
    const replacement = { ...initial, attemptId: "46e8d046-783d-450b-a355-a6343d33f551" };
    const first = create(claim);
    await first.session.open();
    await first.session.claim(venue);
    await first.session.dispose();
    let answers = 0;
    const next = create((path) => {
      if (ends(path, "status"))
        return json(++answers === 1 ? { claimed: true, resolution: true } : { claimed: false });
      return json({ state: replacement, capability: "B".repeat(43), ownerGeneration: 1 });
    });
    await next.session.open();
    await next.session.refresh();
    await next.session.refresh();
    expect(next.session.recoveryRequired).toBe(false);
    await next.session.claim(venue);
    expect(next.session.state?.attemptId).toBe(replacement.attemptId);
  });

  it("rejects corrupt retained session data instead of silently starting a new event", async () => {
    sessionStorage.setItem(FIRST_SETUP_SESSION_KEY, '{"version":2,"tabLockId":"bad"}');
    const { session, requests } = create(claim);
    await expect(session.open()).rejects.toMatchObject({ code: "setup.attempt_invalid" });
    expect(requests).toEqual([]);
    expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).toBe('{"version":2,"tabLockId":"bad"}');
  });

  it.each([
    [
      "an error-report choice other than yes",
      (saved: Record<string, unknown>) => ({ ...saved, errorReportsEnabled: false }),
    ],
    [
      "an error-report choice with no claimed attempt",
      (saved: Record<string, unknown>) => {
        const withoutOwner: Record<string, unknown> = { ...saved, errorReportsEnabled: true };
        delete withoutOwner.owner;
        return withoutOwner;
      },
    ],
  ])("rejects retained session data holding %s, calling no server", async (_, corrupt) => {
    const first = create(claim);
    await first.session.open();
    await first.session.claim(venue);
    await first.session.dispose();
    const saved = JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!) as Record<
      string,
      unknown
    >;
    expect(saved.owner).toBeDefined();
    const stored = JSON.stringify(corrupt(saved));
    sessionStorage.setItem(FIRST_SETUP_SESSION_KEY, stored);
    const { session, requests } = create(claim);
    await expect(session.open()).rejects.toMatchObject({ code: "setup.attempt_invalid" });
    expect(requests).toEqual([]);
    expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).toBe(stored);
  });

  it("never calls the server if durable tab storage is unavailable", async () => {
    const { session, requests } = create(claim);
    const storage = Object.create(sessionStorage) as Storage;
    Object.defineProperty(storage, "getItem", { value: () => null });
    Object.defineProperty(storage, "setItem", {
      value: () => {
        throw new DOMException("unavailable", "QuotaExceededError");
      },
    });
    const blocked = new FirstSetupSession(
      new SetupApi("", async () => {
        throw new Error("must not send");
      }),
      { storage },
    );
    sessions.push(blocked);
    await expect(blocked.open()).rejects.toThrow("unavailable");
    expect(requests).toEqual([]);
    expect(session.state).toBeUndefined();
  });

  it("ignores a claim answer delivered after the owner screen was disposed", async () => {
    const answer = deferred<Response>();
    const started = deferred<void>();
    const { session } = create(() => {
      started.resolve();
      return answer.promise;
    });
    await session.open();
    const pending = session.claim(venue);
    await started.promise;
    await session.dispose();
    answer.resolve(claim());
    await expect(pending).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    expect(session.state).toBeUndefined();
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).claimPending).toBe(true);
  });

  it("serializes owner writes and advances all later calls to the server's exact revision", async () => {
    const answer = deferred<Response>();
    const started = deferred<void>();
    const { session, requests } = create((path) => {
      if (ends(path, "claim")) return claim();
      if (ends(path, "reconfirm")) return json({ reconfirmation: "fresh-proof" });
      if (ends(path, "candidates")) {
        started.resolve();
        return answer.promise;
      }
      return json({ state: { ...initial, revision: 3, status: "consumption-intent" } });
    });
    await session.open();
    await session.claim(venue);
    const pending = session.candidates(
      "example-module",
      { serials: [9] },
      async () => "administrator password",
    );
    await started.promise;
    await expect(session.importInput("example-module", {})).rejects.toMatchObject({
      code: "setup.attempt_conflict",
    });
    answer.resolve(json({ state: { ...initial, revision: 3, status: "consumption-intent" } }));
    await pending;
    await session.importInput("example-module", { allocation: "public" });
    expect(requests.map((r) => r.path)).toEqual([
      "/setup-api/first-setup/claim",
      "/setup-api/first-setup/reconfirm",
      "/setup-api/first-setup/candidates",
      "/setup-api/first-setup/input",
    ]);
    expect(requests[2]!.body).toEqual({
      module: "example-module",
      proposal: { serials: [9] },
      reconfirmation: "fresh-proof",
    });
    expect(requests[3]!.headers.get("x-waitron-setup-revision")).toBe("3");
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner.revision).toBe(3);
  });

  it("blocks blind resubmission after an unanswered write and permits a read of its newest outcome", async () => {
    const { session, requests } = create((path) => {
      if (ends(path, "claim")) return claim();
      if (ends(path, "input")) throw new TypeError("lost response");
      return json({ claimed: true, state: { ...initial, revision: 4, status: "publication" } });
    });
    await session.open();
    await session.claim(venue);
    await expect(session.importInput("example-module", {})).rejects.toThrow("lost response");
    await expect(session.importInput("example-module", {})).rejects.toMatchObject({
      code: "setup.owner_required",
    });
    await session.refresh();
    expect(requests.map((r) => r.path)).toEqual([
      "/setup-api/first-setup/claim",
      "/setup-api/first-setup/input",
      "/setup-api/first-setup/status",
    ]);
    expect(session.state?.revision).toBe(4);
    expect(session.state?.status).toBe("publication");
  });

  it.each([
    { attemptId: "other-attempt" },
    { nodeId: "other-node" },
    { administratorId: "other-administrator" },
    { revision: 0 },
    { ownerGeneration: 2 },
  ])("refuses a response crossing the frozen binding or going backwards: %j", async (change) => {
    const { session } = create((path) =>
      ends(path, "claim") ? claim() : json({ state: { ...initial, ...change } }),
    );
    await session.open();
    await session.claim(venue);
    await expect(session.importInput("example-module", {})).rejects.toMatchObject({
      code: "setup.attempt_conflict",
    });
    expect(session.state).toEqual(initial);
  });

  it("reconfirms activation separately and sends no replacement venue, administrator credentials or public trust", async () => {
    const { session, requests } = create((path) => {
      if (ends(path, "claim")) return claim();
      if (ends(path, "reconfirm")) return json({ reconfirmation: "activation-proof" });
      if (ends(path, "provision")) return json({ provisioned: true, restarting: true });
      return json({ state: initial });
    });
    await session.open();
    await session.claim(venue);
    await session.confirm("example-module", { priorActivation: "none" }, "administrator password");
    await session.provision({ mode: "live" });
    expect(requests[1]!.body).toEqual({
      password: "administrator password",
      purpose: "activation",
    });
    expect(requests[2]!.body).toEqual({
      module: "example-module",
      statement: { priorActivation: "none" },
      reconfirmation: "activation-proof",
    });
    expect(requests[3]!.body).toEqual({
      mode: "live",
      firstSetup: { attemptId: initial.attemptId, revision: 1 },
    });
    expect(JSON.stringify(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY))).not.toContain(
      "administrator password",
    );
  });

  it("resends the same error-report choice on a Live publication retry after reload", async () => {
    const first = create((path) =>
      ends(path, "claim") ? claim() : Promise.reject(new TypeError("lost response")),
    );
    await first.session.open();
    await first.session.claim(venue);
    const settings = { mode: "live" as const, errorReportsEnabled: true };
    await expect(first.session.provision(settings)).rejects.toThrow("lost response");
    const original = first.requests.find((request) => ends(request.path, "provision"))?.body;
    expect(original).toMatchObject(settings);
    await first.session.dispose();
    const next = create((path) =>
      ends(path, "provision")
        ? json({ provisioned: true, restarting: true })
        : json({ claimed: true, state: initial }),
    );
    await next.session.open();
    await next.session.refresh();
    expect(next.session.errorReportsEnabled).toBe(true);
    await next.session.provision({ mode: "live" });
    expect(next.requests.at(-1)?.body).toEqual(original);
  });

  it("reads a lost activation result without a second activation, even after a reload", async () => {
    const first = create((path) =>
      ends(path, "claim") ? claim() : Promise.reject(new TypeError("lost response")),
    );
    await first.session.open();
    await first.session.claim(venue);
    await expect(first.session.provision({ mode: "live" })).rejects.toThrow("lost response");
    await expect(first.session.provision({ mode: "live" })).rejects.toMatchObject({
      code: "setup.owner_required",
    });
    await first.session.dispose();
    const next = create(() =>
      json({ claimed: true, state: { ...initial, revision: 8, status: "complete" } }),
    );
    await next.session.open();
    await next.session.refresh();
    expect(next.session.state?.status).toBe("complete");
    expect(next.requests.map((r) => r.path)).toEqual(["/setup-api/first-setup/status"]);
    await expect(next.session.provision({ mode: "live" })).rejects.toMatchObject({
      code: "setup.attempt_conflict",
    });
    expect(first.requests.filter((r) => ends(r.path, "provision"))).toHaveLength(1);
  });

  it("rejects public request downloads for another event and unselected modules before sending input", async () => {
    const { session, requests } = create((path) =>
      ends(path, "claim") ? claim() : json({ attemptId: "another-event", modules: [] }),
    );
    await session.open();
    await session.claim(venue);
    await expect(session.request()).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    await expect(session.importInput("unselected", {})).rejects.toMatchObject({
      code: "setup.attempt_conflict",
    });
    expect(requests).toHaveLength(2);
  });

  it("retains abandonment and consumed history rather than clearing the saved identity", async () => {
    const { session, requests } = create((path) =>
      ends(path, "claim")
        ? claim()
        : json({ state: { ...initial, revision: 2, status: "abandoned" } }),
    );
    await session.open();
    await session.claim(venue);
    await session.abandon();
    expect(session.state?.status).toBe("abandoned");
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner.attemptId).toBe(
      initial.attemptId,
    );
    await expect(session.claim(venue)).rejects.toMatchObject({ code: "setup.owner_required" });
    expect(requests).toHaveLength(2);
  });
});

describe("explicit replacement after abandonment", () => {
  it("starts a new event only after the server reports unconsumed abandonment, keeping the same tab lock id", async () => {
    let claims = 0;
    const next = {
      ...initial,
      attemptId: "46e8d046-783d-450b-a355-a6343d33f551",
      nodeId: "8319e8c4-f671-45bf-bdd2-df3d99118c28",
    };
    const { session, requests } = create((path) => {
      if (ends(path, "claim"))
        return ++claims === 1
          ? claim()
          : json({ state: next, capability: "B".repeat(43), ownerGeneration: 1 });
      if (ends(path, "abandon"))
        return json({
          state: { ...initial, revision: 2, status: "abandoned", consumptionIntent: false },
        });
      throw new Error("unexpected action");
    });
    await session.open();
    await session.claim(venue);
    const firstLockId = JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).tabLockId;
    await session.abandon();
    await session.replaceAbandoned(venue);
    expect(session.state?.attemptId).toBe(next.attemptId);
    expect(session.state?.nodeId).toBe(next.nodeId);
    expect(requests.filter((r) => ends(r.path, "claim")).map((r) => r.body)).toEqual([
      { venue },
      { venue },
    ]);
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).tabLockId).toBe(
      firstLockId,
    );
    expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner.attemptId).toBe(
      next.attemptId,
    );
  });
  it.each(["claimed", "uncertain", "abandoned"] as const)(
    "refuses replacement of a consumed %s event before any new claim",
    async (status) => {
      const { session, requests } = create(() =>
        json({
          state: { ...initial, status, consumptionIntent: true },
          capability: "A".repeat(43),
          ownerGeneration: 1,
        }),
      );
      await session.open();
      await session.claim(venue);
      await expect(session.replaceAbandoned(venue)).rejects.toMatchObject({
        code: "setup.attempt_uncertain",
      });
      expect(requests).toHaveLength(1);
      expect(session.state?.attemptId).toBe(initial.attemptId);
    },
  );
  it("does not replace an active unconsumed event", async () => {
    const { session, requests } = create(claim);
    await session.open();
    await session.claim(venue);
    await expect(session.replaceAbandoned(venue)).rejects.toMatchObject({
      code: "setup.attempt_conflict",
    });
    expect(requests).toHaveLength(1);
  });
});

it("passes import intent only in the owner claim without persisting the wizard draft", async () => {
  const { session, requests } = create(() => claim());
  await session.open();
  await session.claim(venue, "es", { configurationImport: true, newTaxpayer: true });
  expect(requests[0]!.body).toMatchObject({ venue, configurationImport: true, newTaxpayer: true });
  expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).not.toContain("configurationImport");
});

it("releases a real tab lock granted after the session was disposed without opening it", async () => {
  const granted = deferred<void>();
  const gate = deferred<void>();
  const locks = {
    request: ((name: string, options: LockOptions, callback: LockGrantedCallback<unknown>) =>
      navigator.locks.request(name, options, async (lock) => {
        if (!lock) throw new Error("expected a real unique tab lock grant");
        granted.resolve();
        await gate.promise;
        return callback(lock);
      })) as LockManager["request"],
  } as LockManager;
  const session = new FirstSetupSession(
    new SetupApi("", async () => {
      throw new Error("unexpected API request");
    }),
    { locks },
  );
  sessions.push(session);
  const opened = session.open().then(
    () => ({ opened: true }),
    (error) => ({ opened: false, code: error.code }),
  );
  await granted.promise;
  const name = `waitron:first-setup:tab:${JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).tabLockId}`;
  const disposing = session.dispose();
  gate.resolve();
  try {
    expect(await opened).toEqual({ opened: false, code: "setup.attempt_conflict" });
  } finally {
    await session.dispose();
    await disposing;
  }
  expect((await navigator.locks.query()).held?.some((lock) => lock.name === name)).toBe(false);
  expect(session.state).toBeUndefined();
  await expect(session.claim(venue)).rejects.toMatchObject({ code: "setup.attempt_conflict" });
});

describe("module preparation in the owned tab", () => {
  it("returns opaque readings without storing them or sending a password", async () => {
    const { session, requests } = create((path) =>
      ends(path, "claim")
        ? claim()
        : json({
            state: initial,
            preparation: { id: "clock-comparison", clocks: ["box", "browser"] },
          }),
    );
    await session.open();
    await session.claim(venue);
    const before = sessionStorage.getItem(FIRST_SETUP_SESSION_KEY);
    expect(
      await session.preparation("example-module", { action: "compare-clocks", browser: null }),
    ).toEqual({ id: "clock-comparison", clocks: ["box", "browser"] });
    expect(requests.map(({ path }) => path)).toEqual([
      "/setup-api/first-setup/claim",
      "/setup-api/first-setup/preparation",
    ]);
    expect(requests[1]!.body).toEqual({
      module: "example-module",
      proposal: { action: "compare-clocks", browser: null },
    });
    expect(requests[1]!.headers.get("X-Waitron-Setup-Owner")).toBe("A".repeat(43));
    expect(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)).toBe(before);
    expect(session.state).toEqual(initial);
  });
  it("keeps a pending selection owned without turning it into consumption intent", async () => {
    const { session, requests } = create((path) =>
      ends(path, "claim")
        ? claim()
        : ends(path, "reconfirm")
          ? json({ reconfirmation: "proof" })
          : json({ state: initial, preparation: { status: "waiting", targetMs: 1234 } }),
    );
    await session.open();
    await session.claim(venue);
    await session.candidates(
      "example-module",
      { comparisonId: "comparison" },
      async () => "administrator password",
    );
    expect(await session.preparation("example-module", { action: "selection" })).toEqual({
      status: "waiting",
      targetMs: 1234,
    });
    expect(session.state?.status).toBe("claimed");
    expect(session.state?.consumptionIntent).toBe(false);
    expect(requests.map(({ path }) => path)).toEqual([
      "/setup-api/first-setup/claim",
      "/setup-api/first-setup/reconfirm",
      "/setup-api/first-setup/candidates",
      "/setup-api/first-setup/preparation",
    ]);
  });
  it("refuses another module before sending a preparation request", async () => {
    const { session, requests } = create(claim);
    await session.open();
    await session.claim(venue);
    await expect(session.preparation("foreign-module", {})).rejects.toMatchObject({
      code: "setup.attempt_conflict",
    });
    expect(requests).toHaveLength(1);
  });
  it("drops a delayed reading after the tab's session is disposed", async () => {
    const answer = deferred<Response>(),
      started = deferred<void>();
    const { session } = create((path) => {
      if (ends(path, "claim")) return claim();
      started.resolve();
      return answer.promise;
    });
    await session.open();
    await session.claim(venue);
    const pending = session.preparation("example-module", {});
    await started.promise;
    await session.dispose();
    answer.resolve(json({ state: initial, preparation: { id: "late-comparison" } }));
    await expect(pending).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    expect(session.state).toBeUndefined();
  });
  it("rejects readings from a different attempt before exposing them", async () => {
    const { session } = create((path) =>
      ends(path, "claim")
        ? claim()
        : json({
            state: { ...initial, attemptId: "55555555-5555-4555-8555-555555555555" },
            preparation: { id: "foreign-comparison" },
          }),
    );
    await session.open();
    await session.claim(venue);
    await expect(session.preparation("example-module", {})).rejects.toMatchObject({
      code: "setup.attempt_conflict",
    });
    expect(session.state).toEqual(initial);
  });
  it("asks for the password once across two waiting answers and the taken name", async () => {
    let prompts = 0;
    const password = async () => {
      prompts++;
      return "administrator password";
    };
    const answers = [
      { state: initial, preparation: { status: "waiting", targetMs: 1234, remainingMs: 90_000 } },
      { state: initial, preparation: { status: "waiting", targetMs: 1234, remainingMs: 60_000 } },
      { state: { ...initial, revision: 2, status: "consumption-intent" } },
    ];
    const { session, requests } = create((path) =>
      ends(path, "claim")
        ? claim()
        : ends(path, "reconfirm")
          ? json({ reconfirmation: "proof" })
          : json(answers.shift()),
    );
    await session.open();
    await session.claim(venue);
    for (let call = 0; call < 3; call++)
      await session.candidates("example-module", { comparisonId: `c${call}` }, password);
    expect(prompts).toBe(1);
    expect(requests.map(({ path }) => path)).toEqual([
      "/setup-api/first-setup/claim",
      "/setup-api/first-setup/reconfirm",
      "/setup-api/first-setup/candidates",
      "/setup-api/first-setup/candidates",
      "/setup-api/first-setup/candidates",
    ]);
    expect(
      requests.slice(2).map(({ body }) => (body as { reconfirmation: string }).reconfirmation),
    ).toEqual(["proof", "proof", "proof"]);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("proof");
  });
  it("asks once more when the server refuses a held grant", async () => {
    let prompts = 0;
    const password = async () => {
      prompts++;
      return "administrator password";
    };
    const grants = ["first", "second"];
    const answers: (() => Response)[] = [
      () =>
        json({ state: initial, preparation: { status: "waiting", targetMs: 1, remainingMs: 1 } }),
      () => Response.json({ error: { code: "setup.owner_required", params: {} } }, { status: 403 }),
      () => json({ state: { ...initial, revision: 2, status: "consumption-intent" } }),
    ];
    const { session, requests } = create((path) =>
      ends(path, "claim")
        ? claim()
        : ends(path, "reconfirm")
          ? json({ reconfirmation: grants.shift() })
          : answers.shift()!(),
    );
    await session.open();
    await session.claim(venue);
    await session.candidates("example-module", {}, password);
    await session.candidates("example-module", {}, password);
    expect(prompts).toBe(2);
    expect(
      requests
        .filter(({ path }) => ends(path, "candidates"))
        .map(({ body }) => (body as { reconfirmation: string }).reconfirmation),
    ).toEqual(["first", "first", "second"]);
  });
  it("does not ask again when the server refuses a grant it has just given", async () => {
    let prompts = 0;
    const password = async () => {
      prompts++;
      return "administrator password";
    };
    const { session, requests } = create((path) =>
      ends(path, "claim")
        ? claim()
        : ends(path, "reconfirm")
          ? json({ reconfirmation: "fresh" })
          : Response.json({ error: { code: "setup.owner_required", params: {} } }, { status: 403 }),
    );
    await session.open();
    await session.claim(venue);
    await expect(session.candidates("example-module", {}, password)).rejects.toMatchObject({
      code: "setup.owner_required",
    });
    expect(prompts).toBe(1);
    expect(requests.map(({ path }) => path)).toEqual([
      "/setup-api/first-setup/claim",
      "/setup-api/first-setup/reconfirm",
      "/setup-api/first-setup/candidates",
    ]);
    expect(session.recoveryRequired).toBe(true);
  });
  it.each([
    ["registered", "recovery-document"],
    ["kept", "recovery-document-kept"],
  ])("refuses a recovery document the box did not report as %s", async (_, route) => {
    const { session, requests } = create((path) =>
      ends(path, "claim")
        ? claim()
        : ends(path, "reconfirm")
          ? json({ reconfirmation: "proof" })
          : json({ accepted: false }),
    );
    await session.open();
    await session.claim(venue);
    const reference = {
      stageId: "stage",
      inputDigest: "a".repeat(64),
      bindingDigest: "b".repeat(64),
      documentDigest: "c".repeat(64),
    };
    await expect(
      route === "recovery-document"
        ? session.registerRecoveryDocument("example-module", { ...reference, statement: {} })
        : session.confirmRecoveryDocument("example-module", reference, "administrator password"),
    ).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    expect(requests.at(-1)!.path).toBe(`/setup-api/first-setup/${route}`);
  });
  it("sends no confirmation after the tab's session is disposed during its password check", async () => {
    const reconfirmed = deferred<Response>(),
      started = deferred<void>();
    const { session, requests } = create((path) => {
      if (ends(path, "claim")) return claim();
      if (ends(path, "reconfirm")) {
        started.resolve();
        return reconfirmed.promise;
      }
      return json({ state: initial });
    });
    await session.open();
    await session.claim(venue);
    const pending = session.confirm(
      "example-module",
      { statement: true },
      "administrator password",
    );
    await started.promise;
    await session.dispose();
    reconfirmed.resolve(json({ reconfirmation: "proof" }));
    await expect(pending).rejects.toMatchObject({ code: "setup.attempt_conflict" });
    expect(requests.map(({ path }) => path)).toEqual([
      "/setup-api/first-setup/claim",
      "/setup-api/first-setup/reconfirm",
    ]);
  });
});

it("a refused Start again cause the page has no words for is undefined", () => {
  expect(
    startAgainRefusalCause({
      code: "setup.start_again_refused",
      params: { cause: "trading-settings" },
    }),
  ).toBeUndefined();
});

it("inspects a replacement certificate and retries the fiscal test on the edited attempt", async () => {
  const corrected = { ...venue, legalName: "Olivo Dos SL" };
  const cert = { pfxBase64: "replacement", passphrase: "new secret" };
  const { session, requests } = create((path, _body, headers) => {
    if (ends(path, "claim")) {
      if (!headers.has("X-Waitron-Setup-Owner")) return claim();
      return json({
        state: {
          ...initial,
          revision: 2,
          venue: { ...initial.venue, legalName: corrected.legalName },
        },
      });
    }
    if (ends(path, "inspect")) return json({ taxId: venue.taxId, legalName: corrected.legalName });
    return json({
      status: headers.get("X-Waitron-Setup-Revision") === "1" ? "rejected" : "accepted",
    });
  });
  await session.open();
  await session.claim(venue);
  await expect(session.runFiscalTest({ mode: "live" })).resolves.toEqual({ status: "rejected" });
  await session.inspectCertificate(cert);
  await session.edit(corrected, "es");
  await expect(session.runFiscalTest({ mode: "live", aeatCert: cert })).resolves.toEqual({
    status: "accepted",
  });
  expect(requests[2]!.body).toEqual({ fiscalTerritory: "ES-common", aeatCert: cert });
  expect(requests[3]!.body).toEqual({ venue: corrected });
  for (const { headers } of requests.slice(1)) {
    expect(headers.get("X-Waitron-Setup-Owner")).toBe("A".repeat(43));
    expect(headers.get("X-Waitron-Setup-Attempt")).toBe(initial.attemptId);
  }
  expect(requests[4]!.body).toMatchObject({
    firstSetup: { attemptId: initial.attemptId, revision: 2 },
    aeatCert: cert,
  });
});
