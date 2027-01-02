import { expect, it } from "vitest";
import { Hono } from "hono";
import { mkdtemp, readFile, rm, stat, writeFile, mkdir, chmod } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import {
  mountCloudPublic,
  createStaffCsr,
  createStaffApp,
  startStaffListener,
  runCloudCertificate,
} from "./cloud-remote.js";
import forge from "node-forge";
import type { Logger } from "./logger.js";
it("public availability exposes no venue data and reevaluates its supplied serving check", async () => {
  const app = new Hono();
  let serving = true;
  mountCloudPublic(app, () => serving);
  const ok = await app.request("/public/availability");
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ available: true });
  serving = false;
  const offline = await app.request("/public/availability");
  expect(offline.status).toBe(503);
  expect(await offline.json()).toEqual({ available: false });
  expect((await app.request("/public/availability", { method: "POST" })).status).toBe(404);
});
it("staff key remains private on the venue and repeated requests retain its identity", async () => {
  const root = await mkdtemp(join(tmpdir(), "waitron-cloud-key-"));
  try {
    const request = join(root, "staff.csr");
    expect(
      await runCloudCertificate(
        ["csr", root, "staff.sol.example.test", request],
        expect.unreachable,
      ),
    ).toBe(0);
    const first = await readFile(request, "utf8"),
      second = await createStaffCsr(root, "staff.sol.example.test");
    const key = await readFile(join(root, "cloud/staff.key"), "utf8");
    expect(first).not.toContain("PRIVATE KEY");
    expect((await stat(join(root, "cloud/staff.key"))).mode & 0o077).toBe(0);
    const one = forge.pki.certificationRequestFromPem(first),
      two = forge.pki.certificationRequestFromPem(second);
    expect(one.verify()).toBe(true);
    expect(two.verify()).toBe(true);
    expect(forge.pki.publicKeyToPem(one.publicKey!)).toBe(forge.pki.publicKeyToPem(two.publicKey!));
    expect(key).toContain("PRIVATE KEY");
    const { RECOVERY_FILES, collectStateSecrets } = await import("./state-secrets.js");
    for (const relative of RECOVERY_FILES) {
      await mkdir(dirname(join(root, relative)), { recursive: true });
      await writeFile(join(root, relative), "recovery fixture");
    }
    const captured = await collectStateSecrets(root);
    expect(captured).not.toHaveProperty("cloud/staff.key");
    expect(JSON.stringify(captured)).not.toContain(key);
    await expect(createStaffCsr(root, "*.example.test")).rejects.toThrow("Invalid staff hostname");
    await mkdir(join(root, "cloud"), { recursive: true });
    await writeFile(join(root, "cloud/staff.key"), "broken");
    await expect(createStaffCsr(root, "staff.sol.example.test")).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it("a staff certificate request names a hostname over 64 characters only as its DNS name", async () => {
  const root = await mkdtemp(join(tmpdir(), "waitron-cloud-long-"));
  try {
    for (const length of [64, 65]) {
      const hostname = "a".repeat(length - 17) + ".sol.example.test";
      expect(hostname).toHaveLength(length);
      const csr = forge.pki.certificationRequestFromPem(await createStaffCsr(root, hostname));
      expect(csr.verify()).toBe(true);
      expect(csr.subject.getField("CN")?.value).toBe(length === 64 ? hostname : undefined);
      expect(csr.subject.attributes).toHaveLength(length === 64 ? 1 : 0);
      const extension = csr.getAttribute({ name: "extensionRequest" }) as unknown as {
        extensions: { name: string; altNames: { type: number; value: string }[] }[];
      };
      expect(extension.extensions).toMatchObject([
        { name: "subjectAltName", altNames: [{ type: 2, value: hostname }] },
      ]);
      expect(extension.extensions[0]!.altNames).toHaveLength(1);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("certificate installation verifies the venue key and hostname before replacing a valid chain", async () => {
  const { installStaffCertificate } = await import("./cloud-remote.js");
  const root = await mkdtemp(join(tmpdir(), "waitron-cloud-cert-"));
  try {
    const csr = forge.pki.certificationRequestFromPem(
      await createStaffCsr(root, "staff.sol.example.test"),
    );
    const key = forge.pki.privateKeyFromPem(await readFile(join(root, "cloud/staff.key"), "utf8"));
    const cert = forge.pki.createCertificate();
    cert.publicKey = csr.publicKey!;
    cert.serialNumber = "01";
    cert.validity.notBefore = new Date(Date.now() - 1000);
    cert.validity.notAfter = new Date(Date.now() + 86400000);
    cert.setSubject([{ name: "commonName", value: "staff.sol.example.test" }]);
    cert.setIssuer(cert.subject.attributes);
    cert.setExtensions([
      { name: "subjectAltName", altNames: [{ type: 2, value: "staff.sol.example.test" }] },
    ]);
    cert.sign(key, forge.md.sha256.create());
    const pem = forge.pki.certificateToPem(cert);
    const chain = join(root, "staff.pem");
    await writeFile(chain, pem);
    expect(
      await runCloudCertificate(
        ["install", root, "staff.sol.example.test", chain],
        expect.unreachable,
      ),
    ).toBe(0);
    cert.setExtensions([
      {
        name: "subjectAltName",
        altNames: [
          { type: 2, value: "staff.sol.example.test" },
          { type: 2, value: "staff.other.example.test" },
        ],
      },
    ]);
    cert.sign(key, forge.md.sha256.create());
    await expect(
      installStaffCertificate(root, "staff.sol.example.test", forge.pki.certificateToPem(cert)),
    ).rejects.toThrow("Invalid staff certificate");
    expect(await readFile(join(root, "cloud/staff.crt"), "utf8")).toBe(pem);
    cert.setExtensions([
      { name: "subjectAltName", altNames: [{ type: 2, value: "staff.sol.example.test" }] },
    ]);
    cert.sign(key, forge.md.sha256.create());
    await chmod(join(root, "cloud/staff.key"), 0o666);
    await expect(installStaffCertificate(root, "staff.sol.example.test", pem)).rejects.toThrow(
      "Invalid staff key file",
    );
    await expect(createStaffCsr(root, "staff.sol.example.test")).rejects.toThrow(
      "Invalid staff key file",
    );
    await chmod(join(root, "cloud/staff.key"), 0o600);
    await expect(installStaffCertificate(root, "staff.luna.example.test", pem)).rejects.toThrow();
    await expect(
      installStaffCertificate(root, "staff.sol.example.test", "broken"),
    ).rejects.toThrow();
    const other = forge.pki.rsa.generateKeyPair(2048);
    cert.publicKey = other.publicKey;
    cert.sign(other.privateKey, forge.md.sha256.create());
    await expect(
      installStaffCertificate(root, "staff.sol.example.test", forge.pki.certificateToPem(cert)),
    ).rejects.toThrow();
    expect(await readFile(join(root, "cloud/staff.crt"), "utf8")).toBe(pem);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("the certificate CLI reports an invalid chain without a Node stack trace", async () => {
  const root = await mkdtemp(join(tmpdir(), "waitron-cert-cli-"));
  const messages: string[] = [];
  const report = (message: string) => messages.push(message);
  try {
    const chain = join(root, "chain.pem");
    await writeFile(chain, "broken");
    expect(await runCloudCertificate([], report)).toBe(1);
    expect(await runCloudCertificate(["csr", root, "*.example.test", chain], report)).toBe(1);
    expect(await runCloudCertificate(["install", root, "staff.example.test", chain], report)).toBe(
      1,
    );
    expect(messages).toEqual([
      expect.stringContaining("Usage: bin-cloud-certificate"),
      expect.stringContaining("Could not create the signing request"),
      expect.stringContaining("Could not install the staff certificate"),
    ]);
    expect(messages.join("\n")).not.toContain("node:internal");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("the staff entrance forwards dashboard requests and marks their source remote", async () => {
  const { requestFromBox } = await import("./request-from-box.js");
  const app = new Hono();
  app.all("*", async (c) =>
    c.json({
      path: c.req.path,
      method: c.req.method,
      body: await c.req.text(),
      remote: (c.env as { remoteStaff?: boolean } | undefined)?.remoteStaff === true,
      onBox: requestFromBox(c),
    }),
  );
  const staff = createStaffApp(app, async () => "https://staff.example.test");
  const response = await staff.request(
    "https://staff.example.test/management-api/session",
    { method: "POST", body: "credentials" },
    { incoming: { socket: { remoteAddress: "127.0.0.1" } } },
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    path: "/management-api/session",
    method: "POST",
    body: "credentials",
    remote: true,
    onBox: false,
  });
  for (const path of [
    "/api/theme",
    "/api/content-languages",
    "/api/backup/status",
    "/api/box/health",
    "/help/en/staff",
    "/legal/declaration",
    "/legal/about",
    "/legal/declaration.txt",
    "/legal/declaration.pdf",
    "/legal/declaration/0.1.0-alpha.1.txt",
    "/help/gl/backups",
    "/media/photo.jpg",
    "/media/photo.png",
    "/media/presentations?ids=logo",
    "/media/renditions/v1/image/cover/center",
    "/media/logo.webp",
  ]) {
    expect((await staff.request(`https://staff.example.test${path}`)).status, path).toBe(200);
  }
  for (const path of [
    "/",
    "/app/tabs",
    "/setup",
    "/setup-api/provision",
    "/recovery",
    "/device-api/x",
    "/print-api/x",
    "/api/session",
    "/api/orders",
    "/node-api/x",
    "/manage-other",
    "/management-api-other/x",
    "/api/box-other/x",
    "/%2e%2e/setup",
    "/%2f..%2fsetup",
    "/management-api/membership",
    "/management-api/box-joins/00000000-0000-4000-8000-000000000000/approve",
  ]) {
    for (const method of ["GET", "POST"])
      expect(
        (await staff.request(`https://staff.example.test${path}`, { method })).status,
        path,
      ).toBe(404);
  }
  expect((await staff.request("https://staff.example.test/", { method: "POST" })).status).toBe(404);
  expect(
    (await staff.request("https://staff.example.test/media/logo.webp", { method: "POST" })).status,
  ).toBe(404);
  expect(
    (await staff.request("https://staff.example.test/legal/declaration", { method: "POST" }))
      .status,
  ).toBe(404);
});
it.each([
  "/help/en/private",
  "/help/en/staff/more",
  "/legal/private",
  "/legal/declaration/file.zip",
  "/media/private",
  "/media/renditions/v1/image",
])("keeps unlisted reads off the staff entrance at %s", async (path) => {
  const app = new Hono();
  app.get("*", (c) => c.text("forwarded"));
  const origin = "https://staff.example.test";
  const staff = createStaffApp(app, async () => origin);
  expect((await staff.request(origin + path)).status).toBe(404);
});

it("forwards only listed management paths with their Dashboard methods", async () => {
  const app = new Hono();
  app.all("*", (c) => c.text("forwarded"));
  const origin = "https://staff.example.test";
  const staff = createStaffApp(app, async () => origin);
  for (const [method, operation, expected] of [
    ["GET", "cloud/outside-dashboard/mail", 200],
    ["POST", "cloud/outside-dashboard", 200],
    ["GET", "cloud/outside-dashboard", 404],
    ["GET", "new-operation", 404],
    ["GET", "printer-stations", 200],
    ["GET", "stations/one/printers", 404],
    ["POST", "stations/one/printers/two", 404],
    ["DELETE", "stations/one/printers/two", 404],
    ["GET", "printers/two/stations", 404],
    ["POST", "printers/two/stations", 200],
    ["GET", "session", 404],
    ["PATCH", "session/me", 404],
    ["GET", "attendance/month-close", 200],
    ["GET", "attendance/hours", 200],
    ["GET", "payments/device-profiles/one/readers", 200],
    ["PUT", "payments/device-profiles/one/readers", 404],
    ["PUT", "device-profiles/one", 200],
    ["GET", "attendance/totals", 200],
    ["GET", "attendance/totals.xlsx", 200],
    ["GET", "attendance/totals/00000000-0000-4000-8000-000000000000", 200],
    ["POST", "attendance/totals/00000000-0000-4000-8000-000000000000/keep", 200],
    ["POST", "attendance/totals/one/payroll", 200],
    ["POST", "attendance/totals/one/corrections", 200],
    ["DELETE", "attendance/totals/one/payroll/two", 200],
    ["GET", "me/attendance/totals", 200],
    ["GET", "planned-vs-actual", 404],
    ["GET", "roster/cost?period=2026-03-02", 200],
    ["GET", "bookings/departments/one/settings", 200],
    ["PUT", "bookings/departments/one/settings", 200],
    ["DELETE", "bookings/departments/one/settings", 404],
    ["GET", "bookings/pauses", 200],
    ["POST", "bookings/departments/one/pause", 200],
    ["GET", "bookings/departments/one/pause", 404],
    ["GET", "bookings/departments/one/profiles", 200],
    ["POST", "bookings/departments/one/profiles", 200],
    ["PUT", "bookings/departments/one/profiles/two", 200],
    ["DELETE", "bookings/departments/one/profiles/two", 200],
    ["GET", "bookings/departments/one/profiles/two", 404],
    ["GET", "bookings/departments/one/paint/seasons/two", 200],
    ["PUT", "bookings/departments/one/paint/seasons/two", 200],
    ["GET", "bookings/departments/one/paint/special-days/two", 200],
    ["PUT", "bookings/departments/one/paint/special-days/two", 200],
    ["DELETE", "bookings/departments/one/paint/seasons/two", 404],
    ["GET", "staffing/year?year=2026", 200],
    ["POST", "staffing/year", 404],
    ["GET", "contracts", 200],
    ["GET", "contracts/one", 200],
    ["PUT", "contracts/one", 200],
    ["POST", "contracts/one/limits", 200],
    ["GET", "contracts/one/limits", 404],
    ["PUT", "contracts", 404],
    ["DELETE", "contracts/one", 404],
    ["GET", "rule-profiles", 200],
    ["POST", "rule-profiles", 200],
    ["PUT", "rule-profiles/venue-rules", 200],
    ["PUT", "rule-profiles/one", 200],
    ["DELETE", "rule-profiles/one", 200],
    ["DELETE", "rule-profiles", 404],
    ["GET", "rule-profiles/one", 404],
    ["POST", "me/attendance/inbox", 404],
    ["GET", "reports/unlisted", 404],
    ["POST", "orders/one/unlisted", 404],
    ["POST", "orders/one/reopen", 200],
    ["POST", "orders/one/close-reopened", 200],
    ["POST", "orders/one/use-tip", 200],
    ["POST", "orders/one/payments", 200],
    ["GET", "orders/one/payments", 404],
    ["POST", "email/settings/cloud/check", 404],
    ["POST", "email/settings/cloud/enable", 404],
    ["POST", "email/settings/test", 200],
    ["GET", "events", 200],
    ["HEAD", "me/attendance/inbox", 200],
    ["GET", "approvals/count", 200],
    ["POST", "approvals/count", 404],
    ["POST", "me/schedule/swaps/one/accept", 200],
    ["POST", "bookings/preview", 200],
    ["GET", "session/me", 200],
    ["GET", "demo-printer/jobs", 200],
    ["POST", "demo-printer/jobs", 404],
  ] as const) {
    const reply = await staff.request(origin + "/management-api/" + operation, { method });
    expect.soft(reply.status, method + " " + operation).toBe(expected);
  }
});

it("keeps joining, handover, spare boxes and printer discovery on site", async () => {
  const app = new Hono();
  app.all("*", (c) => c.text("forwarded"));
  const origin = "https://staff.example.test";
  const staff = createStaffApp(app, async () => origin);
  for (const [method, operation] of [
    ["POST", "pairing-mode/holds"],
    ["GET", "join-requests"],
    ["POST", "device-join-requests/one/accept"],
    ["POST", "print-agent-join-requests/one/accept"],
    ["POST", "handover"],
    ["POST", "%68andover"],
    ["GET", "servers"],
    ["POST", "printer-discovery/probe"],
    ["GET", "discovered-printers"],
    ["POST", "print-agents/one/bluetooth/pair"],
  ] as const) {
    const reply = await staff.request(origin + "/management-api/" + operation, { method });
    expect.soft(reply.status, operation).toBe(404);
  }
  expect((await staff.request(origin + "/management-api/reports/handover-warning")).status).toBe(
    200,
  );
});

it("keeps local network controls and unlisted box and backup operations off the staff entrance", async () => {
  const app = new Hono();
  app.all("*", (c) => c.text("forwarded"));
  const origin = "https://staff.example.test";
  const staff = createStaffApp(app, async () => origin);
  for (const [method, path] of [
    ["POST", "box/shutdown/download/file"],
    ["GET", "box/shutdown/download/file/extra"],
    ["GET", "box/network"],
    ["POST", "box/network/scan"],
    ["POST", "box/network/join"],
    ["POST", "box/network/forget"],
    ["POST", "box/retire"],
    ["GET", "box/status"],
    ["POST", "box/health"],
    ["POST", "backup/upload"],
    ["POST", "backup/restore"],
    ["PUT", "backup/download"],
    ["DELETE", "backup/download/one/file"],
    ["GET", "backup/download/one/file/extra"],
  ] as const) {
    const reply = await staff.request(origin + "/api/" + path, { method });
    expect.soft(reply.status, method + " " + path).toBe(404);
  }
  expect((await staff.request(origin + "/api/box/shutdown/download/archive.zip")).status).toBe(200);
});

it("the staff entrance answers public availability and no other /public/ path", async () => {
  const app = new Hono();
  let serving = true;
  mountCloudPublic(app, () => serving);
  app.get("/public/menu", (c) => c.json({ menu: true }));
  app.get("/public/menu/*", (c) => c.json({ menu: true }));
  app.all("*", (c) => c.json({ reached: c.req.path }));
  const staff = createStaffApp(app, async () => "https://staff.example.test");
  const ok = await staff.request("https://staff.example.test/public/availability");
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ available: true });
  const head = await staff.request("https://staff.example.test/public/availability", {
    method: "HEAD",
  });
  expect(head.status).toBe(200);
  serving = false;
  const offline = await staff.request("https://staff.example.test/public/availability");
  expect(offline.status).toBe(503);
  expect(await offline.json()).toEqual({ available: false });
  expect(
    (await staff.request("https://staff.example.test/public/availability", { method: "POST" }))
      .status,
  ).toBe(404);
  for (const path of [
    "/public/menu",
    "/public/menu/x",
    "/public/availability/x",
    "/public/availabilityx",
  ]) {
    for (const method of ["GET", "POST"])
      expect(
        (await staff.request(`https://staff.example.test${path}`, { method })).status,
        `${method} ${path}`,
      ).toBe(404);
  }
  expect((await staff.request("https://other.example.test/public/availability")).status).toBe(404);
});
it("the staff entrance lets the tax office's invoice list, PDF, month and its download through", async () => {
  const app = new Hono();
  app.all("*", (c) => c.json({ path: c.req.path, method: c.req.method }));
  const staff = createStaffApp(app, async () => "https://staff.example.test");
  for (const [method, path] of [
    ["GET", "/management-api/tax-office/invoices?from=2026-11-01&to=2026-11-30"],
    ["POST", "/management-api/tax-office/invoices/0b0e6d0c-56a4-4c3e-9b0e-1b2b3c4d5e6f/pdf"],
    ["POST", "/management-api/tax-office/months/2026-11"],
    ["GET", "/management-api/tax-office/month-download"],
    ["GET", "/management-api/tax-office/month-download/00000000-0000-4000-8000-000000000000/file"],
  ] as const) {
    const response = await staff.request(`https://staff.example.test${path}`, { method });
    expect(response.status, path).toBe(200);
    expect(await response.json()).toEqual({ path: path.split("?")[0], method });
  }
});

it("refuses another venue hostname and does not accept a remote marker from HTTP headers", async () => {
  const { requestFromBox } = await import("./request-from-box.js");
  const app = new Hono();
  app.get("/", (c) => c.json({ onBox: requestFromBox(c) }));
  const staff = createStaffApp(app, async () => "https://staff.example.test");
  expect((await staff.request("https://other.example.test/")).status).toBe(404);
  expect((await staff.request("http://staff.example.test/")).status).toBe(404);
  expect(
    await (
      await app.request("/", { headers: { "x-waitron-remote": "1", remoteStaff: "true" } })
    ).json(),
  ).toEqual({ onBox: true });
});

it("expires stalled handshakes, headers and sign-ins while allowing slow uploads and delayed replies", async () => {
  const { connect } = await import("node:net");
  const { connect: secure } = await import("node:tls");
  const { once } = await import("node:events");
  const { mintSelfSignedServerCert } = await import("./self-signed-cert.js");
  const root = await mkdtemp(join(tmpdir(), "staff-time-"));
  const hostname = "staff.example.test";
  const cert = mintSelfSignedServerCert({
    now: new Date(),
    hostnames: [hostname],
    ipAddresses: [],
  });
  await mkdir(join(root, "cloud"));
  await writeFile(join(root, "cloud/staff.key"), cert.serverKeyPem);
  await writeFile(join(root, "cloud/staff.crt"), cert.serverCertPem);
  function pending<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const started = pending<void>();
  const reply = pending<void>();
  const second = pending<void>();
  const uploading = pending<void>();
  const pipelined = pending<void>();
  const delayed = pending<void>();
  const app = new Hono();
  app.onError((error, c) => {
    expect(error).toMatchObject({ code: "ECONNRESET" });
    return c.body(null, 400);
  });
  app.post("/management-api/images", async (c) => {
    uploading.resolve();
    return c.text("stored " + (await c.req.text()));
  });
  app.post("/management-api/session", async (c) => {
    if (c.req.header("X-Second")) second.resolve();
    if (c.req.header("X-Pipeline")) pipelined.resolve();
    await c.req.text();
    if (c.req.header("X-Delayed")) delayed.resolve();
    else started.resolve();
    await reply.promise;
    return c.text("delayed");
  });
  const ready = pending<number>();
  const server = startStaffListener(
    { staff: { host: "127.0.0.1", port: 0 }, stateDir: root },
    app,
    (_, event, data) => {
      if (event === "server.listening") ready.resolve(Number(data?.port));
    },
    async () => true,
  );
  const sockets: import("node:net").Socket[] = [];
  try {
    const host = "127.0.0.1",
      port = await ready.promise;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const raw = connect(port, host);
    raw.on("error", (error) => expect(error).toMatchObject({ code: "ECONNRESET" }));
    raw.resume();
    sockets.push(raw);
    await once(raw, "connect");
    const tls = () => secure({ port, host, servername: hostname, rejectUnauthorized: false });
    const headers = tls(),
      body = tls(),
      done = tls();
    const upload = tls(),
      pipeline = tls();
    const secureSockets = [headers, body, done, upload, pipeline];
    sockets.push(...secureSockets);
    await Promise.all(secureSockets.map((s) => once(s, "secureConnect")));
    const post =
      "POST /management-api/session HTTP/1.1\r\nHost: " +
      hostname +
      "\r\nContent-Length: 2\r\n\r\n";
    headers.resume();
    body.resume();
    headers.write("GET /");
    body.write(post + "a");
    done.write(post + "ab");
    pipeline.resume();
    pipeline.write(post.replace("Host:", "X-Delayed: yes\r\nHost:") + "ab");
    upload.write(post.replace("session", "images") + "a");
    await Promise.all([started.promise, delayed.promise, uploading.promise]);
    vi.advanceTimersByTime(9000);
    raw.write(Buffer.from([22]));
    headers.write(" HTTP/1.1");
    vi.advanceTimersByTime(1000);
    await expect.poll(() => raw.destroyed).toBe(true);
    expect(body.destroyed).toBe(false);
    vi.advanceTimersByTime(5000);
    await expect.poll(() => [headers.destroyed, body.destroyed]).toEqual([true, true]);
    expect(upload.destroyed).toBe(false);
    const stored = once(upload, "data");
    upload.write("b");
    expect(String((await stored)[0])).toContain("stored ab");
    pipeline.write(post.replace("Host:", "X-Pipeline: yes\r\nHost:") + "a");
    await pipelined.promise;
    vi.advanceTimersByTime(15_000);
    await expect.poll(() => pipeline.destroyed).toBe(true);
    const received = once(done, "data");
    reply.resolve();
    expect(String((await received)[0])).toContain("delayed");
    done.write(post.replace("Host:", "X-Second: yes\r\nHost:") + "a");
    await second.promise;
    vi.advanceTimersByTime(15_000);
    await expect.poll(() => done.destroyed).toBe(true);
  } finally {
    vi.useRealTimers();
    reply.resolve();
    for (const socket of sockets) socket.destroy();
    await server?.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("serves the dashboard over a separate TLS listener and closes it", async () => {
  const { mintSelfSignedServerCert } = await import("./self-signed-cert.js");
  const { get } = await import("node:https");
  const root = await mkdtemp(join(tmpdir(), "waitron-staff-listen-"));
  let port = 0;
  const material = mintSelfSignedServerCert({
    now: new Date(),
    hostnames: ["staff.example.test"],
    ipAddresses: [],
  });
  await mkdir(join(root, "cloud"), { recursive: true });
  await writeFile(join(root, "cloud/staff.key"), material.serverKeyPem);
  await mkdir(join(root, "cloud"), { recursive: true });
  await writeFile(join(root, "cloud/staff.crt"), material.serverCertPem);
  const app = new Hono();
  await writeFile(join(root, "index.html"), "dashboard");
  app.get("/", (c) => c.text("main handler must not run"));
  app.get("/setup", (c) => c.text("setup must stay local"));
  const lines: Parameters<Logger>[] = [];
  let stopped = false;
  const server = startStaffListener(
    {
      staff: { host: "127.0.0.1", port: 0 },
      stateDir: root,
      dashboardAppDir: root,
    },
    app,
    (...args) => lines.push(args),
    async () => true,
    [async (c, next) => (stopped ? c.text("stopped", 503) : next())],
  );
  const ask = (path: string) =>
    new Promise<{ status: number; text: string }>((resolve, reject) => {
      const request = get(
        {
          hostname: "127.0.0.1",
          port,
          path,
          servername: "staff.example.test",
          rejectUnauthorized: false,
          headers: { Host: "staff.example.test" },
        },
        (r) => {
          let text = "";
          r.setEncoding("utf8");
          r.on("data", (chunk) => {
            text += chunk;
          });
          r.on("end", () => resolve({ status: r.statusCode!, text }));
        },
      );
      request.on("error", reject);
    });
  try {
    expect(server, JSON.stringify(lines)).toBeDefined();
    const outcome = await vi.waitFor(
      () => {
        const entry = lines.find(
          ([, event]) => event === "server.listening" || event === "server.listen_failed",
        );
        expect(entry, JSON.stringify(lines)).toBeDefined();
        return entry!;
      },
      { timeout: 10_000 },
    );
    expect(outcome[1], JSON.stringify(lines)).toBe("server.listening");
    expect(outcome[2]?.port, JSON.stringify(lines)).toBeGreaterThan(0);
    port = Number(outcome[2]!.port);
    expect(await ask("/")).toEqual({ status: 200, text: "dashboard" });
    expect((await ask("/setup")).status).toBe(404);
    stopped = true;
    expect(await ask("/")).toEqual({ status: 503, text: "stopped" });
    for (const ownPort of [
      "httpPort",
      "landingPort",
      "spareStorePort",
      "spareStoreLoopbackPort",
    ] as const) {
      const ownLines: Parameters<Logger>[] = [];
      const conflict = startStaffListener(
        { staff: { host: "127.0.0.1", port }, stateDir: root, [ownPort]: port },
        app,
        (...args) => ownLines.push(args),
        async () => true,
      );
      try {
        expect(conflict).toBeUndefined();
        expect(ownLines).toEqual([
          ["warn", "server.listen_failed", { listener: "staff", port, code: "EADDRINUSE" }],
        ]);
      } finally {
        await conflict?.close();
      }
    }
    const collision = startStaffListener(
      { staff: { host: "127.0.0.1", port }, stateDir: root },
      app,
      (...args) => lines.push(args),
      async () => true,
    );
    try {
      await vi.waitFor(() =>
        expect(lines).toContainEqual([
          "warn",
          "server.listen_failed",
          { listener: "staff", port, code: "EADDRINUSE" },
        ]),
      );
      expect(collision?.isListening()).toBe(false);
      expect((await ask("/")).status).toBe(503);
    } finally {
      await collision?.close();
    }
    await server!.close();
    await expect(ask("/")).rejects.toThrow();
  } finally {
    await server?.close();
    await rm(root, { recursive: true, force: true });
  }
});
it("serves marked remote requests over a private TLS socket and can reopen it", async () => {
  const { execFileSync } = await import("node:child_process");
  const { get } = await import("node:https");
  const { requestFromBox } = await import("./request-from-box.js");
  const { mintSelfSignedServerCert } = await import("./self-signed-cert.js");
  const root = await mkdtemp(join(tmpdir(), "wt-staff-"));
  const socketPath = join(root, "staff.sock");
  const hostname = "staff.waitron.local";
  const cert = mintSelfSignedServerCert({
    now: new Date(),
    hostnames: [hostname],
    ipAddresses: [],
  });
  const app = new Hono();
  app.get("/management-api/session/me", (c) =>
    c.json({
      remote: (c.env as { remoteStaff?: boolean } | undefined)?.remoteStaff === true,
      onBox: requestFromBox(c),
    }),
  );
  const start = () =>
    startStaffListener(
      { staff: { socketPath }, stateDir: root },
      app,
      () => {},
      async () => true,
    );
  const ask = () =>
    new Promise<string>((resolve, reject) => {
      get(
        {
          socketPath,
          path: "/management-api/session/me",
          servername: hostname,
          ca: cert.caCertPem,
          headers: { Host: hostname },
          agent: false,
        },
        async (response) => {
          let body = "";
          for await (const chunk of response) body += chunk;
          resolve(body);
        },
      ).on("error", reject);
    });

  let listener: ReturnType<typeof startStaffListener>;
  try {
    await mkdir(join(root, "cloud"));
    await writeFile(join(root, "cloud/staff.key"), cert.serverKeyPem);
    await writeFile(join(root, "cloud/staff.crt"), cert.serverCertPem);
    await writeFile(socketPath, "keep this file");
    expect(start()).toBeUndefined();
    expect(await readFile(socketPath, "utf8")).toBe("keep this file");
    await rm(socketPath);

    execFileSync(process.execPath, [
      "-e",
      "require('node:net').createServer().listen(process.argv[1], () => process.exit(0))",
      socketPath,
    ]);
    expect((await stat(socketPath)).isSocket()).toBe(true);
    for (let count = 0; count < 2; count++) {
      listener = start();
      await vi.waitFor(() => expect(listener?.isListening()).toBe(true));
      expect((await stat(socketPath)).mode & 0o777).toBe(0o660);
      expect(JSON.parse(await ask())).toEqual({ remote: true, onBox: false });
      await listener?.close();
      await expect(ask()).rejects.toMatchObject({ code: "ENOENT" });
    }
  } finally {
    await listener?.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("leaves a missing staff certificate offline without throwing into local sales", async () => {
  const lines: unknown[] = [];
  expect(() =>
    startStaffListener(
      {
        staff: { host: "127.0.0.1", port: 8443 },
        stateDir: "/absent-staff-fixture",
      },
      new Hono(),
      (...args) => lines.push(args),
      async () => true,
    ),
  ).not.toThrow();
  expect(lines).toEqual([
    ["warn", "server.listen_failed", { listener: "staff", port: 8443, code: "ENOENT" }],
  ]);
  expect(
    startStaffListener(
      { stateDir: "/unused" },
      new Hono(),
      () => {},
      async () => true,
    ),
  ).toBeUndefined();
});

it("bounds remote sign-in bodies before forwarding either declared or streamed input", async () => {
  const app = new Hono();
  app.post("*", async (c) => c.text(await c.req.text()));
  const staff = createStaffApp(app, async () => "https://staff.example.test");
  for (const headers of [new Headers(), new Headers({ "content-length": "65537" })]) {
    const response = await staff.request("https://staff.example.test/management-api/session", {
      method: "POST",
      headers,
      body: "x".repeat(65537),
    });
    expect(response.status).toBe(413);
  }
  expect(
    (
      await staff.request("https://staff.example.test/management-api/session", {
        method: "POST",
        body: "small",
      })
    ).status,
  ).toBe(200);
});

it("serves dashboard pages and assets directly, never arbitrary main-app root handlers", async () => {
  const root = await mkdtemp(join(tmpdir(), "waitron-staff-pages-"));
  try {
    await writeFile(join(root, "index.html"), "<html>dashboard bundle</html>");
    await mkdir(join(root, "assets"));
    await writeFile(join(root, "assets/app-hash.js"), "dashboard asset");
    const local = new Hono();
    local.all("*", (c) => c.text("main handler must not run"));
    const staff = createStaffApp(local, async () => "https://staff.example.test", { root });
    for (const path of [
      "/",
      "/account?token=example",
      "/profile",
      "/courses",
      "/orders/view/open",
      "/rota",
      "/planned-actual",
      "/hours",
      "/fiscal-filing/case/123",
    ]) {
      const response = await staff.request(`https://staff.example.test${path}`, {
        headers: { Accept: "text/html" },
      });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("<html>dashboard bundle</html>");
    }
    expect(
      (
        await staff.request("https://staff.example.test/account", {
          method: "HEAD",
          headers: { Accept: "text/html" },
        })
      ).status,
    ).toBe(200);
    for (const path of ["/private-server-handler", "/recovery/fiscal-conflict", "/orders-other"]) {
      const response = await staff.request(`https://staff.example.test${path}`, {
        headers: { Accept: "text/html" },
      });
      expect(await response.text()).not.toContain("main handler must not run");
      expect.soft(response.status, path).toBe(404);
    }
    const asset = await staff.request("https://staff.example.test/assets/app-hash.js");
    expect(await asset.text()).toBe("dashboard asset");
    expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    for (const [method, path] of [
      ["POST", "/account"],
      ["GET", "/app/"],
      ["GET", "/assets/missing.js"],
      ["GET", "/sw-probe.js"],
    ])
      expect((await staff.request(`https://staff.example.test${path}`, { method })).status).toBe(
        404,
      );
    expect(
      (await staff.request("https://other.example.test/", { headers: { Accept: "text/html" } }))
        .status,
    ).toBe(404);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("lets only the staff address itself frame the dashboard pages it serves", async () => {
  const root = await mkdtemp(join(tmpdir(), "waitron-staff-frame-"));
  try {
    await writeFile(join(root, "index.html"), "<html>dashboard bundle</html>");
    const staff = createStaffApp(new Hono(), async () => "https://staff.example.test", { root });
    for (const path of ["/", "/settings/servers"]) {
      const response = await staff.request(`https://staff.example.test${path}`, {
        headers: { Accept: "text/html" },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("applies the supplied main page gates in order before serving staff pages", async () => {
  const { spareReadGate } = await import("./spare-read-gate.js");
  const { createHandoverGate } = await import("./handover-gate.js");
  const root = await mkdtemp(join(tmpdir(), "waitron-staff-gates-"));
  try {
    await writeFile(join(root, "index.html"), "dashboard");
    const handover = createHandoverGate();
    const gates = [
      handover.middleware,
      spareReadGate({ main: () => undefined, mainUrl: async () => null, log: () => {} }),
    ];
    const mirror = createStaffApp(new Hono(), async () => "https://staff.example.test", {
      root,
      gates,
    });
    const response = await mirror.request("https://staff.example.test/account", {
      headers: { Accept: "text/html" },
    });
    expect(await response.text()).toContain(
      "It keeps a copy of the venue’s data, so you can switch to it if the main box fails.",
    );
    handover.close({ allowed: () => false });
    const stopped = await mirror.request("https://staff.example.test/account", {
      headers: { Accept: "text/html" },
    });
    expect(stopped.status).toBe(503);
    expect(await stopped.text()).toContain("<h1>This box is standing down</h1>");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("checks current staff admission before parsing a body or forwarding a request", async () => {
  const app = new Hono();
  app.all("*", (c) => c.text("forwarded"));
  let admitted = true,
    unreadable = false;
  const staff = createStaffApp(app, async () => {
    if (unreadable) throw new Error("state unreadable");
    return admitted ? "https://staff.example.test" : undefined;
  });
  expect((await staff.request("https://staff.example.test/management-api/session/me")).status).toBe(
    200,
  );
  admitted = false;
  expect(
    (
      await staff.request("https://staff.example.test/management-api/session", {
        method: "POST",
        headers: { "content-length": "65537" },
        body: "x".repeat(65537),
      })
    ).status,
  ).toBe(404);
  unreadable = true;
  expect((await staff.request("https://staff.example.test/management-api/session/me")).status).toBe(
    404,
  );
});
